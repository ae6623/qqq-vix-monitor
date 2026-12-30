'use strict';

const { isLiveIopvSource } = require('./etf-iopv');

/**
 * 纳指 ETF 预判 V2 因子注册表（纯函数，无 IO / 无 DB 副作用）
 *
 * 因子函数签名：(ctx, etf, cfg, sceneCtx) => {
 *   available, status?, rawValue?, signalPct, confidence?, reason, meta?
 * }
 * - engine 负责 clip / betaByCode / regimeWeights / weightEff / contributionPct 与合成；
 * - 因子函数只负责产出原始信号与置信度，不得读写全局状态。
 */

const registry = new Map();

function registerFactor(id, fn) {
  if (!id || typeof id !== 'string') throw new Error('registerFactor: id 必须为非空字符串');
  if (typeof fn !== 'function') throw new Error(`registerFactor(${id}): fn 必须为函数`);
  registry.set(id, fn);
  return fn;
}

function getFactor(id) {
  return registry.get(id) || null;
}

function listFactors() {
  return Array.from(registry.keys());
}

function unregisterFactor(id) {
  return registry.delete(id);
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function piecewiseLinear(nodes, x) {
  if (!Array.isArray(nodes) || !nodes.length) return 0;
  if (x <= nodes[0][0]) return nodes[0][1];
  for (let i = 1; i < nodes.length; i++) {
    const [x1, y1] = nodes[i];
    const [x0, y0] = nodes[i - 1];
    if (x <= x1) {
      const span = x1 - x0;
      if (!(span > 0)) return y1;
      return y0 + ((y1 - y0) * (x - x0)) / span;
    }
  }
  return nodes[nodes.length - 1][1];
}

function elapsedTradingMin(bjtMin) {
  if (!Number.isFinite(bjtMin)) return 0;
  if (bjtMin < 570) return 0;
  if (bjtMin < 690) return bjtMin - 570;
  if (bjtMin < 780) return 120;
  if (bjtMin < 900) return 120 + (bjtMin - 780);
  return 240;
}

const PACE_CURVE_NORMAL = [[0, 0], [30, 0.22], [120, 0.55], [210, 0.80], [240, 1.00]];
const PACE_CURVE_RESUMED = [[0, 0], [30, 0.32], [60, 0.48], [150, 0.78], [180, 1.00]];

/**
 * 分段 U 型日内成交累计占比拟合（纯函数）。
 * 常规日按 240 分钟交易时长累计（09:30–11:30 / 13:00–15:00，已剔除午休）；
 * 早盘 10:30 临停复牌日按 180 分钟有效时长（m_eff = elapsed - 60）累计。
 */
function paceCurve(bjtMin, resumedFromHalt) {
  const elapsed = elapsedTradingMin(bjtMin);
  if (resumedFromHalt) {
    const eff = Math.max(0, Math.min(180, elapsed - 60));
    return {
      progress: piecewiseLinear(PACE_CURVE_RESUMED, eff),
      elapsedMin: eff,
      totalMin: 180,
      mode: 'resumed_180',
    };
  }
  return {
    progress: piecewiseLinear(PACE_CURVE_NORMAL, elapsed),
    elapsedMin: elapsed,
    totalMin: 240,
    mode: 'normal_240',
  };
}

/**
 * 解析昨日「量 × 价」日线序列（严格 T-1，无前视）：
 * 取 hist 中 d < bjtDate 的最近 21 条，返回昨日成交额/涨跌幅与 5/10/20 日均额、倍数与分位。
 */
function resolveVolumeDailyHistory(hist, bjtDate, minHistoryDays = 21) {
  const rows = (Array.isArray(hist) ? hist : [])
    .filter((r) => r && typeof r.d === 'string' && Number.isFinite(Number(r.v)) && Number(Number(r.v)) > 0
      && Number.isFinite(Number(r.amtYi)) && Number(r.amtYi) > 0
      && (!bjtDate || r.d < bjtDate))
    .map((r) => ({ d: r.d, v: Number(r.v), amtYi: Number(r.amtYi) }))
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  if (rows.length < minHistoryDays) {
    return { available: false, status: 'insufficient_history', days: rows.length, need: minHistoryDays };
  }
  const prev = rows[rows.length - 1];
  const before = rows[rows.length - 2];
  const amtPrev = prev.amtYi;
  const retPrev = before && before.v > 0 ? ((prev.v / before.v) - 1) * 100 : null;
  const avgOf = (n) => {
    if (rows.length < n) return null;
    const slice = rows.slice(-n);
    return slice.reduce((s, r) => s + r.amtYi, 0) / n;
  };
  const ma5 = avgOf(5);
  const ma10 = avgOf(10);
  const ma20 = avgOf(20);
  const r5 = ma5 > 0 ? amtPrev / ma5 : null;
  const r10 = ma10 > 0 ? amtPrev / ma10 : null;
  const r20 = ma20 > 0 ? amtPrev / ma20 : null;
  const trend5v20 = ma20 > 0 ? ma5 / ma20 : null;
  const trend5v10 = ma10 > 0 ? ma5 / ma10 : null;
  const last20 = rows.slice(-20).map((r) => r.amtYi);
  const amtPct20 = last20.length
    ? Math.round((last20.filter((v) => v <= amtPrev).length / last20.length) * 1000) / 10
    : null;
  const refAmt = (ma5 != null && ma10 != null && ma20 != null)
    ? 0.25 * ma5 + 0.25 * ma10 + 0.50 * ma20
    : null;
  return {
    available: true,
    status: 'ready',
    prevDate: prev.d,
    amtPrev: Math.round(amtPrev * 1000) / 1000,
    retPrev: Number.isFinite(retPrev) ? Math.round(retPrev * 100) / 100 : null,
    ma5: ma5 != null ? Math.round(ma5 * 1000) / 1000 : null,
    ma10: ma10 != null ? Math.round(ma10 * 1000) / 1000 : null,
    ma20: ma20 != null ? Math.round(ma20 * 1000) / 1000 : null,
    refAmt: refAmt != null ? Math.round(refAmt * 1000) / 1000 : null,
    r5: r5 != null ? Math.round(r5 * 100) / 100 : null,
    r10: r10 != null ? Math.round(r10 * 100) / 100 : null,
    r20: r20 != null ? Math.round(r20 * 100) / 100 : null,
    trend5v20: trend5v20 != null ? Math.round(trend5v20 * 100) / 100 : null,
    trend5v10: trend5v10 != null ? Math.round(trend5v10 * 100) / 100 : null,
    amtPct20,
    days: rows.length,
  };
}

/**
 * 昨日量价四象限 + 天量拥挤 + 中期量能结构（Layer A，纯函数）
 */
function computeVolumeDailySignal(daily, thresholds = {}, params = {}) {
  const shrink = Number.isFinite(thresholds.shrinkRatio) ? thresholds.shrinkRatio : 0.85;
  const expand = Number.isFinite(thresholds.expandRatio) ? thresholds.expandRatio : 1.25;
  const crowd = Number.isFinite(thresholds.crowdRatio) ? thresholds.crowdRatio : 1.80;
  const p = params || {};
  const ret = daily.retPrev;
  const r20 = daily.r20;
  if (!Number.isFinite(ret) || !Number.isFinite(r20)) {
    return { quad: 'none', sQuad: 0, sCrowd: 0, sTrend: 0, signalPct: 0 };
  }
  let quad = 'flat';
  let sQuad = 0;
  if (ret > 0.5 && r20 < shrink) {
    quad = 'shrink_up';
    sQuad = -clamp((p.shrinkUpBase ?? 0.35) + (p.shrinkUpCoef ?? 0.50) * (shrink - r20), 0.25, 0.60);
  } else if (ret > 0.5 && r20 >= expand) {
    quad = 'scale_up';
    sQuad = -clamp((p.scaleUpBase ?? 0.18) + (p.scaleUpCoef ?? 0.28) * (r20 - expand), 0.15, 0.45);
  } else if (ret < -0.5 && r20 >= expand) {
    quad = 'scale_down';
    sQuad = clamp((p.scaleDownBase ?? 0.25) + (p.scaleDownCoef ?? 0.35) * (r20 - expand), 0.20, 0.65);
  } else if (ret < -0.5 && r20 < shrink) {
    quad = 'shrink_down';
    sQuad = clamp((p.shrinkDownBase ?? 0.22) + (p.shrinkDownCoef ?? 0.40) * (shrink - r20), 0.18, 0.55);
  }
  let sCrowd = 0;
  if (r20 >= crowd && ret >= -0.5) {
    sCrowd = -(p.crowdCoef ?? 0.30) * Math.min(1.0, (r20 - crowd) / (p.crowdSpan ?? 0.70) + (p.crowdBase ?? 0.50));
  }
  const trend = Number.isFinite(daily.trend5v20) ? daily.trend5v20 : 1.0;
  const sTrend = clamp((p.trendCoef ?? 0.25) * (trend - 1.0), p.trendClipMin ?? -0.18, p.trendClipMax ?? 0.22);
  const signalPct = clamp(sQuad + sCrowd + sTrend, -0.80, 0.75);
  return { quad, sQuad, sCrowd, sTrend, signalPct };
}

function bjtDateOfMs(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * 解析 161130 场内均价因子上下文（纯函数）：
 * - 停牌 / 零成交 / 非交易时段 / 陈旧 / 成交额不足 → available:false（引擎 weightEff 严格为 0）
 * - delta15mPct 由同日历史采样点计算（无采样时为 0 并标注 momentumAvailable:false）
 */
function resolveLof161130Context({
  quote,
  samples,
  bjtDate,
  bjtMin,
  phase,
  tradedToday,
  nowMs = Date.now(),
  avg20AmtYi = null,
  factorCfg,
  resolveLof,
}) {
  const cfg = factorCfg || resolveLof || {};
  const params = cfg.params || {};
  const staleSec = Number.isFinite(cfg.staleSec) ? cfg.staleSec : 1800;
  const minTurnoverYi = Number.isFinite(cfg.minTurnoverYi) ? cfg.minTurnoverYi : 0.05;
  const momentumWeight15m = Number.isFinite(cfg.momentumWeight15m) ? cfg.momentumWeight15m : 0.20;
  const baseOut = {
    code: '161130',
    name: (quote && quote.name) || '纳斯达克100LOF',
    available: false,
    status: 'missing',
    reason: '161130 行情缺失',
    price: quote && Number.isFinite(quote.price) ? quote.price : null,
    chgPct: quote && Number.isFinite(quote.chgPct) ? quote.chgPct : null,
    delta15mPct: 0,
    momentumAvailable: false,
    momentumWeight15m,
    turnoverYi: quote && Number.isFinite(quote.turnoverYi) ? quote.turnoverYi : null,
    volumeLots: quote && Number.isFinite(quote.volumeLots) ? quote.volumeLots : null,
    halted: !!(quote && quote.halted),
    confidence: 0,
    weightEff: 0,
    quoteDate: null,
    quoteAtMs: quote && Number.isFinite(quote.quoteAtMs) ? quote.quoteAtMs : null,
    reasonDetail: null,
  };

  if (!quote || !Number.isFinite(quote.price) || quote.price <= 0 || !Number.isFinite(quote.chgPct)) {
    return baseOut;
  }

  const quoteAtMs = Number.isFinite(quote.quoteAtMs)
    ? quote.quoteAtMs
    : (quote.quoteAt ? Date.parse(quote.quoteAt) : NaN);
  const quoteDate = Number.isFinite(quoteAtMs) ? bjtDateOfMs(quoteAtMs) : null;
  baseOut.quoteDate = quoteDate;
  baseOut.quoteAtMs = Number.isFinite(quoteAtMs) ? quoteAtMs : null;

  // 15 分钟短期动量：取同日最贴近 (bjtMin - 15) 的历史采样
  const deltaWin = Number.isFinite(params.deltaWindowMin) ? params.deltaWindowMin : 15;
  const deltaTol = Number.isFinite(params.deltaToleranceMin) ? params.deltaToleranceMin : 45;
  if (Array.isArray(samples) && samples.length && Number.isFinite(bjtMin)) {
    const target = bjtMin - deltaWin;
    let best = null;
    let bestDiff = Infinity;
    for (const s of samples) {
      if (!s || !Number.isFinite(s.bjtMin) || !Number.isFinite(s.chgPct)) continue;
      if (s.bjtMin >= bjtMin) continue;
      const diff = Math.abs(s.bjtMin - target);
      if (diff <= deltaTol && diff < bestDiff) {
        best = s;
        bestDiff = diff;
      }
    }
    if (best) {
      baseOut.delta15mPct = Math.round((quote.chgPct - best.chgPct) * 100) / 100;
      baseOut.momentumAvailable = true;
    }
  }

  const fail = (status, reason) => {
    baseOut.available = false;
    baseOut.status = status;
    baseOut.reason = reason;
    baseOut.confidence = 0;
    return baseOut;
  };

  if (quote.halted) return fail('halted', '161130 停牌，权重归零');
  if (Number.isFinite(quote.volumeLots) && quote.volumeLots <= 0) return fail('zero_volume', '161130 零成交，权重归零');
  if (Number.isFinite(quote.turnoverYi) && quote.turnoverYi <= 0) return fail('zero_volume', '161130 零成交额，权重归零');
  if (quoteDate && bjtDate && quoteDate !== bjtDate) return fail('stale', `161130 行情日期 ${quoteDate} 非交易日 ${bjtDate}`);
  if (Number.isFinite(quoteAtMs) && Number.isFinite(nowMs) && nowMs - quoteAtMs > staleSec * 1000) {
    return fail('stale', `161130 行情陈旧超过 ${Math.round(staleSec / 60)} 分钟`);
  }
  if (!tradedToday || (phase !== 'am' && phase !== 'pm')) {
    return fail('off_session', `非交易时段（${phase || 'off'}），161130 权重为 0`);
  }
  const turnoverYi = Number.isFinite(quote.turnoverYi) ? quote.turnoverYi : 0;
  if (turnoverYi < minTurnoverYi) {
    return fail('low_turnover', `161130 成交额 ${turnoverYi.toFixed(2)} 亿低于阈值 ${minTurnoverYi} 亿，权重为 0`);
  }

  const avg20Fallback = Number.isFinite(params.avg20AmtFallbackYi) ? params.avg20AmtFallbackYi : 0.15;
  const avg20 = Number.isFinite(avg20AmtYi) && avg20AmtYi > 0 ? avg20AmtYi : avg20Fallback;
  const expectedMin = Number.isFinite(params.expectedAmtMinYi) ? params.expectedAmtMinYi : 0.02;
  const progFloor = Number.isFinite(params.progressFloor) ? params.progressFloor : 0.15;
  const confMin = Number.isFinite(params.confMin) ? params.confMin : 0.45;
  const confMax = Number.isFinite(params.confMax) ? params.confMax : 1.0;
  const elapsed = elapsedTradingMin(bjtMin);
  const expectedAmt = Math.max(expectedMin, avg20 * Math.max(progFloor, elapsed / 240));
  const conf = clamp(Math.sqrt(turnoverYi / expectedAmt), confMin, confMax);

  baseOut.available = true;
  baseOut.status = 'active';
  baseOut.reason = `161130 场内均价可用（成交额 ${turnoverYi.toFixed(2)} 亿 / 预期 ${expectedAmt.toFixed(2)} 亿，置信度 ${conf.toFixed(2)}）`;
  baseOut.avg20AmtYi = Math.round(avg20 * 1000) / 1000;
  baseOut.expectedAmtYi = Math.round(expectedAmt * 1000) / 1000;
  baseOut.confidence = Math.round(conf * 1000) / 1000;
  if (!baseOut.momentumAvailable) {
    baseOut.reasonDetail = '同日 15 分钟采样缺失，动量项按 0 处理';
  }
  return baseOut;
}

/**
 * 追加当日 161130 采样点（纯函数，返回新 map），按 bjtMin 去重并裁剪保留天数。
 */
function appendLof161130Sample(samplesByDay, bjtDate, sample, opts = {}) {
  const keepDays = Number.isFinite(opts.keepDays) ? opts.keepDays : 3;
  const maxSamples = Number.isFinite(opts.maxSamplesPerDay) ? opts.maxSamplesPerDay : 64;
  const next = { ...(samplesByDay || {}) };
  if (!bjtDate || !sample || !Number.isFinite(sample.bjtMin)) return next;
  const arr = Array.isArray(next[bjtDate]) ? next[bjtDate].slice() : [];
  const last = arr[arr.length - 1];
  if (!last || sample.bjtMin > last.bjtMin) {
    arr.push({
      bjtMin: sample.bjtMin,
      ts: Number.isFinite(sample.ts) ? sample.ts : Date.now(),
      price: Number.isFinite(sample.price) ? sample.price : null,
      chgPct: Number.isFinite(sample.chgPct) ? sample.chgPct : null,
    });
  } else if (last.bjtMin === sample.bjtMin) {
    arr[arr.length - 1] = {
      bjtMin: sample.bjtMin,
      ts: Number.isFinite(sample.ts) ? sample.ts : last.ts,
      price: Number.isFinite(sample.price) ? sample.price : last.price,
      chgPct: Number.isFinite(sample.chgPct) ? sample.chgPct : last.chgPct,
    };
  }
  next[bjtDate] = arr.slice(-maxSamples);
  const dates = Object.keys(next).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const cutoff = new Date(Date.parse(bjtDate + 'T00:00:00Z') - (keepDays - 1) * 86400000)
    .toISOString().slice(0, 10);
  for (const d of dates) if (d < cutoff) delete next[d];
  return next;
}

function findLofFactorCfg() {
  const { FACTORS } = require('./etf-v2-factors.config');
  return FACTORS.find((f) => f.id === 'lof_161130_anchor') || null;
}

function premStateGroup(st) {
  if (st === 'open') return 'open';
  if (st === 'paused' || st === 'limited' || st === 'secondary_only') return 'restricted';
  return 'unknown';
}

function normalizePremHistory(rows, today, lookbackDays) {
  if (!Array.isArray(rows)) return [];
  const byDate = new Map();
  for (const r of rows) {
    if (!r || typeof r.d !== 'string' || !Number.isFinite(Number(r.v))) continue;
    if (today && !(r.d < today)) continue;
    byDate.set(r.d, { d: r.d, v: Number(r.v) });
  }
  return Array.from(byDate.values())
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))
    .slice(-lookbackDays);
}

