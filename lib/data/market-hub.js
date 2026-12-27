'use strict';

/**
 * 统一行情与宏观数据底座（MarketHub）：
 *   1. getDailyBars(symbol, opts)：优先本地 SQLite（market_bars / daily_closes），按多源优先级
 *      （新浪美股 → 腾讯美股 → Yahoo；期货腾讯期货(PL/PA)→新浪全球期货；外汇腾讯外汇；波动率指数 CBOE CSV）
 *      降级回源并回写，全站同标的同日只拉一次；全部失败时返回本地或调用方旧快照历史并标 stale
 *   2. getMacroSeries(fredId, opts)：统一 FRED 宏观序列缓存（kv('hub-fred-' + id)）与 stale 降级；
 *   3. getSourceHealth()：实时追踪各数据源成功率、连续失败次数与最近错误，供 AI 哨兵自愈诊断。
 */

const db = require('../db');
const lineage = require('./lineage');
const { fetchYahooOhlc } = require('./yahoo-ohlc');
const { fetchTencentUsDaily } = require('../tencent-kline');
const { fetchFred } = require('../liquidity');
const { fetchGet, curlGet } = require('../http-client');

const DEFAULT_DAILY_TTL_MS = 12 * 3600 * 1000;
const DEFAULT_MACRO_TTL_MS = 6 * 3600 * 1000;
const DATA_LIMIT = 640;
const CONSISTENCY_TOLERANCE = 0.2;

const SINA_HEADERS = { Accept: '*/*', Referer: 'https://finance.sina.com.cn' };

const SINA_FUTURES_MAP = {
  'CL=F': { code: 'CL' },
  'GC=F': { code: 'GC' },
  'SI=F': { code: 'SI' },
  'HG=F': { code: 'HG', scale: 0.01 }, // 新浪铜为美分/磅，统一转美元/磅
  'HO=F': { code: 'HO' }, // 新浪 NG 与 Yahoo NG=F 口径长期偏差 >20%，不接入避免污染，沿用旧快照/降级
  'ES=F': { code: 'ES' },
  'NQ=F': { code: 'NQ' },
  'BTC-USD': { code: 'BTC' },
  'BZ=F': { code: 'BZ' },
  'RB=F': { code: 'RB' },
  // 新浪 PL/PA 合约已停更（仅剩 2019 年一笔），改用仍在更新的 XPT/XPD 历史序列
  'PL=F': { code: 'XPT' },
  'PA=F': { code: 'XPD' },
};

// 腾讯外盘期货实时行情（hf_ 前缀，最新交易日 OHLC 与新浪 XPT/XPD 历史合并）
const TENCENT_FUTURES_MAP = {
  'PL=F': { code: 'hf_XPT', historyCode: 'XPT' },
  'PA=F': { code: 'hf_XPD', historyCode: 'XPD' },
};

const TENCENT_FX_MAP = {
  'JPY=X': { code: 'whUSDJPY' },
};

const CBOE_MAP = {
  '^VIX': 'VIX',
  '^VVIX': 'VVIX',
  '^VXN': 'VXN',
  '^VIX9D': 'VIX9D',
  '^VIX3M': 'VIX3M',
  '^VIX6M': 'VIX6M',
};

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

