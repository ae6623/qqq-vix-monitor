'use strict';

/**
 * 量化 · 大盘买卖力道 2.0 / 1.0 定锚层。
 *
 * Force 2.0 = 1.4 * P50 + 0.6 * P200 - 100（[−100, +100]）
 * Force 1.0 = McClellan Summation：净上涨占比 EMA19 − EMA39 的 k 倍累积（k 默认 1.51）
 *
 * 主源尝试 TradingView 公开扫描接口；不可用时用项目已有美股代表篮子日线做代理，
 * 并在响应中显式标注 sourceMode: 'proxy'，绝不伪装成全成分精确值。
 * 缓存：kv('chandong-breadth-v1') + 内存，TTL 30 分钟；失败返回旧缓存 stale:true，不抛 500。
 */

const db = require('./db');
const { curlGet, PROXY } = require('./http-client');

const KV_KEY = 'chandong-breadth-v1';
const TV_HIST_KEY = 'chandong-tv-hist-v1';
const TTL_MS = 30 * 60 * 1000;
const SCHEMA_VERSION = 1;
const DEFAULT_K = 1.51;
const EMA_FAST = 19;
const EMA_SLOW = 39;
const TV_TIMEOUT_MS = 3200;
const PROXY_CONCURRENCY = 4;

const PROXY_BASKETS = {
  // 标普 500 广度代理：11 大 GICS 行业 ETF + 等权标普 + 罗素小盘，彻底与纳指科技巨头解耦
  spx: ['SPY', 'RSP', 'IWM', 'XLK', 'XLF', 'XLV', 'XLY', 'XLP', 'XLE', 'XLI', 'XLU'],
  ndx: ['QQQ', 'NVDA', 'AAPL', 'MSFT', 'AMZN', 'AVGO', 'META', 'GOOGL', 'TSLA', 'AMD'],
  // 1.0 全市场涨跌家数代理：宽基 + 行业均衡代表（剔除加密资产 IBIT 噪声）
  market: ['SPY', 'QQQ', 'IWM', 'RSP', 'XLK', 'XLF', 'XLV', 'XLY', 'XLP', 'XLE', 'XLI', 'XLU'],
};

const TV_SYMBOLS = {
  spxP50: 'INDEX:S5FI',
  spxP200: 'INDEX:S5TH',
  ndxP50: 'INDEX:NDFI',
  ndxP200: 'INDEX:NDTH',
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const r3 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1000) / 1000 : null);

function shortErr(e) {
  const msg = String((e && e.message) || e || '未知错误').replace(/\s+/g, ' ').trim();
  return msg.length > 160 ? `${msg.slice(0, 157)}...` : msg;
}

/* ---------------- 纯函数公式 ---------------- */

/** 买卖力道 2.0：范围天然落在 [-100, +100]（P50/P200 均在 [0,100]） */
function calcForce2(p50, p200) {
  const a = Number(p50);
  const b = Number(p200);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const p50c = clamp(a, 0, 100);
  const p200c = clamp(b, 0, 100);
  return r2(clamp(1.4 * p50c + 0.6 * p200c - 100, -100, 100));
}

function classifyForce2(value) {
  const v = Number(value);
  if (!Number.isFinite(v)) return { status: '数据暂缺', tone: 'warn' };
  if (v >= 30) return { status: '多头强势', tone: 'up' };
  if (v >= 10) return { status: '偏多健康', tone: 'up' };
  if (v > -10) return { status: '多空拉锯', tone: 'warn' };
  if (v > -30) return { status: '偏弱承压', tone: 'down' };
  return { status: '深度超卖/空头主导', tone: 'down' };
}

/**
 * McClellan 1.0 分类：优先采用无零点漂移的振荡项 osc（EMA19 − EMA39）与累积线动量 delta1d，
 * 避免截断窗口起点不同导致 Summation Index 绝对 0 点漂移。
 */
