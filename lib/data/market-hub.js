'use strict';

/**
 * 统一行情与宏观数据底座（MarketHub）：
 *   1. getDailyBars(symbol, opts)：优先 SQLite daily_closes，按多源优先级（腾讯美股 -> Yahoo）降级回源并回写，全站同标的同日只拉一次；
 *   2. getMacroSeries(fredId, opts)：统一 FRED 宏观序列缓存（kv('hub-fred-' + id)）与 stale 降级；
 *   3. getSourceHealth()：实时追踪各数据源成功率、连续失败次数与最近错误，供 AI 哨兵自愈诊断。
 */

const db = require('../db');
const lineage = require('./lineage');
const { fetchYahooOhlc } = require('../cta');
const { fetchTencentUsDaily } = require('../tencent-kline');
const { fetchFred } = require('../liquidity');

const DEFAULT_DAILY_TTL_MS = 12 * 3600 * 1000;
const DEFAULT_MACRO_TTL_MS = 6 * 3600 * 1000;

const inflightDaily = new Map();
const inflightMacro = new Map();
const sourceHealth = new Map();

function recordSource(sourceKey, ok, errMsg = '') {
  const cur = sourceHealth.get(sourceKey) || {
    source: sourceKey, okCount: 0, failCount: 0, failStreak: 0, lastOkAt: null, lastFailAt: null, lastError: '',
  };
  const now = Date.now();
  if (ok) {
    cur.okCount += 1;
    cur.failStreak = 0;
    cur.lastOkAt = now;
    cur.lastError = '';
  } else {
    cur.failCount += 1;
    cur.failStreak += 1;
    cur.lastFailAt = now;
    cur.lastError = String(errMsg || 'unknown').slice(0, 140);
  }
  sourceHealth.set(sourceKey, cur);
}

function closesMapToBars(closesMap) {
  return Object.keys(closesMap || {})
    .sort()
    .map((date) => {
      const c = Number(closesMap[date]);
      return Number.isFinite(c) && c > 0 ? { date, open: c, high: c, low: c, close: c } : null;
    })
    .filter(Boolean);
}

async function fetchDailyFromUpstream(symbol, { range = '2y', minRows = 30 } = {}) {
  const errs = [];
  // 1. 腾讯美股日线（国内直连稳定，无代理依赖）
  if (/^[A-Z]{1,6}$/.test(symbol)) {
    try {
      const rows = await fetchTencentUsDaily(symbol, 520);
      if (Array.isArray(rows) && rows.length >= minRows) {
        recordSource(`tencent:${symbol}`, true);
        return { rows, source: 'tencent' };
      }
      throw new Error(`腾讯日线不足(${rows?.length || 0})`);
    } catch (e) {
      recordSource(`tencent:${symbol}`, false, e.message);
      errs.push(`tencent:${e.message}`);
    }
  }
  // 2. Yahoo OHLC 兜底
  try {
    const rows = await fetchYahooOhlc(symbol, range);
    if (Array.isArray(rows) && rows.length >= minRows) {
      recordSource(`yahoo:${symbol}`, true);
      return { rows, source: 'yahoo' };
    }
    throw new Error(`Yahoo 日线不足(${rows?.length || 0})`);
  } catch (e) {
    recordSource(`yahoo:${symbol}`, false, e.message);
    errs.push(`yahoo:${e.message}`);
  }
  throw new Error(`${symbol} 多源均不可用（${errs.join('；')}）`);
}

