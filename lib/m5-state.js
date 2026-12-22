'use strict';

/* M5+ 策略状态构建（原样搬移自 server.js）：行情/宏观抓取解析、五档仓位与安全池计算、内存缓存。
 * 算法与数值口径 100% 不变，仅把代码从入口文件拆出。 */

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('./config');
const { getVolState, getFearGreed } = require('./api-cache');

const execFileAsync = promisify(execFile);
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const CACHE_TTL_MS = 2 * 60 * 1000;
const IS_WIN = process.platform === 'win32';
const PROXY = config.getConfig('HTTPS_PROXY') || process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || '';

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
  1: { id: 1, name: '满血进攻', alloc: '1.5x TQQQ', note: '自有资金 + 50% 融资', color: '#f87171' },
  2: { id: 2, name: '减速进攻', alloc: '100% TQQQ', note: '还清融资，不借钱', color: '#38bdf8' },
  3: { id: 3, name: '顺势持股', alloc: '100% QQQ', note: '吃趋势/反弹，不碰杠杆', color: '#f59e0b' },
  4: { id: 4, name: '左侧试仓', alloc: '30% QQQ + 70% SGOV', note: '无杠杆小仓位博弈超跌修复', color: '#a78bfa' },
  5: { id: 5, name: '彻底防守', alloc: '100% 现金 / 短债', note: 'SGOV / BIL 吃利息', color: '#34d399' },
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

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return 'upstream'; }
}

