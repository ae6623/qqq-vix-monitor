'use strict';

/* 制品上传接收：流式落盘 .part + 同步 sha256，校验后原子改名为 <uploadId>.tgz 并写 meta。
 * 支持 multipart/form-data（file 字段 + releaseId/sha256）与原始二进制（请求头 X-Release-Id / X-Checksum-Sha256）。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const spec = require('./package-spec');

function uploadError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function parseBoundary(contentType) {
  const m = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  if (!m) return '';
  return String(m[1] || m[2] || '').trim();
}

function parseDisposition(headerText) {
  const nameM = headerText.match(/name="([^"]*)"/i);
  const fileM = headerText.match(/filename="([^"]*)"/i);
  return { name: nameM ? nameM[1] : '', filename: fileM ? fileM[1] : '' };
}

function writeAtomicJson(file, obj) {
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
}

function receiveRaw(req, target) {
  return new Promise((resolve, reject) => {
    const fd = fs.openSync(target, 'wx', 0o600);
    const hash = crypto.createHash('sha256');
    const maxBody = spec.LIMITS.maxArchiveBytes + 1024 * 1024;
    let size = 0;
    let failed = false;
    const fail = (err) => {
      if (failed) return;
      failed = true;
      try { fs.closeSync(fd); } catch { /* ignore */ }
      try { fs.unlinkSync(target); } catch { /* ignore */ }
      reject(err);
    };
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > maxBody) return fail(uploadError(413, '上传体积超过上限'));
      try {
        fs.writeSync(fd, chunk);
      } catch (e) {
        return fail(uploadError(500, '写入上传临时文件失败: ' + e.message));
      }
      hash.update(chunk);
    });
    req.on('error', (e) => fail(uploadError(400, '上传中断: ' + (e && e.message ? e.message : e))));
    req.on('aborted', () => fail(uploadError(400, '上传被中断')));
    req.on('end', () => {
      if (failed) return;
      try { fs.closeSync(fd); } catch { /* ignore */ }
      resolve({ fileSize: size, actualSha: hash.digest('hex') });
    });
  });
}

function receiveMultipart(req, target, boundary) {
  return new Promise((resolve, reject) => {
    const delim = Buffer.from(`--${boundary}`);
    const marker = Buffer.from(`\r\n--${boundary}`);
    const maxBody = spec.LIMITS.maxArchiveBytes + 4 * 1024 * 1024;
    const fields = {};
    let state = 'preamble';
    let buf = Buffer.alloc(0);
    let fd = null;
    let current = null;
    let fileSize = 0;
    let totalBody = 0;
    let fieldsBytes = 0;
    let done = false;
    let failed = false;
    const hash = crypto.createHash('sha256');

    const closeFd = () => { if (fd != null) { try { fs.closeSync(fd); } catch { /* ignore */ } fd = null; } };
    const fail = (err) => {
      if (failed) return;
      failed = true;
      closeFd();
      try { fs.unlinkSync(target); } catch { /* ignore */ }
      reject(err);
    };
    const appendData = (chunk) => {
      if (!chunk.length) return;
      if (current && current.isFile) {
        fileSize += chunk.length;
        if (fileSize > spec.LIMITS.maxArchiveBytes) throw uploadError(413, '归档超过大小上限');
        if (!fd) fd = fs.openSync(target, 'wx', 0o600);
        try { fs.writeSync(fd, chunk); } catch (e) { throw uploadError(500, '写入上传临时文件失败: ' + e.message); }
        hash.update(chunk);
      } else if (current) {
        const key = current.name;
        const prev = fields[key] || '';
        fieldsBytes += chunk.length;
        if (fieldsBytes > spec.LIMITS.maxFieldBytes) throw uploadError(400, '表单字段过大');
        fields[key] = prev + chunk.toString('utf8');
      }
    };

    const processBuf = () => {
      let guard = 0;
      while (!done && !failed && guard++ < 1000) {
        if (state === 'preamble') {
          if (buf.length < delim.length) return;
          const idx = buf.indexOf(delim);
          if (idx === -1) {
            buf = buf.subarray(buf.length - (delim.length - 1));
            return;
          }
          buf = buf.subarray(idx + delim.length);
          state = 'afterBoundary';
          continue;
        }
        if (state === 'afterBoundary') {
          if (buf.length < 2) return;
          if (buf[0] === 0x2d && buf[1] === 0x2d) { done = true; return; }
          if (buf[0] === 0x0d && buf[1] === 0x0a) { buf = buf.subarray(2); state = 'headers'; current = null; continue; }
          throw uploadError(400, 'multipart 边界格式非法');
        }
        if (state === 'headers') {
          const sep = buf.indexOf('\r\n\r\n');
          if (sep === -1) {
            if (buf.length > spec.LIMITS.maxFieldBytes) throw uploadError(400, 'multipart 头过大');
            return;
          }
          const headText = buf.subarray(0, sep).toString('utf8');
          buf = buf.subarray(sep + 4);
          const lines = headText.split('\r\n');
          let disp = { name: '', filename: '' };
          for (const line of lines) {
            if (/^content-disposition:/i.test(line)) disp = parseDisposition(line);
          }
          current = { name: disp.name || 'file', isFile: disp.name === 'file' || !!disp.filename, filename: disp.filename || '' };
          if (current.isFile) closeFd();
          state = 'data';
          continue;
        }
        if (state === 'data') {
          const idx = buf.indexOf(marker);
          if (idx === -1) {
            const keep = marker.length;
            if (buf.length > keep) {
              appendData(buf.subarray(0, buf.length - keep));
              buf = buf.subarray(buf.length - keep);
            }
            return;
          }
          appendData(buf.subarray(0, idx));
          buf = buf.subarray(idx + marker.length);
          state = 'afterBoundary';
          continue;
        }
      }
    };

    req.on('data', (chunk) => {
      if (failed || done) return;
      totalBody += chunk.length;
      if (totalBody > maxBody) return fail(uploadError(413, '上传体积超过上限'));
      try {
        buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
        processBuf();
      } catch (e) {
        return fail(e.status ? e : uploadError(400, e && e.message ? e.message : String(e)));
      }
    });
    req.on('error', (e) => fail(uploadError(400, '上传中断: ' + (e && e.message ? e.message : e))));
    req.on('aborted', () => fail(uploadError(400, '上传被中断')));
    req.on('end', () => {
      if (failed) return;
      closeFd();
      if (!done) return fail(uploadError(400, 'multipart 上传不完整'));
      if (!fd && !fileSize) return fail(uploadError(400, '缺少 file 字段'));
      if (!fileSize) return fail(uploadError(400, '上传文件为空'));
      resolve({ fields, fileSize, actualSha: hash.digest('hex') });
    });
  });
}

