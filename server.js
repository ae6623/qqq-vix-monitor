'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { fetchFearGreed, RATING_CN } = require('./lib/fear-greed');
const { collect: collectVol, DATA_DIR: VOL_DIR, loadDaily: volLoadDaily } = require('./lib/vol-core');
const { readAlerts: volReadAlerts, logAlerts: volLogAlerts } = require('./lib/vol-alerts');
const apiCache = require('./lib/api-cache');
const rateLimit = require('./lib/rate-limit');
const seed = require('./lib/seed');
const { getLiquidity } = require('./lib/liquidity');
const { getCta } = require('./lib/cta');
const { getLeading } = require('./lib/leading');
const { getCommodities } = require('./lib/commodities');
const { getFed } = require('./lib/fed');
const { getInstitutional } = require('./lib/institutional');
const { getVolState, getFearGreed, getOverlay, volStateJson, stats: cacheStats, warmup: cacheWarmup } = apiCache;

const execFileAsync = promisify(execFile);

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_TTL_MS = 2 * 60 * 1000;
const IS_WIN = process.platform === 'win32';
const PROXY = process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || (IS_WIN ? 'http://127.0.0.1:7897' : '');

const CONFIG = {
  baseline: 350000,
  equity: 347269,
  equityAsOf: '2026-12-08',
  pool: 0,
  peak: 350000,
  position: 'SGOV',
  volLimit: 90,
  dffLimit: 0.25,
  baaChangeLimit: 0.5,
  baaLevelLimit: 3.0,
  dfii10Limit: 0.35,
  lookbackCalendarDays: 90,
  profitTakeMultiple: 1.5,
  profitTakeShare: 0.4,
  refillDrawdown: 0.4,
  monthlyWithdraw: 2000,
  lowEquityThreshold: 175000,
  lowEquityWithdraw: 1000,
};

const TIERS = {
  1: { id: 1, name: '满血进攻', alloc: '1.5x TQQQ', note: '自有资金 + 50% 融资', color: '#22c55e' },
  2: { id: 2, name: '减速进攻', alloc: '100% TQQQ', note: '还清融资，不借钱', color: '#38bdf8' },
  3: { id: 3, name: '普通回调', alloc: '100% QQQ', note: '吃反弹，不碰杠杆', color: '#f59e0b' },
  4: { id: 4, name: '彻底防守', alloc: '100% 现金 / 短债', note: 'SGOV / BIL 吃利息', color: '#ef4444' },
};

const FALLBACK = {
  qqqClose: 649.73,
  qqqMa: 684.77,
  qqqPrev: 644.16,
  tqqqClose: 48.19,
  tqqqVol: 120.4,
  sgovClose: 100.5,
  dff: 3.89, dffChg: 0.26, dffBase: 3.63,
  baa: 1.56, baaChg: -0.01, baaBase: 1.57,
  dfii10: 2.9, dfiiChg: 0.47, dfiiBase: 2.43,
};

