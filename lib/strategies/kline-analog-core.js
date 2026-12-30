'use strict';

/**
 * 相似 K 线形态匹配、关键点位（压力/0.618/支撑/量度/失效）与 15m 预测 K 线纯算法核心（无 IO）。
 * 强制复用 lib/strategies/indicators.js 已有纯量化基础函数，禁止重复实现。
 */

const CFG = require('./kline-analog.config');
const {
  clamp, round, r1, r2, r3, r4,
  sma, atrWilder, rsiWilder, pearson, sampleMeanStd,
} = require('./indicators');
const { extractSpectralVector } = require('./spectral-features');

const EPS = 1e-9;

function cosineSim(a, b) {
  const n = Math.min(a.length, b.length);
  if (n < 1) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na > EPS && nb > EPS ? dot / Math.sqrt(na * nb) : 0;
}

/** 减去窗口内 OLS 线性趋势后的去趋势残差序列 */
function detrend(arr) {
  const n = arr.length;
  if (n < 3) return arr.slice();
  const xm = (n - 1) / 2;
  let ym = 0;
  for (let i = 0; i < n; i++) ym += arr[i];
  ym /= n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = i - xm;
    num += dx * (arr[i] - ym);
    den += dx * dx;
  }
  const slope = den > EPS ? num / den : 0;
  const intercept = ym - slope * xm;
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = arr[i] - (intercept + slope * i);
  return out;
}

function medianOf(arr) {
  if (!arr || !arr.length) return null;
  const s = arr.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
}

function weightedQuantile(values, weights, q) {
  if (!values.length) return 0;
  const pairs = [];
  let wSum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    const w = Number(weights[i]);
    if (!Number.isFinite(v) || !(w > 0)) continue;
    pairs.push([v, w]);
    wSum += w;
  }
  if (!pairs.length || !(wSum > 0)) return 0;
  pairs.sort((a, b) => a[0] - b[0]);
  if (pairs.length === 1) return pairs[0][0];
  const target = clamp(q, 0, 1) * wSum;
  let cum = 0;
  for (let i = 0; i < pairs.length; i++) {
    const prevCum = cum;
    cum += pairs[i][1];
    if (cum >= target) {
      if (i === 0) return pairs[0][0];
      const frac = (target - prevCum) / Math.max(pairs[i][1], EPS);
      return pairs[i - 1][0] + (pairs[i][0] - pairs[i - 1][0]) * clamp(frac, 0, 1);
    }
  }
  return pairs[pairs.length - 1][0];
}

function weightedMean(values, weights) {
  let num = 0;
  let den = 0;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    const w = Number(weights[i]);
    if (!Number.isFinite(v) || !(w > 0)) continue;
    num += v * w;
    den += w;
  }
  return den > 0 ? num / den : null;
}

function normalizeBar(b) {
  if (!b) return null;
  const date = String(b.date || b.trade_date || b.d || '').trim();
  const close = Number(b.close ?? b.c ?? b.v);
  if (!date || !Number.isFinite(close) || close <= 0) return null;
  const openRaw = Number(b.open ?? b.o);
  const highRaw = Number(b.high ?? b.h);
  const lowRaw = Number(b.low ?? b.l);
  const open = Number.isFinite(openRaw) && openRaw > 0 ? openRaw : close;
  const high = Number.isFinite(highRaw) && highRaw > 0 ? Math.max(highRaw, open, close) : Math.max(open, close);
  const low = Number.isFinite(lowRaw) && lowRaw > 0 ? Math.min(lowRaw, open, close) : Math.min(open, close);
  const volRaw = b.volume ?? b.vol;
  const volume = volRaw != null && Number.isFinite(Number(volRaw)) && Number(volRaw) >= 0 ? Number(volRaw) : null;
  return { date, open, high, low, close, volume };
}

function normalizeBars(rawBars) {
  const arr = Array.isArray(rawBars) ? rawBars : [];
  const byDate = new Map();
  for (const r of arr) {
    const nb = normalizeBar(r);
    if (nb) byDate.set(nb.date, nb);
  }
  return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/* ==================== 1. 形态识别（ATR ZigZag + Theil-Sen 包络 + 触点/包含率门禁） ==================== */

function extractPivots(bars, atrArr, opts = {}) {
  const n = bars.length;
  if (n < 5) return [];
  const is15m = opts.freq === '15m';
  const mult = is15m ? CFG.pattern.zigzagAtrMult15m : CFG.pattern.zigzagAtrMult;
  const minPct = (is15m ? CFG.pattern.zigzagMinPct15m : CFG.pattern.zigzagMinPct) / 100;
  const pivots = [];
  let dir = 0; // 1 = up seeking high, -1 = down seeking low
  let extIdx = 0;
  let extHigh = bars[0].high;
  let extLow = bars[0].low;
  let highIdx = 0;
  let lowIdx = 0;

  for (let i = 1; i < n; i++) {
    const b = bars[i];
    const atr = atrArr[i] != null && atrArr[i] > 0 ? atrArr[i] : b.close * 0.015;
    const rev = Math.max(mult * atr / b.close, minPct);

    if (dir === 0) {
      if (b.high > extHigh) { extHigh = b.high; highIdx = i; }
      if (b.low < extLow) { extLow = b.low; lowIdx = i; }
      if ((extHigh - b.low) / Math.max(extHigh, EPS) >= rev && highIdx <= i) {
        pivots.push({ idx: highIdx, date: bars[highIdx].date, price: extHigh, kind: 'H' });
        dir = -1;
        extLow = b.low;
        extIdx = i;
      } else if ((b.high - extLow) / Math.max(extLow, EPS) >= rev && lowIdx <= i) {
        pivots.push({ idx: lowIdx, date: bars[lowIdx].date, price: extLow, kind: 'L' });
        dir = 1;
        extHigh = b.high;
        extIdx = i;
      }
    } else if (dir === 1) {
      if (b.high >= extHigh) {
        extHigh = b.high;
        extIdx = i;
      } else if ((extHigh - b.low) / Math.max(extHigh, EPS) >= rev) {
        pivots.push({ idx: extIdx, date: bars[extIdx].date, price: extHigh, kind: 'H' });
        dir = -1;
        extLow = b.low;
        extIdx = i;
      }
    } else {
      if (b.low <= extLow) {
        extLow = b.low;
        extIdx = i;
      } else if ((b.high - extLow) / Math.max(extLow, EPS) >= rev) {
        pivots.push({ idx: extIdx, date: bars[extIdx].date, price: extLow, kind: 'L' });
        dir = 1;
        extHigh = b.high;
        extIdx = i;
      }
    }
  }
  // 保留末段未确认极点（仅作为历史最新极值参考，不编造未来）
  if (dir === 1 && (!pivots.length || pivots[pivots.length - 1].idx !== extIdx)) {
    pivots.push({ idx: extIdx, date: bars[extIdx].date, price: extHigh, kind: 'H', unconfirmed: true });
  } else if (dir === -1 && (!pivots.length || pivots[pivots.length - 1].idx !== extIdx)) {
    pivots.push({ idx: extIdx, date: bars[extIdx].date, price: extLow, kind: 'L', unconfirmed: true });
  }
  return pivots;
}

function fitTheilSen(points) {
  const m = points.length;
  if (m < 2) return null;
  const slopes = [];
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      const dx = points[j].idx - points[i].idx;
      if (dx !== 0) slopes.push((points[j].price - points[i].price) / dx);
    }
  }
  if (!slopes.length) return null;
  const a = medianOf(slopes);
  const intercepts = points.map((p) => p.price - a * p.idx);
  const b = medianOf(intercepts);
  return { a, b, at: (idx) => a * idx + b };
}

