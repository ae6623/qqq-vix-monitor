'use strict';

/* 数据库持久快照：完整性校验 + sha256 + 元数据 + 保留策略；与现有临时导出下载并存。 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const BACKUP_DIR = path.join(db.DATA_DIR, 'backup-db');
const SNAPSHOT_DIR = path.join(BACKUP_DIR, 'snapshots');
const AUTO_KEEP_COUNT = 7;
const AUTO_KEEP_DAYS = 14;
const TOTAL_KEEP_MAX = 24;
const META_SUFFIX = '.json';

function stamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function ensureSnapshotDir() {
  fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
}

function writeSnapshotAtomic(target, reason, mode, integrity, size, sha256) {
  return {
    name: path.basename(target),
    file: target,
    size,
    sha256,
    mode,
    integrity,
    reason: String(reason || 'manual'),
    createdAt: new Date().toISOString(),
  };
}

/**
 * 生成持久快照到 data/backup-db/snapshots/。
 * @param {string} reason 例如 scheduled / manual / pre-deploy:<releaseId>
 */
function createSnapshot(reason = 'manual') {
  db.init();
  ensureSnapshotDir();
  const d = new Date();
  const ts = stamp(d);
  let base = `dashboard-${ts}.db`;
  if (fs.existsSync(path.join(SNAPSHOT_DIR, base))) {
    const ms = String(d.getUTCMilliseconds()).padStart(3, '0');
    let n = 0;
    do {
      base = `dashboard-${ts}-${ms}${n ? '-' + n : ''}.db`;
      n += 1;
    } while (fs.existsSync(path.join(SNAPSHOT_DIR, base)));
  }
  const target = path.join(SNAPSHOT_DIR, base);
  db.checkpoint();
  let mode = 'vacuum';
  try {
    db.vacuumInto(target);
  } catch {
    mode = 'copy';
    try { fs.unlinkSync(target); } catch { /* ignore */ }
    fs.copyFileSync(db.DB_FILE, target);
  }
  const check = db.integrityCheck(target);
  if (check !== 'ok') {
    try { fs.unlinkSync(target); } catch { /* ignore */ }
    throw new Error('备份完整性校验失败: ' + check);
  }
  const size = fs.statSync(target).size;
  const sha256 = sha256File(target);
  const meta = writeSnapshotAtomic(target, reason, mode, check, size, sha256);
  try {
    fs.writeFileSync(target + META_SUFFIX, JSON.stringify(meta, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch { /* 元数据失败不影响快照本身 */ }
  pruneSnapshots();
  return { ...meta, cleanup: () => {} };
}

function readMeta(file) {
  try {
    const obj = JSON.parse(fs.readFileSync(file + META_SUFFIX, 'utf8'));
    if (obj && typeof obj === 'object') return obj;
  } catch { /* ignore */ }
  return null;
}

function listSnapshots() {
  let names = [];
  try { names = fs.readdirSync(SNAPSHOT_DIR).filter((n) => n.endsWith('.db')); } catch { return []; }
  const out = [];
  for (const name of names) {
    const file = path.join(SNAPSHOT_DIR, name);
    let st;
    try { st = fs.statSync(file); } catch { continue; }
    if (!st.isFile()) continue;
    const meta = readMeta(file);
    out.push({
      name,
      size: st.size,
      createdAt: meta && meta.createdAt ? meta.createdAt : new Date(st.mtimeMs).toISOString(),
      sha256: meta ? meta.sha256 : '',
      integrity: meta ? meta.integrity : '',
      mode: meta ? meta.mode : '',
      reason: meta && meta.reason ? meta.reason : 'unknown',
    });
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function resolveSnapshot(name) {
  if (!/^dashboard-[0-9T-]+\.db$/.test(String(name || ''))) return null;
  const file = path.join(SNAPSHOT_DIR, path.basename(name));
  if (!fs.existsSync(file)) return null;
  return file;
}

function pruneSnapshots(now = Date.now()) {
  const list = listSnapshots();
  const remove = new Set();
  const auto = list.filter((s) => String(s.reason).startsWith('scheduled'));
  const manual = list.filter((s) => !String(s.reason).startsWith('scheduled'));
  const nowMs = now;
  // 先按总上限裁剪：保留最新 1 份，其次策略裁剪其他
  if (list.length > TOTAL_KEEP_MAX) {
    for (const s of list.slice(TOTAL_KEEP_MAX)) remove.add(s.name);
  }
  // 自动快照：每天最多 1 份（保留最新），且最多保留 AUTO_KEEP_COUNT 份 / AUTO_KEEP_DAYS 天
  const byDay = new Map();
  for (const s of auto) {
    const day = String(s.createdAt).slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, s);
    else remove.add(s.name);
  }
  const autoLatest = Array.from(byDay.values());
  autoLatest.slice(AUTO_KEEP_COUNT).forEach((s) => remove.add(s.name));
  for (const s of autoLatest) {
    const t = Date.parse(s.createdAt);
    if (Number.isFinite(t) && nowMs - t > AUTO_KEEP_DAYS * 24 * 3600 * 1000 && autoLatest[0] !== s) remove.add(s.name);
  }
  for (const s of manual) {
    const t = Date.parse(s.createdAt);
    if (Number.isFinite(t) && nowMs - t > 30 * 24 * 3600 * 1000 && manual[0] !== s) remove.add(s.name);
  }
  let removed = 0;
  for (const name of remove) {
    try { fs.unlinkSync(path.join(SNAPSHOT_DIR, name)); } catch { /* ignore */ }
    try { fs.unlinkSync(path.join(SNAPSHOT_DIR, name + META_SUFFIX)); } catch { /* ignore */ }
    removed += 1;
  }
  return removed;
}

function hasAutoSnapshotForDay(dayKey) {
  return listSnapshots().some((s) => String(s.reason).startsWith('scheduled') && String(s.createdAt).slice(0, 10) === dayKey);
}

module.exports = {
  BACKUP_DIR,
  SNAPSHOT_DIR,
  createSnapshot,
  listSnapshots,
  resolveSnapshot,
  pruneSnapshots,
  hasAutoSnapshotForDay,
  sha256File,
};
