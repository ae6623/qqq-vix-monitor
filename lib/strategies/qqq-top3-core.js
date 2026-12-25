'use strict';

/**
 * QQQ 三大稳健策略纯算法核心（单一事实来源）：指标、超级趋势、50-20 均线、海龟突破、
 * 共用仓位纪律、模拟、下一触发价与回测统计；数据抓取/缓存/快照组装在 lib/qqq-top3-strategy.js。
 */

const START_DATE = '2006-01-03';
const FEE_RATE = 0.0005;
const COVER_MUL = 0.95;
const MA_FILTER = 200;
const ST_ATR_PERIOD = 7;
const ST_MULTIPLIER = 1.8;
const ST_LOWER_MULTIPLIER = 1.5;
const MA_LONG = 50;
const MA_SHORT = 20;
const MA_FAST = 5;
const RSI_PERIOD = 14;
const BOLL_RSI_HIGH = 68;
const BOLL_RSI_LOW = 36;
const KDJ_PERIOD = 14;
const KDJ_HIGH = 80;
const KDJ_LOW = 24;
const KDJ_RSI_HIGH = 60;
const KDJ_RSI_LOW = 42;
const POS_PERIOD = 20;
const POS_HIGH = 0.85;
const POS_LOW = 0.16;
const TURTLE_ENTRY_HIGH = 10;
const TURTLE_EXIT_LOW = 5;
const MA_OVERHEAT_SHORT = 1.026;
const MA_OVERHEAT_LONG = 1.028;
const MA_OVERSOLD_SHORT = 0.982;
const MA_OVERSOLD_LONG = 0.98;
const TURTLE_OVERHEAT_MA20 = 1.022;
const TURTLE_OVERSOLD_MA20 = 0.988;
const PROFIT_MIN_PCT = 0.02;
const PROFIT_MIN_MULT = 1 + PROFIT_MIN_PCT;
const PROFIT_MA200_GUARD = 1.0;
const TAKE_PROFIT_REENTRY_DISCOUNT = 0.98;
const DEEP_OVERSOLD_MUL = 0.985;
const MIN_EXPOSURE = 0.4;
const MAX_EXPOSURE = 1.0;
const STEP_EXPOSURE = 0.2;
const INITIAL_EXPOSURE = 0.8;
const SAME_DIR_COOLDOWN = 10;
const ANY_DIR_COOLDOWN = 5;
const CHART_BARS = 504;
const STRATEGY_SHORT = { supertrend: '超趋', ma50_20: '均线', turtle: '海龟' };

const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const r4 = (n) => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null);
const r5 = (n) => (Number.isFinite(n) ? Math.round(n * 100000) / 100000 : null);

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + deltaDays);
  return t.toISOString().slice(0, 10);
}

function utcWeekday(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// ---------- 指标 ----------

function calcSma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcAtrWilder(bars, period = 7) {
  const n = bars.length;
  const tr = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i === 0) tr[i] = b.high - b.low;
    else {
      const pc = bars[i - 1].close;
      tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    }
  }
  const atr = new Array(n).fill(null);
  if (n < period) return atr;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  atr[period - 1] = sum / period;
  for (let i = period; i < n; i++) {
    atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
  }
  return atr;
}

function calcRsiWilder(closes, period = RSI_PERIOD) {
  const n = closes.length;
  const rsi = new Array(n).fill(null);
  if (n <= period) return rsi;
  let ag = 0;
  let al = 0;
  for (let i = 1; i < n; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0;
    const l = d < 0 ? -d : 0;
    if (i <= period) {
      ag += g / period;
      al += l / period;
      if (i === period) rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    } else {
      ag = (ag * (period - 1) + g) / period;
      al = (al * (period - 1) + l) / period;
      rsi[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    }
  }
  return rsi;
}

function calcStd(values, ma, period) {
  const n = values.length;
  const out = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    if (ma[i] == null) continue;
    let sum = 0;
    for (let k = i - period + 1; k <= i; k++) {
      const diff = values[k] - ma[i];
      sum += diff * diff;
    }
    out[i] = Math.sqrt(sum / period);
  }
  return out;
}

function calcStoch(bars, period = KDJ_PERIOD) {
  const n = bars.length;
  const rawK = new Array(n).fill(50);
  for (let i = period - 1; i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - period + 1; k <= i; k++) {
      if (bars[k].high > hi) hi = bars[k].high;
      if (bars[k].low < lo) lo = bars[k].low;
    }
    rawK[i] = hi > lo ? ((bars[i].close - lo) / (hi - lo)) * 100 : 50;
  }
  const k = calcSma(rawK, 3);
  const d = calcSma(k.map((v) => (v == null ? 50 : v)), 3);
  return { k, d };
}

function calcPos(bars, period = POS_PERIOD) {
  const n = bars.length;
  const pos = new Array(n).fill(null);
  for (let i = period - 1; i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - period + 1; k <= i; k++) {
      if (bars[k].high > hi) hi = bars[k].high;
      if (bars[k].low < lo) lo = bars[k].low;
    }
    pos[i] = hi > lo ? (bars[i].close - lo) / (hi - lo) : 0.5;
  }
  return pos;
}