function ensureDirs() {
  for (const d of [DATA_DIR, PUBLIC_DIR]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  // 首次部署 / 误删数据兜底：从 data/seed/ 复制基线（缺失才复制，不覆盖）
  // 必须早于 db.init()，否则会是空库
  const r = seed.restore();
  if (r.db || r.raw || r.vol) {
    console.log(`[seed] 种子恢复完成 db=${r.db} raw=${r.raw} vol=${r.vol}`);
  }
}

function round(n, d = 2) {
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

function shiftDate(dateStr, days) {
  const d = new Date(dateStr + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mean(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

async function curlGet(url, { timeout = 30, proxy, headers } = {}) {
  // Cloud sandbox: use Node's built-in fetch (no curl/proxy dependency).
  if (!IS_WIN) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout * 1000);
    try {
      const hdrs = {};
      for (const h of headers || []) {
        const i = h.indexOf(':');
        if (i > 0) hdrs[h.slice(0, i).trim()] = h.slice(i + 1).trim();
      }
      const res = await fetch(url, { headers: hdrs, signal: ac.signal, redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }
  const args = ['-sS', '--compressed', '-m', String(timeout), '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'];
  if (proxy) args.push('-x', proxy);
  for (const h of headers || []) args.push('-H', h);
  args.push(url);
  const { stdout } = await execFileAsync('curl', args, {
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout;
}

function validateYahoo(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('yahoo returned non-JSON (likely rate limit)');
  }
  const r = j.chart && j.chart.result && j.chart.result[0];
  if (!r || !Array.isArray(r.timestamp) || !r.timestamp.length) {
    throw new Error('yahoo payload missing chart result');
  }
  return text;
}

function validateFred(text) {
  if (!text || !text.includes('observation_date')) throw new Error('fred returned non-CSV payload');
  return text;
}

async function fetchYahoo(symbol) {
  const headers = ['Accept: application/json,text/plain,*/*', 'Referer: https://finance.yahoo.com/'];
  const netTimeout = IS_WIN ? 12 : 6;
  let lastErr;
  const hosts = IS_WIN ? ['query1', 'query2'] : ['query1'];
  for (const host of hosts) {
    const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${symbol}?range=2y&interval=1d`;
    try {
      return validateYahoo(await curlGet(url, { proxy: PROXY, timeout: netTimeout, headers }));
    } catch (e) {
      lastErr = e;
    }
    if (!IS_WIN) break;
    try {
      return validateYahoo(await curlGet(url, { timeout: netTimeout, headers }));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

async function fetchFred(seriesId) {
  const cosd = new Date(Date.now() - 3 * 365 * 86400000).toISOString().slice(0, 10);
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${seriesId}&cosd=${cosd}`;
  const netTimeout = IS_WIN ? 8 : 6;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return validateFred(await curlGet(url, { timeout: netTimeout }));
    } catch (e) {
      lastErr = e;
    }
  }
  if (!IS_WIN) throw lastErr;
  try {
    return validateFred(await curlGet(url, { timeout: netTimeout, proxy: PROXY }));
  } catch (e) {
    throw lastErr || e;
  }
}

function rawPath(name) {
  return path.join(DATA_DIR, `raw-${name}.txt`);
}

function readRaw(name) {
  try {
    return fs.readFileSync(rawPath(name), 'utf8');
  } catch {
    return null;
  }
}

function writeRaw(name, text) {
  try {
    fs.writeFileSync(rawPath(name), text);
  } catch {}
}

function rawStat(name) {
  try {
    return fs.statSync(rawPath(name));
  } catch {
    return null;
  }
}

async function loadText(name, fetcher, allowNetwork = true, opts = {}) {
  const maxAgeMs = opts.maxAgeMs || 0;
  const freshMs = opts.freshMs || 24 * 3600 * 1000;
  const st = rawStat(name);
  // 数据源故障后在退避窗口内不再重试，直接用本地缓存，避免拖住整轮刷新
  if (allowNetwork && Date.now() < (fetchBackoff.get(name) || 0)) allowNetwork = false;

  const readValid = () => {
    const text = readRaw(name);
    if (!text) return null;
    if (opts.validate) {
      try { opts.validate(text); } catch { return null; }
    }
    return text;
  };

  if (allowNetwork && st && maxAgeMs > 0 && Date.now() - st.mtimeMs < maxAgeMs) {
    const text = readValid();
    if (text) return { text, stale: false, error: null, fromDiskCache: true };
  }
  if (!allowNetwork) {
    const cached = readValid();
    if (cached) return { text: cached, stale: !st || Date.now() - st.mtimeMs > freshMs, error: null };
    throw new Error('no cached data for ' + name);
  }
  try {
    const text = await fetcher();
    if (text && text.length > 50) {
      if (opts.validate) opts.validate(text);
      writeRaw(name, text);
      return { text, stale: false, error: null };
    }
    throw new Error('empty response');
  } catch (e) {
    if (opts.backoffMs) fetchBackoff.set(name, Date.now() + opts.backoffMs);
    const cached = readValid();
    if (cached) return { text: cached, stale: !st || Date.now() - st.mtimeMs > freshMs, error: e.message };
    throw e;
  }
}

function parseYahoo(text) {
  const j = JSON.parse(text);
  const r = j.chart && j.chart.result && j.chart.result[0];
  if (!r) throw new Error('bad yahoo payload');
  const ts = r.timestamp || [];
  const q = (r.indicators.quote && r.indicators.quote[0]) || {};
  const adj = (r.indicators.adjclose && r.indicators.adjclose[0] && r.indicators.adjclose[0].adjclose) || q.close || [];
  const closeArr = q.close || adj;
  const rows = [];
  for (let i = 0; i < ts.length; i++) {
    const c = closeArr[i];
    const a = adj[i];
    if (c == null && a == null) continue;
    rows.push({
      date: new Date(ts[i] * 1000).toISOString().slice(0, 10),
      close: c == null ? a : c,
      adj: a == null ? c : a,
    });
  }
  const meta = r.meta || {};
  // Yahoo 收盘后当日日线偶发 close/adj 双空，用 meta 实时价补最后一根，避免数据少一天
  if (rows.length && Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0 && meta.regularMarketTime) {
    const metaDate = new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10);
    if (rows[rows.length - 1].date < metaDate) {
      rows.push({ date: metaDate, close: meta.regularMarketPrice, adj: meta.regularMarketPrice });
    }
  }
  return { rows, meta };
}

function parseFred(text) {
  const lines = text.trim().split(/\r?\n/).slice(1);
  const out = [];
  for (const line of lines) {
    const [date, raw] = line.split(',');
    const value = Number(raw);
    if (date && Number.isFinite(value)) out.push({ date, value });
  }
  return out;
}

function smaSeries(rows, key, n) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < rows.length; i++) {
    sum += rows[i][key];
    if (i >= n) sum -= rows[i - n][key];
    out.push({ date: rows[i].date, value: i >= n - 1 ? sum / n : null });
  }
  return out;
}

function rollingVolSeries(rows, key, n) {
  const rets = [null];
  for (let i = 1; i < rows.length; i++) rets.push(Math.log(rows[i][key] / rows[i - 1][key]));
  const out = [];
  for (let i = 0; i < rows.length; i++) {
    if (i < n) {
      out.push({ date: rows[i].date, value: null });
      continue;
    }
    const win = rets.slice(i - n + 1, i + 1);
    const m = mean(win);
    const variance = win.reduce((acc, x) => acc + (x - m) ** 2, 0) / (n > 1 ? n - 1 : 1);
    out.push({ date: rows[i].date, value: Math.sqrt(variance) * Math.sqrt(252) * 100 });
  }
  return out;
}

function changeSeries(series, days) {
  const out = [];
  let p = 0;
  for (let i = 0; i < series.length; i++) {
    const cutoff = shiftDate(series[i].date, -days);
    while (p + 1 < series.length && series[p + 1].date <= cutoff) p++;
    out.push({
      date: series[i].date,
      value: series[i].value - series[p].value,
      baseDate: series[p].date,
    });
  }
  return out;
}

function tail(arr, n) {
  return arr.slice(Math.max(0, arr.length - n));
}

function compactPoints(series, n) {
  return tail(series, n).filter((x) => x.value != null).map((x) => ({
    d: x.date,
    v: Math.round(x.value * 10000) / 10000,
  }));
}

function firstTradingDayOfNextMonth() {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const holidays = new Set(['01-01', '07-04', '12-25']);
  while (true) {
    const dow = d.getUTCDay();
    const md = d.toISOString().slice(5, 10);
    if (dow !== 0 && dow !== 6 && !holidays.has(md)) return d.toISOString().slice(0, 10);
    d.setUTCDate(d.getUTCDate() + 1);
  }
}

let memoryCache = null;
let memoryCacheAt = 0;
let refreshing = null;
let liqJson = { key: '', body: '' };
let ctaJson = { key: '', body: '' };
let leadingJson = { key: '', body: '' };
let commJson = { key: '', body: '' };
let fedJson = { key: '', body: '' };
let instJson = { key: '', body: '' };
const fetchBackoff = new Map();

function rawFetchedAt() {
  let latest = 0;
  try {
    for (const f of fs.readdirSync(DATA_DIR)) {
      if (!f.startsWith('raw-')) continue;
      latest = Math.max(latest, fs.statSync(path.join(DATA_DIR, f)).mtimeMs);
    }
  } catch {}
  return latest ? new Date(latest).toISOString() : null;
}

function persistState(state) {
  try {
    fs.writeFileSync(path.join(DATA_DIR, 'state-cache.json'), JSON.stringify(state));
  } catch {}
}

async function buildState(allowNetwork = true, forceNetwork = false) {
  const names = ['QQQ', 'TQQQ', 'SGOV'];
  const fredIds = ['DFF', 'BAA10Y', 'DFII10'];

  const yahooTexts = await Promise.all(names.map((s) => loadText(
    'yahoo-' + s,
    () => fetchYahoo(s),
    allowNetwork,
    { maxAgeMs: forceNetwork ? 0 : 5 * 60 * 1000, freshMs: 18 * 3600 * 1000, validate: validateYahoo, backoffMs: 2 * 60 * 1000 },
  )));
  const fredTexts = await Promise.all(fredIds.map((id) => loadText(
    'fred-' + id,
    () => fetchFred(id),
    allowNetwork,
    { maxAgeMs: 6 * 3600 * 1000, freshMs: 48 * 3600 * 1000, validate: validateFred, backoffMs: 30 * 60 * 1000 },
  )));

  const stale = yahooTexts.concat(fredTexts).some((x) => x.stale);
  const errors = yahooTexts.concat(fredTexts).map((x) => x.error).filter(Boolean);

  const yahoo = {};
  names.forEach((s, i) => {
    yahoo[s] = parseYahoo(yahooTexts[i].text);
  });

  const fred = {};
  fredIds.forEach((s, i) => {
    fred[s] = parseFred(fredTexts[i].text);
  });

  const qqqRows = yahoo.QQQ.rows;
  const tqqqRows = yahoo.TQQQ.rows;
  const sgovRows = yahoo.SGOV.rows;

  const maSeries = smaSeries(qqqRows, 'adj', 200);
  const volSeries = rollingVolSeries(tqqqRows, 'adj', 30);

  const qqqLast = qqqRows[qqqRows.length - 1];
  const qqqPrev = qqqRows[qqqRows.length - 2] || qqqLast;
  const tqqqLast = tqqqRows[tqqqRows.length - 1];
  const sgovLast = sgovRows[sgovRows.length - 1];
  const maLast = maSeries[maSeries.length - 1].value;
  const volLast = volSeries[volSeries.length - 1].value;

  const dffSeries = changeSeries(fred.DFF, CONFIG.lookbackCalendarDays);
  const baaSeries = changeSeries(fred.BAA10Y, CONFIG.lookbackCalendarDays);
  const dfiiSeries = changeSeries(fred.DFII10, CONFIG.lookbackCalendarDays);

  const dffLast = dffSeries[dffSeries.length - 1];
  const baaLast = baaSeries[baaSeries.length - 1];
  const dfiiLast = dfiiSeries[dfiiSeries.length - 1];

  const dffValue = fred.DFF[fred.DFF.length - 1].value;
  const baaValue = fred.BAA10Y[fred.BAA10Y.length - 1].value;
  const dfiiValue = fred.DFII10[fred.DFII10.length - 1].value;

  const t1 = qqqLast.adj > maLast;
  const t2 = volLast <= CONFIG.volLimit;
  const m1 = dffLast.value <= CONFIG.dffLimit;
  const m2 = baaLast.value <= CONFIG.baaChangeLimit && baaValue < CONFIG.baaLevelLimit;
  const m3 = dfiiLast.value <= CONFIG.dfii10Limit;

  const techOk = t1 && t2;
  const macroCount = [m1, m2, m3].filter(Boolean).length;
  let tier;
  if (techOk && macroCount === 3) tier = 1;
  else if (techOk && macroCount === 2) tier = 2;
  else if (t1 || macroCount >= 2) tier = 3;
  else tier = 4;

  const tierMeta = TIERS[tier];
  const targetPosition = tier === 4 ? 'SGOV' : tier === 3 ? 'QQQ' : 'TQQQ';
  const unchanged = targetPosition === CONFIG.position;

  const equity = CONFIG.equity;
  const baseline = CONFIG.baseline;
  const pool = CONFIG.pool;
  const peak = CONFIG.peak;
  const profitTakeEquity = baseline * CONFIG.profitTakeMultiple;
  const profitTakeAmount = Math.max(0, (equity - baseline) * CONFIG.profitTakeShare);
  const refillEquity = peak * (1 - CONFIG.refillDrawdown);
  const monthlyAmount = equity < CONFIG.lowEquityThreshold ? CONFIG.lowEquityWithdraw : CONFIG.monthlyWithdraw;
  const dailyCarry = equity * Math.max(0, dffValue - 0.05) / 100 / 252;

  const qqqEntry = round(maLast, 2);
  const qqqExit = round(maLast, 2);
  const qqqDistancePct = round((maLast / qqqLast.adj - 1) * 100, 1);
  const volGap = round(volLast - CONFIG.volLimit, 1);

  const maNext = qqqRows.length >= 200
    ? round((maLast * 200 - qqqRows[qqqRows.length - 200].adj + qqqLast.adj) / 200, 2)
    : null;
  const maNextGapPct = maNext ? round((maNext / qqqLast.adj - 1) * 100, 1) : null;

  const m1Gap = round(dffLast.value - CONFIG.dffLimit, 2);
  const m3Gap = round(dfiiLast.value - CONFIG.dfii10Limit, 2);

  const shares = {
    qqq: Math.floor(equity / qqqLast.close),
    tqqq: Math.floor(equity / tqqqLast.close),
    tqqq15x: Math.floor((equity * 1.5) / tqqqLast.close),
    sgov: Math.floor(equity / sgovLast.close),
  };

  const paths = [];
  if (tier === 4) {
    paths.push({
      title: '路径 A · 宏观先转绿',
      detail: m1Gap <= m3Gap
        ? `DFF 63 日变化 ${round(dffLast.value, 2)}pp，仅超红线 ${m1Gap.toFixed(2)}pp；利率再降 0.01pp 即翻绿`
        : `DFII10 63 日变化 ${round(dfiiLast.value, 2)}pp，需实际利率回落 ${m3Gap.toFixed(2)}pp 才翻绿`,
      result: '宏观凑够 2/3 → 次日开盘买入 100% QQQ',
      active: true,
    });
    paths.push({
      title: '路径 B · 价格收复',
      detail: `QQQ 需从 ${qqqLast.adj.toFixed(2)} 涨到 ${qqqEntry.toFixed(2)}（+${qqqDistancePct.toFixed(1)}%）`,
      result: '技术灯 1 转绿 → 次日开盘买入 100% QQQ',
      active: true,
    });
  }
  if (tier === 3) {
    paths.push({
      title: '升级 · 回到杠杆',
      detail: `需要 QQQ 站上 200 日线、TQQQ 波动率 ≤${CONFIG.volLimit}%（当前 ${round(volLast, 1)}%）且宏观 ≥2/3`,
      result: '档位 2 / 1 → 100% 或 1.5x TQQQ',
      active: false,
    });
  }
  if (tier <= 2) {
    paths.push({
      title: '降档路径 · 风险抬头',
      detail: `宏观掉到 2/3 或技术灯转红 → 100% QQQ；QQQ 跌破 ${maLast.toFixed(2)} 且宏观 ≤1/3 → 现金`,
      result: '次日开盘执行降档或清仓',
      active: true,
    });
    paths.push({
      title: '利润安全池 · 抽水',
      detail: `净值 ≥ $${profitTakeEquity.toLocaleString('en-US')} 抽盈利的 40%；从峰值回撤 40% 且池内有钱时全补回`,
      result: '锁住利润，避免低位割肉',
      active: true,
    });
  }
  if (!t1) {
    paths.push({
      title: '技术灯 1 · 趋势',
      detail: `QQQ 收盘 ${qqqLast.adj.toFixed(2)}，200 日线 ${maLast.toFixed(2)}，还差 +${qqqDistancePct.toFixed(1)}%`,
      result: '翻绿后技术条件改善',
      active: false,
    });
  }
  if (!t2) {
    paths.push({
      title: '技术灯 2 · 波动',
      detail: `TQQQ 30 日波动率 ${round(volLast, 1)}%，需再降 ${volGap.toFixed(1)}pp 到 ≤${CONFIG.volLimit}%`,
      result: '翻绿后才允许 TQQQ',
      active: false,
    });
  }

  const signal = {
    techOk,
    techCount: (t1 ? 1 : 0) + (t2 ? 1 : 0),
    macroCount,
    tier,
    tierName: tierMeta.name,
    target: tierMeta.alloc,
    targetPosition,
    unchanged,
    action: unchanged ? '按兵不动' : `次日开盘换仓 → ${tierMeta.alloc}`,
    t1, t2, m1, m2, m3,
    paths,
  };

  const chartData = {
    qqq: tail(qqqRows, 260).map((r, idx, arr) => {
      const absoluteIndex = qqqRows.length - arr.length + idx;
      return {
        d: r.date,
        v: Math.round(r.adj * 100) / 100,
        ma: maSeries[absoluteIndex] && maSeries[absoluteIndex].value != null
          ? Math.round(maSeries[absoluteIndex].value * 100) / 100
          : null,
      };
    }),
    vol: compactPoints(tail(volSeries, 260), 260),
    macro: {
      dff: compactPoints(tail(dffSeries, 160), 160),
      baa: compactPoints(tail(baaSeries, 160), 160),
      dfii10: compactPoints(tail(dfiiSeries, 160), 160),
    },
  };

  return {
    generatedAt: new Date().toISOString(),
    fetchedAt: rawFetchedAt(),
    stale,
    errors,
    asOf: {
      qqq: qqqLast.date,
      tqqq: tqqqLast.date,
      sgov: sgovLast.date,
      fred: fred.DFII10[fred.DFII10.length - 1].date,
      equity: CONFIG.equityAsOf,
    },
    quote: {
      QQQ: { price: round(qqqLast.close, 2), changePct: round((qqqLast.close / qqqPrev.close - 1) * 100, 2) },
      TQQQ: { price: round(tqqqLast.close, 2), changePct: round((tqqqLast.close / (tqqqRows[tqqqRows.length - 2] || tqqqLast).close - 1) * 100, 2) },
      SGOV: { price: round(sgovLast.close, 2), changePct: round((sgovLast.close / (sgovRows[sgovRows.length - 2] || sgovLast).close - 1) * 100, 2) },
    },
    market: {
      qqq: {
        close: round(qqqLast.close, 2),
        adjClose: round(qqqLast.adj, 2),
        ma200: round(maLast, 2),
        distancePct: qqqDistancePct,
        maNext,
        maNextGapPct,
        series: chartData.qqq,
      },
      tqqq: {
        close: round(tqqqLast.close, 2),
        vol30: round(volLast, 1),
        volLimit: CONFIG.volLimit,
        volGap,
        series: chartData.vol,
      },
      sgov: { close: round(sgovLast.close, 2) },
    },
    macro: {
      dff: {
        value: round(dffValue, 2),
        change: round(dffLast.value, 2),
        base: round(dffValue - dffLast.value, 2),
        baseDate: dffLast.baseDate,
        obsDate: fred.DFF[fred.DFF.length - 1].date,
        limit: CONFIG.dffLimit,
        green: m1,
        series: chartData.macro.dff,
      },
      baa: {
        value: round(baaValue, 2),
        change: round(baaLast.value, 2),
        base: round(baaValue - baaLast.value, 2),
        baseDate: baaLast.baseDate,
        obsDate: fred.BAA10Y[fred.BAA10Y.length - 1].date,
        limit: CONFIG.baaChangeLimit,
        levelLimit: CONFIG.baaLevelLimit,
        green: m2,
        series: chartData.macro.baa,
      },
      dfii10: {
        value: round(dfiiValue, 2),
        change: round(dfiiLast.value, 2),
        base: round(dfiiValue - dfiiLast.value, 2),
        baseDate: dfiiLast.baseDate,
        obsDate: fred.DFII10[fred.DFII10.length - 1].date,
        limit: CONFIG.dfii10Limit,
        green: m3,
        series: chartData.macro.dfii10,
      },
    },
    signal,
    levels: {
      qqqEntry,
      qqqExit,
      qqqClose: round(qqqLast.close, 2),
      qqqDistancePct,
      tqqqVol: round(volLast, 1),
      tqqqVolLimit: CONFIG.volLimit,
      volGap,
      profitTakeEquity,
      profitTakeAmount: round(profitTakeAmount, 0),
      refillEquity: round(refillEquity, 0),
      monthlyAmount,
      monthlyThreshold: CONFIG.lowEquityThreshold,
      nextWithdrawDate: firstTradingDayOfNextMonth(),
      shares,
    },
    ledger: {
      baseline,
      equity,
      pnl: equity - baseline,
      pnlPct: round((equity / baseline - 1) * 100, 2),
      pool,
      peak,
      drawdownFromPeak: round((equity / peak - 1) * 100, 2),
      position: CONFIG.position,
      dailyCarry: round(dailyCarry, 2),
      carryYield: round(Math.max(0, dffValue - 0.05), 2),
      progressToProfitTake: round(equity / profitTakeEquity, 4),
      progressAboveRefill: round((equity - refillEquity) / equity, 4),
    },
    tiers: TIERS,
    config: {
      thresholds: {
        vol: CONFIG.volLimit,
        dff: CONFIG.dffLimit,
        baaChange: CONFIG.baaChangeLimit,
        baaLevel: CONFIG.baaLevelLimit,
        dfii10: CONFIG.dfii10Limit,
        lookbackCalendarDays: CONFIG.lookbackCalendarDays,
      },
      profitTakeMultiple: CONFIG.profitTakeMultiple,
      profitTakeShare: CONFIG.profitTakeShare,
      refillDrawdown: CONFIG.refillDrawdown,
      monthlyWithdraw: CONFIG.monthlyWithdraw,
    },
  };
}

function fallbackState(error) {
  const equity = CONFIG.equity;
  const baseline = CONFIG.baseline;
  const profitTakeEquity = baseline * CONFIG.profitTakeMultiple;
  return {
    generatedAt: new Date().toISOString(),
    fetchedAt: rawFetchedAt(),
    stale: true,
    errors: [String(error)],
    offlineSnapshot: true,
    asOf: { qqq: '2026-12-08', tqqq: '2026-12-08', sgov: '2026-12-08', fred: '2026-12-07', equity: CONFIG.equityAsOf },
    quote: {
      QQQ: { price: FALLBACK.qqqClose, changePct: 0.86 },
      TQQQ: { price: FALLBACK.tqqqClose, changePct: 0 },
      SGOV: { price: FALLBACK.sgovClose, changePct: 0 },
    },
    market: {
      qqq: { close: FALLBACK.qqqClose, adjClose: FALLBACK.qqqClose, ma200: FALLBACK.qqqMa, distancePct: -5.11, maNext: null, maNextGapPct: null, series: [] },
      tqqq: { close: FALLBACK.tqqqClose, vol30: FALLBACK.tqqqVol, volLimit: CONFIG.volLimit, volGap: round(FALLBACK.tqqqVol - CONFIG.volLimit, 1), series: [] },
      sgov: { close: FALLBACK.sgovClose },
    },
    macro: {
      dff: { value: FALLBACK.dff, change: FALLBACK.dffChg, base: FALLBACK.dffBase, baseDate: '', obsDate: '', limit: CONFIG.dffLimit, green: false, series: [] },
      baa: { value: FALLBACK.baa, change: FALLBACK.baaChg, base: FALLBACK.baaBase, baseDate: '', obsDate: '', limit: CONFIG.baaChangeLimit, levelLimit: CONFIG.baaLevelLimit, green: true, series: [] },
      dfii10: { value: FALLBACK.dfii10, change: FALLBACK.dfiiChg, base: FALLBACK.dfiiBase, baseDate: '', obsDate: '', limit: CONFIG.dfii10Limit, green: false, series: [] },
    },
    signal: {
      techOk: false,
      techCount: 0,
      macroCount: 1,
      tier: 4,
      tierName: TIERS[4].name,
      target: TIERS[4].alloc,
      targetPosition: 'SGOV',
      unchanged: true,
      action: '按兵不动',
      t1: false, t2: false, m1: false, m2: true, m3: false,
      paths: [
        { title: '路径 A · 宏观先转绿', detail: 'DFF 63 日变化 0.26pp，仅超红线 0.01pp', result: '宏观 2/3 → 次日开盘买入 100% QQQ', active: true },
        { title: '路径 B · 价格收复', detail: 'QQQ 需从 649.73 涨到 684.77（+5.4%）', result: '技术灯 1 转绿 → 次日开盘买入 100% QQQ', active: true },
      ],
    },
    levels: {
      qqqEntry: FALLBACK.qqqMa,
      qqqExit: FALLBACK.qqqMa,
      qqqClose: FALLBACK.qqqClose,
      qqqDistancePct: 5.4,
      tqqqVol: FALLBACK.tqqqVol,
      tqqqVolLimit: CONFIG.volLimit,
      volGap: 30.4,
      profitTakeEquity,
      profitTakeAmount: Math.max(0, (equity - baseline) * CONFIG.profitTakeShare),
      refillEquity: CONFIG.peak * (1 - CONFIG.refillDrawdown),
      monthlyAmount: CONFIG.monthlyWithdraw,
      monthlyThreshold: CONFIG.lowEquityThreshold,
      nextWithdrawDate: firstTradingDayOfNextMonth(),
      shares: {
        qqq: Math.floor(equity / FALLBACK.qqqClose),
        tqqq: Math.floor(equity / FALLBACK.tqqqClose),
        tqqq15x: Math.floor((equity * 1.5) / FALLBACK.tqqqClose),
        sgov: Math.floor(equity / FALLBACK.sgovClose),
      },
    },
    ledger: {
      baseline,
      equity,
      pnl: equity - baseline,
      pnlPct: round((equity / baseline - 1) * 100, 2),
      pool: CONFIG.pool,
      peak: CONFIG.peak,
      drawdownFromPeak: round((equity / CONFIG.peak - 1) * 100, 2),
      position: CONFIG.position,
      dailyCarry: round(equity * 0.0384 / 252, 2),
      carryYield: 3.84,
      progressToProfitTake: round(equity / profitTakeEquity, 4),
      progressAboveRefill: round((equity - CONFIG.peak * 0.6) / equity, 4),
    },
    tiers: TIERS,
    config: {
      thresholds: {
        vol: CONFIG.volLimit,
        dff: CONFIG.dffLimit,
        baaChange: CONFIG.baaChangeLimit,
        baaLevel: CONFIG.baaLevelLimit,
        dfii10: CONFIG.dfii10Limit,
        lookbackCalendarDays: CONFIG.lookbackCalendarDays,
      },
      profitTakeMultiple: CONFIG.profitTakeMultiple,
      profitTakeShare: CONFIG.profitTakeShare,
      refillDrawdown: CONFIG.refillDrawdown,
      monthlyWithdraw: CONFIG.monthlyWithdraw,
    },
  };
}

async function refreshNow(allowNetwork, forceNetwork = false) {
  if (refreshing) {
    if (!forceNetwork) return refreshing;
    try { await refreshing; } catch {}
  }
  const task = (async () => {
    const state = await buildState(allowNetwork, forceNetwork);
    memoryCache = state;
    memoryCacheAt = Date.now();
    persistState(state);
    return state;
  })().finally(() => { refreshing = null; });
  refreshing = task;
  return task;
}

function startBackgroundRefresh() {
  if (refreshing) return;
  refreshNow(true).catch(() => {});
}

async function getState(force) {
  const now = Date.now();

  if (!force && memoryCache && now - memoryCacheAt < CACHE_TTL_MS) {
    return { ...memoryCache, cached: true };
  }

  if (force) {
    const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 75000));
    const fresh = await Promise.race([refreshNow(true, true).catch(() => null), timeout]);
    if (fresh) return { ...fresh, cached: false };
    if (memoryCache) return { ...memoryCache, cached: true, stale: true, refreshTimeout: true };
  } else if (memoryCache) {
    startBackgroundRefresh();
    return { ...memoryCache, cached: true, refreshing: true };
  }

  try {
    const state = await refreshNow(false);
    startBackgroundRefresh();
    return { ...state, cached: true, fromCache: true, refreshing: true };
  } catch (e) {
    if (memoryCache) return { ...memoryCache, cached: true, stale: true, errors: [String(e)] };
    const fallback = fallbackState(e);
    memoryCache = fallback;
    memoryCacheAt = now;
    return { ...fallback, cached: false };
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function serveFile(res, filePath) {
  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    const ext = path.extname(filePath).toLowerCase();
    send(res, 200, data, MIME[ext] || 'application/octet-stream');
  });
}

function send(res, status, body, type) {
  res.writeHead(status, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // 只对数据接口限流，静态资源与运维接口放行
  const isOps = url.pathname === '/api/health' || url.pathname === '/api/cache/stats';
  if (url.pathname.startsWith('/api/') && !isOps) {
    const deny = rateLimit.check(req, url);
    if (deny) {
      res.writeHead(deny.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(deny.retryAfter || 60),
        'Cache-Control': 'no-store',
      });
      res.end(deny.body);
      return;
    }
  }
  rateLimit.acquire();
  let released = false;
  const releaseOnce = () => { if (!released) { released = true; rateLimit.release(); } };
  res.on('close', releaseOnce);
  res.on('finish', releaseOnce);

  if (url.pathname === '/api/fear-greed') {
    try {
      const fg = await getFearGreed({ force: url.searchParams.get('refresh') === '1' });
      return send(res, 200, JSON.stringify({ ...fg, ratingCn: RATING_CN[fg.rating] || fg.rating }));
    } catch (e) {
      // 拿不到就返回 200 + available:false，避免前端控制台刷 500
      return send(res, 200, JSON.stringify({ available: false, error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/vol/state') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      if (!force) {
        // 快路径：内存命中直接吐字符串，不再拼装/序列化
        const raw = volStateJson();
        if (raw) {
          send(res, 200, raw);
          return;
        }
      }
      const snap = await getVolState({ force });
      const fg = await getFearGreed().catch(() => null);
      return send(res, 200, JSON.stringify({ ...snap, fearGreed: fg ? { ...fg, ratingCn: RATING_CN[fg.rating] || fg.rating } : null }));
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e) }));
    }
  }

  if (url.pathname === '/api/vol/overlay') {
    try {
      const days = Math.min(400, Math.max(30, Number(url.searchParams.get('days')) || 180));
      const out = await getOverlay(days, { force: url.searchParams.get('refresh') === '1' });
      return send(res, 200, JSON.stringify(out));
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/vol/alerts') {
    const limit = Number(url.searchParams.get('limit')) || 30;
    return send(res, 200, JSON.stringify({ alerts: volReadAlerts(limit) }));
  }

  if (url.pathname === '/api/liquidity') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getLiquidity({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (liqJson.key !== key) liqJson = { key, body: JSON.stringify(out) };
      return send(res, 200, liqJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/cta') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getCta({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (ctaJson.key !== key) ctaJson = { key, body: JSON.stringify(out) };
      return send(res, 200, ctaJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/leading') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getLeading({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (leadingJson.key !== key) leadingJson = { key, body: JSON.stringify(out) };
      return send(res, 200, leadingJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/commodities') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getCommodities({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (commJson.key !== key) commJson = { key, body: JSON.stringify(out) };
      return send(res, 200, commJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/fed') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getFed({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (fedJson.key !== key) fedJson = { key, body: JSON.stringify(out) };
      return send(res, 200, fedJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/_diag-llm') {
    const out = { platform: process.platform };
    // 探测云端是否存在可用的 LLM 网关 / 环境变量
    out.env = Object.keys(process.env).filter((k) => /LLM|OPENAI|MODEL|AI_|GPT|CLAUDE|DEEPSEEK|QWEN|API_KEY|TOKEN/i.test(k));
    out.hasSkillSidecar = !!process.env.WORKBUDDY_LLM_ENDPOINT;
    const candidates = [
      'https://api.deepseek.com/v1/models',
      'https://dashscope.aliyuncs.com',
      'https://open.bigmodel.cn',
      'https://ark.cn-beijing.volces.com',
    ];
    out.probe = {};
    for (const u of candidates) {
      try {
        const t0 = Date.now();
        const r = await fetch(u, { method: 'GET', signal: AbortSignal.timeout(8000) });
        out.probe[u] = { status: r.status, ms: Date.now() - t0 };
      } catch (e) {
        out.probe[u] = { err: String(e && e.message || e).slice(0, 60) };
      }
    }
    return send(res, 200, JSON.stringify(out));
  }

  if (url.pathname === '/api/_diag-translate2') {
    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    const out = { platform: process.platform, node: process.version, proxyEnv: process.env.HTTPS_PROXY || process.env.https_proxy || null, srcs: {} };
    const TEXT = 'The Federal Reserve held interest rates steady at its December meeting.';

    async function probe(name, fn) {
      const t0 = Date.now();
      try {
        const r = await fn();
        out.srcs[name] = { ms: Date.now() - t0, ...r };
      } catch (e) {
        out.srcs[name] = { ms: Date.now() - t0, err: String(e && e.message || e), code: e && e.cause && e.cause.code };
      }
    }

    // 1. Bing 页面 + 接口
    await probe('bing', async () => {
      const r = await fetch('https://cn.bing.com/translator', { headers: { 'User-Agent': UA } });
      const html = await r.text();
      const ig = /IG:"([^"]+)"/.exec(html);
      const abp = /params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/.exec(html);
      if (!ig || !abp) return { pageStatus: r.status, noToken: true };
      const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      const cookie = cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
      const body = new URLSearchParams({ fromLang: 'en', to: 'zh-Hans', text: TEXT, token: abp[2], key: abp[1] });
      const r2 = await fetch(`https://cn.bing.com/ttranslatev3?isVertical=1&IG=${encodeURIComponent(ig[1])}&IID=translator.5023.1`, {
        method: 'POST',
        headers: { 'User-Agent': UA, Referer: 'https://cn.bing.com/translator', Origin: 'https://cn.bing.com', 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
        body: body.toString(),
      });
      return { pageStatus: r.status, trStatus: r2.status, body: (await r2.text()).slice(0, 160) };
    });

    // 2. 微软 Edge 翻译（需要 auth token）
    await probe('msedge', async () => {
      const a = await fetch('https://edge.microsoft.com/translate/auth', { headers: { 'User-Agent': UA } });
      const tok = await a.text();
      if (!a.ok || !tok) return { authStatus: a.status, noToken: true };
      const r = await fetch('https://api-edge.cognitive.microsofttranslator.com/translate?from=&to=zh-Hans&api-version=3.0', {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok },
        body: JSON.stringify([{ Text: TEXT }]),
      });
      return { authStatus: a.status, trStatus: r.status, body: (await r.text()).slice(0, 200) };
    });

    // 3. 有道 web 翻译（dict.youdao.com/translate 老接口）
    await probe('youdao', async () => {
      const u = 'https://dict.youdao.com/translate?doctype=json&type=AUTO&i=' + encodeURIComponent(TEXT);
      const r = await fetch(u, { headers: { 'User-Agent': UA, Referer: 'https://dict.youdao.com/' } });
      return { status: r.status, body: (await r.text()).slice(0, 200) };
    });

    // 4. 金山/词霸
    await probe('iciba', async () => {
      const u = 'https://fy.iciba.com/ajax.php?a=fy&f=en&t=zh&w=' + encodeURIComponent(TEXT);
      const r = await fetch(u, { headers: { 'User-Agent': UA } });
      return { status: r.status, body: (await r.text()).slice(0, 200) };
    });

    // 5. MyMemory
    await probe('mymemory', async () => {
      const u = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(TEXT) + '&langpair=en|zh-CN';
      const r = await fetch(u, { headers: { 'User-Agent': UA } });
      return { status: r.status, body: (await r.text()).slice(0, 200) };
    });

    // 6. Google gtx（确认是否真的完全不可达）
    await probe('google', async () => {
      const u = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' + encodeURIComponent(TEXT);
      const r = await fetch(u, { headers: { 'User-Agent': UA } });
      return { status: r.status, body: (await r.text()).slice(0, 200) };
    });

    // 7. Bing 国际站
    await probe('bing_intl', async () => {
      const r = await fetch('https://www.bing.com/translator', { headers: { 'User-Agent': UA } });
      const html = await r.text();
      const ig = /IG:"([^"]+)"/.exec(html);
      const abp = /params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/.exec(html);
      if (!ig || !abp) return { pageStatus: r.status, noToken: true };
      const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      const cookie = cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
      const body = new URLSearchParams({ fromLang: 'en', to: 'zh-Hans', text: TEXT, token: abp[2], key: abp[1] });
      const r2 = await fetch(`https://www.bing.com/ttranslatev3?isVertical=1&IG=${encodeURIComponent(ig[1])}&IID=translator.5023.1`, {
        method: 'POST',
        headers: { 'User-Agent': UA, Referer: 'https://www.bing.com/translator', Origin: 'https://www.bing.com', 'Content-Type': 'application/x-www-form-urlencoded', ...(cookie ? { Cookie: cookie } : {}) },
        body: body.toString(),
      });
      return { pageStatus: r.status, trStatus: r2.status, body: (await r2.text()).slice(0, 160) };
    });

    // 8. Bing 加完整浏览器指纹（伪装成真实浏览器会话）
    await probe('bing_stealth', async () => {
      const r = await fetch('https://cn.bing.com/translator', {
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          'Accept-Encoding': 'gzip, deflate, br',
          'sec-ch-ua': '"Chromium";v="124", "Google Chrome";v="124", "Not-A.Brand";v="99"',
          'sec-ch-ua-mobile': '?0',
          'sec-ch-ua-platform': '"Windows"',
          'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none', 'Sec-Fetch-User': '?1',
          'Upgrade-Insecure-Requests': '1',
        },
      });
      const html = await r.text();
      const ig = /IG:"([^"]+)"/.exec(html);
      const abp = /params_AbusePreventionHelper\s*=\s*\[(\d+),\s*"([^"]+)"/.exec(html);
      if (!ig || !abp) return { pageStatus: r.status, noToken: true };
      const cookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      const cookie = cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ');
      const body = new URLSearchParams({ fromLang: 'en', to: 'zh-Hans', text: TEXT, token: abp[2], key: abp[1] });
      const r2 = await fetch(`https://cn.bing.com/ttranslatev3?isVertical=1&IG=${encodeURIComponent(ig[1])}&IID=translator.5023.1`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Accept: '*/*',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          Referer: 'https://cn.bing.com/translator',
          Origin: 'https://cn.bing.com',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Site': 'same-origin',
          'X-Requested-With': 'XMLHttpRequest',
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: body.toString(),
      });
      return { pageStatus: r.status, trStatus: r2.status, body: (await r2.text()).slice(0, 200) };
    });

    // 10. Google 各域名逐一测试（关键：translate.google.com 与 translate.googleapis.com 可能不同）
    const gDomains = {
      g_api: 'translate.googleapis.com',
      g_web: 'translate.google.com',
      g_hk: 'translate.google.com.hk',
      g_cn: 'translate.google.cn',
    };
    for (const [name, host] of Object.entries(gDomains)) {
      await probe(name, async () => {
        const u = `https://${host}/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=${encodeURIComponent(TEXT)}`;
        const r = await fetch(u, { headers: { 'User-Agent': UA, Accept: '*/*' } });
        const t = await r.text();
        return { status: r.status, len: t.length, hasZh: /[\u4e00-\u9fa5]/.test(t), head: t.slice(0, 120) };
      });
    }

    // 11. 中文金融源质量对比（华尔街见闻美股频道 / 财联社 / 富途）
    await probe('wscn_us', async () => {
      const r = await fetch('https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=us-stock-channel&limit=20', { headers: { 'User-Agent': UA } });
      const j = await r.json();
      const items = (j.data && j.data.items) || [];
      return { status: r.status, count: items.length, sample: String((items[0] || {}).content_text || '').slice(0, 80) };
    });
    return send(res, 200, JSON.stringify(out));
  }

  if (url.pathname === '/api/_diag-translate-lib') {
    const out = { platform: process.platform, proxyEnv: process.env.HTTPS_PROXY || null };
    try {
      const { translateEnToZh } = require('./lib/translate');
      const t0 = Date.now();
      out.result = await translateEnToZh('The Federal Reserve held rates steady at its December meeting.');
      out.ms = Date.now() - t0;
    } catch (e) {
      out.err = String(e && e.message || e);
    }
    return send(res, 200, JSON.stringify(out));
  }

  if (url.pathname === '/api/institutional') {
    try {
      const force = url.searchParams.get('refresh') === '1';
      const out = await getInstitutional({ force });
      const key = `${out.generatedAt}|${out.cached}|${out.stale}|${(out.errors || []).join(';')}`;
      if (instJson.key !== key) instJson = { key, body: JSON.stringify(out) };
      return send(res, 200, instJson.body);
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e.message || e) }));
    }
  }

  if (url.pathname === '/api/cache/stats') {
    return send(res, 200, JSON.stringify({ ...cacheStats(), rate: rateLimit.stats() }));
  }

  if (url.pathname === '/vol' || url.pathname === '/vol/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'vol.html'));
  }

  if (url.pathname === '/m5' || url.pathname === '/m5/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
  }

  if (url.pathname === '/liquidity' || url.pathname === '/liquidity/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'liquidity.html'));
  }

  if (url.pathname === '/cta' || url.pathname === '/cta/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'cta.html'));
  }

  if (url.pathname === '/leading' || url.pathname === '/leading/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'leading.html'));
  }

  if (url.pathname === '/commodities' || url.pathname === '/commodities/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'commodities.html'));
  }

  if (url.pathname === '/fed' || url.pathname === '/fed/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'fed.html'));
  }

  if (url.pathname === '/institutional' || url.pathname === '/institutional/') {
    return serveFile(res, path.join(PUBLIC_DIR, 'institutional.html'));
  }

  if (url.pathname === '/api/health') {
    return send(res, 200, JSON.stringify({ ok: true, cacheAgeMs: memoryCache ? Date.now() - memoryCacheAt : null }));
  }

  if (url.pathname === '/api/state') {
    const force = url.searchParams.get('refresh') === '1';
    try {
      const state = await getState(force);
      return send(res, 200, JSON.stringify(state));
    } catch (e) {
      return send(res, 500, JSON.stringify({ error: String(e) }));
    }
  }

  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/') pathname = '/vol.html';
  const filePath = path.join(PUBLIC_DIR, pathname);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    return send(res, 403, 'forbidden', 'text/plain');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    const ext = path.extname(filePath).toLowerCase();
    send(res, 200, data, MIME[ext] || 'application/octet-stream');
  });
});

