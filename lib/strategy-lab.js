'use strict';

/**
 * 策略与风控 · 多策略回测与实盘加减仓引擎（QQQ / SPY，2011 年至今 16 年）。
 *
 * 数据源：Yahoo Chart API（2010-01-01 起，含 adjClose）→ 东财 push2his 前复权（串行）
 * → Stooq CSV → SQLite 旧缓存；日线缓存 12h，结果快照 30m + MemCache。
 * 指标用原始 close 计算（触发价可直接挂单），回测收益用 adjClose 计算（含分红复利）。
 * 第 t 日收盘信号仅作用于 t+1 日收益，严格避免前视偏差。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { curlGet, PROXY } = require('./liquidity');
const { isMarketOpen } = require('./vol-core');
const { peekVolEquity } = require('./api-cache');
const { PERIOD, CACHE, UPSTREAM, ENGINE, GROUPS, STRATEGIES } = require('./strategy-lab.config');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

function shortErr(e) {
  const msg = String((e && e.message) || e || '未知错误').replace(/\s+/g, ' ').trim();
  return msg.length > 140 ? `${msg.slice(0, 137)}...` : msg;
}

function etDate(sec) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(sec * 1000));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function todayEtDate() {
  const ms = Date.now();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function normalizeBars(rows) {
  const map = new Map();
  for (const row of rows || []) {
    const date = String((row && row.date) || '').slice(0, 10);
    const close = Number(row && row.close);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Number.isFinite(close) || close <= 0) continue;
    const adjRaw = Number(row && row.adjClose);
    const adjClose = Number.isFinite(adjRaw) && adjRaw > 0 ? adjRaw : close;
    map.set(date, { date, close, adjClose });
  }
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
}

/* ---------------- 上游日线采集 ---------------- */

async function fetchYahooDaily(symbol) {
  const p1 = UPSTREAM.YAHOO_PERIOD1;
  const p2 = Math.floor(Date.now() / 1000);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`
    + `?period1=${p1}&period2=${p2}&interval=${UPSTREAM.YAHOO_INTERVAL}&events=div%2Csplit&includeAdjustedClose=true`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await curlGet(url, { timeout: 25, proxy: PROXY || undefined, headers });
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      lastErr = new Error(/^\s*</.test(text)
        ? `Yahoo ${symbol} 返回 HTML（疑似被网络拦截）`
        : `Yahoo ${symbol} 返回非 JSON`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
    const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
    const adj = (r.indicators && r.indicators.adjclose && r.indicators.adjclose[0]) || {};
    const rows = [];
    (r.timestamp || []).forEach((t, i) => {
      const close = q.close?.[i];
      if (close == null || !Number.isFinite(Number(close)) || Number(close) <= 0) return;
      rows.push({ date: etDate(t), close: Number(close), adjClose: adj.adjclose?.[i] });
    });
    const normalized = normalizeBars(rows);
    if (normalized.length < UPSTREAM.MIN_BARS) throw new Error(`Yahoo ${symbol} 日线不足（${normalized.length}）`);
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

async function fetchEastmoneyDaily(secid, symbol) {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}`
    + '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56&klt=101&fqt=1&end=20500101&lmt=5000';
  const text = await curlGet(url, {
    timeout: 25, proxy: PROXY || undefined,
    headers: { 'User-Agent': UPSTREAM.UA, Accept: '*/*', Referer: 'https://quote.eastmoney.com/' },
  });
  let json;
  try { json = JSON.parse(text); } catch {
    throw new Error(/^\s*</.test(text) ? `东财 ${symbol} 返回 HTML` : `东财 ${symbol} 返回非 JSON`);
  }
  const lines = json && json.data && json.data.klines;
  if (!Array.isArray(lines) || !lines.length) throw new Error(`东财 ${symbol} 无数据`);
  const rows = lines.map((line) => {
    const parts = String(line).split(',');
    return { date: parts[0], close: Number(parts[2]), adjClose: Number(parts[2]) };
  });
  const normalized = normalizeBars(rows);
  if (normalized.length < UPSTREAM.MIN_BARS) throw new Error(`东财 ${symbol} 日线不足（${normalized.length}）`);
  return normalized;
}

async function fetchStooqDaily(stooqKey, symbol) {
  const end = todayEtDate().replace(/-/g, '');
  const url = `https://stooq.com/q/d/l/?s=${stooqKey}&d1=20100101&d2=${end}&i=d`;
  const text = await curlGet(url, {
    timeout: 25, proxy: PROXY || undefined,
    headers: { 'User-Agent': UPSTREAM.UA, Accept: '*/*' },
  });
  const lines = String(text || '').trim().split(/\r?\n/);
  if (lines.length < 2 || !/^Date,/i.test(lines[0])) throw new Error(`Stooq ${symbol} 返回非 CSV`);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',');
    if (parts.length < 5) continue;
    const close = Number(parts[4]);
    rows.push({ date: parts[0], close, adjClose: close });
  }
  const normalized = normalizeBars(rows);
  if (normalized.length < UPSTREAM.MIN_BARS) throw new Error(`Stooq ${symbol} 日线不足（${normalized.length}）`);
  return normalized;
}

async function fetchAllBars(prevBars) {
  const prev = prevBars && typeof prevBars === 'object' ? prevBars : {};
  const errors = [];
  const sources = {};
  let stale = false;
  const bars = {};

  const yahoo = await Promise.all(UPSTREAM.SYMBOLS.map(async (meta) => {
    try {
      return { rows: await fetchYahooDaily(meta.symbol) };
    } catch (e) {
      return { error: e };
    }
  }));

  for (let i = 0; i < UPSTREAM.SYMBOLS.length; i++) {
    const meta = UPSTREAM.SYMBOLS[i];
    if (yahoo[i].rows) {
      bars[meta.key] = yahoo[i].rows;
      sources[meta.key] = 'yahoo';
      continue;
    }
    const sourceErr = [];
    let rows = null;
    try {
      rows = await push2hisSerial(() => fetchEastmoneyDaily(meta.em, meta.symbol));
      sources[meta.key] = 'eastmoney';
    } catch (e) {
      sourceErr.push(`东财: ${shortErr(e)}`);
      rows = null;
    }
    if (!rows) {
      try {
        rows = await fetchStooqDaily(meta.stooq, meta.symbol);
        sources[meta.key] = 'stooq';
      } catch (e) {
        sourceErr.push(`Stooq: ${shortErr(e)}`);
        rows = null;
      }
    }
    if (rows) {
      bars[meta.key] = rows;
      continue;
    }
    const oldRows = normalizeBars(Array.isArray(prev[meta.key]) ? prev[meta.key] : []);
    if (oldRows.length >= UPSTREAM.MIN_BARS) {
      bars[meta.key] = oldRows;
      sources[meta.key] = 'cache';
      stale = true;
      errors.push(`${meta.symbol}: 上游不可用，沿用上次缓存（Yahoo: ${shortErr(yahoo[i].error)}；${sourceErr.join('；')}）`);
    } else {
      throw new Error(`${meta.symbol} 日线不可用（Yahoo: ${shortErr(yahoo[i].error)}；${sourceErr.join('；')}）`);
    }
  }
  return { bars, sources, stale, errors };
}

/* ---------------- 指标（纯函数） ---------------- */