function runSupertrend(bars, opts = {}) {
  const period = opts.period || ST_ATR_PERIOD;
  const upperMult = opts.multiplier || ST_MULTIPLIER;
  const lowerMult = opts.lowerMultiplier || ST_LOWER_MULTIPLIER;
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const ma5 = calcSma(closes, MA_FAST);
  const ma20 = calcSma(closes, MA_SHORT);
  const std20 = calcStd(closes, ma20, MA_SHORT);
  const rsi = calcRsiWilder(closes, RSI_PERIOD);
  const atr = calcAtrWilder(bars, period);
  const finalUpper = new Array(n).fill(null);
  const finalLower = new Array(n).fill(null);
  const line = new Array(n).fill(null);
  const dir = new Array(n).fill(null);
  const trigger = new Array(n).fill(0);

  let prevDir = 1;
  for (let i = 0; i < n; i++) {
    const c = closes[i];
    const m20 = ma20[i];
    const sd = std20[i];
    if (m20 == null || sd == null) {
      dir[i] = prevDir;
      continue;
    }
    const upper = m20 + upperMult * sd;
    const lower = m20 - lowerMult * sd;
    finalUpper[i] = upper;
    finalLower[i] = lower;

    let hot = false;
    let cold = false;
    for (let k = Math.max(0, i - 4); k <= i; k++) {
      if (finalUpper[k] != null && closes[k] >= finalUpper[k]) hot = true;
      if (rsi[k] != null && rsi[k] >= BOLL_RSI_HIGH) hot = true;
      if (finalLower[k] != null && closes[k] <= finalLower[k]) cold = true;
      if (rsi[k] != null && rsi[k] <= BOLL_RSI_LOW) cold = true;
    }
    let trig = 0;
    if (i > 0 && ma5[i] != null) {
      if (hot && c < ma5[i] && c < closes[i - 1]) trig = -1;
      else if (cold && c > ma5[i] && c > closes[i - 1]) trig = 1;
    }
    trigger[i] = trig;
    if (trig !== 0) prevDir = trig;
    dir[i] = prevDir;
    line[i] = prevDir === 1 ? upper : lower;
  }
  return { atr, std20, rsi, ma5, finalUpper, finalLower, line, dir, trigger };
}

function runMa5020(bars) {
  const closes = bars.map((b) => b.close);
  const ma20 = calcSma(closes, MA_SHORT);
  const ma50 = calcSma(closes, MA_LONG);
  const ma200 = calcSma(closes, MA_FILTER);
  const rsi = calcRsiWilder(closes, RSI_PERIOD);
  const stoch = calcStoch(bars, KDJ_PERIOD);
  const n = bars.length;
  const sig = new Array(n).fill(null);
  const trigger = new Array(n).fill(0);
  let prev = 1;
  for (let i = 0; i < n; i++) {
    let trig = 0;
    if (i >= 20 && stoch.k[i] != null && stoch.d[i] != null && stoch.k[i - 1] != null && stoch.d[i - 1] != null) {
      let overbought = false;
      let oversold = false;
      for (let k = Math.max(0, i - 4); k <= i; k++) {
        if (stoch.k[k] != null && rsi[k] != null) {
          if (stoch.k[k] >= KDJ_HIGH && rsi[k] >= KDJ_RSI_HIGH) overbought = true;
          if (stoch.k[k] <= KDJ_LOW && rsi[k] <= KDJ_RSI_LOW) oversold = true;
        }
      }
      const deadCross = stoch.k[i - 1] >= stoch.d[i - 1] && stoch.k[i] < stoch.d[i];
      const goldCross = stoch.k[i - 1] <= stoch.d[i - 1] && stoch.k[i] > stoch.d[i];
      if (overbought && deadCross && closes[i] < closes[i - 1]) trig = -1;
      else if (oversold && goldCross && closes[i] > closes[i - 1]) trig = 1;
    }
    trigger[i] = trig;
    if (trig !== 0) prev = trig;
    sig[i] = prev;
  }
  return { ma20, ma50, ma200, stochK: stoch.k, stochD: stoch.d, rsi, sig, trigger };
}

function runTurtle(bars, ind, s0) {
  const n = bars.length;
  const rsi = ind && ind.st && ind.st.rsi ? ind.st.rsi : calcRsiWilder(bars.map((b) => b.close), RSI_PERIOD);
  const pos20 = calcPos(bars, POS_PERIOD);
  const sig = new Array(n).fill(null);
  const trigger = new Array(n).fill(0);
  let turtleSignal = 1;

  for (let i = s0; i < n; i++) {
    let trig = 0;
    if (i >= POS_PERIOD + 2 && pos20[i] != null && rsi[i] != null) {
      let atTop = false;
      let atBot = false;
      for (let k = Math.max(0, i - 4); k < i; k++) {
        if (pos20[k] != null && rsi[k] != null) {
          if (pos20[k] >= POS_HIGH && rsi[k] >= KDJ_RSI_HIGH) atTop = true;
          if (pos20[k] <= POS_LOW && rsi[k] <= KDJ_RSI_LOW) atBot = true;
        }
      }
      const prev2Low = Math.min(bars[i - 1].low, bars[i - 2].low);
      const prev2High = Math.max(bars[i - 1].high, bars[i - 2].high);
      if (atTop && bars[i].close < prev2Low) trig = -1;
      else if (atBot && bars[i].close > prev2High) trig = 1;
    }
    trigger[i] = trig;
    if (trig !== 0) turtleSignal = trig;
    sig[i] = turtleSignal;
  }
  return { sig, trigger, pos20 };
}

function calcIndicators(bars) {
  const st = runSupertrend(bars);
  const ma = runMa5020(bars);
  return { closes: bars.map((b) => b.close), st, ma, atr: st.atr, rsi: st.rsi };
}

function decidePosition(kind, st, m) {
  // 四档阶梯波段仓位：40% / 60% / 80% / 100%（永不清仓，高位拐头步减 20%，低位止跌步加 20%）
  const trig = m.trigger != null ? m.trigger : m.signal;
  const allowSell = m.ma20 == null || m.close >= m.ma20;
  const allowBuy = m.ma20 == null || m.close <= m.ma20 * 1.01;
  const canSellCd = st.canSell !== false;
  const canBuyCd = st.canBuy !== false;

  if (trig === -1 && allowSell && st.exposure > MIN_EXPOSURE + 1e-6 && canSellCd) {
    const nextExp = Math.round(Math.max(MIN_EXPOSURE, st.exposure - STEP_EXPOSURE) * 100) / 100;
    return {
      target: nextExp,
      action: 'reduce',
      profitTaken: true,
      reason: `波段高位拐头减仓（${Math.round(st.exposure * 100)}% → ${Math.round(nextExp * 100)}%），锁定高点利润`,
    };
  }
  if (trig === 1 && allowBuy && st.exposure < MAX_EXPOSURE - 1e-6 && canBuyCd) {
    const nextExp = Math.round(Math.min(MAX_EXPOSURE, st.exposure + STEP_EXPOSURE) * 100) / 100;
    return {
      target: nextExp,
      action: 'add',
      profitTaken: nextExp < MAX_EXPOSURE - 1e-6,
      reason: `波段低位止跌加仓（${Math.round(st.exposure * 100)}% → ${Math.round(nextExp * 100)}%），分批低吸筹码`,
    };
  }
  return {
    target: st.exposure,
    action: 'hold',
    profitTaken: st.exposure < MAX_EXPOSURE - 1e-6,
    reason: st.exposure >= MAX_EXPOSURE - 1e-6
      ? '满仓 100% 持有，等待波段高位拐头分批止盈'
      : st.exposure <= MIN_EXPOSURE + 1e-6
        ? '防守底仓 40% 持有，等待波段低位止跌分批加仓'
        : `阶梯波段持有 ${Math.round(st.exposure * 100)}%（40%–100% 滚动高抛低吸）`,
  };
}

