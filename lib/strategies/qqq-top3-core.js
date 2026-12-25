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
const ST_MULTIPLIER = 1.5;
const ST_LOWER_MULTIPLIER = 1.1;
const MA_LONG = 50;
const MA_SHORT = 20;
const MA_OVERHEAT_SHORT = 1.026;
const MA_OVERHEAT_LONG = 1.028;
const MA_OVERSOLD_SHORT = 0.982;
const MA_OVERSOLD_LONG = 0.98;
const TURTLE_ENTRY_HIGH = 10;
const TURTLE_EXIT_LOW = 5;
const TURTLE_OVERHEAT_MA20 = 1.022;
const TURTLE_OVERSOLD_MA20 = 0.988;
const PROFIT_MIN_PCT = 0.02;
const PROFIT_MIN_MULT = 1 + PROFIT_MIN_PCT;
const PROFIT_MA200_GUARD = 1.0;
const TAKE_PROFIT_REENTRY_DISCOUNT = 0.98;
const DEEP_OVERSOLD_MUL = 0.985;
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

function runSupertrend(bars, opts = {}) {
  const period = opts.period || ST_ATR_PERIOD;
  const multiplier = opts.multiplier || ST_MULTIPLIER;
  const n = bars.length;
  const closes = bars.map((b) => b.close);
  const ma20 = calcSma(closes, MA_SHORT);
  const atr = calcAtrWilder(bars, period);
  const finalUpper = new Array(n).fill(null);
  const finalLower = new Array(n).fill(null);
  const line = new Array(n).fill(null);
  const dir = new Array(n).fill(null);

  let prevDir = 1;
  for (let i = 0; i < n; i++) {
    const c = closes[i];
    const m20 = ma20[i];
    const a = atr[i];
    if (m20 == null || a == null) {
      dir[i] = prevDir;
      continue;
    }
    const upper = m20 + multiplier * a;
    const lower = m20 - ST_LOWER_MULTIPLIER * a;
    finalUpper[i] = upper;
    finalLower[i] = lower;
    // 左侧低买高卖：冲破波动率上轨过热减半(-1)，回踩波动率下轨超卖买满(+1)
    let d = prevDir;
    if (c >= upper) d = -1;
    else if (c <= lower) d = 1;
    prevDir = d;
    dir[i] = d;
    line[i] = d === 1 ? upper : lower;
  }
  return { atr, finalUpper, finalLower, line, dir };
}

function runMa5020(bars) {
  const closes = bars.map((b) => b.close);
  const ma20 = calcSma(closes, MA_SHORT);
  const ma50 = calcSma(closes, MA_LONG);
  const ma200 = calcSma(closes, MA_FILTER);
  const n = bars.length;
  const sig = new Array(n).fill(null);
  let prev = 1;
  for (let i = 0; i < n; i++) {
    const c = closes[i];
    const m20 = ma20[i];
    const m50 = ma50[i];
    if (m20 != null && m50 != null) {
      // 均线乖离低买高卖：远离均线上方过热减半(-1)，回踩均线下方超卖买满(+1)
      if (c >= m20 * MA_OVERHEAT_SHORT && c >= m50 * MA_OVERHEAT_LONG) prev = -1;
      else if (c <= m20 * MA_OVERSOLD_SHORT || c <= m50 * MA_OVERSOLD_LONG) prev = 1;
    }
    sig[i] = prev;
  }
  return { ma20, ma50, ma200, sig };
}

function runTurtle(bars, ind, s0) {
  const n = bars.length;
  const sig = new Array(n).fill(null);
  let turtleSignal = 1;

  for (let i = s0; i < n; i++) {
    const close = bars[i].close;
    const m20 = ind.ma.ma20[i];
    const prior10H = i >= TURTLE_ENTRY_HIGH ? Math.max(...bars.slice(i - TURTLE_ENTRY_HIGH, i).map((b) => b.high)) : null;
    const prior5L = i >= TURTLE_EXIT_LOW ? Math.min(...bars.slice(i - TURTLE_EXIT_LOW, i).map((b) => b.low)) : null;
    // 通道极值低买高卖：创 10 日新高且偏离均线过热减半(-1)，创 5 日新低且处于超卖区买满(+1)
    const highOverheat = prior10H != null && m20 != null && close > prior10H && close >= m20 * TURTLE_OVERHEAT_MA20;
    const lowOversold = prior5L != null && m20 != null && close < prior5L && close <= m20 * TURTLE_OVERSOLD_MA20;
    if (lowOversold) turtleSignal = 1;
    else if (highOverheat) turtleSignal = -1;
    sig[i] = turtleSignal;
  }
  return { sig };
}