async function receiveUpload(req, opts = {}) {
  const incomingDir = opts.incomingDir;
  if (!incomingDir) throw uploadError(500, '缺少上传目录');
  fs.mkdirSync(incomingDir, { recursive: true });
  const uploadId = spec.makeUploadId();
  const target = path.join(incomingDir, `${uploadId}.tgz`);
  const partPath = `${target}.part`;
  const contentType = String(req.headers['content-type'] || '');
  let fields = {};
  let fileSize = 0;
  let actualSha = '';
  try {
    if (/^multipart\/form-data/i.test(contentType)) {
      const boundary = parseBoundary(contentType);
      if (!boundary || boundary.length > 200) throw uploadError(400, 'multipart boundary 非法');
      const res = await receiveMultipart(req, partPath, boundary);
      fields = res.fields;
      fileSize = res.fileSize;
      actualSha = res.actualSha;
    } else {
      const res = await receiveRaw(req, partPath);
      fileSize = res.fileSize;
      actualSha = res.actualSha;
    }
    const releaseId = String(fields.releaseId || req.headers['x-deploy-release-id'] || req.headers['x-release-id'] || '').trim();
    const declared = String(fields.sha256 || req.headers['x-checksum-sha256'] || '').trim().toLowerCase();
    if (!spec.isSha256(declared)) throw uploadError(400, '缺少或非法的 sha256');
    if (!releaseId || !spec.isReleaseId(releaseId)) throw uploadError(400, '缺少或非法的 releaseId');
    if (declared !== actualSha) throw uploadError(400, 'sha256 不匹配');
    if (fs.existsSync(target)) throw uploadError(500, 'uploadId 冲突');
    fs.renameSync(partPath, target);
    const now = Date.now();
    const meta = {
      uploadId,
      releaseId,
      sha256: actualSha,
      size: fileSize,
      filename: `app-${releaseId}.tgz`,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + spec.LIMITS.uploadTtlMs).toISOString(),
    };
    writeAtomicJson(path.join(incomingDir, `${uploadId}.json`), meta);
    return { ...meta, expiresAt: meta.expiresAt };
  } catch (e) {
    try { fs.unlinkSync(partPath); } catch { /* ignore */ }
    throw e;
  }
}

function cleanupIncoming(incomingDir, protectUploadId) {
  let removed = 0;
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(incomingDir)) {
      if (protectUploadId && name.startsWith(protectUploadId)) continue;
      const full = path.join(incomingDir, name);
      let st;
      try { st = fs.statSync(full); } catch { continue; }
      if (!st.isFile()) continue;
      const stalePart = name.endsWith('.part') && now - st.mtimeMs > 3600 * 1000;
      const staleUpload = /^up_.*\.(tgz|json)$/.test(name) && now - st.mtimeMs > spec.LIMITS.uploadTtlMs;
      if (stalePart || staleUpload) {
        try { fs.unlinkSync(full); removed += 1; } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
  return removed;
}

module.exports = { receiveUpload, cleanupIncoming, uploadError };