ensureDirs();

/* ---------------- 启动即构建缓存 ---------------- */
// 0. M5+ 页：先把上次落盘的状态灌进内存，首访不等网络
(function warmM5() {
  try {
    const p = path.join(DATA_DIR, 'state-cache.json');
    if (!fs.existsSync(p)) return;
    const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (saved && saved.signal) {
      memoryCache = saved;
      // asOf 是各资产的日期对象，不适合当时间戳，用文件 mtime 更可靠
      memoryCacheAt = fs.statSync(p).mtimeMs;
      console.log('[cache] M5+ 状态已预热', new Date(memoryCacheAt).toISOString());
    }
  } catch (e) {
    console.warn('[cache] M5+ 状态预热失败:', e.message);
  }
})();

// 1. 先把库里已有的数据灌进内存（毫秒级，不碰网络）
cacheWarmup()
  .then(() => {
    const st = cacheStats();
    console.log(`[cache] 预热完成 vol=${st.vol.has ? 'yes' : 'no'} fng=${st.fng.has ? 'yes' : 'no'} db=${st.db.mode}`);
  })
  .catch((e) => console.warn('[cache] 预热失败:', e.message));

// 2. 波动率快照：启动 3 秒后刷一次，之后每 30 分钟一次
const VOL_REFRESH_MS = 30 * 60 * 1000;
function refreshVol() {
  return getVolState({ force: true })
    .then((s) => {
      const fired = volLogAlerts(s);
      if (fired && fired.length) console.log(`[vol] 触发 ${fired.length} 条告警`);
    })
    .catch((e) => console.warn('[vol] 刷新失败:', e.message));
}
setTimeout(refreshVol, 3000);
setInterval(refreshVol, VOL_REFRESH_MS);