function classifyMcClellan(value, delta1d, osc = null) {
  const v = Number(value);
  const d = Number(delta1d);
  const o = osc != null && Number.isFinite(Number(osc)) ? Number(osc) : null;
  if (!Number.isFinite(v)) return { status: '数据暂缺', tone: 'warn' };
  if (o != null) {
    if (o >= 0 && Number.isFinite(d) && d >= 0) return { status: '多头累积', tone: 'up' };
    if (o >= 0) return { status: '多头累积走弱', tone: 'warn' };
    if (Number.isFinite(d) && d < 0) return { status: '空头累积', tone: 'down' };
    return { status: '空头回补', tone: 'warn' };
  }
  if (v >= 0 && Number.isFinite(d) && d < 0) return { status: '多头累积走弱', tone: 'warn' };
  if (v >= 0) return { status: '多头累积', tone: 'up' };
  if (Number.isFinite(d) && d < 0) return { status: '空头累积', tone: 'down' };
  return { status: '空头回补', tone: 'warn' };
}

function netAdvPct(adv, dec) {
  const a = Number(adv);
  const d = Number(dec);
  const total = a + d;
  if (!Number.isFinite(a) || !Number.isFinite(d) || total <= 0) return null;
  return (100 * (a - d)) / total;
}

function emaSeries(values, period) {
  const p = Math.max(1, Math.round(Number(period) || 1));
  const k = 2 / (p + 1);
  const out = new Array(values.length).fill(null);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) { out[i] = prev; continue; }
    prev = prev == null ? v : v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** 逐日按 P50/P200 生成 Force 2.0 序列，并计算 delta1d 与连续拐头向下 */
function buildForce2Series(points) {
  const rows = (Array.isArray(points) ? points : [])
    .map((p) => {
      if (!p || typeof p !== 'object') return null;
      const d = String(p.d || p.date || '').slice(0, 10);
      const p50 = Number(p.p50);
      const p200 = Number(p.p200);
      if (!d || !Number.isFinite(p50) || !Number.isFinite(p200)) return null;
      return { d, p50: r2(clamp(p50, 0, 100)), p200: r2(clamp(p200, 0, 100)) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    const cur = calcForce2(rows[i].p50, rows[i].p200);
    const prev = i > 0 ? calcForce2(rows[i - 1].p50, rows[i - 1].p200) : null;
    const prev2 = i > 1 ? calcForce2(rows[i - 2].p50, rows[i - 2].p200) : null;
    const delta1d = cur != null && prev != null ? r2(cur - prev) : null;
    const turningDown = cur != null && prev != null && prev2 != null && cur < prev && prev < prev2;
    const cls = classifyForce2(cur);
    out.push({
      d: rows[i].d,
      p50: rows[i].p50,
      p200: rows[i].p200,
      value: cur,
      prev,
      prev2,
      delta1d,
      turningDown,
      status: cls.status,
      tone: cls.tone,
    });
  }
  return out;
}

/**
 * McClellan 1.0：rows 按日期升序，每行 { d, adv, dec } 或 { d, netAdvPct }。
 * Force_t = Force_{t-1} + k * Osc_t，初始累积从 0 起算。
 */
function calcMcClellan(rows, opts) {
  const o = opts || {};
  const k = Number.isFinite(Number(o.k)) ? Number(o.k) : DEFAULT_K;
  const fast = Number.isFinite(Number(o.fast)) ? Math.max(1, Math.round(Number(o.fast))) : EMA_FAST;
  const slow = Number.isFinite(Number(o.slow)) ? Math.max(1, Math.round(Number(o.slow))) : EMA_SLOW;
  const list = (Array.isArray(rows) ? rows : [])
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const d = String(row.d || row.date || '').slice(0, 10);
      if (!d) return null;
      let pct = row.netAdvPct != null ? Number(row.netAdvPct) : netAdvPct(row.adv, row.dec);
      if (!Number.isFinite(pct)) return null;
      return { d, netAdvPct: r2(pct) };
    })
    .filter(Boolean)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  if (!list.length) {
    return {
      k, fast, slow, value: null, delta1d: null, turningDown: false,
      netAdvPct: null, osc: null, history: [],
    };
  }
  const pctSeries = list.map((x) => x.netAdvPct);
  const emaF = emaSeries(pctSeries, fast);
  const emaS = emaSeries(pctSeries, slow);
  let prevForce = 0;
  let prevPrevForce = null;
  let last = null;
  const history = [];
  for (let i = 0; i < list.length; i++) {
    const osc = emaF[i] != null && emaS[i] != null ? r3(emaF[i] - emaS[i]) : null;
    const force = osc != null ? prevForce + k * osc : prevForce;
    const point = {
      d: list[i].d,
      netAdvPct: r2(list[i].netAdvPct),
      osc: osc != null ? r3(osc) : null,
      value: r3(force),
    };
    history.push(point);
    prevPrevForce = prevForce;
    prevForce = force;
    const prevOut = i > 0 ? history[i - 1].value : null;
    const prev2Out = i > 1 ? history[i - 2].value : null;
    last = {
      d: list[i].d,
      netAdvPct: point.netAdvPct,
      osc: point.osc,
      value: point.value,
      delta1d: prevOut != null ? r3(point.value - prevOut) : null,
      turningDown: prevOut != null && prev2Out != null && point.value < prevOut && prevOut < prev2Out,
    };
  }
  const cls = classifyMcClellan(last.value, last.delta1d, last.osc);
  return {
    k,
    fast,
    slow,
    d: last.d,
    value: last.value,
    delta1d: last.delta1d,
    turningDown: !!last.turningDown,
    netAdvPct: last.netAdvPct,
    osc: last.osc,
    status: cls.status,
    tone: cls.tone,
    history: history.slice(-60),
  };
}