function medianOf(arr) {
  if (!arr.length) return null;
  const sorted = arr.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function prevCloseIopvPrem(etf, today) {
  const rows = Array.isArray(etf?.closeIopvPremHist) ? etf.closeIopvPremHist : [];
  let best = null;
  for (const r of rows) {
    if (!r || typeof r.d !== 'string' || !Number.isFinite(Number(r.v))) continue;
    if (today && !(r.d < today)) continue;
    if (!best || r.d > best.d) best = { d: r.d, v: Number(r.v) };
  }
  return best;
}

function navStateAt(navHist, d) {
  if (!Array.isArray(navHist) || !navHist.length || !d) return null;
  let best = null;
  for (const n of navHist) {
    if (!n || typeof n.d !== 'string' || !(n.d <= d)) continue;
    if (!best || n.d > best.d) best = n;
  }
  return best ? (best.sgState || null) : null;
}

// ===== 内置因子实现 =====

registerFactor('qqq_regular_base', (ctx, etf, cfg, sc) => {
  if (ctx.regBasePricedIn) {
    return {
      available: true,
      status: 'priced_in',
      rawValue: 0,
      signalPct: 0,
      confidence: 1,
      reason: `美股休市已定价：${ctx.effQqqDate || '--'} 常规收盘早于 A 股上一交易日 ${ctx.prevCnTradeDate || '--'}，权重归 0`,
      meta: { rReg: 0, beta: sc.beta, regBasePricedIn: true },
    };
  }
  const rReg = Number.isFinite(ctx.rReg) ? ctx.rReg : 0;
  return {
    available: true,
    status: 'active',
    rawValue: rReg,
    signalPct: sc.beta * rReg,
    confidence: 1,
    reason: `QQQ 常规收盘 ${rReg >= 0 ? '+' : ''}${rReg}% × β ${sc.beta}`,
    meta: { rReg, beta: sc.beta },
  };
});

registerFactor('overseas_dual_ext', (ctx, etf, cfg, sc) => {
  if (ctx.usHolidayClosed) {
    return {
      available: true,
      status: 'holiday_closed',
      rawValue: 0,
      signalPct: 0,
      confidence: 1,
      reason: '美股休市(权重0%)：QQQ夜盘 / NQ00Y 双源休市冻结，海外双擎增量权重归 0',
      meta: { holidayClosed: true, rawDeltaPct: 0, wQqq: 0, wNq: 0, damped: false },
    };
  }
  const rawDelta = Number.isFinite(ctx.preDeltaRawPct) ? ctx.preDeltaRawPct : 0;
  const flags = { ...(ctx.regimeFlags || {}), ...(sc.regimeFlags || {}) };
  const strong = !!flags.strongTrendCounterNoise;
  const sameDir = !strong && !!flags.strongTrendSameDir;
  const rw = cfg.regimeWeights || {};
  const counterMult = Number.isFinite(rw.strongTrendCounterNoise) ? rw.strongTrendCounterNoise : 0.55;
  const sameDirMult = Number.isFinite(rw.strongTrendSameDir) ? rw.strongTrendSameDir : 0.60;
  const dampMult = strong ? counterMult : sameDir ? sameDirMult : 1;
  return {
    available: true,
    status: dampMult < 1 ? 'damped' : 'active',
    rawValue: rawDelta,
    signalPct: sc.beta * rawDelta,
    confidence: 1,
    reason: strong
      ? `双擎增量 ${rawDelta >= 0 ? '+' : ''}${rawDelta}% 属强趋势逆势微扰，权重阻尼 ×${counterMult} × β ${sc.beta}`
      : sameDir
        ? `双擎增量 ${rawDelta >= 0 ? '+' : ''}${rawDelta}% 与强隔夜同向且夜盘低量，边际衰减 ×${sameDirMult} × β ${sc.beta}`
        : `双擎增量（QQQ 夜盘 + NQ00Y 融合）${rawDelta >= 0 ? '+' : ''}${rawDelta}% × β ${sc.beta}`,
    meta: { rawDeltaPct: rawDelta, wQqq: ctx.wQqq, wNq: ctx.wNq, damped: dampMult < 1, dampedBy: strong ? 'counter_noise' : sameDir ? 'same_dir_strong' : null, dampMult },
  };
});

registerFactor('fx_usdcny', (ctx, etf, cfg, sc) => {
  const fx = Number.isFinite(ctx.fxChg1dPct) ? ctx.fxChg1dPct : 0;
  const beta = Number.isFinite(sc.beta) ? sc.beta : 1;
  return {
    available: true,
    status: 'active',
    rawValue: fx,
    signalPct: beta * fx,
    confidence: 1,
    reason: `USD/CNY 单日 ${fx >= 0 ? '+' : ''}${fx}% × β ${beta}`,
    meta: { fxChg1dPct: fx, beta },
  };
});

function resolveCorridor(sc, ctx, etf) {
  const map = sc.corridorMap || ctx.premiumCorridors || {};
  return sc.corridorCfg || map[etf?.code] || null;
}

registerFactor('high_premium_beta', (ctx, etf, cfg, sc) => {
  const corridor = resolveCorridor(sc, ctx, etf);
  const prem = Number.isFinite(sc.prem) ? sc.prem : 0;
  const baseBeta = Number.isFinite(sc.beta) ? sc.beta : 1;
  const dPre = Number.isFinite(sc.corridorDriverPct)
    ? sc.corridorDriverPct
    : ((Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0) + 0.85 * (Number.isFinite(ctx.fxChg1dPct) ? ctx.fxChg1dPct : 0));
  if (!corridor) {
    return {
      available: false,
      status: 'missing',
      rawValue: prem,
      signalPct: 0,
      confidence: 0,
      reason: `${etf?.code || '标的'} 未配置溢价走廊，高溢价钝化 Beta 不生效`,
    };
  }
  const high = prem >= corridor.warnLine;
  if (!high) {
    return {
      available: true,
      status: 'inactive',
      rawValue: prem,
      signalPct: 0,
      confidence: 1,
      reason: `溢价 ${prem.toFixed(2)}% < 警示线 ${corridor.warnLine}%，沿用基础 β ${baseBeta}`,
      meta: { prem, warnLine: corridor.warnLine, beta: baseBeta, effectiveBeta: baseBeta, highPremium: false, driverPrePct: dPre },
    };
  }
  const betaEff = dPre >= 0 ? corridor.highPremBetaUp : corridor.highPremBetaDown;
  const signal = (betaEff - baseBeta) * dPre;
  return {
    available: true,
    status: 'active',
    rawValue: prem,
    signalPct: signal,
    confidence: 1,
    reason: `高溢价 ${prem.toFixed(2)}% ≥ 警示线 ${corridor.warnLine}%，${dPre >= 0 ? '上涨滞涨' : '下跌抗跌'} β_eff ${betaEff} vs β ${baseBeta}（D_pre ${dPre >= 0 ? '+' : ''}${dPre}%）`,
    meta: { prem, warnLine: corridor.warnLine, beta: baseBeta, effectiveBeta: betaEff, highPremium: true, driverPrePct: dPre },
  };
});

registerFactor('premium_corridor_reversion', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  const corridor = resolveCorridor(sc, ctx, etf);
  const prem = Number.isFinite(sc.prem) ? sc.prem : 0;
  const dPre = Number.isFinite(sc.corridorDriverPct)
    ? sc.corridorDriverPct
    : ((Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0) + 0.85 * (Number.isFinite(ctx.fxChg1dPct) ? ctx.fxChg1dPct : 0));
  if (!corridor) {
    return {
      available: false,
      status: 'missing',
      rawValue: prem,
      signalPct: 0,
      confidence: 0,
      reason: `${etf?.code || '标的'} 未配置溢价走廊`,
    };
  }
  const fp = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
  const baseMeta = {
    prem,
    driverPrePct: dPre,
    median: corridor.median,
    expandLo: corridor.expandLo,
    warnLine: corridor.warnLine,
    ceiling: corridor.ceiling,
    targetAfterKill: corridor.targetAfterKill,
  };
  if (prem >= corridor.ceiling) {
    const killMin = Number.isFinite(p.killClipMinPp) ? p.killClipMinPp : 0.35;
    const killMax = Number.isFinite(p.killClipMaxPp) ? p.killClipMaxPp : 1.60;
    const rawKill = -clamp(corridor.killStrength1d * (prem - corridor.targetAfterKill), killMin, killMax);
    const dFull = Number.isFinite(p.downDayFullDriverPct) ? p.downDayFullDriverPct : -0.3;
    const dGate = Number.isFinite(p.downDayDriverPct) ? p.downDayDriverPct : -0.5;
    const downT = clamp((dFull - dPre) / Math.max(0.01, dFull - dGate), 0, 1);
    const damp = Number.isFinite(p.downDayDamp) ? p.downDayDamp : 0.35;
    const dampMult = 1 - (1 - damp) * downT;
    const signal = rawKill * dampMult;
    return {
      available: true,
      status: dampMult < 1 ? 'damped' : 'active',
      rawValue: prem,
      signalPct: signal,
      confidence: 1,
      reason: `溢价 ${prem.toFixed(2)}% 触及天花板 ${corridor.ceiling}%，向目标 ${corridor.targetAfterKill}% 杀溢价 ${fp(signal)}pp${dampMult < 1 ? `（下跌日防重复看空 ×${dampMult.toFixed(2)}）` : ''}`,
      meta: { ...baseMeta, zone: 'ceiling', rawKillPp: rawKill, downDayDampMult: dampMult, targetPremiumPct: corridor.targetAfterKill, signalPct: signal },
    };
  }
  if (prem >= corridor.warnLine) {
    const warnMin = Number.isFinite(p.warnMinPp) ? p.warnMinPp : 0.20;
    const warnMax = Number.isFinite(p.warnMaxPp) ? p.warnMaxPp : 0.50;
    const t = clamp((prem - corridor.warnLine) / Math.max(0.01, corridor.ceiling - corridor.warnLine), 0, 1);
    const base = -(warnMin + (warnMax - warnMin) * t);
    const upStart = Number.isFinite(p.warnUpDriverPct) ? p.warnUpDriverPct : 0.3;
    const upFull = Number.isFinite(p.warnUpFullPct) ? p.warnUpFullPct : 0.8;
    const upT = clamp((dPre - upStart) / Math.max(0.01, upFull - upStart), 0, 1);
    const openMult = sc.scene === 'open'
      ? (1 - (1 - (Number.isFinite(p.warnUpOpenMult) ? p.warnUpOpenMult : 0.40)) * upT)
      : 1;
    const dFull = Number.isFinite(p.downDayFullDriverPct) ? p.downDayFullDriverPct : -0.3;
    const dGate = Number.isFinite(p.downDayDriverPct) ? p.downDayDriverPct : -0.5;
    const downT = clamp((dFull - dPre) / Math.max(0.01, dFull - dGate), 0, 1);
    const warnDownDamp = Number.isFinite(p.warnDownDayDamp) ? p.warnDownDayDamp : 0.45;
    const downMult = 1 - (1 - warnDownDamp) * downT;
    const signal = base * openMult * downMult;
    const noteParts = [];
    if (sc.scene === 'open' && openMult < 1) noteParts.push('上涨日主要留待收盘回吐');
    if (downMult < 1) noteParts.push(`下跌日防重复看空 ×${downMult.toFixed(2)}`);
    return {
      available: true,
      status: downMult < 1 ? 'damped' : 'active',
      rawValue: prem,
      signalPct: signal,
      confidence: 1,
      reason: `溢价 ${prem.toFixed(2)}% 处于警示区 [${corridor.warnLine}%, ${corridor.ceiling}%)，温和压制 ${fp(signal)}pp${noteParts.length ? `（${noteParts.join('；')}）` : ''}`,
      meta: { ...baseMeta, zone: 'warn', openMult, downDayDampMult: downMult, rawWarnPp: base, signalPct: signal },
    };
  }
  const expandLo = corridor.expandLo;
  const expandGate = Number.isFinite(p.expandDriverMinPct) ? p.expandDriverMinPct : 0.3;
  const expandGateSpan = Number.isFinite(p.expandGateSpanPct) ? p.expandGateSpanPct : 0.5;
  const expandFull = Number.isFinite(p.expandDriverFullPct) ? p.expandDriverFullPct : 1.2;
  if (prem >= expandLo && prem < corridor.warnLine && dPre > expandGate) {
    const gate = clamp((dPre - expandGate) / Math.max(0.01, expandGateSpan), 0, 1);
    const ampT = clamp((dPre - expandGate) / Math.max(0.01, expandFull - expandGate), 0, 1);
    const expandMin = Number.isFinite(p.expandMinPp) ? p.expandMinPp : 0.25;
    const expandMax = Number.isFinite(p.expandMaxPp) ? p.expandMaxPp : 0.55;
    const signal = gate * (expandMin + (expandMax - expandMin) * ampT);
    return {
      available: true,
      status: 'active',
      rawValue: prem,
      signalPct: signal,
      confidence: 1,
      reason: `溢价 ${prem.toFixed(2)}% 处于健康扩张区 [${expandLo}%, ${corridor.warnLine}%) 且 D_pre ${fp(dPre)}% > ${expandGate}%，温和扩张 ${fp(signal)}pp`,
      meta: { ...baseMeta, zone: 'expand', gate, signalPct: signal },
    };
  }
  const repairOffset = Number.isFinite(p.repairOffsetPp) ? p.repairOffsetPp : 2.5;
  const repairFloor = corridor.median - repairOffset;
  if (prem < repairFloor) {
    const span = Math.max(0.01, Number.isFinite(p.repairSpanPp) ? p.repairSpanPp : 2.5);
    const repairMin = Number.isFinite(p.repairMinPp) ? p.repairMinPp : 0.20;
    const repairMax = Number.isFinite(p.repairMaxPp) ? p.repairMaxPp : 0.40;
    const t = clamp((repairFloor - prem) / span, 0, 1);
    const signal = repairMin + (repairMax - repairMin) * t;
    return {
      available: true,
      status: 'active',
      rawValue: prem,
      signalPct: signal,
      confidence: 1,
      reason: `溢价 ${prem.toFixed(2)}% 低于底部修复线 ${(repairFloor).toFixed(2)}%，底部修复 ${fp(signal)}pp`,
      meta: { ...baseMeta, zone: 'repair', repairFloor, signalPct: signal },
    };
  }
  return {
    available: true,
    status: 'inactive',
    rawValue: prem,
    signalPct: 0,
    confidence: 1,
    reason: `溢价 ${prem.toFixed(2)}% 位于走廊中性区（中枢 ${corridor.median}%），不触发回归`,
    meta: { ...baseMeta, zone: 'neutral', signalPct: 0 },
  };
});