/** 识别经典反转形态：头肩底 / 头肩顶 / 双底(W底) / 双顶(M头) */
function detectReversalPattern(bars, atrArr, opts = {}) {
  const n = bars.length;
  const is15m = opts.freq === '15m';
  const lookback = Math.min(n, is15m ? 85 : 85);
  if (lookback < 25) return null;
  const dec = opts.decimals ?? 2;
  const fmt = (v) => round(v, dec);
  const scanStart = n - lookback;
  const slice = bars.slice(scanStart);
  const sliceAtr = atrArr.slice(scanStart);

  // 用稍粗粒度 ZigZag（2.2×ATR）抽取主波段拐点，自动过滤 2-3 日小毛刺
  const coarsePivots = (() => {
    const mult = is15m ? 2.1 : 2.2;
    const minPct = is15m ? 0.006 : 0.032;
    const out = [];
    let dir = 0;
    let extIdx = 0;
    let extHigh = slice[0].high;
    let extLow = slice[0].low;
    let hiIdx = 0;
    let loIdx = 0;
    for (let i = 1; i < slice.length; i++) {
      const b = slice[i];
      const atr = sliceAtr[i] > 0 ? sliceAtr[i] : b.close * 0.015;
      const rev = Math.max((mult * atr) / b.close, minPct);
      if (dir === 0) {
        if (b.high > extHigh) { extHigh = b.high; hiIdx = i; }
        if (b.low < extLow) { extLow = b.low; loIdx = i; }
        if ((extHigh - b.low) / Math.max(extHigh, EPS) >= rev) {
          out.push({ idx: scanStart + hiIdx, date: slice[hiIdx].date, price: extHigh, kind: 'H' });
          dir = -1; extLow = b.low; extIdx = i;
        } else if ((b.high - extLow) / Math.max(extLow, EPS) >= rev) {
          out.push({ idx: scanStart + loIdx, date: slice[loIdx].date, price: extLow, kind: 'L' });
          dir = 1; extHigh = b.high; extIdx = i;
        }
      } else if (dir === 1) {
        if (b.high >= extHigh) { extHigh = b.high; extIdx = i; }
        else if ((extHigh - b.low) / Math.max(extHigh, EPS) >= rev) {
          out.push({ idx: scanStart + extIdx, date: slice[extIdx].date, price: extHigh, kind: 'H' });
          dir = -1; extLow = b.low; extIdx = i;
        }
      } else {
        if (b.low <= extLow) { extLow = b.low; extIdx = i; }
        else if ((b.high - extLow) / Math.max(extLow, EPS) >= rev) {
          out.push({ idx: scanStart + extIdx, date: slice[extIdx].date, price: extLow, kind: 'L' });
          dir = 1; extHigh = b.high; extIdx = i;
        }
      }
    }
    if (dir === 1 && (!out.length || out[out.length - 1].idx !== scanStart + extIdx)) {
      out.push({ idx: scanStart + extIdx, date: slice[extIdx].date, price: extHigh, kind: 'H', unconfirmed: true });
    } else if (dir === -1 && (!out.length || out[out.length - 1].idx !== scanStart + extIdx)) {
      out.push({ idx: scanStart + extIdx, date: slice[extIdx].date, price: extLow, kind: 'L', unconfirmed: true });
    }
    // 合并相邻间隔 ≤ 5 根的微小同向双底/双顶噪音（例如头部双针探底），保留更极端的拐点
    const cleaned = [];
    for (const p of out) {
      if (cleaned.length >= 2) {
        const prev = cleaned[cleaned.length - 1];
        const prev2 = cleaned[cleaned.length - 2];
        if (p.kind === prev2.kind && (p.idx - prev2.idx) <= 6) {
          const better = p.kind === 'L' ? (p.price < prev2.price ? p : prev2) : (p.price > prev2.price ? p : prev2);
          cleaned.splice(cleaned.length - 2, 2, better);
          continue;
        }
      }
      cleaned.push(p);
    }
    return cleaned;
  })();

  const endIdx = n - 1;
  const spot = bars[endIdx].close;
  const curAtr = atrArr[endIdx] > 0 ? atrArr[endIdx] : spot * 0.015;
  const curSym = opts.currency === 'CNY' ? '¥' : '$';
  const fp = (v) => `${curSym}${fmt(v)}`;
  const sd = (d) => (d && d.length >= 10 ? d.slice(5) : d);
  const found = [];

  /** 向左寻找真实形态起笔点（严格落在真实 K 线 [low, high] 区间内，且优先贴合颈线切入点） */
  const findLeadAnchor = (p0Idx, neckAt, isBullish, prevPivot) => {
    const floorIdx = Math.max(0, p0Idx - 28);
    for (let k = p0Idx - 1; k >= floorIdx; k--) {
      const b = bars[k];
      const nv = neckAt(k);
      if (isBullish ? (b.high >= nv) : (b.low <= nv)) {
        return { idx: k, date: b.date, price: clamp(nv, b.low, b.high) };
      }
    }
    if (prevPivot && prevPivot.idx >= floorIdx && prevPivot.idx < p0Idx && prevPivot.kind === (isBullish ? 'H' : 'L')) {
      return { idx: prevPivot.idx, date: prevPivot.date, price: prevPivot.price };
    }
    let bestIdx = Math.max(floorIdx, p0Idx - 6);
    let bestP = isBullish ? bars[bestIdx].high : bars[bestIdx].low;
    for (let k = p0Idx - 1; k >= floorIdx; k--) {
      const v = isBullish ? bars[k].high : bars[k].low;
      if (isBullish ? (v > bestP) : (v < bestP)) { bestP = v; bestIdx = k; }
    }
    return { idx: bestIdx, date: bars[bestIdx].date, price: bestP };
  };

  /** 在右肩/右底之后定位首次有效突破颈线的真实交易日（用于锁定突破日量度目标与骨架终点） */
  const findBreakoutBar = (afterIdx, neckAt, isBullish) => {
    const stillValid = isBullish ? (spot > neckAt(endIdx)) : (spot < neckAt(endIdx));
    if (!stillValid) return -1;
    for (let k = afterIdx + 1; k <= endIdx; k++) {
      if (isBullish ? (bars[k].close > neckAt(k)) : (bars[k].close < neckAt(k))) return k;
    }
    return endIdx;
  };

  // 1. 头肩底（Inverse Head & Shoulders）：L1 - H1 - L2(最低) - H2 - L3
  for (let i = coarsePivots.length - 5; i >= 0; i--) {
    const p0 = coarsePivots[i];
    const p1 = coarsePivots[i + 1];
    const p2 = coarsePivots[i + 2];
    const p3 = coarsePivots[i + 3];
    const p4 = coarsePivots[i + 4];
    if (p0.kind !== 'L' || p1.kind !== 'H' || p2.kind !== 'L' || p3.kind !== 'H' || p4.kind !== 'L') continue;
    if (endIdx - p4.idx > 14) continue;
    if (!(p2.price < p0.price && p2.price < p4.price)) continue;
    const slope = (p3.price - p1.price) / Math.max(1, p3.idx - p1.idx);
    const neckAt = (idx) => p1.price + slope * (idx - p1.idx);
    const neckAtHead = neckAt(p2.idx);
    const headDepth = neckAtHead - p2.price;
    if (headDepth < 1.8 * curAtr) continue;
    if (Math.abs(p0.price - p4.price) > 0.65 * headDepth) continue;
    if (p0.price >= neckAt(p0.idx) || p4.price >= neckAt(p4.idx)) continue;

    const neckNow = neckAt(endIdx);
    const breakoutIdx = findBreakoutBar(p4.idx, neckAt, true);
    const status = breakoutIdx >= 0 ? 'breakout_up' : 'forming';
    const statusLabel = status === 'breakout_up' ? '向上突破' : '形成中';
    const lead = findLeadAnchor(p0.idx, neckAt, true, i > 0 ? coarsePivots[i - 1] : null);
    const neckAnchor = breakoutIdx >= 0 ? neckAt(breakoutIdx) : neckNow;
    const measuredUp = fmt(neckAnchor + headDepth);
    const invalidation = fmt(p4.price);
    const endPt = breakoutIdx >= 0
      ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
      : { date: bars[endIdx].date, price: fmt(spot) };
    const patEndDate = breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date;
    const breakoutDate = breakoutIdx >= 0 ? bars[breakoutIdx].date : null;

    found.push({
      type: 'inv_head_shoulders',
      label: '头肩底',
      bias: 'bullish',
      status,
      statusLabel,
      what: '经典底部看涨反转形态：由「左肩 → 更深的头部 → 右肩」三个低点与上方颈线构成，放量突破颈线确认空转多。',
      how: `左肩 ${sd(p0.date)}(${fp(p0.price)}) → 颈峰 ${sd(p1.date)}(${fp(p1.price)}) → 头部 ${sd(p2.date)}(${fp(p2.price)}) → 颈峰 ${sd(p3.date)}(${fp(p3.price)}) → 右肩 ${sd(p4.date)}(${fp(p4.price)})；${breakoutDate ? `于 ${sd(breakoutDate)} 站上颈线 ${fp(neckAnchor)}（向上突破，当前颈线 ${fp(neckNow)}），按突破日锁定目标 ${fp(measuredUp)}` : `现价 ${fp(spot)} 仍在颈线 ${fp(neckNow)} 下方蓄势，理论量度目标 ${fp(measuredUp)}`}，跌破右肩 ${fp(invalidation)} 失效。`,
      startDate: lead.date,
      endDate: patEndDate,
      breakoutDate,
      neckBreakout: breakoutIdx >= 0 ? fmt(neckAnchor) : null,
      upper: null,
      lower: null,
      neckline: [
        { date: lead.date, price: fmt(neckAt(lead.idx)) },
        { date: bars[endIdx].date, price: fmt(neckNow) },
      ],
      necklineNow: fmt(neckNow),
      contour: [
        { date: lead.date, price: fmt(lead.price) },
        { date: p0.date, price: fmt(p0.price) },
        { date: p1.date, price: fmt(p1.price) },
        { date: p2.date, price: fmt(p2.price) },
        { date: p3.date, price: fmt(p3.price) },
        { date: p4.date, price: fmt(p4.price) },
        endPt,
      ],
      pivots: [
        { date: p0.date, price: fmt(p0.price), kind: 'L', tag: '左肩' },
        { date: p2.date, price: fmt(p2.price), kind: 'L', tag: '头部' },
        { date: p4.date, price: fmt(p4.price), kind: 'L', tag: '右肩' },
      ],
      touches: { upper: 2, lower: 3 },
      containPct: 100,
      measuredUp,
      measuredDown: null,
      invalidation,
      invalidationUp: null,
      invalidationDown: invalidation,
      upperNow: fmt(neckNow),
      lowerNow: invalidation,
      projectionTarget: measuredUp,
    });
    break;
  }

  // 2. 头肩顶（Head & Shoulders）：H1 - L1 - H2(最高) - L2 - H3
  for (let i = coarsePivots.length - 5; i >= 0; i--) {
    const p0 = coarsePivots[i];
    const p1 = coarsePivots[i + 1];
    const p2 = coarsePivots[i + 2];
    const p3 = coarsePivots[i + 3];
    const p4 = coarsePivots[i + 4];
    if (p0.kind !== 'H' || p1.kind !== 'L' || p2.kind !== 'H' || p3.kind !== 'L' || p4.kind !== 'H') continue;
    if (endIdx - p4.idx > 14) continue;
    if (!(p2.price > p0.price && p2.price > p4.price)) continue;
    const slope = (p3.price - p1.price) / Math.max(1, p3.idx - p1.idx);
    const neckAt = (idx) => p1.price + slope * (idx - p1.idx);
    const neckAtHead = neckAt(p2.idx);
    const headHeight = p2.price - neckAtHead;
    if (headHeight < 1.8 * curAtr) continue;
    if (Math.abs(p0.price - p4.price) > 0.65 * headHeight) continue;
    if (p0.price <= neckAt(p0.idx) || p4.price <= neckAt(p4.idx)) continue;

    const neckNow = neckAt(endIdx);
    const breakoutIdx = findBreakoutBar(p4.idx, neckAt, false);
    const status = breakoutIdx >= 0 ? 'breakout_down' : 'forming';
    const statusLabel = status === 'breakout_down' ? '向下破位' : '形成中';
    const lead = findLeadAnchor(p0.idx, neckAt, false, i > 0 ? coarsePivots[i - 1] : null);
    const neckAnchor = breakoutIdx >= 0 ? neckAt(breakoutIdx) : neckNow;
    const measuredDown = fmt(Math.max(0.01, neckAnchor - headHeight));
    const invalidation = fmt(p4.price);
    const endPt = breakoutIdx >= 0
      ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
      : { date: bars[endIdx].date, price: fmt(spot) };
    const patEndDate = breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date;
    const breakoutDate = breakoutIdx >= 0 ? bars[breakoutIdx].date : null;

    found.push({
      type: 'head_shoulders',
      label: '头肩顶',
      bias: 'bearish',
      status,
      statusLabel,
      what: '经典顶部看跌反转形态：由「左肩 → 更高的头部 → 右肩」三个高点与下方颈线构成，跌破颈线确认多转空。',
      how: `左肩 ${sd(p0.date)}(${fp(p0.price)}) → 头部 ${sd(p2.date)}(${fp(p2.price)}) → 右肩 ${sd(p4.date)}(${fp(p4.price)})；${breakoutDate ? `于 ${sd(breakoutDate)} 跌破颈线 ${fp(neckAnchor)}（当前颈线 ${fp(neckNow)}），按破位日锁定目标 ${fp(measuredDown)}` : `颈线 ${fp(neckNow)}，下行量度目标 ${fp(measuredDown)}`}，站回右肩 ${fp(invalidation)} 失效。`,
      startDate: lead.date,
      endDate: patEndDate,
      breakoutDate,
      neckBreakout: breakoutIdx >= 0 ? fmt(neckAnchor) : null,
      upper: null,
      lower: null,
      neckline: [
        { date: lead.date, price: fmt(neckAt(lead.idx)) },
        { date: bars[endIdx].date, price: fmt(neckNow) },
      ],
      necklineNow: fmt(neckNow),
      contour: [
        { date: lead.date, price: fmt(lead.price) },
        { date: p0.date, price: fmt(p0.price) },
        { date: p1.date, price: fmt(p1.price) },
        { date: p2.date, price: fmt(p2.price) },
        { date: p3.date, price: fmt(p3.price) },
        { date: p4.date, price: fmt(p4.price) },
        endPt,
      ],
      pivots: [
        { date: p0.date, price: fmt(p0.price), kind: 'H', tag: '左肩' },
        { date: p2.date, price: fmt(p2.price), kind: 'H', tag: '头部' },
        { date: p4.date, price: fmt(p4.price), kind: 'H', tag: '右肩' },
      ],
      touches: { upper: 3, lower: 2 },
      containPct: 100,
      measuredUp: null,
      measuredDown,
      invalidation,
      invalidationUp: invalidation,
      invalidationDown: null,
      upperNow: invalidation,
      lowerNow: fmt(neckNow),
      projectionTarget: measuredDown,
    });
    break;
  }

  // 2b. 三重底（Triple Bottom）与三重顶（Triple Top）：3 个高度相近极值（区别于头肩的头部更深）
  for (let i = coarsePivots.length - 5; i >= 0; i--) {
    const p0 = coarsePivots[i];
    const p1 = coarsePivots[i + 1];
    const p2 = coarsePivots[i + 2];
    const p3 = coarsePivots[i + 3];
    const p4 = coarsePivots[i + 4];
    if (endIdx - p4.idx > 14) continue;
    if (p0.kind === 'L' && p1.kind === 'H' && p2.kind === 'L' && p3.kind === 'H' && p4.kind === 'L') {
      const minL = Math.min(p0.price, p2.price, p4.price);
      const maxL = Math.max(p0.price, p2.price, p4.price);
      const neckNow = Math.max(p1.price, p3.price);
      const depth = neckNow - minL;
      if (depth >= 1.8 * curAtr && (maxL - minL) <= 0.32 * depth && !found.some((x) => x.type === 'inv_head_shoulders')) {
        const neckFn = () => neckNow;
        const breakoutIdx = findBreakoutBar(p4.idx, neckFn, true);
        const status = breakoutIdx >= 0 ? 'breakout_up' : 'forming';
        const lead = findLeadAnchor(p0.idx, neckFn, true, i > 0 ? coarsePivots[i - 1] : null);
        const measuredUp = fmt(neckNow + depth);
        const endPt = breakoutIdx >= 0
          ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
          : { date: bars[endIdx].date, price: fmt(spot) };
        found.push({
          type: 'triple_bottom',
          label: '三重底',
          bias: 'bullish',
          status,
          statusLabel: status === 'breakout_up' ? '向上突破' : '形成中',
          what: 'TradingView 经典三重底看涨反转形态：连续三次下探相近支撑位企稳，突破上方颈线确认强劲底部。',
          how: `三底 ${sd(p0.date)}(${fp(p0.price)}) / ${sd(p2.date)}(${fp(p2.price)}) / ${sd(p4.date)}(${fp(p4.price)})，颈线 ${fp(neckNow)}，量度目标 ${fp(measuredUp)}，跌破 ${fp(minL)} 失效。`,
          startDate: lead.date,
          endDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date,
          breakoutDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : null,
          upper: null,
          lower: null,
          neckline: [{ date: lead.date, price: fmt(neckNow) }, { date: bars[endIdx].date, price: fmt(neckNow) }],
          necklineNow: fmt(neckNow),
          contour: [
            { date: lead.date, price: fmt(lead.price) },
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: p2.date, price: fmt(p2.price) },
            { date: p3.date, price: fmt(p3.price) },
            { date: p4.date, price: fmt(p4.price) },
            endPt,
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'L', tag: '底1' },
            { date: p2.date, price: fmt(p2.price), kind: 'L', tag: '底2' },
            { date: p4.date, price: fmt(p4.price), kind: 'L', tag: '底3' },
          ],
          touches: { upper: 2, lower: 3 },
          containPct: 100,
          measuredUp,
          measuredDown: null,
          invalidation: fmt(minL),
          invalidationUp: null,
          invalidationDown: fmt(minL),
          upperNow: fmt(neckNow),
          lowerNow: fmt(minL),
          projectionTarget: measuredUp,
        });
        break;
      }
    } else if (p0.kind === 'H' && p1.kind === 'L' && p2.kind === 'H' && p3.kind === 'L' && p4.kind === 'H') {
      const minH = Math.min(p0.price, p2.price, p4.price);
      const maxH = Math.max(p0.price, p2.price, p4.price);
      const neckNow = Math.min(p1.price, p3.price);
      const height = maxH - neckNow;
      if (height >= 1.8 * curAtr && (maxH - minH) <= 0.32 * height && !found.some((x) => x.type === 'head_shoulders')) {
        const neckFn = () => neckNow;
        const breakoutIdx = findBreakoutBar(p4.idx, neckFn, false);
        const status = breakoutIdx >= 0 ? 'breakout_down' : 'forming';
        const lead = findLeadAnchor(p0.idx, neckFn, false, i > 0 ? coarsePivots[i - 1] : null);
        const measuredDown = fmt(Math.max(0.01, neckNow - height));
        const endPt = breakoutIdx >= 0
          ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
          : { date: bars[endIdx].date, price: fmt(spot) };
        found.push({
          type: 'triple_top',
          label: '三重顶',
          bias: 'bearish',
          status,
          statusLabel: status === 'breakout_down' ? '向下破位' : '形成中',
          what: 'TradingView 经典三重顶看跌反转形态：三次上攻相近阻力位遇阻回落，跌破下方颈线确认顶部成立。',
          how: `三顶 ${sd(p0.date)}(${fp(p0.price)}) / ${sd(p2.date)}(${fp(p2.price)}) / ${sd(p4.date)}(${fp(p4.price)})，颈线 ${fp(neckNow)}，下行目标 ${fp(measuredDown)}，突破 ${fp(maxH)} 失效。`,
          startDate: lead.date,
          endDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date,
          breakoutDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : null,
          upper: null,
          lower: null,
          neckline: [{ date: lead.date, price: fmt(neckNow) }, { date: bars[endIdx].date, price: fmt(neckNow) }],
          necklineNow: fmt(neckNow),
          contour: [
            { date: lead.date, price: fmt(lead.price) },
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: p2.date, price: fmt(p2.price) },
            { date: p3.date, price: fmt(p3.price) },
            { date: p4.date, price: fmt(p4.price) },
            endPt,
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'H', tag: '顶1' },
            { date: p2.date, price: fmt(p2.price), kind: 'H', tag: '顶2' },
            { date: p4.date, price: fmt(p4.price), kind: 'H', tag: '顶3' },
          ],
          touches: { upper: 3, lower: 2 },
          containPct: 100,
          measuredUp: null,
          measuredDown,
          invalidation: fmt(maxH),
          invalidationUp: fmt(maxH),
          invalidationDown: null,
          upperNow: fmt(maxH),
          lowerNow: fmt(neckNow),
          projectionTarget: measuredDown,
        });
        break;
      }
    }
  }

  // 2c. 杯柄形态（Cup & Handle）与倒杯柄（Inverted Cup & Handle）：左沿+杯底定杯身，向右寻找右杯沿与浅回踩柄部（兼容已突破杯沿场景）
  for (let i = coarsePivots.length - 2; i >= 0; i--) {
    const p0 = coarsePivots[i];     // 左杯沿
    const p1 = coarsePivots[i + 1]; // 杯底 / 拱顶
    if (p1.idx - p0.idx < 5 || endIdx - p1.idx < 7) continue;

    if (p0.kind === 'H' && p1.kind === 'L') {
      const depth0 = p0.price - p1.price;
      if (depth0 < 2.0 * curAtr) continue;
      // 在 p1.idx + 4 .. endIdx - 3 内寻找右杯沿（局部高点且高度接近左沿）
      let rimIdx = -1;
      let rimPrice = -Infinity;
      for (let k = p1.idx + 4; k <= endIdx - 3; k++) {
        const isPeak = bars[k].high >= bars[k - 1].high && bars[k].high >= bars[k + 1].high;
        if (isPeak && Math.abs(bars[k].high - p0.price) <= 0.28 * depth0 && bars[k].high > rimPrice) {
          rimPrice = bars[k].high;
          rimIdx = k;
        }
      }
      if (rimIdx < 0 || rimIdx - p0.idx < 10) continue;
      const rim = Math.max(p0.price, rimPrice);
      const depth = rim - p1.price;
      let hLo = Infinity;
      let hIdx = -1;
      for (let k = rimIdx + 1; k < endIdx; k++) {
        if (bars[k].low < hLo) { hLo = bars[k].low; hIdx = k; }
      }
      if (hIdx <= rimIdx) continue;
      const handlePullback = rimPrice - hLo;
      if (handlePullback > 0.12 * depth && handlePullback <= 0.50 * depth && spot > hLo) {
        const status = spot > rim ? 'breakout_up' : 'forming';
        const measuredUp = fmt(rim + depth);
        found.push({
          type: 'cup_and_handle',
          label: '杯柄形态',
          bias: 'bullish',
          status,
          statusLabel: status === 'breakout_up' ? '向上突破' : '形成中',
          what: 'TradingView / 欧奈尔经典杯柄看涨形态：先构筑 U 型圆弧杯身消化筹码，右沿浅幅回踩形成杯柄，突破杯沿触发主升浪。',
          how: `左沿 ${sd(p0.date)}(${fp(p0.price)}) → 杯底 ${sd(p1.date)}(${fp(p1.price)}) → 右沿 ${sd(bars[rimIdx].date)}(${fp(rimPrice)}) → 柄底 ${sd(bars[hIdx].date)}(${fp(hLo)})；颈线 ${fp(rim)}，目标 ${fp(measuredUp)}，跌破柄底 ${fp(hLo)} 失效。`,
          startDate: p0.date,
          endDate: bars[endIdx].date,
          upper: null,
          lower: null,
          neckline: [{ date: p0.date, price: fmt(rim) }, { date: bars[endIdx].date, price: fmt(rim) }],
          necklineNow: fmt(rim),
          contour: [
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: bars[rimIdx].date, price: fmt(rimPrice) },
            { date: bars[hIdx].date, price: fmt(hLo) },
            { date: bars[endIdx].date, price: fmt(spot) },
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'H', tag: '左沿' },
            { date: p1.date, price: fmt(p1.price), kind: 'L', tag: '杯底' },
            { date: bars[hIdx].date, price: fmt(hLo), kind: 'L', tag: '柄底' },
          ],
          touches: { upper: 2, lower: 2 },
          containPct: 100,
          measuredUp,
          measuredDown: null,
          invalidation: fmt(hLo),
          invalidationUp: null,
          invalidationDown: fmt(hLo),
          upperNow: fmt(rim),
          lowerNow: fmt(hLo),
          projectionTarget: measuredUp,
        });
        break;
      }
    } else if (p0.kind === 'L' && p1.kind === 'H') {
      const height0 = p1.price - p0.price;
      if (height0 < 2.0 * curAtr) continue;
      let rimIdx = -1;
      let rimPrice = Infinity;
      for (let k = p1.idx + 4; k <= endIdx - 3; k++) {
        const isTrough = bars[k].low <= bars[k - 1].low && bars[k].low <= bars[k + 1].low;
        if (isTrough && Math.abs(bars[k].low - p0.price) <= 0.28 * height0 && bars[k].low < rimPrice) {
          rimPrice = bars[k].low;
          rimIdx = k;
        }
      }
      if (rimIdx < 0 || rimIdx - p0.idx < 10) continue;
      const rim = Math.min(p0.price, rimPrice);
      const height = p1.price - rim;
      let hHi = -Infinity;
      let hIdx = -1;
      for (let k = rimIdx + 1; k < endIdx; k++) {
        if (bars[k].high > hHi) { hHi = bars[k].high; hIdx = k; }
      }
      if (hIdx <= rimIdx) continue;
      const handleBounce = hHi - rimPrice;
      if (handleBounce > 0.12 * height && handleBounce <= 0.50 * height && spot < hHi) {
        const status = spot < rim ? 'breakout_down' : 'forming';
        const measuredDown = fmt(Math.max(0.01, rim - height));
        found.push({
          type: 'inv_cup_and_handle',
          label: '倒杯柄形态',
          bias: 'bearish',
          status,
          statusLabel: status === 'breakout_down' ? '向下破位' : '形成中',
          what: 'TradingView 经典倒杯柄看跌形态：圆弧拱顶后右沿浅幅反抽形成倒柄，跌破下沿颈线易引发加速下行。',
          how: `左沿 ${sd(p0.date)}(${fp(p0.price)}) → 拱顶 ${sd(p1.date)}(${fp(p1.price)}) → 右沿 ${sd(bars[rimIdx].date)}(${fp(rimPrice)}) → 柄顶 ${sd(bars[hIdx].date)}(${fp(hHi)})；颈线 ${fp(rim)}，下行目标 ${fp(measuredDown)}，站上柄顶 ${fp(hHi)} 失效。`,
          startDate: p0.date,
          endDate: bars[endIdx].date,
          upper: null,
          lower: null,
          neckline: [{ date: p0.date, price: fmt(rim) }, { date: bars[endIdx].date, price: fmt(rim) }],
          necklineNow: fmt(rim),
          contour: [
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: bars[rimIdx].date, price: fmt(rimPrice) },
            { date: bars[hIdx].date, price: fmt(hHi) },
            { date: bars[endIdx].date, price: fmt(spot) },
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'L', tag: '左沿' },
            { date: p1.date, price: fmt(p1.price), kind: 'H', tag: '拱顶' },
            { date: bars[hIdx].date, price: fmt(hHi), kind: 'H', tag: '柄顶' },
          ],
          touches: { upper: 2, lower: 2 },
          containPct: 100,
          measuredUp: null,
          measuredDown,
          invalidation: fmt(hHi),
          invalidationUp: fmt(hHi),
          invalidationDown: null,
          upperNow: fmt(hHi),
          lowerNow: fmt(rim),
          projectionTarget: measuredDown,
        });
        break;
      }
    }
  }

  // 3. 双底（W 底）与双顶（M 头）
  for (let i = coarsePivots.length - 3; i >= 0; i--) {
    const p0 = coarsePivots[i];
    const p1 = coarsePivots[i + 1];
    const p2 = coarsePivots[i + 2];
    if (endIdx - p2.idx > 14 || p2.idx - p0.idx < 5) continue;
    if (p0.kind === 'L' && p1.kind === 'H' && p2.kind === 'L') {
      const lo = Math.min(p0.price, p2.price);
      const depth = p1.price - lo;
      if (depth >= 1.8 * curAtr && Math.abs(p0.price - p2.price) <= 0.35 * depth) {
        const neckNow = p1.price;
        const neckFn = () => neckNow;
        const breakoutIdx = findBreakoutBar(p2.idx, neckFn, true);
        const status = breakoutIdx >= 0 ? 'breakout_up' : 'forming';
        const lead = findLeadAnchor(p0.idx, neckFn, true, i > 0 ? coarsePivots[i - 1] : null);
        const measuredUp = fmt(neckNow + depth);
        const endPt = breakoutIdx >= 0
          ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
          : { date: bars[endIdx].date, price: fmt(spot) };
        found.push({
          type: 'double_bottom',
          label: '双底 (W底)',
          bias: 'bullish',
          status,
          statusLabel: status === 'breakout_up' ? '向上突破' : '形成中',
          what: '经典 W 底看涨反转形态：两次回踩相近低点未破，突破中间颈线确认止跌回升。',
          how: `左底 ${sd(p0.date)}(${fp(p0.price)}) → 颈线 ${sd(p1.date)}(${fp(p1.price)}) → 右底 ${sd(p2.date)}(${fp(p2.price)})；量度目标 ${fp(measuredUp)}，跌破 ${fp(lo)} 失效。`,
          startDate: lead.date,
          endDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date,
          breakoutDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : null,
          upper: null,
          lower: null,
          neckline: [{ date: lead.date, price: fmt(neckNow) }, { date: bars[endIdx].date, price: fmt(neckNow) }],
          necklineNow: fmt(neckNow),
          contour: [
            { date: lead.date, price: fmt(lead.price) },
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: p2.date, price: fmt(p2.price) },
            endPt,
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'L', tag: '左底' },
            { date: p2.date, price: fmt(p2.price), kind: 'L', tag: '右底' },
          ],
          touches: { upper: 1, lower: 2 },
          containPct: 100,
          measuredUp,
          measuredDown: null,
          invalidation: fmt(lo),
          invalidationUp: null,
          invalidationDown: fmt(lo),
          upperNow: fmt(neckNow),
          lowerNow: fmt(lo),
          projectionTarget: measuredUp,
        });
        break;
      }
    } else if (p0.kind === 'H' && p1.kind === 'L' && p2.kind === 'H') {
      const hi = Math.max(p0.price, p2.price);
      const height = hi - p1.price;
      if (height >= 1.8 * curAtr && Math.abs(p0.price - p2.price) <= 0.35 * height) {
        const neckNow = p1.price;
        const neckFn = () => neckNow;
        const breakoutIdx = findBreakoutBar(p2.idx, neckFn, false);
        const status = breakoutIdx >= 0 ? 'breakout_down' : 'forming';
        const lead = findLeadAnchor(p0.idx, neckFn, false, i > 0 ? coarsePivots[i - 1] : null);
        const measuredDown = fmt(Math.max(0.01, neckNow - height));
        const endPt = breakoutIdx >= 0
          ? { date: bars[breakoutIdx].date, price: fmt(bars[breakoutIdx].close) }
          : { date: bars[endIdx].date, price: fmt(spot) };
        found.push({
          type: 'double_top',
          label: '双顶 (M头)',
          bias: 'bearish',
          status,
          statusLabel: status === 'breakout_down' ? '向下破位' : '形成中',
          what: '经典 M 头看跌反转形态：两次上攻相近高点遇阻回落，跌破中间颈线确认转弱。',
          how: `左顶 ${sd(p0.date)}(${fp(p0.price)}) → 颈线 ${sd(p1.date)}(${fp(p1.price)}) → 右顶 ${sd(p2.date)}(${fp(p2.price)})；下行量度目标 ${fp(measuredDown)}，站上 ${fp(hi)} 失效。`,
          startDate: lead.date,
          endDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : bars[endIdx].date,
          breakoutDate: breakoutIdx >= 0 ? bars[breakoutIdx].date : null,
          upper: null,
          lower: null,
          neckline: [{ date: lead.date, price: fmt(neckNow) }, { date: bars[endIdx].date, price: fmt(neckNow) }],
          necklineNow: fmt(neckNow),
          contour: [
            { date: lead.date, price: fmt(lead.price) },
            { date: p0.date, price: fmt(p0.price) },
            { date: p1.date, price: fmt(p1.price) },
            { date: p2.date, price: fmt(p2.price) },
            endPt,
          ],
          pivots: [
            { date: p0.date, price: fmt(p0.price), kind: 'H', tag: '左顶' },
            { date: p2.date, price: fmt(p2.price), kind: 'H', tag: '右顶' },
          ],
          touches: { upper: 2, lower: 1 },
          containPct: 100,
          measuredUp: null,
          measuredDown,
          invalidation: fmt(hi),
          invalidationUp: fmt(hi),
          invalidationDown: null,
          upperNow: fmt(hi),
          lowerNow: fmt(neckNow),
          projectionTarget: measuredDown,
        });
        break;
      }
    }
  }
  return found;
}

