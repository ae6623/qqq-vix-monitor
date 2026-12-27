'use strict';

/* 零依赖 ustar tar：只写普通文件；解析时只接受普通文件/目录，拒绝链接、设备、路径穿越与白名单外路径。 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const spec = require('./package-spec');

const BLOCK = 512;

function cstr(buf, start, len) {
  const end = buf.indexOf(0, start);
  const stop = end === -1 || end > start + len ? start + len : end;
  return buf.toString('utf8', start, stop);
}

function writeOctal(buf, start, len, value) {
  const str = Number(value || 0).toString(8);
  const width = len - 1;
  if (str.length > width) throw new Error('tar 字段数值过大');
  buf.write(str.padStart(width, '0') + '\0', start, len, 'ascii');
}

function splitUstarPath(rel) {
  if (Buffer.byteLength(rel) <= 100) return { name: rel, prefix: '' };
  for (let i = rel.length - 1; i > 0; i--) {
    if (rel[i] !== '/') continue;
    const prefix = rel.slice(0, i);
    const name = rel.slice(i + 1);
    if (Buffer.byteLength(name) <= 100 && Buffer.byteLength(prefix) <= 155) return { name, prefix };
  }
  throw new Error('tar 路径过长: ' + rel);
}

function makeHeader(rel, size) {
  const { name, prefix } = splitUstarPath(rel);
  const h = Buffer.alloc(BLOCK, 0);
  h.write(name, 0, 100, 'utf8');
  writeOctal(h, 100, 8, 0o644);
  writeOctal(h, 108, 8, 0);
  writeOctal(h, 116, 8, 0);
  writeOctal(h, 124, 12, size);
  writeOctal(h, 136, 12, 0);
  h.fill(0x20, 148, 156);
  h.write('0', 156, 1, 'ascii');
  h.write('ustar\0', 257, 6, 'ascii');
  h.write('00', 263, 2, 'ascii');
  if (prefix) h.write(prefix, 345, 155, 'utf8');
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i];
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
  return h;
}

function packTar(files) {
  if (!Array.isArray(files) || !files.length) throw new Error('tar 文件列表为空');
  const seen = new Set();
  const list = files.map((f) => {
    const rel = spec.isSafeRelativePath(f.path);
    if (!rel) throw new Error('tar 非法路径: ' + f.path);
    if (seen.has(rel)) throw new Error('tar 重复路径: ' + rel);
    seen.add(rel);
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data || '');
    return { path: rel, data };
  }).sort((a, b) => a.path.localeCompare(b.path));
  const chunks = [];
  for (const f of list) {
    chunks.push(makeHeader(f.path, f.data.length));
    chunks.push(f.data);
    const pad = (BLOCK - (f.data.length % BLOCK)) % BLOCK;
    if (pad) chunks.push(Buffer.alloc(pad, 0));
  }
  chunks.push(Buffer.alloc(BLOCK * 2, 0));
  return Buffer.concat(chunks);
}

function parsePax(buf) {
  const out = {};
  let i = 0;
  while (i < buf.length) {
    const sp = buf.indexOf(0x20, i);
    if (sp === -1) break;
    const len = Number(buf.toString('ascii', i, sp));
    if (!Number.isFinite(len) || len <= 0 || i + len > buf.length) break;
    const rec = buf.toString('utf8', sp + 1, i + len).replace(/\n$/, '');
    const eq = rec.indexOf('=');
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1);
    i += len;
  }
  return out;
}

function parseTar(buffer, limits = spec.LIMITS) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  const entries = [];
  let offset = 0;
  let totalBytes = 0;
  let pendingPax = null;
  let pendingLongName = null;
  const seen = new Set();
  while (offset + BLOCK <= buf.length) {
    const block = buf.subarray(offset, offset + BLOCK);
    if (block.every((b) => b === 0)) break;
    const stored = parseInt(cstr(block, 148, 8).trim() || '0', 8);
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += (i >= 148 && i < 156) ? 0x20 : block[i];
    if (!Number.isFinite(stored) || stored !== sum) throw new Error('tar 头校验失败');
    const size = parseInt(cstr(block, 124, 12).trim() || '0', 8);
    if (!Number.isFinite(size) || size < 0) throw new Error('tar 文件大小非法');
    const type = String.fromCharCode(block[156] || 0x30);
    const dataStart = offset + BLOCK;
    const dataEnd = dataStart + size;
    if (dataEnd > buf.length) throw new Error('tar 归档被截断');
    const data = buf.subarray(dataStart, dataEnd);
    offset = dataStart + Math.ceil(size / BLOCK) * BLOCK;

    if (type === 'x') {
      pendingPax = parsePax(data);
      continue;
    }
    if (type === 'g') continue;
    if (type === 'L') {
      pendingLongName = cstr(data, 0, data.length);
      continue;
    }
    if (type === 'K') throw new Error('拒绝硬链接/长链接条目');
    if (type === '1' || type === '2') throw new Error('拒绝链接条目');
    if (type !== '0' && type !== '\0' && type !== '5') throw new Error('拒绝不支持的 tar 条目类型: ' + type);

    let rel = cstr(block, 0, 100);
    const prefix = cstr(block, 345, 155);
    if (prefix) rel = prefix + '/' + rel;
    if (pendingLongName) { rel = pendingLongName; pendingLongName = null; }
    if (pendingPax && pendingPax.path) rel = pendingPax.path;
    if (pendingPax && pendingPax.linkpath) throw new Error('拒绝链接条目');
    pendingPax = null;

    const safe = spec.isSafeRelativePath(rel);
    if (!safe) throw new Error('归档包含非法路径: ' + rel);
    if (type === '5') continue;
    if (!spec.isAllowedPath(safe)) throw new Error('归档包含白名单外文件: ' + safe);
    if (seen.has(safe)) throw new Error('归档包含重复文件: ' + safe);
    seen.add(safe);
    if (size > limits.maxFileBytes) throw new Error('归档单文件超过上限: ' + safe);
    totalBytes += size;
    if (entries.length + 1 > limits.maxFiles) throw new Error('归档文件数超过上限');
    if (totalBytes > limits.maxExtractedBytes) throw new Error('归档解压总量超过上限');
    entries.push({ path: safe, size, data, type });
  }
  if (!entries.length) throw new Error('归档为空');
  return entries;
}

function gunzipArchive(archivePath, limits = spec.LIMITS) {
  const st = fs.statSync(archivePath);
  if (st.size > limits.maxArchiveBytes) throw new Error('压缩包超过大小上限');
  const raw = fs.readFileSync(archivePath);
  let tarBuf;
  try {
    tarBuf = zlib.gunzipSync(raw, { maxOutputLength: limits.maxExtractedBytes + limits.maxFiles * BLOCK + 1024 * 1024 });
  } catch (e) {
    throw new Error('归档解压失败: ' + (e && e.message ? e.message : e));
  }
  return parseTar(tarBuf, limits);
}

function inspectArchive(archivePath, limits = spec.LIMITS) {
  const entries = gunzipArchive(archivePath, limits);
  const manifestEntry = entries.find((e) => e.path === 'RELEASE.json');
  if (!manifestEntry) throw new Error('归档缺少 RELEASE.json');
  let manifestRaw;
  try {
    manifestRaw = JSON.parse(manifestEntry.data.toString('utf8'));
  } catch {
    throw new Error('RELEASE.json 不是合法 JSON');
  }
  const v = spec.validateManifest(manifestRaw);
  if (!v.ok) throw new Error(v.error);
  if (manifestRaw.entry !== 'server.js') throw new Error('RELEASE.json entry 非法');
  if (!entries.some((e) => e.path === manifestRaw.entry)) throw new Error('归档缺少入口文件 ' + manifestRaw.entry);
  if (!entries.some((e) => e.path === 'package.json')) throw new Error('归档缺少 package.json');
  return { manifest: v.manifest, entries };
}

function extractArchive(archivePath, destDir, limits = spec.LIMITS) {
  const { manifest, entries } = inspectArchive(archivePath, limits);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });
  for (const e of entries) {
    const target = path.resolve(root, ...e.path.split('/'));
    if (target !== root && !target.startsWith(root + path.sep)) throw new Error('解压路径越界: ' + e.path);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, e.data, { flag: 'wx', mode: 0o644 });
  }
  return { manifest, fileCount: entries.length };
}

module.exports = { packTar, parseTar, inspectArchive, extractArchive, gunzipArchive };