registerFactor('peer_spread_100_300', (ctx, etf, cfg, sc) => {
  const pair = ctx.peerSpreadCorridor || {};
  const codes = Array.isArray(pair.pair) ? pair.pair : ['513100', '513300'];
  const [a, b] = codes;
  const code = etf?.code;
  if (code !== a && code !== b) {
    return {
      available: true,
      status: 'inactive',
      rawValue: null,
      signalPct: 0,
      confidence: 1,
      reason: `${code} 基准不同，不参与 ${a}-${b} 价差走廊`,
      meta: { pair: codes, excluded: true, signalPct: 0 },
    };
  }
  const premMap = ctx.peerPremByCode;
  const premA = premMap && premMap.get ? premMap.get(a) : null;
  const premB = premMap && premMap.get ? premMap.get(b) : null;
  if (!Number.isFinite(premA) || !Number.isFinite(premB)) {
    return {
      available: false,
      status: 'missing',
      rawValue: null,
      signalPct: 0,
      confidence: 0,
      reason: `国泰-华夏价差所需静态溢价缺失（${a}:${Number.isFinite(premA) ? premA : '--'} / ${b}:${Number.isFinite(premB) ? premB : '--'}）`,
    };
  }
  const fair = Number.isFinite(pair.fairSpreadPp) ? pair.fairSpreadPp : 2.45;
  const lo = Number.isFinite(pair.loBandPp) ? pair.loBandPp : 1.50;
  const hi = Number.isFinite(pair.hiBandPp) ? pair.hiBandPp : 3.50;
  const speed = Number.isFinite(pair.reversionSpeed1d) ? pair.reversionSpeed1d : 0.12;
  const maxAdj = Number.isFinite(pair.maxAdjPp) ? pair.maxAdjPp : 0.22;
  const spread = premA - premB;
  let delta = 0;
  let zone = 'neutral';
  if (spread < lo) {
    const raw = Math.min(maxAdj, speed * (fair - spread));
    delta = code === a ? raw : -raw;
    zone = 'lowSpread';
  } else if (spread > hi) {
    const raw = Math.min(maxAdj, speed * (spread - fair));
    delta = code === a ? -raw : raw;
    zone = 'highSpread';
  }
  const fp = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
  return {
    available: true,
    status: delta !== 0 ? 'active' : 'inactive',
    rawValue: spread,
    signalPct: delta,
    confidence: 1,
    reason: `国泰-华夏静态价差 ${fp(spread)}pp（走廊 [${lo}, ${hi}]，中枢 ${fair}）${zone === 'neutral' ? '位于区间内不调整' : `，${code === a ? '国泰' : '华夏'}相对${delta > 0 ? '偏多' : '偏空'} ${fp(delta)}pp`}`,
    meta: { pair: codes, spreadPp: spread, fairSpreadPp: fair, loBandPp: lo, hiBandPp: hi, zone, deltaPp: delta, signalPct: delta },
  };
});