function badgeFor(signal, exposure) {
  const pct = Math.round((Number(exposure) || 0) * 100);
  if (pct >= 100) return '低吸区·满仓100%';
  if (pct <= 40) return '过热区·底仓40%';
  return signal === 1 ? `低吸区·阶梯${pct}%` : `过热区·阶梯${pct}%`;
}

function simulateStrategy(kind, bars, ind, opts = {}) {
  const feeRate = opts.feeRate != null ? opts.feeRate : FEE_RATE;
  const startDate = opts.startDate || START_DATE;
  const n = bars.length;
  let s0 = bars.findIndex((b) => b.date >= startDate);
  if (s0 < 0) s0 = Math.max(0, n - 1);
  if (n - s0 < 2) throw new Error('QQQ 日线数据不足以回测');

  const signalArr = new Array(n).fill(null);
  const exposureArr = new Array(n).fill(null);
  const costArr = new Array(n).fill(null);
  const nav = [];
  const dates = [];
  const actions = [];

  let exposure = INITIAL_EXPOSURE;
  let units = (exposure * (1 - feeRate)) / bars[s0].close;
  let cash = 1 - exposure;
  let cost = bars[s0].close;
  let profitTaken = exposure < MAX_EXPOSURE - 1e-6;
  let profitPrice = null;
  let lastDecision = { target: exposure, action: 'hold', reason: `初始阶梯仓位 ${Math.round(exposure * 100)}%`, profitTaken };
  let lastSellIdx = -999;
  let lastBuyIdx = -999;
  let lastAnyIdx = -999;

  const turtleRun = kind === 'turtle' ? runTurtle(bars, ind, s0) : null;

  for (let i = s0; i < n; i++) {
    const bar = bars[i];
    const close = bar.close;
    const ma20 = ind.ma.ma20[i];
    const ma50 = ind.ma.ma50[i];
    const ma200 = ind.ma.ma200[i];
    let sig;
    let trig = 0;

    if (kind === 'supertrend') {
      const raw = ind.st.dir[i];
      sig = raw == null ? 1 : raw;
      trig = ind.st.trigger ? ind.st.trigger[i] : 0;
    } else if (kind === 'ma50_20') {
      const raw = ind.ma.sig[i];
      sig = raw == null ? 1 : raw;
      trig = ind.ma.trigger ? ind.ma.trigger[i] : 0;
    } else {
      sig = turtleRun.sig[i] == null ? 1 : turtleRun.sig[i];
      trig = turtleRun.trigger ? turtleRun.trigger[i] : 0;
    }

    const canSell = (i - lastSellIdx >= SAME_DIR_COOLDOWN) && (i - lastAnyIdx >= ANY_DIR_COOLDOWN);
    const canBuy = (i - lastBuyIdx >= SAME_DIR_COOLDOWN) && (i - lastAnyIdx >= ANY_DIR_COOLDOWN);
    const decision = decidePosition(kind, { exposure, cost, profitTaken, profitPrice, canSell, canBuy }, {
      signal: sig, trigger: trig, close, ma20, ma50, ma200,
    });
    const target = decision.target;
    if (Math.abs(target - exposure) > 1e-6) {
      const price = close;
      const equity = units * price + cash;
      const curStock = units * price;
      const desiredStock = equity * target;
      if (target < exposure) {
        const sellValue = Math.max(0, curStock - desiredStock);
        const fee = sellValue * feeRate;
        units -= sellValue / price;
        cash += sellValue - fee;
        profitPrice = price;
        lastSellIdx = i;
        actions.push({
          i, date: bar.date, action: 'reduce', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      } else {
        const need = Math.max(0, desiredStock - curStock);
        const buyValue = Math.min(cash / (1 + feeRate), need);
        const fee = buyValue * feeRate;
        const oldUnits = units;
        const oldCost = cost;
        units += buyValue / price;
        cash = Math.max(0, cash - buyValue - fee);
        cost = units > 1e-12 ? (oldUnits * oldCost + buyValue) / units : price;
        lastBuyIdx = i;
        if (target >= MAX_EXPOSURE - 1e-6) profitPrice = null;
        actions.push({
          i, date: bar.date, action: 'add', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      }
      exposure = target;
      lastAnyIdx = i;
    }
    profitTaken = decision.profitTaken;
    lastDecision = decision;

    signalArr[i] = sig;
    exposureArr[i] = exposure;
    costArr[i] = cost;
    const equity = units * bar.close + cash;
    nav.push(equity);
    dates.push(bar.date);
  }

  const lastIdx = n - 1;
  const lastSig = signalArr[lastIdx] == null ? 1 : signalArr[lastIdx];
  const bhUnits = (1 - feeRate) / bars[s0].close;
  const buyHoldNav = bars.slice(s0).map((b) => bhUnits * b.close);
  const latest = {
    signal: lastSig === 1 ? 'long' : 'short',
    zone: lastSig === 1 ? 'low' : 'high',
    exposure: exposureArr[lastIdx],
    positionPct: Math.round(exposureArr[lastIdx] * 100),
    cost: r2(costArr[lastIdx]),
    profitTaken: !!profitTaken,
    profitPrice: profitPrice != null ? r2(profitPrice) : null,
    badge: badgeFor(lastSig, exposureArr[lastIdx]),
    reason: lastDecision.reason,
  };
  return {
    kind, feeRate, startIndex: s0, dates, nav, buyHoldNav, actions,
    signalArr, exposureArr, costArr, latest,
  };
}

// ---------- 下一交易日预测点位 ----------

function nextMaBound(prevSum, period, mult) {
  return (mult * prevSum) / (period - mult);
}

function solveKdjCrossPrice(bars, ind) {
  const n = bars.length;
  if (n < KDJ_PERIOD + 5) return { crossPrice: null };
  const last = n - 1;
  const close = bars[last].close;
  const kPrev = ind.ma.stochK[last];
  const dPrev = ind.ma.stochD[last];
  if (kPrev == null || dPrev == null) return { crossPrice: null };
  // 次日 rawK_next(x) = (x - lo14) / (hi14 - lo14) * 100，其中窗口含最近 KDJ_PERIOD-1 根 + 次日 x
  let hiBase = -Infinity;
  let loBase = Infinity;
  for (let j = n - (KDJ_PERIOD - 1); j < n; j++) {
    if (bars[j].high > hiBase) hiBase = bars[j].high;
    if (bars[j].low < loBase) loBase = bars[j].low;
  }
  const rawKSeries = [];
  for (let i = Math.max(0, n - 5); i < n; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = Math.max(0, i - KDJ_PERIOD + 1); j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    rawKSeries.push(hi > lo ? ((bars[i].close - lo) / (hi - lo)) * 100 : 50);
  }
  const rk1 = rawKSeries[rawKSeries.length - 1] ?? 50;
  const rk2 = rawKSeries[rawKSeries.length - 2] ?? 50;
  const k1 = ind.ma.stochK[last] ?? 50;
  const k2 = ind.ma.stochK[last - 1] ?? 50;
  // K_next(x) = (rk2 + rk1 + rkNext(x)) / 3
  // D_next(x) = (k2 + k1 + K_next(x)) / 3
  // 令 K_next = D_next => 2 * K_next = k1 + k2 => rkNext* = 1.5*(k1 + k2) - rk1 - rk2
  const rkStar = 1.5 * (k1 + k2) - rk1 - rk2;
  if (!(rkStar >= 0 && rkStar <= 100) || !(hiBase > loBase)) return { crossPrice: null };
  const x = loBase + (rkStar / 100) * (hiBase - loBase);
  return { crossPrice: Number.isFinite(x) && x > 0 ? x : close };
}

function computeNextTriggers(kind, bars, ind, sim) {
  const n = bars.length;
  const last = n - 1;
  if (last < 0) return null;
  const close = bars[last].close;
  const dist = (level) => (level != null && Number.isFinite(level) ? r2((level / close - 1) * 100) : null);
  const closes = ind.closes;
  const ma20Val = ind.ma.ma20[last];
  const rsiVal = ind.st && ind.st.rsi ? ind.st.rsi[last] : null;

  if (kind === 'supertrend') {
    const upper = ind.st.finalUpper[last];
    const lower = ind.st.finalLower[last];
    const zone = ind.st.dir[last] === 1 ? 'low' : 'high';
    // v8 拐头触发价：次日收盘跨越 MA5 所需价格 = sum(近 4 日收盘) / 4
    let ma5TurnPrice = null;
    if (n >= MA_FAST - 1) {
      let s4 = 0;
      for (let k = n - (MA_FAST - 1); k < n; k++) s4 += closes[k];
      ma5TurnPrice = s4 / (MA_FAST - 1);
    }
    let hotActive = false;
    let coldActive = false;
    for (let k = Math.max(0, last - 3); k <= last; k++) {
      if (ind.st.finalUpper[k] != null && closes[k] >= ind.st.finalUpper[k]) hotActive = true;
      if (ind.st.rsi[k] != null && ind.st.rsi[k] >= BOLL_RSI_HIGH) hotActive = true;
      if (ind.st.finalLower[k] != null && closes[k] <= ind.st.finalLower[k]) coldActive = true;
      if (ind.st.rsi[k] != null && ind.st.rsi[k] <= BOLL_RSI_LOW) coldActive = true;
    }
    const flipPrice = hotActive && ma5TurnPrice != null
      ? Math.min(close, ma5TurnPrice)
      : coldActive && ma5TurnPrice != null
        ? Math.max(close, ma5TurnPrice)
        : (zone === 'low' ? upper : lower);
    return {
      triggerMode: 'boll_rsi_ma5',
      upperPrice: r2(upper),
      upperDistancePct: dist(upper),
      lowerPrice: r2(lower),
      lowerDistancePct: dist(lower),
      ma5TurnPrice: r2(ma5TurnPrice),
      ma5TurnDistancePct: dist(ma5TurnPrice),
      flipPrice: r2(flipPrice),
      flipDistancePct: dist(flipPrice),
      rsi14: r2(rsiVal),
      hotActive,
      coldActive,
      zone,
    };
  }
  if (kind === 'ma50_20') {
    const kVal = ind.ma.stochK ? ind.ma.stochK[last] : null;
    const dVal = ind.ma.stochD ? ind.ma.stochD[last] : null;
    let overboughtActive = false;
    let oversoldActive = false;
    for (let k = Math.max(0, last - 3); k <= last; k++) {
      const kk = ind.ma.stochK && ind.ma.stochK[k];
      const rr = ind.ma.rsi && ind.ma.rsi[k];
      if (kk != null && rr != null) {
        if (kk >= KDJ_HIGH && rr >= KDJ_RSI_HIGH) overboughtActive = true;
        if (kk <= KDJ_LOW && rr <= KDJ_RSI_LOW) oversoldActive = true;
      }
    }
    const { crossPrice } = solveKdjCrossPrice(bars, ind);
    // 兼顾 MA20 门控：低吸加仓需收盘 ≤ MA20×1.01，高位减仓需收盘 ≥ MA20
    const lowCap = ma20Val != null ? ma20Val * 1.01 : null;
    const longPrice = crossPrice != null && lowCap != null
      ? Math.min(crossPrice, lowCap)
      : (lowCap != null ? lowCap : crossPrice);
    const shortPrice = crossPrice != null && ma20Val != null
      ? Math.max(crossPrice, ma20Val)
      : (ma20Val != null ? ma20Val : crossPrice);
    return {
      triggerMode: 'kdj_rsi',
      longPrice: r2(longPrice),
      longDistancePct: dist(longPrice),
      shortPrice: r2(shortPrice),
      shortDistancePct: dist(shortPrice),
      kdjCrossPrice: r2(crossPrice),
      stochK: r2(kVal),
      stochD: r2(dVal),
      rsi14: r2(rsiVal),
      overboughtActive,
      oversoldActive,
      ma50: r2(ind.ma.ma50[last]),
      ma20: r2(ma20Val),
    };
  }
  // v8 海龟极值分位反转：近 4 日 Pos20/RSI 顶底背景 + 次日收盘跌破前 2 日低点 / 站上前 2 日高点
  const pos20Arr = calcPos(bars, POS_PERIOD);
  const pos20Now = pos20Arr[last];
  let atTopActive = false;
  let atBotActive = false;
  for (let k = Math.max(0, last - 3); k <= last; k++) {
    const pv = pos20Arr[k];
    const rr = rsiVal != null && ind.st && ind.st.rsi ? ind.st.rsi[k] : null;
    if (pv != null && rr != null) {
      if (pv >= POS_HIGH && rr >= KDJ_RSI_HIGH) atTopActive = true;
      if (pv <= POS_LOW && rr <= KDJ_RSI_LOW) atBotActive = true;
    }
  }
  const prev2Low = n >= 2 ? Math.min(bars[last].low, bars[last - 1].low) : null;
  const prev2High = n >= 2 ? Math.max(bars[last].high, bars[last - 1].high) : null;
  const maOverheatPrice = ma20Val != null ? ma20Val : null;
  const maOversoldPrice = ma20Val != null ? ma20Val * 1.01 : null;
  // 卖出反转线（跌破 prev2Low 且 ≥ MA20），低吸反转线（站上 prev2High 且 ≤ MA20×1.01）
  const shortPrice = prev2Low;
  const longPrice = prev2High;
  return {
    triggerMode: 'pos20_prev2',
    breakoutPrice: r2(prev2High),
    breakoutDistancePct: dist(prev2High),
    exitPrice: r2(prev2Low),
    exitDistancePct: dist(prev2Low),
    maOverheatPrice: r2(maOverheatPrice),
    maOversoldPrice: r2(maOversoldPrice),
    longPrice: r2(longPrice),
    longDistancePct: dist(longPrice),
    shortPrice: r2(shortPrice),
    shortDistancePct: dist(shortPrice),
    pos20Pct: pos20Now != null ? r2(pos20Now * 100) : null,
    atTopActive,
    atBotActive,
  };
}

function checkNextTrigger(kind, trig, nextClose) {
  if (!trig || !Number.isFinite(nextClose)) return null;
  if (kind === 'supertrend') {
    if (trig.hotActive && trig.ma5TurnPrice != null && nextClose < trig.ma5TurnPrice) {
      return { flip: true, zone: 'high', action: 'reduce' };
    }
    if (trig.coldActive && trig.ma5TurnPrice != null && nextClose > trig.ma5TurnPrice) {
      return { flip: true, zone: 'low', action: 'add' };
    }
    if (trig.upperPrice == null || trig.lowerPrice == null) return null;
    const prevZone = trig.zone || (nextClose >= trig.upperPrice ? 'low' : 'high');
    const nextZone = nextClose >= trig.upperPrice ? 'high' : (nextClose <= trig.lowerPrice ? 'low' : prevZone);
    return { flip: nextZone !== prevZone, zone: nextZone };
  }
  if (kind === 'ma50_20') {
    return {
      lowBuy: trig.longPrice != null && nextClose <= trig.longPrice,
      highTrim: trig.shortPrice != null && nextClose >= trig.shortPrice,
    };
  }
  if (trig.triggerMode === 'pos20_prev2') {
    return {
      lowBuy: !!(trig.atBotActive && trig.breakoutPrice != null && nextClose > trig.breakoutPrice && (trig.maOversoldPrice == null || nextClose <= trig.maOversoldPrice)),
      highTrim: !!(trig.atTopActive && trig.exitPrice != null && nextClose < trig.exitPrice && (trig.maOverheatPrice == null || nextClose >= trig.maOverheatPrice)),
    };
  }
  return {
    lowBuy: trig.exitPrice != null && trig.maOversoldPrice != null
      && nextClose < trig.exitPrice && nextClose <= trig.maOversoldPrice,
    highTrim: trig.breakoutPrice != null && trig.maOverheatPrice != null
      && nextClose > trig.breakoutPrice && nextClose >= trig.maOverheatPrice,
  };
}

// ---------- 统计与图表 ----------

function maxDrawdown(nav) {
  let peak = nav[0] || 0;
  let mdd = 0;
  for (const v of nav) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = v / peak - 1;
      if (dd < mdd) mdd = dd;
    }
  }
  return mdd;
}

function drawdownSeries(nav) {
  let peak = nav[0] || 0;
  const out = new Array(nav.length);
  for (let i = 0; i < nav.length; i++) {
    const v = nav[i];
    if (v > peak) peak = v;
    out[i] = peak > 0 ? v / peak - 1 : 0;
  }
  return out;
}

function annualizedOf(nav, startIdx, endIdx) {
  if (endIdx == null || startIdx == null || endIdx <= startIdx) return null;
  const a = nav[startIdx];
  const b = nav[endIdx];
  if (!(a > 0) || !(b > 0)) return null;
  const periods = endIdx - startIdx;
  return Math.pow(b / a, 252 / periods) - 1;
}

function yearlyReturns(dates, nav) {
  const out = {};
  let prevEnd = 1;
  let i = 0;
  while (i < dates.length) {
    const year = dates[i].slice(0, 4);
    let j = i;
    while (j + 1 < dates.length && dates[j + 1].slice(0, 4) === year) j += 1;
    const end = nav[j];
    out[year] = prevEnd > 0 ? end / prevEnd - 1 : null;
    prevEnd = end;
    i = j + 1;
  }
  return out;
}

function computeStats(dates, nav, bhNav) {
  const n = nav.length;
  const mdd = maxDrawdown(nav);
  const ann = annualizedOf(nav, 0, n - 1);
  let beatYears = null;
  if (Array.isArray(bhNav) && bhNav.length === nav.length) {
    const ys = yearlyReturns(dates, nav);
    const by = yearlyReturns(dates, bhNav);
    let beat = 0;
    for (const y of Object.keys(ys)) {
      if (ys[y] == null || by[y] == null) continue;
      if (ys[y] > by[y] + 1e-12) beat += 1;
    }
    beatYears = beat;
  }
  return {
    annualized: r5(ann),
    maxDrawdown: r5(mdd),
    calmar: mdd < 0 && ann != null ? r4(ann / Math.abs(mdd)) : null,
    beatYears,
  };
}

function sampleWeekly(dates, seriesList) {
  const n = dates.length;
  const mondayOf = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - dow);
    return dt.toISOString().slice(0, 10);
  };
  const idx = [];
  for (let i = 0; i < n; i++) {
    if (i === n - 1 || mondayOf(dates[i]) !== mondayOf(dates[i + 1])) idx.push(i);
  }
  if (!idx.length || idx[0] !== 0) idx.unshift(0);
  return {
    dates: idx.map((i) => dates[i]),
    lists: seriesList.map((arr) => idx.map((i) => arr[i])),
  };
}