function numOr(v, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** 统一标准行 {date, open, high, low, close, volume}；兼容 {d,v} 历史快照与各源字段 */
function normalizeRows(input) {
  const arr = Array.isArray(input) ? input : [];
  const byDate = new Map();
  for (const raw of arr) {
    if (!raw) continue;
    const date = String(raw.date ?? raw.trade_date ?? raw.d ?? raw.t ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const hasCloseField = raw.close != null || raw.c != null;
    const close = Number(hasCloseField ? (raw.close ?? raw.c) : raw.v);
    if (!Number.isFinite(close) || close <= 0) continue;
    const open = numOr(raw.open ?? raw.o, close);
    const high = numOr(raw.high ?? raw.h, close);
    const low = numOr(raw.low ?? raw.l, close);
    const volRaw = raw.volume ?? raw.vol ?? (hasCloseField ? raw.v : undefined);
    const volume = volRaw != null && Number.isFinite(Number(volRaw)) ? Number(volRaw) : null;
    byDate.set(date, { date, open, high, low, close, volume });
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function closesMapToBars(closesMap) {
  return Object.keys(closesMap || {})
    .sort()
    .map((date) => {
      const c = Number(closesMap[date]);
      return Number.isFinite(c) && c > 0 ? { date, open: c, high: c, low: c, close: c, volume: null } : null;
    })
    .filter(Boolean);
}

async function fetchUpstreamText(url, { timeout = 15, headers = {}, preferNode = false } = {}) {
  const first = preferNode ? fetchGet : curlGet;
  const second = preferNode ? curlGet : fetchGet;
  try {
    return await first(url, { timeout, headers });
  } catch (e) {
    try {
      return await second(url, { timeout, headers });
    } catch (e2) {
      throw new Error(`${e.message} / ${e2.message}`);
    }
  }
}

function parseJsonpArray(text) {
  const s = String(text || '');
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('JSONP 响应非数组');
  let arr;
  try {
    arr = JSON.parse(s.slice(start, end + 1));
  } catch {
    throw new Error('JSONP 解析失败');
  }
  if (!Array.isArray(arr)) throw new Error('JSONP 响应非数组');
  return arr;
}

function parseSinaUsRows(arr, limit = DATA_LIMIT) {
  const rows = [];
  for (const x of Array.isArray(arr) ? arr : []) {
    if (!x) continue;
    const date = String(x.d ?? x.date ?? '').slice(0, 10);
    const close = Number(x.c ?? x.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close <= 0) continue;
    rows.push({
      date,
      open: numOr(x.o ?? x.open, close),
      high: numOr(x.h ?? x.high, close),
      low: numOr(x.l ?? x.low, close),
      close,
      volume: numOr(x.v ?? x.volume, 0),
    });
  }
  return normalizeRows(rows).slice(-Math.max(1, limit));
}

function parseSinaFuturesRows(arr, { scale = 1, limit = DATA_LIMIT } = {}) {
  const rows = [];
  for (const x of Array.isArray(arr) ? arr : []) {
    if (!x) continue;
    const date = String(x.date ?? x.d ?? '').slice(0, 10);
    const close = Number(x.close ?? x.c) * scale;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close <= 0) continue;
    rows.push({
      date,
      open: numOr(x.open ?? x.o, close / scale) * scale,
      high: numOr(x.high ?? x.h, close / scale) * scale,
      low: numOr(x.low ?? x.l, close / scale) * scale,
      close,
      volume: numOr(x.volume ?? x.v, 0),
    });
  }
  return normalizeRows(rows).slice(-Math.max(1, limit));
}

function parseTencentFxRows(arr, limit = DATA_LIMIT) {
  const rows = [];
  for (const r of Array.isArray(arr) ? arr : []) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const date = String(r[0] || '').slice(0, 10);
    const open = Number(r[1]);
    const close = Number(r[2]);
    const high = Number(r[3]);
    const low = Number(r[4]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![open, close, high, low].every((x) => Number.isFinite(x) && x > 0)) continue;
    rows.push({ date, open, high, low, close, volume: numOr(r[5], 0) });
  }
  return normalizeRows(rows).slice(-Math.max(1, limit));
}

function parseCboeCsv(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return [];
  const header = lines[0].split(',').map((s) => s.trim().toUpperCase());
  const col = (name) => header.indexOf(name);
  const iDate = col('DATE');
  const iClose = col('CLOSE');
  // 部分指数 CSV 为两列（如 DATE,VVIX），无 CLOSE 表头时取第二列收盘
  const closeIdx = iClose >= 0 ? iClose : (header.length >= 2 && iDate === 0 ? 1 : -1);
  if (iDate < 0 || closeIdx < 0) throw new Error('CBOE CSV 表头缺少 DATE/CLOSE');
  const iOpen = col('OPEN');
  const iHigh = col('HIGH');
  const iLow = col('LOW');
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const p = lines[i].split(',');
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(p[iDate] || '').trim());
    if (!m) continue;
    const date = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
    const close = Number(p[closeIdx]);
    if (!Number.isFinite(close) || close <= 0) continue;
    rows.push({
      date,
      open: iOpen >= 0 ? numOr(p[iOpen], close) : close,
      high: iHigh >= 0 ? numOr(p[iHigh], close) : close,
      low: iLow >= 0 ? numOr(p[iLow], close) : close,
      close,
      volume: null,
    });
  }
  return normalizeRows(rows);
}