function smaOf(closes, p) {
  const n = closes.length;
  const out = new Array(n).fill(null);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += closes[i];
    if (i >= p) sum -= closes[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

function emaOf(closes, p) {
  const n = closes.length;
  const out = new Array(n).fill(null);
  const k = 2 / (p + 1);
  let prev = null;
  for (let i = 0; i < n; i++) {
    prev = prev == null ? closes[i] : closes[i] * k + prev * (1 - k);
    if (i >= p - 1) out[i] = prev;
  }
  return out;
}

function rsiOf(closes, p) {
  const n = closes.length;
  const values = new Array(n).fill(null);
  const avgG = new Array(n).fill(null);
  const avgL = new Array(n).fill(null);
  let gSum = 0;
  let lSum = 0;
  for (let i = 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    if (i <= p) {
      gSum += g;
      lSum += l;
      if (i === p) {
        avgG[i] = gSum / p;
        avgL[i] = lSum / p;
        values[i] = avgL[i] === 0 ? 100 : 100 - 100 / (1 + avgG[i] / avgL[i]);
      }
    } else {
      avgG[i] = (avgG[i - 1] * (p - 1) + g) / p;
      avgL[i] = (avgL[i - 1] * (p - 1) + l) / p;
      values[i] = avgL[i] === 0 ? 100 : 100 - 100 / (1 + avgG[i] / avgL[i]);
    }
  }
  return { values, avgG, avgL };
}

function bollOf(closes, p, mult) {
  const n = closes.length;
  const mid = smaOf(closes, p);
  const upper = new Array(n).fill(null);
  const lower = new Array(n).fill(null);
  for (let i = p - 1; i < n; i++) {
    let v = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const d = closes[j] - mid[i];
      v += d * d;
    }
    const sd = Math.sqrt(v / p);
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower };
}

function macdOf(closes, fast, slow, signal) {
  const ef = emaOf(closes, fast);
  const es = emaOf(closes, slow);
  const n = closes.length;
  const dif = closes.map((_, i) => (ef[i] != null && es[i] != null ? ef[i] - es[i] : null));
  const dea = new Array(n).fill(null);
  const k = 2 / (signal + 1);
  let prev = null;
  for (let i = 0; i < n; i++) {
    if (dif[i] == null) continue;
    prev = prev == null ? dif[i] : dif[i] * k + prev * (1 - k);
    dea[i] = prev;
  }
  const hist = dif.map((v, i) => (v != null && dea[i] != null ? v - dea[i] : null));
  return { dif, dea, hist, ef, es };
}

function computeIndicators(closes) {
  const n = closes.length;
  const vol20 = new Array(n).fill(null);
  const rets = closes.map((c, i) => (i > 0 && closes[i - 1] > 0 ? Math.log(c / closes[i - 1]) : 0));
  for (let i = 20; i < n; i++) {
    let m = 0;
    for (let j = i - 19; j <= i; j++) m += rets[j];
    m /= 20;
    let s2 = 0;
    for (let j = i - 19; j <= i; j++) s2 += (rets[j] - m) ** 2;
    vol20[i] = Math.sqrt((s2 / 19) * 252);
  }
  return {
    sma3: smaOf(closes, 3), sma5: smaOf(closes, 5), sma20: smaOf(closes, 20), sma40: smaOf(closes, 40),
    sma50: smaOf(closes, 50), sma100: smaOf(closes, 100), sma200: smaOf(closes, 200),
    rsi1: rsiOf(closes, 1), rsi2: rsiOf(closes, 2), rsi9: rsiOf(closes, 9), rsi14: rsiOf(closes, 14),
    boll10: bollOf(closes, 10, 1.5), boll20: bollOf(closes, 20, 2.0), boll30: bollOf(closes, 30, 1.5),
    macd8_26: macdOf(closes, 8, 26, 9), macd8_21: macdOf(closes, 8, 21, 9),
    vol20,
  };
}

/** 解析反解下一日收盘价触发指定 Wilder RSI 阈值 */
function solveRsiTriggerPrice(prevClose, prevAvgG, prevAvgL, period, targetRsi) {
  if (!Number.isFinite(prevClose) || prevAvgG == null || prevAvgL == null) return null;
  if (targetRsi <= 1 || targetRsi >= 99) return null;
  const targetRs = targetRsi / (100 - targetRsi);
  const curRs = prevAvgL === 0 ? Infinity : prevAvgG / prevAvgL;
  if (curRs < targetRs) {
    const gain = (targetRs * prevAvgL - prevAvgG) * (period - 1);
    return r2(prevClose + Math.max(0, gain));
  }
  const loss = (prevAvgG / targetRs - prevAvgL) * (period - 1);
  return r2(Math.max(0.01, prevClose - Math.max(0, loss)));
}

/** 解析反解下一日收盘价使 MA(fast) 与 MA(slow) 相交 */
function solveMaCrossPrice(closes, i, fast, slow) {
  if (fast === slow || i < Math.max(fast, slow) - 1) return null;
  let sFast = 0;
  for (let j = i - (fast - 1) + 1; j <= i; j++) sFast += closes[j];
  let sSlow = 0;
  for (let j = i - (slow - 1) + 1; j <= i; j++) sSlow += closes[j];
  const x = (fast * sSlow - slow * sFast) / (slow - fast);
  return Number.isFinite(x) && x > 0 ? r2(x) : null;
}

/** 解析反解下一日收盘价使 MACD DIF 与 DEA 相交（hist = 0） */
function solveMacdCrossPrice(md, i, fast, slow, signal) {
  if (!md || md.ef[i] == null || md.es[i] == null || md.dea[i] == null) return null;
  const kF = 2 / (fast + 1);
  const kS = 2 / (slow + 1);
  const kSig = 2 / (signal + 1);
  const A = kF - kS;
  const C = md.ef[i] * (1 - kF) - md.es[i] * (1 - kS);
  if (Math.abs(A) < 1e-9) return null;
  const D = md.dea[i] * (1 - kSig) + kSig * C;
  const denom = A * (1 - kSig);
  if (Math.abs(denom) < 1e-9) return null;
  const x = (D - C) / denom;
  return Number.isFinite(x) && x > 0 ? r2(x) : null;
}

function isWeekDecision(dates, i) {
  const d = dates[i];
  if (!d) return false;
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  if (dow === 5) return true;
  if (i + 1 < dates.length) {
    const next = dates[i + 1];
    const weekKey = (s) => {
      const dt = new Date(`${s}T00:00:00Z`);
      const offset = (dt.getUTCDay() + 6) % 7;
      return new Date(dt.getTime() - offset * 86400000).toISOString().slice(0, 10);
    };
    if (weekKey(next) !== weekKey(d)) return true;
  }
  return false;
}

/* ---------------- 统一回测器 ---------------- */

function simulate(def, closes, dates, ind) {
  const n = closes.length;
  const p = def.params || {};
  const confirmDays = Math.max(1, Number(p.confirmDays) || 1);
  const weekly = p.freq === 'weekly';
  const ladder = p.step != null;
  const w = new Array(n).fill(0);
  const dirGate = new Array(n).fill(0);
  let committed = 0;
  let pendingTarget = null;
  let pendingDays = 0;
  let lastConfirm = null;

  for (let i = 0; i < n; i++) {
    const close = closes[i];
    if (ladder) {
      const ma = ind[`sma${p.buyMa}`] ? ind[`sma${p.buyMa}`][i] : null;
      const decision = isWeekDecision(dates, i);
      if (decision && ma != null) {
        if (close > ma) committed = Math.min(1, committed + p.step);
        else if (close < ma) committed = Math.max(0, committed - p.step);
      }
      if (weekly && !decision && i > 0) dirGate[i] = dirGate[i - 1];
      else dirGate[i] = committed;
      w[i] = dirGate[i];
      continue;
    }

    let raw = committed;
    switch (def.kind) {
      case 'rsi_mr': {
        const ro = ind[`rsi${p.period}`];
        const rv = ro ? ro.values[i] : null;
        if (rv != null) {
          if (rv <= p.buy) raw = 1;
          else if (rv >= p.sell) raw = p.allowShort ? -1 : 0;
          else raw = committed;
        }
        break;
      }
      case 'ma_cross': {
        const f = ind[`sma${p.fast}`] ? ind[`sma${p.fast}`][i] : null;
        const s = ind[`sma${p.slow}`] ? ind[`sma${p.slow}`][i] : null;
        if (f != null && s != null) raw = f > s ? 1 : 0;
        break;
      }
      case 'ma_filter': {
        const buyMa = ind[`sma${p.buyMa}`] ? ind[`sma${p.buyMa}`][i] : null;
        const sellMa = ind[`sma${p.sellMa}`] ? ind[`sma${p.sellMa}`][i] : null;
        if (buyMa != null && sellMa != null) {
          if (close > buyMa) raw = 1;
          else if (close < sellMa) raw = 0;
          else raw = committed;
        }
        break;
      }
      case 'macd_cross': {
        const md = p.slow === 21 ? ind.macd8_21 : ind.macd8_26;
        if (md && md.dif[i] != null && md.dea[i] != null) raw = md.dif[i] > md.dea[i] ? 1 : 0;
        break;
      }
      case 'bb_mr': {
        const bb = ind[`boll${p.period}`];
        if (bb && bb.mid[i] != null) {
          if (close <= bb.lower[i]) raw = 1;
          else if (close >= bb.mid[i]) raw = 0;
          else raw = committed;
        }
        break;
      }
      case 'bb_breakout': {
        const bb = ind[`boll${p.period}`];
        const filt = p.filterMa ? (ind[`sma${p.filterMa}`] ? ind[`sma${p.filterMa}`][i] : null) : null;
        if (bb && bb.upper[i] != null) {
          const exitTh = p.exitBand === 'mid' ? bb.mid[i] : bb.lower[i];
          if (close > bb.upper[i] && (filt == null || close > filt)) raw = 1;
          else if (close < exitTh) raw = p.allowShort && (filt == null || close < filt) ? -1 : 0;
          else raw = committed;
        }
        break;
      }
      case 'connors_rsi': {
        const ro = ind.rsi1;
        const rv = ro ? ro.values[i] : null;
        const maExit = ind[`sma${p.exitMa}`] ? ind[`sma${p.exitMa}`][i] : null;
        const maFilt = ind[`sma${p.filterMa}`] ? ind[`sma${p.filterMa}`][i] : null;
        if (rv != null && maExit != null && maFilt != null) {
          if (committed > 0) raw = close > maExit ? 0 : committed;
          else if (committed < 0) raw = close < maExit ? 0 : committed;
          else if (rv <= p.buy && close > maFilt) raw = 1;
          else if (p.allowShort && rv >= p.shortRsi && close < maFilt) raw = -1;
          else raw = 0;
        }
        break;
      }
      default:
        break;
    }

    if (raw !== committed) {
      if (raw === pendingTarget) pendingDays += 1;
      else { pendingTarget = raw; pendingDays = 1; }
      if (pendingDays >= confirmDays) {
        lastConfirm = { from: committed, target: raw, day: i };
        committed = raw;
        pendingTarget = null;
        pendingDays = 0;
      }
    } else {
      pendingTarget = null;
      pendingDays = 0;
    }

    if (weekly && !isWeekDecision(dates, i) && i > 0) dirGate[i] = dirGate[i - 1];
    else dirGate[i] = committed;

    const base = dirGate[i];
    if (def.leveraged) {
      if (base === 0) {
        w[i] = 0;
      } else {
        const sma200 = ind.sma200[i];
        const above = sma200 != null && close > sma200;
        let basePos = base;
        if (p.bullGuardMa && above && basePos < 0) basePos = 0;
        if (basePos === 0) {
          w[i] = 0;
        } else {
          const vol = ind.vol20[i] != null ? ind.vol20[i] : ENGINE.VOL_FALLBACK;
          w[i] = clamp(basePos * ENGINE.VOL_TARGET / Math.max(ENGINE.VOL_FLOOR, vol), p.minLev, p.maxLev);
        }
      }
    } else {
      let basePos = base;
      if (p.bullGuardMa) {
        const sma200 = ind.sma200[i];
        const above = sma200 != null && close > sma200;
        if (above) {
          if (basePos < 0) basePos = 0;
          if (p.baseFloor != null && basePos < p.baseFloor) basePos = p.baseFloor;
        }
      }
      w[i] = clamp(basePos, 0, 1);
    }
  }

  return { w, dirGate, committed, pendingTarget, pendingDays, lastConfirm, weekly, confirmDays };
}

function computeStats(adj, dates, w) {
  const n = adj.length;
  let startIdx = 0;
  for (let i = 0; i < n; i++) {
    if (dates[i] < PERIOD.START_DATE) startIdx = i;
    else break;
  }
  let equity = 1;
  let peak = 1;
  let maxDD = 0;
  let bhEquity = 1;
  let bhPeak = 1;
  let bhMaxDD = 0;
  const years = new Map();
  let trainEq = 1;
  let trainPeak = 1;
  let trainDD = 0;
  let trainBh = 1;
  let oosEq = 1;
  let oosPeak = 1;
  let oosDD = 0;
  let oosBh = 1;
  let oosBhPeak = 1;
  let oosBhDD = 0;

  for (let i = startIdx; i < n - 1; i++) {
    const prevAdj = adj[i];
    const nextAdj = adj[i + 1];
    if (!(prevAdj > 0) || !(nextAdj > 0)) continue;
    const bhRet = nextAdj / prevAdj - 1;
    const stratRet = (Number.isFinite(w[i]) ? w[i] : 0) * bhRet;
    equity *= 1 + stratRet;
    if (equity > peak) peak = equity;
    const dd = (peak - equity) / peak;
    if (dd > maxDD) maxDD = dd;
    bhEquity *= 1 + bhRet;
    if (bhEquity > bhPeak) bhPeak = bhEquity;
    const bdd = (bhPeak - bhEquity) / bhPeak;
    if (bdd > bhMaxDD) bhMaxDD = bdd;

    const day = dates[i + 1] || '';
    const year = Number(day.slice(0, 4));
    if (year >= PERIOD.START_YEAR) {
      const y = years.get(year) || { year, strat: 1, bh: 1 };
      y.strat *= 1 + stratRet;
      y.bh *= 1 + bhRet;
      years.set(year, y);
    }
    if (day >= '2021-01-01' && day < PERIOD.OOS_START) {
      trainEq *= 1 + stratRet;
      if (trainEq > trainPeak) trainPeak = trainEq;
      const tdd = (trainPeak - trainEq) / trainPeak;
      if (tdd > trainDD) trainDD = tdd;
      trainBh *= 1 + bhRet;
    }
    if (day >= PERIOD.OOS_START) {
      oosEq *= 1 + stratRet;
      if (oosEq > oosPeak) oosPeak = oosEq;
      const odd = (oosPeak - oosEq) / oosPeak;
      if (odd > oosDD) oosDD = odd;
      oosBh *= 1 + bhRet;
      if (oosBh > oosBhPeak) oosBhPeak = oosBh;
      const obdd = (oosBhPeak - oosBh) / oosBhPeak;
      if (obdd > oosBhDD) oosBhDD = obdd;
    }
  }

  const yearly = Array.from(years.values())
    .sort((a, b) => a.year - b.year)
    .map((y) => {
      const stratPct = r1((y.strat - 1) * 100);
      const bhPct = r1((y.bh - 1) * 100);
      return { year: y.year, stratPct, bhPct, beat: stratPct > bhPct };
    });
  const totalYears = yearly.length;
  const beatYears = yearly.filter((y) => y.beat).length;
  const oosReturnPct = r1((oosEq - 1) * 100);
  const oosBhReturnPct = r1((oosBh - 1) * 100);
  const oosExcessPct = r1(oosReturnPct - oosBhReturnPct);
  const oosDDpct = r1(oosDD * 100);
  const oosBhDDpct = r1(oosBhDD * 100);
  const oosPassed = oosExcessPct >= 0 || (oosDDpct <= oosBhDDpct - 2 && oosExcessPct >= -2);

  return {
    beatYears,
    totalYears,
    cumReturnPct: r1((equity - 1) * 100),
    maxDrawdownPct: r1(maxDD * 100),
    trainReturnPct: r1((trainEq - 1) * 100),
    trainMaxDrawdownPct: r1(trainDD * 100),
    trainBhReturnPct: r1((trainBh - 1) * 100),
    oosReturnPct,
    oosBhReturnPct,
    oosExcessPct,
    oosMaxDrawdownPct: oosDDpct,
    oosBhMaxDrawdownPct: oosBhDDpct,
    oosPassed,
    yearly,
  };
}

/* ---------------- 实盘命中区间与触发价 ---------------- */

const ZONE_LABELS = {
  BUY: '今日触发买入/加仓',
  SELL: '今日触发卖出/减仓',
  NEAR_BUY: '临界·接近加仓',
  NEAR_SELL: '临界·接近减仓',
  HOLD_LONG: '多头持仓不动',
  HOLD_SHORT: '空头持仓不动',
  FLAT: '空仓观望',
};

function fmtPx(v) {
  return Number.isFinite(v) ? `$${v.toFixed(2)}` : '—';
}

function candidate(kind, side, o) {
  return {
    kind,
    side,
    price: o.price != null && Number.isFinite(o.price) ? r2(o.price) : null,
    gapScore: Number.isFinite(o.gapScore) ? o.gapScore : Infinity,
    near: Number.isFinite(o.gapScore) && o.gapScore <= 1,
    satisfied: !!o.satisfied,
    gapText: o.gapText || '',
    condText: o.condText || '',
    hint: o.hint || '',
    distPct: o.price != null && Number.isFinite(o.price) ? r2((o.price / o.close - 1) * 100) : null,
    close: o.close,
  };
}

function priceCandidate(side, price, close, satisfied, extra) {
  if (price == null || !Number.isFinite(price) || price <= 0) return null;
  const required = satisfied ? 0 : Math.abs(price / close - 1) * 100;
  return candidate('price', side, {
    price,
    close,
    gapScore: required / ENGINE.NEAR_PRICE_GAP_PCT,
    satisfied,
    gapText: extra.gapText,
    condText: extra.condText,
    hint: extra.hint || `${side === 'buy' ? '跌' : '涨'}至 ${fmtPx(price)} 触发${side === 'buy' ? '买入/加仓' : '卖出/减仓'}`,
  });
}

function buildLive(def, ctx) {
  const { ind, closes, dates, i, w, dirGate, committed, pendingTarget, pendingDays, lastConfirm, aboveMa200, intraday } = ctx;
  const p = def.params || {};
  const price = closes[i];
  const T = i;
  const posPct = Math.round((w[T] || 0) * 100);
  const prevPosPct = Math.round((T > 0 ? w[T - 1] : 0) * 100);
  const oldGate = T > 0 ? dirGate[T - 1] : 0;
  const newGate = dirGate[T];
  const decision = isWeekDecision(dates, T);
  const weeklyFrozen = p.freq === 'weekly' && !decision;

  let zone = null;
  let action = '不动';
  let changed = false;
  if (def.leveraged) {
    if (Math.abs(newGate - oldGate) > 1e-9) {
      changed = true;
      if (newGate > oldGate) {
        zone = 'BUY';
        if (oldGate < 0 && newGate > 0) action = '反手做多';
        else if (oldGate < 0) action = '回补平空';
        else if (oldGate > 0) action = '加仓';
        else action = '买入';
      } else {
        zone = 'SELL';
        if (oldGate > 0 && newGate < 0) action = '反手做空';
        else if (oldGate > 0) action = '卖出';
        else if (oldGate < 0) action = '减仓';
        else action = '做空';
      }
    }
  } else if (Math.abs((w[T] || 0) - (T > 0 ? w[T - 1] : 0)) > ENGINE.ACTION_WEIGHT_DELTA) {
    changed = true;
    const cur = w[T] || 0;
    const prev = T > 0 ? w[T - 1] : 0;
    if (cur > prev) {
      zone = 'BUY';
      action = prev <= 0 ? '买入' : '加仓';
    } else {
      zone = 'SELL';
      action = cur <= 0 ? '卖出' : '减仓';
    }
  }

  const floorBlocks = !def.leveraged && aboveMa200 && p.baseFloor != null && p.baseFloor >= (w[T] || 0) - 1e-9;
  const allowShortState = !!p.allowShort && !aboveMa200;

  let buyCand = null;
  let sellCand = null;
  const sma = (len) => (ind[`sma${len}`] ? ind[`sma${len}`][i] : null);

  switch (def.kind) {
    case 'rsi_mr': {
      const ro = ind[`rsi${p.period}`];
      const cur = ro ? ro.values[i] : null;
      if (cur != null) {
        const mk = (side, target) => {
          const satisfied = side === 'buy' ? cur <= p.buy : cur >= p.sell;
          const gapPts = satisfied ? 0 : (side === 'buy' ? cur - p.buy : p.sell - cur);
          const tp = solveRsiTriggerPrice(closes[i], ro.avgG[i], ro.avgL[i], p.period, target);
          return candidate('rsi', side, {
            price: tp,
            close: price,
            gapScore: gapPts / ENGINE.NEAR_RSI_GAP,
            satisfied,
            gapText: satisfied
              ? `RSI(${p.period})=${cur.toFixed(1)} 已${side === 'buy' ? '跌破' : '升破'} ${target} 线，等待确认`
              : `RSI(${p.period})=${cur.toFixed(1)} 距${side === 'buy' ? '买入' : '卖出'}线 ${target} 还差 ${gapPts.toFixed(1)} 点`,
            condText: `RSI(${p.period})=${target}`,
            hint: tp != null
              ? `${side === 'buy' ? '跌' : '涨'}至 ${fmtPx(tp)} 触发${side === 'buy' ? '买入/加仓' : '卖出/减仓'}`
              : '',
          });
        };
        if (committed <= 0) buyCand = mk('buy', p.buy);
        if (committed > 0 || (committed <= 0 && allowShortState)) sellCand = mk('sell', p.sell);
      }
      break;
    }
    case 'ma_cross': {
      const f = sma(p.fast);
      const s = sma(p.slow);
      const x = solveMaCrossPrice(closes, i, p.fast, p.slow);
      if (f != null && s != null && x != null) {
        if (committed <= 0) {
          const satisfied = f > s;
          buyCand = priceCandidate('buy', x, price, satisfied, {
            gapText: satisfied ? `MA${p.fast} 已上穿 MA${p.slow}，等待确认` : `MA${p.fast}/${p.slow} 差 ${(s - f).toFixed(2)}，交叉价 ${fmtPx(x)}`,
            condText: `MA${p.fast} 上穿 MA${p.slow}`,
          });
        } else {
          const satisfied = f < s;
          sellCand = priceCandidate('sell', x, price, satisfied, {
            gapText: satisfied ? `MA${p.fast} 已下穿 MA${p.slow}，等待确认` : `MA${p.fast}/${p.slow} 差 ${(f - s).toFixed(2)}，交叉价 ${fmtPx(x)}`,
            condText: `MA${p.fast} 下穿 MA${p.slow}`,
          });
        }
      }
      break;
    }
    case 'ma_filter': {
      if (p.step != null) {
        const ma = sma(p.buyMa);
        if (ma != null) {
          const distPts = close_gap(price, ma);
          const buySat = price > ma;
          const sellSat = price < ma;
          if (committed < 1) {
            buyCand = candidate('price', 'buy', {
              price: ma, close: price,
              gapScore: distPts / ENGINE.NEAR_PRICE_GAP_PCT,
              satisfied: buySat,
              gapText: buySat ? `收盘 ${fmtPx(price)} 已站上 MA${p.buyMa}，等待周五确认加仓` : `距 MA${p.buyMa} ${fmtPx(ma)} 还差 ${distPts.toFixed(2)}%`,
              condText: `周收盘 > MA${p.buyMa}`,
              hint: `站上 ${fmtPx(ma)} 加仓 ${Math.round(p.step * 100)}%（周五收盘确认）`,
            });
          }
          if (committed > 0) {
            sellCand = candidate('price', 'sell', {
              price: ma, close: price,
              gapScore: distPts / ENGINE.NEAR_PRICE_GAP_PCT,
              satisfied: sellSat,
              gapText: sellSat ? `收盘 ${fmtPx(price)} 已跌破 MA${p.buyMa}，等待周五确认减仓` : `距 MA${p.buyMa} ${fmtPx(ma)} 还差 ${distPts.toFixed(2)}%`,
              condText: `周收盘 < MA${p.buyMa}`,
              hint: `跌破 ${fmtPx(ma)} 减仓 ${Math.round(p.step * 100)}%（周五收盘确认）`,
            });
          }
        }
      } else {
        const buyMa = sma(p.buyMa);
        const sellMa = sma(p.sellMa);
        if (committed <= 0 && buyMa != null) {
          const satisfied = price > buyMa;
          const req = satisfied ? 0 : Math.abs(buyMa / price - 1) * 100;
          buyCand = priceCandidate('buy', buyMa, price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已站上 MA${p.buyMa}，等待确认`
              : `距 MA${p.buyMa} ${fmtPx(buyMa)} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 > MA${p.buyMa}`,
            hint: `涨至 ${fmtPx(buyMa)} 上方触发买入`,
          });
        }
        if (committed > 0 && sellMa != null) {
          const satisfied = price < sellMa;
          const req = satisfied ? 0 : Math.abs(price / sellMa - 1) * 100;
          sellCand = priceCandidate('sell', sellMa, price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已跌破 MA${p.sellMa}，等待确认`
              : `距 MA${p.sellMa} ${fmtPx(sellMa)} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 < MA${p.sellMa}`,
            hint: `跌至 ${fmtPx(sellMa)} 下方触发卖出`,
          });
        }
      }
      break;
    }
    case 'macd_cross': {
      const md = p.slow === 21 ? ind.macd8_21 : ind.macd8_26;
      if (md && md.hist[i] != null) {
        const hist = md.hist[i];
        const x = solveMacdCrossPrice(md, i, p.fast, p.slow, p.signal);
        const mk = (side) => {
          const satisfied = side === 'buy' ? hist > 0 : hist <= 0;
          const required = satisfied ? 0 : (Math.abs(hist) / price) * 100;
          const gapScore = required / ENGINE.NEAR_MACD_HIST_PCT;
          return candidate('macd', side, {
            price: x,
            close: price,
            gapScore,
            satisfied,
            gapText: satisfied
              ? `MACD 柱 ${hist.toFixed(2)} 已${side === 'buy' ? '翻正' : '翻负'}，等待确认`
              : `MACD 柱 ${hist.toFixed(2)}，距零轴还差 ${Math.abs(hist).toFixed(2)}`,
            condText: `MACD(${p.fast},${p.slow},${p.signal}) ${side === 'buy' ? '金叉' : '死叉'}`,
            hint: x != null
              ? `${side === 'buy' ? '涨' : '跌'}至 ${fmtPx(x)} 触发${side === 'buy' ? '买入/加仓' : '卖出/减仓'}`
              : '等待 MACD 交叉',
          });
        };
        if (committed <= 0) buyCand = mk('buy');
        if (committed > 0) sellCand = mk('sell');
      }
      break;
    }
    case 'bb_mr': {
      const bb = ind[`boll${p.period}`];
      if (bb && bb.mid[i] != null) {
        if (committed <= 0) {
          const satisfied = price <= bb.lower[i];
          const req = satisfied ? 0 : Math.abs(bb.lower[i] / price - 1) * 100;
          buyCand = priceCandidate('buy', bb.lower[i], price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已跌破布林下轨 ${fmtPx(bb.lower[i])}，等待确认`
              : `距布林下轨 ${fmtPx(bb.lower[i])} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 ≤ 布林下轨(${p.period},${p.mult}σ)`,
            hint: `跌至 ${fmtPx(bb.lower[i])} 触发买入`,
          });
        }
        if (committed > 0) {
          const satisfied = price >= bb.mid[i];
          const req = satisfied ? 0 : Math.abs(bb.mid[i] / price - 1) * 100;
          sellCand = priceCandidate('sell', bb.mid[i], price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已站上布林中轨 ${fmtPx(bb.mid[i])}，等待确认`
              : `距布林中轨 ${fmtPx(bb.mid[i])} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 ≥ 布林中轨(${p.period})`,
            hint: `涨至 ${fmtPx(bb.mid[i])} 触发卖出`,
          });
        }
      }
      break;
    }
    case 'bb_breakout': {
      const bb = ind[`boll${p.period}`];
      const filt = p.filterMa ? sma(p.filterMa) : null;
      if (bb && bb.upper[i] != null) {
        const upper = bb.upper[i];
        const lower = bb.lower[i];
        const mid = bb.mid[i];
        const exitTh = p.exitBand === 'mid' ? mid : lower;
        const longTrig = filt != null ? Math.max(upper, filt) : upper;
        if (committed <= 0) {
          const satisfied = price > upper && (filt == null || price > filt);
          const req = satisfied ? 0 : Math.abs(longTrig / price - 1) * 100;
          buyCand = priceCandidate('buy', longTrig, price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已突破布林上轨 ${fmtPx(upper)}，等待确认`
              : `距上轨 ${fmtPx(upper)}${filt != null ? ` / MA${p.filterMa} ${fmtPx(filt)}` : ''} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 > 布林上轨(${p.period},${p.mult}σ)`,
            hint: `涨至 ${fmtPx(longTrig)} 触发买入`,
          });
          if (committed === 0 && allowShortState) {
            const shortTrig = filt != null ? Math.min(lower, filt) : lower;
            const sat = price < lower && (filt == null || price < filt);
            const reqS = sat ? 0 : Math.abs(price / shortTrig - 1) * 100;
            sellCand = priceCandidate('sell', shortTrig, price, sat, {
              gapText: sat
                ? `收盘 ${fmtPx(price)} 已跌破布林下轨 ${fmtPx(lower)}，等待确认`
                : `距下轨 ${fmtPx(lower)} 还差 ${reqS.toFixed(2)}%`,
              condText: `收盘 < 布林下轨(${p.period},${p.mult}σ) 且低于 MA${p.filterMa || 200}`,
              hint: `跌至 ${fmtPx(shortTrig)} 反向做空`,
            });
          }
        } else if (committed > 0) {
          const satisfied = price < exitTh;
          const req = satisfied ? 0 : Math.abs(price / exitTh - 1) * 100;
          sellCand = priceCandidate('sell', exitTh, price, satisfied, {
            gapText: satisfied
              ? `收盘 ${fmtPx(price)} 已跌破布林${p.exitBand === 'mid' ? '中轨' : '下轨'} ${fmtPx(exitTh)}，等待确认`
              : `距布林${p.exitBand === 'mid' ? '中轨' : '下轨'} ${fmtPx(exitTh)} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 < 布林${p.exitBand === 'mid' ? '中轨' : '下轨'}(${p.exitBand === 'mid' ? p.period : `${p.period},${p.mult}σ`})`,
            hint: `跌至 ${fmtPx(exitTh)} 触发卖出`,
          });
        }
      }
      break;
    }
    case 'connors_rsi': {
      const ro = ind.rsi1;
      const rv = ro ? ro.values[i] : null;
      const maExit = sma(p.exitMa);
      const maFilt = sma(p.filterMa);
      if (rv != null && maExit != null && maFilt != null) {
        if (committed > 0) {
          const satisfied = price > maExit;
          const req = satisfied ? 0 : Math.abs(maExit / price - 1) * 100;
          sellCand = priceCandidate('sell', maExit, price, satisfied, {
            gapText: satisfied ? `收盘 ${fmtPx(price)} 已站上 MA${p.exitMa}，等待确认` : `距 MA${p.exitMa} ${fmtPx(maExit)} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 > MA${p.exitMa}`,
            hint: `涨至 ${fmtPx(maExit)} 触发卖出`,
          });
        } else if (committed < 0) {
          const satisfied = price < maExit;
          const req = satisfied ? 0 : Math.abs(price / maExit - 1) * 100;
          buyCand = priceCandidate('buy', maExit, price, satisfied, {
            gapText: satisfied ? `收盘 ${fmtPx(price)} 已跌破 MA${p.exitMa}，等待确认` : `距 MA${p.exitMa} ${fmtPx(maExit)} 还差 ${req.toFixed(2)}%`,
            condText: `收盘 < MA${p.exitMa}`,
            hint: `跌至 ${fmtPx(maExit)} 触发回补平空`,
          });
        } else {
          const aboveFilter = price > maFilt;
          const reqPct = Math.abs(price / maFilt - 1) * 100;
          const sat = rv <= p.buy && aboveFilter;
          buyCand = candidate('connors', 'buy', {
            price: maFilt,
            close: price,
            gapScore: sat ? 0 : (aboveFilter ? reqPct / ENGINE.NEAR_PRICE_GAP_PCT : Infinity),
            satisfied: sat,
            gapText: sat ? 'RSI(1) 已进入超卖区且站上过滤均线' : `距 MA${p.filterMa} ${fmtPx(maFilt)} 还差 ${reqPct.toFixed(2)}%（需回踩企稳）`,
            condText: `RSI(1) ≤ ${p.buy} 且收盘 > MA${p.filterMa}`,
            hint: `回踩 MA${p.filterMa} ${fmtPx(maFilt)} 上方收跌（RSI1≤${p.buy}）触发买入`,
          });
          if (allowShortState) {
            const belowFilter = price < maFilt;
            const satS = rv >= p.shortRsi && belowFilter;
            sellCand = candidate('connors', 'sell', {
              price: maFilt,
              close: price,
              gapScore: satS ? 0 : (belowFilter ? reqPct / ENGINE.NEAR_PRICE_GAP_PCT : Infinity),
              satisfied: satS,
              gapText: satS ? 'RSI(1) 已进入超买区且跌破过滤均线' : `距 MA${p.filterMa} ${fmtPx(maFilt)} 还差 ${reqPct.toFixed(2)}%`,
              condText: `RSI(1) ≥ ${p.shortRsi} 且收盘 < MA${p.filterMa}`,
              hint: `反抽 MA${p.filterMa} ${fmtPx(maFilt)} 下方收涨（RSI1≥${p.shortRsi}）触发反手做空`,
            });
          }
        }
      }
      break;
    }
    default:
      break;
  }

  if (floorBlocks && sellCand) {
    sellCand.floorBlocked = true;
    sellCand.gapScore = Infinity;
    sellCand.near = false;
  }

  let primary = null;
  let primarySide = null;
  if (committed > 0) {
    primary = sellCand;
    primarySide = 'sell';
  } else if (committed < 0) {
    primary = buyCand;
    primarySide = 'buy';
  } else if (sellCand && buyCand) {
    if (sellCand.near && (!buyCand.near || sellCand.gapScore < buyCand.gapScore)) {
      primary = sellCand;
      primarySide = 'sell';
    } else {
      primary = buyCand;
      primarySide = 'buy';
    }
  } else if (buyCand) {
    primary = buyCand;
    primarySide = 'buy';
  } else if (sellCand) {
    primary = sellCand;
    primarySide = 'sell';
  }

  let nearKind = null;
  let triggerPrice = primary ? primary.price : null;
  let distPct = primary ? primary.distPct : null;
  let triggerHint = '';
  const isDecisionBlocked = weeklyFrozen;

  if (changed) {
    triggerHint = `${action}（${prevPosPct}% → ${posPct}%）`;
  } else if (primary && primary.near && !isDecisionBlocked) {
    nearKind = primarySide;
    triggerPrice = primary.price;
    distPct = primary.distPct;
    triggerHint = `${primary.gapText}，${primary.hint || ''}`;
  } else if (primary && primary.near && isDecisionBlocked) {
    nearKind = primarySide;
    triggerPrice = primary.price;
    distPct = primary.distPct;
    triggerHint = `${primary.gapText}；周频策略，等待本周五收盘确认`;
  } else if (primary && primary.floorBlocked) {
    const sma200Now = sma(p.bullGuardMa || 200);
    triggerPrice = primary.price;
    distPct = primary.distPct;
    triggerHint = `${primary.gapText}；MA${p.bullGuardMa || 200} 上方保留 ${Math.round(p.baseFloor * 100)}% 底仓，跌破 ${fmtPx(sma200Now)} 才触发减仓`;
  } else if (primary) {
    triggerHint = `${primary.gapText}；${primary.hint || ''}`;
    if (isDecisionBlocked) triggerHint += '（周频，周五收盘确认）';
  } else if (isDecisionBlocked) {
    triggerHint = '周频策略，等待本周五收盘确认';
  } else {
    triggerHint = '当前无明确触发阈值';
  }

  if (!zone) {
    if (nearKind === 'buy') zone = 'NEAR_BUY';
    else if (nearKind === 'sell') zone = 'NEAR_SELL';
    else if (posPct > 0) zone = 'HOLD_LONG';
    else if (posPct < 0) zone = 'HOLD_SHORT';
    else zone = 'FLAT';
  }

  const ruleChecks = buildRuleChecks(def, {
    ind, closes, dates, i, price, committed, w, pendingTarget, pendingDays, lastConfirm, confirmDays: ctx.confirmDays,
    weekly: p.freq === 'weekly', decision, aboveMa200, zone, action, posPct, prevPosPct, intraday,
    buyCand, sellCand, primarySide, rsiObj: ind[`rsi${p.period || 9}`],
  });

  return {
    zone,
    zoneLabel: ZONE_LABELS[zone] || zone,
    posPct,
    prevPosPct,
    action,
    buyTriggerPrice: buyCand ? buyCand.price : null,
    sellTriggerPrice: sellCand ? sellCand.price : null,
    triggerPrice,
    distPct,
    triggerHint,
    nearKind,
    ruleChecks,
  };
}

function close_gap(price, ref) {
  return Math.abs(price / ref - 1) * 100;
}

function chk(text, met, state) {
  return { text, met: !!met, state: state || (met ? 'met' : 'unmet') };
}

function signalDirectionLabel(from, target) {
  if (target === from) return target > 0 ? '持有多头' : target < 0 ? '持有空头' : '维持空仓';
  if (target > from) {
    if (from < 0 && target > 0) return '反手做多';
    if (from < 0) return '回补平空';
    if (from > 0) return '加仓';
    return '买入（做多）';
  }
  if (from > 0 && target < 0) return '反手做空';
  if (from > 0) return '卖出（平多）';
  if (from < 0) return '加空';
  return '做空';
}

function signalReasonText(def, from, target) {
  const p = def.params || {};
  switch (def.kind) {
    case 'rsi_mr':
      return target > 0 ? `RSI(${p.period}) ≤ ${p.buy}` : `RSI(${p.period}) ≥ ${p.sell}`;
    case 'ma_cross':
      return target > 0 ? `MA${p.fast} 上穿 MA${p.slow}` : `MA${p.fast} 下穿 MA${p.slow}`;
    case 'ma_filter':
      return target > 0 ? `收盘 > MA${p.buyMa}` : `收盘 < MA${p.sellMa || p.buyMa}`;
    case 'macd_cross':
      return target > 0 ? `DIF > DEA（金叉）` : `DIF < DEA（死叉）`;
    case 'bb_mr':
      return target > 0 ? `收盘 ≤ 布林下轨(${p.period})` : `收盘 ≥ 布林中轨(${p.period})`;
    case 'bb_breakout': {
      if (target > 0) return `收盘 > 布林上轨(${p.period})${p.filterMa ? ` 且 > MA${p.filterMa}` : ''}`;
      if (target < 0) return `收盘 < 布林下轨(${p.period}) 且 < MA${p.filterMa}`;
      return `收盘 < 布林${p.exitBand === 'mid' ? '中轨' : '下轨'}(${p.period})`;
    }
    case 'connors_rsi': {
      if (target > 0) return `RSI(1) ≤ ${p.buy} 且收盘 > MA${p.filterMa}`;
      if (target < 0) return `RSI(1) ≥ ${p.shortRsi} 且收盘 < MA${p.filterMa}`;
      return from < 0 ? `收盘 < MA${p.exitMa}` : `收盘 > MA${p.exitMa}`;
    }
    default:
      return '';
  }
}

function holdingLabel(pos) {
  return pos > 0 ? '多头' : pos < 0 ? '空头' : '空仓';
}

function buildRuleChecks(def, ctx) {
  const { ind, dates, i, price, committed, w, pendingTarget, pendingDays, lastConfirm, confirmDays, weekly, decision, aboveMa200, buyCand, sellCand } = ctx;
  const p = def.params || {};
  const out = [];
  const sma = (len) => (ind[`sma${len}`] ? ind[`sma${len}`][i] : null);
  const sma200 = sma(p.bullGuardMa || 200);

  if (p.bullGuardMa) {
    out.push(chk(
      aboveMa200
        ? `多头保护：现价 ${fmtPx(price)} > MA${p.bullGuardMa} ${fmtPx(sma200)}（开启）`
        : `多头保护：现价 ${fmtPx(price)} ≤ MA${p.bullGuardMa} ${fmtPx(sma200)}（关闭）`,
      aboveMa200
    ));
  }

  switch (def.kind) {
    case 'rsi_mr': {
      const ro = ind[`rsi${p.period}`];
      const rv = ro ? ro.values[i] : null;
      out.push(chk(`RSI(${p.period}) = ${rv != null ? rv.toFixed(1) : '—'} ≤ ${p.buy} 买入线`, rv != null && rv <= p.buy));
      out.push(chk(`RSI(${p.period}) = ${rv != null ? rv.toFixed(1) : '—'} ≥ ${p.sell} 卖出线`, rv != null && rv >= p.sell));
      break;
    }
    case 'ma_cross': {
      const f = sma(p.fast);
      const s = sma(p.slow);
      out.push(chk(`MA${p.fast} ${f != null ? f.toFixed(2) : '—'} > MA${p.slow} ${s != null ? s.toFixed(2) : '—'}（金叉持有）`, f != null && s != null && f > s));
      out.push(chk(`MA${p.fast} < MA${p.slow}（死叉离场）`, f != null && s != null && f < s));
      break;
    }
    case 'ma_filter': {
      if (p.step != null) {
        const ma = sma(p.buyMa);
        out.push(chk(`收盘 ${fmtPx(price)} > MA${p.buyMa} ${fmtPx(ma)}（加仓档）`, ma != null && price > ma));
        out.push(chk(`收盘 ${fmtPx(price)} < MA${p.buyMa} ${fmtPx(ma)}（减仓档）`, ma != null && price < ma));
      } else {
        const b = sma(p.buyMa);
        const s = sma(p.sellMa);
        out.push(chk(`收盘 ${fmtPx(price)} > MA${p.buyMa} ${fmtPx(b)}（买入）`, b != null && price > b));
        out.push(chk(`收盘 ${fmtPx(price)} < MA${p.sellMa} ${fmtPx(s)}（卖出）`, s != null && price < s));
      }
      break;
    }
    case 'macd_cross': {
      const md = p.slow === 21 ? ind.macd8_21 : ind.macd8_26;
      const dif = md ? md.dif[i] : null;
      const dea = md ? md.dea[i] : null;
      out.push(chk(`DIF ${dif != null ? dif.toFixed(2) : '—'} > DEA ${dea != null ? dea.toFixed(2) : '—'}（金叉持有）`, dif != null && dea != null && dif > dea));
      out.push(chk(`DIF < DEA（死叉离场）`, dif != null && dea != null && dif < dea));
      break;
    }
    case 'bb_mr': {
      const bb = ind[`boll${p.period}`];
      const lower = bb ? bb.lower[i] : null;
      const mid = bb ? bb.mid[i] : null;
      out.push(chk(`收盘 ${fmtPx(price)} ≤ 布林下轨 ${fmtPx(lower)}（买入）`, lower != null && price <= lower));
      out.push(chk(`收盘 ${fmtPx(price)} ≥ 布林中轨 ${fmtPx(mid)}（卖出）`, mid != null && price >= mid));
      break;
    }
    case 'bb_breakout': {
      const bb = ind[`boll${p.period}`];
      const upper = bb ? bb.upper[i] : null;
      const lower = bb ? bb.lower[i] : null;
      const mid = bb ? bb.mid[i] : null;
      out.push(chk(`收盘 ${fmtPx(price)} > 布林上轨 ${fmtPx(upper)}（突破买入）`, upper != null && price > upper));
      const exitTh = p.exitBand === 'mid' ? mid : lower;
      out.push(chk(`收盘 ${fmtPx(price)} < 布林${p.exitBand === 'mid' ? '中轨' : '下轨'} ${fmtPx(exitTh)}（${p.allowShort ? '离场/反手' : '离场'}）`, exitTh != null && price < exitTh));
      if (p.filterMa) {
        const filt = sma(p.filterMa);
        out.push(chk(`趋势过滤：收盘 ${fmtPx(price)} > MA${p.filterMa} ${fmtPx(filt)}`, filt != null && price > filt));
      }
      break;
    }
    case 'connors_rsi': {
      const ro = ind.rsi1;
      const rv = ro ? ro.values[i] : null;
      const maExit = sma(p.exitMa);
      const maFilt = sma(p.filterMa);
      out.push(chk(`RSI(1) = ${rv != null ? rv.toFixed(0) : '—'} ≤ ${p.buy}（超卖）`, rv != null && rv <= p.buy));
      out.push(chk(`收盘 ${fmtPx(price)} > MA${p.filterMa} ${fmtPx(maFilt)}（趋势过滤）`, maFilt != null && price > maFilt));
      out.push(chk(`收盘 ${fmtPx(price)} > MA${p.exitMa} ${fmtPx(maExit)}（离场）`, maExit != null && price > maExit));
      break;
    }
    default:
      break;
  }
  if (confirmDays > 1) {
    if (pendingTarget != null) {
      const dir = signalDirectionLabel(committed, pendingTarget);
      const reason = signalReasonText(def, committed, pendingTarget);
      out.push(chk(
        `信号确认：正在确认「${dir}」信号${reason ? ` · ${reason}` : ''}（连续 ${pendingDays}/${confirmDays} 个交易日）`,
        false,
        'pending'
      ));
    } else if (lastConfirm) {
      const dir = signalDirectionLabel(lastConfirm.from, lastConfirm.target);
      const reason = signalReasonText(def, lastConfirm.from, lastConfirm.target);
      if (lastConfirm.day === i) {
        out.push(chk(
          `信号确认：今日确认「${dir}」信号${reason ? ` · ${reason}` : ''}（连续 ${confirmDays} 个交易日已满）`,
          true,
          'confirmed'
        ));
      } else {
        const confirmedDate = dates && dates[lastConfirm.day] ? dates[lastConfirm.day] : `第 ${lastConfirm.day + 1} 个交易日`;
        out.push(chk(
          `信号确认：已确认「${dir}」信号并维持${reason ? ` · ${reason}` : ''}（连续 ${confirmDays} 个交易日，确认日 ${confirmedDate}）`,
          true,
          'confirmed'
        ));
      }
    } else {
      out.push(chk(
        `信号确认：当前无待确认信号（连续 ${confirmDays} 个交易日规则，当前维持${holdingLabel(committed)}）`,
        false,
        'idle'
      ));
    }
  }
  if (weekly) {
    out.push(chk(
      `周频决策：${decision ? '今日为决策日，收盘确认' : '等待本周五收盘确认'}`,
      decision
    ));
  }
  if (!def.leveraged && p.baseFloor != null) {
    out.push(chk(
      `多头保护底仓：MA${p.bullGuardMa || 200} 上方最低保留 ${Math.round(p.baseFloor * 100)}%（当前仓位 ${Math.round((w[i] || 0) * 100)}%）`,
      aboveMa200 && (w[i] || 0) >= p.baseFloor - 1e-9
    ));
  }
  if (buyCand && buyCand.satisfied) out.push(chk(`买入条件：${buyCand.condText}（已满足）`, true));
  if (sellCand && sellCand.satisfied) out.push(chk(`卖出条件：${sellCand.condText}（已满足）`, true));
  return out;
}

function analyzeSymbol(key, bars) {
  const closes = bars.map((b) => b.close);
  const adj = bars.map((b) => b.adjClose);
  const dates = bars.map((b) => b.date);
  const n = closes.length;
  const ind = computeIndicators(closes);
  const i = n - 1;
  const results = {};
  const aboveMa200 = ind.sma200[i] != null && closes[i] > ind.sma200[i];

  for (const def of STRATEGIES) {
    const sim = simulate(def, closes, dates, ind);
    const live = buildLive(def, {
      ind, closes, dates, i, w: sim.w, dirGate: sim.dirGate, committed: sim.committed,
      pendingTarget: sim.pendingTarget, pendingDays: sim.pendingDays, lastConfirm: sim.lastConfirm,
      aboveMa200, confirmDays: sim.confirmDays, intraday: !!bars[i].synthetic,
    });
    const stats = computeStats(adj, dates, sim.w);
    results[def.id] = { ...stats, live };
  }

  // 买入持有基准（2011 起）
  let startIdx = 0;
  for (let j = 0; j < n; j++) {
    if (dates[j] < PERIOD.START_DATE) startIdx = j;
    else break;
  }
  let bh = 1;
  let bhPeak = 1;
  let bhDD = 0;
  for (let j = startIdx; j < n - 1; j++) {
    if (!(adj[j] > 0) || !(adj[j + 1] > 0)) continue;
    bh *= adj[j + 1] / adj[j];
    if (bh > bhPeak) bhPeak = bh;
    const dd = (bhPeak - bh) / bhPeak;
    if (dd > bhDD) bhDD = dd;
  }
  const prevClose = n >= 2 ? closes[n - 2] : closes[i];
  const chgPct = prevClose > 0 ? r2((closes[i] / prevClose - 1) * 100) : null;
  const rsi9 = ind.rsi9.values[i];
  const rsi14 = ind.rsi14.values[i];
  const rsi1 = ind.rsi1.values[i];
  const bb = ind.boll30;
  const bollPosPct = bb && bb.upper[i] != null && bb.upper[i] > bb.lower[i]
    ? Math.round(clamp(((closes[i] - bb.lower[i]) / (bb.upper[i] - bb.lower[i])) * 100, 0, 100))
    : null;
  const md = ind.macd8_26;
  const benchmark = {
    cumReturnPct: r1((bh - 1) * 100),
    maxDrawdownPct: r1(bhDD * 100),
    lastClose: r2(closes[i]),
    chgPct,
    aboveMa200,
    ma200: r2(ind.sma200[i]),
    ma5: r2(ind.sma5[i]),
    ma20: r2(ind.sma20[i]),
    ma50: r2(ind.sma50[i]),
    ma100: r2(ind.sma100[i]),
    rsi1: r1(rsi1),
    rsi9: r1(rsi9),
    rsi14: r1(rsi14),
    macdHist: md && md.hist[i] != null ? r2(md.hist[i]) : null,
    macdDif: md && md.dif[i] != null ? r2(md.dif[i]) : null,
    macdDea: md && md.dea[i] != null ? r2(md.dea[i]) : null,
    bollPosPct,
  };
  return { results, benchmark, asOf: dates[i], overlayApplied: !!bars[i].synthetic, byId: results };
}

function buildActionSummary(strategies, symbolKey, benchmark) {
  const buyNow = [];
  const sellNow = [];
  const nearBuy = [];
  const nearSell = [];
  const noLevPositions = [];
  const levPositions = [];
  const levLongPositions = [];
  for (const s of strategies) {
    const live = s[symbolKey] && s[symbolKey].live;
    if (!live) continue;
    const item = {
      id: s.id,
      name: s.name,
      group: s.group,
      leveraged: !!s.leveraged,
      allowShort: !!s.allowShort,
      posPct: live.posPct,
      prevPosPct: live.prevPosPct,
      action: live.action,
      zone: live.zone,
      zoneLabel: live.zoneLabel,
      triggerHint: live.triggerHint,
      triggerPrice: live.triggerPrice != null ? live.triggerPrice : live.buyTriggerPrice,
      distPct: live.distPct,
    };
    if (s.leveraged) {
      levPositions.push(live.posPct);
      if (!s.allowShort) levLongPositions.push(live.posPct);
    } else {
      noLevPositions.push(live.posPct);
    }
    if (live.zone === 'BUY') buyNow.push(item);
    else if (live.zone === 'SELL') sellNow.push(item);
    else if (live.zone === 'NEAR_BUY') nearBuy.push(item);
    else if (live.zone === 'NEAR_SELL') nearSell.push(item);
  }
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null);
  const sortNear = (arr) => arr.slice().sort((a, b) => Math.abs(a.distPct == null ? 999 : a.distPct) - Math.abs(b.distPct == null ? 999 : b.distPct));
  const noLevConsensusPct = avg(noLevPositions);
  const levConsensusPct = avg(levPositions);
  const levLongConsensusPct = avg(levLongPositions);
  const symUpper = symbolKey.toUpperCase();
  const bm = benchmark || {};
  const guardText = bm.aboveMa200 == null
    ? 'MA200 多头保护状态未知'
    : (bm.aboveMa200 ? '位于 MA200 上方（多头保护开启）' : '跌破 MA200（多头保护关闭）');
  const inScope = (scope, x) => {
    if (scope === 'nolev') return !x.leveraged;
    if (scope === 'lev_long') return !!x.leveraged && !x.allowShort;
    return true;
  };
  const makeVerdict = (scope, consensusPct, label) => {
    const buys = buyNow.filter((x) => inScope(scope, x));
    const sells = sellNow.filter((x) => inScope(scope, x));
    let text = `${symUpper} ${guardText}，${label}共识仓位 ${consensusPct != null ? `${consensusPct}%` : '—'}`;
    if (scope === 'all' && levConsensusPct != null) text += `（杠杆组参考 ${levConsensusPct}%）`;
    if (buys.length || sells.length) {
      const segs = [];
      if (buys.length) segs.push(`${buys.map((x) => x.id).join('、')} 触发买入/加仓`);
      if (sells.length) segs.push(`${sells.map((x) => x.id).join('、')} 触发卖出/减仓`);
      text += `；今日 ${segs.join('，')}。`;
    } else {
      text += '；今日无新增买卖信号，维持现有仓位。';
    }
    return text;
  };
  const verdictByScope = {
    nolev: makeVerdict('nolev', noLevConsensusPct, '无杠杆策略'),
    lev_long: makeVerdict('lev_long', levLongConsensusPct, '杠杆做多（不做空）策略'),
    all: makeVerdict('all', noLevConsensusPct, '无杠杆策略'),
  };
  return {
    symbol: symUpper,
    noLevConsensusPct,
    levConsensusPct,
    levLongConsensusPct,
    verdictText: verdictByScope.all,
    verdictByScope,
    buyNow,
    sellNow,
    nearBuy: sortNear(nearBuy),
    nearSell: sortNear(nearSell),
  };
}

/* ---------------- 盘中叠加最新价 ---------------- */

function resolveIntradayEquity() {
  try {
    if (!isMarketOpen()) return null;
    const peek = peekVolEquity();
    if (!peek || !peek.equity) return null;
    const today = todayEtDate();
    const out = {};
    for (const meta of UPSTREAM.SYMBOLS) {
      const eq = peek.equity[meta.symbol];
      if (!eq || !Number.isFinite(Number(eq.price)) || Number(eq.price) <= 0) continue;
      const lastBarDate = Number.isFinite(Number(eq.lastBarTime)) ? etDate(Number(eq.lastBarTime)) : null;
      if (lastBarDate !== today) continue;
      out[meta.key] = { price: Number(eq.price), date: today };
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

function withIntradayBar(bars, overlay) {
  const list = bars.slice();
  const last = list[list.length - 1];
  if (!overlay || !overlay.price || !last) return { bars: list, applied: false };
  if (last.date >= overlay.date) return { bars: list, applied: false };
  const ratio = overlay.price / last.close;
  list.push({
    date: overlay.date,
    close: overlay.price,
    adjClose: last.adjClose * ratio,
    synthetic: true,
  });
  return { bars: list, applied: true };
}

/* ---------------- 快照构建与缓存 ---------------- */

function buildSnapshot(barsData, intraday, sources) {
  const enabled = intraday || null;
  const perSymbol = {};
  let asOf = null;
  let intradayApplied = false;
  for (const meta of UPSTREAM.SYMBOLS) {
    const rawBars = normalizeBars(barsData[meta.key]);
    if (rawBars.length < 200) throw new Error(`${meta.symbol} 日线不足（${rawBars.length}）`);
    const ov = enabled && enabled[meta.key] ? enabled[meta.key] : null;
    const merged = withIntradayBar(rawBars, ov);
    const analyzed = analyzeSymbol(meta.key, merged.bars);
    perSymbol[meta.key] = analyzed;
    if (merged.applied) intradayApplied = true;
    if (!asOf || analyzed.asOf > asOf) asOf = analyzed.asOf;
  }

  const strategies = STRATEGIES.map((def) => ({
    id: def.id,
    group: def.group,
    name: def.name,
    criterion: def.criterion,
    leveraged: def.leveraged,
    allowShort: def.allowShort,
    recommended: def.recommended,
    paramsSummary: def.paramsSummary,
    rules: def.rules,
    qqq: perSymbol.qqq.results[def.id],
    spy: perSymbol.spy.results[def.id],
  }));

  const benchmarks = { qqq: perSymbol.qqq.benchmark, spy: perSymbol.spy.benchmark };
  const actionSummary = {
    qqq: buildActionSummary(strategies, 'qqq', benchmarks.qqq),
    spy: buildActionSummary(strategies, 'spy', benchmarks.spy),
  };

  const snapshot = {
    available: true,
    asOf: asOf || new Date().toISOString().slice(0, 10),
    updatedAt: new Date().toISOString(),
    stale: false,
    intradayApplied,
    period: {
      startYear: PERIOD.START_YEAR,
      endYear: PERIOD.END_YEAR,
      years: PERIOD.YEARS,
      trainRange: PERIOD.TRAIN_RANGE,
      oosStart: PERIOD.OOS_START,
    },
    benchmarks,
    actionSummary,
    groups: GROUPS,
    strategies,
    sources: sources || {},
  };
  return snapshot;
}

function readBarsDisk() {
  try {
    const row = db.kvGet(CACHE.BARS_KEY);
    const val = row && row.value;
    if (!val || !val.bars) return null;
    const at = Number(row.updatedAt) || Date.parse(val.updatedAt) || 0;
    return { bars: val.bars, sources: val.sources || {}, stale: !!val.stale, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeBarsDisk(bars, sources, stale) {
  try {
    db.kvSet(CACHE.BARS_KEY, { bars, sources, stale, updatedAt: new Date().toISOString() });
  } catch { /* ignore */ }
}

async function loadBars({ force = false } = {}) {
  const disk = readBarsDisk();
  const fresh = disk && Date.now() - disk.at < CACHE.BARS_TTL_MS
    && normalizeBars(disk.bars.qqq).length >= UPSTREAM.MIN_BARS
    && normalizeBars(disk.bars.spy).length >= UPSTREAM.MIN_BARS;
  if (!force && fresh) {
    return { bars: disk.bars, sources: disk.sources, stale: disk.stale, errors: [], fromCache: true };
  }
  try {
    const fetched = await fetchAllBars(disk ? disk.bars : null);
    writeBarsDisk(fetched.bars, fetched.sources, fetched.stale);
    return fetched;
  } catch (e) {
    if (disk && normalizeBars(disk.bars.qqq).length >= 200 && normalizeBars(disk.bars.spy).length >= 200) {
      return {
        bars: disk.bars, sources: disk.sources, stale: true,
        errors: [`多策略日线: ${shortErr(e)}（沿用上次缓存）`], fromCache: true,
      };
    }
    throw e;
  }
}

function readSnapDisk() {
  try {
    const row = db.kvGet(CACHE.SNAP_KEY);
    const val = row && row.value;
    if (!val || !val.snapshot || !Array.isArray(val.snapshot.strategies)) return null;
    const at = Number(row.updatedAt) || Date.parse(val.snapshot.updatedAt) || 0;
    return { snapshot: val.snapshot, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeSnapDisk(snapshot) {
  try { db.kvSet(CACHE.SNAP_KEY, { snapshot }); } catch { /* ignore */ }
}

const cache = new MemCache('strategy-lab', {
  ttl: CACHE.SNAP_TTL_MS,
  loader: async ({ force }) => {
    const disk = readSnapDisk();
    if (!force && disk && Date.now() - disk.at < CACHE.SNAP_TTL_MS) {
      return disk.snapshot;
    }
    try {
      const barsData = await loadBars();
      const intraday = resolveIntradayEquity();
      const snapshot = buildSnapshot(barsData.bars, intraday, barsData.sources);
      if (barsData.stale) snapshot.stale = true;
      if (barsData.errors && barsData.errors.length) snapshot.errors = barsData.errors.slice();
      writeSnapDisk(snapshot);
      return snapshot;
    } catch (e) {
      if (disk && disk.snapshot) {
        return {
          ...disk.snapshot,
          stale: true,
          errors: [...(disk.snapshot.errors || []), `策略回测实验室: ${shortErr(e)}（沿用上次缓存）`],
        };
      }
      throw e;
    }
  },
});

function warmupStrategyLab() {
  if (cache.has()) return true;
  const disk = readSnapDisk();
  if (!disk || !disk.snapshot) return false;
  cache.value = disk.snapshot;
  cache.at = disk.at || Date.parse(disk.snapshot.updatedAt) || 0;
  return true;
}

async function getStrategyLab({ force = false } = {}) {
  if (!force) {
    if (!cache.has()) warmupStrategyLab();
    if (cache.has()) {
      const expired = Date.now() - cache.at >= CACHE.SNAP_TTL_MS;
      if (expired) cache.get({ force: false }).catch(() => {});
      return { ...cache.value, cached: true, stale: expired || !!cache.value.stale };
    }
  }
  const value = await cache.get({ force });
  return { ...value, cached: false, stale: !!value.stale };
}

module.exports = {
  getStrategyLab,
  warmupStrategyLab,
  buildSnapshot,
  analyzeSymbol,
  computeIndicators,
  solveRsiTriggerPrice,
  solveMaCrossPrice,
  solveMacdCrossPrice,
  simulate,
  computeStats,
  buildLive,
  buildActionSummary,
  isWeekDecision,
  normalizeBars,
  KV_KEY: CACHE.SNAP_KEY,
  BARS_KEY: CACHE.BARS_KEY,
  TTL_MS: CACHE.SNAP_TTL_MS,
  BARS_TTL_MS: CACHE.BARS_TTL_MS,
};