registerFactor('volume_turnover_regime', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  const th = cfg.thresholds || {};
  const volumeCtx = (sc.volumeCtx && sc.volumeCtx[etf.code])
    || (ctx.volumeByCode && typeof ctx.volumeByCode.get === 'function' ? ctx.volumeByCode.get(etf.code) : null)
    || sc.volume
    || null;
  const daily = volumeCtx && volumeCtx.daily ? volumeCtx.daily : null;
  if (!daily || !daily.available) {
    return {
      available: false,
      status: 'insufficient_history',
      rawValue: null,
      signalPct: 0,
      confidence: 0,
      reason: `${etf?.code || '标的'} T-1 成交额历史不足（${daily ? daily.days : 0}/${cfg.minHistoryDays || 21} 日），量价因子不生效`,
      meta: { days: daily ? daily.days : 0, need: cfg.minHistoryDays || 21 },
    };
  }
  const fnum = (v, d = 2) => (Number.isFinite(v) ? v.toFixed(d) : '--');
  const quadLabels = {
    shrink_up: '缩量上涨·无量虚涨负修',
    scale_up: '放量大涨·高位放量微压',
    scale_down: '放量大跌·恐慌出清修复',
    shrink_down: '缩量下跌·惜售锁仓修复',
    flat: '量价平稳',
  };
  const baseMeta = {
    prevDate: daily.prevDate,
    amtPrev: daily.amtPrev,
    retPrev: daily.retPrev,
    ma5: daily.ma5,
    ma10: daily.ma10,
    ma20: daily.ma20,
    refAmt: daily.refAmt,
    r5: daily.r5,
    r10: daily.r10,
    r20: daily.r20,
    amtPct20: daily.amtPct20,
    trend5v20: daily.trend5v20,
  };
  const dailyTxt = `昨额 ${fnum(daily.amtPrev)}亿（5日均 ${fnum(daily.ma5)} / 10日 ${fnum(daily.ma10)} / 20日 ${fnum(daily.ma20)}，${fnum(daily.r20)}x 昨涨 ${daily.retPrev >= 0 ? '+' : ''}${fnum(daily.retPrev)}%）`;

  const buildLayerAResult = (gatedLayerB = null, gatedNote = '', extraMeta = {}) => {
    const sig = computeVolumeDailySignal(daily, th, p);
    const label = quadLabels[sig.quad] || '量价平稳';
    const parts = [];
    if (gatedNote) parts.push(`${gatedNote}，沿用 T-1 量价`);
    parts.push(
      `${dailyTxt}·${label}`,
      `四象限 ${sig.sQuad >= 0 ? '+' : ''}${sig.sQuad.toFixed(2)}pp`,
    );
    if (Math.abs(sig.sCrowd) > 1e-9) parts.push(`天量拥挤 ${sig.sCrowd.toFixed(2)}pp`);
    if (Math.abs(sig.sTrend) > 1e-9) parts.push(`量能结构(MA5/20=${fnum(daily.trend5v20)}) ${sig.sTrend >= 0 ? '+' : ''}${sig.sTrend.toFixed(2)}pp`);
    if (daily.amtPct20 != null) parts.push(`昨额20日分位 ${fnum(daily.amtPct20, 1)}%`);
    const active = Math.abs(sig.signalPct) > 1e-6;
    return {
      available: true,
      status: active ? 'active' : 'inactive',
      rawValue: daily.amtPrev,
      signalPct: sig.signalPct,
      confidence: 1,
      reason: parts.join(' · '),
      meta: {
        ...baseMeta,
        ...extraMeta,
        layer: gatedLayerB ? 'A_fallback' : 'A',
        ...(gatedLayerB ? { gatedLayerB } : {}),
        quad: sig.quad,
        sQuad: sig.sQuad,
        sCrowd: sig.sCrowd,
        sTrend: sig.sTrend,
        componentSum: sig.signalPct,
        signalPct: sig.signalPct,
      },
    };
  };

  if (sc.scene !== 'live') {
    return buildLayerAResult();
  }

  // Layer B：盘中当时时刻实时量额 U 型拟合
  const lv = volumeCtx.live || {};
  const phase = ctx.phase;
  const inTrading = phase === 'am' || phase === 'pm';
  if (lv.halted || (etf && etf.halted)) {
    return {
      available: false, status: 'halted', rawValue: null, signalPct: 0, confidence: 0,
      reason: '标停牌（halted），盘中量价拟合强制归零',
      meta: { ...baseMeta, layer: 'B', gated: 'halted' },
    };
  }
  if (sc.isPendingResume || lv.pendingResume) {
    return buildLayerAResult('pending_resume', '早盘临停未复牌（Layer B 未启）');
  }
  if (!inTrading || !lv.tradedToday) {
    return buildLayerAResult('off_session', `非交易时段（${phase || 'off'}，Layer B 未启）`);
  }
  const turnoverYi = Number.isFinite(lv.turnoverYi) ? lv.turnoverYi : null;
  if (turnoverYi == null || turnoverYi <= 0) {
    return {
      available: false, status: 'zero_turnover', rawValue: turnoverYi, signalPct: 0, confidence: 0,
      reason: '当日成交额缺失或为 0，盘中量价拟合强制归零（不误判缩量）',
      meta: { ...baseMeta, layer: 'B', gated: 'zero_turnover' },
    };
  }
  const bjtMin = Number.isFinite(lv.bjtMin) ? lv.bjtMin : ctx.bjtMin;
  const resumed = !!lv.resumedFromHalt;
  const pace = paceCurve(bjtMin, resumed);
  const paceFloor = Number.isFinite(p.paceFloor) ? p.paceFloor : 0.05;
  if (!(pace.progress >= paceFloor)) {
    return buildLayerAResult(
      'early_session',
      `开盘/复牌不足 ${Math.floor(paceFloor * 100)}% 进度（当前 ${(pace.progress * 100).toFixed(1)}%，Layer B 未启）`,
      { paceProgress: pace.progress },
    );
  }
  const refAmt = Number.isFinite(daily.refAmt) ? daily.refAmt : null;
  if (!(refAmt > 0)) {
    return {
      available: false, status: 'missing_ref', rawValue: null, signalPct: 0, confidence: 0,
      reason: '5/10/20 日参考均额缺失，盘中量价拟合不生效',
      meta: { ...baseMeta, layer: 'B', gated: 'missing_ref' },
    };
  }
  const fmax = Math.max(paceFloor, pace.progress);
  const estFullDayYi = turnoverYi / fmax;
  const paceRatio = estFullDayYi / refAmt;
  const expectedAmtNowYi = refAmt * pace.progress;
  let burst15m = null;
  if (Number.isFinite(lv.prev15mTurnoverYi) && Number.isFinite(lv.prev15mBjtMin) && lv.prev15mBjtMin < bjtMin) {
    const prevPace = paceCurve(lv.prev15mBjtMin, resumed).progress;
    const deltaF = Math.max(0, pace.progress - prevPace);
    const deltaAmt = Math.max(0, turnoverYi - lv.prev15mTurnoverYi);
    if (deltaF > 1e-6) {
      burst15m = deltaAmt / Math.max(p.burstFloor ?? 0.01, refAmt * deltaF);
    }
  }
  const spot = Number.isFinite(sc.spotChg) ? sc.spotChg : (Number.isFinite(etf?.chgPct) ? etf.chgPct : 0);
  const corridor = resolveCorridor(sc, ctx, etf);
  const prem = Number.isFinite(sc.prem) ? sc.prem : 0;
  const touchedCeiling = !!(corridor && prem >= corridor.ceiling);
  const expandRatio = Number.isFinite(th.expandRatio) ? th.expandRatio : 1.25;
  const burstTrig = Number.isFinite(th.liveBurst15m) ? th.liveBurst15m : 1.60;
  const shrinkRatio = Number.isFinite(th.liveShrinkRatio) ? th.liveShrinkRatio : 0.72;
  const bigVolume = paceRatio >= expandRatio || (burst15m != null && burst15m >= burstTrig);
  const upSpot = Number.isFinite(p.liveUpSpotPct) ? p.liveUpSpotPct : 0.3;
  const downSpot = Number.isFinite(p.liveDownSpotPct) ? p.liveDownSpotPct : -0.5;
  const shrinkUpSpot = Number.isFinite(p.liveShrinkUpSpotPct) ? p.liveShrinkUpSpotPct : 0.5;
  const shrinkDownSpot = Number.isFinite(p.liveShrinkDownSpotPct) ? p.liveShrinkDownSpotPct : -0.3;
  let rawLive = 0;
  let branch = 'neutral';
  let branchTxt = '量价均衡，盘中无额外修正';
  if (bigVolume) {
    if (spot > upSpot) {
      if (touchedCeiling) {
        rawLive = -clamp((p.liveDistributeCoef ?? 0.28) * (paceRatio - 1.0), p.liveDistributeMinPp ?? 0.12, p.liveDistributeMaxPp ?? 0.50);
        branch = 'distribute_at_ceiling';
        branchTxt = `触${corridor.ceiling}%天花板放量派发预警`;
      } else {
        rawLive = clamp((p.liveExpandCoef ?? 0.25) * (paceRatio - 1.0), p.liveExpandMinPp ?? 0.10, p.liveExpandMaxPp ?? 0.45);
        branch = 'expand_breakout';
        branchTxt = '放量真突破确认';
      }
    } else if (spot < downSpot) {
      rawLive = clamp((p.livePanicCoef ?? 0.22) * (paceRatio - 1.0), p.livePanicMinPp ?? 0.08, p.livePanicMaxPp ?? 0.40);
      branch = 'panic_absorption';
      branchTxt = '恐慌放量换手·尾盘承接修正';
    }
  } else if (paceRatio < shrinkRatio) {
    if (spot > shrinkUpSpot) {
      rawLive = -clamp((p.liveShrinkUpCoef ?? 0.40) * (shrinkRatio - paceRatio) + 0.10, p.liveShrinkUpMinPp ?? 0.10, p.liveShrinkUpMaxPp ?? 0.40);
      branch = 'shrink_up_fade';
      branchTxt = '无量虚涨·买盘跟进不足';
    } else if (spot < shrinkDownSpot) {
      rawLive = clamp((p.liveShrinkDownCoef ?? 0.30) * (shrinkRatio - paceRatio) + 0.08, p.liveShrinkDownMinPp ?? 0.08, p.liveShrinkDownMaxPp ?? 0.30);
      branch = 'shrink_down_support';
      branchTxt = '缩量惜售·温和托底';
    }
  }
  const clipped = clamp(rawLive, p.liveClipMinPp ?? -0.65, p.liveClipMaxPp ?? 0.60);
  const pEff = Number.isFinite(sc.itemProgress) ? sc.itemProgress : (Number.isFinite(ctx.progress) ? ctx.progress : pace.progress);
  const timeDecay = Math.sqrt(Math.max(p.liveTimeFloor ?? 0.15, 1 - clamp(pEff, 0, 1)));
  const signalPct = clipped * timeDecay;
  const active = Math.abs(signalPct) > 1e-6;
  const burstTxt = burst15m != null ? `，15m加速 ${burst15m.toFixed(2)}x` : '';
  const reason = `实时 ${turnoverYi.toFixed(2)}亿 vs 同进度均额 ${expectedAmtNowYi.toFixed(2)}亿（预计全天 ${estFullDayYi.toFixed(2)}亿 / ${paceRatio.toFixed(2)}x ${branch === 'neutral' ? '均衡' : branchTxt}${burstTxt}${touchedCeiling ? ' · 已触天花板' : ''}；时间收敛 ×${timeDecay.toFixed(2)}）`;
  return {
    available: true,
    status: active ? 'active' : 'inactive',
    rawValue: turnoverYi,
    signalPct,
    confidence: 1,
    reason,
    meta: {
      ...baseMeta,
      layer: 'B',
      bjtMin,
      paceProgress: Math.round(pace.progress * 10000) / 10000,
      paceMode: pace.mode,
      elapsedMin: pace.elapsedMin,
      turnoverYi,
      prev15mTurnoverYi: Number.isFinite(lv.prev15mTurnoverYi) ? lv.prev15mTurnoverYi : null,
      expectedAmtNowYi: Math.round(expectedAmtNowYi * 1000) / 1000,
      estFullDayYi: Math.round(estFullDayYi * 1000) / 1000,
      paceRatio: Math.round(paceRatio * 100) / 100,
      burst15m: burst15m != null ? Math.round(burst15m * 100) / 100 : null,
      resumeMode: resumed,
      touchedCeiling,
      branch,
      rawLivePp: Math.round(rawLive * 10000) / 10000,
      clippedPp: Math.round(clipped * 10000) / 10000,
      timeDecay: Math.round(timeDecay * 10000) / 10000,
      signalPct: Math.round(signalPct * 10000) / 10000,
    },
  };
});

