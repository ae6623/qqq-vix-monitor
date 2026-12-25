'use strict';

/**
 * 全站唯一纯量化基础指标库（单一事实来源，无 IO / 无副作用）。
 * 统一全站技术与统计指标口径：
 * - RSI 统一采用 Wilder 平滑（严禁简单均值 Cutler RSI）；
 * - ATR 统一采用 Wilder 平滑；
 * - 年化波动率统一采用对数收益率 + 无偏样本标准差 (N-1) × sqrt(252)；
 * - 布林带、EMA、KDJ、Pearson、分位数、Z-Score 与触发价解析反解均收敛于此。
 */

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function round(n, d = 2) {
  if (n == null || !Number.isFinite(Number(n))) return null;
  const p = Math.pow(10, d);
  const r = Math.round(Number(n) * p) / p;
  return Object.is(r, -0) ? 0 : r;
}

const r1 = (n) => round(n, 1);
const r2 = (n) => round(n, 2);
const r3 = (n) => round(n, 3);
const r4 = (n) => round(n, 4);

function sma(values, period) {
  const n = Array.isArray(values) ? values.length : 0;
  const out = new Array(n).fill(null);
  const p = Math.max(1, Math.round(Number(period) || 1));
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += Number(values[i]);
    if (i >= p) sum -= Number(values[i - p]);
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

/**
 * 标准 EMA（默认跳过前 period-1 输出，支持 opts.seedMode='first'|'sma' 与 opts.full=true）
 */
function ema(values, period, opts = {}) {
  const n = Array.isArray(values) ? values.length : 0;
  const p = Math.max(1, Math.round(Number(period) || 1));
  const out = new Array(n).fill(null);
  const k = 2 / (p + 1);
  const full = !!opts.full;
  const seedMode = opts.seedMode || 'first';

  if (seedMode === 'sma') {
    let sum = 0;
    let count = 0;
    let prev = null;
    for (let i = 0; i < n; i++) {
      const v = Number(values[i]);
      if (!Number.isFinite(v)) { out[i] = prev; continue; }
      if (prev == null) {
        sum += v;
        count += 1;
        if (count === p) {
          prev = sum / p;
          out[i] = prev;
        } else if (full) {
          out[i] = sum / count;
        }
      } else {
        prev = v * k + prev * (1 - k);
        out[i] = prev;
      }
    }
    return out;
  }

  let prev = null;
  for (let i = 0; i < n; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) { out[i] = prev; continue; }
    prev = prev == null ? v : v * k + prev * (1 - k);
    if (full || i >= p - 1) out[i] = prev;
  }
  return out;
}

/**
 * 标准 Wilder RSI（返回 { values, avgG, avgL }，保留递推均值以便解析反解次日触发价）
 */
function rsiWilder(closes, period = 14) {
  const n = Array.isArray(closes) ? closes.length : 0;
  const p = Math.max(1, Math.round(Number(period) || 14));
  const values = new Array(n).fill(null);
  const avgG = new Array(n).fill(null);
  const avgL = new Array(n).fill(null);
  if (n <= p) return { values, avgG, avgL };
  let gSum = 0;
  let lSum = 0;
  for (let i = 1; i < n; i++) {
    const diff = Number(closes[i]) - Number(closes[i - 1]);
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

function rsiWilderLatest(closes, period = 14) {
  const res = rsiWilder(closes, period);
  return res.values.length ? res.values[res.values.length - 1] : null;
}

/** 标准 Wilder ATR（输入 { high, low, close } 或 { h, l, c } 数组） */
function atrWilder(bars, period = 14) {
  const n = Array.isArray(bars) ? bars.length : 0;
  const p = Math.max(1, Math.round(Number(period) || 14));
  const tr = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const h = Number(b.high != null ? b.high : b.h);
    const l = Number(b.low != null ? b.low : b.l);
    if (i === 0) {
      tr[i] = h - l;
    } else {
      const pc = Number(bars[i - 1].close != null ? bars[i - 1].close : bars[i - 1].c);
      tr[i] = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
    }
  }
  const atr = new Array(n).fill(null);
  if (n < p) return atr;
  let sum = 0;
  for (let i = 0; i < p; i++) sum += tr[i];
  atr[p - 1] = sum / p;
  for (let i = p; i < n; i++) {
    atr[i] = (atr[i - 1] * (p - 1) + tr[i]) / p;
  }
  return atr;
}

function bollinger(closes, period = 20, mult = 2.0, opts = {}) {
  const n = Array.isArray(closes) ? closes.length : 0;
  const p = Math.max(2, Math.round(Number(period) || 20));
  const mid = sma(closes, p);
  const upper = new Array(n).fill(null);
  const lower = new Array(n).fill(null);
  const std = new Array(n).fill(null);
  const denom = opts.population ? p : (p - 1);
  for (let i = p - 1; i < n; i++) {
    let v = 0;
    for (let j = i - p + 1; j <= i; j++) {
      const d = Number(closes[j]) - mid[i];
      v += d * d;
    }
    const sd = Math.sqrt(v / denom);
    std[i] = sd;
    upper[i] = mid[i] + mult * sd;
    lower[i] = mid[i] - mult * sd;
  }
  return { mid, upper, lower, std };
}

function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast);
  const es = ema(closes, slow);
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

