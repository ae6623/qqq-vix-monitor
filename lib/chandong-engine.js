'use strict';

/**
 * 量化 · 美股买卖点分析系统 — 纯函数因果引擎（无上游/无 IO）。
 *
 * 纪律：任一时刻 t 的指标、中枢、背离与买卖点只使用 <= t 的数据；
 * 回测评估才读取 t+h 收盘价。修改算法后必须跑 scripts/test-chandong-engine.js。
 */

const HORIZONS = [5, 10, 20];
const VOL_BUCKETS = 24;
const CHANNEL_LOOKBACK = 60;
const FORCE_LOOKBACK = 15;
const LEVERAGED_SET = new Set(['TQQQ', 'SOXL']);

const SIGNAL_ORDER = ['warn_buy', 'B1', 'B2', 'B3', 'warn_sell', 'S1', 'S2', 'S3'];

const LEGACY_SIGNAL_TYPES = { pre_buy: 'warn_buy', pre_sell: 'warn_sell' };
const BREADTH_NDX_SYMBOLS = new Set(['QQQ', 'TQQQ', 'SOXL', 'NVDA', 'AAPL', 'MSFT', 'META', 'AMZN', 'GOOGL', 'AVGO', 'AMD', 'TSLA']);
const BREADTH_DISCOUNT = 0.70;

const SIGNAL_LABELS = {
  warn_buy: '预警B',
  B1: '一买 (B1) · 下轨/中枢底背离',
  B2: '二买 (B2) · 回踩红线不破',
  B3: '三买 (B3) · 突破中枢回踩确认',
  warn_sell: '预警S',
  S1: '一卖 (S1) · 上轨/顶背离滞涨',
  S2: '二卖 (S2) · 反抽红线不过',
  S3: '三卖 (S3) · 跌破中枢反抽不过',
};

const SIGNAL_META = {
  warn_buy: { side: 'buy', tier: 'warn', shortLabel: '预B', label: '预警B' },
  B1: { side: 'buy', tier: 'confirm', shortLabel: 'B1' },
  B2: { side: 'buy', tier: 'confirm', shortLabel: 'B2' },
  B3: { side: 'buy', tier: 'strong', shortLabel: 'B3' },
  warn_sell: { side: 'sell', tier: 'warn', shortLabel: '预S', label: '预警S' },
  S1: { side: 'sell', tier: 'confirm', shortLabel: 'S1' },
  S2: { side: 'sell', tier: 'confirm', shortLabel: 'S2' },
  S3: { side: 'sell', tier: 'strong', shortLabel: 'S3' },
};

function normalizeSignalType(type) {
  const raw = String(type || '');
  return LEGACY_SIGNAL_TYPES[raw] || raw;
}

function signalMeta(type) {
  const t = normalizeSignalType(type);
  if (SIGNAL_META[t]) return SIGNAL_META[t];
  return { side: t.startsWith('B') ? 'buy' : 'sell', tier: 'confirm', shortLabel: t };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null);
const r3 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1000) / 1000 : null);

function mean(arr) {
  if (!arr.length) return null;
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

function emaFull(values, period) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (period + 1);
  let prev = null;
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i]);
    if (!Number.isFinite(v)) { out[i] = prev; continue; }
    prev = prev == null ? v : v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function normalizeOrderedBars(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const t = String(row.t != null ? row.t : (row.date || row.time || '')).trim();
      const c = Number(row.c != null ? row.c : row.close);
      if (!t || !Number.isFinite(c) || c <= 0) return null;
      const o = Number(row.o != null ? row.o : row.open);
      const h = Number(row.h != null ? row.h : row.high);
      const l = Number(row.l != null ? row.l : row.low);
      const v = Number(row.v != null ? row.v : row.volume);
      return {
        t,
        o: Number.isFinite(o) && o > 0 ? o : c,
        h: Number.isFinite(h) && h > 0 ? Math.max(h, c) : c,
        l: Number.isFinite(l) && l > 0 ? Math.min(l, c) : c,
        c,
        v: Number.isFinite(v) && v > 0 ? v : 0,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
}

/* ---------------- 因果缠论中枢 ---------------- */

function buildZhongshu(bars) {
  const n = bars.length;
  const series = new Array(n).fill(null);
  const zones = [];
  const pivots = [];
  let lastZone = null;

  for (let i = 0; i < n; i++) {
    if (i >= 4) {
      const p = i - 2;
      const hp = bars[p].h;
      const lp = bars[p].l;
      const isTop = bars[p - 2].h < hp && bars[p - 1].h < hp && bars[p + 1].h < hp && bars[p + 2].h < hp;
      const isBottom = bars[p - 2].l > lp && bars[p - 1].l > lp && bars[p + 1].l > lp && bars[p + 2].l > lp;
      if (isTop || isBottom) {
        const type = isTop ? 'top' : 'bottom';
        const price = isTop ? hp : lp;
        const last = pivots[pivots.length - 1];
        if (last && last.type === type) {
          if ((type === 'top' && price > last.price) || (type === 'bottom' && price < last.price)) {
            pivots[pivots.length - 1] = { idx: p, confirmIdx: i, type, price };
          }
        } else {
          pivots.push({ idx: p, confirmIdx: i, type, price });
        }
      }
      if (pivots.length >= 4) {
        const seg = pivots.slice(-4);
        const highs = seg.filter((x) => x.type === 'top').map((x) => x.price);
        const lows = seg.filter((x) => x.type === 'bottom').map((x) => x.price);
        if (highs.length >= 1 && lows.length >= 1) {
          const zg = Math.min(...highs);
          const zd = Math.max(...lows);
          if (zg > zd) {
            const changed = !lastZone || lastZone.zg !== zg || lastZone.zd !== zd || lastZone.to !== seg[3].idx;
            lastZone = {
              from: seg[0].idx,
              to: seg[3].idx,
              confirmIdx: i,
              zg: r2(zg),
              zd: r2(zd),
            };
            if (changed) {
              zones.push({ ...lastZone });
              if (zones.length > 60) zones.shift();
            }
          }
        }
      }
    }
    series[i] = lastZone ? { ...lastZone } : null;
  }
  return { series, zones, latest: lastZone };
}

/* ---------------- 指标序列 ---------------- */

function computeIndicators(rawBars) {
  const bars = normalizeOrderedBars(rawBars);
  const n = bars.length;
  const closes = bars.map((b) => b.c);
  const highs = bars.map((b) => b.h);
  const lows = bars.map((b) => b.l);
  const volumes = bars.map((b) => b.v);
  const typical = bars.map((b) => (b.h + b.l + b.c) / 3);

  const ema8 = emaFull(closes, 8);
  const ema21 = emaFull(closes, 21);
  const ema34Typical = emaFull(typical, 34);

  const vwma20 = new Array(n).fill(null);
  for (let i = 19; i < n; i++) {
    let pv = 0;
    let volSum = 0;
    for (let j = i - 19; j <= i; j++) {
      const v = volumes[j] > 0 ? volumes[j] : 0;
      pv += closes[j] * v;
      volSum += v;
    }
    if (volSum > 0) vwma20[i] = pv / volSum;
    else vwma20[i] = mean(closes.slice(i - 19, i + 1));
  }

  const redLine = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    if (vwma20[i] != null && ema34Typical[i] != null && i >= 33) {
      redLine[i] = 0.6 * vwma20[i] + 0.4 * ema34Typical[i];
    }
  }

  const regMid = new Array(n).fill(null);
  const regUpper = new Array(n).fill(null);
  const regLower = new Array(n).fill(null);
  const channelPos = new Array(n).fill(null);
  for (let i = CHANNEL_LOOKBACK - 1; i < n; i++) {
    const m = CHANNEL_LOOKBACK;
    const ys = new Array(m);
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    for (let k = 0; k < m; k++) {
      const y = Math.log(closes[i - m + 1 + k]);
      ys[k] = y;
      sx += k;
      sy += y;
      sxx += k * k;
      sxy += k * y;
    }
    const denom = m * sxx - sx * sx;
    const slope = denom === 0 ? 0 : (m * sxy - sx * sy) / denom;
    const intercept = (sy - slope * sx) / m;
    let sse = 0;
    for (let k = 0; k < m; k++) {
      const fit = intercept + slope * k;
      sse += (ys[k] - fit) * (ys[k] - fit);
    }
    const sigma = Math.sqrt(Math.max(0, sse / m));
    const fittedEnd = intercept + slope * (m - 1);
    const mid = Math.exp(fittedEnd);
    const upper = mid * Math.exp(1.8 * sigma);
    const lower = mid * Math.exp(-1.8 * sigma);
    regMid[i] = mid;
    regUpper[i] = upper;
    regLower[i] = lower;
    const curLog = ys[m - 1];
    const loLog = Math.log(lower);
    const hiLog = Math.log(upper);
    channelPos[i] = hiLog > loLog ? clamp(((curLog - loLog) / (hiLog - loLog)) * 100, 0, 100) : 50;
  }

  const avgVol20 = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const from = Math.max(0, i - 19);
    const vols = volumes.slice(from, i + 1).filter((v) => v > 0);
    avgVol20[i] = vols.length ? mean(vols) : null;
  }

  const bullRaw = new Array(n).fill(0);
  const bearRaw = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const v = volumes[i] > 0 ? volumes[i] : 0;
    const baseVol = avgVol20[i] && avgVol20[i] > 0 ? avgVol20[i] : null;
    const volNorm = baseVol ? clamp(v / baseVol, 0.2, 5) : 1;
    if (i === 0) continue;
    // 尺度不变百分比对数收益率 × 量比：消除高价股 vs 低价股与跨年涨幅带来的绝对美元偏差
    const pctDiff = closes[i - 1] > 0 ? Math.log(closes[i] / closes[i - 1]) * 100 : 0;
    if (pctDiff > 0) bullRaw[i] = pctDiff * volNorm;
    else if (pctDiff < 0) bearRaw[i] = -pctDiff * volNorm;
  }
  const bullForce = emaFull(bullRaw, 6);
  const bearForce = emaFull(bearRaw, 6);
  const netForce = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    netForce[i] = (bullForce[i] || 0) - (bearForce[i] || 0);
  }

  const topDiv = new Array(n).fill(false);
  const bottomDiv = new Array(n).fill(false);
  for (let i = FORCE_LOOKBACK; i < n; i++) {
    const prevSliceC = closes.slice(i - FORCE_LOOKBACK, i);
    const prevSliceN = netForce.slice(i - FORCE_LOOKBACK, i);
    const prevHigh = Math.max(...prevSliceC);
    const prevLow = Math.min(...prevSliceC);
    const prevMaxNet = Math.max(...prevSliceN);
    const prevMinNet = Math.min(...prevSliceN);
    if (closes[i] >= prevHigh && prevMaxNet > 0 && netForce[i] < prevMaxNet) topDiv[i] = true;
    if (closes[i] <= prevLow && prevMinNet < 0 && netForce[i] > prevMinNet) bottomDiv[i] = true;
  }

  const zs = buildZhongshu(bars);
  return {
    bars,
    closes,
    highs,
    lows,
    volumes,
    typical,
    ema8,
    ema21,
    ema34Typical,
    vwma20,
    redLine,
    regMid,
    regUpper,
    regLower,
    channelPos,
    avgVol20,
    bullForce,
    bearForce,
    netForce,
    topDiv,
    bottomDiv,
    zhongshu: zs.series,
    zhongshuZones: zs.zones,
    latestZhongshu: zs.latest,
  };
}