/* ---------------- 代理计算 ---------------- */

function simpleSmaAt(bars, period) {
  const out = new Array(bars.length).fill(null);
  let sum = 0;
  for (let i = 0; i < bars.length; i++) {
    sum += Number(bars[i].c);
    if (i >= period) sum -= Number(bars[i - period].c);
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function computeProxySeries(dailyBySymbol, symbols) {
  const prepared = [];
  for (const sym of symbols) {
    const raw = dailyBySymbol[sym];
    if (!Array.isArray(raw) || raw.length < 60) continue;
    const bars = raw
      .map((b) => ({
        t: String(b && (b.t || b.date || '')).slice(0, 10),
        c: Number(b && (b.c != null ? b.c : b.close)),
      }))
      .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.t) && Number.isFinite(b.c) && b.c > 0)
      .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    if (bars.length < 60) continue;
    const idx = new Map();
    bars.forEach((b, i) => { if (!idx.has(b.t)) idx.set(b.t, i); });
    prepared.push({
      sym,
      bars,
      idx,
      sma50: simpleSmaAt(bars, 50),
      sma200: simpleSmaAt(bars, 200),
    });
  }
  if (!prepared.length) return { points: [], rows: [], usedSymbols: [] };

  const dateSet = new Set();
  for (const p of prepared) for (const b of p.bars) dateSet.add(b.t);
  const dates = Array.from(dateSet).sort();
  const minCount50 = Math.max(2, Math.ceil(prepared.length * 0.5));
  const minCount200 = Math.max(2, Math.ceil(prepared.length * 0.5));
  const points = [];
  const rows = [];
  for (const d of dates) {
    let above50 = 0;
    let total50 = 0;
    let above200 = 0;
    let total200 = 0;
    let adv = 0;
    let dec = 0;
    for (const p of prepared) {
      const i = p.idx.get(d);
      if (i == null) continue;
      const c = p.bars[i].c;
      if (p.sma50[i] != null) {
        total50 += 1;
        if (c > p.sma50[i]) above50 += 1;
      }
      if (p.sma200[i] != null) {
        total200 += 1;
        if (c > p.sma200[i]) above200 += 1;
      }
      if (i > 0) {
        const prev = p.bars[i - 1].c;
        if (c > prev) adv += 1;
        else if (c < prev) dec += 1;
      }
    }
    if (total50 >= minCount50 && total200 >= minCount200) {
      points.push({
        d,
        p50: r2((above50 / total50) * 100),
        p200: r2((above200 / total200) * 100),
      });
    }
    if (adv + dec >= Math.max(2, Math.ceil(prepared.length * 0.4))) {
      rows.push({ d, adv, dec });
    }
  }
  return { points, rows, usedSymbols: prepared.map((p) => p.sym) };
}