async function curlExec(args) {
  try {
    const { stdout } = await execFileAsync('curl', args, {
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout;
  } catch (e) {
    // execFile 的 message 带整条 curl 命令（含长 URL），只保留退出码
    throw new Error(e.code != null ? `curl ${e.code}` : '网络连接失败');
  }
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
    } catch (e) {
      if (e && e.name === 'AbortError') {
        throw new Error(`请求超时 (${timeout}s): ${new URL(url).hostname}`);
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  }
  // -4：本机/部分部署网络的 IPv6 出口会「连上就断开」（curl 56），强制 IPv4
  const base = ['-sS', '-4', '--compressed', '-m', String(timeout), '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'];
  for (const h of headers || []) base.push('-H', h);
  const run = (p) => curlExec(p ? [...base, '-x', p, url] : [...base, url]);
  try {
    return await run(proxy);
  } catch (e) {
    if (!proxy) throw new Error(`${hostOf(url)} ${e.message}`);
    // 显式配置的代理不可达时回退直连
    try {
      return await run(undefined);
    } catch (e2) {
      throw new Error(`${hostOf(url)} ${e2.message}（代理 ${proxy} 与直连均失败）`);
    }
  }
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
      // 未配置代理时直连；配置了代理则先代理、失败自动回退直连
      return validateYahoo(await curlGet(url, { proxy: PROXY || undefined, timeout: netTimeout, headers }));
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
  if (PROXY && IS_WIN) {
    try {
      return validateFred(await curlGet(url, { timeout: netTimeout, proxy: PROXY }));
    } catch {
      // 保留直连的原始错误，代理失败不覆盖
    }
  }
  throw lastErr;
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

function calcRsi(rows, key, period = 14) {
  if (!Array.isArray(rows) || rows.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = rows.length - period; i < rows.length; i++) {
    const diff = rows[i][key] - rows[i - 1][key];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 1);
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
  const errors = [...new Set(yahooTexts.concat(fredTexts).map((x) => x.error).filter(Boolean))];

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
  const ma250Series = smaSeries(qqqRows, 'adj', 250);
  const volSeries = rollingVolSeries(tqqqRows, 'adj', 30);

  const qqqLast = qqqRows[qqqRows.length - 1];
  const qqqPrev = qqqRows[qqqRows.length - 2] || qqqLast;
  const tqqqLast = tqqqRows[tqqqRows.length - 1];
  const sgovLast = sgovRows[sgovRows.length - 1];
  const maLast = maSeries[maSeries.length - 1].value;
  const ma250Last = ma250Series[ma250Series.length - 1]?.value || null;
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

  // 短期动量与战术试仓因子（零额外网络请求：复用站内波动率与情绪缓存）
  const ma20Series = smaSeries(qqqRows, 'adj', 20);
  const ma20Last = ma20Series[ma20Series.length - 1]?.value || null;
  const qqqPrev5 = qqqRows[Math.max(0, qqqRows.length - 6)] || qqqPrev;
  const chg1dPct = round((qqqLast.close / qqqPrev.close - 1) * 100, 2);
  const chg5dPct = round((qqqLast.close / qqqPrev5.close - 1) * 100, 2);
  const rsi14 = calcRsi(qqqRows, 'adj', 14);

  const [volSnap, fngSnap] = await Promise.all([
    getVolState({ force: false }).catch(() => null),
    getFearGreed({ force: false }).catch(() => null),
  ]);
  const vixRatio3m = volSnap?.term?.ratio3m ?? null;
  const fngScore = fngSnap?.score ?? null;

  const condBounce = chg1dPct >= 1.0 || chg5dPct >= 2.0 || (ma20Last != null && qqqLast.adj > ma20Last);
  const condFear = (fngScore != null && fngScore <= 30) || (rsi14 != null && rsi14 <= 42);
  const condVolEase = vixRatio3m != null && vixRatio3m < 1.0;
  const tacticalHits = [condBounce, condFear, condVolEase].filter(Boolean).length;
  const tacticalProbe = tacticalHits >= 2 || (chg1dPct >= 1.5 && tacticalHits >= 1);

  let tier;
  if (techOk && macroCount === 3) tier = 1;
  else if (techOk && macroCount === 2) tier = 2;
  else if (t1 || macroCount >= 2) tier = 3;
  else if (tacticalProbe) tier = 4;
  else tier = 5;

  const tierMeta = TIERS[tier];
  const allocation = tier === 1 ? { qqqPct: 0, tqqqPct: 150, sgovPct: 0 }
    : tier === 2 ? { qqqPct: 0, tqqqPct: 100, sgovPct: 0 }
    : tier === 3 ? { qqqPct: 100, tqqqPct: 0, sgovPct: 0 }
    : tier === 4 ? { qqqPct: 30, tqqqPct: 0, sgovPct: 70 }
    : { qqqPct: 0, tqqqPct: 0, sgovPct: 100 };

  const targetPosition = tier === 5 ? 'SGOV' : tier === 4 ? 'MIX_30_70' : tier === 3 ? 'QQQ' : 'TQQQ';
  const unchanged = targetPosition === CONFIG.position;

  const convictionScore = Math.min(100, Math.round(
    (t1 ? 25 : 0) + (t2 ? 20 : 0) + macroCount * 15 + (tacticalHits >= 2 ? 10 : tacticalHits === 1 ? 5 : 0)
  ));

  const momentum = {
    chg1dPct,
    chg5dPct,
    rsi14,
    ma20: ma20Last ? round(ma20Last, 2) : null,
    vsMa20Pct: ma20Last ? round((qqqLast.adj / ma20Last - 1) * 100, 2) : null,
    vixRatio3m,
    fngScore,
    tacticalHits,
    tacticalProbe,
    condBounce,
    condFear,
    condVolEase,
  };

  let whyAction = '';
  if (tier === 4) {
    const reasons = [];
    if (condBounce) reasons.push(`QQQ 短期反弹（1日 ${chg1dPct >= 0 ? '+' : ''}${chg1dPct}%）`);
    if (condFear) reasons.push(fngScore != null && fngScore <= 30 ? `情绪极度恐慌(${Math.round(fngScore)})` : `RSI14偏低(${rsi14})`);
    if (condVolEase) reasons.push(`VIX期限恢复正价差(${vixRatio3m.toFixed(3)})`);
    whyAction = `主趋势仍在 MA200 下方且 TQQQ 波动率 ${round(volLast, 1)}% 超红线，严禁碰 3x 杠杆；但满足 ${reasons.join(' + ')}，触发「左侧试仓」：建议 30% QQQ 博弈超跌修复 + 70% SGOV 吃息防守。`;
  } else if (tier === 5) {
    whyAction = `QQQ 低于 MA200（${round((qqqLast.adj / maLast - 1) * 100, 1)}%）且宏观仅 ${macroCount}/3 亮灯，同时缺乏有效反弹/恐慌退潮共振，继续 100% SGOV 吃息等待右侧确认。`;
  } else if (tier === 3) {
    whyAction = `趋势或宏观已满足顺势条件，但尚未同时满足双技术灯与高宏观友好度，采用 100% 无杠杆 QQQ 持股。`;
  } else {
    whyAction = `趋势站上 MA200、TQQQ 波动率受控（≤${CONFIG.volLimit}%）且宏观 ${macroCount}/3 友好，进入${tierMeta.name}区间。`;
  }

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
  const ma250GapPct = ma250Last ? round((ma250Last / qqqLast.adj - 1) * 100, 1) : null;
  const volGap = round(volLast - CONFIG.volLimit, 1);

  const maNext = qqqRows.length >= 200
    ? round((maLast * 200 - qqqRows[qqqRows.length - 200].adj + qqqLast.adj) / 200, 2)
    : null;
  const maNextGapPct = maNext ? round((maNext / qqqLast.adj - 1) * 100, 1) : null;

  const m1Gap = round(dffLast.value - CONFIG.dffLimit, 2);
  const m3Gap = round(dfiiLast.value - CONFIG.dfii10Limit, 2);

  const shares = {
    qqq: Math.floor(equity / qqqLast.close),
    qqq30: Math.floor((equity * 0.3) / qqqLast.close),
    tqqq: Math.floor(equity / tqqqLast.close),
    tqqq15x: Math.floor((equity * 1.5) / tqqqLast.close),
    sgov: Math.floor(equity / sgovLast.close),
    sgov70: Math.floor((equity * 0.7) / sgovLast.close),
  };

  const paths = [];
  if (tier === 4) {
    paths.push({
      title: '左侧风控 · 试仓回撤保护',
      detail: '若 QQQ 短期反弹失效且共振掉回 ≤1/3，立即退出 30% 试仓回守 100% SGOV',
      result: '严控左侧试仓回撤，绝不硬扛主跌浪',
      active: true,
    });
  }
  if (tier >= 4) {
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
    allocation,
    convictionScore,
    whyAction,
    momentum,
    unchanged,
    action: unchanged ? '按兵不动' : `次日开盘调仓 → ${tierMeta.alloc}`,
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
        ma250: ma250Last ? round(ma250Last, 2) : null,
        ma250GapPct,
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
      qqq: { close: FALLBACK.qqqClose, adjClose: FALLBACK.qqqClose, ma200: FALLBACK.qqqMa, distancePct: -5.11, ma250: null, ma250GapPct: null, maNext: null, maNextGapPct: null, series: [] },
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

function warmFromDisk() {
  try {
    const p = path.join(DATA_DIR, 'state-cache.json');
    if (!fs.existsSync(p)) return;
    const saved = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (saved && saved.signal && saved.signal.allocation) {
      memoryCache = saved;
      // asOf 是各资产的日期对象，不适合当时间戳，用文件 mtime 更可靠
      memoryCacheAt = fs.statSync(p).mtimeMs;
      console.log('[cache] M5+ 状态已预热', new Date(memoryCacheAt).toISOString());
    }
  } catch (e) {
    console.warn('[cache] M5+ 状态预热失败:', e.message);
  }
}

function getMemoryInfo() {
  return { hasCache: !!memoryCache, cacheAgeMs: memoryCache ? Date.now() - memoryCacheAt : null };
}

module.exports = {
  buildState,
  fallbackState,
  refreshNow,
  getState,
  warmFromDisk,
  getMemoryInfo,
  CACHE_TTL_MS,
};