/* ---------------- 量化三阶六级买卖点（严格因果） ---------------- */

function detectSignals(bars, ind) {
  const n = bars.length;
  const signals = [];
  const lastAt = {};
  const hasRecentDiv = (arr, i, lookback) => {
    for (let k = Math.max(0, i - lookback + 1); k <= i; k++) if (arr[k]) return true;
    return false;
  };
  const start = Math.max(35, Math.min(60, n - 1));
  for (let i = start; i < n; i++) {
    const close = ind.closes[i];
    const low = ind.lows[i];
    const high = ind.highs[i];
    const vol = ind.volumes[i];
    const ema8 = ind.ema8[i];
    const ema8Prev = ind.ema8[i - 1];
    const ema21 = ind.ema21[i];
    const red = ind.redLine[i];
    const pos = ind.channelPos[i];
    const net = ind.netForce[i];
    const netPrev = ind.netForce[i - 1];
    const netPrev2 = ind.netForce[i - 2];
    const zone = ind.zhongshu[i];
    const avgVol = ind.avgVol20[i];
    if (ema8 == null || ema21 == null || net == null || netPrev == null) continue;

    const crossUp = net > 0 && netPrev <= 0;
    const crossDown = net < 0 && netPrev >= 0;
    const lowZone = (pos != null && pos <= 28) || (zone && close <= zone.zd * 1.01);
    const highZone = (pos != null && pos >= 72) || (zone && close >= zone.zg * 0.99);

    let type = null;
    let reason = '';
    let reasons = [];

    // B1：低位/中枢下方 + 底背离或连续空头衰竭后首根净力道翻红
    if (lowZone && (ind.bottomDiv[i] || (crossUp && netPrev2 <= 0))) {
      type = 'B1';
      reason = ind.bottomDiv[i]
        ? '通道下轨/中枢下方出现买卖力道底背离，净力道翻红'
        : '低位连续空头衰竭后首根净力道翻红';
    }

    // B2：回踩不破主力红线/前低 + EMA8 拐头向上 + 净力道二次转强
    if (!type && red != null && ema8 > ema21) {
      const prevLow = Math.min(...ind.lows.slice(Math.max(0, i - 4), i));
      const touchedRed = low <= red * 1.035 && low >= red * 0.92 && close >= red * 0.985;
      const heldPrevLow = low >= prevLow * 0.97 && low <= prevLow * 1.03 && close >= prevLow;
      const turnUp = ema8Prev != null && ema8 > ema8Prev;
      const strengthen = net > 0 && net > netPrev && netPrev != null;
      if ((touchedRed || heldPrevLow) && turnUp && strengthen) {
        type = 'B2';
        reason = touchedRed
          ? '回踩主力红线不破 + EMA8 拐头向上 + 净力道二次转强'
          : '回踩前低不破 + EMA8 拐头向上 + 净力道二次转强';
      }
    }

    // B3：放量突破中枢上沿 ZG 后回踩不进中枢 + 站稳主力红线
    if (!type && zone && close > zone.zg && red != null && close > red && ema8 > ema21) {
      let broke = false;
      for (let k = Math.max(0, i - 5); k < i; k++) {
        const av = ind.avgVol20[k];
        if (ind.highs[k] > zone.zg && av && ind.volumes[k] > av * 1.2) { broke = true; break; }
      }
      if (broke && low > zone.zg) {
        type = 'B3';
        reason = '放量突破中枢上沿后回踩不进中枢，收盘站稳主力红线';
      }
    }

    // S1：高位/中枢上方 + 顶背离或净力道高位转弱
    if (!type && highZone && (ind.topDiv[i] || (crossDown && netPrev2 >= 0))) {
      type = 'S1';
      reason = ind.topDiv[i]
        ? '通道上轨/中枢上方出现买卖力道顶背离，滞涨转弱'
        : '高位连续多头衰竭后首根净力道翻绿';
    }

    // S2：反抽不过主力红线 + EMA8 拐头向下 + 净力道转弱
    if (!type && red != null && ema8 < ema21) {
      const touchedRed = high >= red * 0.965 && high <= red * 1.08 && close <= red * 1.015;
      const turnDown = ema8Prev != null && ema8 < ema8Prev;
      const weaken = net < 0 && net < netPrev;
      if (touchedRed && turnDown && weaken) {
        type = 'S2';
        reason = '反抽主力红线不过 + EMA8 拐头向下 + 净力道转弱';
      }
    }

    // S3：跌破中枢下沿 ZD 后反抽不过
    if (!type && zone && close < zone.zd && close < (red != null ? red : Infinity)) {
      let broke = false;
      for (let k = Math.max(0, i - 6); k < i; k++) {
        if (ind.lows[k] < zone.zd) { broke = true; break; }
      }
      if (broke && high <= zone.zd * 1.01) {
        type = 'S3';
        reason = '跌破中枢下沿后反抽不过，空头结构延续';
      }
    }

    if (type) {
      if (lastAt[type] != null && i - lastAt[type] < 4) continue;
      lastAt[type] = i;
      reasons = reason ? [reason] : [];
    } else {
      // 一阶预警：仅当同根 K 线无确认/强信号时评估，且与同类保持 4 根冷却
      const recentBottomDiv = hasRecentDiv(ind.bottomDiv, i, 5);
      const recentTopDiv = hasRecentDiv(ind.topDiv, i, 5);
      const redDefense = red != null
        && low <= red * 1.015 && close >= red * 0.985
        && !(close < red * 0.97 && avgVol && vol > avgVol * 1.2);
      const deepOversold = net <= -1.8;
      const overboughtStretch = close > ema21 * 1.06;
      const nearEma8 = Math.abs(close / ema8 - 1) <= 0.015;
      const forceDecay3 = net > 0 && netPrev != null && netPrev2 != null && net < netPrev && netPrev < netPrev2;
      const warnBuyReasons = [];
      const warnSellReasons = [];
      if (recentBottomDiv && net > netPrev) warnBuyReasons.push('买卖力道出现底背驰萌芽，净力道较前根回升');
      if (redDefense) warnBuyReasons.push('试探主力关键红线防守位，未有效放量跌破');
      if (pos != null && pos <= 22) warnBuyReasons.push('回落至通道下沿低吸观察区，等待企稳确认');
      if (deepOversold) warnBuyReasons.push('短线情绪超卖宣泄，净力道深度负值');
      if (recentTopDiv && net > 0 && net < netPrev) warnSellReasons.push('买卖力道出现顶背驰萌芽，当根净力道红柱缩短');
      if (pos != null && pos >= 80) warnSellReasons.push('逼近通道上沿阻力，警惕兑现');
      if (overboughtStretch) warnSellReasons.push('股价高于 EMA21 超 6%，短线乖离过大警惕回落');
      if (forceDecay3 && nearEma8) warnSellReasons.push('高位多头力道连续衰减，价格跌回 EMA8 附近');

      if (warnBuyReasons.length) {
        type = 'warn_buy';
        reasons = warnBuyReasons;
        reason = reasons.join('；');
      } else if (warnSellReasons.length) {
        type = 'warn_sell';
        reasons = warnSellReasons;
        reason = reasons.join('；');
      }

      if (!type) continue;
      if (lastAt[type] != null && i - lastAt[type] < 4) continue;
      lastAt[type] = i;
    }

    const meta = signalMeta(type);
    signals.push({
      idx: i,
      date: bars[i].t,
      type,
      side: meta.side,
      tier: meta.tier,
      shortLabel: meta.shortLabel,
      label: SIGNAL_LABELS[type],
      price: r2(close),
      reason,
      reasons,
      channelPos: pos != null ? r2(pos) : null,
      netForce: r3(net),
    });
  }
  return signals;
}