async function fetchSinaUsDaily(symbol, limit = DATA_LIMIT) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(symbol)}&___qn=3`;
  const text = await fetchUpstreamText(url, { timeout: 15, headers: SINA_HEADERS });
  const rows = parseSinaUsRows(parseJsonpArray(text), limit);
  if (!rows.length) throw new Error(`新浪美股 ${symbol} 无数据`);
  return rows;
}

async function fetchSinaFuturesByCode(code, { scale = 1, limit = DATA_LIMIT, label = code } = {}) {
  const url = `https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20t=/GlobalFuturesService.getGlobalFuturesDailyKLine?symbol=${encodeURIComponent(code)}`;
  const text = await fetchUpstreamText(url, { timeout: 15, headers: SINA_HEADERS });
  const rows = parseSinaFuturesRows(parseJsonpArray(text), { scale, limit });
  if (!rows.length) throw new Error(`新浪期货 ${label} 无数据`);
  return rows;
}

async function fetchSinaFuturesDaily(symbol, limit = DATA_LIMIT) {
  const cfg = SINA_FUTURES_MAP[symbol];
  if (!cfg) throw new Error(`新浪期货不支持 ${symbol}`);
  return fetchSinaFuturesByCode(cfg.code, { scale: cfg.scale || 1, limit, label: symbol });
}

/** 腾讯行情日期/时间为北京时间，换算为美盘交易日（America/New_York） */
function beijingDateTimeToNyDate(dateStr, timeStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || '').trim());
  if (!m) return '';
  const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(timeStr || '').trim()) || [null, 0, 0, 0];
  const utcMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(tm[1]) - 8, Number(tm[2]), Number(tm[3] || 0));
  const dt = new Date(utcMs);
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(dt);
  } catch {
    return new Date(utcMs - 5 * 3600 * 1000).toISOString().slice(0, 10);
  }
}

/** 解析腾讯外盘期货行情：最新价/开/高/低 + 北京时间日期转为美盘交易日 */
function parseTencentFuturesQuote(text) {
  const m = /="([^"]*)"/.exec(String(text || ''));
  if (!m) throw new Error('腾讯期货行情响应格式异常');
  const parts = m[1].split(',');
  if (parts.length < 13) throw new Error('腾讯期货行情字段不足');
  const date = beijingDateTimeToNyDate(parts[12], parts[6]);
  const close = Number(parts[0]);
  const open = Number(parts[8]);
  const rawHigh = Number(parts[4]);
  const rawLow = Number(parts[5]);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![close, open, rawHigh, rawLow].every((v) => Number.isFinite(v) && v > 0)) {
    throw new Error('腾讯期货行情字段无效');
  }
  return {
    date,
    open,
    high: Math.max(rawHigh, open, close),
    low: Math.min(rawLow, open, close),
    close,
    volume: 0,
  };
}

async function fetchTencentFuturesQuote(code) {
  const url = `https://qt.gtimg.cn/q=${encodeURIComponent(code)}`;
  const text = await fetchUpstreamText(url, { timeout: 12, headers: { Referer: 'https://gu.qq.com/' } });
  return parseTencentFuturesQuote(text);
}

function mergeDailyRows(histRows, quoteRow, limit = DATA_LIMIT) {
  const rows = normalizeRows([...(Array.isArray(histRows) ? histRows : []), quoteRow]);
  return limit > 0 ? rows.slice(-limit) : rows;
}