function buildChartData(bars, ind, sims, levels) {
  const n = bars.length;
  const start = Math.max(0, n - CHART_BARS);
  const dates = [];
  const close = [];
  const ma20 = [];
  const ma50 = [];
  const ma200 = [];
  const supertrend = [];
  const donchian10H = [];
  const donchian5L = [];
  for (let i = start; i < n; i++) {
    dates.push(bars[i].date);
    close.push(r2(bars[i].close));
    ma20.push(r2(ind.ma.ma20[i]));
    ma50.push(r2(ind.ma.ma50[i]));
    ma200.push(r2(ind.ma.ma200[i]));
    supertrend.push(r2(ind.st.line[i]));
    let hi = null;
    if (i >= 9) {
      hi = -Infinity;
      for (let k = i - 9; k <= i; k++) if (bars[k].high > hi) hi = bars[k].high;
    }
    let lo = null;
    if (i >= 4) {
      lo = Infinity;
      for (let k = i - 4; k <= i; k++) if (bars[k].low < lo) lo = bars[k].low;
    }
    donchian10H.push(r2(hi));
    donchian5L.push(r2(lo));
  }
  const states = {};
  const signals = {};
  for (const kind of ['supertrend', 'ma50_20', 'turtle']) {
    const sim = sims[kind];
    const sigArr = [];
    const expArr = [];
    for (let i = start; i < n; i++) {
      sigArr.push(sim.signalArr[i] === 1 ? 'long' : 'short');
      expArr.push(Math.round((sim.exposureArr[i] || 0) * 100));
    }
    states[kind] = { signal: sigArr, exposure: expArr };
    signals[kind] = (sim.actions || [])
      .filter((a) => a.date >= dates[0])
      .map((a) => {
        const i = a.i - start;
        const bar = bars[a.i];
        const m200 = ind.ma.ma200[a.i];
        return {
          ...a,
          i,
          action: a.action === 'add' ? 'buy' : 'sell',
          strategyKey: kind,
          strategyShort: STRATEGY_SHORT[kind] || kind,
          targetPos: a.positionPct != null ? a.positionPct : null,
          belowMa200: !!(bar && m200 != null && bar.close < m200),
        };
      });
  }
  return { dates, close, ma20, ma50, ma200, supertrend, donchian10H, donchian5L, states, signals, levels };
}