/* ---------------- 采集与缓存 ---------------- */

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

async function defaultTvQuotes() {
  const entries = Object.entries(TV_SYMBOLS);
  const out = {};
  await Promise.all(entries.map(async ([key, sym]) => {
    const url = `https://scanner.tradingview.com/symbol?symbol=${encodeURIComponent(sym)}&fields=close,change`;
    const text = await curlGet(url, {
      timeout: Math.max(1, Math.round(TV_TIMEOUT_MS / 1000)),
      proxy: PROXY || undefined,
      headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://www.tradingview.com/' },
    });
    const json = JSON.parse(text);
    const d = Array.isArray(json && json.d) ? json.d : null;
    out[key] = {
      symbol: sym,
      close: Number(d ? d[0] : json && json.close),
      change: Number(d ? d[1] : json && json.change),
    };
  }));
  return out;
}

function appendTvHistoryPoint(quotes) {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const prev = (db.kvGet(TV_HIST_KEY)?.value) || {};
    const next = { ...prev };
    for (const k of ['spxP50', 'spxP200', 'ndxP50', 'ndxP200']) {
      const q = quotes[k];
      if (!q || !Number.isFinite(Number(q.close))) continue;
      const arr = Array.isArray(next[k]) ? next[k].filter((r) => r && r.d !== today) : [];
      arr.push({ d: today, v: r2(Number(q.close)) });
      arr.sort((a, b) => (a.d < b.d ? -1 : 1));
      next[k] = arr.slice(-90);
    }
    db.kvSet(TV_HIST_KEY, next);
    return next;
  } catch {
    return null;
  }
}

async function fetchTradingViewBreadth(opts) {
  const o = opts || {};
  const loader = typeof o.tvQuotes === 'function' ? o.tvQuotes : defaultTvQuotes;
  const quotes = await loader();
  if (!quotes) return null;
  const keys = ['spxP50', 'spxP200', 'ndxP50', 'ndxP200'];
  for (const k of keys) {
    const q = quotes[k];
    if (!q || !Number.isFinite(Number(q.close))) return null;
  }
  // 公开报价仅含单日值时，将每日采样持久化到 SQLite 滚动累积历史；满 3 日后原生启用 TradingView 主源
  const hasExplicitHist = keys.every((k) => Array.isArray(quotes[k].history) && quotes[k].history.length >= 3);
  const storedHist = hasExplicitHist ? null : appendTvHistoryPoint(quotes);
  const historyOf = (key) => {
    const q = quotes[key];
    if (Array.isArray(q.history) && q.history.length >= 3) return q.history;
    return storedHist && Array.isArray(storedHist[key]) ? storedHist[key] : null;
  };
  const build = (p50Key, p200Key, symbol) => {
    const h50 = historyOf(p50Key);
    const h200 = historyOf(p200Key);
    if (!h50 || !h200 || h50.length < 3 || h200.length < 3) return null;
    const map200 = new Map(h200.map((x) => [String(x.d || x.date || '').slice(0, 10), Number(x.v != null ? x.v : x.close)]));
    const points = h50
      .map((x) => {
        const d = String(x.d || x.date || '').slice(0, 10);
        const p50 = Number(x.v != null ? x.v : x.close);
        const p200 = map200.get(d);
        if (!d || !Number.isFinite(p50) || !Number.isFinite(p200)) return null;
        return { d, p50, p200 };
      })
      .filter(Boolean);
    if (points.length < 3) return null;
    return { symbol, points };
  };
  const spx = build('spxP50', 'spxP200', 'SPX');
  const ndx = build('ndxP50', 'ndxP200', 'NDX');
  if (!spx || !ndx) return null;
  return { spx, ndx };
}

