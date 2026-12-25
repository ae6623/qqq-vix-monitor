'use strict';

/* 服务端中间件：通用响应/ETag/静态文件/JSON 读取 + 缓存 JSON 路由工厂（原样搬移自 server.js）。 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const COMPRESSIBLE_RE = /^(?:text\/|application\/(?:javascript|json)|image\/svg\+xml)/i;
const COMPRESS_MIN_BYTES = 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function etagOf(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `W/"${str.length.toString(16)}-${h.toString(16)}"`;
}

function pickEncoding(req) {
  const ae = req && req.headers ? String(req.headers['accept-encoding'] || '') : '';
  if (!ae) return '';
  if (/\bbr\b/i.test(ae)) return 'br';
  if (/\bgzip\b/i.test(ae)) return 'gzip';
  return '';
}

function compressBody(buf, encoding) {
  if (encoding === 'br') {
    return zlib.brotliCompressSync(buf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
    });
  }
  if (encoding === 'gzip') {
    return zlib.gzipSync(buf, { level: 6 });
  }
  return buf;
}

function send(res, status, body, type, extraHeaders) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  });
  res.end(body);
}

function sendCompressed(req, res, status, body, type, extraHeaders) {
  const ct = type || 'application/json; charset=utf-8';
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body == null ? '' : body), 'utf8');
  const headers = {
    'Content-Type': ct,
    'Cache-Control': 'no-store',
    ...(extraHeaders || {}),
  };
  const enc = COMPRESSIBLE_RE.test(ct) && buf.length >= COMPRESS_MIN_BYTES ? pickEncoding(req) : '';
  if (enc) {
    const out = compressBody(buf, enc);
    headers['Content-Encoding'] = enc;
    headers.Vary = headers.Vary ? `${headers.Vary}, Accept-Encoding` : 'Accept-Encoding';
    headers['Content-Length'] = out.length;
    res.writeHead(status, headers);
    return res.end(out);
  }
  res.writeHead(status, headers);
  return res.end(buf);
}

function serveFile(req, res, filePath) {
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'not found', 'text/plain');
    const etag = `W/"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
    const inm = req && req.headers ? req.headers['if-none-match'] : '';
    if (inm && String(inm).split(',').map((x) => x.trim()).includes(etag)) {
      res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding' });
      return res.end();
    }
    fs.readFile(filePath, (err2, data) => {
      if (err2) return send(res, 404, 'not found', 'text/plain');
      const ext = path.extname(filePath).toLowerCase();
      sendCompressed(req, res, 200, data, MIME[ext] || 'application/octet-stream', {
        ETag: etag,
        'Cache-Control': 'no-cache',
      });
    });
  });
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        const obj = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(obj && typeof obj === 'object' ? obj : {});
      } catch {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/* 统一数据接口 JSON 缓存工厂：保持原样板的状态码、响应头、错误体与 key 指纹口径。 */
function createCachedJsonRoute({ fetcher, cacheKey, send: sendFn }) {
  let cache = { key: '', body: '' };
  return async (url, res) => {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await fetcher({ force });
      const key = cacheKey(out);
      if (cache.key !== key) cache = { key, body: JSON.stringify(out) };
      return sendFn(res, 200, cache.body);
    } catch (e) {
      return sendFn(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  };
}

module.exports = { MIME, etagOf, send, sendCompressed, pickEncoding, compressBody, serveFile, readJsonBody, createCachedJsonRoute };