function buildRegime({ close, ma20, ma50, ma200, supertrend, longCount }) {
  const numOrNull = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const c = numOrNull(close);
  const m20 = numOrNull(ma20);
  const m50 = numOrNull(ma50);
  const m200 = numOrNull(ma200);
  const st = numOrNull(supertrend);
  const lc = Number.isFinite(Number(longCount)) ? Number(longCount) : 0;
  const fmt = (v) => (v != null ? `$${r2(v)}` : '—');
  const aboveMa200 = c != null && m200 != null && c >= m200;
  const reboundCond = (m50 != null && c >= m50) || (st != null && c >= st) || lc >= 1;
  const base = {
    close: r2(c),
    ma200: r2(m200),
    ma50: r2(m50),
    ma20: r2(m20),
    supertrend: r2(st),
    ma200DistancePct: c != null && m200 != null && m200 > 0 ? r2((c / m200 - 1) * 100) : null,
    longCount: lc,
    aboveMa200,
  };
  if (aboveMa200) {
    return {
      ...base,
      key: 'bull',
      tone: 'up',
      label: 'MA200 上方 · 多头趋势',
      summary: `处于 MA200（${fmt(m200)}）上方牛市趋势区；四档阶梯波段永不清仓（40%–100% 滚动高抛低吸），高位拐头且收盘 ≥ MA20（${fmt(m20)}）步减 20%，低位止跌且收盘 ≤ MA20×1.01 步加 20%`,
      confirmLevel: r2(m200),
      defenseLevel: r2(m20),
    };
  }
  if (c != null && m200 != null && c < m200 && reboundCond) {
    return {
      ...base,
      key: 'rebound',
      tone: 'warn',
      label: 'MA200 下方 · 右侧反弹修复',
      summary: `当前属反弹修复而非趋势反转；站稳 MA200（${fmt(m200)}）确认反转，四档阶梯（40%–100%）逢超卖止跌可步加 20%，高位拐头且站上 MA20（${fmt(m20)}）步减 20% 锁利`,
      confirmLevel: r2(m200),
      defenseLevel: r2(m20 != null ? m20 : st),
    };
  }
  return {
    ...base,
    key: 'defense',
    tone: 'down',
    label: 'MA200 下方 · 弱势防守区',
    summary: `处于弱势防守区间，三策略四档阶梯永不清仓（40%–100% 滚动做 T）；关注 MA20（${fmt(m20)}）企稳与低位止跌拐头信号，同向冷却 ${SAME_DIR_COOLDOWN} 日 / 反向冷却 ${ANY_DIR_COOLDOWN} 日`,
    confirmLevel: r2(m200),
    defenseLevel: r2(m20),
  };
}