// 3. 情绪指数：启动 1 秒后刷一次，之后每 10 分钟一次
const FNG_REFRESH_MS = 10 * 60 * 1000;
function refreshFng() {
  return getFearGreed({ force: true }).catch(() => {});
}
setTimeout(refreshFng, 1000);
setInterval(refreshFng, FNG_REFRESH_MS);

// 4. 日线叠加图：启动即从库构建（warmup 已做），12 小时后再回源补最新日线
const OVERLAY_REFRESH_MS = 12 * 3600 * 1000;
function refreshOverlay() {
  // 日线按天变，12 小时内库里就是最新的，不需要 force
  return Promise.all([126, 252].map((d) => getOverlay(d).catch(() => {})));
}
setTimeout(refreshOverlay, 30000);
setInterval(refreshOverlay, OVERLAY_REFRESH_MS);

// 5. 全球流动性：启动 5 秒后刷一次，之后每 30 分钟一次
const LIQ_REFRESH_MS = 30 * 60 * 1000;
function refreshLiquidity() {
  return getLiquidity({ force: true }).catch((e) => console.warn('[liquidity] 刷新失败:', e.message));
}
setTimeout(refreshLiquidity, 5000);
setInterval(refreshLiquidity, LIQ_REFRESH_MS);

// 6. CTA 监控：启动 6 秒后刷一次，之后每 30 分钟一次
const CTA_REFRESH_MS = 30 * 60 * 1000;
function refreshCta() {
  return getCta({ force: true }).catch((e) => console.warn('[cta] 刷新失败:', e.message));
}
setTimeout(refreshCta, 6000);
setInterval(refreshCta, CTA_REFRESH_MS);