function calcIndicators(bars) {
  const st = runSupertrend(bars);
  const ma = runMa5020(bars);
  return { closes: bars.map((b) => b.close), st, ma, atr: st.atr };
}

function decidePosition(kind, st, m) {
  // 左侧波段低买高卖：多头排列（MA20≥MA50）且盈利站稳 MA200 的波段高位过热减半止盈，低位超卖回踩补满（永不清仓）
  const bullAlign = m.ma20 == null || m.ma50 == null || m.ma20 >= m.ma50;
  const inProfitHigh = bullAlign
    && (st.cost <= 0 || m.close >= st.cost * PROFIT_MIN_MULT)
    && (m.ma200 == null || m.close >= m.ma200 * PROFIT_MA200_GUARD);
  if (m.signal === -1 && st.exposure > 0.5 && inProfitHigh) {
    return {
      target: 0.5, action: 'reduce', profitTaken: true,
      reason: `波段高位过热止盈（多头排列 MA20 ≥ MA50、盈利 ≥ +${Math.round(PROFIT_MIN_PCT * 100)}% 且站稳 MA200），减至半仓 50% 锁定利润`,
    };
  }
  const reentryPct = Math.round((1 - TAKE_PROFIT_REENTRY_DISCOUNT) * 100);
  const coverPct = Math.round((1 - COVER_MUL) * 100);
  let waitingLowReentry = false;
  if (m.signal === 1 && st.exposure < 1) {
    const cheaperThanSell = st.profitPrice == null || m.close <= st.profitPrice * TAKE_PROFIT_REENTRY_DISCOUNT;
    const deepOversold = m.ma20 != null && m.close <= m.ma20 * DEEP_OVERSOLD_MUL;
    if (cheaperThanSell || deepOversold) {
      return {
        target: 1, action: 'add', profitTaken: false,
        reason: cheaperThanSell
          ? `波段低位超卖回踩（低于前次止盈价 ${reentryPct}%），补至满仓 100%`
          : `超卖回踩确认（≤ MA20×${DEEP_OVERSOLD_MUL}），低位补至满仓 100%`,
      };
    }
    waitingLowReentry = true;
  }
  if (st.cost > 0 && m.close <= st.cost * COVER_MUL && st.exposure < 1) {
    return {
      target: 1, action: 'add', profitTaken: false,
      reason: `成本回撤：收盘较持仓成本 ≤ -${coverPct}%，低位补至满仓 100%`,
    };
  }
  if (waitingLowReentry) {
    return {
      target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
      reason: `等待回踩至前次止盈价下方 ${reentryPct}% 或超卖（≤ MA20×${DEEP_OVERSOLD_MUL}）低吸`,
    };
  }
  return {
    target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
    reason: st.exposure >= 0.75 ? '满仓持有，等待波段高位过热止盈' : '半仓防守，等待波段低位超卖回踩补仓',
  };
}

