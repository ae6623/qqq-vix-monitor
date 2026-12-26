'use strict';

/**
 * 量化 · 美股买卖点分析系统 — 三周期采集、缓存与全池扫描调度。
 *
 * 日线：腾讯美股日 K（smartbox 解析后缀 + 640 根，串行）→ Yahoo 2y/1d → 东财 push2his（串行）→ 新浪美股日 K → SQLite daily_closes；
 * 周线：日线自然周无损聚合（不足时 Yahoo 5y/1wk 兜底）；
 * 30F：Yahoo 60d/30m，失败返回 available:false 由前端标注「30F 暂缺」。
 * 缓存：kv('chandong-sym-<SYMBOL>') + 进程 LRU(40)，TTL 15 分钟；
 * 扫描：kv('chandong-scanner-v1')，TTL 15 分钟，3 路并发闸门；
 * 快照按 ENGINE_VERSION 失效，算法新增字段后无需等待旧 TTL 过期。
 */

const db = require('./db');
const { curlGet, PROXY } = require('./liquidity');
const engine = require('./chandong-engine');
const breadth = require('./chandong-breadth');
const { fetchTencentUsDaily } = require('./tencent-kline');

const TTL_MS = 15 * 60 * 1000;
const LRU_MAX = 40;
const ENGINE_VERSION = 3;
const SCAN_KEY = 'chandong-scanner-v1';
const SCAN_CONCURRENCY = 3;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

const SYMBOLS = [
  { symbol: 'QQQ', name: '纳指 100 ETF', short: 'QQQ', leveraged: false },
  { symbol: 'SPY', name: '标普 500 ETF', short: 'SPY', leveraged: false },
  { symbol: 'TQQQ', name: '3 倍做多纳指 ETF', short: 'TQQQ', leveraged: true },
  { symbol: 'NVDA', name: '英伟达', short: 'NVDA', leveraged: false },
  { symbol: 'TSLA', name: '特斯拉', short: 'TSLA', leveraged: false },
  { symbol: 'AAPL', name: '苹果', short: 'AAPL', leveraged: false },
  { symbol: 'MSFT', name: '微软', short: 'MSFT', leveraged: false },
  { symbol: 'META', name: 'Meta', short: 'META', leveraged: false },
  { symbol: 'AMZN', name: '亚马逊', short: 'AMZN', leveraged: false },
  { symbol: 'GOOGL', name: '谷歌', short: 'GOOGL', leveraged: false },
  { symbol: 'AVGO', name: '博通', short: 'AVGO', leveraged: false },
  { symbol: 'AMD', name: '超威半导体', short: 'AMD', leveraged: false },
  { symbol: 'SOXL', name: '3 倍做多半导体 ETF', short: 'SOXL', leveraged: true },
  { symbol: 'BTC-USD', name: '比特币', short: 'BTC', leveraged: false },
  { symbol: 'IBIT', name: '比特币 ETF', short: 'IBIT', leveraged: false },
  { symbol: 'GLD', name: '黄金 ETF', short: 'GLD', leveraged: false },
];
const SYMBOL_MAP = new Map(SYMBOLS.map((s) => [s.symbol, s]));
const DEFAULT_SYMBOLS = SYMBOLS.map((s) => s.symbol);
const QUICK_SYMBOLS = SYMBOLS.map((s) => ({ ...s }));
const SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,14}$/;

function shortErr(e) {
  const msg = String((e && e.message) || e || '未知错误').replace(/\s+/g, ' ').trim();
  return msg.length > 140 ? `${msg.slice(0, 137)}...` : msg;
}

function normalizeSymbol(raw) {
  const s = String(raw || '').trim().toUpperCase();
  return SYMBOL_RE.test(s) ? s : null;
}

function metaFor(symbol) {
  const known = SYMBOL_MAP.get(symbol);
  if (known) return { ...known };
  return { symbol, name: symbol, short: symbol, leveraged: engine.LEVERAGED_SET.has(symbol) };
}

