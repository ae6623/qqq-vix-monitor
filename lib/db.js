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
const appPaths = require('./app-paths');

const DATA_DIR = appPaths.DATA_DIR;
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
      CREATE TABLE IF NOT EXISTS analytics_pv (
        day TEXT NOT NULL,
        path TEXT NOT NULL,
        pv INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (day, path)
      );
      CREATE TABLE IF NOT EXISTS analytics_clicks (
        day TEXT NOT NULL,
        path TEXT NOT NULL,
        target TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        clicks INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (day, path, target, label)
      );
      CREATE TABLE IF NOT EXISTS analytics_visitors (
        day TEXT NOT NULL,
        visitor TEXT NOT NULL,
        first_ts INTEGER NOT NULL,
        last_ts INTEGER NOT NULL,
        pv INTEGER NOT NULL DEFAULT 0,
        ip TEXT NOT NULL DEFAULT '',
        ua TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (day, visitor)
      );
      CREATE TABLE IF NOT EXISTS analytics_visits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        visitor TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        ua TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL,
        referer TEXT NOT NULL DEFAULT '',
        title TEXT NOT NULL DEFAULT '',
        session TEXT NOT NULL DEFAULT '',
        prev_path TEXT NOT NULL DEFAULT '',
        theme TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS analytics_exposures (
        day TEXT NOT NULL,
        path TEXT NOT NULL,
        target TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        exposures INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (day, path, target, label)
      );
      CREATE TABLE IF NOT EXISTS analytics_module_clicks (
        day TEXT NOT NULL,
        path TEXT NOT NULL,
        target TEXT NOT NULL,
        label TEXT NOT NULL DEFAULT '',
        clicks INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL,
        PRIMARY KEY (day, path, target, label)
      );
      CREATE TABLE IF NOT EXISTS analytics_copies (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        visitor TEXT NOT NULL,
        ip TEXT NOT NULL DEFAULT '',
        ua TEXT NOT NULL DEFAULT '',
        path TEXT NOT NULL,
        target TEXT NOT NULL DEFAULT '',
        label TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS market_facts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        session TEXT NOT NULL DEFAULT '',
        state_hash TEXT NOT NULL DEFAULT '',
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        kind TEXT NOT NULL,
        severity TEXT NOT NULL,
        dedup_key TEXT NOT NULL,
        title TEXT NOT NULL,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        resolution TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS agent_runs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ts INTEGER NOT NULL,
        day TEXT NOT NULL,
        phase TEXT NOT NULL,
        trigger_event_id INTEGER,
        model TEXT NOT NULL DEFAULT '',
        tokens_in INTEGER NOT NULL DEFAULT 0,
        tokens_out INTEGER NOT NULL DEFAULT 0,
        steps TEXT NOT NULL DEFAULT '[]',
        output TEXT NOT NULL DEFAULT '{}',
        duration_ms INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_analytics_visits_id_desc ON analytics_visits (id DESC);
      CREATE INDEX IF NOT EXISTS idx_analytics_visits_day ON analytics_visits (day);
      CREATE INDEX IF NOT EXISTS idx_analytics_copies_day ON analytics_copies (day);
      CREATE INDEX IF NOT EXISTS idx_analytics_copies_id_desc ON analytics_copies (id DESC);
      CREATE INDEX IF NOT EXISTS idx_market_facts_ts ON market_facts (ts DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_events_ts ON agent_events (ts DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_events_dedup ON agent_events (dedup_key, ts DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_runs_ts ON agent_runs (ts DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_runs_day ON agent_runs (day);
      CREATE TABLE IF NOT EXISTS market_bars (
        symbol     TEXT NOT NULL,
        freq       TEXT NOT NULL DEFAULT '1d',
        trade_date TEXT NOT NULL,
        open       REAL,
        high       REAL,
        low        REAL,
        close      REAL NOT NULL,
        adj_close  REAL,
        volume     REAL,
        amount     REAL,
        source     TEXT NOT NULL DEFAULT '',
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY (symbol, freq, trade_date)
      );
      CREATE INDEX IF NOT EXISTS idx_market_bars_sym_freq ON market_bars (symbol, freq, trade_date DESC);
      CREATE TABLE IF NOT EXISTS macro_series (
        series_id  TEXT NOT NULL,
        obs_date   TEXT NOT NULL,
        value      REAL NOT NULL,
        unit       TEXT NOT NULL DEFAULT '',
        meta_json  TEXT NOT NULL DEFAULT '',
        source     TEXT NOT NULL DEFAULT '',
        fetched_at INTEGER NOT NULL,
        PRIMARY KEY (series_id, obs_date)
      );
      CREATE INDEX IF NOT EXISTS idx_macro_series_id ON macro_series (series_id, obs_date DESC);
      CREATE TABLE IF NOT EXISTS data_assets (
        asset_id       TEXT PRIMARY KEY,
        layer          TEXT NOT NULL,
        storage_ref    TEXT NOT NULL DEFAULT '',
        schema_version INTEGER NOT NULL DEFAULT 1,
        quality_status TEXT NOT NULL DEFAULT 'missing',
        source_used    TEXT NOT NULL DEFAULT '',
        as_of          TEXT NOT NULL DEFAULT '',
        payload_bytes  INTEGER NOT NULL DEFAULT 0,
        record_count   INTEGER NOT NULL DEFAULT 0,
        digest         TEXT NOT NULL DEFAULT '',
        last_run_id    INTEGER,
        updated_at     INTEGER NOT NULL DEFAULT 0,
        last_error     TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS data_lineage_runs (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        trace_id       TEXT NOT NULL,
        parent_run_id  INTEGER,
        asset_id       TEXT NOT NULL,
        layer          TEXT NOT NULL,
        trigger_type   TEXT NOT NULL,
        source_used    TEXT NOT NULL DEFAULT '',
        status         TEXT NOT NULL,
        started_at     INTEGER NOT NULL,
        finished_at    INTEGER NOT NULL,
        duration_ms    INTEGER NOT NULL DEFAULT 0,
        rows_in        INTEGER NOT NULL DEFAULT 0,
        rows_out       INTEGER NOT NULL DEFAULT 0,
        upstream_refs  TEXT NOT NULL DEFAULT '[]',
        diff_json      TEXT NOT NULL DEFAULT '{}',
        error          TEXT NOT NULL DEFAULT ''
      );
      CREATE INDEX IF NOT EXISTS idx_lineage_runs_asset ON data_lineage_runs (asset_id, started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_lineage_runs_trace ON data_lineage_runs (trace_id, started_at ASC);
      CREATE TABLE IF NOT EXISTS data_asset_versions (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        asset_id     TEXT NOT NULL,
        run_id       INTEGER NOT NULL,
        as_of        TEXT NOT NULL DEFAULT '',
        digest       TEXT NOT NULL DEFAULT '',
        summary_json TEXT NOT NULL DEFAULT '{}',
        created_at   INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_asset_ver_lookup ON data_asset_versions (asset_id, created_at DESC);
    `);
    const visitCols = db.prepare('PRAGMA table_info(analytics_visits)').all().map((r) => r.name);
    if (!visitCols.includes('session')) {
      db.exec("ALTER TABLE analytics_visits ADD COLUMN session TEXT NOT NULL DEFAULT ''");
    }
    if (!visitCols.includes('prev_path')) {
      db.exec("ALTER TABLE analytics_visits ADD COLUMN prev_path TEXT NOT NULL DEFAULT ''");
    }
    if (!visitCols.includes('theme')) {
      db.exec("ALTER TABLE analytics_visits ADD COLUMN theme TEXT NOT NULL DEFAULT ''");
    }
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

/** 只读 kv 元信息（不解析 payload），供 /api/cache/stats 汇总 */
function kvMeta(key) {
  init();
  try {
    if (db) {
      const row = db.prepare('SELECT updated_at, length(payload) AS size FROM kv WHERE key = ?').get(key);
      if (!row) return null;
      return { key, updatedAt: Number(row.updated_at) || 0, size: Number(row.size) || 0 };
    }
    const p = jsonKvPath(key);
    if (!fs.existsSync(p)) return null;
    const st = fs.statSync(p);
    let at = 0;
    try { at = Number(JSON.parse(fs.readFileSync(p, 'utf8')).updatedAt) || 0; } catch { at = 0; }
    return { key, updatedAt: at, size: st.size };
  } catch {
    return null;
  }
}

function kvMetaKeys(prefix = '') {
  init();
  const pre = String(prefix || '');
  try {
    if (db) {
      const rows = pre
        ? db.prepare('SELECT key, updated_at, length(payload) AS size FROM kv WHERE key LIKE ? ORDER BY key').all(pre + '%')
        : db.prepare('SELECT key, updated_at, length(payload) AS size FROM kv ORDER BY key').all();
      return rows.map((r) => ({ key: r.key, updatedAt: Number(r.updated_at) || 0, size: Number(r.size) || 0 }));
    }
    if (!fs.existsSync(JSON_KV_DIR)) return [];
    const out = [];
    for (const name of fs.readdirSync(JSON_KV_DIR)) {
      if (!name.endsWith('.json')) continue;
      const p = path.join(JSON_KV_DIR, name);
      try {
        const j = JSON.parse(fs.readFileSync(p, 'utf8'));
        const key = name.replace(/\.json$/, '');
        if (pre && !key.startsWith(pre)) continue;
        out.push({ key, updatedAt: Number(j.updatedAt) || 0, size: fs.statSync(p).size });
      } catch { /* ignore */ }
    }
    return out.sort((a, b) => a.key.localeCompare(b.key));
  } catch {
    return [];
  }
}

function checkpoint() {
  init();
  if (db) db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

function vacuumInto(file) {
  init();
  if (!db) return false;
  const dest = String(file || '');
  if (!dest) throw new Error('缺少备份目标路径');
  db.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
  return true;
}

function integrityCheck(file) {
  init();
  let conn = null;
  try {
    if (file && path.resolve(String(file)) !== path.resolve(DB_FILE)) {
      const { DatabaseSync } = require('node:sqlite');
      conn = new DatabaseSync(String(file), { readOnly: true });
    }
    const row = (conn || db).prepare('PRAGMA integrity_check').get();
    const val = row ? (row.integrity_check != null ? row.integrity_check : Object.values(row)[0]) : '';
    return String(val || '').toLowerCase();
  } catch (e) {
    return 'error: ' + (e && e.message ? e.message : e);
  } finally {
    try { if (conn) conn.close(); } catch { /* ignore */ }
  }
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

/* ---------------- 埋点：内存聚合后定时异步落库 ---------------- */

function clampInt(n) {
  const v = Number(n);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

function analyticsFlush(batch) {
  init();
  const pv = Array.isArray(batch && batch.pv) ? batch.pv : [];
  const clicks = Array.isArray(batch && batch.clicks) ? batch.clicks : [];
  const visitors = Array.isArray(batch && batch.visitors) ? batch.visitors : [];
  const visits = Array.isArray(batch && batch.visits) ? batch.visits : [];
  const exposures = Array.isArray(batch && batch.exposures) ? batch.exposures : [];
  const moduleClicks = Array.isArray(batch && batch.moduleClicks) ? batch.moduleClicks : [];
  const copies = Array.isArray(batch && batch.copies) ? batch.copies : [];
  const at = Date.now();
  try {
    if (db) {
      const pvStmt = db.prepare(
        'INSERT INTO analytics_pv (day, path, pv, updated_at) VALUES (?, ?, ?, ?) ' +
        'ON CONFLICT(day, path) DO UPDATE SET pv = pv + excluded.pv, updated_at = excluded.updated_at'
      );
      const clickStmt = db.prepare(
        'INSERT INTO analytics_clicks (day, path, target, label, clicks, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(day, path, target, label) DO UPDATE SET clicks = clicks + excluded.clicks, updated_at = excluded.updated_at'
      );
      const visitorStmt = db.prepare(
        'INSERT INTO analytics_visitors (day, visitor, first_ts, last_ts, pv, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(day, visitor) DO UPDATE SET ' +
        'first_ts = MIN(first_ts, excluded.first_ts), last_ts = MAX(last_ts, excluded.last_ts), ' +
        'pv = pv + excluded.pv, ip = excluded.ip, ua = excluded.ua'
      );
      const visitStmt = db.prepare(
        'INSERT INTO analytics_visits (ts, day, visitor, ip, ua, path, referer, title, session, prev_path, theme) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      const exposureStmt = db.prepare(
        'INSERT INTO analytics_exposures (day, path, target, label, exposures, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(day, path, target, label) DO UPDATE SET exposures = exposures + excluded.exposures, updated_at = excluded.updated_at'
      );
      const moduleClickStmt = db.prepare(
        'INSERT INTO analytics_module_clicks (day, path, target, label, clicks, updated_at) VALUES (?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(day, path, target, label) DO UPDATE SET clicks = clicks + excluded.clicks, updated_at = excluded.updated_at'
      );
      const copyStmt = db.prepare(
        'INSERT INTO analytics_copies (ts, day, visitor, ip, ua, path, target, label, content) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      db.exec('BEGIN');
      try {
        for (const r of pv) {
          if (!r || !r.day || !r.path || !clampInt(r.pv)) continue;
          pvStmt.run(String(r.day), String(r.path), clampInt(r.pv), at);
        }
        for (const r of clicks) {
          if (!r || !r.day || !r.path || !r.target || !clampInt(r.clicks)) continue;
          clickStmt.run(String(r.day), String(r.path), String(r.target), String(r.label || ''), clampInt(r.clicks), at);
        }
        for (const r of visitors) {
          if (!r || !r.day || !r.visitor || !clampInt(r.pv)) continue;
          visitorStmt.run(
            String(r.day), String(r.visitor), clampInt(r.firstTs) || at, clampInt(r.lastTs) || at,
            clampInt(r.pv), String(r.ip || ''), String(r.ua || '')
          );
        }
        for (const r of visits) {
          if (!r || !r.day || !r.visitor || !r.path) continue;
          visitStmt.run(
            clampInt(r.ts) || at, String(r.day), String(r.visitor), String(r.ip || ''),
            String(r.ua || ''), String(r.path), String(r.referer || ''), String(r.title || ''),
            String(r.session || ''), String(r.prev || ''), String(r.theme || '')
          );
        }
        for (const r of exposures) {
          if (!r || !r.day || !r.path || !r.target || !clampInt(r.exposures)) continue;
          exposureStmt.run(
            String(r.day), String(r.path), String(r.target), String(r.label || ''),
            clampInt(r.exposures), at
          );
        }
        for (const r of moduleClicks) {
          if (!r || !r.day || !r.path || !r.target || !clampInt(r.clicks)) continue;
          moduleClickStmt.run(
            String(r.day), String(r.path), String(r.target), String(r.label || ''),
            clampInt(r.clicks), at
          );
        }
        for (const r of copies) {
          if (!r || !r.day || !r.path || typeof r.content !== 'string') continue;
          copyStmt.run(
            clampInt(r.ts) || at, String(r.day), String(r.visitor || ''), String(r.ip || ''),
            String(r.ua || ''), String(r.path), String(r.target || ''), String(r.label || ''),
            String(r.content)
          );
        }
        db.exec('COMMIT');
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch {}
        throw e;
      }
      return true;
    }

    const cur = (kvGet('analytics-store') || {}).value || { pv: {}, clicks: {}, visitors: {}, visits: [] };
    cur.pv = cur.pv || {};
    cur.clicks = cur.clicks || {};
    cur.visitors = cur.visitors || {};
    cur.visits = Array.isArray(cur.visits) ? cur.visits : [];
    cur.exposures = cur.exposures || {};
    cur.moduleClicks = cur.moduleClicks || {};
    cur.copies = Array.isArray(cur.copies) ? cur.copies : [];
    for (const r of pv) {
      if (!r || !r.day || !r.path || !clampInt(r.pv)) continue;
      const k = JSON.stringify([r.day, r.path]);
      cur.pv[k] = (cur.pv[k] || 0) + clampInt(r.pv);
    }
    for (const r of clicks) {
      if (!r || !r.day || !r.path || !r.target || !clampInt(r.clicks)) continue;
      const k = JSON.stringify([r.day, r.path, r.target, String(r.label || '')]);
      cur.clicks[k] = (cur.clicks[k] || 0) + clampInt(r.clicks);
    }
    for (const r of visitors) {
      if (!r || !r.day || !r.visitor || !clampInt(r.pv)) continue;
      const k = JSON.stringify([r.day, r.visitor]);
      const old = cur.visitors[k];
      const firstTs = clampInt(r.firstTs) || at;
      const lastTs = clampInt(r.lastTs) || at;
      cur.visitors[k] = old
        ? {
          day: r.day, visitor: r.visitor, firstTs: Math.min(old.firstTs, firstTs),
          lastTs: Math.max(old.lastTs, lastTs), pv: old.pv + clampInt(r.pv),
          ip: String(r.ip || ''), ua: String(r.ua || ''),
        }
        : { day: r.day, visitor: r.visitor, firstTs, lastTs, pv: clampInt(r.pv), ip: String(r.ip || ''), ua: String(r.ua || '') };
    }
    for (const r of visits) {
      if (!r || !r.day || !r.visitor || !r.path) continue;
      cur.visits.push({
        ts: clampInt(r.ts) || at, day: r.day, visitor: r.visitor, ip: String(r.ip || ''),
        ua: String(r.ua || ''), path: r.path, referer: String(r.referer || ''),
        title: String(r.title || ''), session: String(r.session || ''), prev: String(r.prev || ''),
        theme: String(r.theme || ''),
      });
    }
    if (cur.visits.length > 5000) cur.visits = cur.visits.slice(-5000);
    for (const r of exposures) {
      if (!r || !r.day || !r.path || !r.target || !clampInt(r.exposures)) continue;
      const k = JSON.stringify([r.day, r.path, r.target, String(r.label || '')]);
      cur.exposures[k] = (cur.exposures[k] || 0) + clampInt(r.exposures);
    }
    for (const r of moduleClicks) {
      if (!r || !r.day || !r.path || !r.target || !clampInt(r.clicks)) continue;
      const k = JSON.stringify([r.day, r.path, r.target, String(r.label || '')]);
      cur.moduleClicks[k] = (cur.moduleClicks[k] || 0) + clampInt(r.clicks);
    }
    for (const r of copies) {
      if (!r || !r.day || !r.path || typeof r.content !== 'string') continue;
      cur.copies.push({
        ts: clampInt(r.ts) || at, day: r.day, visitor: String(r.visitor || ''), ip: String(r.ip || ''),
        ua: String(r.ua || ''), path: r.path, target: String(r.target || ''),
        label: String(r.label || ''), content: String(r.content || ''),
      });
    }
    if (cur.copies.length > 5000) cur.copies = cur.copies.slice(-5000);
    return kvSet('analytics-store', cur);
  } catch (e) {
    console.warn('[db] analyticsFlush 失败:', e.message);
    return false;
  }
}

function analyticsQuery(fromDay, toDay, recentLimit = 100) {
  init();
  const limit = Math.min(500, Math.max(1, Number(recentLimit) || 100));
  const from = String(fromDay || '');
  const to = String(toDay || '');
  const out = {
    pvDays: [], uvDays: [], clickDays: [], exposureDays: [], copyDays: [],
    visitorIds: [], pages: [], clicks: [], exposures: [], copies: [],
    visits: [], flowVisits: [], themes: [], moduleExposures: [], moduleClicks: [],
  };
  const THEME_EXPR = "CASE WHEN theme <> '' THEN theme " +
    "WHEN path LIKE '/etf/editorial%' THEN 'editorial' " +
    "WHEN path LIKE '/etf/terminal%' THEN 'terminal' " +
    "WHEN path LIKE '/etf/briefing%' THEN 'briefing' " +
    "WHEN path LIKE '/etf/tqqq%' THEN 'tqqq' " +
    "WHEN path LIKE '/etf/cyberhud%' THEN 'cyberhud' " +
    "ELSE 'default' END";
  try {
    if (db) {
      out.pvDays = db.prepare(
        'SELECT day, SUM(pv) AS pv FROM analytics_pv WHERE day >= ? AND day <= ? GROUP BY day'
      ).all(from, to).map((r) => ({ day: r.day, pv: Number(r.pv) }));
      out.uvDays = db.prepare(
        'SELECT day, COUNT(*) AS uv FROM analytics_visitors WHERE day >= ? AND day <= ? GROUP BY day'
      ).all(from, to).map((r) => ({ day: r.day, uv: Number(r.uv) }));
      out.visitorIds = db.prepare(
        'SELECT day, visitor FROM analytics_visitors WHERE day >= ? AND day <= ?'
      ).all(from, to).map((r) => ({ day: r.day, visitor: r.visitor }));
      out.clickDays = db.prepare(
        'SELECT day, SUM(clicks) AS clicks FROM analytics_clicks WHERE day >= ? AND day <= ? GROUP BY day'
      ).all(from, to).map((r) => ({ day: r.day, clicks: Number(r.clicks) }));
      out.exposureDays = db.prepare(
        'SELECT day, SUM(exposures) AS exposures FROM analytics_exposures WHERE day >= ? AND day <= ? GROUP BY day'
      ).all(from, to).map((r) => ({ day: r.day, exposures: Number(r.exposures) }));
      out.copyDays = db.prepare(
        'SELECT day, COUNT(*) AS copies FROM analytics_copies WHERE day >= ? AND day <= ? GROUP BY day'
      ).all(from, to).map((r) => ({ day: r.day, copies: Number(r.copies) }));
      out.pages = db.prepare(
        'SELECT p.path AS path, SUM(p.pv) AS pv, ' +
        'COALESCE((SELECT SUM(c.clicks) FROM analytics_clicks c WHERE c.path = p.path AND c.day >= ? AND c.day <= ?), 0) AS clicks ' +
        'FROM analytics_pv p WHERE p.day >= ? AND p.day <= ? GROUP BY p.path ORDER BY pv DESC, p.path ASC LIMIT 60'
      ).all(from, to, from, to).map((r) => ({ path: r.path, pv: Number(r.pv), clicks: Number(r.clicks) }));
      out.clicks = db.prepare(
        'SELECT path, target, label, SUM(clicks) AS clicks FROM analytics_clicks ' +
        'WHERE day >= ? AND day <= ? GROUP BY path, target, label ORDER BY clicks DESC, path ASC LIMIT 60'
      ).all(from, to).map((r) => ({
        path: r.path, target: r.target, label: r.label || '', clicks: Number(r.clicks),
      }));
      out.exposures = db.prepare(
        'SELECT path, target, label, SUM(exposures) AS exposures FROM analytics_exposures ' +
        'WHERE day >= ? AND day <= ? GROUP BY path, target, label ORDER BY exposures DESC, path ASC LIMIT 60'
      ).all(from, to).map((r) => ({
        path: r.path, target: r.target, label: r.label || '', exposures: Number(r.exposures),
      }));
      out.moduleExposures = db.prepare(
        'SELECT path, target, MAX(label) AS label, SUM(exposures) AS exposures FROM analytics_exposures ' +
        'WHERE day >= ? AND day <= ? GROUP BY path, target'
      ).all(from, to).map((r) => ({
        path: r.path, target: r.target, label: r.label || '', exposures: Number(r.exposures),
      }));
      out.moduleClicks = db.prepare(
        'SELECT path, target, MAX(label) AS label, SUM(clicks) AS clicks FROM analytics_module_clicks ' +
        'WHERE day >= ? AND day <= ? GROUP BY path, target'
      ).all(from, to).map((r) => ({
        path: r.path, target: r.target, label: r.label || '', clicks: Number(r.clicks),
      }));
      out.copies = db.prepare(
        'SELECT ts, day, visitor, ip, ua, path, target, label, content FROM analytics_copies ORDER BY id DESC LIMIT ?'
      ).all(limit).map((r) => ({
        ts: Number(r.ts), day: r.day, visitor: r.visitor || '', ip: r.ip || '', ua: r.ua || '',
        path: r.path, target: r.target || '', label: r.label || '', content: r.content || '',
      }));
      out.visits = db.prepare(
        'SELECT ts, day, visitor, ip, ua, path, referer, title, session, prev_path, theme ' +
        'FROM analytics_visits ORDER BY id DESC LIMIT ?'
      ).all(limit).map((r) => ({
        ts: Number(r.ts), day: r.day, visitor: r.visitor, ip: r.ip || '',
        ua: r.ua || '', path: r.path, referer: r.referer || '', title: r.title || '',
        session: r.session || '', prev: r.prev_path || '', theme: r.theme || '',
      }));
      out.themes = db.prepare(
        'SELECT ' + THEME_EXPR + ' AS theme, COUNT(*) AS visits FROM analytics_visits ' +
        'WHERE day >= ? AND day <= ? GROUP BY theme ORDER BY visits DESC, theme ASC'
      ).all(from, to).map((r) => ({ theme: r.theme, visits: Number(r.visits) }));
      out.flowVisits = db.prepare(
        "SELECT COALESCE(NULLIF(session, ''), visitor) AS sid, ts, day, path FROM analytics_visits " +
        'WHERE day >= ? AND day <= ? ORDER BY ts ASC, id ASC LIMIT 20000'
      ).all(from, to).map((r) => ({ sid: r.sid, ts: Number(r.ts), day: r.day, path: r.path }));
      return out;
    }

    const store = (kvGet('analytics-store') || {}).value || {};
    const pvMap = new Map();
    const uvMap = new Map();
    const clickDayMap = new Map();
    const exposureDayMap = new Map();
    const copyDayMap = new Map();
    const pageMap = new Map();
    const clickMap = new Map();
    const exposureMap = new Map();
    const moduleExpMap = new Map();
    const moduleClickMap = new Map();
    const themeMap = new Map();
    const themeFromStorePath = (p) => {
      const m = /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)(?:\/|$)/.exec(String(p || ''));
      return m ? m[1] : 'default';
    };
    const inRange = (d) => d >= from && d <= to;
    for (const [k, n] of Object.entries(store.pv || {})) {
      const [day, path] = JSON.parse(k);
      if (!inRange(day)) continue;
      pvMap.set(day, (pvMap.get(day) || 0) + Number(n || 0));
      const p = pageMap.get(path) || { path, pv: 0, clicks: 0 };
      p.pv += Number(n || 0);
      pageMap.set(path, p);
    }
    for (const rec of Object.values(store.visitors || {})) {
      if (!rec || !inRange(rec.day)) continue;
      uvMap.set(rec.day, (uvMap.get(rec.day) || 0) + 1);
      out.visitorIds.push({ day: rec.day, visitor: rec.visitor });
    }
    for (const [k, n] of Object.entries(store.clicks || {})) {
      const [day, path, target, label] = JSON.parse(k);
      if (!inRange(day)) continue;
      clickDayMap.set(day, (clickDayMap.get(day) || 0) + Number(n || 0));
      const p = pageMap.get(path) || { path, pv: 0, clicks: 0 };
      p.clicks += Number(n || 0);
      pageMap.set(path, p);
      const ck = JSON.stringify([path, target, label]);
      const c = clickMap.get(ck) || { path, target, label, clicks: 0 };
      c.clicks += Number(n || 0);
      clickMap.set(ck, c);
    }
    for (const [k, n] of Object.entries(store.exposures || {})) {
      const [day, path, target, label] = JSON.parse(k);
      if (!inRange(day)) continue;
      exposureDayMap.set(day, (exposureDayMap.get(day) || 0) + Number(n || 0));
      const ek = JSON.stringify([path, target, label]);
      const e = exposureMap.get(ek) || { path, target, label, exposures: 0 };
      e.exposures += Number(n || 0);
      exposureMap.set(ek, e);
      const mk = JSON.stringify([path, target]);
      const m = moduleExpMap.get(mk) || { path, target, label, exposures: 0 };
      m.label = label || m.label;
      m.exposures += Number(n || 0);
      moduleExpMap.set(mk, m);
    }
    for (const [k, n] of Object.entries(store.moduleClicks || {})) {
      const [day, path, target, label] = JSON.parse(k);
      if (!inRange(day)) continue;
      const mk = JSON.stringify([path, target]);
      const m = moduleClickMap.get(mk) || { path, target, label, clicks: 0 };
      m.label = label || m.label;
      m.clicks += Number(n || 0);
      moduleClickMap.set(mk, m);
    }
    for (const c of store.copies || []) {
      if (!c || !inRange(c.day)) continue;
      copyDayMap.set(c.day, (copyDayMap.get(c.day) || 0) + 1);
    }
    out.pvDays = [...pvMap.entries()].map(([day, pv]) => ({ day, pv }));
    out.uvDays = [...uvMap.entries()].map(([day, uv]) => ({ day, uv }));
    out.clickDays = [...clickDayMap.entries()].map(([day, clicks]) => ({ day, clicks }));
    out.exposureDays = [...exposureDayMap.entries()].map(([day, exposures]) => ({ day, exposures }));
    out.copyDays = [...copyDayMap.entries()].map(([day, copies]) => ({ day, copies }));
    out.pages = [...pageMap.values()].sort((a, b) => b.pv - a.pv || a.path.localeCompare(b.path)).slice(0, 60);
    out.clicks = [...clickMap.values()].sort((a, b) => b.clicks - a.clicks).slice(0, 60);
    out.exposures = [...exposureMap.values()].sort((a, b) => b.exposures - a.exposures).slice(0, 60);
    out.moduleExposures = [...moduleExpMap.values()];
    out.moduleClicks = [...moduleClickMap.values()];
    out.copies = (store.copies || []).slice().reverse().slice(0, limit);
    for (const v of store.visits || []) {
      if (!v || !v.day || !inRange(v.day)) continue;
      const t = String(v.theme || '').trim() || themeFromStorePath(v.path);
      themeMap.set(t, (themeMap.get(t) || 0) + 1);
    }
    out.themes = [...themeMap.entries()]
      .map(([theme, visits]) => ({ theme, visits }))
      .sort((a, b) => b.visits - a.visits || a.theme.localeCompare(b.theme));
    out.visits = (store.visits || []).filter((v) => v && v.day).slice().reverse().slice(0, limit).map((v) => ({
      ...v, session: v.session || '', prev: v.prev || '',
      theme: String(v.theme || '').trim() || themeFromStorePath(v.path),
    }));
    out.flowVisits = (store.visits || [])
      .filter((v) => v && inRange(v.day))
      .map((v) => ({ sid: v.session || v.visitor, ts: Number(v.ts) || 0, day: v.day, path: v.path }))
      .sort((a, b) => a.ts - b.ts)
      .slice(0, 20000);
    return out;
  } catch (e) {
    console.warn('[db] analyticsQuery 失败:', e.message);
    return out;
  }
}

function analyticsOverview(onlineSince = 0) {
  init();
  const since = Number(onlineSince) || 0;
  const out = { visitors: [], recentVisitors: [], pv: 0, themes: [], moduleExposures: [], moduleClicks: [] };
  const THEME_EXPR = "CASE WHEN theme <> '' THEN theme " +
    "WHEN path LIKE '/etf/editorial%' THEN 'editorial' " +
    "WHEN path LIKE '/etf/terminal%' THEN 'terminal' " +
    "WHEN path LIKE '/etf/briefing%' THEN 'briefing' " +
    "WHEN path LIKE '/etf/tqqq%' THEN 'tqqq' " +
    "WHEN path LIKE '/etf/cyberhud%' THEN 'cyberhud' " +
    "ELSE 'default' END";
  try {
    if (db) {
      out.visitors = db.prepare('SELECT DISTINCT visitor FROM analytics_visitors').all().map((r) => r.visitor);
      out.recentVisitors = db.prepare('SELECT DISTINCT visitor FROM analytics_visits WHERE ts >= ?').all(since)
        .map((r) => r.visitor);
      const row = db.prepare('SELECT COALESCE(SUM(pv), 0) AS pv FROM analytics_pv').get();
      out.pv = Number(row && row.pv) || 0;
      out.themes = db.prepare(
        'SELECT ' + THEME_EXPR + ' AS theme, COUNT(*) AS visits FROM analytics_visits ' +
        'GROUP BY theme ORDER BY visits DESC, theme ASC'
      ).all().map((r) => ({ theme: r.theme, visits: Number(r.visits) }));
      out.moduleExposures = db.prepare(
        'SELECT path, target, MAX(label) AS label, SUM(exposures) AS exposures FROM analytics_exposures ' +
        'GROUP BY path, target'
      ).all().map((r) => ({
        path: r.path, target: r.target, label: r.label || '', exposures: Number(r.exposures),
      }));
      out.moduleClicks = db.prepare(
        'SELECT path, target, MAX(label) AS label, SUM(clicks) AS clicks FROM analytics_module_clicks ' +
        'GROUP BY path, target'
      ).all().map((r) => ({
        path: r.path, target: r.target, label: r.label || '', clicks: Number(r.clicks),
      }));
    } else {
      const store = (kvGet('analytics-store') || {}).value || {};
      const set = new Set();
      const recent = new Set();
      for (const rec of Object.values(store.visitors || {})) {
        if (rec && rec.visitor) set.add(rec.visitor);
      }
      for (const v of store.visits || []) {
        if (v && v.visitor && Number(v.ts) >= since) recent.add(v.visitor);
      }
      out.visitors = [...set];
      out.recentVisitors = [...recent];
      out.pv = Object.values(store.pv || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
      const themeMap = new Map();
      for (const v of store.visits || []) {
        if (!v) continue;
        const m = /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)(?:\/|$)/.exec(String(v.path || ''));
        const t = String(v.theme || '').trim() || (m ? m[1] : 'default');
        themeMap.set(t, (themeMap.get(t) || 0) + 1);
      }
      out.themes = [...themeMap.entries()]
        .map(([theme, visits]) => ({ theme, visits }))
        .sort((a, b) => b.visits - a.visits || a.theme.localeCompare(b.theme));
      const expAgg = new Map();
      const clickAgg = new Map();
      for (const [k, n] of Object.entries(store.exposures || {})) {
        const [, path, target, label] = JSON.parse(k);
        const mk = JSON.stringify([path, target]);
        const m = expAgg.get(mk) || { path, target, label, exposures: 0 };
        m.label = label || m.label;
        m.exposures += Number(n || 0);
        expAgg.set(mk, m);
      }
      for (const [k, n] of Object.entries(store.moduleClicks || {})) {
        const [, path, target, label] = JSON.parse(k);
        const mk = JSON.stringify([path, target]);
        const m = clickAgg.get(mk) || { path, target, label, clicks: 0 };
        m.label = label || m.label;
        m.clicks += Number(n || 0);
        clickAgg.set(mk, m);
      }
      out.moduleExposures = [...expAgg.values()];
      out.moduleClicks = [...clickAgg.values()];
    }
  } catch (e) {
    console.warn('[db] analyticsOverview 失败:', e.message);
  }
  return out;
}

function analyticsPrune(days = 180) {
  init();
  const n = Math.max(1, Number(days) || 180);
  const cutoff = new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
  try {
    if (db) {
      db.exec('BEGIN');
      try {
        db.prepare('DELETE FROM analytics_pv WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_clicks WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_visitors WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_visits WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_exposures WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_module_clicks WHERE day < ?').run(cutoff);
        db.prepare('DELETE FROM analytics_copies WHERE day < ?').run(cutoff);
        db.exec('COMMIT');
      } catch (e) {
        try { db.exec('ROLLBACK'); } catch {}
        throw e;
      }
    }
    return cutoff;
  } catch (e) {
    console.warn('[db] analyticsPrune 失败:', e.message);
    return cutoff;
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

/* ---------------- AI-Native 事实快照 / 哨兵事件 / 智能体运行留痕 ---------------- */

function bjtDayOf(ts = Date.now()) {
  return new Date(ts + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function safeJsonParse(str, fallback = null) {
  if (typeof str !== 'string' || !str) return fallback;
  try { return JSON.parse(str); } catch { return fallback; }
}

function aiFactSave(fact) {
  init();
  const ts = Number(fact?.ts) || Date.now();
  const day = fact?.day || bjtDayOf(ts);
  const session = String(fact?.session || '');
  const stateHash = String(fact?.stateHash || '');
  const payload = JSON.stringify(fact || {});
  try {
    if (db) {
      const res = db.prepare(
        'INSERT INTO market_facts (ts, day, session, state_hash, payload) VALUES (?, ?, ?, ?, ?)'
      ).run(ts, day, session, stateHash, payload);
      return Number(res.lastInsertRowid || 0);
    }
    const list = kvGet('ai-facts-fallback')?.value || [];
    const id = (list.length ? list[0].id : 0) + 1;
    list.unshift({ id, ts, day, session, stateHash, fact });
    kvSet('ai-facts-fallback', list.slice(0, 200));
    return id;
  } catch (e) {
    console.warn('[db] aiFactSave 失败:', e.message);
    return 0;
  }
}

function aiFactLatest() {
  init();
  try {
    if (db) {
      const row = db.prepare('SELECT id, ts, day, session, state_hash, payload FROM market_facts ORDER BY ts DESC, id DESC LIMIT 1').get();
      if (!row) return null;
      return { id: Number(row.id), ts: Number(row.ts), day: row.day, session: row.session, stateHash: row.state_hash, fact: safeJsonParse(row.payload, {}) };
    }
    const list = kvGet('ai-facts-fallback')?.value || [];
    return list[0] || null;
  } catch {
    return null;
  }
}

function aiFactList({ hours = 48, limit = 30 } = {}) {
  init();
  const lim = Math.max(1, Math.min(200, Number(limit) || 30));
  const since = hours > 0 ? Date.now() - hours * 3600 * 1000 : 0;
  try {
    if (db) {
      const rows = db.prepare(
        'SELECT id, ts, day, session, state_hash, payload FROM market_facts WHERE ts >= ? ORDER BY ts DESC, id DESC LIMIT ?'
      ).all(since, lim);
      return rows.map((r) => ({
        id: Number(r.id), ts: Number(r.ts), day: r.day, session: r.session, stateHash: r.state_hash, fact: safeJsonParse(r.payload, {}),
      }));
    }
    const list = kvGet('ai-facts-fallback')?.value || [];
    return list.filter((x) => x.ts >= since).slice(0, lim);
  } catch {
    return [];
  }
}

function aiEventSave(evt) {
  init();
  const ts = Number(evt?.ts) || Date.now();
  const day = evt?.day || bjtDayOf(ts);
  const kind = String(evt?.kind || 'signal');
  const severity = String(evt?.severity || 'P2');
  const dedupKey = String(evt?.dedupKey || `${kind}:${evt?.title || ts}`);
  const title = String(evt?.title || '');
  const payload = JSON.stringify(evt?.payload || {});
  const status = String(evt?.status || 'open');
  const resolution = evt?.resolution ? JSON.stringify(evt.resolution) : '';
  try {
    if (db) {
      const res = db.prepare(
        'INSERT INTO agent_events (ts, day, kind, severity, dedup_key, title, payload, status, resolution) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(ts, day, kind, severity, dedupKey, title, payload, status, resolution);
      return Number(res.lastInsertRowid || 0);
    }
    const list = kvGet('ai-events-fallback')?.value || [];
    const id = (list.length ? list[0].id : 0) + 1;
    list.unshift({ id, ts, day, kind, severity, dedupKey, title, payload: evt?.payload || {}, status, resolution: evt?.resolution || null });
    kvSet('ai-events-fallback', list.slice(0, 300));
    return id;
  } catch (e) {
    console.warn('[db] aiEventSave 失败:', e.message);
    return 0;
  }
}

function aiEventRecentByDedup(dedupKey, cooldownMs = 2 * 3600 * 1000) {
  init();
  const since = Date.now() - cooldownMs;
  try {
    if (db) {
      const row = db.prepare(
        'SELECT id, ts, status FROM agent_events WHERE dedup_key = ? AND ts >= ? ORDER BY ts DESC LIMIT 1'
      ).get(String(dedupKey || ''), since);
      return row ? { id: Number(row.id), ts: Number(row.ts), status: row.status } : null;
    }
    const list = kvGet('ai-events-fallback')?.value || [];
    return list.find((x) => x.dedupKey === dedupKey && x.ts >= since) || null;
  } catch {
    return null;
  }
}

function aiEventList({ limit = 40, status = '' } = {}) {
  init();
  const lim = Math.max(1, Math.min(200, Number(limit) || 40));
  try {
    if (db) {
      const rows = status
        ? db.prepare('SELECT * FROM agent_events WHERE status = ? ORDER BY ts DESC, id DESC LIMIT ?').all(String(status), lim)
        : db.prepare('SELECT * FROM agent_events ORDER BY ts DESC, id DESC LIMIT ?').all(lim);
      return rows.map((r) => ({
        id: Number(r.id),
        ts: Number(r.ts),
        day: r.day,
        kind: r.kind,
        severity: r.severity,
        dedupKey: r.dedup_key,
        title: r.title,
        payload: safeJsonParse(r.payload, {}),
        status: r.status,
        resolution: safeJsonParse(r.resolution, null),
      }));
    }
    const list = kvGet('ai-events-fallback')?.value || [];
    return (status ? list.filter((x) => x.status === status) : list).slice(0, lim);
  } catch {
    return [];
  }
}

function aiEventUpdate(id, { status, resolution } = {}) {
  init();
  const numId = Number(id);
  if (!Number.isFinite(numId) || numId <= 0) return false;
  try {
    if (db) {
      const cur = db.prepare('SELECT status, resolution FROM agent_events WHERE id = ?').get(numId);
      if (!cur) return false;
      const nextStatus = status ? String(status) : cur.status;
      const nextRes = resolution !== undefined ? JSON.stringify(resolution) : cur.resolution;
      db.prepare('UPDATE agent_events SET status = ?, resolution = ? WHERE id = ?').run(nextStatus, nextRes, numId);
      return true;
    }
    const list = kvGet('ai-events-fallback')?.value || [];
    const hit = list.find((x) => x.id === numId);
    if (!hit) return false;
    if (status) hit.status = String(status);
    if (resolution !== undefined) hit.resolution = resolution;
    kvSet('ai-events-fallback', list);
    return true;
  } catch {
    return false;
  }
}

function aiRunSave(run) {
  init();
  const ts = Number(run?.ts) || Date.now();
  const day = run?.day || bjtDayOf(ts);
  const phase = String(run?.phase || 'resolve');
  const triggerEventId = run?.triggerEventId != null ? Number(run.triggerEventId) : null;
  const model = String(run?.model || 'rule-fallback');
  const tokensIn = Math.max(0, Number(run?.tokensIn) || 0);
  const tokensOut = Math.max(0, Number(run?.tokensOut) || 0);
  const steps = JSON.stringify(Array.isArray(run?.steps) ? run.steps : []);
  const output = JSON.stringify(run?.output || {});
  const durationMs = Math.max(0, Math.round(Number(run?.durationMs) || 0));
  try {
    if (db) {
      const res = db.prepare(
        'INSERT INTO agent_runs (ts, day, phase, trigger_event_id, model, tokens_in, tokens_out, steps, output, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(ts, day, phase, triggerEventId, model, tokensIn, tokensOut, steps, output, durationMs);
      return Number(res.lastInsertRowid || 0);
    }
    const list = kvGet('ai-runs-fallback')?.value || [];
    const id = (list.length ? list[0].id : 0) + 1;
    list.unshift({ id, ts, day, phase, triggerEventId, model, tokensIn, tokensOut, steps: run?.steps || [], output: run?.output || {}, durationMs });
    kvSet('ai-runs-fallback', list.slice(0, 200));
    return id;
  } catch (e) {
    console.warn('[db] aiRunSave 失败:', e.message);
    return 0;
  }
}

function aiRunList({ phase = '', limit = 20 } = {}) {
  init();
  const lim = Math.max(1, Math.min(100, Number(limit) || 20));
  try {
    if (db) {
      const rows = phase
        ? db.prepare('SELECT * FROM agent_runs WHERE phase = ? ORDER BY ts DESC, id DESC LIMIT ?').all(String(phase), lim)
        : db.prepare('SELECT * FROM agent_runs ORDER BY ts DESC, id DESC LIMIT ?').all(lim);
      return rows.map((r) => ({
        id: Number(r.id),
        ts: Number(r.ts),
        day: r.day,
        phase: r.phase,
        triggerEventId: r.trigger_event_id != null ? Number(r.trigger_event_id) : null,
        model: r.model,
        tokensIn: Number(r.tokens_in) || 0,
        tokensOut: Number(r.tokens_out) || 0,
        steps: safeJsonParse(r.steps, []),
        output: safeJsonParse(r.output, {}),
        durationMs: Number(r.duration_ms) || 0,
      }));
    }
    const list = kvGet('ai-runs-fallback')?.value || [];
    return (phase ? list.filter((x) => x.phase === phase) : list).slice(0, lim);
  } catch {
    return [];
  }
}

function aiTokensToday(day = bjtDayOf()) {
  init();
  try {
    if (db) {
      const row = db.prepare('SELECT COALESCE(SUM(tokens_in + tokens_out), 0) AS total, COUNT(*) AS runs FROM agent_runs WHERE day = ?').get(day);
      return { day, total: Number(row?.total) || 0, runs: Number(row?.runs) || 0 };
    }
    const list = (kvGet('ai-runs-fallback')?.value || []).filter((x) => x.day === day);
    return {
      day,
      total: list.reduce((s, x) => s + (x.tokensIn || 0) + (x.tokensOut || 0), 0),
      runs: list.length,
    };
  } catch {
    return { day, total: 0, runs: 0 };
  }
}

function aiPrune(keepDays = 90) {
  init();
  const cutoff = Date.now() - keepDays * 86400 * 1000;
  if (!db) return;
  try {
    db.prepare('DELETE FROM market_facts WHERE ts < ?').run(cutoff);
    db.prepare('DELETE FROM agent_events WHERE ts < ?').run(cutoff);
    db.prepare('DELETE FROM agent_runs WHERE ts < ?').run(cutoff);
  } catch {}
}

/* ---------------- 数据底仓物理固化（OHLCV / 宏观序列 / 资产目录 / 流转账本 / 版本快照） ---------------- */

function barsPut(symbol, bars, { freq = '1d', source = '', fetchedAt = Date.now() } = {}) {
  init();
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym || !Array.isArray(bars) || !bars.length) return 0;
  const f = String(freq || '1d');
  const src = String(source || '');
  const ts = Number(fetchedAt) || Date.now();
  try {
    if (db) {
      const stmt = db.prepare(
        'INSERT INTO market_bars (symbol, freq, trade_date, open, high, low, close, adj_close, volume, amount, source, fetched_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(symbol, freq, trade_date) DO UPDATE SET ' +
        'open = COALESCE(excluded.open, market_bars.open), ' +
        'high = COALESCE(excluded.high, market_bars.high), ' +
        'low = COALESCE(excluded.low, market_bars.low), ' +
        'close = excluded.close, ' +
        'adj_close = COALESCE(excluded.adj_close, market_bars.adj_close), ' +
        'volume = COALESCE(excluded.volume, market_bars.volume), ' +
        'amount = COALESCE(excluded.amount, market_bars.amount), ' +
        'source = CASE WHEN excluded.source != \'\' THEN excluded.source ELSE market_bars.source END, ' +
        'fetched_at = excluded.fetched_at'
      );
      db.exec('BEGIN');
      let count = 0;
      try {
        for (const b of bars) {
          const d = String((b && (b.date || b.trade_date || b.d)) || '').slice(0, 16);
          const c = Number(b && (b.close ?? b.c ?? b.v));
          if (!d || !Number.isFinite(c) || c <= 0) continue;
          const o = Number.isFinite(Number(b.open ?? b.o)) ? Number(b.open ?? b.o) : null;
          const h = Number.isFinite(Number(b.high ?? b.h)) ? Number(b.high ?? b.h) : null;
          const l = Number.isFinite(Number(b.low ?? b.l)) ? Number(b.low ?? b.l) : null;
          const adj = Number.isFinite(Number(b.adjClose ?? b.adj_close)) ? Number(b.adjClose ?? b.adj_close) : null;
          const vol = Number.isFinite(Number(b.volume ?? b.vol)) ? Number(b.volume ?? b.vol) : null;
          const amt = Number.isFinite(Number(b.amount ?? b.amt)) ? Number(b.amount ?? b.amt) : null;
          stmt.run(sym, f, d, o, h, l, c, adj, vol, amt, b.source || src, ts);
          count += 1;
        }
        db.exec('COMMIT');
        return count;
      } catch (err) {
        try { db.exec('ROLLBACK'); } catch {}
        throw err;
      }
    }
    return 0;
  } catch (e) {
    console.warn('[db] barsPut 失败', sym, e.message);
    return 0;
  }
}

function barsGet(symbol, { freq = '1d', limit = 0, fromDate = '' } = {}) {
  init();
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym || !db) return [];
  const f = String(freq || '1d');
  try {
    let rows;
    if (fromDate) {
      rows = db.prepare(
        'SELECT trade_date, open, high, low, close, adj_close, volume, amount, source, fetched_at ' +
        'FROM market_bars WHERE symbol = ? AND freq = ? AND trade_date >= ? ORDER BY trade_date ASC'
      ).all(sym, f, String(fromDate));
    } else if (limit > 0) {
      rows = db.prepare(
        'SELECT trade_date, open, high, low, close, adj_close, volume, amount, source, fetched_at ' +
        'FROM market_bars WHERE symbol = ? AND freq = ? ORDER BY trade_date DESC LIMIT ?'
      ).all(sym, f, Math.max(1, Number(limit))).reverse();
    } else {
      rows = db.prepare(
        'SELECT trade_date, open, high, low, close, adj_close, volume, amount, source, fetched_at ' +
        'FROM market_bars WHERE symbol = ? AND freq = ? ORDER BY trade_date ASC'
      ).all(sym, f);
    }
    return rows.map((r) => ({
      date: r.trade_date,
      open: r.open != null ? Number(r.open) : null,
      high: r.high != null ? Number(r.high) : null,
      low: r.low != null ? Number(r.low) : null,
      close: Number(r.close),
      adjClose: r.adj_close != null ? Number(r.adj_close) : Number(r.close),
      volume: r.volume != null ? Number(r.volume) : null,
      amount: r.amount != null ? Number(r.amount) : null,
      source: r.source || '',
      fetchedAt: Number(r.fetched_at) || 0,
    }));
  } catch {
    return [];
  }
}

function barsStats() {
  init();
  if (!db) return [];
  try {
    return db.prepare(
      'SELECT symbol, freq, COUNT(*) AS cnt, MIN(trade_date) AS first_date, MAX(trade_date) AS last_date, MAX(fetched_at) AS fetched_at ' +
      'FROM market_bars GROUP BY symbol, freq ORDER BY symbol ASC, freq ASC'
    ).all().map((r) => ({
      symbol: r.symbol,
      freq: r.freq,
      count: Number(r.cnt) || 0,
      firstDate: r.first_date,
      lastDate: r.last_date,
      fetchedAt: Number(r.fetched_at) || 0,
    }));
  } catch {
    return [];
  }
}

function macroPut(seriesId, points, { unit = '', source = '', fetchedAt = Date.now() } = {}) {
  init();
  const id = String(seriesId || '').trim();
  if (!id || !Array.isArray(points) || !points.length || !db) return 0;
  const u = String(unit || '');
  const src = String(source || '');
  const ts = Number(fetchedAt) || Date.now();
  try {
    const stmt = db.prepare(
      'INSERT INTO macro_series (series_id, obs_date, value, unit, meta_json, source, fetched_at) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?) ' +
      'ON CONFLICT(series_id, obs_date) DO UPDATE SET ' +
      'value = excluded.value, unit = CASE WHEN excluded.unit != \'\' THEN excluded.unit ELSE macro_series.unit END, ' +
      'meta_json = CASE WHEN excluded.meta_json != \'\' THEN excluded.meta_json ELSE macro_series.meta_json END, ' +
      'source = CASE WHEN excluded.source != \'\' THEN excluded.source ELSE macro_series.source END, ' +
      'fetched_at = excluded.fetched_at'
    );
    db.exec('BEGIN');
    let count = 0;
    try {
      for (const p of points) {
        const d = String((p && (p.date || p.obs_date || p.d)) || '').slice(0, 10);
        const v = Number(p && (p.value ?? p.v));
        if (!d || !Number.isFinite(v)) continue;
        const meta = p && p.meta ? JSON.stringify(p.meta) : '';
        stmt.run(id, d, v, p.unit || u, meta, p.source || src, ts);
        count += 1;
      }
      db.exec('COMMIT');
      return count;
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
  } catch (e) {
    console.warn('[db] macroPut 失败', id, e.message);
    return 0;
  }
}

function macroGet(seriesId, { limit = 0 } = {}) {
  init();
  const id = String(seriesId || '').trim();
  if (!id || !db) return [];
  try {
    const rows = limit > 0
      ? db.prepare('SELECT obs_date, value, unit, meta_json, source, fetched_at FROM macro_series WHERE series_id = ? ORDER BY obs_date DESC LIMIT ?').all(id, Math.max(1, Number(limit))).reverse()
      : db.prepare('SELECT obs_date, value, unit, meta_json, source, fetched_at FROM macro_series WHERE series_id = ? ORDER BY obs_date ASC').all(id);
    return rows.map((r) => ({
      date: r.obs_date,
      value: Number(r.value),
      unit: r.unit || '',
      meta: r.meta_json ? safeJsonParse(r.meta_json, null) : null,
      source: r.source || '',
      fetchedAt: Number(r.fetched_at) || 0,
    }));
  } catch {
    return [];
  }
}

function assetUpsert(asset) {
  init();
  if (!asset || !asset.assetId) return false;
  const now = Number(asset.updatedAt) || Date.now();
  try {
    if (db) {
      db.prepare(
        'INSERT INTO data_assets (asset_id, layer, storage_ref, schema_version, quality_status, source_used, as_of, payload_bytes, record_count, digest, last_run_id, updated_at, last_error) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
        'ON CONFLICT(asset_id) DO UPDATE SET ' +
        'layer = excluded.layer, storage_ref = excluded.storage_ref, schema_version = excluded.schema_version, ' +
        'quality_status = excluded.quality_status, source_used = excluded.source_used, as_of = excluded.as_of, ' +
        'payload_bytes = excluded.payload_bytes, record_count = excluded.record_count, digest = excluded.digest, ' +
        'last_run_id = COALESCE(excluded.last_run_id, data_assets.last_run_id), updated_at = excluded.updated_at, last_error = excluded.last_error'
      ).run(
        String(asset.assetId),
        String(asset.layer || 'L2'),
        String(asset.storageRef || ''),
        Number(asset.schemaVersion) || 1,
        String(asset.qualityStatus || 'ok'),
        String(asset.sourceUsed || ''),
        String(asset.asOf || ''),
        Number(asset.payloadBytes) || 0,
        Number(asset.recordCount) || 0,
        String(asset.digest || ''),
        asset.lastRunId != null ? Number(asset.lastRunId) : null,
        now,
        String(asset.lastError || '').slice(0, 240)
      );
      return true;
    }
    return false;
  } catch (e) {
    console.warn('[db] assetUpsert 失败', asset.assetId, e.message);
    return false;
  }
}

function assetGet(assetId) {
  init();
  if (!assetId || !db) return null;
  try {
    const r = db.prepare('SELECT * FROM data_assets WHERE asset_id = ?').get(String(assetId));
    if (!r) return null;
    return {
      assetId: r.asset_id,
      layer: r.layer,
      storageRef: r.storage_ref,
      schemaVersion: Number(r.schema_version) || 1,
      qualityStatus: r.quality_status,
      sourceUsed: r.source_used,
      asOf: r.as_of,
      payloadBytes: Number(r.payload_bytes) || 0,
      recordCount: Number(r.record_count) || 0,
      digest: r.digest,
      lastRunId: r.last_run_id != null ? Number(r.last_run_id) : null,
      updatedAt: Number(r.updated_at) || 0,
      lastError: r.last_error || '',
    };
  } catch {
    return null;
  }
}

function assetList() {
  init();
  if (!db) return [];
  try {
    return db.prepare('SELECT * FROM data_assets ORDER BY layer ASC, asset_id ASC').all().map((r) => ({
      assetId: r.asset_id,
      layer: r.layer,
      storageRef: r.storage_ref,
      schemaVersion: Number(r.schema_version) || 1,
      qualityStatus: r.quality_status,
      sourceUsed: r.source_used,
      asOf: r.as_of,
      payloadBytes: Number(r.payload_bytes) || 0,
      recordCount: Number(r.record_count) || 0,
      digest: r.digest,
      lastRunId: r.last_run_id != null ? Number(r.last_run_id) : null,
      updatedAt: Number(r.updated_at) || 0,
      lastError: r.last_error || '',
    }));
  } catch {
    return [];
  }
}

function lineageRunInsert(run) {
  init();
  if (!run || !run.assetId || !db) return 0;
  try {
    const res = db.prepare(
      'INSERT INTO data_lineage_runs (trace_id, parent_run_id, asset_id, layer, trigger_type, source_used, status, started_at, finished_at, duration_ms, rows_in, rows_out, upstream_refs, diff_json, error) ' +
      'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      String(run.traceId || ''),
      run.parentRunId != null ? Number(run.parentRunId) : null,
      String(run.assetId),
      String(run.layer || 'L2'),
      String(run.triggerType || 'cache_refresh'),
      String(run.sourceUsed || ''),
      String(run.status || 'ok'),
      Number(run.startedAt) || Date.now(),
      Number(run.finishedAt) || Date.now(),
      Math.max(0, Number(run.durationMs) || 0),
      Math.max(0, Number(run.rowsIn) || 0),
      Math.max(0, Number(run.rowsOut) || 0),
      JSON.stringify(Array.isArray(run.upstreamRefs) ? run.upstreamRefs : []),
      JSON.stringify(run.diff && typeof run.diff === 'object' ? run.diff : {}),
      String(run.error || '').slice(0, 240)
    );
    return Number(res.lastInsertRowid || 0);
  } catch (e) {
    console.warn('[db] lineageRunInsert 失败', run.assetId, e.message);
    return 0;
  }
}

function mapLineageRunRow(r) {
  return {
    id: Number(r.id),
    traceId: r.trace_id,
    parentRunId: r.parent_run_id != null ? Number(r.parent_run_id) : null,
    assetId: r.asset_id,
    layer: r.layer,
    triggerType: r.trigger_type,
    sourceUsed: r.source_used,
    status: r.status,
    startedAt: Number(r.started_at) || 0,
    finishedAt: Number(r.finished_at) || 0,
    durationMs: Number(r.duration_ms) || 0,
    rowsIn: Number(r.rows_in) || 0,
    rowsOut: Number(r.rows_out) || 0,
    upstreamRefs: safeJsonParse(r.upstream_refs, []),
    diff: safeJsonParse(r.diff_json, {}),
    error: r.error || '',
  };
}

function lineageRunList({ assetId = '', traceId = '', status = '', limit = 40 } = {}) {
  init();
  if (!db) return [];
  const lim = Math.max(1, Math.min(200, Number(limit) || 40));
  try {
    const conds = [];
    const args = [];
    if (assetId) { conds.push('asset_id = ?'); args.push(String(assetId)); }
    if (traceId) { conds.push('trace_id = ?'); args.push(String(traceId)); }
    if (status) { conds.push('status = ?'); args.push(String(status)); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    const order = traceId ? 'ORDER BY started_at ASC, id ASC' : 'ORDER BY started_at DESC, id DESC';
    const rows = db.prepare(`SELECT * FROM data_lineage_runs ${where} ${order} LIMIT ?`).all(...args, lim);
    return rows.map(mapLineageRunRow);
  } catch {
    return [];
  }
}

function assetVersionSave(ver) {
  init();
  if (!ver || !ver.assetId || !db) return 0;
  try {
    const res = db.prepare(
      'INSERT INTO data_asset_versions (asset_id, run_id, as_of, digest, summary_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(
      String(ver.assetId),
      Number(ver.runId) || 0,
      String(ver.asOf || ''),
      String(ver.digest || ''),
      JSON.stringify(ver.summary && typeof ver.summary === 'object' ? ver.summary : {}).slice(0, 4096),
      Number(ver.createdAt) || Date.now()
    );
    return Number(res.lastInsertRowid || 0);
  } catch {
    return 0;
  }
}

function assetVersionList(assetId, limit = 20) {
  init();
  if (!assetId || !db) return [];
  const lim = Math.max(1, Math.min(100, Number(limit) || 20));
  try {
    return db.prepare(
      'SELECT * FROM data_asset_versions WHERE asset_id = ? ORDER BY created_at DESC, id DESC LIMIT ?'
    ).all(String(assetId), lim).map((r) => ({
      id: Number(r.id),
      assetId: r.asset_id,
      runId: Number(r.run_id) || 0,
      asOf: r.as_of,
      digest: r.digest,
      summary: safeJsonParse(r.summary_json, {}),
      createdAt: Number(r.created_at) || 0,
    }));
  } catch {
    return [];
  }
}

function lineagePrune(keepDays = 30) {
  init();
  if (!db) return;
  const cutoff = Date.now() - Math.max(1, Number(keepDays) || 30) * 86400 * 1000;
  try {
    db.prepare('DELETE FROM data_lineage_runs WHERE started_at < ?').run(cutoff);
    db.prepare('DELETE FROM data_asset_versions WHERE created_at < ?').run(cutoff);
  } catch {}
}

module.exports = {
  init, kvGet, kvSet, kvSetAt, kvMeta, kvMetaKeys, checkpoint, vacuumInto, integrityCheck, dailyGet, dailyPut, info,
  analyticsFlush, analyticsQuery, analyticsOverview, analyticsPrune,
  aiFactSave, aiFactLatest, aiFactList,
  aiEventSave, aiEventRecentByDedup, aiEventList, aiEventUpdate,
  aiRunSave, aiRunList, aiTokensToday, aiPrune,
  barsPut, barsGet, barsStats, macroPut, macroGet,
  assetUpsert, assetGet, assetList,
  lineageRunInsert, lineageRunList,
  assetVersionSave, assetVersionList, lineagePrune,
  DATA_DIR, DB_FILE,
};