/* ---------------- 筹码峰 Volume Profile ---------------- */

function volumeProfile(rawBars, bucketsCount) {
  const bars = normalizeOrderedBars(rawBars);
  const nBuckets = bucketsCount || VOL_BUCKETS;
  if (!bars.length) return { buckets: [], poc: null, min: null, max: null };
  let min = Infinity;
  let max = -Infinity;
  for (const b of bars) {
    if (b.l < min) min = b.l;
    if (b.h > max) max = b.h;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { buckets: [], poc: null, min: null, max: null };
  if (max <= min) max = min + Math.max(0.01, Math.abs(min) * 0.01);
  const step = (max - min) / nBuckets;
  const vol = new Array(nBuckets).fill(0);
  for (const b of bars) {
    const v = b.v > 0 ? b.v : 1;
    const span = Math.max(b.h - b.l, step * 0.25);
    const from = clamp(Math.floor((b.l - min) / step), 0, nBuckets - 1);
    const to = clamp(Math.floor((b.h - min) / step), 0, nBuckets - 1);
    const count = to - from + 1;
    for (let k = from; k <= to; k++) vol[k] += v / count;
    if (span <= 0) vol[from] += 0;
  }
  const total = vol.reduce((a, b) => a + b, 0) || 1;
  let pocIdx = 0;
  for (let i = 1; i < nBuckets; i++) if (vol[i] > vol[pocIdx]) pocIdx = i;
  const buckets = vol.map((v, i) => ({
    i,
    low: r2(min + i * step),
    high: r2(min + (i + 1) * step),
    mid: r2(min + (i + 0.5) * step),
    vol: Math.round(v),
    pct: r2((v / total) * 100),
    isPoc: i === pocIdx,
  }));
  return {
    buckets,
    poc: buckets[pocIdx].mid,
    min: r2(min),
    max: r2(max),
    totalVol: Math.round(total),
  };
}

/* ---------------- 客观回测 ---------------- */

function backtestSignals(bars, signals, horizons) {
  const hs = Array.isArray(horizons) && horizons.length ? horizons : HORIZONS;
  const n = bars.length;
  const horizonsOut = hs.map((h) => {
    let count = 0;
    let wins = 0;
    let sumDirRet = 0;
    let buyCount = 0;
    let buyWins = 0;
    let buySumRet = 0;
    let sellCount = 0;
    let sellWins = 0;
    let sellSumRet = 0;
    for (const s of signals) {
      const j = s.idx + h;
      if (j >= n) continue;
      const ret = (bars[j].c / bars[s.idx].c - 1) * 100;
      if (!Number.isFinite(ret)) continue;
      const side = s.side || signalMeta(s.type).side;
      const win = side === 'buy' ? ret > 0 : ret < 0;
      const dirRet = side === 'buy' ? ret : -ret;
      count += 1;
      sumDirRet += dirRet;
      if (win) wins += 1;
      if (side === 'buy') { buyCount += 1; buySumRet += ret; if (win) buyWins += 1; }
      else { sellCount += 1; sellSumRet += ret; if (win) sellWins += 1; }
    }
    return {
      horizon: h,
      n: count,
      winRate: count ? r2((wins / count) * 100) : null,
      avgRet: count ? r2(sumDirRet / count) : null,
      avgDirRet: count ? r2(sumDirRet / count) : null,
      buyN: buyCount,
      buyWinRate: buyCount ? r2((buyWins / buyCount) * 100) : null,
      buyAvgRet: buyCount ? r2(buySumRet / buyCount) : null,
      sellN: sellCount,
      sellWinRate: sellCount ? r2((sellWins / sellCount) * 100) : null,
      sellAvgRet: sellCount ? r2(sellSumRet / sellCount) : null,
    };
  });

  const byType = {};
  for (const type of SIGNAL_ORDER) {
    const list = signals.filter((s) => s.type === type);
    const meta = signalMeta(type);
    byType[type] = {
      type,
      label: SIGNAL_LABELS[type],
      shortLabel: meta.shortLabel,
      tier: meta.tier,
      side: meta.side,
      count: list.length,
      horizons: hs.map((h) => {
        let cnt = 0;
        let wins = 0;
        let sum = 0;
        let sumDir = 0;
        for (const s of list) {
          const j = s.idx + h;
          if (j >= n) continue;
          const ret = (bars[j].c / bars[s.idx].c - 1) * 100;
          const win = meta.side === 'buy' ? ret > 0 : ret < 0;
          cnt += 1;
          sum += ret;
          sumDir += meta.side === 'buy' ? ret : -ret;
          if (win) wins += 1;
        }
        return {
          horizon: h,
          n: cnt,
          winRate: cnt ? r2((wins / cnt) * 100) : null,
          avgRet: cnt ? r2(sum / cnt) : null,
          avgDirRet: cnt ? r2(sumDir / cnt) : null,
        };
      }),
    };
  }
  return { horizons: horizonsOut, byType, totalSignals: signals.length };
}

/* ---------------- 综合评分 / 共振 / 仓位 ---------------- */

function classifyTrend(ind, i) {
  const close = ind.closes[i];
  const e8 = ind.ema8[i];
  const e21 = ind.ema21[i];
  const red = ind.redLine[i];
  if (e8 != null && e21 != null && red != null) {
    if (close > red && e8 > e21) return 'bull';
    if (close < red && e8 < e21) return 'bear';
    return 'neutral';
  }
  if (e8 != null && e21 != null) return e8 > e21 ? 'bull' : 'bear';
  return 'neutral';
}

function scoreTimeframe(kind, ind, i, latestSignal) {
  if (!ind || i < 0 || !ind.bars.length) return 50;
  const close = ind.closes[i];
  const e8 = ind.ema8[i];
  const e21 = ind.ema21[i];
  const e8Prev = ind.ema8[i - 1];
  const red = ind.redLine[i];
  const net = ind.netForce[i];
  const netPrev = ind.netForce[i - 1];
  const pos = ind.channelPos[i];
  const latestTier = latestSignal ? (latestSignal.tier || signalMeta(latestSignal.type).tier) : null;
  const confirmSignal = latestSignal && latestTier !== 'warn';
  let s = 0;
  if (kind === 'weekly') {
    if (e8 != null && close > e8) s += 20;
    if (e8 != null && e21 != null && e8 > e21) s += 30;
    if (red != null && close > red) s += 25;
    if (net != null && net > 0) s += 15;
    if (ind.bottomDiv[i]) s += 10;
    if (ind.topDiv[i]) s -= 10;
  } else if (kind === 'daily') {
    if (red != null && close > red) s += 25;
    if (red != null && (close / red - 1) * 100 > -2) s += 10;
    if (e8 != null && e21 != null && e8 > e21) s += 25;
    if (e8 != null && close > e8) s += 15;
    if (e8 != null && e8Prev != null && e8 > e8Prev) s += 10;
    if (pos != null && pos >= 30 && pos <= 80) s += 15;
    if (ind.bottomDiv[i]) s += 5;
    if (ind.topDiv[i]) s -= 10;
  } else if (kind === 'force') {
    if (net != null && net > 0) s += 35; else s += 5;
    if (ind.bullForce[i] > ind.bearForce[i]) s += 25;
    if (net != null && netPrev != null && net > netPrev) s += 20;
    if (ind.bottomDiv[i]) s += 20;
    if (ind.topDiv[i]) s -= 20;
    if (confirmSignal && latestSignal.side === 'buy') s += 10;
    if (confirmSignal && latestSignal.side === 'sell') s -= 10;
  } else if (kind === 'intraday') {
    if (e8 != null && close > e8) s += 20;
    if (e8 != null && e21 != null && e8 > e21) s += 25;
    if (red != null && close > red) s += 20;
    if (net != null && net > 0) s += 15;
    if (pos != null && pos < 80) s += 10;
    if (pos != null && pos > 85) s -= 10;
    if (ind.bottomDiv[i]) s += 10;
    if (ind.topDiv[i]) s -= 10;
    if (confirmSignal && latestSignal.side === 'buy') s += 10;
    if (confirmSignal && latestSignal.side === 'sell') s -= 10;
  }
  return Math.round(clamp(s, 0, 100));
}

function positionPlan(score, isLeveraged) {
  let lo;
  let hi;
  let band;
  if (score >= 80) { lo = 70; hi = 80; band = '强势进攻'; }
  else if (score >= 65) { lo = 50; hi = 60; band = '多头配置'; }
  else if (score >= 50) { lo = 25; hi = 35; band = '震荡轻仓'; }
  else { lo = 0; hi = 15; band = '防守观望'; }
  const factor = isLeveraged ? 0.6 : 1;
  const adjLo = isLeveraged ? Math.max(5, Math.round((lo * factor) / 5) * 5) : lo;
  const adjHi = Math.max(10, Math.round((hi * factor) / 5) * 5);
  let rangeLabel;
  if (score >= 50) rangeLabel = `${adjLo}%–${adjHi}%`;
  else rangeLabel = `≤${adjHi}% 防守`;
  return {
    score,
    band,
    isLeveraged: !!isLeveraged,
    leverageFactor: factor,
    minPct: adjLo,
    maxPct: adjHi,
    rangeLabel,
    badge: isLeveraged ? '杠杆ETF · 防损耗' : '',
    note: isLeveraged
      ? '杠杆 ETF 存在波动损耗，仓位上限按 0.6 系数折扣，避免长期持有磨损。'
      : '按综合分与结构给出的仓位上限，需结合个人风险预算分批执行。',
  };
}

function summarizeTimeframe(kind, bars, ind, signals) {
  const n = bars.length;
  if (!n) {
    return {
      available: false, kind, barsCount: 0, trend: 'neutral', status: '数据暂缺',
      score: 50, summary: '数据暂缺', asOf: null,
    };
  }
  const i = n - 1;
  const close = ind.closes[i];
  const prev = i > 0 ? ind.closes[i - 1] : close;
  const e8 = ind.ema8[i];
  const e21 = ind.ema21[i];
  const red = ind.redLine[i];
  const net = ind.netForce[i];
  const pos = ind.channelPos[i];
  const trend = classifyTrend(ind, i);
  const latestSignal = signals.length ? signals[signals.length - 1] : null;
  const recentSignals = signals.filter((s) => s.idx >= i - 8);
  const score = scoreTimeframe(kind, ind, i, latestSignal);
  const distToRedPct = red ? (close / red - 1) * 100 : null;
  const status = trend === 'bull' ? '多头结构' : trend === 'bear' ? '空头结构' : '震荡整理';
  let summary;
  if (kind === 'weekly') {
    summary = `周线收于 ${r2(close)}，${red != null ? (close > red ? '站上' : '低于') : '—'}主力红线${distToRedPct != null ? ` ${distToRedPct >= 0 ? '+' : ''}${r2(distToRedPct)}%` : ''}；EMA8 ${e8 != null && e21 != null && e8 > e21 ? '在 EMA21 上方' : '位于 EMA21 下方'}，${status}。`;
  } else if (kind === 'intraday') {
    summary = `30 分钟收于 ${r2(close)}，${red != null ? (close > red ? '站上' : '低于') : '—'}主力红线；EMA8/21 ${e8 != null && e21 != null && e8 > e21 ? '多头排列' : '空头排列'}，净力道${net != null && net > 0 ? '翻红' : '偏绿'}。`;
  } else {
    summary = `日线收于 ${r2(close)}，${red != null ? (close > red ? '站稳' : '跌破') : '—'}主力红线${distToRedPct != null ? `（${distToRedPct >= 0 ? '+' : ''}${r2(distToRedPct)}%）` : ''}；通道位置 ${pos != null ? Math.round(pos) : '—'}%，净力道${net != null && net > 0 ? '多头占优' : '空头占优'}。`;
  }
  return {
    available: true,
    kind,
    barsCount: n,
    asOf: bars[i].t,
    close: r2(close),
    prevClose: r2(prev),
    changePct: r2(prev ? ((close / prev) - 1) * 100 : 0),
    ema8: r2(e8),
    ema21: r2(e21),
    emaBull: e8 != null && e21 != null ? e8 > e21 : null,
    redLine: r2(red),
    distToRedPct: r2(distToRedPct),
    channelPos: pos != null ? r2(pos) : null,
    netForce: r3(net),
    bullForce: r3(ind.bullForce[i]),
    bearForce: r3(ind.bearForce[i]),
    topDiv: !!ind.topDiv[i],
    bottomDiv: !!ind.bottomDiv[i],
    trend,
    status,
    score,
    summary,
    latestSignal,
    recentSignalCount: recentSignals.length,
  };
}

/* ---------------- 图表载荷 ---------------- */

function seriesSlice(arr, start, digits) {
  const out = [];
  for (let i = start; i < arr.length; i++) {
    const v = arr[i];
    const n = v != null && Number.isFinite(Number(v)) ? Number(v) : null;
    out.push(n == null ? null : (digits === 3 ? r3(n) : r2(n)));
  }
  return out;
}

function boolSlice(arr, start) {
  const out = [];
  for (let i = start; i < arr.length; i++) out.push(!!arr[i]);
  return out;
}

function buildChartPayload(bars, ind, signals, options) {
  const opts = options || {};
  const limit = Math.max(30, Number(opts.limit) || 240);
  const n = bars.length;
  const start = Math.max(0, n - limit);
  const visible = bars.slice(start);
  const relSignal = (s) => ({ ...s, idx: s.idx - start });
  const signalsOut = signals.filter((s) => s.idx >= start).map(relSignal);
  const latestZone = ind.latestZhongshu;
  const zones = [];
  if (latestZone && latestZone.to >= start) {
    zones.push({
      from: Math.max(0, latestZone.from - start),
      to: clamp(latestZone.to - start, 0, visible.length - 1),
      zg: latestZone.zg,
      zd: latestZone.zd,
    });
  }
  const vp = volumeProfile(visible, VOL_BUCKETS);
  return {
    bars: visible.map((b) => ({ t: b.t, o: r2(b.o), h: r2(b.h), l: r2(b.l), c: r2(b.c), v: Math.round(b.v) })),
    overlay: {
      ema8: seriesSlice(ind.ema8, start, 2),
      ema21: seriesSlice(ind.ema21, start, 2),
      redLine: seriesSlice(ind.redLine, start, 2),
      mid: seriesSlice(ind.regMid, start, 2),
      upper: seriesSlice(ind.regUpper, start, 2),
      lower: seriesSlice(ind.regLower, start, 2),
      channelPos: seriesSlice(ind.channelPos, start, 2),
    },
    zones,
    signals: signalsOut,
    volumeProfile: vp,
    force: {
      bull: seriesSlice(ind.bullForce, start, 3),
      bear: seriesSlice(ind.bearForce, start, 3),
      net: seriesSlice(ind.netForce, start, 3),
      topDiv: boolSlice(ind.topDiv, start),
      bottomDiv: boolSlice(ind.bottomDiv, start),
    },
  };
}

/* ---------------- 风控 / 分批计划 / 点位天梯 ---------------- */

function buildRisk(items, daily, weekly, intraday, isLeveraged, score, latestSignal) {
  const pass = [];
  const warn = [];
  const push = (status, title, detail) => {
    const item = { title, detail, status };
    items.push(item);
    if (status === 'pass') pass.push(item);
    else if (status === 'warn') warn.push(item);
  };
  const red = daily.redLine;
  const close = daily.close;
  if (red != null) {
    if (close > red) push('pass', '站稳主力红线', `现价 ${r2(close)} 位于主力红线 ${r2(red)} 上方，偏离 ${daily.distToRedPct >= 0 ? '+' : ''}${daily.distToRedPct}%`);
    else push('warn', '跌破主力红线', `现价 ${r2(close)} 位于主力红线 ${r2(red)} 下方，偏离 ${daily.distToRedPct}%`);
  }
  if (daily.emaBull != null) {
    if (daily.emaBull) push('pass', '8/21 生命线多头排列', `EMA8 ${daily.ema8} ${daily.ema8 > daily.ema21 ? '>' : '<'} EMA21 ${daily.ema21}`);
    else push('warn', '8/21 生命线空头排列', `EMA8 ${daily.ema8} 低于 EMA21 ${daily.ema21}，右侧需等待金叉`);
  }
  if (daily.netForce != null) {
    if (daily.netForce > 0) push('pass', '买卖力道净多', `日线净力道 ${daily.netForce}，多头力道 ${daily.bullForce} > 空头力道 ${daily.bearForce}`);
    else push('warn', '买卖力道净空', `日线净力道 ${daily.netForce}，空头力道 ${daily.bearForce} 占优`);
  }
  if (daily.topDiv) push('warn', '顶背离预警', '价格创新高但净力道峰值低于前高，警惕提前拐头');
  if (daily.bottomDiv) push('pass', '底背离支撑', '价格创新低但净力道谷值高于前低，存在企稳反弹条件');
  if (daily.channelPos != null) {
    if (daily.channelPos > 80) push('warn', '通道上轨超买区', `通道位置 ${daily.channelPos}%，追高性价比低，优先等回踩`);
    else if (daily.channelPos < 20) push('pass', '通道下轨低估区', `通道位置 ${daily.channelPos}%，处于回归通道下沿`);
    else push('pass', '通道位置健康', `通道位置 ${daily.channelPos}%，位于 20%–80% 中性区间`);
  }
  if (weekly.trend === 'bull') push('pass', '周线大势偏多', weekly.summary);
  else if (weekly.trend === 'bear') push('warn', '周线大势偏空', weekly.summary);
  if (intraday.available) {
    if (intraday.trend === 'bull') push('pass', '30F 右侧配合', intraday.summary);
    else if (intraday.trend === 'bear') push('warn', '30F 右侧走弱', intraday.summary);
  } else {
    push('warn', '30F 数据暂缺', '30F 暂缺，仅以日/周线共振，右侧确认需降权');
  }
  if (isLeveraged) push('warn', '杠杆 ETF 波动损耗', '标的为杠杆 ETF，建议严格执行 0.6 仓位折扣与止损纪律');
  if (latestSignal && latestSignal.type === 'warn_buy') {
    push('warn', '预警B · 左侧预警', '出现预警B（预B）左侧预警，建议先观察等待站稳红线或净力道翻红确认B后再右侧介入');
  } else if (latestSignal && latestSignal.type === 'warn_sell') {
    push('warn', '预警S · 高位预警', '出现预警S（预S）高位预警，建议停止追高、收紧移动止盈并准备分批减仓');
  }
  if (score < 50) push('warn', '综合分处于防守区', `综合分 ${score}，优先控制仓位与回撤，不逆势加仓`);
  return { pass, warn, items };
}

function buildPlan(daily, ind, signals, zones, levels, position) {
  const i = daily.barsCount - 1;
  const close = daily.close;
  const red = daily.redLine;
  const e8 = daily.ema8;
  const e21 = daily.ema21;
  const upper = ind.regUpper[i];
  const lower = ind.regLower[i];
  const zone = ind.latestZhongshu;
  const recent = daily.barsCount;
  const highs = [];
  const lows = [];
  for (let j = Math.max(0, i - 19); j <= i; j++) {
    highs.push(ind.highs[j]);
    lows.push(ind.lows[j]);
  }
  const resistance = Math.max(...highs);
  const support = Math.min(...lows);
  const firstPrice = close > (red || 0) ? Math.min(close, (red || close) * 1.02) : close;
  const addAnchor = zone ? Math.max(zone.zg, (red || close) * 1.02) : Math.max(e8 || close, (red || close) * 1.02);
  const stopAnchor = Math.min((red || close) * 0.97, (e21 || close) * 0.98, support * 0.99);
  const takeAnchor = Math.max(upper || close, resistance);
  const batches = [
    { stage: '首仓', price: r2(firstPrice), weight: '30%', kind: 'entry', note: '站上主力红线后的右侧试仓，回踩红线不破可执行' },
    { stage: '加仓', price: r2(addAnchor), weight: '40%', kind: 'add', note: '放量突破中枢上沿或站稳 EMA8 后右侧加仓' },
    { stage: '止盈', price: r2(takeAnchor), weight: '30% / 移动止盈', kind: 'profit', note: '触及通道上轨或前高压力区分批止盈' },
    { stage: '防守止损', price: r2(stopAnchor), weight: '清仓 / 减仓', kind: 'stop', note: '收盘跌破主力红线与 21 日生命线，严格止损' },
  ];
  const latestSignal = signals.length ? signals[signals.length - 1] : null;
  if (latestSignal && latestSignal.type === 'warn_buy') {
    batches[0].note = '预B（预警B）为左侧预警，先观察等待站稳红线或净力道翻红确认B后再右侧试仓';
  } else if (latestSignal && latestSignal.type === 'warn_sell') {
    batches[2].note = '预S（预警S）为高位预警，停止追高、收紧移动止盈并准备分批减仓';
  }
  let summary;
  if (latestSignal && latestSignal.type === 'warn_buy') {
    summary = `最近信号 ${latestSignal.date} 预B（预警B · 左侧预警），建议先观察等待站稳红线或净力道翻红确认B后再右侧介入，${position.rangeLabel}仓位内分批执行。`;
  } else if (latestSignal && latestSignal.type === 'warn_sell') {
    summary = `最近信号 ${latestSignal.date} 预S（预警S · 高位预警），建议停止追高、收紧移动止盈并准备分批减仓，${position.rangeLabel}仓位内分批执行。`;
  } else if (latestSignal) {
    const sigLabel = latestSignal.shortLabel || latestSignal.type;
    summary = `最近信号 ${latestSignal.date} ${sigLabel}（${latestSignal.label}），建议${position.rangeLabel}仓位内分批执行。`;
  } else {
    summary = `当前无新触发信号，按综合定调执行，建议仓位上限 ${position.rangeLabel}。`;
  }
  return {
    first: batches[0],
    add: batches[1],
    takeProfit: batches[2],
    stopLoss: batches[3],
    batches,
    support: r2(support),
    resistance: r2(resistance),
    upper: r2(upper),
    lower: r2(lower),
    summary,
  };
}

function buildLevels(daily, ind, vp) {
  const i = daily.barsCount - 1;
  const recentHigh = Math.max(...ind.highs.slice(Math.max(0, i - 19), i + 1));
  const recentLow = Math.min(...ind.lows.slice(Math.max(0, i - 19), i + 1));
  const zone = ind.latestZhongshu;
  const levels = [];
  const add = (label, value, kind, note) => {
    if (value == null || !Number.isFinite(Number(value))) return;
    levels.push({ label, value: r2(value), kind, note: note || '' });
  };
  add('波段压力位', recentHigh, 'resistance', '近 20 根高点');
  add('通道上轨', ind.regUpper[i], 'channel-upper', '60 根回归通道 +1.8σ');
  add('当前价', daily.close, 'current', '最新收盘');
  if (zone) add('缠论中枢上沿 ZG', zone.zg, 'zhongshu', '中枢压力上沿');
  add('主力关键红线', daily.redLine, 'redline', '0.6×VWMA20 + 0.4×EMA34(枢轴)');
  add('EMA8 生命线', daily.ema8, 'ema8', '短期多空生命线');
  add('EMA21 生命线', daily.ema21, 'ema21', '中期多空生命线');
  add('筹码重心 POC', vp ? vp.poc : null, 'poc', '24 档成交量峰值价格');
  add('通道中轨', ind.regMid[i], 'channel-mid', '60 根对数回归中轨');
  if (zone) add('缠论中枢下沿 ZD', zone.zd, 'zhongshu', '中枢支撑下沿');
  add('通道下轨', ind.regLower[i], 'channel-lower', '60 根回归通道 −1.8σ');
  add('波段支撑位', recentLow, 'support', '近 20 根低点');
  levels.sort((a, b) => b.value - a.value);
  return levels;
}

/* ---------------- 扫描摘要 ---------------- */

function buildScanRow(analysis) {
  if (!analysis || analysis.available === false) return null;
  const daily = analysis.resonance && analysis.resonance.daily ? analysis.resonance.daily : {};
  const latest = analysis.signalsRecent && analysis.signalsRecent.length ? analysis.signalsRecent[0] : null;
  const latest30Raw = analysis.resonance && analysis.resonance.intraday && analysis.resonance.intraday.available !== false
    ? analysis.resonance.intraday.latestSignal
    : null;
  const latest30 = latest30Raw || null;
  const packSignal = (s) => {
    if (!s) return null;
    const meta = signalMeta(s.type);
    const type = normalizeSignalType(s.type);
    return {
      type,
      date: s.date,
      side: s.side || meta.side,
      label: s.label || SIGNAL_LABELS[type] || '',
      tier: s.tier || meta.tier,
      shortLabel: s.shortLabel || meta.shortLabel,
    };
  };
  const latestBuy = !!(latest && signalMeta(latest.type).side === 'buy');
  const latestSell = !!(latest && signalMeta(latest.type).side === 'sell');
  const latest30Buy = !!(latest30 && signalMeta(latest30.type).side === 'buy');
  const latest30Sell = !!(latest30 && signalMeta(latest30.type).side === 'sell');
  const buyZone = (analysis.score >= 65 && (analysis.resonance.daily.trend === 'bull' || latestBuy || latest30Buy) && analysis.kpis.redLine.above !== false)
    || latestBuy || latest30Buy;
  const sellZone = analysis.score < 50 || analysis.resonance.daily.trend === 'bear'
    || (analysis.kpis.channelPos != null && analysis.kpis.channelPos > 85)
    || latestSell || latest30Sell;
  const flags = {
    buy: buyZone,
    sell: sellZone,
    buy_zone: buyZone,
    sell_zone: sellZone,
    divergence: !!(analysis.kpis.topDiv || analysis.kpis.bottomDiv),
    aboveRed: !!analysis.kpis.redLine.above,
  };
  return {
    symbol: analysis.symbol,
    name: analysis.name,
    price: analysis.price,
    changePct: analysis.changePct,
    score: analysis.score,
    verdict: analysis.verdict,
    verdictTone: analysis.verdictTone,
    resonance: analysis.resonance.label,
    resonanceShort: analysis.resonance.short,
    redLine: analysis.kpis.redLine.value,
    redLineDistPct: analysis.kpis.redLine.distPct,
    channelPos: analysis.kpis.channelPos,
    netForce: analysis.kpis.force.net,
    latestSignal: packSignal(latest),
    latestSignal30m: packSignal(latest30),
    flags,
    stateLabel: flags.buy_zone ? '右侧多头' : flags.sell_zone ? '高位警戒' : flags.aboveRed ? '红线之上' : '等待信号',
    isLeveraged: analysis.isLeveraged,
    asOf: analysis.asOf,
  };
}

/* ---------------- 大盘买卖力道定锚联动 ---------------- */

function resolveBreadthAnchor(symbol, breadth) {
  if (!breadth || breadth.available === false) return null;
  const sym = String(symbol || '').toUpperCase();
  const key = BREADTH_NDX_SYMBOLS.has(sym) ? 'ndx' : 'spx';
  const raw = breadth[key];
  if (!raw || raw.available === false) return null;
  const value = Number(raw.value);
  if (!Number.isFinite(value)) return null;
  return {
    key,
    label: raw.label || (key === 'ndx' ? '纳指力道 2.0' : '标普力道 2.0'),
    value: r2(value),
    delta1d: raw.delta1d != null && Number.isFinite(Number(raw.delta1d)) ? r2(raw.delta1d) : null,
    turningDown: raw.turningDown === true,
    status: raw.status || '',
    tone: raw.tone || '',
    sourceMode: breadth.sourceMode || raw.sourceMode || '',
  };
}

function cloneRiskWithBreadth(risk, downItem, upItem) {
  const src = risk && typeof risk === 'object' ? risk : {};
  const items = (Array.isArray(src.items) ? src.items : []).filter((it) => it && it.code !== 'breadth').map((it) => ({ ...it }));
  const pass = (Array.isArray(src.pass) ? src.pass : []).filter((it) => it && it.code !== 'breadth').map((it) => ({ ...it }));
  const warn = (Array.isArray(src.warn) ? src.warn : []).filter((it) => it && it.code !== 'breadth').map((it) => ({ ...it }));
  if (downItem) {
    items.unshift(downItem);
    warn.unshift(downItem);
  }
  if (upItem) {
    items.push(upItem);
    pass.push(upItem);
  }
  return { pass, warn, items };
}

function scalePositionForBreadth(basePosition, factor) {
  const base = basePosition && typeof basePosition === 'object' ? basePosition : null;
  if (!base) return null;
  if (!(factor < 0.9999)) {
    return { ...base, breadthFactor: 1 };
  }
  const minPct = Math.max(0, r2((Number(base.minPct) || 0) * factor));
  const maxPct = Math.max(0, r2((Number(base.maxPct) || 0) * factor));
  const rangeLabel = base.score >= 50 ? `${minPct}%–${maxPct}%` : `≤${maxPct}% 防守`;
  return {
    ...base,
    minPct,
    maxPct,
    rangeLabel,
    breadthFactor: factor,
    note: `${base.note ? `${base.note} ` : ''}大盘买卖力道 2.0 偏弱拐头，建议仓位上限再乘 ${factor.toFixed(2)} 风控折扣。`,
  };
}

/**
 * 将大盘买卖力道 2.0 联动到风控审视与建议仓位。
 * 不修改传入 analysis；按 score/isLeveraged 重算基础仓位，重复调用幂等。
 */
function applyMarketBreadth(analysis, breadth) {
  if (!analysis || typeof analysis !== 'object' || analysis.available === false) return analysis;
  const anchor = resolveBreadthAnchor(analysis.symbol, breadth);
  if (!anchor) {
    return { ...analysis, breadthAnchor: { available: false } };
  }
  const down = anchor.value < 0 && anchor.turningDown === true;
  const strongUp = anchor.value >= 20 && anchor.delta1d != null && anchor.delta1d > 0;
  const deltaText = anchor.delta1d == null ? '--' : (anchor.delta1d > 0 ? `+${anchor.delta1d}` : String(anchor.delta1d));
  let downItem = null;
  let upItem = null;
  if (down) {
    downItem = {
      code: 'breadth',
      status: 'warn',
      title: '大盘买卖力道 2.0 · 偏弱拐头',
      detail: `大盘买卖力道 2.0（${anchor.value}，较上日 ${deltaText}）偏弱拐头，警惕个股假突破`,
    };
  } else if (strongUp) {
    upItem = {
      code: 'breadth',
      status: 'pass',
      title: '大盘买卖力道 2.0 · 广度多头共振',
      detail: `大盘买卖力道 2.0（+${anchor.value}）广度多头共振，支持右侧顺势持仓`,
    };
  }
  const basePosition = positionPlan(analysis.score, analysis.isLeveraged);
  const position = scalePositionForBreadth(basePosition, down ? BREADTH_DISCOUNT : 1);
  const oldRange = analysis.position && analysis.position.rangeLabel;
  let plan = analysis.plan;
  if (plan && typeof plan === 'object') {
    plan = { ...plan };
    if (oldRange && typeof plan.summary === 'string' && plan.summary.includes(oldRange)) {
      plan.summary = plan.summary.split(oldRange).join(position.rangeLabel);
    }
  }
  const breadthAnchor = {
    available: true,
    key: anchor.key,
    label: anchor.label,
    value: anchor.value,
    delta1d: anchor.delta1d,
    turningDown: anchor.turningDown,
    status: anchor.status,
    tone: anchor.tone,
    sourceMode: anchor.sourceMode,
    discountFactor: down ? BREADTH_DISCOUNT : 1,
    warning: down ? downItem.detail : '',
    confirmation: strongUp ? upItem.detail : '',
  };
  return {
    ...analysis,
    position,
    risk: cloneRiskWithBreadth(analysis.risk, downItem, upItem),
    plan,
    breadthAnchor,
  };
}

/* ---------------- 总分析 ---------------- */

function analyze(input) {
  const cfg = input || {};
  const symbol = String(cfg.symbol || 'QQQ').toUpperCase();
  const name = String(cfg.name || symbol);
  const isLeveraged = cfg.isLeveraged != null ? !!cfg.isLeveraged : LEVERAGED_SET.has(symbol);
  const dailyBars = normalizeOrderedBars(cfg.daily);
  if (dailyBars.length < 80) {
    throw new Error(`${symbol} 日线不足（${dailyBars.length} 根），无法计算量化买卖点`);
  }
  const weeklyBars = normalizeOrderedBars(cfg.weekly);
  const m30Bars = normalizeOrderedBars(cfg.min30);

  const dInd = computeIndicators(dailyBars);
  const dSignals = detectSignals(dailyBars, dInd);
  const wInd = computeIndicators(weeklyBars);
  const wSignals = detectSignals(weeklyBars, wInd);
  const mInd = m30Bars.length ? computeIndicators(m30Bars) : null;
  const mSignals = mInd ? detectSignals(m30Bars, mInd) : [];

  const lastIdx = dailyBars.length - 1;
  const close = dailyBars[lastIdx].c;
  const prevClose = lastIdx > 0 ? dailyBars[lastIdx - 1].c : close;
  const change = close - prevClose;
  const changePct = prevClose ? (change / prevClose) * 100 : 0;

  const dailySummary = summarizeTimeframe('daily', dailyBars, dInd, dSignals);
  const weeklySummary = summarizeTimeframe('weekly', weeklyBars, wInd, wSignals);
  const intradaySummary = mInd
    ? summarizeTimeframe('intraday', m30Bars, mInd, mSignals)
    : {
      available: false, kind: 'intraday', barsCount: 0, trend: 'neutral', status: '30F 暂缺',
      score: 50, summary: '30F 暂缺，仅以日/周线共振', asOf: null,
    };
  const has30 = !!mInd && m30Bars.length > 0;

  const latestDailySignal = dSignals.length ? dSignals[dSignals.length - 1] : null;
  const forceScore = scoreTimeframe('force', dInd, lastIdx, latestDailySignal);
  const parts = {
    weekly: weeklySummary.score,
    daily: dailySummary.score,
    force: forceScore,
    intraday: has30 ? intradaySummary.score : null,
  };
  const weights = { weekly: 25, daily: 30, force: 25, intraday: has30 ? 20 : 0 };
  const weightSum = weights.weekly + weights.daily + weights.force + weights.intraday;
  const rawScore = (
    parts.weekly * weights.weekly
    + parts.daily * weights.daily
    + parts.force * weights.force
    + (has30 ? parts.intraday * weights.intraday : 0)
  ) / weightSum;
  let warnAdjust = 0;
  for (const s of dSignals) {
    if (s.idx < lastIdx - 2) continue;
    const tier = s.tier || signalMeta(s.type).tier;
    if (tier !== 'warn') continue;
    if (s.type === 'warn_buy') warnAdjust += 4;
    else if (s.type === 'warn_sell') warnAdjust -= 5;
  }
  const scoreAdjust = { warn: warnAdjust };
  const score = Math.round(clamp(rawScore + warnAdjust, 0, 100));

  let verdict;
  let verdictTone;
  if (score >= 80) { verdict = '强势多头 · 右侧进攻'; verdictTone = 'up'; }
  else if (score >= 65) { verdict = '多头占优 · 回踩布防'; verdictTone = 'up'; }
  else if (score >= 50) { verdict = '震荡分歧 · 控制仓位'; verdictTone = 'warn'; }
  else { verdict = '弱势防守 · 等待企稳'; verdictTone = 'down'; }

  const position = positionPlan(score, isLeveraged);

  const wT = weeklySummary.trend;
  const dT = dailySummary.trend;
  const iT = intradaySummary.trend;
  let resonanceLabel;
  let resonanceKey;
  if (wT === 'bull' && dT === 'bull' && (!has30 || iT === 'bull')) {
    resonanceLabel = has30 ? '三周期多头共振' : '日周多头共振 · 30F 暂缺';
    resonanceKey = 'triple-bull';
  } else if ((wT === 'bull' && dT === 'bear') || (wT === 'bear' && dT === 'bull')) {
    resonanceLabel = '日周背离';
    resonanceKey = 'weekly-daily-diverge';
  } else if (wT === 'bear' && dT === 'bear') {
    resonanceLabel = '空头压制';
    resonanceKey = 'bear-pressure';
  } else if (dT === 'bull' && has30 && iT === 'bear') {
    resonanceLabel = '日线多头 · 30F 回撤';
    resonanceKey = 'daily-bull-30f-pullback';
  } else if (dT === 'bear' && has30 && iT === 'bull') {
    resonanceLabel = '日线空头 · 30F 反弹';
    resonanceKey = 'daily-bear-30f-rebound';
  } else {
    resonanceLabel = '震荡整理 · 等待共振';
    resonanceKey = 'range';
  }
  const resonanceShort = resonanceKey === 'triple-bull' ? '三周期多头共振' : resonanceLabel;

  const red = dInd.redLine[lastIdx];
  const distPct = red ? (close / red - 1) * 100 : null;
  const kpis = {
    redLine: {
      value: r2(red),
      distPct: r2(distPct),
      above: red != null ? close > red : null,
    },
    ema: {
      ema8: r2(dInd.ema8[lastIdx]),
      ema21: r2(dInd.ema21[lastIdx]),
      bull: dInd.ema8[lastIdx] != null && dInd.ema21[lastIdx] != null ? dInd.ema8[lastIdx] > dInd.ema21[lastIdx] : null,
      gapPct: dInd.ema21[lastIdx] ? r2((dInd.ema8[lastIdx] / dInd.ema21[lastIdx] - 1) * 100) : null,
    },
    channelPos: dInd.channelPos[lastIdx] != null ? r2(dInd.channelPos[lastIdx]) : null,
    channelZone: dInd.channelPos[lastIdx] == null ? '—'
      : dInd.channelPos[lastIdx] < 20 ? '下轨低估区'
        : dInd.channelPos[lastIdx] > 80 ? '上轨超买区' : '通道中枢区',
    force: {
      bull: r3(dInd.bullForce[lastIdx]),
      bear: r3(dInd.bearForce[lastIdx]),
      net: r3(dInd.netForce[lastIdx]),
      bullish: (dInd.netForce[lastIdx] || 0) > 0,
    },
    topDiv: !!dInd.topDiv[lastIdx],
    bottomDiv: !!dInd.bottomDiv[lastIdx],
  };

  const chartDaily = buildChartPayload(dailyBars, dInd, dSignals, { limit: 240 });
  const chartWeekly = buildChartPayload(weeklyBars, wInd, wSignals, { limit: 160 });
  const chart30m = has30
    ? { ...buildChartPayload(m30Bars, mInd, mSignals, { limit: 240 }), available: true, note: '' }
    : {
      available: false,
      note: '30F 暂缺，仅以日/周线共振',
      bars: [], overlay: { ema8: [], ema21: [], redLine: [], mid: [], upper: [], lower: [], channelPos: [] },
      zones: [], signals: [], volumeProfile: { buckets: [], poc: null }, force: { bull: [], bear: [], net: [], topDiv: [], bottomDiv: [] },
    };

  const vpDaily = chartDaily.volumeProfile;
  const riskItems = [];
  const risk = buildRisk(riskItems, dailySummary, weeklySummary, intradaySummary, isLeveraged, score, latestDailySignal);
  const levels = buildLevels(dailySummary, dInd, vpDaily);
  const plan = buildPlan(dailySummary, dInd, dSignals, dInd.zhongshuZones, levels, position);
  const backtest = backtestSignals(dailyBars, dSignals, HORIZONS);
  const signalsRecent = dSignals.slice(-8).reverse().map((s) => {
    const meta = signalMeta(s.type);
    return {
      date: s.date, type: s.type, side: s.side || meta.side,
      tier: s.tier || meta.tier, shortLabel: s.shortLabel || meta.shortLabel,
      label: s.label, price: s.price, reason: s.reason,
    };
  });

  const notes = [];
  notes.push('所有指标、中枢、背离与三阶买卖点均严格因果（只使用当时及历史 K 线），回测按信号出现后的第 5/10/20 根收盘评估。');
  if (!has30) notes.push('30F 暂缺：综合分已按日/周/力道权重归一化，未纳入 30 分钟右侧项。');
  if (isLeveraged) notes.push('杠杆 ETF 建议仓位上限已乘以 0.6 防损耗折扣，不可长期满仓持有。');

  const analysis = {
    available: true,
    symbol,
    name,
    updatedAt: cfg.updatedAt || new Date().toISOString(),
    asOf: dailyBars[lastIdx].t,
    price: r2(close),
    prevClose: r2(prevClose),
    change: r2(change),
    changePct: r2(changePct),
    isLeveraged,
    leverageBadge: isLeveraged ? '杠杆ETF · 防损耗' : '',
    score,
    scoreAdjust,
    scoreParts: parts,
    scoreWeights: weights,
    verdict,
    verdictTone,
    position,
    kpis,
    resonance: {
      label: resonanceLabel,
      short: resonanceShort,
      key: resonanceKey,
      has30,
      weekly: weeklySummary,
      daily: dailySummary,
      intraday: intradaySummary,
    },
    charts: {
      daily: chartDaily,
      weekly: chartWeekly,
      '30m': chart30m,
    },
    risk,
    plan,
    levels,
    backtest,
    signalsRecent,
    notes,
    sources: cfg.sources || {},
    stale: !!cfg.stale,
    errors: Array.isArray(cfg.errors) ? cfg.errors : [],
  };
  analysis.scan = buildScanRow(analysis);
  if (cfg.breadth) return applyMarketBreadth(analysis, cfg.breadth);
  return analysis;
}

module.exports = {
  HORIZONS,
  VOL_BUCKETS,
  LEVERAGED_SET,
  BREADTH_NDX_SYMBOLS,
  BREADTH_DISCOUNT,
  SIGNAL_ORDER,
  SIGNAL_LABELS,
  SIGNAL_META,
  normalizeSignalType,
  signalMeta,
  resolveBreadthAnchor,
  applyMarketBreadth,
  analyze,
  computeIndicators,
  detectSignals,
  buildZhongshu,
  volumeProfile,
  backtestSignals,
  scoreTimeframe,
  positionPlan,
  summarizeTimeframe,
  buildChartPayload,
  buildScanRow,
  normalizeOrderedBars,
};
