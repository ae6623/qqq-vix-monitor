'use strict';

/**
 * AI 大脑共享数学、格式化与时间序列统计工具（单一来源）
 * 供 indicator-brain / cio-desk / quant-radar 及其子模块统一复用，杜绝重复实现。
 */

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function r1(v) { return Number.isFinite(Number(v)) ? Math.round(Number(v) * 10) / 10 : null; }
function r2(v) { return Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : null; }
function r3(v) { return Number.isFinite(Number(v)) ? Math.round(Number(v) * 1000) / 1000 : null; }

function fmtPct(v, digits = 1) {
  const n = num(v);
  if (n === null) return '--';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

function fmtSigned(v, suffix = '', digits = 1) {
  const n = num(v);
  if (n === null) return '--';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}${suffix}`;
}

function findByKey(arr, key) {
  return Array.isArray(arr) ? arr.find((x) => x && x.key === key) || null : null;
}

function parseFirstNum(str) {
  if (typeof str !== 'string') return num(str);
  const m = str.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? num(m[0]) : null;
}

function nodeStatusFromCond(cond) {
  if (!cond) return 'missing';
  if (cond.status === 'hit') return 'hit';
  if (cond.status === 'warn') return 'warn';
  if (cond.status === 'missing' || cond.status === 'unconfigured') return 'missing';
  return 'ok';
}

/* ==================== 时间序列与统计学基础算子 ==================== */

function returnsMap(bars) {
  const m = new Map();
  if (!Array.isArray(bars) || bars.length < 2) return m;
  for (let i = 1; i < bars.length; i++) {
    const prev = Number(bars[i - 1]?.close);
    const cur = Number(bars[i]?.close);
    const d = bars[i]?.date;
    if (d && Number.isFinite(prev) && prev > 0 && Number.isFinite(cur) && cur > 0) {
      m.set(d, cur / prev - 1);
    }
  }
  return m;
}

function closeMap(bars) {
  const m = new Map();
  if (!Array.isArray(bars)) return m;
  for (const b of bars) {
    const c = Number(b?.close);
    if (b?.date && Number.isFinite(c) && c > 0) m.set(b.date, c);
  }
  return m;
}

function pearson(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 8) return null;
  let sx = 0, sy = 0;
  for (let i = 0; i < n; i++) { sx += xs[i]; sy += ys[i]; }
  const mx = sx / n;
  const my = sy / n;
  let numerator = 0, dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const ax = xs[i] - mx;
    const ay = ys[i] - my;
    numerator += ax * ay;
    dx += ax * ax;
    dy += ay * ay;
  }
  if (dx <= 1e-12 || dy <= 1e-12) return null;
  return numerator / Math.sqrt(dx * dy);
}

function alignedPairReturns(retA, retB, window) {
  const dates = [];
  for (const d of retA.keys()) {
    if (retB.has(d)) dates.push(d);
  }
  dates.sort();
  const slice = dates.slice(-window);
  return {
    xs: slice.map((d) => retA.get(d)),
    ys: slice.map((d) => retB.get(d)),
    dates: slice,
  };
}

function stdev(arr) {
  if (!arr || arr.length < 2) return null;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  const v = arr.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (arr.length - 1);
  return Math.sqrt(v);
}

function realizedVolPct(bars, window) {
  if (!Array.isArray(bars) || bars.length < window + 1) return null;
  const slice = bars.slice(-(window + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    const p = Number(slice[i - 1].close);
    const c = Number(slice[i].close);
    if (p > 0 && c > 0) rets.push(Math.log(c / p));
  }
  const sd = stdev(rets);
  return sd !== null ? sd * Math.sqrt(252) * 100 : null;
}

function pctChange(bars, window) {
  if (!Array.isArray(bars) || bars.length < window + 1) return null;
  const a = Number(bars[bars.length - 1 - window]?.close);
  const b = Number(bars[bars.length - 1]?.close);
  if (!(a > 0) || !(b > 0)) return null;
  return (b / a - 1) * 100;
}

function ratioSeries(barsA, barsB, limit = 260) {
  const mapA = closeMap(barsA);
  const mapB = closeMap(barsB);
  const dates = [];
  for (const d of mapA.keys()) {
    if (mapB.has(d)) dates.push(d);
  }
  dates.sort();
  return dates.slice(-limit).map((d) => ({ date: d, close: mapA.get(d) / mapB.get(d) }));
}

function zScore252(series) {
  if (!Array.isArray(series) || series.length < 30) return null;
  const vals = series.slice(-252).map((x) => Number(x.close)).filter(Number.isFinite);
  if (vals.length < 30) return null;
  const last = vals[vals.length - 1];
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = stdev(vals);
  if (!sd || sd < 1e-12) return 0;
  return (last - mean) / sd;
}

module.exports = {
  num, clamp, r1, r2, r3, fmtPct, fmtSigned, findByKey, parseFirstNum, nodeStatusFromCond,
  returnsMap, closeMap, pearson, alignedPairReturns, stdev, realizedVolPct, pctChange, ratioSeries, zScore252,
};