registerFactor('premium_structure_ou', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  const prem = sc.prem ?? 0;
  const z = sc.zPrem ?? 0;
  const driver = Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0;
  const openGate = p.openTrendGatePct ?? 0.5;
  const openFull = Math.max(openGate + 0.01, p.openTrendFullPct ?? 1.0);
  const absDriver = Math.abs(driver);
  const strong = absDriver <= openGate
    ? 0
    : clamp(Math.sign(driver) * (absDriver - openGate) / (openFull - openGate), -1, 1);
  const dirPos = Math.max(0, strong);
  const dirNeg = Math.max(0, -strong);
  const flat = 1 - Math.abs(strong);

  const structBoost = piecewiseLinear(p.structNodes, prem);
  const zAdj = clamp((p.zAdjScale ?? 0.20) * z, p.zAdjMin ?? -0.22, p.zAdjMax ?? 0.40);
  const stateBoost = sc.isPaused ? (p.pausedBoost ?? 0.30) : sc.isLimited ? (p.limitedBoost ?? 0.12) : 0;
  const premBoost = clamp(structBoost + zAdj + stateBoost, p.premBoostMin ?? 0.15, p.premBoostMax ?? 1.05);

  const lowPremAdj = (prem >= 10 ? 0.18 : -0.08) + clamp(0.08 * z, -0.08, 0.18);
  const upOpen = premBoost + lowPremAdj;
  const downAmp = clamp(
    structBoost * (p.downAmpStructMult ?? 0.72)
      + Math.max(p.downAmpZMin ?? -0.12, (p.downAmpZCoef ?? 0.14) * z),
    p.downAmpMin ?? 0.18,
    p.downAmpMax ?? 0.72,
  );
  const downOpen = -(prem >= 8 || sc.zPos >= 0.8 ? downAmp : 0.25);
  const ouDrift = prem >= 15 ? Math.min(-0.08, -0.10 - 0.08 * z) : -0.12 * sc.zPos;

  const openSignal = dirPos * upOpen + dirNeg * downOpen + flat * ouDrift;

  // 连续趋势回吐（替代原三段阈值分支）
  const baseFade = prem >= (p.zHighThreshold ?? 25)
    ? (p.trendFadeBaseHigh ?? 0.85)
    : prem >= (p.zMidThreshold ?? 10)
      ? (p.trendFadeBaseMid ?? 0.52)
      : (p.trendFadeBaseLow ?? 0.15);
  const trendFadeMult = (driver >= ctx.engineParams.trendFadeDriverMin && z < ctx.engineParams.trendFadeZMax)
    ? ((sc.isPaused || sc.isLimited) ? ctx.engineParams.trendFadePausedMult : ctx.engineParams.trendFadeNormalMult)
    : 1;
  const ouFade = clamp(
    (baseFade + 0.18 * z) * trendFadeMult,
    ctx.engineParams.ouFadeMin,
    ctx.engineParams.ouFadeMax,
  );
  const ouSupport = clamp(
    (prem >= 10 ? (p.ouSupportHigh ?? 0.48) : (p.ouSupportLow ?? 0.24)) - (p.ouSupportZCoef ?? 0.10) * z,
    p.ouSupportMin ?? 0.20,
    p.ouSupportMax ?? 0.72,
  );
  const ouSupportCloseMult = p.ouSupportCloseMult ?? 0.72;

  let signal;
  let phaseTxt;
  if (sc.scene === 'open') {
    signal = openSignal;
    phaseTxt = '开盘溢价弹性';
  } else if (dirPos > 0) {
    signal = openSignal - ouFade;
    phaseTxt = '收盘/实时 OU 回吐';
  } else if (dirNeg > 0) {
    signal = openSignal + ouSupport * ouSupportCloseMult;
    phaseTxt = '收盘/实时 OU 支撑';
  } else {
    signal = openSignal;
    phaseTxt = '窄幅 OU 漂移';
  }
  const stateTxt = dirPos > 0
    ? (sc.isPaused ? ' · 暂停申购上行加成' : sc.isLimited ? ' · 限购上行加成' : '')
    : '';
  return {
    available: true,
    status: 'active',
    rawValue: prem,
    signalPct: signal,
    confidence: 1,
    reason: `溢价 ${prem.toFixed(1)}%（Z=${z.toFixed(2)}）${phaseTxt}${stateTxt}${trendFadeMult < 1 ? ' · 趋势回吐收缩' : ''}`,
    meta: { prem, zPrem: z, premBoost, downAmp, ouFade, ouSupport, ouSupportCloseMult, trendFadeMult, openSignal },
  };
});