function detectPattern(bars, atrArr, windowLen, opts = {}) {
  const n = bars.length;
  const pCfg = CFG.pattern;
  const dec = opts.decimals ?? 2;
  const fmt = (v) => round(v, dec);
  const emptyRes = (pivots = []) => ({
    type: 'none',
    label: '区间震荡 / 无经典形态',
    status: 'forming',
    statusLabel: '观察中',
    what: '已扫描 TradingView 19 类经典图表形态（头肩底/顶、双/三重顶底、杯柄/倒杯柄、上升/下降楔形、牛/熊旗、看涨/看跌三角旗、三类三角形、扩散喇叭、上升/下降通道与矩形箱体），当前窗口未触发硬性几何门禁，以支撑/0.618/压力与历史相似 K 线情景为主。',
    how: '不强行画伪趋势线，建议参考下方关键点位与右侧虚线置信带。',
    scannedTypes: 19,
    candidates: [],
    startDate: bars[Math.max(0, n - windowLen)]?.date || '',
    endDate: bars[n - 1]?.date || '',
    upper: null,
    lower: null,
    pivots: pivots.slice(-8).map((p) => ({ date: p.date, price: fmt(p.price), kind: p.kind })),
    touches: { upper: 0, lower: 0 },
    containPct: 0,
    measuredUp: null,
    measuredDown: null,
    invalidationUp: null,
    invalidationDown: null,
    invalidation: null,
    bias: 'neutral',
  });

  if (n < Math.max(15, windowLen)) return emptyRes();
  // 扫描反转形态（头肩底 / 头肩顶 / 双底 / 双顶）
  const revList = detectReversalPattern(bars, atrArr, opts);
  const allFound = Array.isArray(revList) ? revList.slice() : [];
  const winStart = Math.max(0, n - windowLen);
  const scanStart = Math.max(0, winStart - pCfg.poleLookback);
  const slice = bars.slice(scanStart);
  const sliceAtr = atrArr.slice(scanStart);
  const pivotsRel = extractPivots(slice, sliceAtr, opts);
  const pivots = pivotsRel.map((p) => ({ ...p, idx: p.idx + scanStart }));

  // 活跃窗口内（可含前导 5 根以保证起笔拐点完整）提取高/低点
  const patFloor = Math.max(scanStart, winStart - 5);
  const winHighs = pivots.filter((p) => p.kind === 'H' && p.idx >= patFloor).slice(-4);
  const winLows = pivots.filter((p) => p.kind === 'L' && p.idx >= patFloor).slice(-4);
  const pickBest = (geoPat) => {
    if (geoPat && geoPat.type !== 'none') allFound.push(geoPat);
    if (!allFound.length) return emptyRes(pivots);
    const typeRank = {
      inv_head_shoulders: 50, head_shoulders: 50,
      cup_and_handle: 42, inv_cup_and_handle: 42,
      triple_bottom: 38, triple_top: 38,
      double_bottom: 28, double_top: 28,
      rising_wedge: 24, falling_wedge: 24, bull_pennant: 24, bear_pennant: 24, bull_flag: 24, bear_flag: 24,
      triangle_asc: 18, triangle_desc: 18, triangle_sym: 16, broadening_triangle: 16,
      channel_up: 14, channel_down: 14, box: 12,
    };
    const scoreOf = (p) => {
      const stW = (p.status === 'breakout_up' || p.status === 'breakout_down') ? 100
        : (p.status === 'apex_near' ? 30 : 0);
      return stW + (typeRank[p.type] || 10);
    };
    allFound.sort((a, b) => scoreOf(b) - scoreOf(a));
    const primary = allFound[0];
    // 冲突裁剪：主形态确定多空方向后，剔除反向冲突形态与被主形态包含的同类子形态，避免同屏自相矛盾
    const subsumed = {
      inv_head_shoulders: new Set(['triple_bottom', 'double_bottom']),
      head_shoulders: new Set(['triple_top', 'double_top']),
      triple_bottom: new Set(['double_bottom']),
      triple_top: new Set(['double_top']),
    };
    const dropSet = subsumed[primary.type] || new Set();
    const compatible = allFound.filter((p, idx) => {
      if (idx === 0) return true;
      if (dropSet.has(p.type)) return false;
      if (primary.bias === 'bullish' && p.bias === 'bearish') return false;
      if (primary.bias === 'bearish' && p.bias === 'bullish') return false;
      return true;
    }).slice(0, 3);
    primary.scannedTypes = 19;
    primary.candidates = compatible.map((p) => ({ type: p.type, label: p.label, statusLabel: p.statusLabel, bias: p.bias }));
    return primary;
  };

  if (winHighs.length < 2 || winLows.length < 2) return pickBest(null);

  const upperLine = fitTheilSen(winHighs);
  const lowerLine = fitTheilSen(winLows);
  if (!upperLine || !lowerLine) return pickBest(null);

  const patStartIdx = Math.min(winHighs[0].idx, winLows[0].idx);
  const endIdx = n - 1;
  const patLen = Math.max(5, endIdx - patStartIdx + 1);
  const curAtr = atrArr[endIdx] && atrArr[endIdx] > 0 ? atrArr[endIdx] : bars[endIdx].close * 0.015;

  const uStart = upperLine.at(patStartIdx);
  const lStart = lowerLine.at(patStartIdx);
  const uNow = upperLine.at(endIdx);
  const lNow = lowerLine.at(endIdx);
  if (!(uNow > lNow + 0.5 * curAtr) || !(uStart > lStart + 0.25 * curAtr)) {
    return pickBest(null);
  }

  // v3 门禁：触点数 + 收盘包含率（修复 2 点拟合 RMSE 恒为 0 漏洞）
  const touchTol = pCfg.touchTolAtr * curAtr;
  const containTol = pCfg.containTolAtr * curAtr;
  let upperTouches = 0;
  let lowerTouches = 0;
  let lastUpperTouch = -999;
  let lastLowerTouch = -999;
  let contained = 0;
  const evalEnd = Math.max(patStartIdx + 1, endIdx - 1); // 最新一根允许在外用于判断突破
  const evalCount = Math.max(1, evalEnd - patStartIdx + 1);

  for (let i = patStartIdx; i <= endIdx; i++) {
    const b = bars[i];
    const u = upperLine.at(i);
    const l = lowerLine.at(i);
    const prevB = i > patStartIdx ? bars[i - 1] : null;
    const nextB = i < endIdx ? bars[i + 1] : null;
    const isLocalHi = (!prevB || b.high >= prevB.high) && (!nextB || b.high >= nextB.high);
    const isLocalLo = (!prevB || b.low <= prevB.low) && (!nextB || b.low <= nextB.low);
    if (isLocalHi && Math.abs(b.high - u) <= touchTol && i - lastUpperTouch >= 3) {
      upperTouches += 1;
      lastUpperTouch = i;
    }
    if (isLocalLo && Math.abs(b.low - l) <= touchTol && i - lastLowerTouch >= 3) {
      lowerTouches += 1;
      lastLowerTouch = i;
    }
    if (i <= evalEnd && b.close >= l - containTol && b.close <= u + containTol) {
      contained += 1;
    }
  }
  const containRatio = contained / evalCount;
  const totalTouches = upperTouches + lowerTouches;
  const maxSideTouches = Math.max(upperTouches, lowerTouches);

  if (
    totalTouches < pCfg.minTouchesTotal ||
    maxSideTouches < pCfg.minTouchesOneSide ||
    containRatio < pCfg.containRatioMin
  ) {
    return pickBest(null);
  }

  // 形态分类：旗形 → 三角 → 通道 → 箱体
  const sU = (upperLine.a * patLen) / Math.max(curAtr, EPS);
  const sD = (lowerLine.a * patLen) / Math.max(curAtr, EPS);
  const widthStart = uStart - lStart;
  const widthEnd = uNow - lNow;
  const rho = widthEnd / Math.max(widthStart, EPS);
  const poleBaseIdx = Math.max(0, patStartIdx - pCfg.poleLookback);
  const poleDiff = bars[patStartIdx].close - bars[poleBaseIdx].close;
  const poleAtrVal = poleDiff / Math.max(curAtr, EPS);

  let type = 'none';
  let label = '区间震荡 / 无经典形态';
  let bias = 'neutral';

  if (poleAtrVal >= pCfg.poleAtr && rho > pCfg.triRho[0] && rho < pCfg.triRho[1] && sU < -0.10 && sD > 0.10) {
    type = 'bull_pennant'; label = '看涨三角旗'; bias = 'bullish';
  } else if (poleAtrVal <= -pCfg.poleAtr && rho > pCfg.triRho[0] && rho < pCfg.triRho[1] && sU < -0.10 && sD > 0.10) {
    type = 'bear_pennant'; label = '看跌三角旗'; bias = 'bearish';
  } else if (poleAtrVal >= pCfg.poleAtr && sU < -pCfg.slopeFlag && sD < -pCfg.slopeFlag) {
    type = 'bull_flag'; label = '牛旗整理'; bias = 'bullish';
  } else if (poleAtrVal <= -pCfg.poleAtr && sU > pCfg.slopeFlag && sD > pCfg.slopeFlag) {
    type = 'bear_flag'; label = '熊旗反抽'; bias = 'bearish';
  } else if (sU > 0.15 && sD > 0.25 && sD > sU + 0.18 && rho > 0.18 && rho < 0.80) {
    type = 'rising_wedge'; label = '上升楔形'; bias = 'bearish';
  } else if (sU < -0.25 && sD < -0.15 && sU < sD - 0.18 && rho > 0.18 && rho < 0.80) {
    type = 'falling_wedge'; label = '下降楔形'; bias = 'bullish';
  } else if (sU > 0.18 && sD < -0.18 && rho >= 1.35) {
    type = 'broadening_triangle'; label = '扩散三角(喇叭形)'; bias = 'neutral';
  } else if (rho > pCfg.triRho[0] && rho < pCfg.triRho[1]) {
    if (Math.abs(sU) <= pCfg.slopeFlat && sD > pCfg.slopeFlat) {
      type = 'triangle_asc'; label = '上升三角形'; bias = 'bullish';
    } else if (Math.abs(sD) <= pCfg.slopeFlat && sU < -pCfg.slopeFlat) {
      type = 'triangle_desc'; label = '下降三角形'; bias = 'bearish';
    } else {
      type = 'triangle_sym'; label = '对称三角形'; bias = 'neutral';
    }
  } else if (sU > pCfg.slopeFlat && sD > pCfg.slopeFlat && Math.abs(sU - sD) <= 0.5) {
    type = 'channel_up'; label = '上升通道'; bias = 'bullish';
  } else if (sU < -pCfg.slopeFlat && sD < -pCfg.slopeFlat && Math.abs(sU - sD) <= 0.5) {
    type = 'channel_down'; label = '下降通道'; bias = 'bearish';
  } else if (Math.abs(sU) <= pCfg.slopeFlat && Math.abs(sD) <= pCfg.slopeFlat && widthEnd >= 1.8 * curAtr) {
    type = 'box'; label = '水平箱体(矩形)'; bias = 'neutral';
  }

  if (type === 'none') return pickBest(null);

  const spot = bars[endIdx].close;
  let status = 'forming';
  let statusLabel = '形成中';
  if (spot > uNow + pCfg.breakoutAtr * curAtr) {
    status = 'breakout_up'; statusLabel = '向上突破';
  } else if (spot < lNow - pCfg.breakoutAtr * curAtr) {
    status = 'breakout_down'; statusLabel = '向下破位';
  } else if ((type.startsWith('triangle_') || type.endsWith('_wedge') || type.endsWith('_pennant')) && rho < pCfg.apexRho) {
    status = 'apex_near'; statusLabel = '临近变盘';
  }

  const isFlag = type === 'bull_flag' || type === 'bear_flag' || type === 'bull_pennant' || type === 'bear_pennant';
  const height = isFlag ? Math.abs(poleDiff) * pCfg.flagTargetMult : Math.max(widthStart, widthEnd);
  const measuredUp = fmt(uNow + height);
  const measuredDown = fmt(Math.max(0.01, lNow - height));
  const invalidationDown = fmt(Math.max(0.01, lNow - pCfg.invalidAtr * curAtr));
  const invalidationUp = fmt(uNow + pCfg.invalidAtr * curAtr);
  const invalidation = bias === 'bearish' ? invalidationUp : invalidationDown;
  const curSym = opts.currency === 'CNY' ? '¥' : '$';
  const whatMap = {
    bull_pennant: 'TradingView 看涨三角旗：急涨旗杆后形成短暂对称收敛整理，突破上沿通常延续原涨势。',
    bear_pennant: 'TradingView 看跌三角旗：急跌旗杆后形成短暂对称收敛整理，跌破下沿易延续跌势。',
    bull_flag: 'TradingView 看涨旗形：上升趋势后的平行下倾整理中继，上破上沿通常延续原涨势。',
    bear_flag: 'TradingView 看跌旗形：急跌后的平行上倾反抽整理，跌破下沿易延续下跌。',
    rising_wedge: 'TradingView 上升楔形（看跌形态）：高低点同步抬高但上方动能衰减、上下轨向上收敛，跌破下沿易触发急跌。',
    falling_wedge: 'TradingView 下降楔形（看涨形态）：高低点同步下移但抛压衰减、上下轨向下收敛，突破上沿常引发反转拉升。',
    broadening_triangle: '扩散三角（喇叭形）：高点渐高、低点渐低的多空剧烈分歧形态，波动率放大需严控仓位。',
    triangle_asc: 'TradingView 上升三角形：上沿走平、低点不断抬高的看涨收敛形态，临近顶点易向上选择方向。',
    triangle_desc: 'TradingView 下降三角形：下沿走平、高点不断下移的看跌收敛形态，破位下沿风险较高。',
    triangle_sym: 'TradingView 对称三角形：高低点同步收敛的蓄势三角形，等待放量突破边界确立方向。',
    channel_up: '上升通道：高低点沿平行上升通道运行，回踩下沿获支撑、触碰上沿遇阻力。',
    channel_down: '下降通道：高低点沿平行下降通道运行，反弹上沿承压、突破上沿才扭转弱势。',
    box: 'TradingView 矩形箱体：水平区间震荡，高抛低吸为主，有效突破箱顶/箱底触发趋势。',
  };

  return pickBest({
    type,
    label,
    bias,
    status,
    statusLabel,
    what: whatMap[type] || '经典价格通道/整理形态。',
    how: `窗口内上沿触点 ${upperTouches} 次、下沿触点 ${lowerTouches} 次，收盘包含率 ${Math.round(containRatio * 100)}%；当前上沿 ${curSym}${fmt(uNow)} / 下沿 ${curSym}${fmt(lNow)}，理论目标 ${curSym}${bias === 'bearish' ? measuredDown : measuredUp}。`,
    startDate: bars[patStartIdx].date,
    endDate: bars[endIdx].date,
    upper: [
      { date: bars[patStartIdx].date, price: fmt(uStart) },
      { date: bars[endIdx].date, price: fmt(uNow) },
    ],
    lower: [
      { date: bars[patStartIdx].date, price: fmt(lStart) },
      { date: bars[endIdx].date, price: fmt(lNow) },
    ],
    pivots: pivots.filter((p) => p.idx >= scanStart).slice(-8).map((p) => ({
      date: p.date,
      price: fmt(p.price),
      kind: p.kind,
    })),
    touches: { upper: upperTouches, lower: lowerTouches },
    containPct: Math.round(containRatio * 100),
    measuredUp,
    measuredDown,
    invalidation,
    invalidationUp,
    invalidationDown,
    upperNow: fmt(uNow),
    lowerNow: fmt(lNow),
    projectionTarget: bias === 'bearish' ? measuredDown : measuredUp,
  });
}