function badgeFor(signal, exposure) {
  if (signal === 1) return exposure >= 0.75 ? '低吸区·满仓100%' : '低吸区·半仓50%';
  return exposure >= 0.75 ? '过热区·满仓持有' : '过热区·减半50%';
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

  let units = (1 - feeRate) / bars[s0].close;
  let cash = 0;
  let exposure = 1;
  let cost = bars[s0].close;
  let profitTaken = false;
  let profitPrice = null;
  let lastDecision = { target: 1, action: 'hold', reason: '初始满仓 100%', profitTaken: false };

  const turtleRun = kind === 'turtle' ? runTurtle(bars, ind, s0) : null;

  for (let i = s0; i < n; i++) {
    const bar = bars[i];
    const close = bar.close;
    const ma20 = ind.ma.ma20[i];
    const ma50 = ind.ma.ma50[i];
    const ma200 = ind.ma.ma200[i];
    let sig;

    if (kind === 'supertrend') {
      const raw = ind.st.dir[i];
      sig = raw == null ? 1 : raw;
    } else if (kind === 'ma50_20') {
      const raw = ind.ma.sig[i];
      sig = raw == null ? 1 : raw;
    } else {
      sig = turtleRun.sig[i] == null ? 1 : turtleRun.sig[i];
    }

    const decision = decidePosition(kind, { exposure, cost, profitTaken, profitPrice }, {
      signal: sig, close, ma20, ma50, ma200,
    });
    const target = decision.target;
    const triggeredTakeProfit = target < exposure && decision.profitTaken && !profitTaken;
    if (target !== exposure) {
      const price = close;
      let fee;
      let sellValue = 0;
      let buyValue = 0;
      if (target < exposure) {
        sellValue = units * price * ((exposure - target) / exposure);
        fee = sellValue * feeRate;
        units -= sellValue / price;
        cash += sellValue - fee;
      } else {
        buyValue = cash / (1 + feeRate);
        fee = buyValue * feeRate;
        const oldUnits = units;
        const oldCost = cost;
        units += buyValue / price;
        cash -= buyValue + fee;
        cost = units > 1e-12 ? (oldUnits * oldCost + buyValue) / units : price;
      }
      if (target < exposure) {
        actions.push({
          i, date: bar.date, action: 'reduce', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      } else {
        actions.push({
          i, date: bar.date, action: 'add', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      }
      exposure = target;
    }
    if (triggeredTakeProfit) {
      profitPrice = close;
    } else if (!decision.profitTaken) {
      profitPrice = null;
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

function computeNextTriggers(kind, bars, ind, sim) {
  const n = bars.length;
  const last = n - 1;
  if (last < 0) return null;
  const close = bars[last].close;
  const dist = (level) => (level != null && Number.isFinite(level) ? r2((level / close - 1) * 100) : null);
  const closes = ind.closes;
  if (kind === 'supertrend') {
    const upper = ind.st.finalUpper[last];
    const lower = ind.st.finalLower[last];
    const zone = ind.st.dir[last] === 1 ? 'low' : 'high';
    const flipPrice = zone === 'low' ? upper : lower;
    return {
      upperPrice: r2(upper),
      upperDistancePct: dist(upper),
      lowerPrice: r2(lower),
      lowerDistancePct: dist(lower),
      flipPrice: r2(flipPrice),
      flipDistancePct: dist(flipPrice),
      zone,
    };
  }
  if (kind === 'ma50_20') {
    let longPrice = null;
    let shortPrice = null;
    if (n >= MA_SHORT) {
      let s20 = 0;
      for (let k = n - (MA_SHORT - 1); k < n; k++) s20 += closes[k];
      const buy20 = nextMaBound(s20, MA_SHORT, MA_OVERSOLD_SHORT);
      longPrice = buy20;
      if (n >= MA_LONG) {
        let s50 = 0;
        for (let k = n - (MA_LONG - 1); k < n; k++) s50 += closes[k];
        const buy50 = nextMaBound(s50, MA_LONG, MA_OVERSOLD_LONG);
        longPrice = Math.max(buy20, buy50);
      }
      const trim20 = nextMaBound(s20, MA_SHORT, MA_OVERHEAT_SHORT);
      shortPrice = trim20;
      if (n >= MA_LONG) {
        let s50 = 0;
        for (let k = n - (MA_LONG - 1); k < n; k++) s50 += closes[k];
        const trim50 = nextMaBound(s50, MA_LONG, MA_OVERHEAT_LONG);
        shortPrice = Math.max(trim20, trim50);
      }
    }
    return {
      longPrice: r2(longPrice),
      longDistancePct: dist(longPrice),
      shortPrice: r2(shortPrice),
      shortDistancePct: dist(shortPrice),
      ma50: r2(ind.ma.ma50[last]),
      ma20: r2(ind.ma.ma20[last]),
    };
  }
  let breakoutPrice = null;
  let exitPrice = null;
  if (n >= TURTLE_ENTRY_HIGH) {
    let hi = -Infinity;
    for (let k = n - TURTLE_ENTRY_HIGH; k < n; k++) if (bars[k].high > hi) hi = bars[k].high;
    breakoutPrice = hi;
  }
  if (n >= TURTLE_EXIT_LOW) {
    let lo = Infinity;
    for (let k = n - TURTLE_EXIT_LOW; k < n; k++) if (bars[k].low < lo) lo = bars[k].low;
    exitPrice = lo;
  }
  let maOverheatPrice = null;
  let maOversoldPrice = null;
  if (n >= MA_SHORT) {
    let s20 = 0;
    for (let k = n - (MA_SHORT - 1); k < n; k++) s20 += closes[k];
    maOverheatPrice = nextMaBound(s20, MA_SHORT, TURTLE_OVERHEAT_MA20);
    maOversoldPrice = nextMaBound(s20, MA_SHORT, TURTLE_OVERSOLD_MA20);
  }
  const shortPrice = breakoutPrice != null && maOverheatPrice != null
    ? Math.max(breakoutPrice, maOverheatPrice) : null;
  const longPrice = exitPrice != null && maOversoldPrice != null
    ? Math.min(exitPrice, maOversoldPrice) : null;
  return {
    breakoutPrice: r2(breakoutPrice),
    breakoutDistancePct: dist(breakoutPrice),
    exitPrice: r2(exitPrice),
    exitDistancePct: dist(exitPrice),
    maOverheatPrice: r2(maOverheatPrice),
    maOversoldPrice: r2(maOversoldPrice),
    longPrice: r2(longPrice),
    longDistancePct: dist(longPrice),
    shortPrice: r2(shortPrice),
    shortDistancePct: dist(shortPrice),
  };
}

function checkNextTrigger(kind, trig, nextClose) {
  if (!trig || !Number.isFinite(nextClose)) return null;
  if (kind === 'supertrend') {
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
      summary: `处于牛市趋势区间；仅当多头排列（MA20 ≥ MA50）、收盘站稳 MA200（${fmt(m200)}）×${PROFIT_MA200_GUARD} 且盈利 ≥ +${Math.round(PROFIT_MIN_PCT * 100)}% 时，高位过热才减半止盈`,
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
      summary: `当前属反弹修复而非趋势反转；站稳 MA200（${fmt(m200)}）确认反转，低位超卖可按波段补满，过热减半仍受多头排列（MA20 ≥ MA50）与 MA200×${PROFIT_MA200_GUARD} 门控约束`,
      confirmLevel: r2(m200),
      defenseLevel: r2(m20 != null ? m20 : st),
    };
  }
  return {
    ...base,
    key: 'defense',
    tone: 'down',
    label: 'MA200 下方 · 弱势防守区',
    summary: `处于弱势防守区间，三策略永不清仓（50%–100% 滚动做 T）；关注 MA20（${fmt(m20)}）企稳与低位超卖回踩信号，过热减半需多头排列（MA20 ≥ MA50）、盈利 ≥ +${Math.round(PROFIT_MIN_PCT * 100)}% 且站稳 MA200×${PROFIT_MA200_GUARD}`,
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

function buildRules(bars, ind, sims, ma200) {
  const n = bars.length;
  const last = n - 1;
  const close = bars[last].close;
  const ma20 = ind.ma.ma20[last];
  const ma50 = ind.ma.ma50[last];
  const ma200Val = ma200 != null ? Number(ma200) : ind.ma.ma200[last];
  const lv = (v) => (v != null && Number.isFinite(Number(v)) ? `$${r2(Number(v))}` : '—');
  const pct = (v) => `${Math.round(v * 1000) / 10}%`;
  const gateChecks = (kind) => {
    const latest = sims[kind].latest;
    const cost = latest.cost;
    const exposure = latest.exposure;
    const pp = latest.profitPrice;
    const bullAlign = ma20 == null || ma50 == null || ma20 >= ma50;
    const inProfitHigh = bullAlign
      && (cost <= 0 || close >= cost * PROFIT_MIN_MULT)
      && (ma200Val == null || close >= ma200Val * PROFIT_MA200_GUARD);
    const cheaper = pp == null || close <= pp * TAKE_PROFIT_REENTRY_DISCOUNT;
    const deepOversold = ma20 != null && close <= ma20 * DEEP_OVERSOLD_MUL;
    return [
      {
        label: `过热减半门控：MA20 ≥ MA50 且盈利 ≥ +${pct(PROFIT_MIN_PCT)}（成本 ${lv(cost)} × ${PROFIT_MIN_MULT} = ${lv(cost > 0 ? cost * PROFIT_MIN_MULT : null)}）且收盘 ${lv(close)} ≥ MA200×${PROFIT_MA200_GUARD}（${lv(ma200Val != null ? ma200Val * PROFIT_MA200_GUARD : null)}）`,
        pass: inProfitHigh,
      },
      {
        label: `低吸补仓门控：前次止盈价 ${lv(pp)} 下方 ${Math.round((1 - TAKE_PROFIT_REENTRY_DISCOUNT) * 100)}%（${lv(pp != null ? pp * TAKE_PROFIT_REENTRY_DISCOUNT : null)}）或收盘 ≤ MA20×${DEEP_OVERSOLD_MUL}（${lv(ma20 != null ? ma20 * DEEP_OVERSOLD_MUL : null)}）`,
        pass: cheaper || deepOversold,
      },
      {
        label: `成本回撤补仓：收盘 ${lv(close)} ≤ 持仓成本×${COVER_MUL}（${lv(cost > 0 ? cost * COVER_MUL : null)}）`,
        pass: cost > 0 && close <= cost * COVER_MUL,
      },
      {
        label: `当前仓位 ${Math.round(exposure * 100)}%（${exposure >= 0.75 ? '满仓 100%' : '半仓 50%'}，永不清仓）`,
        pass: exposure === 0.5 || exposure === 1,
      },
    ];
  };

  const stDir = ind.st.dir[last] == null ? 1 : ind.st.dir[last];
  const stUpper = ind.st.finalUpper[last];
  const stLower = ind.st.finalLower[last];
  const maSignal = sims.ma50_20.signalArr[last] == null ? 1 : sims.ma50_20.signalArr[last];
  const tuSignal = sims.turtle.signalArr[last] == null ? 1 : sims.turtle.signalArr[last];

  const prior10H = n >= TURTLE_ENTRY_HIGH + 1 ? Math.max(...bars.slice(n - 1 - TURTLE_ENTRY_HIGH, n - 1).map((b) => b.high)) : null;
  const prior5L = n >= TURTLE_EXIT_LOW + 1 ? Math.min(...bars.slice(n - 1 - TURTLE_EXIT_LOW, n - 1).map((b) => b.low)) : null;
  const tuOverheatMa = ma20 != null ? ma20 * TURTLE_OVERHEAT_MA20 : null;
  const tuOversoldMa = ma20 != null ? ma20 * TURTLE_OVERSOLD_MA20 : null;

  return {
    supertrend: {
      formula: `左侧波段：MA20（近 ${MA_SHORT} 日简单均线）+ ATR(${ST_ATR_PERIOD}) Wilder 波动率通道，上轨 = MA20 + ${ST_MULTIPLIER}×ATR，下轨 = MA20 − ${ST_LOWER_MULTIPLIER}×ATR。收盘 ≥ 上轨进入过热区（-1，准备过半仓止盈）；收盘 ≤ 下轨进入低吸区（+1，准备补满）；区间内维持上一状态。减半须通过共用止盈门控（MA20 ≥ MA50、盈利 ≥ +${pct(PROFIT_MIN_PCT)} 且收盘 ≥ MA200×${PROFIT_MA200_GUARD}），永不清仓。`,
      checks: [
        { label: `收盘 ${lv(close)} ≥ 上轨 ${lv(stUpper)}（高位过热）`, pass: stUpper != null && close >= stUpper },
        { label: `收盘 ${lv(close)} ≤ 下轨 ${lv(stLower)}（低位超卖）`, pass: stLower != null && close <= stLower },
        { label: `当前信号为低吸区（+1，${stDir === 1 ? '是' : '否'}）`, pass: stDir === 1 },
        ...gateChecks('supertrend'),
      ],
    },
    ma50_20: {
      formula: `左侧波段：均线乖离通道。收盘 ≥ MA20×${MA_OVERHEAT_SHORT} 且 ≥ MA50×${MA_OVERHEAT_LONG} 进入过热区（-1，准备过半仓止盈）；收盘 ≤ MA20×${MA_OVERSOLD_SHORT} 或 ≤ MA50×${MA_OVERSOLD_LONG} 进入低吸区（+1，准备补满）；其余情况维持上一状态。减半须通过共用止盈门控（MA20 ≥ MA50、盈利 ≥ +${pct(PROFIT_MIN_PCT)} 且站稳 MA200×${PROFIT_MA200_GUARD}），永不清仓。`,
      checks: [
        { label: `收盘 ${lv(close)} ≥ MA20×${MA_OVERHEAT_SHORT}（${lv(ma20 != null ? ma20 * MA_OVERHEAT_SHORT : null)}）且 ≥ MA50×${MA_OVERHEAT_LONG}（${lv(ma50 != null ? ma50 * MA_OVERHEAT_LONG : null)}）→ 过热区`, pass: ma20 != null && ma50 != null && close >= ma20 * MA_OVERHEAT_SHORT && close >= ma50 * MA_OVERHEAT_LONG },
        { label: `收盘 ${lv(close)} ≤ MA20×${MA_OVERSOLD_SHORT}（${lv(ma20 != null ? ma20 * MA_OVERSOLD_SHORT : null)}）或 ≤ MA50×${MA_OVERSOLD_LONG}（${lv(ma50 != null ? ma50 * MA_OVERSOLD_LONG : null)}）→ 低吸区`, pass: ma20 != null && ma50 != null && (close <= ma20 * MA_OVERSOLD_SHORT || close <= ma50 * MA_OVERSOLD_LONG) },
        { label: `当前信号为低吸区（+1，${maSignal === 1 ? '是' : '否'}）`, pass: maSignal === 1 },
        ...gateChecks('ma50_20'),
      ],
    },
    turtle: {
      formula: `左侧波段：唐奇安 10 日高 / 5 日低通道 + MA20 偏离。收盘 > 前 ${TURTLE_ENTRY_HIGH} 个交易日最高价且 ≥ MA20×${TURTLE_OVERHEAT_MA20} 进入过热区（-1，准备过半仓止盈）；收盘 < 前 ${TURTLE_EXIT_LOW} 个交易日最低价且 ≤ MA20×${TURTLE_OVERSOLD_MA20} 进入低吸区（+1，准备补满）；其余维持上一状态。无周度检查与 ATR 止损，减半须通过共用止盈门控（MA20 ≥ MA50、盈利 ≥ +${pct(PROFIT_MIN_PCT)} 且站稳 MA200×${PROFIT_MA200_GUARD}），永不清仓。`,
      checks: [
        { label: `收盘 ${lv(close)} > 前 ${TURTLE_ENTRY_HIGH} 日高 ${lv(prior10H)} 且 ≥ MA20×${TURTLE_OVERHEAT_MA20}（${lv(tuOverheatMa)}）→ 过热区`, pass: prior10H != null && tuOverheatMa != null && close > prior10H && close >= tuOverheatMa },
        { label: `收盘 ${lv(close)} < 前 ${TURTLE_EXIT_LOW} 日低 ${lv(prior5L)} 且 ≤ MA20×${TURTLE_OVERSOLD_MA20}（${lv(tuOversoldMa)}）→ 低吸区`, pass: prior5L != null && tuOversoldMa != null && close < prior5L && close <= tuOversoldMa },
        { label: `当前信号为低吸区（+1，${tuSignal === 1 ? '是' : '否'}）`, pass: tuSignal === 1 },
        ...gateChecks('turtle'),
      ],
    },
  };
}

module.exports = {
  START_DATE, FEE_RATE, COVER_MUL, MA_FILTER,
  ST_ATR_PERIOD, ST_MULTIPLIER, ST_LOWER_MULTIPLIER, MA_LONG, MA_SHORT,
  MA_OVERHEAT_SHORT, MA_OVERHEAT_LONG, MA_OVERSOLD_SHORT, MA_OVERSOLD_LONG,
  TURTLE_ENTRY_HIGH, TURTLE_EXIT_LOW, TURTLE_OVERHEAT_MA20, TURTLE_OVERSOLD_MA20,
  PROFIT_MIN_PCT, PROFIT_MIN_MULT, PROFIT_MA200_GUARD,
  TAKE_PROFIT_REENTRY_DISCOUNT, DEEP_OVERSOLD_MUL, CHART_BARS, STRATEGY_SHORT,
  r2, r4, r5,
  shiftDateStr, utcWeekday,
  calcSma, calcAtrWilder, runSupertrend, runMa5020, runTurtle,
  calcIndicators, decidePosition, badgeFor, nextMaBound,
  simulateStrategy, computeNextTriggers, checkNextTrigger, maxDrawdown, drawdownSeries,
  annualizedOf, yearlyReturns, computeStats, sampleWeekly, buildChartData, buildRegime,
  normalizeSnapshotPayload, buildBacktestOutput, buildRules,
};