registerFactor('premium_history_regime', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  const an = sc.analyticsItem || ctx.analyticsItem || {};
  const k5 = an.kill5d || {};
  const lookback = Number.isFinite(p.lookbackDays) ? p.lookbackDays : 120;
  const minHist = Number.isFinite(cfg.minHistoryDays) ? cfg.minHistoryDays : 20;
  const minAnalog = Number.isFinite(cfg.minAnalogSamples) ? cfg.minAnalogSamples : 8;

  const dynAll = Array.isArray(an.dynPremHist) ? an.dynPremHist : [];
  const navAll = Array.isArray(etf?.premHist) ? etf.premHist : [];
  let today = typeof ctx.bjtDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ctx.bjtDate)
    ? ctx.bjtDate
    : (typeof k5.asOfDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(k5.asOfDate) ? k5.asOfDate : null);
  if (!today) {
    for (const r of dynAll.concat(navAll)) {
      if (r && typeof r.d === 'string' && (!today || r.d > today)) today = r.d;
    }
  }

  const dynHist = normalizePremHistory(dynAll, today, lookback);
  const navSeries = normalizePremHistory(navAll, today, lookback);
  let hist;
  let historySource;
  if (dynHist.length >= minHist) {
    hist = dynHist;
    historySource = 'dynPremHist';
  } else if (navSeries.length >= minHist && navSeries.length > dynHist.length) {
    hist = navSeries;
    historySource = 'premHist';
  } else if (dynHist.length >= navSeries.length) {
    hist = dynHist;
    historySource = 'dynPremHist';
  } else {
    hist = navSeries;
    historySource = 'premHist';
  }
  if (!hist.length) {
    return {
      available: false,
      status: 'missing',
      rawValue: null,
      signalPct: 0,
      confidence: 0,
      reason: '溢价历史不足（无早于当日的 dynPremHist/premHist），因子不生效',
      meta: { historySource: null, historyDays: 0 },
    };
  }

  const historyConf = clamp(hist.length / minHist, 0, 1);
  const premNow = Number.isFinite(sc.prem)
    ? sc.prem
    : (Number.isFinite(etf?.premiumPct) ? etf.premiumPct : (Number.isFinite(etf?.navPremiumPct) ? etf.navPremiumPct : hist[hist.length - 1].v));
  const driver = Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0;
  const iopvSrc = (etf?.quality && etf.quality.iopvSource) || etf?.iopvSource || null;
  const iopvAvailable = sc.iopvAvailable != null
    ? !!sc.iopvAvailable
    : (ctx.iopvAvailable != null
      ? !!ctx.iopvAvailable
      : (Number.isFinite(etf?.premiumPct) && isLiveIopvSource(iopvSrc)));
  // 历史分位只用截至 T-1 的序列 + 正交后的当前溢价重算，不信任可能含当日动态点的 kill5d
  const vals = hist.map((x) => x.v);
  const pct120 = (vals.filter((v) => v <= premNow).length / vals.length) * 100;

  // 1) 历史相似溢价 → 次日条件漂移（严格早于今日，同申赎状态组 + ±1.5pp）
  const curState = etf?.sgState || (sc.isPaused ? 'paused' : sc.isLimited ? 'limited' : null);
  const curGroup = premStateGroup(curState);
  const tol = Number.isFinite(p.analogTolerancePp) ? p.analogTolerancePp : 1.5;
  const analogDeltas = [];
  for (let i = 0; i < hist.length - 1; i++) {
    const a = hist[i];
    const b = hist[i + 1];
    if (!(a.d < today && b.d < today)) continue;
    if (Math.abs(a.v - premNow) > tol) continue;
    const grp = premStateGroup(navStateAt(etf?.navHist, a.d));
    if (curGroup !== 'unknown' && grp !== curGroup) continue;
    analogDeltas.push(b.v - a.v);
  }
  const analogN = analogDeltas.length;
  const analogMedian = medianOf(analogDeltas);
  const analogDecay = analogN > 0 ? clamp(analogN / minAnalog, 0, 1) : 0;
  const analogGate = p.analogDriverGatePct ?? 0.5;
  const analogFull = Math.max(analogGate + 0.01, p.analogDriverFullPct ?? 1.0);
  const absDriver = Math.abs(driver);
  const analogDriverMult = absDriver <= analogGate
    ? 0
    : clamp((absDriver - analogGate) / (analogFull - analogGate), 0, 1);
  const sAnalog = analogMedian != null
    ? (Number.isFinite(p.analogShrink) ? p.analogShrink : 0.45) * analogMedian * analogDecay * analogDriverMult
    : 0;

  // 2) 近 5 日溢价斜率：急扩过热负修正 / 急杀超跌正修复
  const win = Number.isFinite(p.slopeWindowDays) ? p.slopeWindowDays : 5;
  const delta5 = hist.length >= win ? premNow - hist[hist.length - win].v : null;
  const slopeTrigger = Number.isFinite(p.slopeTriggerPp) ? p.slopeTriggerPp : 3.0;
  const overheat = delta5 != null && delta5 > slopeTrigger && pct120 > (p.overheatPct ?? 80);
  const oversoldDriverMin = Number.isFinite(p.oversoldDriverMinPct) ? p.oversoldDriverMinPct : 0.5;
  const oversold = delta5 != null && delta5 < -slopeTrigger && driver >= oversoldDriverMin;
  let sSlope = 0;
  if (overheat || oversold) {
    const raw = -(Number.isFinite(p.slopeCoef) ? p.slopeCoef : 0.12) * delta5;
    sSlope = clamp(raw, Number.isFinite(p.slopeClipMin) ? p.slopeClipMin : -0.80, Number.isFinite(p.slopeClipMax) ? p.slopeClipMax : 0.60);
  }

  // 3) live 盘中真实 IOPV 溢价相对昨收的瞬时超调（缺失不伪造，降权）
  const isLive = sc.scene === 'live';
  const isIntradayPhase = ctx.phase === 'am' || ctx.phase === 'pm';
  let sIntraday = 0;
  let deltaIntraday = null;
  let prevClosePrem = null;
  let intradayMissing = false;
  if (isLive && isIntradayPhase) {
    const livePrem = Number.isFinite(sc.prem)
      ? Number(sc.prem)
      : (Number.isFinite(etf?.premiumPct) ? Number(etf.premiumPct) : null);
    const sourceOk = sc.premiumSource
      ? isLiveIopvSource(sc.premiumSource)
      : isLiveIopvSource(iopvSrc);
    const liveIopvOk = iopvAvailable && sourceOk && livePrem != null;
    const prevIopv = prevCloseIopvPrem(etf, today);
    prevClosePrem = prevIopv ? prevIopv.v : hist[hist.length - 1].v;
    if (!liveIopvOk || prevClosePrem == null) {
      intradayMissing = true;
    } else {
      deltaIntraday = livePrem - prevClosePrem;
      const trig = Number.isFinite(p.intradayTriggerPp) ? p.intradayTriggerPp : 1.5;
      if (deltaIntraday > trig && pct120 > (p.intradayOverheatPct ?? 85)) {
        sIntraday = -(Number.isFinite(p.intradayUpCoef) ? p.intradayUpCoef : 0.22) * (deltaIntraday - trig);
      } else if (deltaIntraday < -trig && driver > 0) {
        sIntraday = (Number.isFinite(p.intradayDownCoef) ? p.intradayDownCoef : 0.15) * (-deltaIntraday - trig);
      }
    }
  }

  const total = sAnalog + sSlope + sIntraday;
  const missingCap = Number.isFinite(p.missingIopvConfCap) ? p.missingIopvConfCap : 0.40;
  const confPenalty = !iopvAvailable
    ? missingCap
    : ((isLive && intradayMissing) ? (Number.isFinite(p.liveMissingIopvConf) ? p.liveMissingIopvConf : 0.65) : 1);
  const confidence = clamp(historyConf * confPenalty, 0, 1);
  const regimeKey = overheat ? 'highPctOverheat' : (isLive ? 'intradayLive' : 'normal');

  const fp = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}`;
  const parts = [];
  if (Math.abs(sSlope) > 1e-9 || overheat || oversold) {
    parts.push(`5日${overheat ? '过热' : oversold ? '超跌' : ''}斜率 ${fp(sSlope)}pp（Δ5 ${fp(delta5)}pp，分位 ${pct120.toFixed(1)}%）`);
  } else if (delta5 != null) {
    parts.push(`5日Δ ${fp(delta5)}pp · 分位 ${pct120.toFixed(1)}% 未触发`);
  }
  parts.push(analogN
    ? `同类次日漂移 ${fp(sAnalog)}pp（N=${analogN}${analogDecay < 1 ? ` 衰减×${analogDecay.toFixed(2)}` : ''}，中位 ${fp(analogMedian)}pp）`
    : '同类样本 0');
  if (isLive && isIntradayPhase) {
    if (intradayMissing) parts.push(iopvAvailable ? '盘中 IOPV/昨收缺失，盘中项 0 并降权' : 'IOPV 缺失，盘中项 0 且置信度上限 0.40');
    else if (deltaIntraday != null) parts.push(`盘中Δ ${fp(deltaIntraday)}pp → ${fp(sIntraday)}pp`);
  } else if (!iopvAvailable) {
    parts.push('IOPV 缺失，置信度上限 0.40');
  }
  const sourceTxt = historySource === 'dynPremHist' ? '动态溢价历史' : '净值溢价历史(回退)';
  const lowHistTxt = hist.length < minHist ? ` · 历史<${minHist}日置信度 ${historyConf.toFixed(2)}` : '';

  return {
    available: true,
    status: Math.abs(total) > 1e-6 ? 'active' : 'inactive',
    rawValue: premNow,
    signalPct: total,
    confidence,
    regimeKey,
    reason: `${sourceTxt} ${hist.length}日（截至 ${today || 'T-1'}）· ${parts.join(' · ')}${lowHistTxt}`,
    meta: {
      historySource,
      historyDays: hist.length,
      historyCutoff: today,
      historyConfidence: historyConf,
      confidencePenalty: confPenalty,
      iopvAvailable,
      premiumNow: premNow,
      percentile120d: pct120,
      delta5Pp: delta5,
      overheat,
      oversold,
      analogSamples: analogN,
      analogMedian1dPp: analogMedian,
      analogDecay,
      analogDriverMult,
      sAnalog,
      sSlope,
      sIntraday,
      deltaIntradayPp: deltaIntraday,
      prevClosePrem,
      intradayMissing,
      signalTotal: total,
    },
  };
});

registerFactor('oversold_rebound', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  // 严格 T-1 口径：优先取昨日收盘涨跌幅（daily.retPrev 或严格 d < bjtDate 的 hist 末两根），
  // 仅在非盘中时段（pre/off）且缺少日线时才允许回退 etf.chgPct，杜绝盘中把当日下跌误当「昨日超跌」
  const volEntry = ctx.volumeByCode && typeof ctx.volumeByCode.get === 'function' ? ctx.volumeByCode.get(etf?.code) : null;
  let chg = (volEntry && volEntry.daily && Number.isFinite(volEntry.daily.retPrev)) ? volEntry.daily.retPrev : null;
  let chgSource = chg != null ? 'daily_ret_prev' : null;
  if (chg == null && Array.isArray(etf?.hist) && etf.hist.length >= 2) {
    const past = etf.hist
      .filter((r) => r && Number.isFinite(Number(r.v)) && Number(r.v) > 0 && (!ctx.bjtDate || !r.d || r.d < ctx.bjtDate));
    if (past.length >= 2) {
      const p1 = Number(past[past.length - 1].v);
      const p2 = Number(past[past.length - 2].v);
      if (p2 > 0) {
        chg = Math.round(((p1 / p2) - 1) * 10000) / 100;
        chgSource = 'hist_prev_close';
      }
    }
  }
  const inTrading = ctx.phase === 'am' || ctx.phase === 'pm';
  if (chg == null && !inTrading && Number.isFinite(etf?.chgPct)) {
    chg = etf.chgPct;
    chgSource = 'off_session_chg';
  }
  const driver = Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0;
  if (chg == null) {
    return { available: false, status: 'missing', rawValue: null, signalPct: 0, confidence: 0, reason: '昨日收盘涨跌幅缺失（已屏蔽盘中当日涨跌），超跌修复不生效' };
  }
  const over = clamp((-chg - (p.dropStartPct ?? 1.0)) / Math.max(0.01, (p.dropFullPct ?? 2.0) - (p.dropStartPct ?? 1.0)), 0, 1);
  const gate = clamp((driver - (p.driverGateStartPct ?? 0.1)) / (p.driverGateSpanPct ?? 0.8), 0, 1);
  const raw = over * gate * Math.min(p.maxSignalPct ?? 0.75, Math.max(0, -chg) * (p.absFactor ?? 0.20));
  return {
    available: true,
    status: raw > 0 ? 'active' : 'inactive',
    rawValue: chg,
    signalPct: raw,
    confidence: 1,
    reason: raw > 0
      ? `昨日 ${chg}% 超跌 + 海外驱动 ${driver >= 0 ? '+' : ''}${driver}% 修复 ${raw.toFixed(2)}pp`
      : `昨日 ${chg}% 未触发超跌修复`,
    meta: { chgPct: chg, chgSource, over, gate },
  };
});

registerFactor('lof_161130_anchor', (ctx, etf, cfg, sc) => {
  const lof = sc.lof161130;
  if (!lof || !lof.available) {
    const st = lof ? lof.status : 'missing';
    return {
      available: false,
      status: st || 'missing',
      rawValue: null,
      signalPct: 0,
      confidence: 0,
      reason: (lof && lof.reason) || '161130 行情缺失，权重归零',
      meta: lof ? { delta15mPct: lof.delta15mPct, momentumAvailable: lof.momentumAvailable } : {},
    };
  }
  const excess = lof.chgPct - (Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0);
  const mom = (cfg.momentumWeight15m ?? 0.20) * (lof.delta15mPct || 0);
  const rawSignal = excess + mom;
  const beta = (cfg.betaByCode && Number.isFinite(cfg.betaByCode[etf.code])) ? cfg.betaByCode[etf.code] : 1;
  return {
    available: true,
    status: 'active',
    rawValue: excess,
    signalPct: rawSignal,
    confidence: lof.confidence,
    reason: `161130 涨跌 ${lof.chgPct >= 0 ? '+' : ''}${lof.chgPct}% − 驱动 ${ctx.driverPrePct >= 0 ? '+' : ''}${ctx.driverPrePct}% = 超额 ${excess >= 0 ? '+' : ''}${excess.toFixed(2)}pp；15m 动量 ${lof.delta15mPct >= 0 ? '+' : ''}${lof.delta15mPct}% × ${cfg.momentumWeight15m ?? 0.20}${lof.momentumAvailable ? '' : '（采样缺失按 0）'}；跨标的 β ${beta}`,
    meta: {
      code: '161130',
      chgPct: lof.chgPct,
      delta15mPct: lof.delta15mPct,
      momentumWeight15m: cfg.momentumWeight15m ?? 0.20,
      excessPct: excess,
      betaByCode: beta,
      turnoverYi: lof.turnoverYi,
      confidence: lof.confidence,
      momentumAvailable: lof.momentumAvailable,
      raw: lof,
    },
  };
});

registerFactor('intraday_overseas_drift', (ctx, etf, cfg, sc) => {
  const d = Number.isFinite(ctx.intradayDeltaPct) ? ctx.intradayDeltaPct : 0;
  return {
    available: true,
    status: 'active',
    rawValue: d,
    signalPct: d * sc.beta,
    confidence: 1,
    reason: `盘中海外增量 ${d >= 0 ? '+' : ''}${d}% × β ${sc.beta}`,
  };
});

registerFactor('intraday_micro_tilt', (ctx, etf, cfg, sc) => {
  const p = cfg.params || {};
  const d = Number.isFinite(ctx.intradayDeltaPct) ? ctx.intradayDeltaPct : 0;
  const vr = Number.isFinite(etf?.volRatio) ? etf.volRatio : 1.0;
  const prem = sc.prem ?? 0;
  const z = sc.zPrem ?? 0;
  const phiVol = clamp((p.phiBase ?? 0.65) + (p.phiSlope ?? 0.28) * Math.min(p.phiVrCap ?? 1.6, vr), p.phiMin ?? 0.65, p.phiMax ?? 1.1);
  const etaPrem = (prem >= (p.premHigh ?? 12) || z >= (p.zHigh ?? 1.0))
    ? (d >= 0 ? (p.etaUp ?? 0.72) : (p.etaDown ?? 1.22))
    : 1.0;
  const tilt = phiVol * etaPrem - 1;
  return {
    available: true,
    status: Math.abs(tilt) > 0.001 ? 'active' : 'inactive',
    rawValue: tilt,
    signalPct: d * sc.beta * tilt,
    confidence: 1,
    reason: `量比 ${vr.toFixed(2)} → φ ${phiVol.toFixed(2)} × 溢价系数 ${etaPrem.toFixed(2)}，倾斜 ${tilt >= 0 ? '+' : ''}${tilt.toFixed(2)} × 海外增量贡献`,
    meta: { volRatio: vr, phiVol, etaPrem, tilt },
  };
});

registerFactor('spot_price_anchor', (ctx, etf, cfg, sc) => {
  const spot = sc.spotChg;
  const isPendingResume = !!sc.isPendingResume;
  const phase = ctx.phase;
  if (isPendingResume || spot == null || !(ctx.spotAnchored || phase === 'post')) {
    return {
      available: false,
      status: isPendingResume ? 'pending_resume' : 'missing',
      rawValue: null,
      signalPct: 0,
      confidence: 0,
      reason: isPendingResume ? '早盘例行临停未开盘，禁止用 0% 伪现价锚定' : '当前无可锚定场内现价',
    };
  }
  if (phase === 'post') {
    return {
      available: true,
      status: 'active',
      rawValue: spot,
      signalPct: spot,
      confidence: 1,
      reason: `盘后收敛至收盘实价 ${spot >= 0 ? '+' : ''}${spot}%`,
      meta: { weight: 1, anchorMode: 'close' },
    };
  }
  const w = Math.pow(Math.max(0, Math.min(1, sc.itemProgress ?? ctx.progress ?? 0)), ctx.engineParams.liveSpotWeightPower);
  return {
    available: true,
    status: 'active',
    rawValue: spot,
    signalPct: spot,
    confidence: w,
    reason: `现价 ${spot >= 0 ? '+' : ''}${spot}% 锚定权重 progress^${ctx.engineParams.liveSpotWeightPower}=${w.toFixed(3)}`,
    meta: { weight: w, anchorMode: 'spot', itemProgress: sc.itemProgress ?? ctx.progress ?? 0 },
  };
});

registerFactor('intraday_analog_15m', (ctx, etf, cfg) => {
  const map = ctx && ctx.analog15mByCode;
  const info = map && typeof map.get === 'function' ? map.get(etf.code) : (map && map[etf.code]);
  const p = (cfg && cfg.params) || {};
  const minBars = Number.isFinite(p.minElapsedBars) ? p.minElapsedBars : 3;
  const minDays = Number.isFinite(p.minMatchedDays) ? p.minMatchedDays : 6;
  const minEss = Number.isFinite(p.minEss) ? p.minEss : 3;
  if (!info || !info.available || !Number.isFinite(info.rawResidualPct)) {
    return {
      available: false,
      status: (info && info.status) || 'no_15m_history',
      signalPct: 0,
      confidence: 0,
      reason: '盘中 15m 相似样本未就绪（Shadow 观测）',
    };
  }
  if ((info.elapsedBars || 0) < minBars || (info.matchedDays || 0) < minDays || (info.ess || 0) < minEss) {
    return {
      available: false,
      status: 'insufficient_15m_samples',
      signalPct: 0,
      confidence: 0,
      reason: `15m 样本未达门槛（已走 ${info.elapsedBars || 0} 根 / 命中 ${info.matchedDays || 0} 天 / ESS ${info.ess || 0}）`,
    };
  }
  const conf = clamp((info.ess || 0) / 6, 0, 1) * clamp(info.avgScore || 0.7, 0.3, 1);
  return {
    available: true,
    status: 'shadow',
    rawValue: info.rawResidualPct,
    signalPct: info.rawResidualPct,
    confidence: conf,
    reason: `15m 相似 K 线剩余原始中枢 ${info.rawResidualPct >= 0 ? '+' : ''}${info.rawResidualPct}%（命中 ${info.matchedDays} 天 · ESS ${info.ess} · Shadow 权重 0）`,
    meta: { elapsedBars: info.elapsedBars, matchedDays: info.matchedDays, ess: info.ess, template: info.template },
  };
});

const spectralFeatures = require('./strategies/spectral-features');
let _spectralDb = null;
function getSpectralDb() {
  if (!_spectralDb) {
    try { _spectralDb = require('./db'); } catch { _spectralDb = null; }
  }
  return _spectralDb;
}

registerFactor('spectral_micro_clf', (ctx, etf, cfg) => {
  const p = (cfg && cfg.params) || {};
  const model = p.models && etf && etf.code ? p.models[etf.code] : null;
  if (!model) {
    return {
      available: false,
      status: 'missing',
      signalPct: 0,
      confidence: 0,
      reason: '该标的未配置频域曲率微分类器权重',
    };
  }

  // 优先读取已有历史收盘，其次回退本地 SQLite market_bars（零网络请求）
  let closes = [];
  if (etf && Array.isArray(etf.history) && etf.history.length >= 22) {
    closes = etf.history.map((r) => Number(r.close ?? r.c ?? r.price)).filter((v) => Number.isFinite(v) && v > 0);
  }
  if (closes.length < 22) {
    const db = getSpectralDb();
    if (db && typeof db.barsGet === 'function') {
      try {
        const bars = db.barsGet(etf.code, { freq: '1d', limit: 35 }) || [];
        closes = bars.map((b) => Number(b.close)).filter((v) => Number.isFinite(v) && v > 0);
      } catch { /* ignore */ }
    }
  }
  if (closes.length < 22) {
    return {
      available: false,
      status: 'insufficient_history',
      signalPct: 0,
      confidence: 0,
      reason: `频域曲率日线样本不足（当前 ${closes.length} 根，需 ≥22 根）`,
    };
  }

  const feats = spectralFeatures.extractBarSpectralFeatures(closes);
  const res = spectralFeatures.evalMicroClassifier(feats, model);
  if (!res) {
    return { available: false, status: 'error', signalPct: 0, confidence: 0, reason: '频域曲率特征计算失败' };
  }

  const deadzone = Number.isFinite(p.deadzone) ? p.deadzone : 0.06;
  const maxSig = Number.isFinite(p.maxSignalPct) ? p.maxSignalPct : 0.18;
  const activeW = Number.isFinite(model.activeWeight) ? model.activeWeight : 0;
  const probPct = (res.probUp * 100).toFixed(1);
  const dev = res.probUp - 0.5;
  const curvStr = feats[2].toFixed(2);
  const phaseStr = feats[4].toFixed(2);

  if (activeW <= 0) {
    return {
      available: true,
      status: 'shadow',
      rawValue: res.probUp,
      signalPct: 0,
      confidence: 0,
      reason: `频域曲率微分类器（Shadow 观测）：看涨概率 ${probPct}%（曲率 ${curvStr} · 低频相位 ${phaseStr} · OOS ${model.oosHitPct}% 无显著超额，权重 0）`,
      meta: { probUp: res.probUp, edge: res.edge, curvature: feats[2], lowFreqPhase: feats[4], oosHitPct: model.oosHitPct, shadow: true },
    };
  }

  if (Math.abs(dev) < deadzone) {
    const loP = Math.round((0.5 - deadzone) * 100);
    const hiP = Math.round((0.5 + deadzone) * 100);
    return {
      available: true,
      status: 'inactive',
      rawValue: res.probUp,
      signalPct: 0,
      confidence: 1,
      reason: `频域曲率微分类器：看涨概率 ${probPct}% 处于中性死区（${loP}%~${hiP}%，曲率 ${curvStr}），贡献归 0`,
      meta: { probUp: res.probUp, edge: res.edge, curvature: feats[2], lowFreqPhase: feats[4], oosHitPct: model.oosHitPct },
    };
  }

  const scaled = clamp((dev / 0.18) * maxSig * activeW, -maxSig, maxSig);
  const signalPct = Math.round(scaled * 1000) / 1000;
  const dirLabel = signalPct >= 0 ? '偏多共振' : '偏空警惕';
  return {
    available: true,
    status: 'active',
    rawValue: res.probUp,
    signalPct,
    confidence: 1,
    reason: `频域曲率微分类器（${dirLabel}）：看涨概率 ${probPct}%（高置信 OOS ${model.oosHitPct}% · 曲率 ${curvStr} · 低频相位 ${phaseStr}）→ ${signalPct >= 0 ? '+' : ''}${signalPct.toFixed(2)}pp`,
    meta: { probUp: res.probUp, edge: res.edge, curvature: feats[2], lowFreqPhase: feats[4], oosHitPct: model.oosHitPct },
  };
});

module.exports = {
  registerFactor,
  getFactor,
  listFactors,
  unregisterFactor,
  resolveLof161130Context,
  appendLof161130Sample,
  elapsedTradingMin,
  findLofFactorCfg,
  piecewiseLinear,
  paceCurve,
  resolveVolumeDailyHistory,
  computeVolumeDailySignal,
  clamp,
};