/* ==================== 2. 关键点位（压力 / 0.618 / 支撑 / 量度 / 失效） ==================== */

function computeVpocEdges(bars, binsCount) {
  if (!bars.length) return [];
  let minP = Infinity;
  let maxP = -Infinity;
  let hasVol = false;
  for (const b of bars) {
    if (b.low < minP) minP = b.low;
    if (b.high > maxP) maxP = b.high;
    if (b.volume != null && b.volume > 0) hasVol = true;
  }
  if (!hasVol || !(maxP > minP)) return [];
  const step = (maxP - minP) / binsCount;
  const vols = new Array(binsCount).fill(0);
  for (const b of bars) {
    if (!(b.volume > 0)) continue;
    const tp = (b.high + b.low + b.close) / 3;
    const idx = clamp(Math.floor((tp - minP) / step), 0, binsCount - 1);
    vols[idx] += b.volume;
  }
  let bestIdx = 0;
  for (let i = 1; i < binsCount; i++) {
    if (vols[i] > vols[bestIdx]) bestIdx = i;
  }
  return [
    { price: minP + bestIdx * step, source: '成交密集区下沿', weight: 1 },
    { price: minP + (bestIdx + 1) * step, source: '成交密集区上沿', weight: 1 },
  ];
}

function clusterPickLevel(candidates, spot, atr, side) {
  const filtered = candidates.filter((c) => (
    c && Number.isFinite(c.price) && c.price > 0 &&
    (side === 'support' ? c.price < spot * 0.999 : c.price > spot * 1.001)
  ));
  if (!filtered.length) return null;
  filtered.sort((a, b) => a.price - b.price);
  const tol = Math.max(CFG.levels.clusterAtr * atr, spot * 0.002);
  const clusters = [];
  for (const c of filtered) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(c.price - last.center) <= tol) {
      last.members.push(c);
      last.score += c.weight || 1;
      last.center = medianOf(last.members.map((m) => m.price));
    } else {
      clusters.push({ members: [c], score: c.weight || 1, center: c.price });
    }
  }
  // 优先距现价最近的有效共振簇（score >= 2），否则取最近单点
  const byDist = clusters.slice().sort((a, b) => Math.abs(a.center - spot) - Math.abs(b.center - spot));
  const best = byDist.find((c) => c.score >= 2) || byDist[0];
  const uniqSources = [...new Set(best.members.map((m) => m.source))];
  return {
    price: best.center,
    source: uniqSources.slice(0, 2).join('+'),
    score: best.score,
  };
}