/** O(N) 滚动年化对数收益率波动率（无偏 N-1，默认返回小数如 0.22；pct=true 返回百分数如 22.0） */
function rollingLogVolAnn(closes, window = 20, opts = {}) {
  const n = Array.isArray(closes) ? closes.length : 0;
  const w = Math.max(2, Math.round(Number(window) || 20));
  const scale = opts.pct ? 100 : 1;
  const out = new Array(n).fill(null);
  const rets = new Array(n).fill(0);
  for (let i = 1; i < n; i++) {
    const prev = Number(closes[i - 1]);
    const cur = Number(closes[i]);
    rets[i] = prev > 0 && cur > 0 ? Math.log(cur / prev) : 0;
  }
  let sum = 0;
  let sumSq = 0;
  for (let i = 1; i < n; i++) {
    const r = rets[i];
    sum += r;
    sumSq += r * r;
    if (i > w) {
      const old = rets[i - w];
      sum -= old;
      sumSq -= old * old;
    }
    if (i >= w) {
      const variance = Math.max(0, (sumSq - (sum * sum) / w) / (w - 1));
      out[i] = Math.sqrt(variance * 252) * scale;
    }
  }
  return out;
}

function pearson(x, y) {
  const n = Math.min(Array.isArray(x) ? x.length : 0, Array.isArray(y) ? y.length : 0);
  if (n < 2) return null;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < n; i++) { sx += x[i]; sy += y[i]; }
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let dx2 = 0;
  let dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx;
    const dy = y[i] - my;
    num += dx * dy;
    dx2 += dx * dx;
    dy2 += dy * dy;
  }
  return dx2 > 0 && dy2 > 0 ? num / Math.sqrt(dx2 * dy2) : null;
}

function percentileRank(arr, val) {
  if (!Array.isArray(arr) || !arr.length || !Number.isFinite(Number(val))) return null;
  const v = Number(val);
  let le = 0;
  let total = 0;
  for (const x of arr) {
    const nx = Number(x);
    if (!Number.isFinite(nx)) continue;
    total += 1;
    if (nx <= v) le += 1;
  }
  return total > 0 ? (le / total) * 100 : null;
}

function sampleMeanStd(arr) {
  const vals = (Array.isArray(arr) ? arr : []).map(Number).filter(Number.isFinite);
  if (!vals.length) return { mean: null, std: null, n: 0 };
  const mean = vals.reduce((s, x) => s + x, 0) / vals.length;
  if (vals.length < 2) return { mean, std: 0, n: vals.length };
  const variance = vals.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (vals.length - 1);
  return { mean, std: Math.sqrt(variance), n: vals.length };
}

function zScore(val, arr) {
  const { mean, std, n } = sampleMeanStd(arr);
  if (n < 2 || !Number.isFinite(Number(val)) || !(std > 1e-12)) return null;
  return (Number(val) - mean) / std;
}

/** 解析反解次日收盘价使 Wilder RSI(period) 精确命中 targetRsi */
function solveRsiTriggerPrice(prevClose, prevAvgG, prevAvgL, period, targetRsi) {
  if (!Number.isFinite(prevClose) || prevAvgG == null || prevAvgL == null) return null;
  if (period < 2 || targetRsi <= 1 || targetRsi >= 99) return null;
  const targetRs = targetRsi / (100 - targetRsi);
  const curRs = prevAvgL === 0 ? Infinity : prevAvgG / prevAvgL;
  if (curRs < targetRs) {
    const gain = (targetRs * prevAvgL - prevAvgG) * (period - 1);
    return r2(prevClose + Math.max(0, gain));
  }
  const loss = (prevAvgG / targetRs - prevAvgL) * (period - 1);
  return r2(Math.max(0.01, prevClose - Math.max(0, loss)));
}

/** 解析反解次日收盘价使 MA(fast) 与 MA(slow) 相交 */
function solveMaCrossPrice(closes, i, fast, slow) {
  if (fast === slow || i < Math.max(fast, slow) - 1) return null;
  let sFast = 0;
  for (let j = i - (fast - 1) + 1; j <= i; j++) sFast += closes[j];
  let sSlow = 0;
  for (let j = i - (slow - 1) + 1; j <= i; j++) sSlow += closes[j];
  const x = (fast * sSlow - slow * sFast) / (slow - fast);
  return Number.isFinite(x) && x > 0 ? r2(x) : null;
}

/** 解析反解次日收盘价使 MACD DIF 与 DEA 相交 */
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

module.exports = {
  clamp,
  round,
  r1,
  r2,
  r3,
  r4,
  sma,
  ema,
  rsiWilder,
  rsiWilderLatest,
  atrWilder,
  bollinger,
  macd,
  rollingLogVolAnn,
  pearson,
  percentileRank,
  sampleMeanStd,
  zScore,
  solveRsiTriggerPrice,
  solveMaCrossPrice,
  solveMacdCrossPrice,
};
