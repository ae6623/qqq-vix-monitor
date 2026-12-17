'use strict';

/**
 * 本地存储层：优先 SQLite（Node 22 内置 node:sqlite，免编译），
 * 老版本 Node 自动退回 JSON 文件，保证功能不中断。
 *
 * 设计目标：
 *  1. 首屏只读库，零网络请求
 *  2. 日线数据按天存，12 小时才回源一次
 *  3. 波动率快照 30 分钟刷新，落库供重启后秒开
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_FILE = path.join(DATA_DIR, 'dashboard.db');
const JSON_KV_DIR = path.join(DATA_DIR, 'kv');

let db = null;
let mode = 'sqlite';
let ready = false;

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function jsonKvPath(key) {
  return path.join(JSON_KV_DIR, key.replace(/[^\w.-]/g, '_') + '.json');
}

function init() {
  if (ready) return db;
  ensureDir();
  try {
    const { DatabaseSync } = require('node:sqlite');
    db = new DatabaseSync(DB_FILE);
    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS daily_closes (
        symbol TEXT NOT NULL,
        day TEXT NOT NULL,
        close REAL NOT NULL,
        PRIMARY KEY (symbol, day)
      );
      CREATE TABLE IF NOT EXISTS daily_meta (
        symbol TEXT PRIMARY KEY,
        fetched_at INTEGER NOT NULL
      );
    `);
    mode = 'sqlite';
  } catch (e) {
    db = null;
    mode = 'json';
    console.warn('[db] node:sqlite 不可用，退回 JSON 文件存储:', e.message);
    try {
      if (!fs.existsSync(JSON_KV_DIR)) fs.mkdirSync(JSON_KV_DIR, { recursive: true });
    } catch {}
  }
  ready = true;
  migrateFromJsonFiles();
  return db;
}

/* ---------------- KV：快照 / 情绪指数 / 叠加图 ---------------- */

function kvGet(key) {
  init();
  try {
    if (db) {
      const row = db.prepare('SELECT payload, updated_at FROM kv WHERE key = ?').get(key);
      if (!row) return null;
      return { value: JSON.parse(row.payload), updatedAt: Number(row.updated_at) };
    }
    const raw = fs.readFileSync(jsonKvPath(key), 'utf8');
    const j = JSON.parse(raw);
    return { value: j.value, updatedAt: Number(j.updatedAt) || 0 };
  } catch {
    return null;
  }
}

function kvSet(key, value) {
  init();
  const at = Date.now();
  try {
    if (db) {
      db.prepare(
        'INSERT INTO kv (key, payload, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
      ).run(key, JSON.stringify(value), at);
    } else {
      if (!fs.existsSync(JSON_KV_DIR)) fs.mkdirSync(JSON_KV_DIR, { recursive: true });
      fs.writeFileSync(jsonKvPath(key), JSON.stringify({ value, updatedAt: at }));
    }
    return true;
  } catch (e) {
    console.warn('[db] kvSet 失败', key, e.message);
    return false;
  }
}

/** 供同步脚本回写快照时间（updated_at 用数据本身的时间，避免用拉取时刻掩盖陈旧数据） */
function kvSetAt(key, payloadJson, at) {
  init();
  const ts = Number.isFinite(Number(at)) && Number(at) > 0 ? Number(at) : Date.now();
  try {
    if (db) {
      db.prepare(
        'INSERT INTO kv (key, payload, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at'
      ).run(key, payloadJson, ts);
    } else {
      if (!fs.existsSync(JSON_KV_DIR)) fs.mkdirSync(JSON_KV_DIR, { recursive: true });
      fs.writeFileSync(jsonKvPath(key), JSON.stringify({ value: JSON.parse(payloadJson), updatedAt: ts }));
    }
    return true;
  } catch (e) {
    console.warn('[db] kvSetAt 失败', key, e.message);
    return false;
  }
}

