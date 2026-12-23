'use strict';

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

registerFactor('fx_usdcny', (ctx) => {
  const fx = Number.isFinite(ctx.fxChg1dPct) ? ctx.fxChg1dPct : 0;
  return {
    available: true,
    status: 'active',
    rawValue: fx,
    signalPct: fx,
    confidence: 1,
    reason: `USD/CNY 单日 ${fx >= 0 ? '+' : ''}${fx}%`,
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
      : (Number.isFinite(etf?.premiumPct) && (iopvSrc == null || iopvSrc === 'eastmoney')));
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
      ? sc.premiumSource === 'eastmoney'
      : (iopvSrc == null || iopvSrc === 'eastmoney');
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
  const chg = Number.isFinite(etf?.chgPct) ? etf.chgPct : null;
  const driver = Number.isFinite(ctx.driverPrePct) ? ctx.driverPrePct : 0;
  if (chg == null) {
    return { available: false, status: 'missing', rawValue: null, signalPct: 0, confidence: 0, reason: '昨日涨跌幅缺失，超跌修复不生效' };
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
    meta: { chgPct: chg, over, gate },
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
  clamp,
};