function computeKeyLevels(bars, atrArr, pattern, opts = {}) {
  const n = bars.length;
  const dec = opts.decimals ?? 2;
  const fmt = (v) => round(v, dec);
  const is15m = opts.freq === '15m';
  const spot = bars[n - 1].close;
  const curAtr = atrArr[n - 1] && atrArr[n - 1] > 0 ? atrArr[n - 1] : spot * (is15m ? 0.004 : 0.015);
  const lvCfg = CFG.levels;

  let lookback = Math.min(n, is15m ? lvCfg.swingLookback15m : lvCfg.swingLookback);
  let slice = bars.slice(n - lookback);
  const findExt = (arr) => {
    let hi = -Infinity; let hiIdx = 0;
    let lo = Infinity; let loIdx = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i].high > hi) { hi = arr[i].high; hiIdx = i; }
      if (arr[i].low < lo) { lo = arr[i].low; loIdx = i; }
    }
    return { hi, hiIdx, lo, loIdx };
  };
  let ext = findExt(slice);
  if ((ext.hi - ext.lo) / Math.max(ext.lo, EPS) < (lvCfg.swingMinAtrMult * curAtr) / spot && n > lookback) {
    lookback = Math.min(n, is15m ? lvCfg.swingLookbackWide15m : lvCfg.swingLookbackWide);
    slice = bars.slice(n - lookback);
    ext = findExt(slice);
  }

  const span = Math.max(ext.hi - ext.lo, EPS);
  const dir = ext.loIdx < ext.hiIdx ? 'up' : 'down';
  const highDate = slice[ext.hiIdx].date;
  const lowDate = slice[ext.loIdx].date;
  const shortD = (d) => (d.length >= 10 ? d.slice(5) : d);

  let fib618Price;
  let fib618Label;
  let fibSource;
  const fibAll = {};
  if (dir === 'up') {
    fib618Price = ext.hi - 0.618 * span;
    fibAll['0.382'] = fmt(ext.hi - 0.382 * span);
    fibAll['0.5'] = fmt(ext.hi - 0.5 * span);
    fibAll['0.618'] = fmt(fib618Price);
    fibAll['0.786'] = fmt(ext.hi - 0.786 * span);
    if (spot >= 0.99 * ext.hi) {
      fibAll['1.272'] = fmt(ext.lo + 1.272 * span);
      fibAll['1.618'] = fmt(ext.lo + 1.618 * span);
    }
    fib618Label = '0.618 回撤位';
    fibSource = `${shortD(lowDate)} 低 → ${shortD(highDate)} 高`;
  } else {
    fib618Price = ext.lo + 0.618 * span;
    fibAll['0.382'] = fmt(ext.lo + 0.382 * span);
    fibAll['0.5'] = fmt(ext.lo + 0.5 * span);
    fibAll['0.618'] = fmt(fib618Price);
    fibAll['0.786'] = fmt(ext.lo + 0.786 * span);
    fib618Label = spot > fib618Price ? '0.618 反弹位(已收复转支撑)' : '0.618 反弹位';
    fibSource = `${shortD(highDate)} 高 → ${shortD(lowDate)} 低`;
  }

  // 支撑 / 压力候选池
  const supCands = [];
  const resCands = [];
  if (pattern && pattern.type !== 'none') {
    if (Number.isFinite(pattern.lowerNow)) supCands.push({ price: pattern.lowerNow, source: '形态下沿', weight: 2 });
    if (Number.isFinite(pattern.upperNow)) resCands.push({ price: pattern.upperNow, source: '形态上沿', weight: 2 });
  }
  const pivots = extractPivots(slice, atrArr.slice(n - lookback), opts);
  for (const p of pivots) {
    if (p.unconfirmed) continue;
    if (p.kind === 'L') supCands.push({ price: p.price, source: '前低拐点', weight: 1 });
    if (p.kind === 'H') resCands.push({ price: p.price, source: '前高拐点', weight: 1 });
  }
  for (const v of computeVpocEdges(slice, lvCfg.vpocBins)) {
    if (v.price < spot) supCands.push(v);
    else resCands.push(v);
  }
  if (!is15m) {
    const closes = bars.map((b) => b.close);
    for (const p of [20, 60, 200]) {
      if (n >= p) {
        const maArr = sma(closes, p);
        const mv = maArr[n - 1];
        if (mv != null && mv > 0) {
          const distPct = Math.abs((mv / spot - 1) * 100);
          if (distPct >= lvCfg.maBandPct[0] && distPct <= lvCfg.maBandPct[1]) {
            const item = { price: mv, source: `MA${p}`, weight: 1 };
            if (mv < spot) supCands.push(item);
            else resCands.push(item);
          }
        }
      }
    }
  }

  let resPicked = clusterPickLevel(resCands, spot, curAtr, 'resistance');
  let supPicked = clusterPickLevel(supCands, spot, curAtr, 'support');
  if (!resPicked) {
    const fallbackRes = fibAll['1.272'] || (spot + 2 * curAtr);
    resPicked = { price: fallbackRes, source: fibAll['1.272'] ? '1.272 扩展位' : 'ATR 推算' };
  }
  if (!supPicked) {
    supPicked = { price: Math.max(0.01, spot - 2 * curAtr), source: 'ATR 推算' };
  }

  const mk = (key, label, price, source) => ({
    key,
    label,
    price: fmt(price),
    pct: r2(((price / spot) - 1) * 100),
    source,
  });

  const items = [];
  if (pattern && Number.isFinite(pattern.necklineNow)) {
    items.push(mk('neckline', '颈线', pattern.necklineNow, `${pattern.label}颈线位`));
  }
  items.push(
    mk('resistance', '压力位', resPicked.price, resPicked.source),
    mk('fib618', fib618Label, fib618Price, fibSource),
    mk('support', '支撑位', supPicked.price, supPicked.source),
  );

  if (pattern && pattern.type !== 'none') {
    const targetPrice = pattern.bias === 'bearish' ? pattern.measuredDown : pattern.measuredUp;
    const targetLabel = pattern.bias === 'bearish' ? '下行量度目标' : '量度目标';
    if (Number.isFinite(targetPrice)) {
      const targetSrc = pattern.breakoutDate
        ? `${pattern.label}突破日(${shortD(pattern.breakoutDate)})锁定投影`
        : `${pattern.label}理论投影`;
      items.push(mk('measured', targetLabel, targetPrice, targetSrc));
    }
    if (Number.isFinite(pattern.invalidation)) {
      items.push(mk('invalidation', '失效位', pattern.invalidation, pattern.necklineNow ? `${pattern.label}右肩/极值失效` : (pattern.bias === 'bearish' ? '上沿 + 0.5ATR' : '下沿 - 0.5ATR')));
    }
  } else {
    // 无经典形态时，以波段低点或强支撑下方 0.5ATR 作为防守失效参考
    const defInv = Math.max(0.01, supPicked.price - 0.5 * curAtr);
    items.push(mk('invalidation', '关键失效位', defInv, '支撑下方 0.5ATR'));
  }

  return {
    swing: {
      dir,
      highDate,
      high: fmt(ext.hi),
      lowDate,
      low: fmt(ext.lo),
      lookback,
    },
    items,
    fibAll,
  };
}

/* ==================== 3. 四维相似 K 线匹配（去趋势 + 体制加权 + 经验贝叶斯 + ESS） ==================== */

function precomputeDailyFeatures(bars) {
  const n = bars.length;
  const closes = new Array(n);
  const logRet = new Array(n).fill(0);
  const body = new Array(n).fill(0);
  const vols = new Array(n).fill(0);
  let validVolCount = 0;

  for (let i = 0; i < n; i++) {
    const b = bars[i];
    closes[i] = b.close;
    if (i > 0 && bars[i - 1].close > 0) {
      logRet[i] = Math.log(b.close / bars[i - 1].close);
    }
    const rng = b.high - b.low;
    body[i] = rng > EPS ? (b.close - b.open) / rng : 0;
    if (b.volume != null && b.volume > 0) {
      vols[i] = b.volume;
      validVolCount += 1;
    }
  }
  const atrArr = atrWilder(bars, CFG.pattern.atrPeriod);
  const atrPct = new Array(n).fill(0.015);
  for (let i = 0; i < n; i++) {
    if (atrArr[i] != null && bars[i].close > 0) atrPct[i] = atrArr[i] / bars[i].close;
  }
  const volMa20 = sma(vols, 20);
  const volRatio = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (vols[i] > 0 && volMa20[i] != null && volMa20[i] > 0) {
      volRatio[i] = vols[i] / volMa20[i];
    }
  }
  const ma200 = n >= 200 ? sma(closes, 200) : new Array(n).fill(null);
  const rsi14 = rsiWilder(closes, 14).values;
  const regimeBull = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (ma200[i] != null) regimeBull[i] = closes[i] >= ma200[i] ? 1 : 0;
  }
  // 标记异常单日跳空（除权/拆分）
  const maxRet = CFG.daily.gate.maxAbsDailyRetPct / 100;
  const badGap = new Array(n).fill(false);
  for (let i = 1; i < n; i++) {
    if (Math.abs(closes[i] / closes[i - 1] - 1) > maxRet) badGap[i] = true;
  }
  return { closes, logRet, body, atrArr, atrPct, volRatio, ma200, rsi14, regimeBull, badGap, hasVolume: validVolCount > n * 0.3 };
}

function windowSigma(logRet, atrPct, start, len) {
  let sum = 0;
  let sumSq = 0;
  let atrSum = 0;
  for (let k = 0; k < len; k++) {
    const r = logRet[start + k];
    sum += r;
    sumSq += r * r;
    atrSum += atrPct[start + k];
  }
  const mean = sum / len;
  const variance = Math.max(0, (sumSq - len * mean * mean) / Math.max(1, len - 1));
  const retSd = Math.sqrt(variance);
  const meanAtr = atrSum / len;
  return Math.max(Math.sqrt(Math.max(retSd, 1e-5) * Math.max(meanAtr, 1e-5)), 1e-5);
}

function scoreWindowPair(feat, qStart, iStart, L, qPre, gateCfg, wCfg, wNoVolCfg, regimePenalty) {
  const cSlice = feat.closes.slice(iStart, iStart + L);
  const gI = cSlice[L - 1] / cSlice[0] - 1;
  const flatTol = gateCfg.flatTrendPct / 100;
  if (qPre.gQ * gI < 0 && (Math.abs(qPre.gQ) >= flatTol || Math.abs(gI) >= flatTol)) {
    return null;
  }
  const rRaw = pearson(qPre.cQ, cSlice);
  if (rRaw == null || rRaw < gateCfg.rRawMin) return null;

  const detrI = detrend(cSlice);
  const rDetr = pearson(qPre.detrQ, detrI);
  if (rDetr == null || rDetr < gateCfg.rDetrMin) return null;

  const sShape = Math.max(0, 0.4 * rRaw + 0.6 * rDetr);
  const rSlice = feat.logRet.slice(iStart, iStart + L);
  const bSlice = feat.body.slice(iStart, iStart + L);
  const sBar = Math.max(0, 0.7 * cosineSim(qPre.rQ, rSlice) + 0.3 * cosineSim(qPre.bQ, bSlice));

  const sigI = windowSigma(feat.logRet, feat.atrPct, iStart, L);
  const sVol = Math.exp(-Math.abs(Math.log(qPre.sigQ / sigI)));

  let hasVolBoth = qPre.hasVolQ;
  let vSlice = null;
  if (hasVolBoth) {
    vSlice = new Array(L);
    for (let k = 0; k < L; k++) {
      const vr = feat.volRatio[iStart + k];
      if (vr == null) { hasVolBoth = false; break; }
      vSlice[k] = vr;
    }
  }
  let score;
  if (hasVolBoth) {
    const rV = pearson(qPre.vQ, vSlice);
    const sVolm = rV != null ? Math.max(0, rV) : 0;
    score = wCfg.shape * sShape + wCfg.bar * sBar + wCfg.vol * sVol + wCfg.volm * sVolm;
  } else {
    score = wNoVolCfg.shape * sShape + wNoVolCfg.bar * sBar + wNoVolCfg.vol * sVol;
  }

  // 频域曲率（二阶导 + 低频 DFT 骨架）相似度融合，滤除毛刺并增强拐点匹配
  const specW = CFG.daily.spectralWeight > 0 ? clamp(CFG.daily.spectralWeight, 0, 0.4) : 0;
  let sSpec = null;
  if (specW > 0 && qPre.specQ) {
    const specI = extractSpectralVector(cSlice, CFG.daily.spectralHarmonics || 4);
    sSpec = Math.max(0, cosineSim(qPre.specQ, specI));
    score = (1 - specW) * score + specW * sSpec;
  }

  // 体制加权（跨 MA200 体制软罚分）
  const regI = feat.regimeBull[iStart + L - 1];
  let sameRegime = true;
  if (qPre.regQ != null && regI != null && qPre.regQ !== regI) {
    score *= regimePenalty;
    sameRegime = false;
  }

  return { score, rRaw, rDetr, sSpec, sigI, sameRegime };
}