/**
 * 腾讯期货日线：腾讯实时行情提供最新交易日 OHLC；腾讯无外盘期货历史 K 线接口，
 * 历史段优先用新浪仍在更新的 XPT/XPD 序列补齐，失败时回退本地 refRows，再按日期去重合并。
 */
async function fetchTencentFuturesDaily(symbol, { limit = DATA_LIMIT, refRows = [] } = {}) {
  const cfg = TENCENT_FUTURES_MAP[symbol];
  if (!cfg) throw new Error(`腾讯期货不支持 ${symbol}`);
  const quote = await fetchTencentFuturesQuote(cfg.code);
  let hist = [];
  try {
    hist = await fetchSinaFuturesByCode(cfg.historyCode, { limit, label: symbol });
  } catch (e) {
    const ref = normalizeRows(refRows);
    if (!ref.length) throw new Error(`腾讯期货历史不可用：${e.message}`);
    hist = ref;
  }
  const rows = mergeDailyRows(hist, quote, limit);
  if (!rows.length) throw new Error(`腾讯期货 ${symbol} 无数据`);
  return rows;
}

async function fetchTencentFxDaily(symbol, limit = DATA_LIMIT) {
  const cfg = TENCENT_FX_MAP[symbol];
  if (!cfg) throw new Error(`腾讯外汇不支持 ${symbol}`);
  const url = `https://web.ifzq.gtimg.cn/appstock/app/kline/kline?param=${encodeURIComponent(cfg.code)},day,,,${Math.max(1, limit)}`;
  const text = await fetchUpstreamText(url, { timeout: 12 });
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('腾讯外汇日线非 JSON');
  }
  const arr = json?.data?.[cfg.code]?.day || json?.data?.[cfg.code]?.qfqday || [];
  const rows = parseTencentFxRows(arr, limit);
  if (!rows.length) throw new Error(`腾讯外汇 ${symbol} 无数据`);
  return rows;
}

async function fetchCboeIndexHistory(symbol, { limit = DATA_LIMIT } = {}) {
  const code = CBOE_MAP[symbol];
  if (!code) throw new Error(`CBOE 不支持 ${symbol}`);
  const url = `https://cdn.cboe.com/api/global/us_indices/daily_prices/${code}_History.csv`;
  const text = await fetchUpstreamText(url, {
    timeout: 15,
    headers: { Accept: 'text/csv,*/*' },
    preferNode: true, // Windows curl schannel 吊销检查会报 curl 35，Node fetch 直连稳定
  });
  const rows = parseCboeCsv(text);
  if (!rows.length) throw new Error(`CBOE ${code} 无数据`);
  return limit > 0 ? rows.slice(-limit) : rows;
}

function validateConsistency(symbol, rows, refRows) {
  const applicable = SINA_FUTURES_MAP[symbol] || TENCENT_FX_MAP[symbol] || TENCENT_FUTURES_MAP[symbol];
  if (!applicable || !Array.isArray(refRows) || refRows.length < 5) return null;
  const refMap = new Map(refRows.map((r) => [r.date, r]));
  let overlap = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const ref = refMap.get(rows[i].date);
    if (ref && Number.isFinite(ref.close) && ref.close > 0) {
      overlap = { date: rows[i].date, next: rows[i].close, ref: ref.close };
      break;
    }
  }
  if (!overlap) return null;
  const diff = Math.abs(overlap.next - overlap.ref) / overlap.ref;
  if (diff <= CONSISTENCY_TOLERANCE) return null;
  return `最新重叠日 ${overlap.date} 收盘口径偏差 ${(diff * 100).toFixed(1)}%（${overlap.next} vs ${overlap.ref}）`;
}