function normalizeSnapshotPayload(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  const w = data.chart && data.chart.window2y;
  if (w && w.signals) {
    const closeArr = Array.isArray(w.close) ? w.close : [];
    const ma200Arr = Array.isArray(w.ma200) ? w.ma200 : [];
    const signals = {};
    for (const kind of ['supertrend', 'ma50_20', 'turtle']) {
      const list = Array.isArray(w.signals[kind]) ? w.signals[kind] : [];
      signals[kind] = list.map((s) => {
        const i = s.i;
        const below = s.belowMa200 != null
          ? !!s.belowMa200
          : (Number.isFinite(Number(closeArr[i])) && Number.isFinite(Number(ma200Arr[i]))
            ? Number(closeArr[i]) < Number(ma200Arr[i])
            : false);
        return {
          ...s,
          action: s.action === 'add' || s.action === 'buy' ? 'buy' : (s.action === 'reduce' || s.action === 'sell' ? 'sell' : s.action),
          strategyKey: s.strategyKey || kind,
          strategyShort: s.strategyShort || STRATEGY_SHORT[kind] || kind,
          targetPos: s.targetPos != null ? s.targetPos : (s.positionPct != null ? s.positionPct : null),
          belowMa200: below,
        };
      });
    }
    out.chart = { ...data.chart, window2y: { ...w, signals } };
  }
  if (!out.regime && out.latest) {
    const latest = out.latest;
    const strategies = latest.strategies || {};
    const longCount = ['supertrend', 'ma50_20', 'turtle']
      .filter((k) => strategies[k] && strategies[k].signal === 'long').length;
    const w2 = out.chart && out.chart.window2y;
    const stArr = w2 && w2.supertrend;
    const stLast = Array.isArray(stArr) && stArr.length
      ? stArr[stArr.length - 1]
      : (w2 && w2.levels && w2.levels.supertrendFlip);
    out.regime = buildRegime({
      close: latest.close,
      ma20: latest.ma20,
      ma50: latest.ma50,
      ma200: latest.ma200,
      supertrend: stLast,
      longCount,
    });
  }
  return out;
}

