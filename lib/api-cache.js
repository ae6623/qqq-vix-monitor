'use strict';

/**
 * 接口层内存缓存：所有 /api/* 数据都从这里出。
 *
 * 第一层：MemCache（进程内，命中即返回，微秒级）
 * 第二层：SQLite（进程重启后第一次读，之后不再碰）
 * 第三层：上游网络（只有缓存过期才回源，且并发合并）
 *
 * 这样即使被人刷接口，上游也不会被打穿。
 */

const memcache = require('./mem-cache');
const db = require('./db');
const {
  collect: collectVol,
  loadDaily: volLoadDaily,
  buildVolVerdict,
} = require('./vol-core');
const { fetchFearGreed, RATING_CN } = require('./fear-greed');

const VOL_SNAPSHOT_TTL = 30 * 60 * 1000;   // 波动率快照 30 分钟
const FEAR_GREED_TTL = 10 * 60 * 1000;     // 情绪指数 10 分钟
const OVERLAY_TTL = 12 * 3600 * 1000;      // 日线叠加图 12 小时

/* ---------------- 波动率快照 ---------------- */

const volCache = new memcache.MemCache('vol-snapshot', {
  ttl: VOL_SNAPSHOT_TTL,
  loader: async ({ force }) => {
    // 1. 先看库（只在内存空时才会走到这）
    const row = db.kvGet('vol-snapshot');
    if (row && row.value && row.value.spot && !force) {
      const age = Date.now() - row.updatedAt;
      if (age < VOL_SNAPSHOT_TTL) {
        const val = row.value.verdict ? row.value : { ...row.value, verdict: buildVolVerdict(row.value) };
        return { ...val, fromDb: true };
      }
    }
    // 2. 回源采集
    const snap = await collectVol({ force });
    return snap;
  },
});

/* ---------------- 情绪指数 ---------------- */

const fngCache = new memcache.MemCache('fear-greed', {
  ttl: FEAR_GREED_TTL,
  loader: async ({ force }) => {
    return fetchFearGreed(force);
  },
});

/* ---------------- 日线叠加图 ---------------- */

function storeToCloses(store) {
  return Object.keys(store || {}).sort().map((d) => ({
    t: Math.floor(Date.parse(d + 'T00:00:00Z') / 1000),
    v: store[d],
  }));
}

function buildOverlay(rows, days) {
  const vixMap = new Map(rows.vix.map((p) => [new Date(p.t * 1000).toISOString().slice(0, 10), p.v]));
  const out = [];
  for (const p of rows.qqq) {
    const d = new Date(p.t * 1000).toISOString().slice(0, 10);
    const v = vixMap.get(d);
    if (v != null) out.push({ d, vix: Math.round(v * 100) / 100, qqq: Math.round(p.v * 100) / 100 });
  }
  return out.slice(-days);
}

const overlayCaches = new Map(); // days -> MemCache

function getOverlayCache(days) {
  if (overlayCaches.has(days)) return overlayCaches.get(days);
  const c = new memcache.MemCache('overlay-' + days, {
    ttl: OVERLAY_TTL,
    loader: async ({ force }) => {
      const [vix, qqq] = await Promise.all([
        volLoadDaily('^VIX', { force }),
        volLoadDaily('QQQ', { force }),
      ]);
      const rows = buildOverlay({ vix: vix.closes, qqq: qqq.closes }, days);
      return { days: rows.length, rows, vixFetchedAt: vix.fetchedAt, qqqFetchedAt: qqq.fetchedAt };
    },
  });
  overlayCaches.set(days, c);
  return c;
}

/* ---------------- 对外接口 ---------------- */

/** 只读本地已有的波动率快照权益价（不发上游请求），供多策略引擎盘中叠加最新价使用 */
function peekVolEquity() {
  try {
    if (volCache.has() && volCache.value && volCache.value.equity) {
      return { equity: volCache.value.equity, at: volCache.at || 0 };
    }
    const row = db.kvGet('vol-snapshot');
    if (row && row.value && row.value.equity) {
      return { equity: row.value.equity, at: Number(row.updatedAt) || 0 };
    }
  } catch { /* ignore */ }
  return null;
}