function providerPlan(symbol, range = '2y', refRows = []) {
  const plan = [];
  if (TENCENT_FUTURES_MAP[symbol]) {
    plan.push({ key: 'tencent_futures', label: '腾讯期货', run: () => fetchTencentFuturesDaily(symbol, { refRows }) });
  }
  if (SINA_FUTURES_MAP[symbol]) {
    plan.push({ key: 'sina_futures', label: '新浪期货', run: () => fetchSinaFuturesDaily(symbol) });
  }
  if (TENCENT_FX_MAP[symbol]) {
    plan.push({ key: 'tencent_fx', label: '腾讯外汇', run: () => fetchTencentFxDaily(symbol) });
  }
  if (CBOE_MAP[symbol]) {
    plan.push({ key: 'cboe', label: 'CBOE', run: () => fetchCboeIndexHistory(symbol) });
  }
  if (/^[A-Z]{1,6}$/.test(symbol)) {
    plan.push({ key: 'sina_us', label: '新浪美股', run: () => fetchSinaUsDaily(symbol) });
    plan.push({ key: 'tencent', label: '腾讯美股', run: () => fetchTencentUsDaily(symbol, DATA_LIMIT) });
  }
  plan.push({ key: 'yahoo', label: 'Yahoo', run: () => fetchYahooOhlc(symbol, range) });
  // 美元指数与 30Y 美债期货在 Yahoo 被拦截时自动降级到官方 FRED / 美股 ETF 代理（不中断链路）
  if (symbol === 'DX-Y.NYB') {
    plan.push({
      key: 'fred_dtwexbgs',
      label: 'FRED 广义美元指数(DXY代理)',
      isProxy: true,
      run: async () => {
        const rows = await fetchFred('DTWEXBGS', 540);
        return (rows || []).map((r) => ({ date: r.date, open: r.value, high: r.value, low: r.value, close: r.value }));
      },
    });
  }
  if (symbol === 'ZB=F') {
    plan.push({
      key: 'tlt_proxy',
      label: 'TLT 20Y+美债ETF代理',
      isProxy: true,
      run: async () => {
        try { return await fetchSinaUsDaily('TLT'); } catch { return await fetchTencentUsDaily('TLT', DATA_LIMIT); }
      },
    });
  }
  return plan;
}

/**
 * 美股拆合股前复权修正：新浪/腾讯日线为未复权价，遇到拆股（如 SOXX 3:1）会把历史价抬高倍数，
 * 导致 MA60/MA120 等均线严重失真。用跳空日开盘/前收识别整数拆股比例，将此前历史价同步折算。
 */
function detectSplitFactor(prevRow, row) {
  const prevClose = Number(prevRow?.close);
  const open = Number(row?.open);
  if (!(prevClose > 0) || !(open > 0)) return null;
  const ratio = open / prevClose;
  if (ratio > 0.5 && ratio < 2) return null;
  if (ratio < 1) {
    const factor = Math.round(1 / ratio);
    if (factor < 2 || factor > 100) return null;
    if (Math.abs(ratio * factor - 1) > 0.35) return null;
    return factor;
  }
  const denom = Math.round(ratio);
  if (denom < 2 || denom > 100) return null;
  if (Math.abs(ratio / denom - 1) > 0.35) return null;
  return 1 / denom;
}

function adjustSplits(rows) {
  const arr = (Array.isArray(rows) ? rows : []).map((r) => ({ ...r }));
  const splits = [];
  for (let i = 1; i < arr.length; i++) {
    const factor = detectSplitFactor(arr[i - 1], arr[i]);
    if (factor && factor !== 1) splits.push({ index: i, factor });
  }
  if (!splits.length) return arr;
  for (const { index, factor } of splits) {
    for (let j = 0; j < index; j++) {
      for (const k of ['open', 'high', 'low', 'close']) {
        if (Number.isFinite(arr[j][k])) arr[j][k] = arr[j][k] / factor;
      }
    }
  }
  return arr;
}

async function fetchDailyFromUpstream(symbol, { range = '2y', minRows = 30, refRows = [] } = {}) {
  const errs = [];
  const plan = providerPlan(symbol, range, refRows);
  for (const p of plan) {
    try {
      let rows = normalizeRows(await p.run());
      if (/^[A-Z]{1,6}$/.test(symbol)) rows = adjustSplits(rows);
      if (rows.length < minRows) throw new Error(`${p.label}日线不足(${rows.length})`);
      if (!p.isProxy) {
        const mismatch = validateConsistency(symbol, rows, refRows);
        if (mismatch) throw new Error(mismatch);
      }
      recordSource(`${p.key}:${symbol}`, true);
      return { rows, source: p.key };
    } catch (e) {
      recordSource(`${p.key}:${symbol}`, false, e.message);
      errs.push(`${p.key}:${e.message}`);
    }
  }
  throw new Error(`${symbol} 多源均不可用（${errs.join('；')}）`);
}

