'use strict';

/**
 * 本地历史日线单一来源：把散落在 daily_closes 与各 Tab kv 快照里的收盘序列合并去重。
 * 缺失标的（QQQ/NVDA/GOOGL/ORCL）由启动预热用既有腾讯美股日线源初始化并写入 daily_closes。
 */

const db = require('./db');

const LOCAL_SYMBOLS = ['QQQ', 'NVDA', 'GOOGL', 'ORCL'];
const MIN_LOCAL_BARS = 200;

function parseSeries(input) {
  const out = [];
  if (!input) return out;
  if (!Array.isArray(input) && typeof input === 'object') {
    for (const [d, v] of Object.entries(input)) {
      const day = String(d || '').slice(0, 10);
      const val = Number(v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(val) && val > 0) out.push({ d: day, v: val });
    }
    return out;
  }
  if (!Array.isArray(input)) return out;
  for (const it of input) {
    if (!it || typeof it !== 'object') continue;
    let d = it.d || it.date || it.t || it.day || '';
    if (typeof d === 'number') d = new Date(d > 1e12 ? d : d * 1000).toISOString().slice(0, 10);
    d = String(d || '').slice(0, 10);
    const raw = it.v != null ? it.v : it.c != null ? it.c : it.close != null ? it.close : it.value;
    const v = Number(raw);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(v) && v > 0) out.push({ d, v });
  }
  return out;
}

function kvValue(key) {
  try {
    const row = db.kvGet(key);
    return row && row.value ? row.value : null;
  } catch {
    return null;
  }
}

function collectLocalSeries(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  const others = [];
  const add = (input) => {
    const rows = parseSeries(input);
    if (rows.length) others.push(rows);
  };

  if (sym === 'QQQ') {
    add(kvValue('etf')?.qqqHist);
    for (const key of ['cta', 'leading', 'commodities', 'fed', 'institutional', 'liquidity']) {
      add(kvValue(key)?.qqq);
    }
    add(kvValue('buybacks')?.qqqHist);
    add(kvValue('lihuo')?.qqqHist);
  } else {
    const lihuo = kvValue('lihuo');
    const asset = (lihuo?.assets || []).find((a) => a && String(a.symbol || '').toUpperCase() === sym);
    add(asset?.hist);
    const cd = kvValue('chandong-sym-' + sym);
    add(cd?.payload?.charts?.daily?.bars || cd?.charts?.daily?.bars);
    add(kvValue('liquidity')?.stocks?.[sym.toLowerCase()]?.hist);
  }

  const daily = db.dailyGet(sym);
  const closes = daily && daily.closes ? daily.closes : {};
  const map = new Map();
  for (const rows of others) {
    for (const p of rows) map.set(p.d, p.v);
  }
  // DB 日线是已确认的持久层基线，同日覆盖其它快照
  for (const [day, val] of Object.entries(closes)) {
    const v = Number(val);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(v) && v > 0) map.set(day, v);
  }
  const series = [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([d, v]) => ({ d, v }));
  return { series, dailyCount: Object.keys(closes).length, dailyFetchedAt: daily?.fetchedAt || null };
}

function persistSeries(symbol, series, fetchedAt) {
  if (!series.length) return;
  const daily = db.dailyGet(symbol);
  const closes = { ...(daily?.closes || {}) };
  let added = 0;
  for (const p of series) {
    if (closes[p.d] == null) {
      closes[p.d] = p.v;
      added += 1;
    }
  }
  if (added || !Object.keys(daily?.closes || {}).length) {
    db.dailyPut(symbol, closes, daily?.fetchedAt || fetchedAt || Date.now());
  }
}

function getLocalSeries(symbol, { limit = 0, persist = true, fetchedAt = null } = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  const { series, dailyFetchedAt } = collectLocalSeries(sym);
  if (persist && series.length) persistSeries(sym, series, fetchedAt || dailyFetchedAt);
  return limit > 0 ? series.slice(-limit) : series;
}

let warmPromise = null;

async function doWarmLocalHistories(symbols, limit) {
  const report = {};
  let tencent = null;
  for (const raw of symbols) {
    const sym = String(raw || '').trim().toUpperCase();
    if (!sym) continue;
    const local = getLocalSeries(sym, { persist: true });
    if (local.length >= MIN_LOCAL_BARS) {
      report[sym] = { count: local.length, source: 'local' };
      continue;
    }
    try {
      if (!tencent) tencent = require('./tencent-kline');
      const bars = await tencent.fetchTencentUsDaily(sym, limit);
      const closes = {};
      for (const b of bars) {
        if (b && b.t && Number.isFinite(Number(b.c)) && Number(b.c) > 0) closes[b.t] = Number(b.c);
      }
      if (Object.keys(closes).length) db.dailyPut(sym, closes, Date.now());
      const merged = getLocalSeries(sym, { persist: true });
      report[sym] = { count: merged.length, source: 'tencent' };
    } catch (e) {
      report[sym] = { count: local.length, source: 'local', error: String(e && e.message || e) };
    }
  }
  return report;
}

function warmLocalHistories(symbols = LOCAL_SYMBOLS, { limit = 640 } = {}) {
  if (warmPromise) return warmPromise;
  const list = Array.isArray(symbols) && symbols.length ? symbols : LOCAL_SYMBOLS;
  warmPromise = doWarmLocalHistories(list, limit).catch((e) => {
    const report = {};
    for (const sym of list) report[String(sym).toUpperCase()] = { count: 0, source: 'local', error: String(e && e.message || e) };
    return report;
  });
  return warmPromise;
}

module.exports = {
  LOCAL_SYMBOLS,
  MIN_LOCAL_BARS,
  parseSeries,
  collectLocalSeries,
  getLocalSeries,
  warmLocalHistories,
};