function buildBacktestOutput(sims) {
  const base = sims.supertrend;
  const dates = base.dates;
  const kinds = ['supertrend', 'ma50_20', 'turtle'];
  const bhNav = base.buyHoldNav;
  const bhDd = drawdownSeries(bhNav);
  const navArrays = [bhNav];
  const ddArrays = [bhDd];
  for (const kind of kinds) {
    navArrays.push(sims[kind].nav);
    ddArrays.push(drawdownSeries(sims[kind].nav));
  }
  const sampledNav = sampleWeekly(dates, navArrays);
  const sampledDd = sampleWeekly(dates, ddArrays);
  const out = {
    sample: 'weekly',
    dates: sampledNav.dates,
    buyHold: {
      name: '一直拿着 QQQ',
      nav: sampledNav.lists[0].map((v) => r4(v)),
      drawdown: sampledDd.lists[0].map((v) => r5(v)),
      stats: computeStats(dates, bhNav, null),
    },
    strategies: {},
  };
  kinds.forEach((kind, idx) => {
    out.strategies[kind] = {
      name: kind === 'supertrend' ? '超级趋势' : kind === 'ma50_20' ? '50-20 均线' : '海龟突破',
      nav: sampledNav.lists[idx + 1].map((v) => r4(v)),
      drawdown: sampledDd.lists[idx + 1].map((v) => r5(v)),
      stats: computeStats(dates, sims[kind].nav, bhNav),
    };
  });
  return out;
}