function matchDailyAnalogs(bars, feat, opts = {}) {
  const dCfg = CFG.daily;
  const L = opts.window || dCfg.defaultWindow;
  const H = opts.horizon || dCfg.defaultHorizon;
  const asOfIdx = opts.asOfIdx != null ? opts.asOfIdx : bars.length - 1;
  const dec = opts.decimals ?? 2;
  const fmt = (v) => round(v, dec);

  const qStart = asOfIdx - L + 1;
  if (qStart < 20) {
    return {
      degraded: true,
      degradedReason: '历史长度不足，无法执行相似 K 线匹配',
      hits: 0,
      ess: 0,
      regimeLabel: '未知',
      stats: null,
      paths: null,
      analogs: [],
      notes: [],
      signal: 'neutral',
    };
  }

  const cQ = feat.closes.slice(qStart, asOfIdx + 1);
  const detrQ = detrend(cQ);
  const rQ = feat.logRet.slice(qStart, asOfIdx + 1);
  const bQ = feat.body.slice(qStart, asOfIdx + 1);
  const sigQ = windowSigma(feat.logRet, feat.atrPct, qStart, L);
  const gQ = cQ[L - 1] / cQ[0] - 1;
  let hasVolQ = true;
  const vQ = new Array(L);
  for (let k = 0; k < L; k++) {
    const vr = feat.volRatio[qStart + k];
    if (vr == null) { hasVolQ = false; break; }
    vQ[k] = vr;
  }
  const regQ = feat.regimeBull[asOfIdx];
  const rsiQ = feat.rsi14[asOfIdx];
  const regimeLabel = regQ == null
    ? '常规体制'
    : (regQ === 1 ? 'MA200 上方·多头体制' : 'MA200 下方·弱势体制');

  const specQ = CFG.daily.spectralWeight > 0
    ? extractSpectralVector(cQ, CFG.daily.spectralHarmonics || 4)
    : null;
  const qPre = { cQ, detrQ, rQ, bQ, sigQ, gQ, hasVolQ, vQ, regQ, specQ };

  // 严格 as-of：候选未来 H 根必须在 asOfIdx - embargo 之前全部发生
  const maxStart = asOfIdx - dCfg.embargo - L - H + 1;
  const candidates = [];
  let baseTotal = 0;
  let baseUp = 0;
  const baseRets = [];
  let regBaseTotal = 0;
  let regBaseUp = 0;
  const regBaseRets = [];

  for (let i = 20; i <= maxStart; i++) {
    // 检查窗口 + 未来段是否含除权/异常跳空
    let hasBad = false;
    for (let k = i + 1; k <= i + L - 1 + H; k++) {
      if (feat.badGap[k]) { hasBad = true; break; }
    }
    if (hasBad) continue;

    const endP = feat.closes[i + L - 1];
    const futP = feat.closes[i + L - 1 + H];
    const futRet = futP / endP - 1;
    baseTotal += 1;
    if (futRet > 0) baseUp += 1;
    baseRets.push(futRet);

    if (regQ != null && feat.regimeBull[i + L - 1] === regQ) {
      regBaseTotal += 1;
      if (futRet > 0) regBaseUp += 1;
      regBaseRets.push(futRet);
    }

    const res = scoreWindowPair(
      feat, qStart, i, L, qPre,
      dCfg.gate, dCfg.weights, dCfg.weightsNoVolume, dCfg.regimeCrossPenalty
    );
    if (res && res.score >= dCfg.minScore) {
      candidates.push({ startIdx: i, ...res });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const nmsGap = Math.max(dCfg.minNmsGap, Math.floor(L / 2));
  const selected = [];
  for (const c of candidates) {
    if (selected.some((s) => Math.abs(s.startIdx - c.startIdx) < nmsGap)) continue;
    selected.push(c);
    if (selected.length >= dCfg.topK) break;
  }

  // 若严格门禁不足 10 例，做一次轻度放宽补齐 Top-10 历史相似对照（仍诚实保持 degraded 标记）
  let relaxedUsed = false;
  if (selected.length < dCfg.topK) {
    const relaxedGate = {
      ...dCfg.gate,
      rRawMin: Math.min(dCfg.gate.rRawMin, 0.45),
      rDetrMin: Math.min(dCfg.gate.rDetrMin, 0.15),
    };
    const extra = [];
    for (let i = 20; i <= maxStart; i++) {
      let hasBad = false;
      for (let k = i + 1; k <= i + L - 1 + H; k++) {
        if (feat.badGap[k]) { hasBad = true; break; }
      }
      if (hasBad) continue;
      if (selected.some((s) => Math.abs(s.startIdx - i) < nmsGap)) continue;
      const res = scoreWindowPair(
        feat, qStart, i, L, qPre,
        relaxedGate, dCfg.weights, dCfg.weightsNoVolume, dCfg.regimeCrossPenalty
      );
      if (res && res.score >= 0.34) extra.push({ startIdx: i, ...res, relaxed: true });
    }
    extra.sort((a, b) => b.score - a.score);
    for (const c of extra) {
      if (selected.some((s) => Math.abs(s.startIdx - c.startIdx) < nmsGap)) continue;
      selected.push(c);
      relaxedUsed = true;
      if (selected.length >= dCfg.topK) break;
    }
  }

  // 第三层兜底：若仍不足 Top-10（如 640 日较短样本池），按综合相似度排序补齐非重叠 Top-10 对照
  if (selected.length < dCfg.topK) {
    const ranked = [];
    for (let i = 20; i <= maxStart; i++) {
      let hasBad = false;
      for (let k = i + 1; k <= i + L - 1 + H; k++) {
        if (feat.badGap[k]) { hasBad = true; break; }
      }
      if (hasBad) continue;
      if (selected.some((s) => Math.abs(s.startIdx - i) < nmsGap)) continue;
      const cSlice = feat.closes.slice(i, i + L);
      const rRaw = pearson(qPre.cQ, cSlice) ?? 0;
      const rDetr = pearson(qPre.detrQ, detrend(cSlice)) ?? 0;
      const sigI = windowSigma(feat.logRet, feat.atrPct, i, L);
      const sVol = Math.exp(-Math.abs(Math.log(qPre.sigQ / sigI)));
      const score = 0.45 * Math.max(0, rRaw) + 0.35 * Math.max(0, rDetr) + 0.20 * sVol;
      const regI = feat.regimeBull[i + L - 1];
      const sameRegime = qPre.regQ == null || regI == null || qPre.regQ === regI;
      ranked.push({ startIdx: i, score, rRaw, rDetr, sigI, sameRegime, relaxed: true });
    }
    ranked.sort((a, b) => b.score - a.score);
    for (const c of ranked) {
      if (selected.some((s) => Math.abs(s.startIdx - c.startIdx) < nmsGap)) continue;
      selected.push(c);
      relaxedUsed = true;
      if (selected.length >= dCfg.topK) break;
    }
  }

  const baseRate = baseTotal > 0 ? (baseUp / baseTotal) * 100 : 50;
  const baseMedianPct = baseRets.length ? medianOf(baseRets) * 100 : 0;
  const priorRate = regBaseTotal >= 30 ? (regBaseUp / regBaseTotal) * 100 : baseRate;
  const priorMedPct = regBaseRets.length >= 30 ? medianOf(regBaseRets) * 100 : baseMedianPct;

  const hits = selected.length;
  if (!hits) {
    return {
      degraded: true,
      degradedReason: '无满足相似度门禁的历史样本（去趋势相关与波动率过滤后为 0 例）',
      hits: 0,
      ess: 0,
      regimeLabel,
      stats: {
        upCount: 0, downCount: 0, rawUpProbPct: null, upProbPct: r1(priorRate),
        baseRate: r1(baseRate), regimeBaseRate: r1(priorRate), edgePp: 0,
        p25Pct: 0, p50Pct: r2(priorMedPct), p75Pct: 0, avgMaxDdPct: 0,
      },
      paths: null,
      analogs: [],
      notes: ['当前形态较罕见，建议结合右侧 0.618 / 支撑 / 压力位决策'],
      signal: 'neutral',
    };
  }

  // Softmax 权重（τ = 0.10）+ ESS
  const sMax = selected[0].score;
  const rawW = selected.map((s) => Math.exp((s.score - sMax) / dCfg.softmaxTau));
  const wSum = rawW.reduce((a, b) => a + b, 0);
  const weights = rawW.map((w) => w / wSum);
  const wSqSum = weights.reduce((a, w) => a + w * w, 0);
  const ess = wSqSum > 0 ? 1 / wSqSum : 0;

  const strictHits = selected.filter((s) => !s.relaxed).length;
  const degraded = strictHits < dCfg.minHits || ess < dCfg.minEss;
  const degradedReason = strictHits < dCfg.minHits
    ? `严格高相似样本 ${strictHits} 例（< ${dCfg.minHits}${relaxedUsed ? '，已按放宽阈值补齐 Top-10 对照' : ''}），推演仅供参考`
    : ess < dCfg.minEss
      ? `有效样本数 ESS=${r1(ess)} 偏低（< ${dCfg.minEss}），权重过于集中，仅供参考`
      : '';

  const spot = bars[asOfIdx].close;
  const scaledPaths = [];
  const analogs = [];
  let upCount = 0;
  let downCount = 0;
  let upWeight = 0;
  let next1UpWeight = 0;
  let maxDdSum = 0;

  for (let m = 0; m < hits; m++) {
    const s = selected[m];
    const endIdx = s.startIdx + L - 1;
    const baseC = feat.closes[endIdx];
    const scale = clamp(sigQ / s.sigI, dCfg.volScaleClip[0], dCfg.volScaleClip[1]);
    const path = new Array(H + 1);
    path[0] = 0;
    let peak = 1;
    let maxDd = 0;
    for (let h = 1; h <= H; h++) {
      const rawR = feat.closes[endIdx + h] / baseC - 1;
      path[h] = rawR * scale;
      const eq = 1 + rawR;
      if (eq > peak) peak = eq;
      const dd = eq / peak - 1;
      if (dd < maxDd) maxDd = dd;
    }
    scaledPaths.push(path);
    const next1RawRet = feat.closes[endIdx + 1] / baseC - 1;
    if (next1RawRet > 0) next1UpWeight += weights[m];
    const endRawRet = feat.closes[endIdx + H] / baseC - 1;
    if (endRawRet > 0) {
      upCount += 1;
      upWeight += weights[m];
    } else {
      downCount += 1;
    }
    maxDdSum += maxDd * weights[m];

    const retAt = (step) => (step <= H ? r2((feat.closes[endIdx + step] / baseC - 1) * 100) : null);
    analogs.push({
      rank: m + 1,
      start: bars[s.startIdx].date,
      end: bars[endIdx].date,
      score: r3(s.score),
      rRaw: r2(s.rRaw),
      rDetr: r2(s.rDetr),
      sameRegime: s.sameRegime,
      ret5: retAt(5),
      ret10: retAt(10),
      retH: r2(endRawRet * 100),
      maxDd: r2(maxDd * 100),
    });
  }

  // 逐日合成路径：P25-P75 置信带 + P50 中枢 + 向上/向下情景
  const posIdx = [];
  const negIdx = [];
  for (let m = 0; m < hits; m++) {
    if (scaledPaths[m][H] > 0) posIdx.push(m);
    else negIdx.push(m);
  }

  const hArr = [];
  const upArr = [];
  const midArr = [];
  const downArr = [];
  const bandLowArr = [];
  const bandHighArr = [];

  const rawUpProbPct = upWeight * 100;
  // 经验贝叶斯收缩（向同体制先验基准收缩，降低小样本过拟合）
  const ebW = ess / (ess + dCfg.ebPriorKappa);
  const ebUpProbPct = ebW * rawUpProbPct + (1 - ebW) * priorRate;
  const edgePp = ebUpProbPct - baseRate;
  const priorMedFrac = priorMedPct / 100;

  for (let h = 0; h <= H; h++) {
    hArr.push(h);
    if (h === 0) {
      upArr.push(fmt(spot));
      midArr.push(fmt(spot));
      downArr.push(fmt(spot));
      bandLowArr.push(fmt(spot));
      bandHighArr.push(fmt(spot));
      continue;
    }
    const vals = scaledPaths.map((p) => p[h]);
    const p25 = weightedQuantile(vals, weights, 0.25);
    const p50Raw = weightedQuantile(vals, weights, 0.50);
    const p50 = ebW * p50Raw + (1 - ebW) * (priorMedFrac * (h / H));
    const p75 = weightedQuantile(vals, weights, 0.75);

    const posMean = posIdx.length
      ? weightedMean(posIdx.map((m) => scaledPaths[m][h]), posIdx.map((m) => weights[m]))
      : null;
    const negMean = negIdx.length
      ? weightedMean(negIdx.map((m) => scaledPaths[m][h]), negIdx.map((m) => weights[m]))
      : null;

    const upR = posMean != null ? Math.max(p75, posMean) : p75;
    const dnR = negMean != null ? Math.min(p25, negMean) : p25;

    bandLowArr.push(fmt(spot * (1 + p25)));
    bandHighArr.push(fmt(spot * (1 + p75)));
    midArr.push(fmt(spot * (1 + p50)));
    upArr.push(fmt(spot * (1 + upR)));
    downArr.push(fmt(spot * (1 + dnR)));
  }

  const p25End = ((bandLowArr[H] / spot) - 1) * 100;
  const p50End = ((midArr[H] / spot) - 1) * 100;
  const p75End = ((bandHighArr[H] / spot) - 1) * 100;
  const next1MidPct = H >= 1 && spot > 0 ? ((midArr[1] / spot) - 1) * 100 : 0;
  const next1UpProbPct = next1UpWeight * 100;

  const notes = [];
  if (Math.abs(edgePp) < dCfg.edgeNeutralPp) {
    notes.push(`相似样本经贝叶斯收缩后胜率 ${r1(ebUpProbPct)}% vs 全样本基准 ${r1(baseRate)}%（超额 ${edgePp >= 0 ? '+' : ''}${r1(edgePp)}pp），与历史基准无显著差异`);
  }
  if (!posIdx.length) notes.push('Top-K 样本终值全部收跌，向上情景线已退化为 P75 分位');
  if (!negIdx.length) notes.push('Top-K 样本终值全部收涨，向下情景线已退化为 P25 分位');

  let signal = 'neutral';
  if (!degraded && edgePp >= dCfg.edgeNeutralPp && p50End > 0) signal = 'bullish';
  else if (!degraded && edgePp <= -dCfg.edgeNeutralPp && p50End < 0) signal = 'bearish';

  return {
    degraded,
    degradedReason,
    hits,
    ess: r1(ess),
    regimeLabel,
    rsi14: rsiQ != null ? r1(rsiQ) : null,
    stats: {
      upCount,
      downCount,
      rawUpProbPct: r1(rawUpProbPct),
      upProbPct: r1(ebUpProbPct),
      baseRate: r1(baseRate),
      regimeBaseRate: r1(priorRate),
      edgePp: r1(edgePp),
      p25Pct: r2(p25End),
      p50Pct: r2(p50End),
      p75Pct: r2(p75End),
      next1UpProbPct: r1(next1UpProbPct),
      next1MidPct: r2(next1MidPct),
      avgMaxDdPct: r2(maxDdSum * 100),
    },
    paths: {
      h: hArr,
      up: upArr,
      mid: midArr,
      down: downArr,
      bandLow: bandLowArr,
      bandHigh: bandHighArr,
    },
    analogs,
    notes,
    signal,
  };
}

/** 综合相似 K 统计 + 形态方向，输出明确的「接下来预判要红（涨）还是要绿（跌）」结论（A股红涨绿跌口径） */
function buildDirectionVerdict(pattern, forecast, horizon, freq) {
  const st = (forecast && forecast.stats) || {};
  const unit = freq && freq !== '1d' ? '根' : '日';
  const redProbPct = Number.isFinite(st.upProbPct) ? r1(st.upProbPct) : 50;
  const greenProbPct = r1(Math.max(0, 100 - redProbPct));
  const p50Pct = Number.isFinite(st.p50Pct) ? r2(st.p50Pct) : 0;
  const next1MidPct = Number.isFinite(st.next1MidPct) ? r2(st.next1MidPct) : 0;
  const next1RedProb = Number.isFinite(st.next1UpProbPct) ? r1(st.next1UpProbPct) : 50;
  const next1GreenProb = r1(Math.max(0, 100 - next1RedProb));

  const patBias = pattern && pattern.type && pattern.type !== 'none' ? pattern.bias : 'neutral';
  const patStatus = (pattern && pattern.status) || 'none';
  const probLean = (redProbPct - 50) * 1.4;
  const medLean = clamp(p50Pct * 6, -25, 25);
  const patLean = patBias === 'bullish'
    ? (patStatus === 'breakout_up' ? 26 : 16)
    : patBias === 'bearish'
      ? (patStatus === 'breakout_down' ? -26 : -16)
      : 0;
  const score = r1(clamp(probLean + medLean + patLean, -100, 100));

  const isRed = score >= 0;
  const strong = Math.abs(score) >= 12;
  const call = strong ? (isRed ? 'red' : 'green') : (isRed ? 'tilt_red' : 'tilt_green');
  const tone = isRed ? 'up' : 'down';
  const confidence = Math.abs(score) >= 30 ? '高' : Math.abs(score) >= 12 ? '中' : '低';
  const badge = strong
    ? (isRed ? '预判偏红 ▲（看涨）' : '预判偏绿 ▼（看跌）')
    : (isRed ? '震荡略偏红 ▲' : '震荡略偏绿 ▼');
  const shortBadge = strong
    ? (isRed ? '预判偏红 ▲' : '预判偏绿 ▼')
    : (isRed ? '略偏红 ▲' : '略偏绿 ▼');

  const next1IsRed = next1MidPct > 0 || (next1MidPct === 0 && next1RedProb >= 50);
  const next1 = {
    call: next1IsRed ? 'red' : 'green',
    tone: next1IsRed ? 'up' : 'down',
    label: next1IsRed ? '偏收红 ▲' : '偏收绿 ▼',
    midPct: next1MidPct,
    redProbPct: next1RedProb,
    greenProbPct: next1GreenProb,
  };

  const patHint = patBias === 'bullish'
    ? `「${pattern.label}·${pattern.statusLabel}」偏红`
    : patBias === 'bearish'
      ? `「${pattern.label}·${pattern.statusLabel}」偏绿`
      : `「${(pattern && pattern.label) || '区间震荡'}」中性`;
  const p50Str = `${p50Pct >= 0 ? '+' : ''}${p50Pct.toFixed(2)}%`;
  const n1Str = `${next1MidPct >= 0 ? '+' : ''}${next1MidPct.toFixed(2)}%`;
  const summary = `综合${patHint} + 相似K中枢 ${p50Str}（红涨 ${redProbPct}% / 绿跌 ${greenProbPct}%），接下来 ${horizon}${unit} ${badge}；下一${unit} ${next1.label}（${n1Str}）。`;

  return {
    call,
    tone,
    score,
    confidence,
    badge,
    shortBadge,
    redProbPct,
    greenProbPct,
    p50Pct,
    horizonLabel: `未来${horizon}${unit}`,
    next1,
    summary,
  };
}

/** 通用 K 线形态与相似匹配入口（支持 1d / 15m / 30m / 60m，供 QQQ 与 ETF 共用） */
function analyzeDailyAnalog(rawBars, opts = {}) {
  const bars = normalizeBars(rawBars);
  const dCfg = CFG.daily;
  const freq = ['1d', '15m', '30m', '60m'].includes(opts.freq) ? opts.freq : '1d';
  const isIntraday = freq !== '1d';
  const windowLen = dCfg.windows.includes(Number(opts.window)) ? Number(opts.window) : dCfg.defaultWindow;
  const horizon = dCfg.horizons.includes(Number(opts.horizon)) ? Number(opts.horizon) : dCfg.defaultHorizon;
  const dec = opts.decimals ?? (opts.currency === 'CNY' ? 3 : 2);
  const n = bars.length;
  if (n < windowLen + 25) {
    return { ok: false, error: `有效 ${freq} K 线不足（仅 ${n} 根）` };
  }

  const feat = precomputeDailyFeatures(bars);
  const modeFreq = isIntraday ? '15m' : '1d';
  const pattern = detectPattern(bars, feat.atrArr, windowLen, { freq: modeFreq, decimals: dec });
  const levels = computeKeyLevels(bars, feat.atrArr, pattern, { freq: modeFreq, decimals: dec });
  const forecast = matchDailyAnalogs(bars, feat, { window: windowLen, horizon, decimals: dec });
  const verdict = buildDirectionVerdict(pattern, forecast, horizon, freq);

  let activeStart = Math.max(0, n - windowLen);
  if (pattern && pattern.type !== 'none' && pattern.startDate) {
    const patIdx = bars.findIndex((b) => b.date >= pattern.startDate);
    if (patIdx >= 0 && patIdx < activeStart) activeStart = patIdx;
  }
  const ctxStart = Math.max(0, activeStart - dCfg.contextBars);
  const pickBar = (b) => ({
    date: b.date,
    open: round(b.open, dec),
    high: round(b.high, dec),
    low: round(b.low, dec),
    close: round(b.close, dec),
    volume: b.volume,
  });

  return {
    ok: true,
    version: CFG.VERSION,
    symbol: opts.symbol || 'QQQ',
    freq,
    asOf: bars[n - 1].date,
    spot: round(bars[n - 1].close, dec),
    currency: opts.currency || 'USD',
    window: windowLen,
    horizon,
    samplePoolSize: n,
    bars: {
      context: bars.slice(ctxStart, activeStart).map(pickBar),
      active: bars.slice(activeStart).map(pickBar),
    },
    pattern,
    levels,
    forecast,
    verdict,
    signal: forecast.signal,
  };
}

/* ==================== 4. 15 分钟 K 线模板分类、解析与预测 K 图（Phase 2B） ==================== */

/** 腾讯 m15 行解析：["202612251500","2.244","2.249","2.251","2.243","311361.000",{},"32.150"] → O-C-H-L, 手×100→股 */
function parseTencent15mRow(row) {
  if (!Array.isArray(row) || row.length < 6) return null;
  const rawTs = String(row[0] || '').replace(/\D/g, '');
  if (rawTs.length !== 12) return null;
  const trade_date = `${rawTs.slice(0, 4)}-${rawTs.slice(4, 6)}-${rawTs.slice(6, 8)} ${rawTs.slice(8, 10)}:${rawTs.slice(10, 12)}`;
  const open = Number(row[1]);
  const close = Number(row[2]);
  const high = Number(row[3]);
  const low = Number(row[4]);
  const volLots = Number(row[5]);
  if (!Number.isFinite(close) || close <= 0) return null;
  return {
    date: trade_date,
    trade_date,
    open: Number.isFinite(open) && open > 0 ? open : close,
    high: Number.isFinite(high) && high > 0 ? Math.max(high, open, close) : Math.max(open, close),
    low: Number.isFinite(low) && low > 0 ? Math.min(low, open, close) : Math.min(open, close),
    close,
    volume: Number.isFinite(volLots) && volLots >= 0 ? Math.round(volLots * 100) : null,
  };
}

function parseSina15mRow(row) {
  if (!row || typeof row !== 'object') return null;
  const rawDay = String(row.day || '').trim();
  if (rawDay.length < 16) return null;
  const trade_date = rawDay.slice(0, 16);
  const open = Number(row.open);
  const high = Number(row.high);
  const low = Number(row.low);
  const close = Number(row.close);
  const volume = Number(row.volume);
  if (!Number.isFinite(close) || close <= 0) return null;
  return {
    date: trade_date,
    trade_date,
    open: Number.isFinite(open) && open > 0 ? open : close,
    high: Number.isFinite(high) && high > 0 ? Math.max(high, open, close) : Math.max(open, close),
    low: Number.isFinite(low) && low > 0 ? Math.min(low, open, close) : Math.min(open, close),
    close,
    volume: Number.isFinite(volume) && volume >= 0 ? volume : null,
  };
}

/** 按日期分组并分类为 halt12 / full16 / partial（v3 核心修正） */
function classifyIntradayDays(rawBars15m) {
  const bars = normalizeBars(rawBars15m);
  const byDay = new Map();
  for (const b of bars) {
    if (b.date.length < 16) continue;
    const day = b.date.slice(0, 10);
    const slot = b.date.slice(11, 16);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day).push({ ...b, day, slot });
  }

  const halt12Set = CFG.intraday15m.slotsHalt12;
  const full16Set = CFG.intraday15m.slotsFull16;
  const days = [];
  const stats = { halt12: 0, full16: 0, partial: 0 };
  const sortedDates = [...byDay.keys()].sort();
  let prevClose = null;

  for (const day of sortedDates) {
    const arr = byDay.get(day).sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0));
    const slots = arr.map((x) => x.slot);
    let template = 'partial';
    if (arr.length === 12 && slots[0] === halt12Set[0] && slots[11] === halt12Set[11]) {
      template = 'halt12';
      stats.halt12 += 1;
    } else if (arr.length === 16 && slots[0] === full16Set[0] && slots[15] === full16Set[15]) {
      template = 'full16';
      stats.full16 += 1;
    } else {
      stats.partial += 1;
    }
    const dayClose = arr[arr.length - 1].close;
    days.push({
      day,
      template,
      bars: arr,
      prevClose,
      openGapPct: prevClose && prevClose > 0 ? ((arr[0].open / prevClose) - 1) * 100 : null,
    });
    prevClose = dayClose;
  }

  return { days, stats, allBars: bars };
}