function levelFromSeries(series, label, sourceMode, note) {
  const last = series.length ? series[series.length - 1] : null;
  if (!last) {
    return { label, available: false, value: null, delta1d: null, turningDown: false, status: '数据暂缺', tone: 'warn', sourceMode, note };
  }
  const cls = classifyForce2(last.value);
  return {
    label,
    available: true,
    value: last.value,
    p50: last.p50,
    p200: last.p200,
    delta1d: last.delta1d,
    turningDown: !!last.turningDown,
    status: cls.status,
    tone: cls.tone,
    asOf: last.d,
    sourceMode,
    note,
    history: series.slice(-60).map((x) => ({ d: x.d, value: x.value, p50: x.p50, p200: x.p200 })),
  };
}

function buildProxyPayload(dailyBySymbol, opts) {
  const o = opts || {};
  const config = o.config || {};
  const k = Number.isFinite(Number(config.k)) ? Number(config.k) : DEFAULT_K;
  const spxSymbols = Array.isArray(config.spxBasket) ? config.spxBasket : PROXY_BASKETS.spx;
  const ndxSymbols = Array.isArray(config.ndxBasket) ? config.ndxBasket : PROXY_BASKETS.ndx;
  const marketSymbols = Array.isArray(config.marketBasket) ? config.marketBasket : PROXY_BASKETS.market;
  const spxProxy = computeProxySeries(dailyBySymbol, spxSymbols);
  const ndxProxy = computeProxySeries(dailyBySymbol, ndxSymbols);
  const marketProxy = computeProxySeries(dailyBySymbol, marketSymbols);
  const spxSeries = buildForce2Series(spxProxy.points);
  const ndxSeries = buildForce2Series(ndxProxy.points);
  const mccRaw = calcMcClellan(marketProxy.rows, { k });
  const note = `代理口径：项目已有美股代表成分/宽基日线计算站上 50/200 日均线比例与净上涨占比（SPX ${spxProxy.usedSymbols.length} 只 / NDX ${ndxProxy.usedSymbols.length} 只 / 全市场 ${marketProxy.usedSymbols.length} 只），非全成分精确值`;
  const spx = levelFromSeries(spxSeries, '标普力道 2.0', 'proxy', note);
  const ndx = levelFromSeries(ndxSeries, '纳指力道 2.0', 'proxy', note);
  const mcc = {
    label: '全市场力道 1.0',
    key: 'mcclellan',
    available: mccRaw.value != null,
    value: mccRaw.value,
    delta1d: mccRaw.delta1d,
    turningDown: !!mccRaw.turningDown,
    netAdvPct: mccRaw.netAdvPct,
    osc: mccRaw.osc,
    k: mccRaw.k,
    emaFast: mccRaw.fast,
    emaSlow: mccRaw.slow,
    status: mccRaw.status || '数据暂缺',
    tone: mccRaw.tone || 'warn',
    asOf: mccRaw.d || null,
    sourceMode: 'proxy',
    note,
    history: mccRaw.history || [],
  };
  const anyAvailable = spx.available || ndx.available || mcc.available;
  const asOfList = [spx.asOf, ndx.asOf, mcc.asOf].filter(Boolean).sort();
  return {
    available: anyAvailable,
    asOf: asOfList.length ? asOfList[asOfList.length - 1] : null,
    sourceMode: 'proxy',
    note,
    k,
    spx,
    ndx,
    mcclellan: mcc,
    errors: [],
  };
}

let mem = null;
let inflight = null;

