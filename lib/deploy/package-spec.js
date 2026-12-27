'use strict';

/* 部署制品规格单一来源：路径白名单、体积限制、清单与 ID 校验。 */

const LIMITS = {
  maxArchiveBytes: 64 * 1024 * 1024,
  maxExtractedBytes: 160 * 1024 * 1024,
  maxFiles: 5000,
  maxFileBytes: 32 * 1024 * 1024,
  uploadTtlMs: 24 * 3600 * 1000,
  maxFieldBytes: 16 * 1024,
};

const ALLOWED_EXACT = new Set([
  'RELEASE.json',
  'package.json',
  'server.js',
  'scripts/backtest-kline-analog.js',
]);
const ALLOWED_PREFIXES = ['server/', 'lib/', 'public/'];

const DENY_BASENAME_RE = /^(?:\.env(?:\..*)?|.*\.(?:pem|key|p12|pfx)|credentials.*|.*secret.*)$/i;
const UPLOAD_ID_RE = /^up_\d{8}T\d{9}Z_[0-9a-f]{16}$/;
const RELEASE_ID_RE = /^\d{8}-\d{6}-[0-9a-f]{7,40}-[0-9a-f]{6,16}$/;
const COMMIT_RE = /^[0-9a-f]{7,40}$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const SNAPSHOT_NAME_RE = /^dashboard-[0-9T-]+\.db$/;

function isSafeRelativePath(raw) {
  const p = String(raw || '');
  if (!p || p.length > 240) return null;
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return null;
  const segs = p.split('/');
  for (const s of segs) {
    if (!s || s === '.' || s === '..') return null;
    if (/[\x00-\x1f]/.test(s)) return null;
  }
  return segs.join('/');
}

function isAllowedPath(raw) {
  const p = isSafeRelativePath(raw);
  if (!p) return false;
  const segs = p.split('/');
  const base = segs[segs.length - 1];
  if (DENY_BASENAME_RE.test(base)) return false;
  if (segs[0] === 'data' || segs.some((s) => s === '.git' || s === 'node_modules')) return false;
  if (ALLOWED_EXACT.has(p)) return true;
  return ALLOWED_PREFIXES.some((pre) => p.startsWith(pre));
}

function isUploadId(v) {
  return UPLOAD_ID_RE.test(String(v || ''));
}

function isReleaseId(v) {
  return RELEASE_ID_RE.test(String(v || ''));
}

function isCommit(v) {
  return COMMIT_RE.test(String(v || ''));
}

function isSha256(v) {
  return SHA256_RE.test(String(v || ''));
}

function isSnapshotName(v) {
  return SNAPSHOT_NAME_RE.test(String(v || ''));
}

function validateManifest(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, error: 'RELEASE.json 不是对象' };
  const name = String(obj.name || '').trim();
  const version = String(obj.version || '').trim();
  const releaseId = String(obj.releaseId || '').trim();
  const commit = String(obj.commit || '').trim().toLowerCase();
  const entry = String(obj.entry || '').trim();
  const builtAt = String(obj.builtAt || '').trim();
  if (!name || name.length > 80) return { ok: false, error: 'RELEASE.json name 非法' };
  if (!version || version.length > 40) return { ok: false, error: 'RELEASE.json version 非法' };
  if (!isReleaseId(releaseId)) return { ok: false, error: 'RELEASE.json releaseId 非法' };
  if (!isCommit(commit)) return { ok: false, error: 'RELEASE.json commit 非法' };
  if (entry !== 'server.js') return { ok: false, error: 'RELEASE.json entry 必须为 server.js' };
  if (!builtAt || Number.isNaN(Date.parse(builtAt))) return { ok: false, error: 'RELEASE.json builtAt 非法' };
  return {
    ok: true,
    manifest: {
      name,
      version,
      releaseId,
      commit,
      entry,
      builtAt,
      node: String(obj.node || ''),
      fileCount: Number(obj.fileCount) || 0,
    },
  };
}

function makeReleaseId(commit, now = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}-${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}`;
  const c = String(commit || '').toLowerCase().replace(/[^0-9a-f]/g, '').slice(0, 7).padEnd(7, '0') || '0000000';
  const rnd = require('crypto').randomBytes(4).toString('hex');
  return `${stamp}-${c}-${rnd}`;
}

function makeUploadId(now = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  const ms = String(now.getUTCMilliseconds()).padStart(3, '0');
  const stamp = `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}T${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}${ms}Z`;
  return `up_${stamp}_${require('crypto').randomBytes(8).toString('hex')}`;
}

module.exports = {
  LIMITS,
  ALLOWED_EXACT,
  ALLOWED_PREFIXES,
  isSafeRelativePath,
  isAllowedPath,
  isUploadId,
  isReleaseId,
  isCommit,
  isSha256,
  isSnapshotName,
  validateManifest,
  makeReleaseId,
  makeUploadId,
};
