'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const config = require('./config');

const BACKUP_DIR = path.join(db.DATA_DIR, 'backup-db');
const TOKEN_ENV = 'DB_BACKUP_TOKEN';

function tokenFromRequest(req, url) {
  const auth = String((req.headers && req.headers.authorization) || '');
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  const hdr = req.headers && req.headers['x-db-backup-token'];
  if (hdr) return String(hdr).trim();
  const q = url && url.searchParams ? url.searchParams.get('token') : '';
  return q ? String(q).trim() : '';
}

function configuredToken() {
  return String(config.getConfig(TOKEN_ENV) || process.env[TOKEN_ENV] || '').trim();
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function auth(req, url) {
  const expected = configuredToken();
  if (!expected) return { ok: false, status: 503, error: 'DB 备份未启用：请先在设置面板配置 DB_BACKUP_TOKEN' };
  const given = tokenFromRequest(req, url);
  if (!given || !safeEqual(given, expected)) return { ok: false, status: 401, error: '无效的备份令牌' };
  return { ok: true };
}

function stamp() {
  const d = new Date();
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function exportBackup() {
  db.init();
  const ts = stamp();
  const dir = path.join(BACKUP_DIR, ts);
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, `dashboard-${ts}.db`);
  db.checkpoint();
  let mode = 'vacuum';
  try {
    db.vacuumInto(target);
  } catch (e) {
    mode = 'copy';
    try { fs.unlinkSync(target); } catch { /* ignore */ }
    fs.copyFileSync(db.DB_FILE, target);
  }
  const check = db.integrityCheck(target);
  if (check !== 'ok') {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
    throw new Error('备份完整性校验失败: ' + check);
  }
  const size = fs.statSync(target).size;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  const cleanup = () => {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  };
  return {
    file: target,
    dir,
    filename: `dashboard-${ts}.db`,
    size,
    sha256: hash,
    mode,
    integrity: check,
    cleanup,
  };
}

function enabled() {
  return !!configuredToken();
}

module.exports = { BACKUP_DIR, TOKEN_ENV, auth, exportBackup, enabled, configuredToken };