/** 波动率快照：绝不阻塞首屏 */
async function getVolState({ force = false } = {}) {
  // 1. 内存有值 → 直接给（过期就后台刷）
  if (!force && volCache.has()) {
    const val = volCache.getStaleOrNull();
    return { ...val, cached: !volCache.isFresh(), snapshotAgeMs: Date.now() - volCache.at };
  }
  // 2. 内存空 → 读库或采集（single-flight，并发合并）
  const val = await volCache.get({ force });
  return { ...val, cached: true, snapshotAgeMs: Date.now() - volCache.at };
}

/**
 * 已序列化的响应体：命中内存后直接吐字符串，不再 stringify。
 * 快照和情绪指数的版本一起决定字符串是否重建。
 */
let composed = { key: '', json: null };

function volStateJson() {
  if (!volCache.has()) return null;
  const fngRaw = fngCache.peek();
  const fngPart = fngRaw && fngRaw.score != null
    ? { ...fngRaw, ratingCn: RATING_CN[fngRaw.rating] || fngRaw.rating }
    : null;
  const key = `${volCache.at}|${fngRaw ? fngRaw.score : ''}|${fngPart?.fetchedAt || ''}`;
  if (composed.key === key && composed.json) return composed.json;
  const payload = { ...volCache.value, fearGreed: fngPart };
  try {
    composed = { key, json: JSON.stringify(payload) };
    return composed.json;
  } catch {
    return null;
  }
}

/** 情绪指数：同样绝不阻塞 */
async function getFearGreed({ force = false } = {}) {
  if (!force && fngCache.has()) {
    return { ...fngCache.getStaleOrNull(), cached: true, stale: !fngCache.isFresh() };
  }
  return fngCache.get({ force });
}

/** 日线叠加图 */
async function getOverlay(days, { force = false } = {}) {
  const c = getOverlayCache(days);
  return c.get({ force });
}

function stats() {
  return {
    vol: { has: volCache.has(), fresh: volCache.isFresh(), ageMs: volCache.has() ? Date.now() - volCache.at : null },
    fng: { has: fngCache.has(), fresh: fngCache.isFresh(), ageMs: fngCache.has() ? Date.now() - fngCache.at : null },
    overlay: [...overlayCaches.entries()].map(([d, c]) => ({ days: d, fresh: c.isFresh() })),
    db: db.info(),
  };
}

/** 预热：进程启动后立刻把库里的数据灌进内存，首次请求零等待 */
async function warmup() {
  try {
    const row = db.kvGet('vol-snapshot');
    if (row && row.value && row.value.spot) {
      volCache.value = row.value;
      volCache.at = row.updatedAt;
    }
  } catch (e) {
    console.warn('[cache] 波动率快照预热失败:', e.message);
  }
  try {
    const row = db.kvGet('fear-greed');
    if (row && row.value && Number.isFinite(Number(row.value.score))) {
      fngCache.value = row.value;
      fngCache.at = row.value._at || row.updatedAt;
    }
  } catch (e) {
    console.warn('[cache] 情绪指数预热失败:', e.message);
  }
  // 日线叠加图：直接从库构建，不碰网络
  try {
    for (const days of [126, 252]) {
      const q = db.dailyGet('QQQ');
      const v = db.dailyGet('^VIX');
      if (!Object.keys(q.closes || {}).length || !Object.keys(v.closes || {}).length) continue;
      const rows = buildOverlay({
        vix: storeToCloses(v.closes),
        qqq: storeToCloses(q.closes),
      }, days);
      if (!rows.length) continue;
      const c = getOverlayCache(days);
      c.value = {
        days: rows.length,
        rows,
        vixFetchedAt: v.fetchedAt ? new Date(v.fetchedAt).toISOString() : null,
        qqqFetchedAt: q.fetchedAt ? new Date(q.fetchedAt).toISOString() : null,
      };
      c.at = Math.min(q.fetchedAt || 0, v.fetchedAt || 0) || Date.now();
    }
  } catch (e) {
    console.warn('[cache] 叠加图预热失败:', e.message);
  }
}

module.exports = {
  getVolState, volStateJson, getFearGreed, getOverlay, stats, warmup, peekVolEquity,
  VOL_SNAPSHOT_TTL, FEAR_GREED_TTL, OVERLAY_TTL,
};
