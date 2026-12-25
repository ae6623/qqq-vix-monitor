'use strict';

/**
 * 策略库纯算法核心（单一事实来源）：指标、触发价反解、信号模拟与统计。
 * 数据采集/缓存/实盘上下文在 lib/strategy-lab.js。
 */

const { PERIOD, ENGINE, GROUPS, STRATEGIES } = require('../strategy-lab.config');
const { defineStrategy } = require('./contract');

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r1 = (n) => (Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);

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

/* ---------------- 统一策略契约适配 ---------------- */

function strategyLabDefOf(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : {};
  const params = input && input.params && typeof input.params === 'object' ? input.params : {};
  const id = String(params.strategyId || ctx.strategyId || 'R1').toUpperCase();
  return { def: STRATEGIES.find((s) => s.id === id) || STRATEGIES[0], selectedId: id };
}

function evaluateStrategyLab(input) {
  const { def, selectedId } = strategyLabDefOf(input);
  const ctx = input.context && typeof input.context === 'object' ? input.context : {};
  const bars = Array.isArray(input.bars) ? input.bars : [];
  const closes = Array.isArray(ctx.closes) && ctx.closes.length
    ? ctx.closes.map(Number)
    : bars.map((b) => Number(b && (b.close ?? b.c)));
  const dates = Array.isArray(ctx.dates) && ctx.dates.length
    ? ctx.dates.map((d) => String(d).slice(0, 10))
    : bars.map((b) => String((b && (b.date ?? b.t)) || '').slice(0, 10));
  const adj = Array.isArray(ctx.adj) && ctx.adj.length
    ? ctx.adj.map(Number)
    : bars.map((b) => Number(b && (b.adjClose ?? b.close ?? b.c)));
  if (closes.length < 250 || dates.length !== closes.length || adj.length !== closes.length) {
    return { ok: false, error: '策略库回测至少需要 250 根含日期与收盘价的日线' };
  }
  if (!closes.every((v) => Number.isFinite(v) && v > 0)) return { ok: false, error: '日线收盘价存在无效值' };
  const ind = computeIndicators(closes);
  const sim = simulate(def, closes, dates, ind);
  const w = sim.w;
  const stats = computeStats(adj, dates, w);
  const last = closes.length - 1;
  const weight = Number.isFinite(w[last]) ? w[last] : 0;
  const signal = weight > 0.05 ? 'bullish' : weight < -0.05 ? 'bearish' : 'neutral';
  return {
    asOf: dates[last] || input.asOf || null,
    signal,
    score: clamp(weight * 50 + 50, 0, 100),
    exposure: clamp(weight, def.leveraged ? -2 : 0, 2),
    confidence: null,
    reasons: def.rules || [],
    metrics: {
      close: r2(closes[last]),
      weightPct: r1(weight * 100),
      strategyId: def.id,
      strategyName: def.name,
      group: def.group,
      cumReturnPct: stats.cumReturnPct,
      maxDrawdownPct: stats.maxDrawdownPct,
      oosPassed: stats.oosPassed,
    },
    detail: { strategy: def, selectedId, stats, weightSeriesTail: w.slice(-20).map((v) => r2(v)) },
  };
}