async function getDailyBars(symbol, { minRows = 30, maxAgeMs = DEFAULT_DAILY_TTL_MS, range = '2y', force = false } = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) throw new Error('symbol 不能为空');

  const cached = db.dailyGet(sym);
  const cachedBars = closesMapToBars(cached?.closes);
  const ageMs = cached?.fetchedAt ? Date.now() - cached.fetchedAt : Infinity;
  if (!force && cachedBars.length >= minRows && ageMs < maxAgeMs) {
    return { symbol: sym, rows: cachedBars, source: 'sqlite', stale: false, fetchedAt: cached.fetchedAt };
  }

  if (inflightDaily.has(sym)) return inflightDaily.get(sym);
  const task = (async () => {
    const startedAt = Date.now();
    const assetId = sym === 'QQQ' ? 'raw.bars.qqq_1d' : sym === '^VIX' ? 'raw.bars.vix_1d' : '';
    try {
      const { rows, source } = await fetchDailyFromUpstream(sym, { range, minRows });
      const merged = { ...(cached?.closes || {}) };
      for (const r of rows) {
        if (r && r.date && Number.isFinite(r.close) && r.close > 0) merged[r.date] = r.close;
      }
      const now = Date.now();
      db.dailyPut(sym, merged, now);
      // 同步写入全站物理 OHLCV 底仓 market_bars
      try { db.barsPut(sym, rows, { freq: '1d', source, fetchedAt: now }); } catch { /* ignore */ }
      if (assetId) {
        try {
          lineage.recordAssetRun({
            assetId,
            payload: { asOf: rows[rows.length - 1]?.date || '', source, items: rows },
            triggerType: 'market_hub',
            sourceUsed: source,
            status: 'ok',
            startedAt,
            finishedAt: now,
            rowsOut: rows.length,
          });
        } catch { /* ignore */ }
      }
      return { symbol: sym, rows, source, stale: false, fetchedAt: now };
    } catch (e) {
      if (assetId) {
        try {
          lineage.recordAssetRun({
            assetId,
            payload: null,
            triggerType: 'market_hub',
            sourceUsed: cachedBars.length ? 'sqlite-stale' : '',
            status: cachedBars.length ? 'degraded' : 'failed',
            startedAt,
            finishedAt: Date.now(),
            error: e.message,
          });
        } catch { /* ignore */ }
      }
      if (cachedBars.length >= Math.min(10, minRows)) {
        return { symbol: sym, rows: cachedBars, source: 'sqlite-stale', stale: true, error: e.message, fetchedAt: cached?.fetchedAt || null };
      }
      throw e;
    } finally {
      inflightDaily.delete(sym);
    }
  })();
  inflightDaily.set(sym, task);
  return task;
}

async function getMacroSeries(fredId, { days = 365, maxAgeMs = DEFAULT_MACRO_TTL_MS, force = false } = {}) {
  const id = String(fredId || '').trim().toUpperCase();
  if (!id) throw new Error('fredId 不能为空');
  const kvKey = `hub-fred-${id}`;
  const cached = db.kvGet(kvKey);
  const ageMs = cached?.updatedAt ? Date.now() - cached.updatedAt : Infinity;
  if (!force && cached && Array.isArray(cached.value) && cached.value.length && ageMs < maxAgeMs) {
    return { id, rows: cached.value, source: 'sqlite', stale: false, fetchedAt: cached.updatedAt };
  }
  if (inflightMacro.has(id)) return inflightMacro.get(id);
  const task = (async () => {
    try {
      const rows = await fetchFred(id, days);
      recordSource(`fred:${id}`, true);
      db.kvSet(kvKey, rows);
      return { id, rows, source: 'fred', stale: false, fetchedAt: Date.now() };
    } catch (e) {
      recordSource(`fred:${id}`, false, e.message);
      if (cached && Array.isArray(cached.value) && cached.value.length) {
        return { id, rows: cached.value, source: 'sqlite-stale', stale: true, error: e.message, fetchedAt: cached.updatedAt };
      }
      throw e;
    } finally {
      inflightMacro.delete(id);
    }
  })();
  inflightMacro.set(id, task);
  return task;
}

function getSourceHealth() {
  const list = [...sourceHealth.values()].sort((a, b) => (b.failStreak - a.failStreak) || (b.failCount - a.failCount));
  return {
    tracked: list.length,
    degraded: list.filter((x) => x.failStreak >= 2),
    all: list,
  };
}

function clearSourceErrors() {
  sourceHealth.clear();
}

module.exports = {
  getDailyBars,
  getMacroSeries,
  getSourceHealth,
  recordSource,
  clearSourceErrors,
  DEFAULT_DAILY_TTL_MS,
  DEFAULT_MACRO_TTL_MS,
};