function etDate(sec) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(sec * 1000));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function etDateTime(sec) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(sec * 1000));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  const hh = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hh}:${get('minute')}`;
}

function normalizeBars(rows) {
  const map = new Map();
  for (const row of rows || []) {
    if (!row || typeof row !== 'object') continue;
    const t = String(row.t != null ? row.t : (row.date || '')).trim();
    if (!/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(t)) continue;
    const c = Number(row.c != null ? row.c : row.close);
    if (!Number.isFinite(c) || c <= 0) continue;
    const o = Number(row.o != null ? row.o : row.open);
    const h = Number(row.h != null ? row.h : row.high);
    const l = Number(row.l != null ? row.l : row.low);
    const v = Number(row.v != null ? row.v : row.volume);
    map.set(t, {
      t,
      o: Number.isFinite(o) && o > 0 ? o : c,
      h: Number.isFinite(h) && h > 0 ? h : c,
      l: Number.isFinite(l) && l > 0 ? l : c,
      c,
      v: Number.isFinite(v) && v > 0 ? v : 0,
    });
  }
  return Array.from(map.values()).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

/* ---------------- 上游采集 ---------------- */

async function fetchYahooBars(symbol, opts) {
  const { range, interval, minBars, timeout = 25 } = opts;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`
    + `?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}&includePrePost=false`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await curlGet(url, { timeout, proxy: PROXY || undefined, headers });
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      lastErr = new Error(/^\s*</.test(text) ? `Yahoo ${symbol} 返回 HTML（疑似被网络拦截）` : `Yahoo ${symbol} 返回非 JSON`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
      continue;
    }
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
    const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
    const rows = [];
    const intraday = /m|h/.test(interval);
    (r.timestamp || []).forEach((ts, i) => {
      const c = q.close && q.close[i];
      if (c == null || !Number.isFinite(Number(c)) || Number(c) <= 0) return;
      const t = intraday ? etDateTime(ts) : etDate(ts);
      rows.push({
        t,
        o: q.open ? q.open[i] : c,
        h: q.high ? q.high[i] : c,
        l: q.low ? q.low[i] : c,
        c,
        v: q.volume ? q.volume[i] : 0,
      });
    });
    const normalized = normalizeBars(rows);
    if (normalized.length < (minBars || 1)) throw new Error(`Yahoo ${symbol} ${interval} 根数不足（${normalized.length}）`);
    return normalized;
  }
  throw lastErr || new Error(`Yahoo ${symbol} 请求失败`);
}

let emChain = Promise.resolve();
function push2hisSerial(fn) {
  const run = emChain.then(fn, fn);
  emChain = run.catch(() => {});
  return run;
}