const STRATEGY_LAB_DEF = defineStrategy({
  id: 'strategy_lab',
  group: 'strategy_lab',
  groupLabel: '策略与风控 · 多策略回测引擎',
  name: '多策略回测与实盘加减仓引擎',
  summary: '2011 年至今 16 年研究策略库（24 套策略 · 11 组）：指标、信号确认、波动率目标仓位与次日执行回测。',
  definition: '以真实复权日线与原始收盘价双口径计算指标：原始 close 用于触发价与信号，adjClose 用于回测收益（含分红复利）；第 t 日收盘信号仅作用于 t+1 日收益，严格避免前视偏差。策略覆盖均值回归、双均线交叉、长期均线过滤、MACD、布林回归/突破与康纳斯 RSI(1)，可按杠杆与做空约束缩放仓位。',
  standards: [
    'RSI 均值回归：RSI(period) ≤ buy 买入，≥ sell 卖出/反手做空；可选 confirmDays 连续确认。',
    '双均线交叉：MA(fast) 上穿 MA(slow) 买入，下穿卖出；长期均线过滤：收盘 > MA(buyMa) 买入、< MA(sellMa) 卖出，或周频阶梯加/减仓。',
    'MACD：DIF(fast,slow) 上穿 DEA(signal) 买入，下穿卖出。',
    '布林带回归：收盘 ≤ 下轨 买入、≥ 中轨 卖出；布林带突破：收盘 > 上轨（可叠加 filterMa）买入，跌破中轨/下轨卖出。',
    '康纳斯 RSI(1)：RSI(1) ≤ buy 且收盘 > MA(filterMa) 买入，收盘 > MA(exitMa) 卖出；允许做空时反向条件对称。',
    '杠杆策略：仓位 = clamp(basePosition × VOL_TARGET / max(VOL_FLOOR, vol20), minLev, maxLev)；MA(bullGuardMa) 下方才允许做空；不加杠杆策略仓位 ∈ [0,1]，可设 baseFloor 底仓保护。',
  ],
  formulas: [
    { name: '年化波动率', expr: 'σ20 = sqrt( (1/19) × Σ_{j=i-19..i} (ln(C_j / C_{j-1}) − mean)^2 × 252 )' },
    { name: '波动率目标仓位', expr: 'w = clamp( basePos × VOL_TARGET / max(VOL_FLOOR, σ20), minLev, maxLev )，VOL_TARGET=0.22，VOL_FLOOR=0.10，VOL_FALLBACK=0.20' },
    { name: '次日执行收益', expr: 'eur_t = 1 + w_{t-1} × (adjClose_t / adjClose_{t-1} − 1)，第 t 日收盘信号只作用于 t+1 日' },
    { name: '反解 RSI 触发价', expr: '按 prevAvgG/prevAvgL 递推 RSI = 100 − 100/(1 + avgG/avgL)，解出使 RSI 命中目标阈值所需的次日收盘价' },
    { name: '样本外通过', expr: 'oosExcessPct ≥ 0 或 (oosMaxDrawdownPct ≤ bhMaxDrawdownPct − 2 且 oosExcessPct ≥ −2)' },
  ],
  example: {
    scenario: 'QS 默认选中策略 R1（RSI 9日，买 35 / 卖 70，MA200 上方保留 80% 底仓），2026 年样本外回测。',
    result: '输入 2010 年至今 QQQ 日线，R1 在 OOS 区间输出超额与回撤对照；实盘最新权重为 0~1 之间的信号仓位，页面展示当前命中区间与下一触发价。',
    inputHint: '统一输入：{ bars: [{ date, close, adjClose? }], params: { strategyId: "R1" } }；输出 metrics.weightPct 为最新目标仓位。',
  },
  params: [
    { name: 'strategyId', desc: '策略编号（R1/R2/LL1/LL2/L1/L2/OL1/OL2/O1/O2/F01A…F06A，默认 R1）' },
    { name: 'bars', desc: '至少 250 根日线，含 date 与 close（可含 adjClose）' },
  ],
  tab: { href: '/m5', label: '策略与风控', module: '多策略回测与实盘加减仓引擎', anchor: '#m5StrategyLab' },
  codeRef: { file: 'lib/strategies/strategy-lab.js', functions: ['computeIndicators', 'simulate', 'computeStats', 'solveRsiTriggerPrice', 'solveMaCrossPrice', 'solveMacdCrossPrice', 'evaluateStrategyLab'], ui: 'public/strategy-lab.js' },
  variants: STRATEGIES.map((s) => ({
    id: s.id,
    group: s.group,
    groupLabel: (GROUPS.find((g) => g.id === s.group) || {}).label || s.group,
    name: s.name,
    leveraged: s.leveraged,
    allowShort: s.allowShort,
    recommended: s.recommended,
    rules: s.rules,
    paramsSummary: s.paramsSummary,
  })),
  evaluate: evaluateStrategyLab,
});

module.exports = {
  clamp, r1, r2,
  smaOf, emaOf, rsiOf, bollOf, macdOf, computeIndicators,
  solveRsiTriggerPrice, solveMaCrossPrice, solveMacdCrossPrice,
  isWeekDecision, simulate, computeStats,
  STRATEGY_LAB_DEF,
};