async function getDailyBars(symbol, { minRows = 30, maxAgeMs = DEFAULT_DAILY_TTL_MS, range = '2y', force = false, fallbackRows = null } = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) throw new Error('symbol 不能为空');

  const cached = db.dailyGet(sym);
  let rawBars = [];
  try { rawBars = db.barsGet(sym, { freq: '1d' }); } catch { /* ignore */ }
  const barsNorm = normalizeRows(rawBars);
  let barFetchedAt = 0;
  for (const r of rawBars) barFetchedAt = Math.max(barFetchedAt, Number(r.fetchedAt) || 0);
  const fromBars = barsNorm.length >= minRows;
  const cachedBars = fromBars ? barsNorm : closesMapToBars(cached?.closes);
  const localFetchedAt = Math.max(Number(cached?.fetchedAt) || 0, barFetchedAt);
  const ageMs = localFetchedAt ? Date.now() - localFetchedAt : Infinity;
  const fallback = normalizeRows(fallbackRows);

  if (!force && cachedBars.length >= minRows && ageMs < maxAgeMs) {
    return {
      symbol: sym,
      rows: cachedBars,
      source: fromBars ? 'sqlite-bars' : 'sqlite',
      stale: false,
      fetchedAt: localFetchedAt || Date.now(),
    };
  }

  if (inflightDaily.has(sym)) return inflightDaily.get(sym);
  const task = (async () => {
    const startedAt = Date.now();
    const assetId = sym === 'QQQ' ? 'raw.bars.qqq_1d' : sym === '^VIX' ? 'raw.bars.vix_1d' : '';
    const refRows = cachedBars.length >= 5 ? cachedBars : fallback;
    try {
      const { rows, source } = await fetchDailyFromUpstream(sym, { range, minRows, refRows });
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
      const candidates = [];
      if (cachedBars.length >= Math.min(10, minRows)) {
        candidates.push({ rows: cachedBars, source: 'sqlite-stale', fetchedAt: cached?.fetchedAt || barFetchedAt || null });
      }
      if (fallback.length >= Math.min(10, minRows)) {
        candidates.push({ rows: fallback, source: 'snapshot-stale', fetchedAt: null });
      }
      candidates.sort((a, b) => b.rows.length - a.rows.length);
      const pick = candidates[0] || null;
      if (assetId) {
        try {
          lineage.recordAssetRun({
            assetId,
            payload: null,
            triggerType: 'market_hub',
            sourceUsed: pick ? pick.source : '',
            status: pick ? 'degraded' : 'failed',
            startedAt,
            finishedAt: Date.now(),
            error: e.message,
          });
        } catch { /* ignore */ }
      }
      if (pick) {
        return {
          symbol: sym,
          rows: pick.rows,
          source: pick.source,
          stale: true,
          error: e.message,
          fetchedAt: pick.fetchedAt,
        };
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
  normalizeRows,
  parseJsonpArray,
  parseSinaUsRows,
  parseSinaFuturesRows,
  parseTencentFxRows,
  parseTencentFuturesQuote,
  beijingDateTimeToNyDate,
  mergeDailyRows,
  parseCboeCsv,
  validateConsistency,
  detectSplitFactor,
  adjustSplits,
  fetchSinaUsDaily,
  fetchSinaFuturesDaily,
  fetchSinaFuturesByCode,
  fetchTencentFuturesDaily,
  fetchTencentFxDaily,
  fetchCboeIndexHistory,
  SINA_FUTURES_MAP,
  TENCENT_FUTURES_MAP,
  TENCENT_FX_MAP,
  providerPlan,
  CBOE_MAP,
  DEFAULT_DAILY_TTL_MS,
  DEFAULT_MACRO_TTL_MS,
};