function dayReturnVec(dayObj, count) {
  const arr = dayObj.bars;
  const ref = dayObj.prevClose && dayObj.prevClose > 0 ? dayObj.prevClose : arr[0].open;
  const closes = new Array(count);
  const rets = new Array(count);
  const bodies = new Array(count);
  let sumSq = 0;
  for (let i = 0; i < count; i++) {
    const b = arr[i];
    closes[i] = b.close / ref - 1;
    const prev = i === 0 ? ref : arr[i - 1].close;
    const r = prev > 0 ? Math.log(b.close / prev) : 0;
    rets[i] = r;
    sumSq += r * r;
    const rng = b.high - b.low;
    bodies[i] = rng > EPS ? (b.close - b.open) / rng : 0;
  }
  const sigma = Math.max(Math.sqrt(sumSq / Math.max(1, count)), 1e-4);
  return { closes, rets, bodies, sigma };
}

/** 15m 相似匹配 + 线性终点锚定 + 预测蜡烛 OHLC */
function analyzeIntraday15m(ownBars15m, opts = {}) {
  const cfg15 = CFG.intraday15m;
  const dec = opts.decimals ?? 3;
  const fmt = (v) => round(v, dec);
  const code = String(opts.code || '513100');
  const tradeDate = opts.tradeDate || null;
  const v2 = opts.v2 || null; // { adjEstPct, adjClosePct, closeLowPct, closeHighPct, adjLivePct, halted, pendingResume, usHolidayClosed }
  const spotPrice = Number.isFinite(Number(opts.spotPrice)) && Number(opts.spotPrice) > 0 ? Number(opts.spotPrice) : null;
  const prevCloseOpt = Number.isFinite(Number(opts.prevClose)) && Number(opts.prevClose) > 0 ? Number(opts.prevClose) : null;

  const { days: ownDaysAll, stats: ownStats, allBars } = classifyIntradayDays(ownBars15m);
  if (!ownDaysAll.length) {
    return { ok: false, error: '暂无 15 分钟 K 线历史' };
  }

  const latestDayObj = ownDaysAll[ownDaysAll.length - 1];
  const activeDate = tradeDate || latestDayObj.day;
  const todayObj = ownDaysAll.find((d) => d.day === activeDate) || null;
  const prevDayObj = ownDaysAll.filter((d) => d.day < activeDate).slice(-1)[0] || null;
  const prevClose = prevCloseOpt || (todayObj && todayObj.prevClose) || (prevDayObj ? prevDayObj.bars[prevDayObj.bars.length - 1].close : latestDayObj.bars[0].open);

  // 判定今日模板：有 09:45 实盘 → full16；V2 停牌/临停或今日首根 >=10:45 → halt12；盘前按近 20 日惯例
  let template = 'halt12';
  const todayBars = todayObj ? todayObj.bars : [];
  if (todayBars.some((b) => b.slot === '09:45')) {
    template = 'full16';
  } else if (todayBars.length > 0 && todayBars[0].slot >= '10:45') {
    template = 'halt12';
  } else if (v2 && (v2.halted || v2.pendingResume)) {
    template = 'halt12';
  } else {
    const recent20 = ownDaysAll.filter((d) => d.day < activeDate && d.template !== 'partial').slice(-20);
    const h12 = recent20.filter((d) => d.template === 'halt12').length;
    const f16 = recent20.filter((d) => d.template === 'full16').length;
    template = h12 >= f16 ? 'halt12' : 'full16';
  }

  const templateSlots = template === 'halt12' ? cfg15.slotsHalt12 : cfg15.slotsFull16;
  const completedBars = todayBars.filter((b) => templateSlots.includes(b.slot));
  const m = completedBars.length;
  const remainingSlots = templateSlots.slice(m);

  // 盘面态
  let sessionState = 'closed';
  const bjtMin = Number.isFinite(Number(opts.bjtMin)) ? Number(opts.bjtMin) : null;
  if (m >= templateSlots.length) {
    sessionState = 'closed';
  } else if (m === 0) {
    if (bjtMin != null && bjtMin >= 570 && bjtMin < 635 && template === 'halt12') sessionState = 'awaiting_resume';
    else sessionState = 'pre_open';
  } else {
    sessionState = bjtMin != null && bjtMin >= 900 ? 'closed' : 'trading';
  }

  // 构建 16 槽位实盘部分
  const slotsOut = [];
  const barBySlot = new Map(completedBars.map((b) => [b.slot, b]));
  const nextSlot = remainingSlots[0] || null;
  for (const s of cfg15.slotsFull16) {
    if (template === 'halt12' && !cfg15.slotsHalt12.includes(s)) {
      slotsOut.push({ slot: s, kind: 'halted' });
    } else if (barBySlot.has(s)) {
      const b = barBySlot.get(s);
      slotsOut.push({
        slot: s, kind: 'actual',
        open: fmt(b.open), high: fmt(b.high), low: fmt(b.low), close: fmt(b.close), volume: b.volume,
      });
    } else if (s === nextSlot && sessionState === 'trading' && spotPrice) {
      slotsOut.push({ slot: s, kind: 'forming', price: fmt(spotPrice) });
    }
  }

  // 历史候选日（只取当日之前的完整同模板日，partial 剔除）
  let histPool = ownDaysAll.filter((d) => d.day < activeDate && d.template === template);
  let templateFallback = false;
  if (template === 'full16' && histPool.length < cfg15.minHits && m >= 4) {
    // 仅比较 10:45 之后槽位借用 halt12 日
    histPool = ownDaysAll.filter((d) => d.day < activeDate && (d.template === 'halt12' || d.template === 'full16'));
    templateFallback = true;
  }

  const pooledPeers = [];
  const ownDayCount = ownDaysAll.filter((d) => d.day < activeDate && d.template !== 'partial').length;
  const allowedPeers = cfg15.peerPool[code] || [];
  const peerBarsMap = opts.peerBarsMap || {};

  // 执行匹配的辅助函数（盘后 m===templateSlots.length 时同样匹配全天形态以输出 Top-4 历史相似日）
  const scorePool = (pool) => {
    const scored = [];
    if (!pool.length) return scored;

    // 构造查询向量
    const prevTail = prevDayObj && prevDayObj.bars.length >= 4 ? prevDayObj.bars.slice(-4) : null;
    if (m === 0) {
      // 盘前 / 临停待复牌：昨日尾盘 4 根 + V2 开盘跳空
      if (!prevTail) return scored;
      const qTail = prevTail.map((b) => b.close);
      const qGap = v2 && Number.isFinite(v2.adjEstPct) ? v2.adjEstPct : 0;
      const gapSds = pool.map((d) => d.openGapPct).filter(Number.isFinite);
      const gapSd = sampleMeanStd(gapSds).std || 1.0;
      const gapTol = Math.max(cfg15.preOpenGapMinTolPct, cfg15.preOpenGapSigmaMult * gapSd);

      for (let idx = 1; idx < pool.length; idx++) {
        const d = pool[idx];
        const dPrev = pool[idx - 1];
        if (!dPrev || dPrev.bars.length < 4) continue;
        if (d.openGapPct != null && Math.abs(d.openGapPct - qGap) > gapTol * 1.8) continue;
        const cTail = dPrev.bars.slice(-4).map((b) => b.close);
        const rTail = pearson(qTail, cTail);
        const sShape = rTail != null ? Math.max(0, rTail) : 0.4;
        const sGap = d.openGapPct != null ? Math.exp(-Math.abs(d.openGapPct - qGap) / Math.max(gapTol, 0.3)) : 0.5;
        const score = 0.5 * sShape + 0.5 * sGap;
        if (score >= 0.45) scored.push({ dayObj: d, score, sigRatio: 1 });
      }
      return scored;
    }

    if (m === 1) {
      // 昨日末 4 根 + 今日首根拼 5 根
      if (!prevTail) return scored;
      const ref0 = prevTail[0].close;
      const q5 = prevTail.map((b) => b.close / ref0 - 1).concat([completedBars[0].close / prevClose - 1]);
      for (let idx = 1; idx < pool.length; idx++) {
        const d = pool[idx];
        const dPrev = pool[idx - 1];
        if (!dPrev || dPrev.bars.length < 4 || !d.bars.length) continue;
        const dRef0 = dPrev.bars[0].close;
        const dPrevC = d.prevClose || dPrev.bars[dPrev.bars.length - 1].close;
        const c5 = dPrev.bars.slice(-4).map((b) => b.close / dRef0 - 1).concat([d.bars[0].close / dPrevC - 1]);
        const r = pearson(q5, c5);
        if (r == null || r < 0.5) continue;
        scored.push({ dayObj: d, score: r, sigRatio: 1 });
      }
      return scored;
    }

    // m >= 2：同槽位前 m 根匹配
    const qDay = { bars: completedBars, prevClose };
    const qVec = dayReturnVec(qDay, m);
    const qDetr = detrend(qVec.closes);
    const qTrend = qVec.closes[m - 1] - qVec.closes[0];
    const flatTol = cfg15.gate.flatTrendPct / 100;

    for (const d of pool) {
      // 按槽位标签对齐（严禁下标盲对齐）
      const aligned = [];
      for (let k = 0; k < m; k++) {
        const found = d.bars.find((b) => b.slot === completedBars[k].slot);
        if (!found) break;
        aligned.push(found);
      }
      if (aligned.length !== m) continue;
      const dVec = dayReturnVec({ bars: aligned, prevClose: d.prevClose }, m);
      const dTrend = dVec.closes[m - 1] - dVec.closes[0];
      if (qTrend * dTrend < 0 && (Math.abs(qTrend) >= flatTol || Math.abs(dTrend) >= flatTol)) continue;

      const rRaw = m >= 3 ? pearson(qVec.closes, dVec.closes) : cosineSim(qVec.rets, dVec.rets);
      if (rRaw == null || rRaw < cfg15.gate.rRawMin) continue;
      const rDetr = m >= 4 ? pearson(qDetr, detrend(dVec.closes)) : rRaw;
      if (m >= 4 && (rDetr == null || rDetr < cfg15.gate.rDetrMin)) continue;

      const sShape = Math.max(0, 0.45 * rRaw + 0.55 * (rDetr != null ? rDetr : rRaw));
      const sBar = Math.max(0, 0.7 * cosineSim(qVec.rets, dVec.rets) + 0.3 * cosineSim(qVec.bodies, dVec.bodies));
      const sVol = Math.exp(-Math.abs(Math.log(qVec.sigma / dVec.sigma)));
      const score = 0.48 * sShape + 0.32 * sBar + 0.20 * sVol;
      if (score >= cfg15.minScore) {
        const sigRatio = clamp(qVec.sigma / dVec.sigma, cfg15.volScaleClip[0], cfg15.volScaleClip[1]);
        scored.push({ dayObj: d, score, sigRatio });
      }
    }
    // 仅当严格门禁不足 10 天时，放宽 rRaw/rDetr 补齐 Top-10 供盘后/盘中对照
    if (scored.length < cfg15.topK && m >= 2) {
      for (const d of pool) {
        if (scored.some((x) => x.dayObj.day === d.day)) continue;
        const aligned = [];
        for (let k = 0; k < m; k++) {
          const found = d.bars.find((b) => b.slot === completedBars[k].slot);
          if (!found) break;
          aligned.push(found);
        }
        if (aligned.length !== m) continue;
        const dVec = dayReturnVec({ bars: aligned, prevClose: d.prevClose }, m);
        const rRaw = m >= 3 ? pearson(qVec.closes, dVec.closes) : cosineSim(qVec.rets, dVec.rets);
        if (rRaw == null || rRaw < 0.25) continue;
        const rDetr = m >= 4 ? pearson(qDetr, detrend(dVec.closes)) : rRaw;
        const sShape = Math.max(0, 0.45 * rRaw + 0.55 * Math.max(0, rDetr != null ? rDetr : rRaw));
        const sBar = Math.max(0, 0.7 * cosineSim(qVec.rets, dVec.rets) + 0.3 * cosineSim(qVec.bodies, dVec.bodies));
        const sVol = Math.exp(-Math.abs(Math.log(qVec.sigma / dVec.sigma)));
        const score = 0.48 * sShape + 0.32 * sBar + 0.20 * sVol;
        if (score >= 0.28) {
          const sigRatio = clamp(qVec.sigma / dVec.sigma, cfg15.volScaleClip[0], cfg15.volScaleClip[1]);
          scored.push({ dayObj: d, score, sigRatio, relaxed: true });
        }
      }
    }
    return scored;
  };

  let scored = scorePool(histPool);

  // 仅当本标的命中 < 6 且 < 120 历史日且存在允许同指数伙伴（513100 <-> 513300）时才补充池
  if (
    remainingSlots.length > 0 &&
    scored.length < cfg15.peerPoolMinOwnDays &&
    ownDayCount < cfg15.ownOnlyAfterDays &&
    allowedPeers.length > 0
  ) {
    for (const peerCode of allowedPeers) {
      const peerRaw = peerBarsMap[peerCode];
      if (!Array.isArray(peerRaw) || !peerRaw.length) continue;
      const { days: peerDays } = classifyIntradayDays(peerRaw);
      const peerPool = peerDays.filter((d) => d.day < activeDate && d.template === template);
      const peerScored = scorePool(peerPool).map((x) => ({ ...x, fromPeer: peerCode }));
      if (peerScored.length) {
        scored = scored.concat(peerScored);
        pooledPeers.push(peerCode);
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, cfg15.topK);

  // 合成原始与锚定预测蜡烛
  let rawForecast = [];
  let anchoredForecast = null;
  let ess = 0;
  let upProbPct = null;
  let divergencePct = null;
  let divergenceAlert = false;
  let rawEndRetPct = null;
  let avgScore = 0;

  const anchorBasePrice = m > 0
    ? completedBars[m - 1].close
    : (v2 && Number.isFinite(v2.adjEstPct) ? prevClose * (1 + v2.adjEstPct / 100) : prevClose);

  if (selected.length > 0 && remainingSlots.length === 0) {
    // 盘后仍计算 ESS，便于展示当日全天形态的 Top-4 历史相似交易日
    const sMax = selected[0].score;
    const rawW = selected.map((s) => Math.exp((s.score - sMax) / cfg15.softmaxTau));
    const wSum = rawW.reduce((a, b) => a + b, 0);
    const weights = rawW.map((w) => w / wSum);
    const wSq = weights.reduce((a, w) => a + w * w, 0);
    ess = wSq > 0 ? 1 / wSq : 0;
    avgScore = weightedMean(selected.map((s) => s.score), weights) || 0;
  }

  if (remainingSlots.length > 0 && selected.length > 0) {
    const sMax = selected[0].score;
    const rawW = selected.map((s) => Math.exp((s.score - sMax) / cfg15.softmaxTau));
    const wSum = rawW.reduce((a, b) => a + b, 0);
    const weights = rawW.map((w) => w / wSum);
    const wSq = weights.reduce((a, w) => a + w * w, 0);
    ess = wSq > 0 ? 1 / wSq : 0;
    avgScore = weightedMean(selected.map((s) => s.score), weights) || 0;

    const R = remainingSlots.length;
    const rawMids = new Array(R);
    const rawLows = new Array(R);
    const rawHighs = new Array(R);
    const upWicks = new Array(R);
    const dnWicks = new Array(R);

    for (let k = 0; k < R; k++) {
      const targetSlot = remainingSlots[k];
      const rets = [];
      const uws = [];
      const dws = [];
      const ws = [];

      for (let i = 0; i < selected.length; i++) {
        const s = selected[i];
        const dBars = s.dayObj.bars;
        const barK = dBars.find((b) => b.slot === targetSlot);
        if (!barK) continue;
        const baseBar = m > 0 ? dBars.find((b) => b.slot === completedBars[m - 1].slot) : null;
        const baseP = baseBar ? baseBar.close : (s.dayObj.prevClose || dBars[0].open);
        if (!(baseP > 0)) continue;
        rets.push((barK.close / baseP - 1) * s.sigRatio);
        const bodyHi = Math.max(barK.open, barK.close);
        const bodyLo = Math.min(barK.open, barK.close);
        uws.push(bodyHi > 0 ? Math.max(0, (barK.high - bodyHi) / bodyHi) : 0);
        dws.push(bodyLo > 0 ? Math.max(0, (bodyLo - barK.low) / bodyLo) : 0);
        ws.push(weights[i]);
      }

      rawLows[k] = rets.length ? weightedQuantile(rets, ws, 0.25) : 0;
      rawMids[k] = rets.length ? weightedQuantile(rets, ws, 0.50) : 0;
      rawHighs[k] = rets.length ? weightedQuantile(rets, ws, 0.75) : 0;
      upWicks[k] = uws.length ? weightedQuantile(uws, ws, 0.50) : 0.001;
      dnWicks[k] = dws.length ? weightedQuantile(dws, ws, 0.50) : 0.001;
    }

    // 上涨概率（相对当前锚点）
    let upW = 0;
    const lastSlot = remainingSlots[R - 1];
    for (let i = 0; i < selected.length; i++) {
      const dBars = selected[i].dayObj.bars;
      const barEnd = dBars.find((b) => b.slot === lastSlot);
      const baseBar = m > 0 ? dBars.find((b) => b.slot === completedBars[m - 1].slot) : null;
      const baseP = baseBar ? baseBar.close : (selected[i].dayObj.prevClose || dBars[0].open);
      if (barEnd && baseP > 0 && barEnd.close > baseP) upW += weights[i];
    }
    upProbPct = r1(upW * 100);
    rawEndRetPct = r2(rawMids[R - 1] * 100);

    const buildCandles = (midSeq) => {
      const out = [];
      let prevC = anchorBasePrice;
      for (let k = 0; k < R; k++) {
        const c = anchorBasePrice * (1 + midSeq[k]);
        const o = prevC;
        const bodyHi = Math.max(o, c);
        const bodyLo = Math.min(o, c);
        const h = bodyHi * (1 + upWicks[k]);
        const l = Math.max(0.001, bodyLo * (1 - dnWicks[k]));
        const dUp = rawHighs[k] - rawMids[k];
        const dDn = rawMids[k] - rawLows[k];
        out.push({
          slot: remainingSlots[k],
          open: fmt(o),
          high: fmt(h),
          low: fmt(l),
          close: fmt(c),
          bandLow: fmt(anchorBasePrice * (1 + midSeq[k] - dDn)),
          bandHigh: fmt(anchorBasePrice * (1 + midSeq[k] + dUp)),
        });
        prevC = c;
      }
      return out;
    };

    rawForecast = buildCandles(rawMids);

    // 线性终点锚定到 V2 收盘目标（可选）
    if (v2 && Number.isFinite(v2.adjClosePct)) {
      const curPct = ((anchorBasePrice / prevClose) - 1) * 100;
      const yV2 = (1 + v2.adjClosePct / 100) / (1 + curPct / 100) - 1;
      const diff = yV2 - rawMids[R - 1];
      divergencePct = r2(Math.abs(diff) * 100);
      divergenceAlert = divergencePct > cfg15.divergenceAlertPct;
      const lam = opts.anchorLambda != null ? Number(opts.anchorLambda) : cfg15.anchorLambda;
      const anchoredMids = rawMids.map((rm, k) => rm + lam * ((k + 1) / R) * diff);
      anchoredForecast = buildCandles(anchoredMids);
    }
  }

  // 日内关键点位（基于近 48/80 根 15m）
  const atr15 = atrWilder(allBars, CFG.pattern.atrPeriod);
  const levels = allBars.length >= 16
    ? computeKeyLevels(allBars, atr15, null, { freq: '15m', decimals: dec })
    : { swing: null, items: [], fibAll: {} };

  const degraded = remainingSlots.length > 0 && (selected.length < cfg15.minHits || ess < cfg15.minEss);

  return {
    ok: true,
    code,
    mode: '15m',
    tradeDate: activeDate,
    prevClose: fmt(prevClose),
    spot: fmt(spotPrice || anchorBasePrice),
    template,
    templateFallback,
    sessionState,
    usHolidayClosed: !!(v2 && v2.usHolidayClosed),
    elapsedBars: m,
    v2: v2 ? {
      available: true,
      adjEstPct: v2.adjEstPct ?? null,
      adjClosePct: v2.adjClosePct ?? null,
      closeLowPct: v2.closeLowPct ?? null,
      closeHighPct: v2.closeHighPct ?? null,
      adjLivePct: v2.adjLivePct ?? null,
    } : { available: false },
    slots: slotsOut,
    forecast: {
      anchored: anchoredForecast,
      raw: rawForecast,
      rawEndRetPct,
      divergencePct,
      divergenceAlert,
      hits: selected.length,
      ess: r1(ess),
      avgScore: r3(avgScore),
      historyDays: histPool.length,
      pooledPeers,
      upProbPct,
      degraded,
      degradedReason: degraded ? `相似 15m 样本不足（命中 ${selected.length} 天 / ESS ${r1(ess)}），仅供参考` : '',
      analogs: selected.slice(0, 10).map((s, idx) => {
        const dBars = s.dayObj.bars;
        const dRef = s.dayObj.prevClose || dBars[0].open;
        const dayRetPct = dRef > 0 ? r2(((dBars[dBars.length - 1].close / dRef) - 1) * 100) : null;
        return {
          rank: idx + 1,
          day: s.dayObj.day,
          score: r3(s.score),
          dayRetPct,
          openGapPct: s.dayObj.openGapPct != null ? r2(s.dayObj.openGapPct) : null,
          peer: s.fromPeer || null,
        };
      }),
    },
    levels,
    dataQuality: {
      partialDays: ownStats.partial,
      halt12Days: ownStats.halt12,
      full16Days: ownStats.full16,
      lastBar: allBars[allBars.length - 1].date,
    },
  };
}

module.exports = {
  CFG,
  detrend,
  cosineSim,
  weightedQuantile,
  normalizeBars,
  extractPivots,
  detectPattern,
  computeKeyLevels,
  precomputeDailyFeatures,
  matchDailyAnalogs,
  analyzeDailyAnalog,
  parseTencent15mRow,
  parseSina15mRow,
  classifyIntradayDays,
  analyzeIntraday15m,
};