function checkpoint() {
  init();
  if (db) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

/* ---------------- 日线：按天累积，只增不改 ---------------- */

function dailyGet(symbol) {
  init();
  const empty = { closes: {}, fetchedAt: null };
  try {
    if (db) {
      const rows = db.prepare('SELECT day, close FROM daily_closes WHERE symbol = ? ORDER BY day').all(symbol);
      if (!rows.length) return empty;
      const closes = {};
      for (const r of rows) closes[r.day] = Number(r.close);
      const meta = db.prepare('SELECT fetched_at FROM daily_meta WHERE symbol = ?').get(symbol);
      return { closes, fetchedAt: meta ? Number(meta.fetched_at) : null };
    }
    const p = path.join(JSON_KV_DIR, 'daily-' + symbol.replace(/[^\w]/g, '_') + '.json');
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return { closes: j.closes || {}, fetchedAt: j.fetchedAt ? Date.parse(j.fetchedAt) : null };
  } catch {
    return empty;
  }
}

function dailyPut(symbol, closes, fetchedAt) {
  init();
  const at = fetchedAt || Date.now();
  try {
    if (db) {
      const stmt = db.prepare(
        'INSERT INTO daily_closes (symbol, day, close) VALUES (?, ?, ?) ' +
        'ON CONFLICT(symbol, day) DO UPDATE SET close = excluded.close'
      );
      db.exec('BEGIN');
      try {
        for (const [day, close] of Object.entries(closes || {})) {
          if (!Number.isFinite(Number(close)) || Number(close) <= 0) continue;
          stmt.run(symbol, day, Number(close));
        }
        db.prepare(
          'INSERT INTO daily_meta (symbol, fetched_at) VALUES (?, ?) ' +
          'ON CONFLICT(symbol) DO UPDATE SET fetched_at = excluded.fetched_at'
        ).run(symbol, at);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    } else {
      if (!fs.existsSync(JSON_KV_DIR)) fs.mkdirSync(JSON_KV_DIR, { recursive: true });
      const p = path.join(JSON_KV_DIR, 'daily-' + symbol.replace(/[^\w]/g, '_') + '.json');
      fs.writeFileSync(p, JSON.stringify({ closes, fetchedAt: new Date(at).toISOString() }));
    }
    return true;
  } catch (e) {
    console.warn('[db] dailyPut 失败', symbol, e.message);
    return false;
  }
}

/* ---------------- 首次启动：把已有 JSON 数据搬进库 ---------------- */

function migrateFromJsonFiles() {
  try {
    // 1. 波动率快照
    if (!kvGet('vol-snapshot')) {
      const p = path.join(DATA_DIR, 'vol', 'latest.json');
      if (fs.existsSync(p)) {
        const snap = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (snap && snap.spot) {
          kvSet('vol-snapshot', snap);
          console.log('[db] 已迁移波动率快照', snap.generatedAt);
        }
      }
    }

    // 2. 情绪指数
    if (!kvGet('fear-greed')) {
      const p = path.join(DATA_DIR, 'vol', 'fear-greed.json');
      if (fs.existsSync(p)) {
        const fg = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (fg && Number.isFinite(Number(fg.score))) {
          const at = fg.fetchedAt ? Date.parse(fg.fetchedAt) : Date.now();
          kvSet('fear-greed', { ...fg, _at: at });
          console.log('[db] 已迁移情绪指数', fg.score);
        }
      }
    }

    // 3. 日线
    const volDir = path.join(DATA_DIR, 'vol');
    let files = [];
    try {
      files = fs.readdirSync(volDir).filter((f) => /^daily-store-.*\.json$/.test(f));
    } catch {}
    for (const f of files) {
      try {
        const saved = JSON.parse(fs.readFileSync(path.join(volDir, f), 'utf8'));
        if (!saved || !saved.closes) continue;
        const symbol = saved.symbol || f.replace(/^daily-store-/, '').replace(/\.json$/, '');
        const existing = dailyGet(symbol);
        if (Object.keys(existing.closes).length > 0) continue;
        const at = saved.fetchedAt ? Date.parse(saved.fetchedAt) : Date.now();
        dailyPut(symbol, saved.closes, at);
        console.log('[db] 已迁移日线', symbol, Object.keys(saved.closes).length, '天');
      } catch {}
    }
  } catch (e) {
    console.warn('[db] 迁移失败:', e.message);
  }
}

function info() {
  init();
  return {
    mode,
    file: mode === 'sqlite' ? DB_FILE : JSON_KV_DIR,
    sizes: (() => {
      try {
        if (db) {
          const kv = db.prepare('SELECT COUNT(*) c FROM kv').get();
          const dc = db.prepare('SELECT COUNT(*) c FROM daily_closes').get();
          return { kv: Number(kv.c), dailyRows: Number(dc.c) };
        }
      } catch {}
      return null;
    })(),
  };
}

module.exports = {
  init, kvGet, kvSet, kvSetAt, checkpoint, dailyGet, dailyPut, info,
  DATA_DIR, DB_FILE,
};