function buildRules(bars, ind, sims) {
  const n = bars.length;
  const last = n - 1;
  const close = bars[last].close;
  const ma5 = ind.st && ind.st.ma5 ? ind.st.ma5[last] : null;
  const ma20 = ind.ma.ma20[last];
  const rsi = ind.st && ind.st.rsi ? ind.st.rsi[last] : null;
  const stochK = ind.ma && ind.ma.stochK ? ind.ma.stochK[last] : null;
  const stochD = ind.ma && ind.ma.stochD ? ind.ma.stochD[last] : null;
  const pos20Arr = calcPos(bars, POS_PERIOD);
  const pos20 = pos20Arr[last];
  const lv = (v) => (v != null && Number.isFinite(Number(v)) ? `$${r2(Number(v))}` : '—');
  const gateChecks = (kind) => {
    const latest = sims[kind].latest;
    const exposure = latest.exposure;
    const allowSell = ma20 == null || close >= ma20;
    const allowBuy = ma20 == null || close <= ma20 * 1.01;
    const pctVal = Math.round(exposure * 100);
    return [
      {
        label: `高位减仓门控：收盘 ${lv(close)} ≥ MA20（${lv(ma20)}）且仓位 > ${Math.round(MIN_EXPOSURE * 100)}%（步减 ${Math.round(STEP_EXPOSURE * 100)}%）`,
        pass: allowSell && exposure > MIN_EXPOSURE + 1e-6,
      },
      {
        label: `低位加仓门控：收盘 ${lv(close)} ≤ MA20×1.01（${lv(ma20 != null ? ma20 * 1.01 : null)}）且仓位 < 100%（步加 ${Math.round(STEP_EXPOSURE * 100)}%）`,
        pass: allowBuy && exposure < MAX_EXPOSURE - 1e-6,
      },
      {
        label: `当前阶梯仓位 ${pctVal}%（40% / 60% / 80% / 100% 滚动高抛低吸，永不清仓）`,
        pass: pctVal >= 40 && pctVal <= 100,
      },
    ];
  };

  const stUpper = ind.st.finalUpper[last];
  const stLower = ind.st.finalLower[last];
  const prev2Low = n >= 3 ? Math.min(bars[last - 1].low, bars[last - 2].low) : null;
  const prev2High = n >= 3 ? Math.max(bars[last - 1].high, bars[last - 2].high) : null;

  return {
    supertrend: {
      formula: `四档阶梯波段（BOLL+RSI 拐头）：上轨 = MA20 + ${ST_MULTIPLIER}σ，下轨 = MA20 − ${ST_LOWER_MULTIPLIER}σ。近 5 日触及上轨或 RSI(${RSI_PERIOD}) ≥ ${BOLL_RSI_HIGH} 后跌破 MA5 收阴 → 减仓 20%；近 5 日触及下轨或 RSI ≤ ${BOLL_RSI_LOW} 后站上 MA5 收阳 → 加仓 20%。40%–100% 永不清仓。`,
      checks: [
        { label: `布林轨道：上轨 ${lv(stUpper)} / 下轨 ${lv(stLower)} · MA5 ${lv(ma5)}`, pass: ma5 != null },
        { label: `RSI(${RSI_PERIOD}) = ${rsi != null ? r2(rsi) : '—'}（过热 ≥ ${BOLL_RSI_HIGH} / 超卖 ≤ ${BOLL_RSI_LOW}）`, pass: rsi != null && (rsi >= BOLL_RSI_HIGH || rsi <= BOLL_RSI_LOW) },
        ...gateChecks('supertrend'),
      ],
    },
    ma50_20: {
      formula: `四档阶梯波段（KDJ 超买超卖拐点）：近 5 日 K(${KDJ_PERIOD},3) ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH} 后 K/D 死叉收阴 → 减仓 20%；近 5 日 K ≤ ${KDJ_LOW} 且 RSI ≤ ${KDJ_RSI_LOW} 后 K/D 金叉收阳 → 加仓 20%。40%–100% 永不清仓。`,
      checks: [
        { label: `Stochastic K=${stochK != null ? r2(stochK) : '—'} / D=${stochD != null ? r2(stochD) : '—'}（超买 ≥ ${KDJ_HIGH} / 超卖 ≤ ${KDJ_LOW}）`, pass: stochK != null && (stochK >= KDJ_HIGH || stochK <= KDJ_LOW) },
        { label: `RSI(${RSI_PERIOD}) = ${rsi != null ? r2(rsi) : '—'}（高位 ≥ ${KDJ_RSI_HIGH} / 低位 ≤ ${KDJ_RSI_LOW}）`, pass: rsi != null && (rsi >= KDJ_RSI_HIGH || rsi <= KDJ_RSI_LOW) },
        ...gateChecks('ma50_20'),
      ],
    },
    turtle: {
      formula: `四档阶梯波段（${POS_PERIOD} 日极值分位反转）：近 4 日价格位于 20 日通道极高位（Pos20 ≥ ${Math.round(POS_HIGH * 100)}% 且 RSI ≥ ${KDJ_RSI_HIGH}）后跌破前 2 日低点 → 减仓 20%；位于极低位（Pos20 ≤ ${Math.round(POS_LOW * 100)}% 且 RSI ≤ ${KDJ_RSI_LOW}）后站上前 2 日高点 → 加仓 20%。40%–100% 永不清仓。`,
      checks: [
        { label: `20 日通道分位 Pos20 = ${pos20 != null ? `${Math.round(pos20 * 100)}%` : '—'}（高位 ≥ ${Math.round(POS_HIGH * 100)}% / 低位 ≤ ${Math.round(POS_LOW * 100)}%）`, pass: pos20 != null && (pos20 >= POS_HIGH || pos20 <= POS_LOW) },
        { label: `前 2 日高低点反转触发线：跌破 ${lv(prev2Low)} 见顶 / 站上 ${lv(prev2High)} 见底`, pass: prev2Low != null && prev2High != null },
        ...gateChecks('turtle'),
      ],
    },
  };
}

module.exports = {
  START_DATE, FEE_RATE, COVER_MUL, MA_FILTER,
  ST_ATR_PERIOD, ST_MULTIPLIER, ST_LOWER_MULTIPLIER, MA_LONG, MA_SHORT, MA_FAST,
  RSI_PERIOD, BOLL_RSI_HIGH, BOLL_RSI_LOW, KDJ_PERIOD, KDJ_HIGH, KDJ_LOW,
  KDJ_RSI_HIGH, KDJ_RSI_LOW, POS_PERIOD, POS_HIGH, POS_LOW,
  MA_OVERHEAT_SHORT, MA_OVERHEAT_LONG, MA_OVERSOLD_SHORT, MA_OVERSOLD_LONG,
  TURTLE_ENTRY_HIGH, TURTLE_EXIT_LOW, TURTLE_OVERHEAT_MA20, TURTLE_OVERSOLD_MA20,
  PROFIT_MIN_PCT, PROFIT_MIN_MULT, PROFIT_MA200_GUARD,
  TAKE_PROFIT_REENTRY_DISCOUNT, DEEP_OVERSOLD_MUL,
  MIN_EXPOSURE, MAX_EXPOSURE, STEP_EXPOSURE, INITIAL_EXPOSURE,
  SAME_DIR_COOLDOWN, ANY_DIR_COOLDOWN, CHART_BARS, STRATEGY_SHORT,
  r2, r4, r5,
  shiftDateStr, utcWeekday,
  calcSma, calcAtrWilder, calcRsiWilder, calcStd, calcStoch, calcPos,
  runSupertrend, runMa5020, runTurtle,
  calcIndicators, decidePosition, badgeFor, nextMaBound,
  simulateStrategy, computeNextTriggers, checkNextTrigger, maxDrawdown, drawdownSeries,
  annualizedOf, yearlyReturns, computeStats, sampleWeekly, buildChartData, buildRegime,
  normalizeSnapshotPayload, buildBacktestOutput, buildRules,
};