// 7. 纳指监控：启动 7 秒后刷一次，之后每 30 分钟一次
const LEADING_REFRESH_MS = 30 * 60 * 1000;
function refreshLeading() {
  return getLeading({ force: true }).catch((e) => console.warn('[leading] 刷新失败:', e.message));
}
setTimeout(refreshLeading, 7000);
setInterval(refreshLeading, LEADING_REFRESH_MS);

// 8. 大宗与纳指叠加：启动 8 秒后刷一次，之后每 30 分钟一次
const COMM_REFRESH_MS = 30 * 60 * 1000;
function refreshCommodities() {
  return getCommodities({ force: true }).catch((e) => console.warn('[commodities] 刷新失败:', e.message));
}
setTimeout(refreshCommodities, 8000);
setInterval(refreshCommodities, COMM_REFRESH_MS);

// 9. 美联储降息/加息监控：启动 9 秒后刷一次，之后每 30 分钟一次
const FED_REFRESH_MS = 30 * 60 * 1000;
function refreshFed() {
  return getFed({ force: true }).catch((e) => console.warn('[fed] 刷新失败:', e.message));
}
setTimeout(refreshFed, 9000);
setInterval(refreshFed, FED_REFRESH_MS);

// 10. 机构持仓与金融/AI动态：启动 10 秒后刷一次，之后每 30 分钟一次
const INST_REFRESH_MS = 30 * 60 * 1000;
function refreshInst() {
  return getInstitutional({ force: true }).catch((e) => console.warn('[institutional] 刷新失败:', e.message));
}
setTimeout(refreshInst, 10000);
setInterval(refreshInst, INST_REFRESH_MS);

server.listen(PORT, HOST, () => {
  console.log(`M5+ dashboard: http://${HOST}:${PORT}`);
  console.log(`Proxy: ${PROXY || '(none)'}`);
});
