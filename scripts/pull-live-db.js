#!/usr/bin/env node
'use strict';

/**
 * 从线上拉取 SQLite 数据库备份。
 * 用法：
 *   node scripts/pull-live-db.js --base=https://luoyu.app.workbuddy.host --token=<DB_BACKUP_TOKEN>
 *   LIVE_DB_TOKEN=<token> node scripts/pull-live-db.js [--out=data/backup-live/xxx.db]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};

const BASE = arg('base', process.env.LIVE_BASE || 'https://luoyu.app.workbuddy.host').replace(/\/+$/, '');
const TOKEN = arg('token', process.env.LIVE_DB_TOKEN || '').trim();
if (!TOKEN) {
  console.error('缺少 --token=... 或环境变量 LIVE_DB_TOKEN');
  process.exit(1);
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

async function main() {
  const out = arg('out', path.join(DATA_DIR, 'backup-live', `dashboard-${stamp()}.db`));
  const url = BASE + '/api/db/backup/' + encodeURIComponent(TOKEN);
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'X-DB-Backup-Token': TOKEN,
      Cookie: `db_backup_token=${encodeURIComponent(TOKEN)}`,
      Accept: 'application/vnd.sqlite3',
    },
  });
  if (!res.ok) {
    let msg = '';
    try { msg = await res.text(); } catch { /* ignore */ }
    throw new Error(`HTTP ${res.status} ${msg.slice(0, 300)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const magic = 'SQLite format 3\0';
  if (buf.length < 100 || buf.slice(0, 16).toString('latin1') !== magic) {
    throw new Error('响应不是合法的 SQLite 文件');
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  console.log(JSON.stringify({
    ok: true,
    file: out,
    bytes: buf.length,
    sha256: hash,
    headerSha256: res.headers.get('x-db-backup-sha256'),
    mode: res.headers.get('x-db-backup-mode'),
    integrity: res.headers.get('x-db-backup-integrity'),
  }, null, 2));
}

main().catch((e) => {
  console.error('[pull-live-db] 失败:', e && (e.message || e));
  process.exit(1);
});