async function fetchEastmoneyDaily(symbol, minBars) {
  const secids = [`105.${symbol}`, `107.${symbol}`];
  let lastErr = null;
  for (const secid of secids) {
    try {
      const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${encodeURIComponent(secid)}`
        + '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=1&end=20500101&lmt=600';
      const text = await push2hisSerial(() => curlGet(url, {
        timeout: 25, proxy: PROXY || undefined,
        headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://quote.eastmoney.com/' },
      }));
      let json;
      try { json = JSON.parse(text); } catch {
        throw new Error(/^\s*</.test(text) ? `东财 ${symbol} 返回 HTML` : `东财 ${symbol} 返回非 JSON`);
      }
      const lines = json && json.data && json.data.klines;
      if (!Array.isArray(lines) || !lines.length) throw new Error(`东财 ${symbol} 无数据`);
      const rows = lines.map((line) => {
        const parts = String(line).split(',');
        return {
          t: parts[0], o: Number(parts[1]), c: Number(parts[2]),
          h: Number(parts[3]), l: Number(parts[4]), v: Number(parts[5]),
        };
      });
      const normalized = normalizeBars(rows);
      if (normalized.length < (minBars || 1)) throw new Error(`东财 ${symbol} 日线不足（${normalized.length}）`);
      return normalized;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error(`东财 ${symbol} 请求失败`);
}

async function fetchSinaDaily(symbol, minBars) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(symbol)}&___qn=3`;
  const text = await curlGet(url, {
    timeout: 25, proxy: PROXY || undefined,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://finance.sina.com.cn' },
  });
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error(`新浪 ${symbol} 日线非 JSON`);
  let arr;
  try { arr = JSON.parse(text.slice(start, end + 1)); } catch {
    throw new Error(`新浪 ${symbol} 日线非 JSON`);
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error(`新浪 ${symbol} 无数据`);
  const rows = arr.map((x) => ({
    t: x.d, o: Number(x.o), h: Number(x.h), l: Number(x.l), c: Number(x.c), v: Number(x.v),
  }));
  const normalized = normalizeBars(rows).slice(-520);
  if (normalized.length < (minBars || 1)) throw new Error(`新浪 ${symbol} 日线不足（${normalized.length}）`);
  return normalized;
}

function fetchLocalDaily(symbol, minBars) {
  const local = db.dailyGet(symbol);
  const closes = (local && local.closes) || {};
  const rows = Object.keys(closes).sort().map((day) => ({
    t: day, o: closes[day], h: closes[day], l: closes[day], c: closes[day], v: 0,
  }));
  const normalized = normalizeBars(rows).slice(-520);
  if (normalized.length < (minBars || 1)) throw new Error(`本地日线不足（${normalized.length}）`);
  return normalized;
}

async function fetchTencentDaily(symbol, minBars) {
  const bars = await fetchTencentUsDaily(symbol, 640);
  const normalized = normalizeBars(bars);
  if (normalized.length < (minBars || 1)) throw new Error(`腾讯 ${symbol} 日线不足（${normalized.length}）`);
  return normalized;
}

async function fetchDailyChain(symbol, minBars) {
  const errors = [];
  try {
    return { bars: await fetchTencentDaily(symbol, minBars), source: 'tencent' };
  } catch (e) {
    errors.push(`腾讯: ${shortErr(e)}`);
  }
  try {
    return { bars: await fetchYahooBars(symbol, { range: '2y', interval: '1d', minBars }), source: 'yahoo' };
  } catch (e) {
    errors.push(`Yahoo: ${shortErr(e)}`);
  }
  try {
    return { bars: await fetchEastmoneyDaily(symbol, minBars), source: 'eastmoney' };
  } catch (e) {
    errors.push(`东财: ${shortErr(e)}`);
  }
  try {
    return { bars: await fetchSinaDaily(symbol, minBars), source: 'sina' };
  } catch (e) {
    errors.push(`新浪: ${shortErr(e)}`);
  }
  try {
    return { bars: fetchLocalDaily(symbol, minBars), source: 'local' };
  } catch (e) {
    errors.push(`本地: ${shortErr(e)}`);
  }
  throw new Error(`日线采集失败（${errors.join('；')}）`);
}

function aggregateWeekly(dailyBars) {
  const groups = new Map();
  for (const b of dailyBars) {
    const day = b.t.slice(0, 10);
    const d = new Date(`${day}T00:00:00Z`);
    const dow = d.getUTCDay();
    const shift = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(d.getTime() + shift * 86400000).toISOString().slice(0, 10);
    let g = groups.get(monday);
    if (!g) {
      g = { key: monday, t: day, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
      groups.set(monday, g);
    } else {
      g.t = day;
      g.h = Math.max(g.h, b.h);
      g.l = Math.min(g.l, b.l);
      g.c = b.c;
      g.v += b.v;
    }
  }
  return Array.from(groups.values())
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map((g) => ({ t: g.t, o: g.o, h: g.h, l: g.l, c: g.c, v: g.v }));
}

async function loadPeriods(symbol) {
  const daily = await fetchDailyChain(symbol, 120);
  let weeklyBars = aggregateWeekly(daily.bars);
  let weeklySource = 'daily-agg';
  const errors = [];
  if (weeklyBars.length < 50) {
    try {
      weeklyBars = await fetchYahooBars(symbol, { range: '5y', interval: '1wk', minBars: 50, timeout: 20 });
      weeklySource = 'yahoo';
    } catch (e) {
      errors.push(`周线兜底: ${shortErr(e)}`);
    }
  }
  if (!weeklyBars.length) weeklyBars = aggregateWeekly(daily.bars);

  let min30Bars = [];
  let min30Error = '';
  let min30Source = 'unavailable';
  try {
    min30Bars = await fetchYahooBars(symbol, { range: '60d', interval: '30m', minBars: 30, timeout: 22 });
    if (min30Bars.length) min30Source = 'yahoo';
  } catch (e) {
    // Yahoo 30m 被拦截时尝试新浪美股 60m K 线兜底，减少降级为两周期的概率
    try {
      const sinaSym = String(symbol || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var%20_m=/US_MinKService.getMinK?symbol=${encodeURIComponent(sinaSym)}&type=60&___qn=3`;
      const text = await curlGet(url, { timeout: 14, headers: { Accept: '*/*', Referer: 'https://finance.sina.com.cn' } });
      const s = String(text || '');
      const a = s.indexOf('[');
      const b = s.lastIndexOf(']');
      if (a >= 0 && b > a) {
        const arr = JSON.parse(s.slice(a, b + 1));
        const parsed = (Array.isArray(arr) ? arr : []).map((r) => ({
          date: String(r.d || '').slice(0, 16),
          open: Number(r.o), high: Number(r.h), low: Number(r.l), close: Number(r.c),
          volume: Number(r.v) || 0,
        })).filter((r) => r.date && Number.isFinite(r.close) && r.close > 0);
        if (parsed.length >= 30) {
          min30Bars = parsed.slice(-240);
          min30Source = 'sina_60m';
        }
      }
    } catch { /* ignore */ }
    if (!min30Bars.length) {
      min30Error = '30m 短周期源暂限流，已平稳降级为周+日双周期评估';
    }
  }
  return {
    dailyBars: daily.bars,
    weeklyBars,
    min30Bars,
    sources: { daily: daily.source, weekly: weeklySource, min30: min30Source },
    min30Error,
    errors,
  };
}

/* ---------------- 缓存层 ---------------- */

const lru = new Map();
const inflight = new Map();

function symKey(symbol) {
  return `chandong-sym-${symbol}`;
}

function touchLru(symbol, entry) {
  if (lru.has(symbol)) lru.delete(symbol);
  lru.set(symbol, entry);
  while (lru.size > LRU_MAX) {
    const oldest = lru.keys().next().value;
    lru.delete(oldest);
  }
}

function readMem(symbol) {
  const hit = lru.get(symbol);
  if (!hit) return null;
  touchLru(symbol, hit);
  return hit;
}

function readDisk(symbol) {
  try {
    const row = db.kvGet(symKey(symbol));
    if (!row || !row.value || !row.value.payload) return null;
    if (Number(row.value.engineVersion) !== ENGINE_VERSION) return null;
    const payload = row.value.payload;
    if (!payload || payload.available === false || !payload.symbol) return null;
    const at = Number(row.updatedAt) || Date.parse(payload.updatedAt) || 0;
    return { payload, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeDisk(symbol, payload) {
  try {
    db.kvSet(symKey(symbol), { payload, engineVersion: ENGINE_VERSION });
  } catch { /* ignore */ }
}

function withMeta(payload, cached, stale) {
  return {
    ...payload,
    cached: !!cached,
    stale: !!(stale || payload.stale),
    meta: {
      quickSymbols: QUICK_SYMBOLS,
      defaultSymbol: 'QQQ',
      concurrency: SCAN_CONCURRENCY,
    },
  };
}

async function refreshSymbol(symbol, force) {
  const key = symbol;
  if (inflight.has(key)) return inflight.get(key);
  const task = (async () => {
    const prevMem = readMem(symbol);
    const prevDisk = readDisk(symbol);
    const prev = prevMem || prevDisk;
    const now = Date.now();
    if (!prevDisk && !prevMem) {
      // cold start always hits upstream
    } else if (!force) {
      const freshEntry = prevMem && now - prevMem.at < TTL_MS ? prevMem : (prevDisk && now - prevDisk.at < TTL_MS ? prevDisk : null);
      if (freshEntry) return freshEntry;
    }
    const meta = metaFor(symbol);
    try {
      const loaded = await loadPeriods(symbol);
      const payload = engine.analyze({
        symbol,
        name: meta.name,
        isLeveraged: meta.leveraged,
        daily: loaded.dailyBars,
        weekly: loaded.weeklyBars,
        min30: loaded.min30Bars,
        updatedAt: new Date().toISOString(),
        sources: loaded.sources,
        errors: loaded.errors,
      });
      if (loaded.min30Error) payload.min30Error = loaded.min30Error;
      if (loaded.sources && loaded.sources.daily === 'local') payload.stale = true;
      payload.engineVersion = ENGINE_VERSION;
      const entry = { payload, at: Date.now() };
      touchLru(symbol, entry);
      writeDisk(symbol, payload);
      return entry;
    } catch (e) {
      if (prev && prev.payload) {
        return {
          payload: {
            ...prev.payload,
            stale: true,
            errors: [...(prev.payload.errors || []), `上游不可用，沿用上次缓存（${shortErr(e)}）`],
          },
          at: prev.at || Date.now(),
          fromFallback: true,
        };
      }
      throw e;
    }
  })().finally(() => { inflight.delete(key); });
  inflight.set(key, task);
  return task;
}

async function getChandong(options) {
  const opts = options || {};
  const symbol = normalizeSymbol(opts.symbol || 'QQQ');
  if (!symbol) throw new Error('无效的美股代码');
  const force = !!opts.force;
  if (!force) {
    const mem = readMem(symbol);
    if (mem && Date.now() - mem.at < TTL_MS) return withMeta(mem.payload, true, false);
    const disk = readDisk(symbol);
    if (disk && Date.now() - disk.at < TTL_MS) {
      touchLru(symbol, disk);
      return withMeta(disk.payload, true, false);
    }
    if (inflight.has(symbol)) {
      const prev = mem || disk;
      if (prev && prev.payload) return withMeta(prev.payload, true, false);
    }
  }
  const entry = await refreshSymbol(symbol, force);
  const fromCache = !force && entry.fromFallback;
  return withMeta(entry.payload, fromCache, entry.payload.stale);
}

/* ---------------- 全池扫描 ---------------- */

let scanMem = null;
let scanInflight = null;

function readScanDisk() {
  try {
    const row = db.kvGet(SCAN_KEY);
    if (!row || !row.value || !row.value.rowsBySymbol) return null;
    if (Number(row.value.engineVersion) !== ENGINE_VERSION) return null;
    const at = Number(row.updatedAt) || Date.parse(row.value.updatedAt) || 0;
    return { rowsBySymbol: row.value.rowsBySymbol, updatedAt: row.value.updatedAt || null, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeScanDisk(rowsBySymbol, updatedAt) {
  const value = { rowsBySymbol, updatedAt, engineVersion: ENGINE_VERSION };
  try { db.kvSet(SCAN_KEY, value); } catch { /* ignore */ }
  scanMem = { rowsBySymbol, updatedAt, at: Date.now() };
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(null).map(async () => {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function parseSymbols(raw) {
  if (Array.isArray(raw)) return raw.map(normalizeSymbol).filter(Boolean);
  if (typeof raw === 'string' && raw.trim()) {
    return raw.split(',').map(normalizeSymbol).filter(Boolean);
  }
  return [];
}

function scanCachedResponse(source, requested, extra = {}) {
  return {
    available: true,
    updatedAt: source.updatedAt,
    scannedAt: new Date(source.at || Date.now()).toISOString(),
    stale: false,
    cached: true,
    symbols: requested,
    rows: requested.map((s) => source.rowsBySymbol[s]).filter(Boolean),
    quickSymbols: QUICK_SYMBOLS,
    errors: [],
    ...extra,
  };
}

async function getChandongScan(options) {
  const opts = options || {};
  const force = !!opts.force;
  const requestedRaw = parseSymbols(opts.symbols);
  const requested = requestedRaw.length ? Array.from(new Set(requestedRaw)).slice(0, 24) : DEFAULT_SYMBOLS.slice();
  const mem = scanMem || null;
  const disk = readScanDisk();
  const prevSource = mem || disk;
  const hasAll = (src) => !!(src && src.rowsBySymbol && requested.every((s) => src.rowsBySymbol[s]));
  if (!force && mem && Date.now() - mem.at < TTL_MS && hasAll(mem)) {
    return scanCachedResponse(mem, requested);
  }
  if (!force && disk && Date.now() - disk.at < TTL_MS && hasAll(disk)) {
    scanMem = { ...disk };
    return scanCachedResponse(disk, requested);
  }
  // 过期但有旧扫描结果：立即返回旧值并后台刷新，不阻塞首屏
  if (!force && hasAll(prevSource)) {
    if (!scanInflight) {
      const prevRows = prevSource.rowsBySymbol || {};
      refreshScan(requested, false, prevRows).catch((e) => {
        console.warn('[chandong] 全池扫描后台刷新失败:', e && e.message ? e.message : e);
      });
    }
    return scanCachedResponse(prevSource, requested, { stale: true, refreshing: true });
  }
  return refreshScan(requested, force, (prevSource && prevSource.rowsBySymbol) || {});
}

function refreshScan(requested, force, prevRows) {
  if (scanInflight) return scanInflight;
  scanInflight = (async () => {
    const errors = [];
    let hadError = false;
    const results = await mapLimit(requested, SCAN_CONCURRENCY, async (symbol) => {
      try {
        const a = await getChandong({ symbol, force });
        if (!a || a.available === false) throw new Error((a && a.error) || '分析不可用');
        const row = engine.buildScanRow(a);
        if (!row) throw new Error('扫描摘要为空');
        row.stale = !!a.stale;
        if (a.stale) hadError = true;
        return row;
      } catch (e) {
        hadError = true;
        errors.push(`${symbol}: ${shortErr(e)}`);
        const old = prevRows[symbol];
        if (old) return { ...old, stale: true, error: shortErr(e) };
        return { symbol, name: metaFor(symbol).name, stale: true, error: shortErr(e), flags: {} };
      }
    });

    const merged = { ...prevRows };
    results.forEach((row) => { if (row && row.symbol) merged[row.symbol] = row; });
    const updatedAt = new Date().toISOString();
    const rows = requested.map((s) => merged[s]).filter(Boolean);
    if (!rows.length) {
      throw new Error(errors.length ? errors.join('；') : '全池扫描暂不可用');
    }
    writeScanDisk(merged, updatedAt);
    return {
      available: true,
      updatedAt,
      scannedAt: updatedAt,
      stale: hadError,
      cached: false,
      symbols: requested,
      rows,
      quickSymbols: QUICK_SYMBOLS,
      errors,
    };
  })().finally(() => { scanInflight = null; });
  return scanInflight;
}

/* ---------------- 大盘广度（独立 30 分钟缓存，与单票并行） ---------------- */

function cachedSnapshotBars(symbol, minBars) {
  const need = Math.max(60, Number(minBars) || 60);
  const memHit = lru.get(symbol);
  const memBars = memHit && memHit.payload && memHit.payload.charts && memHit.payload.charts.daily && memHit.payload.charts.daily.bars;
  if (Array.isArray(memBars) && memBars.length >= need) return memBars;
  try {
    const row = db.kvGet(symKey(symbol));
    const diskBars = row && row.value && row.value.payload && row.value.payload.charts && row.value.payload.charts.daily && row.value.payload.charts.daily.bars;
    if (Array.isArray(diskBars) && diskBars.length >= need) return diskBars;
  } catch { /* ignore */ }
  return null;
}

async function loadBreadthDaily(symbol, minBars) {
  const need = Math.max(60, Number(minBars) || 60);
  const cached = cachedSnapshotBars(symbol, need);
  if (cached) return { bars: cached, source: 'snapshot' };
  return fetchDailyChain(symbol, need);
}

async function getChandongBreadth(options) {
  const opts = options || {};
  return breadth.getChandongBreadth({
    force: !!opts.force,
    allowStale: !!opts.allowStale,
    config: opts.config,
    tvQuotes: opts.tvQuotes,
    tvTimeoutMs: opts.tvTimeoutMs,
    loadDaily: loadBreadthDaily,
  });
}

function warmupBreadth() {
  return breadth.warmupBreadth();
}

function warmupChandong() {
  let hit = false;
  for (const symbol of DEFAULT_SYMBOLS) {
    if (lru.has(symbol)) { hit = true; continue; }
    const disk = readDisk(symbol);
    if (disk) {
      touchLru(symbol, disk);
      hit = true;
    }
  }
  if (!scanMem) {
    const scan = readScanDisk();
    if (scan) scanMem = scan;
  }
  try { breadth.warmupBreadth(); } catch { /* ignore */ }
  return hit;
}

module.exports = {
  getChandong,
  getChandongScan,
  getChandongBreadth,
  warmupChandong,
  warmupBreadth,
  TTL_MS,
  ENGINE_VERSION,
  SCAN_CONCURRENCY,
  SYMBOLS,
  DEFAULT_SYMBOLS,
  QUICK_SYMBOLS,
  KV_PREFIX: 'chandong-sym-',
  SCAN_KEY,
  normalizeSymbol,
  aggregateWeekly,
  normalizeBars,
  _internal: { fetchTencentDaily, fetchYahooBars, fetchEastmoneyDaily, fetchSinaDaily, fetchLocalDaily, fetchDailyChain, loadPeriods },
};