function readDisk() {
  try {
    const row = db.kvGet(KV_KEY);
    if (!row || !row.value || Number(row.value.schemaVersion) !== SCHEMA_VERSION) return null;
    const payload = row.value.payload;
    if (!payload || typeof payload !== 'object') return null;
    const at = Number(row.updatedAt) || Date.parse(payload.updatedAt) || 0;
    return { payload, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeCache(payload) {
  const at = Date.now();
  const entry = { payload, at };
  mem = entry;
  try { db.kvSet(KV_KEY, { schemaVersion: SCHEMA_VERSION, payload }); } catch { /* ignore */ }
  return entry;
}

async function loadDailyMap(symbols, loadDaily, minBars) {
  const unique = Array.from(new Set(symbols.flat()));
  const results = await mapLimit(unique, PROXY_CONCURRENCY, async (sym) => {
    try {
      const res = await loadDaily(sym, minBars);
      const bars = Array.isArray(res) ? res : (res && res.bars);
      if (!Array.isArray(bars) || bars.length < Math.min(60, minBars)) return [sym, null, `根数不足`];
      return [sym, bars, null];
    } catch (e) {
      return [sym, null, shortErr(e)];
    }
  });
  const map = {};
  const failed = [];
  for (const [sym, bars, err] of results) {
    if (bars) map[sym] = bars;
    else failed.push(`${sym}: ${err || '不可用'}`);
  }
  return { map, failed };
}

async function refreshBreadth(opts) {
  const o = opts || {};
  const force = !!o.force;
  const config = o.config || {};
  const loadDaily = typeof o.loadDaily === 'function' ? o.loadDaily : null;
  const prev = (mem && mem.payload) || (readDisk() && readDisk().payload) || null;
  const prevAt = mem ? mem.at : (readDisk() ? readDisk().at : 0);
  const now = Date.now();
  if (!force && prev && now - prevAt < TTL_MS) {
    return { ...prev, cached: true, stale: !!prev.stale };
  }
  if (inflight) return inflight;

  const task = (async () => {
    const errors = [];
    let built = null;
    try {
      const tv = await fetchTradingViewBreadth({
        tvQuotes: o.tvQuotes || config.tvQuotes,
        timeoutMs: o.tvTimeoutMs || config.tvTimeoutMs,
      });
      if (tv) {
        const spxSeries = buildForce2Series(tv.spx.points);
        const ndxSeries = buildForce2Series(tv.ndx.points);
        const spx = levelFromSeries(spxSeries, '标普力道 2.0', 'tradingview', 'TradingView 公开广度指数（INDEX:S5FI / INDEX:S5TH）');
        const ndx = levelFromSeries(ndxSeries, '纳指力道 2.0', 'tradingview', 'TradingView 公开广度指数（INDEX:NDFI / INDEX:NDTH）');
        let mcc = null;
        if (loadDaily) {
          try {
            const marketSymbols = Array.isArray(config.marketBasket) ? config.marketBasket : PROXY_BASKETS.market;
            const market = await loadDailyMap([marketSymbols], loadDaily, 60);
            const proxy = computeProxySeries(market.map, marketSymbols);
            const raw = calcMcClellan(proxy.rows, { k: Number.isFinite(Number(config.k)) ? Number(config.k) : DEFAULT_K });
            mcc = {
              label: '全市场力道 1.0', key: 'mcclellan', available: raw.value != null,
              value: raw.value, delta1d: raw.delta1d, turningDown: !!raw.turningDown,
              netAdvPct: raw.netAdvPct, osc: raw.osc, k: raw.k, emaFast: raw.fast, emaSlow: raw.slow,
              status: raw.status || '数据暂缺', tone: raw.tone || 'warn', asOf: raw.d || null,
              sourceMode: 'proxy', note: '全市场涨跌家数代理：项目已有美股宽基篮子净上涨占比',
              history: raw.history || [],
            };
          } catch (e) {
            errors.push(`McClellan 代理: ${shortErr(e)}`);
          }
        }
        if (mcc) {
          built = {
            available: spx.available || ndx.available || mcc.available,
            asOf: [spx.asOf, ndx.asOf, mcc.asOf].filter(Boolean).sort().pop() || null,
            sourceMode: 'tradingview',
            note: '力道 2.0 来自 TradingView 公开广度指数；力道 1.0 为代理口径',
            k: Number.isFinite(Number(config.k)) ? Number(config.k) : DEFAULT_K,
            spx, ndx, mcclellan: mcc, errors,
          };
        }
      }
    } catch (e) {
      errors.push(`TradingView: ${shortErr(e)}`);
    }

    if (!built) {
      if (!loadDaily) throw new Error('缺少日线加载器，无法计算大盘广度代理');
      const baskets = [
        Array.isArray(config.spxBasket) ? config.spxBasket : PROXY_BASKETS.spx,
        Array.isArray(config.ndxBasket) ? config.ndxBasket : PROXY_BASKETS.ndx,
        Array.isArray(config.marketBasket) ? config.marketBasket : PROXY_BASKETS.market,
      ];
      const loaded = await loadDailyMap(baskets, loadDaily, 210);
      if (loaded.failed.length) errors.push(`代理篮子部分缺失: ${loaded.failed.slice(0, 4).join('；')}`);
      built = buildProxyPayload(loaded.map, { config });
      built.errors = errors.concat(built.errors || []);
    }
    if (!built || !built.available) throw new Error(errors.length ? errors.join('；') : '大盘广度暂不可用');
    const payload = {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      stale: false,
      cached: false,
      ...built,
    };
    writeCache(payload);
    return payload;
  })().finally(() => { inflight = null; });
  inflight = task;
  return task;
}

async function getChandongBreadth(options) {
  const opts = options || {};
  const prevEntry = mem || readDisk();
  const prevAt = prevEntry ? prevEntry.at : 0;
  const prevPayload = prevEntry ? prevEntry.payload : null;
  if (!opts.force && prevPayload && Date.now() - prevAt < TTL_MS) {
    return { ...prevPayload, cached: true, stale: !!prevPayload.stale };
  }
  if (!opts.force && opts.allowStale && prevPayload) {
    if (!inflight) refreshBreadth(opts).catch(() => {});
    return { ...prevPayload, cached: true, stale: !!prevPayload.stale, refreshing: true };
  }
  try {
    const out = await refreshBreadth(opts);
    return { ...out, cached: !!out.cached, stale: !!out.stale };
  } catch (e) {
    const fallback = prevPayload || (readDisk() && readDisk().payload);
    if (fallback) {
      return {
        ...fallback,
        cached: true,
        stale: true,
        errors: [...(fallback.errors || []), `大盘广度刷新失败，沿用缓存（${shortErr(e)}）`],
      };
    }
    return {
      available: false,
      stale: true,
      cached: false,
      sourceMode: 'unavailable',
      updatedAt: new Date().toISOString(),
      asOf: null,
      note: '大盘买卖力道暂不可用',
      spx: { label: '标普力道 2.0', available: false, value: null, status: '数据暂缺', tone: 'warn' },
      ndx: { label: '纳指力道 2.0', available: false, value: null, status: '数据暂缺', tone: 'warn' },
      mcclellan: { label: '全市场力道 1.0', available: false, value: null, status: '数据暂缺', tone: 'warn' },
      errors: [shortErr(e)],
    };
  }
}

function warmupBreadth() {
  if (mem) return true;
  const disk = readDisk();
  if (disk) { mem = disk; return true; }
  return false;
}

module.exports = {
  KV_KEY,
  TTL_MS,
  SCHEMA_VERSION,
  DEFAULT_K,
  EMA_FAST,
  EMA_SLOW,
  PROXY_BASKETS,
  calcForce2,
  classifyForce2,
  classifyMcClellan,
  netAdvPct,
  emaSeries,
  buildForce2Series,
  calcMcClellan,
  computeProxySeries,
  buildProxyPayload,
  getChandongBreadth,
  warmupBreadth,
  _internal: { fetchTradingViewBreadth, loadDailyMap, refreshBreadth },
};
