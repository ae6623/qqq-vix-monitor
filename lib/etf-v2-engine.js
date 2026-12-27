'use strict';

/**
 * 纳指 ETF 预判 V2 通用因子合成引擎（无 IO）
 *
 * 所有因子来自 lib/etf-v2-factors.config.js，计算实现来自 lib/etf-v2-factors.js 注册表。
 * 引擎只负责：海外双擎融合、因子求值/裁剪/跨标的 Beta/状态权重/置信度加权、连续合成、
 * 动态区间半宽、现价锚定 blend、停牌/临盘锁定与 factorBreakdown 输出。
 * 新增因子无需修改本文件。
 */

const {
  ENGINE_VERSION,
  BOUNDS,
  ENGINE_PARAMS,
  GROUP_CAPS,
  premiumCorridors: DEFAULT_PREMIUM_CORRIDORS,
  peerSpreadCorridor: DEFAULT_PEER_SPREAD_CORRIDOR,
  usHolidayMode: DEFAULT_US_HOLIDAY_MODE,
  FACTORS,
} = require('./etf-v2-factors.config');
const { prevCnTradingDate } = require('./cn-calendar');
const { isLiveIopvSource } = require('./etf-iopv');
const {
  getFactor,
  listFactors,
  findLofFactorCfg,
  elapsedTradingMin,
  resolveVolumeDailyHistory,
  clamp: clampUtil,
} = require('./etf-v2-factors');

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function r4(n) {
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function buildPremiumAlert(prem, corridor, source) {
  if (!corridor || !Number.isFinite(prem)) return null;
  if (prem >= corridor.ceiling) {
    return {
      level: 'ceiling',
      breached: true,
      label: `触${corridor.ceiling}%天花板·防杀溢价`,
      message: `已触及 ${corridor.ceiling}% 溢价天花板，历史回落概率 ${corridor.breachDropProbPct ?? '--'}%`,
      ceiling: corridor.ceiling,
      warnLine: corridor.warnLine,
      targetAfterKill: corridor.targetAfterKill,
      breachDropProbPct: corridor.breachDropProbPct ?? null,
      source: source || null,
    };
  }
  if (prem >= corridor.warnLine) {
    return {
      level: 'warn',
      breached: false,
      label: `近${corridor.warnLine}%警示区`,
      message: `溢价 ${prem.toFixed(2)}% 进入 ${corridor.warnLine}% 警示区，接近 ${corridor.ceiling}% 天花板`,
      ceiling: corridor.ceiling,
      warnLine: corridor.warnLine,
      targetAfterKill: corridor.targetAfterKill,
      breachDropProbPct: corridor.breachDropProbPct ?? null,
      source: source || null,
    };
  }
  return null;
}

function v2Sigma20(hist, isTech, bounds = BOUNDS) {
  const rows = Array.isArray(hist) ? hist : [];
  const rets = [];
  for (let i = Math.max(1, rows.length - 20); i < rows.length; i++) {
    const p = Number(rows[i - 1]?.v);
    const c = Number(rows[i]?.v);
    if (p > 0 && c > 0) rets.push(((c / p) - 1) * 100);
  }
  const fallback = isTech ? bounds.sigmaFallbackTechPct : bounds.sigmaFallbackPct;
  if (rets.length < 8) return fallback;
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - mean) * (x - mean), 0) / Math.max(1, rets.length - 1));
  return sd > 0 ? sd : fallback;
}

function computeForecastV2Model({
  etfs,
  analytics,
  qqqDate,
  qqqLatest,
  qqq1dPct,
  qqqExtended,
  nq00y,
  haltMap = {},
  preAnchorDeltaPct = null,
  preAnchorDamped = false,
  lockPreAnchor = false,
  windowLabel,
  phase,
  phaseLabel,
  progress,
  spotAnchored,
  bjtMin = null,
  lof161130 = null,
  volumeByCode = null,
  analog15mByCode = null,
  factorConfig = null,
  bjtDate = null,
  nowSec = null,
  isWeekday = true,
  prevCnTradeDate = null,
}) {
  const bounds = (factorConfig && factorConfig.BOUNDS) || BOUNDS;
  const ep = (factorConfig && factorConfig.ENGINE_PARAMS) || ENGINE_PARAMS;
  const cfgList = (factorConfig && Array.isArray(factorConfig.FACTORS)) ? factorConfig.FACTORS : FACTORS;
  const groupCaps = (factorConfig && factorConfig.GROUP_CAPS) || GROUP_CAPS;
  const engineVersion = (factorConfig && factorConfig.ENGINE_VERSION) || ENGINE_VERSION;
  const premiumCorridors = (factorConfig && (factorConfig.premiumCorridors || factorConfig.PREMIUM_CORRIDORS)) || DEFAULT_PREMIUM_CORRIDORS;
  const peerSpreadCorridor = (factorConfig && (factorConfig.peerSpreadCorridor || factorConfig.PEER_SPREAD_CORRIDOR)) || DEFAULT_PEER_SPREAD_CORRIDOR;
  const usHolidayCfg = (factorConfig && factorConfig.usHolidayMode) || DEFAULT_US_HOLIDAY_MODE;
  const staleThresholdSec = Number.isFinite(usHolidayCfg.staleThresholdSec) ? usHolidayCfg.staleThresholdSec : 7200;
  const liveSpotExponent = Number.isFinite(usHolidayCfg.liveSpotExponent) ? usHolidayCfg.liveSpotExponent : ep.liveSpotWeightPower;
  const closeHalfWidthScale = Number.isFinite(usHolidayCfg.closeHalfWidthScale) ? usHolidayCfg.closeHalfWidthScale : 1;
  const nowSecVal = Number.isFinite(nowSec) ? nowSec : Math.floor(Date.now() / 1000);
  const extCfg = cfgList.find((f) => f && f.id === 'overseas_dual_ext') || {};
  const extRegimeWeights = extCfg.regimeWeights || {};
  const counterNoiseMult = Number.isFinite(extRegimeWeights.strongTrendCounterNoise)
    ? extRegimeWeights.strongTrendCounterNoise
    : ep.counterNoiseMult;
  const sameDirMult = Number.isFinite(extRegimeWeights.strongTrendSameDir)
    ? extRegimeWeights.strongTrendSameDir
    : 0.60;

  // ===== 1. 海外双擎融合（保留 NQ00Y 跨 CME 交易日锚点 / 新鲜度 / 尖刺裁剪） =====
  const liveUsDate = qqqExtended?.usTradeDate || null;
  const useLiveRegBase = !!(liveUsDate && (!qqqDate || liveUsDate > qqqDate) && Number.isFinite(qqqExtended?.regChgPct));
  const effQqqDate = useLiveRegBase ? liveUsDate : qqqDate;
  const effQqqLatest = useLiveRegBase && Number.isFinite(qqqExtended?.regPrice) ? qqqExtended.regPrice : qqqLatest;
  const rReg = useLiveRegBase
    ? qqqExtended.regChgPct
    : (Number.isFinite(qqq1dPct) ? qqq1dPct : (Number.isFinite(qqqExtended?.regChgPct) ? qqqExtended.regChgPct : 0));
  const qExtTs = Number.isFinite(qqqExtended?.extTs) && qqqExtended.extTs > 0 ? qqqExtended.extTs : null;
  const qAbsAgeSec = qExtTs != null ? Math.max(0, Math.round(nowSecVal - qExtTs)) : null;
  const qExtOk = !!(qqqExtended && qqqExtended.available && qqqExtended.session !== 'regular' && Number.isFinite(qqqExtended.extDeltaPct));
  const qExtFresh = qExtTs != null && qAbsAgeSec != null && qAbsAgeSec <= staleThresholdSec;
  const qExtActive = !!(qExtOk && qExtFresh);
  const nqQuoteAt = Number.isFinite(nq00y?.quoteAt) && nq00y.quoteAt > 0 ? nq00y.quoteAt : null;
  const nqAbsAgeSec = nqQuoteAt != null ? Math.max(0, Math.round(nowSecVal - nqQuoteAt)) : null;
  const nqFresh = nqQuoteAt != null && nqAbsAgeSec != null && nqAbsAgeSec <= staleThresholdSec;
  const nqDeltaRaw = (nq00y && nq00y.available)
    ? (Number.isFinite(nq00y.postUsCloseDeltaPct)
      ? nq00y.postUsCloseDeltaPct
      : (nq00y.isRolledCmeSession && Number.isFinite(nq00y.chgPct) ? r2(nq00y.chgPct) : null))
    : null;
  const nqOk = Number.isFinite(nqDeltaRaw);
  const nqActive = !!(nq00y && nq00y.available && nqFresh);
  const nqUsable = !!(nqOk && nqFresh);

  const prevCnDate = prevCnTradeDate || (bjtDate ? prevCnTradingDate(bjtDate) : null);
  const regBasePricedIn = !!(effQqqDate && prevCnDate && effQqqDate < prevCnDate);
  const rRegEff = regBasePricedIn ? 0 : rReg;
  const usHolidayClosed = isWeekday === true && !qExtActive && !nqActive;
  const pricingMode = usHolidayClosed ? 'us_holiday_onshore_solo' : 'dual_engine';

  const refSec = Math.max(nqQuoteAt || 0, qExtTs || 0);
  const lagSec = (qExtOk && qExtTs != null && refSec > 0) ? Math.max(0, refSec - qExtTs) : 0;
  const alphaFresh = !qExtActive ? 0 : (lagSec > ep.lagHardSec ? 0 : Math.exp(-lagSec / ep.alphaFreshTauSec));
  const alphaLiq = !qExtActive ? 0 : (
    qqqExtended.extVolume != null && qqqExtended.extVolume > 0
      ? Math.min(1, Math.sqrt(Math.max(ep.extVolMin, qqqExtended.extVolume) / ep.extVolRef))
      : ep.extVolDefaultAlpha
  );

  let wQqq = 0;
  let wNq = 0;
  let fusedPostDeltaPct = 0;
  let spikeClipped = false;
  if (qExtActive && alphaFresh > 0.02 && nqUsable) {
    let qAdj = qqqExtended.extDeltaPct;
    wQqq = r2(ep.wQqqBase * alphaFresh * alphaLiq);
    const diff = qAdj - nqDeltaRaw;
    if (Math.abs(diff) > ep.spikeDiffPct && (qqqExtended.extVolume == null || qqqExtended.extVolume < ep.spikeVolMax)) {
      qAdj = nqDeltaRaw + Math.sign(diff) * ep.spikeDiffPct;
      wQqq = Math.min(wQqq, ep.spikeMaxW);
      spikeClipped = true;
    }
    wNq = r2(1 - wQqq);
    fusedPostDeltaPct = r2(wQqq * qAdj + wNq * nqDeltaRaw);
  } else if (nqUsable) {
    wQqq = 0;
    wNq = 1;
    fusedPostDeltaPct = r2(nqDeltaRaw);
  } else if (qExtActive) {
    wQqq = 1;
    wNq = 0;
    fusedPostDeltaPct = r2(qqqExtended.extDeltaPct);
  }

  const fusedRawPostDeltaPct = r2(fusedPostDeltaPct);
  const isMinorCounterDelta = (delta) => Number.isFinite(delta)
    && Math.abs(rRegEff) >= ep.counterNoiseRegMin
    && Math.abs(delta) > 0.005
    && Math.abs(delta) <= ep.counterNoiseDeltaMax
    && Math.sign(delta) !== Math.sign(rRegEff)
    && wQqq === 0;
  const isSameDirStrongDelta = (delta) => Number.isFinite(delta)
    && Math.abs(rRegEff) >= (ep.strongTrendRegMin ?? 1.0)
    && Math.abs(delta) > 0.005
    && Math.sign(delta) === Math.sign(rRegEff)
    && (wQqq === 0 || (Number.isFinite(qqqExtended?.extVolume) && qqqExtended.extVolume < ep.extVolRef));
  const fusedCounterDamped = isMinorCounterDelta(fusedRawPostDeltaPct);
  const fusedSameDirDamped = !fusedCounterDamped && isSameDirStrongDelta(fusedRawPostDeltaPct);
  const fusedEffDeltaPct = usHolidayClosed
    ? 0
    : (fusedCounterDamped
      ? r2(fusedRawPostDeltaPct * counterNoiseMult)
      : fusedSameDirDamped
        ? r2(fusedRawPostDeltaPct * sameDirMult)
        : fusedRawPostDeltaPct);
  const hasLockedPre = !usHolidayClosed && lockPreAnchor && Number.isFinite(preAnchorDeltaPct);
  const lockCounterNoise = hasLockedPre && !preAnchorDamped && isMinorCounterDelta(preAnchorDeltaPct);
  const lockSameDir = hasLockedPre && !preAnchorDamped && !lockCounterNoise && isSameDirStrongDelta(preAnchorDeltaPct);
  const preLockedDeltaPct = hasLockedPre
    ? (preAnchorDamped
      ? r2(preAnchorDeltaPct)
      : lockCounterNoise
        ? r2(preAnchorDeltaPct * counterNoiseMult)
        : lockSameDir
          ? r2(preAnchorDeltaPct * sameDirMult)
          : r2(preAnchorDeltaPct))
    : fusedEffDeltaPct;
  const preDeltaRawPct = hasLockedPre ? preAnchorDeltaPct : fusedRawPostDeltaPct;
  const strongTrendCounterNoise = hasLockedPre ? lockCounterNoise : fusedCounterDamped;
  const strongTrendSameDir = hasLockedPre ? lockSameDir : fusedSameDirDamped;
  const driverRawPct = r2(rRegEff + preLockedDeltaPct);
  const driverPrePct = r2(clamp(driverRawPct, -bounds.maxTotalDriverPct, bounds.maxTotalDriverPct));
  const intradayDeltaPct = r2(fusedEffDeltaPct - preLockedDeltaPct);
  const fxChg1dPct = Number.isFinite(analytics?.fx?.chg1dPct) ? analytics.fx.chg1dPct : 0;
  const corridorDriverPct = r2(driverPrePct + 0.85 * fxChg1dPct);
  const epEff = usHolidayClosed ? { ...ep, liveSpotWeightPower: liveSpotExponent } : ep;
  const engineCtx = {
    rReg: rRegEff,
    driverPrePct,
    preDeltaRawPct,
    preLockedDeltaPct,
    intradayDeltaPct,
    fusedEffDeltaPct,
    fusedRawPostDeltaPct,
    fxChg1dPct,
    corridorDriverPct,
    premiumCorridors,
    peerSpreadCorridor,
    peerPremByCode: new Map(),
    volumeByCode: new Map(),
    analog15mByCode: new Map(
      analog15mByCode && typeof analog15mByCode === 'object' ? Object.entries(analog15mByCode) : []
    ),
    wQqq,
    wNq,
    phase,
    phaseLabel,
    progress,
    spotAnchored,
    lockPreAnchor: hasLockedPre,
    engineParams: epEff,
    lof161130,
    bjtDate,
    usHolidayClosed,
    usHolidayMode: usHolidayCfg,
    pricingMode,
    regBasePricedIn,
    isWeekday,
    prevCnTradeDate: prevCnDate,
    effQqqDate,
    qExtActive,
    nqActive,
    qAbsAgeSec,
    nqAbsAgeSec,
  };

  const anByCode = new Map(((analytics && analytics.items) || []).map((x) => [x.code, x]));
  const haltedCodes = [];
  const pendingResumeCodes = [];
  const allCorePendingResume = etfs.length > 0
    && etfs.every((e) => haltMap[e.code] && haltMap[e.code].pendingResume && !haltMap[e.code].halted);
  const anyCorePendingResume = etfs.some((e) => haltMap[e.code] && haltMap[e.code].pendingResume && !haltMap[e.code].halted);
  const inTradingPhase = phase === 'am' || phase === 'pm';
  const offSession = !inTradingPhase;
  const baseFlags = {
    offSession,
    corePendingResume: inTradingPhase && anyCorePendingResume && !!lof161130?.available,
    intradayNormal: inTradingPhase && !anyCorePendingResume,
    strongTrendCounterNoise,
    strongTrendSameDir,
    holidaySolo: usHolidayClosed,
  };

  function resolvePremiumInfo(e, an, halt) {
    const iopvSource = e.iopvSource || e.quality?.iopvSource || null;
    // 严格口径：只有真实实时 IOPV（东财主源/腾讯兜底）才视为盘中可用溢价，净值回退一律降级为静态溢价
    const iopvAvailable = Number.isFinite(e.premiumPct) && isLiveIopvSource(iopvSource);
    const fairDynamicPremiumPct = Number.isFinite(an?.fair?.dynamicPremiumPct) ? an.fair.dynamicPremiumPct : null;
    const navPremiumPct = Number.isFinite(e.navPremiumPct) ? e.navPremiumPct : null;
    const prevStaticRows = Array.isArray(e.closeIopvPremHist) ? e.closeIopvPremHist : [];
    let prevStaticPrem = null;
    for (const row of prevStaticRows) {
      if (!row || typeof row.d !== 'string' || !Number.isFinite(Number(row.v))) continue;
      if (typeof engineCtx.bjtDate === 'string' && !(row.d < engineCtx.bjtDate)) continue;
      if (prevStaticPrem == null || row.d > prevStaticPrem.d) prevStaticPrem = { d: row.d, v: Number(row.v) };
    }
    const prevPremVal = prevStaticPrem ? prevStaticPrem.v : null;
    const fallbackHist = (Array.isArray(an?.dynPremHist) && an.dynPremHist.length
      ? an.dynPremHist
      : (Array.isArray(e.premHist) ? e.premHist : []));
    let lastHistPrem = null;
    for (const row of fallbackHist) {
      if (!row || !Number.isFinite(Number(row.v))) continue;
      if (typeof engineCtx.bjtDate === 'string' && typeof row.d === 'string' && !(row.d < engineCtx.bjtDate)) continue;
      if (lastHistPrem == null || (row.d || '') >= lastHistPrem.d) lastHistPrem = { d: row.d || '', v: Number(row.v) };
    }
    const lastHistPremVal = lastHistPrem ? lastHistPrem.v : null;
    const preferPrevStatic = phase === 'pre' || !!halt.pendingResume;
    let effPrem = null;
    let premiumSource = 'missing';
    if (preferPrevStatic) {
      if (prevPremVal != null) {
        effPrem = prevPremVal;
        premiumSource = 'prev_close_iopv';
      } else if (navPremiumPct != null) {
        effPrem = navPremiumPct;
        premiumSource = 'nav_static';
      } else if (lastHistPremVal != null) {
        effPrem = lastHistPremVal;
        premiumSource = 'hist_static';
      } else if (iopvAvailable) {
        effPrem = e.premiumPct;
        premiumSource = iopvSource;
      }
    } else if (iopvAvailable) {
      effPrem = e.premiumPct;
      premiumSource = iopvSource;
    } else if (navPremiumPct != null) {
      effPrem = navPremiumPct;
      premiumSource = 'nav_static';
    } else if (prevPremVal != null) {
      effPrem = prevPremVal;
      premiumSource = 'prev_close_iopv';
    } else if (lastHistPremVal != null) {
      effPrem = lastHistPremVal;
      premiumSource = 'hist_static';
    }
    return {
      iopvSource,
      iopvAvailable,
      fairDynamicPremiumPct,
      navPremiumPct,
      prevPremVal,
      fallbackHist,
      lastHistPremVal,
      effPrem,
      premiumSource,
      prem: effPrem ?? 0,
    };
  }

  const premInfoByCode = new Map();
  const volumeCfg = cfgList.find((f) => f && f.id === 'volume_turnover_regime') || {};
  const minHistDays = Number.isFinite(volumeCfg.minHistoryDays) ? volumeCfg.minHistoryDays : 21;
  for (const e of etfs) {
    const an = anByCode.get(e.code) || {};
    const halt = haltMap[e.code] || { halted: false, pendingResume: false };
    const info = resolvePremiumInfo(e, an, halt);
    premInfoByCode.set(e.code, info);
    engineCtx.peerPremByCode.set(e.code, info.effPrem);
    const daily = resolveVolumeDailyHistory(e.hist, bjtDate, minHistDays);
    const ext = volumeByCode && typeof volumeByCode === 'object' ? (volumeByCode[e.code] || null) : null;
    const live = {
      turnoverYi: ext && Number.isFinite(ext.turnoverYi) ? ext.turnoverYi : (Number.isFinite(e.turnoverYi) ? e.turnoverYi : null),
      prev15mTurnoverYi: ext && Number.isFinite(ext.prev15mTurnoverYi) ? ext.prev15mTurnoverYi : null,
      prev15mBjtMin: ext && Number.isFinite(ext.prev15mBjtMin) ? ext.prev15mBjtMin : null,
      pendingResume: !!(halt.pendingResume || (ext && ext.pendingResume)),
      halted: !!(halt.halted || (ext && ext.halted)),
      resumedFromHalt: !!(ext && ext.resumedFromHalt),
      haltMinutesToday: Number.isFinite(halt.haltMinutesToday) ? halt.haltMinutesToday : (ext && Number.isFinite(ext.haltMinutesToday) ? ext.haltMinutesToday : null),
      tradedToday: ext && ext.tradedToday != null ? !!ext.tradedToday : true,
      bjtMin: ext && Number.isFinite(ext.bjtMin) ? ext.bjtMin : (Number.isFinite(bjtMin) ? bjtMin : null),
    };
    engineCtx.volumeByCode.set(e.code, { daily, live, phaseHint: phase });
  }

  function evalScene(scene, itemCtx, etfObj, extra = {}) {
    const entries = [];
    const anchorCfgs = [];
    let sum = 0;
    const sceneCtx = { ...itemCtx, ...extra, scene, lof161130: engineCtx.lof161130 };
    const flags = { ...baseFlags };

    const evalOne = (fcfg) => {
      const name = fcfg.name || fcfg.id;
      const baseEntry = {
        id: fcfg.id,
        name,
        group: fcfg.group || 'other',
        capGroup: fcfg.capGroup || fcfg.group || 'other',
        mode: fcfg.mode || 'additive',
        available: false,
        status: 'unavailable',
        rawValue: null,
        signalPct: 0,
        weightBase: 0,
        weightEff: 0,
        confidence: 0,
        contributionPct: 0,
        reason: '',
        meta: {},
        betaByCode: 1,
        clipped: false,
        clipBounds: null,
        locked: false,
      };
      const fn = getFactor(fcfg.id);
      if (typeof fn !== 'function') {
        entries.push({ ...baseEntry, status: 'unregistered', reason: '因子未注册实现' });
        return;
      }
      let res;
      try {
        res = fn(engineCtx, etfObj, fcfg, sceneCtx) || {};
      } catch (e) {
        entries.push({ ...baseEntry, status: 'error', reason: `因子计算异常: ${e && e.message ? e.message : e}` });
        return;
      }
      const available = res.available !== false;
      let sig = Number.isFinite(res.signalPct) ? res.signalPct : 0;
      let clipped = false;
      let clipBounds = null;
      if (available && fcfg.clip) {
        let lo = -Infinity;
        let hi = Infinity;
        if (Array.isArray(fcfg.clip) && fcfg.clip.length >= 2) {
          lo = Number.isFinite(fcfg.clip[0]) ? fcfg.clip[0] : -Infinity;
          hi = Number.isFinite(fcfg.clip[1]) ? fcfg.clip[1] : Infinity;
        } else if (typeof fcfg.clip === 'object') {
          lo = Number.isFinite(fcfg.clip.min) ? fcfg.clip.min : -Infinity;
          hi = Number.isFinite(fcfg.clip.max) ? fcfg.clip.max : Infinity;
        }
        if (Number.isFinite(lo) || Number.isFinite(hi)) {
          const c = clamp(sig, lo, hi);
          if (c !== sig) clipped = true;
          sig = c;
          clipBounds = {
            min: Number.isFinite(lo) ? lo : null,
            max: Number.isFinite(hi) ? hi : null,
          };
        }
      }
      const betaMult = (fcfg.betaByCode && Number.isFinite(fcfg.betaByCode[etfObj.code]))
        ? fcfg.betaByCode[etfObj.code]
        : 1;
      sig = sig * betaMult;

      let baseWeight = Number.isFinite(fcfg.baseWeight) ? fcfg.baseWeight : 1;
      if (fcfg.regimeWeights && typeof fcfg.regimeWeights === 'object') {
        if (typeof res.regimeKey === 'string' && Object.prototype.hasOwnProperty.call(fcfg.regimeWeights, res.regimeKey)) {
          const rw = fcfg.regimeWeights[res.regimeKey];
          if (Number.isFinite(rw)) baseWeight = rw;
        } else {
          for (const key of Object.keys(fcfg.regimeWeights)) {
            if (flags[key]) {
              baseWeight = Number.isFinite(fcfg.regimeWeights[key]) ? fcfg.regimeWeights[key] : baseWeight;
              break;
            }
          }
        }
      }
      const pricedInBase = regBasePricedIn && fcfg.id === 'qqq_regular_base';
      let usHolidayOverride = null;
      let holidayObjectOverride = false;
      if (usHolidayClosed) {
        const ov = usHolidayCfg.factorWeightOverrides && usHolidayCfg.factorWeightOverrides[fcfg.id];
        if (Number.isFinite(ov)) {
          usHolidayOverride = ov;
        } else if (ov && typeof ov === 'object') {
          holidayObjectOverride = true;
          if (flags.corePendingResume && Number.isFinite(ov.corePendingResume)) usHolidayOverride = ov.corePendingResume;
          else if (flags.intradayNormal && Number.isFinite(ov.intradayNormal)) usHolidayOverride = ov.intradayNormal;
        }
      }
      if (pricedInBase) baseWeight = 0;
      else if (usHolidayOverride != null) baseWeight = usHolidayOverride;
      const holidayZero = pricedInBase || usHolidayOverride === 0;
      let conf = available ? (Number.isFinite(res.confidence) ? clamp(res.confidence, 0, 1) : 1) : 0;
      const weightEff = (available && baseWeight > 0) ? baseWeight * conf : 0;
      const effectiveSig = holidayZero ? 0 : sig;
      const signalPct = r4(available ? effectiveSig : 0);
      const contributionPct = available ? r4(signalPct * weightEff) : 0;
      let status = res.status || (available ? 'active' : 'unavailable');
      if (clipped && status === 'active') status = 'clipped';
      const meta = (res.meta && typeof res.meta === 'object') ? { ...res.meta } : {};
      if (meta.raw) delete meta.raw;
      let reason = res.reason || '';
      if (pricedInBase && available) {
        status = 'priced_in';
        if (!/已定价/.test(reason)) {
          reason = `美股休市已定价：${effQqqDate || '--'} 常规收盘早于 A 股上一交易日 ${prevCnDate || '--'}，权重归 0`;
        }
        meta.regBasePricedIn = true;
      } else if (usHolidayOverride != null && available) {
        meta.usHolidayWeight = usHolidayOverride;
        meta.usHolidayOverride = true;
        if (usHolidayOverride === 0) {
          status = 'holiday_closed';
          if (!/休市/.test(reason)) reason = `美股休市(权重0%) · ${reason}`;
          meta.usHolidayClosed = true;
        } else if (holidayObjectOverride) {
          status = 'holiday_boosted';
          if (!/休市提权/.test(reason)) reason = `美股休市提权 ×${usHolidayOverride} · ${reason}`;
          meta.usHolidayBoost = true;
        }
      }
      const entry = {
        ...baseEntry,
        available,
        status,
        rawValue: Number.isFinite(res.rawValue) ? r4(res.rawValue) : null,
        signalPct,
        weightBase: r4(baseWeight),
        weightEff: r4(weightEff),
        confidence: r4(conf),
        contributionPct,
        reason,
        meta,
        betaByCode: betaMult,
        clipped,
        clipBounds,
        locked: false,
      };
      entries.push(entry);
      sum += contributionPct;
    };

    for (const fcfg of cfgList) {
      if (!fcfg || fcfg.enabled === false) continue;
      if (!Array.isArray(fcfg.scenes) || !fcfg.scenes.includes(scene)) continue;
      if (fcfg.mode === 'blend_anchor') {
        anchorCfgs.push(fcfg);
        continue;
      }
      evalOne(fcfg);
    }

    // 因子分组同向贡献总上限：超限时按组等比缩放 weightEff / contributionPct，杜绝同向叠罗汉
    for (const [gname, sceneMap] of Object.entries(groupCaps || {})) {
      const boundsArr = sceneMap && sceneMap[scene];
      if (!Array.isArray(boundsArr) || boundsArr.length < 2) continue;
      const lo = Number.isFinite(boundsArr[0]) ? boundsArr[0] : -Infinity;
      const hi = Number.isFinite(boundsArr[1]) ? boundsArr[1] : Infinity;
      const members = entries.filter((en) => en.available && en.mode === 'additive'
        && en.capGroup === gname && Number.isFinite(en.contributionPct));
      if (!members.length) continue;
      const groupSum = members.reduce((s, en) => s + en.contributionPct, 0);
      if (!(groupSum > hi) && !(groupSum < lo)) continue;
      const bound = groupSum > hi ? hi : lo;
      if (!(groupSum !== 0) || !Number.isFinite(bound)) continue;
      const scale = bound / groupSum;
      for (const en of members) {
        en.contributionPct = r4(en.contributionPct * scale);
        en.weightEff = r4(en.weightEff * scale);
        en.meta = {
          ...en.meta,
          groupCap: {
            group: gname,
            scene,
            rawSum: r4(groupSum),
            cap: [Number.isFinite(lo) ? lo : null, Number.isFinite(hi) ? hi : null],
            scale: r4(scale),
          },
        };
        if (en.status === 'active') en.status = 'capped';
      }
    }
    sum = entries.reduce((s, en) => s + (Number.isFinite(en.contributionPct) ? en.contributionPct : 0), 0);

    // blend_anchor（现价锚）：贡献 = 权重 × (现价 − 之前因子合成目标)，保证合计闭合
    for (const fcfg of anchorCfgs) {
      const target = r2(sum);
      const bEntry = {
        id: fcfg.id,
        name: fcfg.name || fcfg.id,
        group: fcfg.group || 'market_anchor',
        mode: 'blend_anchor',
        available: false,
        status: 'unavailable',
        rawValue: null,
        signalPct: 0,
        weightBase: 0,
        weightEff: 0,
        confidence: 0,
        contributionPct: 0,
        reason: '',
        meta: {},
        betaByCode: 1,
        clipped: false,
        clipBounds: null,
        locked: false,
      };
      const fn = getFactor(fcfg.id);
      if (typeof fn !== 'function') {
        entries.push({ ...bEntry, status: 'unregistered', reason: '因子未注册实现' });
        continue;
      }
      let res;
      try {
        res = fn(engineCtx, etfObj, fcfg, { ...sceneCtx, blendTargetPct: target }) || {};
      } catch (e) {
        entries.push({ ...bEntry, status: 'error', reason: `因子计算异常: ${e && e.message ? e.message : e}` });
        continue;
      }
      const available = res.available !== false;
      const baseWeight = Number.isFinite(fcfg.baseWeight) ? fcfg.baseWeight : 1;
      const conf = available ? (Number.isFinite(res.confidence) ? clamp(res.confidence, 0, 1) : 1) : 0;
      const wEff = (available && baseWeight > 0) ? baseWeight * conf : 0;
      const spotVal = Number.isFinite(res.rawValue) ? res.rawValue : null;
      let gap = 0;
      let contrib = 0;
      if (available && spotVal != null) {
        gap = spotVal - target;
        contrib = r4(wEff * gap);
      }
      const meta = (res.meta && typeof res.meta === 'object') ? { ...res.meta } : {};
      entries.push({
        ...bEntry,
        available,
        status: res.status || (available ? 'active' : 'unavailable'),
        rawValue: spotVal,
        signalPct: r4(available ? gap : 0),
        weightBase: r4(baseWeight),
        weightEff: r4(wEff),
        confidence: r4(conf),
        contributionPct: contrib,
        reason: available ? `${res.reason || '现价锚定'}（锚前目标 ${target >= 0 ? '+' : ''}${target}% → 锚定差 ${gap >= 0 ? '+' : ''}${gap.toFixed(2)}pp）` : (res.reason || ''),
        meta: { ...meta, targetPct: target, gapPct: r4(gap) },
      });
      sum += contrib;
    }

    const nonBaseSq = entries
      .filter((e) => e.available && e.mode !== 'base' && e.mode !== 'blend_anchor')
      .reduce((s, e) => s + e.contributionPct * e.contributionPct, 0);
    const dispersion = r2(Math.sqrt(nonBaseSq));
    return { entries, total: r2(sum), dispersion };
  }

  const items = etfs.map((e) => {
    const an = anByCode.get(e.code) || {};
    const halt = haltMap[e.code] || { halted: false, pendingResume: false };
    if (halt.halted) haltedCodes.push(e.code);
    else if (halt.pendingResume) pendingResumeCodes.push(e.code);

    const isTech = e.code === '159509';
    const priorBeta = isTech ? 1.18 : 1.0;
    const hasMeasBeta = (an?.transmission?.betaSampleCount || 0) >= 20 && Number.isFinite(an?.transmission?.rawBeta);
    const clampedMeas = hasMeasBeta
      ? Math.min(isTech ? 1.42 : 1.16, Math.max(isTech ? 1.05 : 0.90, an.transmission.rawBeta))
      : priorBeta;
    const beta = r2(0.75 * priorBeta + 0.25 * clampedMeas);

    const premInfo = premInfoByCode.get(e.code) || resolvePremiumInfo(e, an, halt);
    const {
      iopvAvailable,
      fairDynamicPremiumPct,
      fallbackHist,
      effPrem,
      premiumSource,
    } = premInfo;
    const prem = effPrem ?? 0;
    const histForZ = fallbackHist
      .filter((row) => row && Number.isFinite(Number(row.v)) && (!engineCtx.bjtDate || typeof row.d !== 'string' || row.d < engineCtx.bjtDate))
      .map((row) => Number(row.v))
      .slice(-60);
    let zRaw;
    if (histForZ.length >= 20) {
      const mean = histForZ.reduce((s, v) => s + v, 0) / histForZ.length;
      const sd = Math.sqrt(histForZ.reduce((s, v) => s + (v - mean) * (v - mean), 0) / Math.max(1, histForZ.length - 1));
      zRaw = sd > 1e-6 ? (prem - mean) / sd : 0;
    } else {
      zRaw = Number.isFinite(an?.kill5d?.premiumZ60) ? an.kill5d.premiumZ60 : ((prem - 5) / 6);
    }
    const zPrem = r2(Math.min(3.0, Math.max(-2.5, zRaw)));
    const zPos = Math.max(0, zPrem);
    const isPaused = e.sgState === 'paused' || /暂停|封闭/.test(e.sgzt || '');
    const isLimited = e.sgState === 'limited';
    const sigma20 = v2Sigma20(e.hist, isTech, bounds);
    const corridorCfg = premiumCorridors[e.code] || null;
    const highPremium = !!(corridorCfg && prem >= corridorCfg.warnLine);
    const effectiveBeta = highPremium
      ? (corridorDriverPct >= 0 ? corridorCfg.highPremBetaUp : corridorCfg.highPremBetaDown)
      : beta;
    const rawEst = r2(effectiveBeta * corridorDriverPct);
    const premiumAlert = buildPremiumAlert(prem, corridorCfg, premiumSource);

    const itemCtx = {
      isTech,
      beta,
      effectiveBeta,
      corridorCfg,
      corridorMap: premiumCorridors,
      corridorDriverPct,
      prem,
      zPrem,
      zPos,
      iopvAvailable,
      fairDynamicPremiumPct,
      premiumSource,
      isPaused,
      isLimited,
      sigma20,
      regimeFlags: baseFlags,
      analyticsItem: an,
      bjtDate: engineCtx.bjtDate,
    };

    const openRes = evalScene('open', itemCtx, e);
    const closeRes = evalScene('close', itemCtx, e);

    const openHalf = clamp(
      bounds.sigmaOpenCoef * sigma20 + bounds.dispOpenCoef * openRes.dispersion,
      bounds.openHalfMin,
      bounds.openHalfMax,
    );
    const progress01 = clamp(Number.isFinite(progress) ? progress : 0, 0, 1);
    const closeHalfBase = clamp(
      bounds.sigmaCloseCoef * sigma20 + bounds.dispCloseCoef * closeRes.dispersion,
      bounds.closeHalfMin,
      bounds.closeHalfMax,
    ) * (usHolidayClosed ? closeHalfWidthScale : 1);
    const closeHalf = closeHalfBase * Math.sqrt(Math.max(bounds.minConeSqrt, 1 - progress01));

    const shEstLow = r2(openRes.total - openHalf);
    const shEstHigh = r2(openRes.total + openHalf);
    const shCloseLow = r2(closeRes.total - closeHalf);
    const shCloseHigh = r2(closeRes.total + closeHalf);
    const shadowEstPct = openRes.total;
    const shadowClosePct = closeRes.total;
    const adjEst = openRes.total;
    const adjClose = closeRes.total;

    const trendFadeMult = 1;

    let estLow = shEstLow;
    let estHigh = shEstHigh;
    let estMid = adjEst;
    let closeLow = shCloseLow;
    let closeHigh = shCloseHigh;
    let closeMid = adjClose;
    const isHolidayMode = usHolidayClosed;
    const holidayDriverTxt = regBasePricedIn
      ? '无新海外常规收盘驱动'
      : `隔夜常规收盘 QQQ ${rReg >= 0 ? '+' : ''}${rReg}% 已计入`;
    let action = isHolidayMode ? '美股休市 · 境内因子主导' : '中性跟踪';
    let note = isHolidayMode
      ? `美股休市 · 境内独立定价（溢价走廊 + 161130 + 量价），${holidayDriverTxt}，溢价 ${prem.toFixed(1)}%，预计全天贴近公允净值运行。`
      : '溢价温和，隔夜与夜盘双擎经因子合成后预计全天贴近公允净值运行。';
    const isPendingResume = !!(!halt.halted && halt.pendingResume);

    if (driverPrePct >= 0.5) {
      if (highPremium) {
        action = prem >= corridorCfg.ceiling ? '触天花板 · 防杀溢价' : '高溢价滞涨 · 防回吐';
        note = `${isHolidayMode ? '隔夜常规收盘与境内因子驱动' : '全口径驱动'}(${corridorDriverPct >= 0 ? '+' : ''}${corridorDriverPct}%)，但 ${prem.toFixed(1)}% 溢价处于高溢价钝化区，β_eff=${effectiveBeta}（基础 β=${beta}）上涨传导打折${premiumAlert?.level === 'ceiling' ? `；${premiumAlert.message}` : '，警惕收盘较开盘回吐'}。`;
      } else if (prem >= 10 || zPos >= 1.0) {
        const zHint = zPrem <= -0.5 ? '近期分位已有所回落，回吐压力较峰值温和' : '盘中受均值回归约束易较开盘回落';
        action = isHolidayMode ? '隔夜高开 · 防溢价回吐' : '双擎高开 · 防溢价回吐';
        note = `${isHolidayMode ? '隔夜常规收盘驱动' : '全口径海外驱动'}(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)+β(${beta})推升开盘，当前溢价(${prem.toFixed(1)}%, Z=${zPrem})仍处高位，${zHint}。`;
      } else {
        action = isHolidayMode ? '隔夜常规收盘偏强 · 顺势持有' : '双擎共振高开 · 顺势持有';
        note = isHolidayMode
          ? `溢价合理(${prem.toFixed(1)}%)，美股休市仅隔夜常规收盘传导，${holidayDriverTxt}，境内因子主导。`
          : `溢价合理(${prem.toFixed(1)}%)，隔夜 QQQ + 夜盘 + NQ00Y 共振走强将充分传导至收盘。`;
      }
    } else if (driverPrePct <= -0.5) {
      if (highPremium) {
        action = '高溢价抗跌 · 勿追空';
        note = `${isHolidayMode ? '隔夜常规收盘与境内因子驱动' : '全口径驱动'}(${driverPrePct}%)走弱，但 ${prem.toFixed(1)}% 溢价进入高溢价钝化区，下跌传导 β_eff=${effectiveBeta}（基础 β=${beta}）且杀溢价自动降权，场内筹码盘偏抗跌，不再叠加双杀看空。`;
      } else if (prem >= 10 || zPos >= 1.0) {
        action = '警惕双杀 · 严禁盲接';
        note = `${isHolidayMode ? '隔夜常规收盘驱动' : '全口径海外驱动'}(${driverPrePct}%)走弱叠加 ${prem.toFixed(1)}% 高溢价，易触发「净值跌+杀溢价」双杀。`;
      } else {
        action = isHolidayMode ? '低开寻底 · 观察境内承接' : '低开寻底 · 观察夜盘企稳';
        note = isHolidayMode
          ? `溢价包袱较轻(${prem.toFixed(1)}%)，美股休市 · 境内独立定价，关注 161130 与溢价走廊承接。`
          : `溢价包袱较轻(${prem.toFixed(1)}%)，关注盘中 NQ00Y 与 QQQ 夜盘止跌后的左侧承接。`;
      }
    } else {
      if (highPremium) {
        action = prem >= corridorCfg.ceiling ? '触天花板 · 防杀溢价' : '高溢价震荡 · 防阴跌杀溢价';
        note = `${isHolidayMode ? '隔夜常规收盘与境内因子净变动' : '隔夜与夜盘双擎净变动'}温和(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)，${prem.toFixed(1)}% 溢价${premiumAlert?.level === 'ceiling' ? `；${premiumAlert.message}` : `处于警示区，走廊温和压制`}。`;
      } else {
        action = isHolidayMode
          ? (prem >= 10 ? '高溢价震荡 · 防阴跌杀溢价' : '美股休市 · 窄幅震荡')
          : (prem >= 10 ? '高溢价震荡 · 防阴跌杀溢价' : '窄幅震荡 · 观望');
        note = isHolidayMode
          ? `美股休市 · 境内独立定价，${holidayDriverTxt}，因子净变动温和(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)，预计窄幅震荡。`
          : `隔夜与夜盘双擎净变动温和(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)，预计窄幅震荡。`;
      }
    }

    let openLocked = false;
    let closeLocked = false;
    if (halt.halted) {
      const lockPct = Number.isFinite(halt.haltChgPct) ? r2(halt.haltChgPct) : 0;
      const pxTxt = halt.haltPrice != null ? `¥${Number(halt.haltPrice).toFixed(3)}` : '停牌价';
      if (halt.haltType !== 'intraday_halt') {
        estLow = lockPct;
        estHigh = lockPct;
        estMid = lockPct;
        openLocked = true;
      }
      closeLow = lockPct;
      closeHigh = lockPct;
      closeMid = lockPct;
      closeLocked = true;
      action = `${halt.haltLabel || '停牌锁定'} · 暂停交易`;
      note = `检测到标的处于持续停牌状态（价格恒定不变且零成交），V2 预测结果直接锁定为停牌结果 ${pxTxt}（${lockPct >= 0 ? '+' : ''}${lockPct.toFixed(2)}%）；若复牌理论中枢参考 ${shadowClosePct >= 0 ? '+' : ''}${shadowClosePct.toFixed(2)}%。`;
    } else if (isPendingResume) {
      note = `09:30–10:30 例行高溢价临停（待 10:30 复牌开盘），${note}`;
    }

    const openEntries = openRes.entries.map((en) => ({ ...en, locked: openLocked }));
    const closeEntries = closeRes.entries.map((en) => ({ ...en, locked: closeLocked }));

    const estPremCompound = (etfPct, navPct) => {
      const den = 1 + (Number(navPct) || 0) / 100;
      if (!(den > 0.1)) return r2(prem + ((Number(etfPct) || 0) - (Number(navPct) || 0)));
      return r2((((1 + prem / 100) * (1 + (Number(etfPct) || 0) / 100)) / den - 1) * 100);
    };

    return {
      code: e.code,
      shortName: e.shortName,
      beta,
      effectiveBeta,
      corridor: corridorCfg ? {
        median: corridorCfg.median,
        expandLo: corridorCfg.expandLo,
        warnLine: corridorCfg.warnLine,
        ceiling: corridorCfg.ceiling,
        targetAfterKill: corridorCfg.targetAfterKill,
        breachDropProbPct: corridorCfg.breachDropProbPct,
      } : null,
      premiumAlert,
      premiumPct: effPrem,
      fairDynamicPremiumPct,
      premiumSource,
      iopvAvailable,
      premiumZ60: zPrem,
      halted: !!halt.halted,
      pendingResume: isPendingResume,
      haltType: halt.haltType || null,
      haltLabel: halt.haltLabel || null,
      haltPrice: halt.haltPrice ?? null,
      haltChgPct: halt.haltChgPct ?? null,
      resumedFromHalt: !!halt.resumedFromHalt,
      haltMinutesToday: halt.haltMinutesToday ?? null,
      rawEstPct: rawEst,
      estLowPct: estLow,
      estHighPct: estHigh,
      adjEstPct: estMid,
      estOpenPremPct: estPremCompound(estMid, rawEst),
      closeLowPct: closeLow,
      closeHighPct: closeHigh,
      adjClosePct: closeMid,
      estClosePremPct: estPremCompound(closeMid, rawEst),
      shadowEstPct,
      shadowClosePct,
      sigma20Pct: r2(sigma20),
      trendFadeMult,
      action,
      note,
      factorBreakdown: { open: openEntries, close: closeEntries },
      factorTotals: { open: openRes.total, close: closeRes.total, live: null },
      openHalfPct: r2(openHalf),
      closeHalfPct: r2(closeHalf),
      _closeHalfBase: closeHalfBase,
    };
  });

  // ===== 2. 实时预判（因子化 + 现价锚定） =====
  const liveItems = items.map((it) => {
    const etfObj = etfs.find((x) => x.code === it.code) || {};
    const halt = haltMap[it.code] || { halted: false, pendingResume: false };
    const isPendingResume = !!(!halt.halted && halt.pendingResume);
    const vr = etfObj.volRatio ?? 1.0;
    const rawSpotChg = Number.isFinite(etfObj.chgPct) ? etfObj.chgPct : null;
    const spotChg = isPendingResume ? null : rawSpotChg;

    const rawElapsedMin = Math.max(0, Math.min(240, (Number.isFinite(progress) ? progress : 0) * 240));
    const hMin = (it.resumedFromHalt && Number.isFinite(it.haltMinutesToday) && it.haltMinutesToday >= 25)
      ? Math.min(120, Math.max(0, it.haltMinutesToday))
      : 0;
    const itemProgress = hMin > 0
      ? Math.max(0, Math.min(1, (rawElapsedMin - hMin) / Math.max(60, 240 - hMin)))
      : (Number.isFinite(progress) ? progress : 0);

    const liveAn = anByCode.get(it.code) || {};
    const liveCorridorCfg = premiumCorridors[it.code] || null;
    const liveItemCtx = {
      isTech: it.code === '159509',
      beta: it.beta,
      effectiveBeta: it.effectiveBeta ?? it.beta,
      corridorCfg: liveCorridorCfg,
      corridorMap: premiumCorridors,
      corridorDriverPct,
      prem: it.premiumPct ?? 0,
      zPrem: it.premiumZ60 ?? 0,
      zPos: Math.max(0, it.premiumZ60 ?? 0),
      iopvAvailable: !!it.iopvAvailable,
      fairDynamicPremiumPct: it.fairDynamicPremiumPct ?? null,
      premiumSource: it.premiumSource || 'missing',
      isPaused: etfObj.sgState === 'paused' || /暂停|封闭/.test(etfObj.sgzt || ''),
      isLimited: etfObj.sgState === 'limited',
      sigma20: it.sigma20Pct,
      regimeFlags: baseFlags,
      analyticsItem: liveAn,
      bjtDate: engineCtx.bjtDate,
    };
    const itemCtx = liveItemCtx;

    const liveRes = evalScene('live', itemCtx, etfObj, { itemProgress, spotChg, isPendingResume });
    const anchorEntry = liveRes.entries.find((x) => x.mode === 'blend_anchor');
    const anchorMode = halt.halted
      ? 'halted'
      : isPendingResume
        ? 'pending_resume'
        : (anchorEntry && anchorEntry.available
          ? (phase === 'post' ? 'close' : 'spot')
          : 'dual_engine');

    let liveLow;
    let liveHigh;
    let liveMid;
    let liveEntries = liveRes.entries;
    if (halt.halted) {
      const lockPct = Number.isFinite(halt.haltChgPct) ? r2(halt.haltChgPct) : 0;
      liveLow = lockPct;
      liveHigh = lockPct;
      liveMid = lockPct;
      liveEntries = liveEntries.map((en) => ({ ...en, locked: true }));
      return {
        code: it.code,
        shortName: it.shortName,
        halted: true,
        premiumPct: it.premiumPct ?? null,
        premiumSource: it.premiumSource || 'missing',
        iopvAvailable: !!it.iopvAvailable,
        effectiveBeta: it.effectiveBeta ?? it.beta,
        premiumAlert: it.premiumAlert || null,
        pendingResume: false,
        haltType: halt.haltType || null,
        haltLabel: halt.haltLabel || '停牌锁定',
        haltPrice: halt.haltPrice ?? null,
        resumedFromHalt: false,
        liveLowPct: lockPct,
        liveHighPct: lockPct,
        adjLivePct: lockPct,
        shadowLivePct: liveRes.total,
        deltaVsClose: 0,
        volRatio: vr,
        etfChgPct: lockPct,
        anchor: 'halted',
        factorBreakdown: liveEntries,
        factorTotals: { live: liveRes.total, finalLive: lockPct },
      };
    }

    liveMid = liveRes.total;
    let liveHalf;
    if (phase === 'post' && anchorMode === 'close' && spotChg != null) {
      liveLow = r2(spotChg);
      liveHigh = r2(spotChg);
      liveMid = r2(spotChg);
    } else {
      const rawHalf = Math.max(
        bounds.liveHalfMin,
        (it._closeHalfBase || 0) * Math.sqrt(Math.max(bounds.minConeSqrt, 1 - clamp(itemProgress, 0, 1))),
      );
      liveHalf = clamp(rawHalf, bounds.liveHalfMin, bounds.liveHalfMax);
      liveLow = r2(liveMid - liveHalf);
      liveHigh = r2(liveMid + liveHalf);
      liveMid = r2((liveLow + liveHigh) / 2);
    }
    const shadowLivePct = liveMid;

    return {
      code: it.code,
      shortName: it.shortName,
      halted: false,
      premiumPct: it.premiumPct ?? null,
      premiumSource: it.premiumSource || 'missing',
      iopvAvailable: !!it.iopvAvailable,
      effectiveBeta: it.effectiveBeta ?? it.beta,
      premiumAlert: it.premiumAlert || null,
      pendingResume: isPendingResume,
      haltType: isPendingResume ? (halt.haltType || 'morning_halt') : null,
      haltLabel: isPendingResume ? (halt.haltLabel || '10:30复牌') : null,
      haltPrice: isPendingResume ? (halt.haltPrice ?? null) : null,
      resumedFromHalt: !!it.resumedFromHalt,
      liveLowPct: liveLow,
      liveHighPct: liveHigh,
      adjLivePct: shadowLivePct,
      shadowLivePct,
      deltaVsClose: r2(shadowLivePct - it.adjClosePct),
      volRatio: vr,
      etfChgPct: spotChg,
      anchor: anchorMode,
      factorBreakdown: liveEntries,
      factorTotals: { live: liveRes.total, finalLive: shadowLivePct },
    };
  });

  const activeSpotVals = etfs
    .filter((e) => !(haltMap[e.code] && (haltMap[e.code].halted || haltMap[e.code].pendingResume)))
    .map((e) => e.chgPct)
    .filter((v) => Number.isFinite(v));
  const spotAvg = activeSpotVals.length ? r2(activeSpotVals.reduce((s, v) => s + v, 0) / activeSpotVals.length) : null;
  const pctTxt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  const allHalted = haltedCodes.length === etfs.length && etfs.length > 0;
  const allPendingResume = !allHalted && pendingResumeCodes.length === etfs.length && etfs.length > 0;
  const haltSuffix = haltedCodes.length > 0 && !allHalted
    ? `（${haltedCodes.length}只停牌锁定）`
    : (pendingResumeCodes.length > 0 && !allPendingResume ? `（${pendingResumeCodes.length}只10:30复牌）` : '');

  const direction = allHalted
    ? '停牌锁定'
    : (usHolidayClosed
      ? '美股休市 · 境内因子主导'
      : (driverPrePct >= 0.55 ? '双擎偏强高开' : driverPrePct <= -0.55 ? '双擎偏弱低开' : '双擎平开震荡')) + haltSuffix;
  const closeDirection = allHalted
    ? '停牌锁定 · 0.00%'
    : (usHolidayClosed
      ? '美股休市 · 境内因子主导'
      : (driverPrePct >= 0.55 ? '高开震荡 · OU防回吐' : driverPrePct <= -0.55 ? '低开承压 · 尾盘弱修复' : '窄幅震荡')) + haltSuffix;
  const tone = allHalted ? 'warn' : (driverPrePct >= 0.55 ? 'up' : driverPrePct <= -0.55 ? 'down' : 'warn');

  const dualSigTxt = usHolidayClosed
    ? '美股休市'
    : (fusedEffDeltaPct >= 0.25 ? '双擎上修' : fusedEffDeltaPct <= -0.25 ? '双擎下修' : (!qExtActive && !nqActive) ? '海外源暂缺' : '双擎平稳');
  const holidayLiveTxt = '美股休市 · 境内因子主导';
  const liveDir = allHalted
    ? '全部标的停牌锁定 · 维持停牌价'
    : allPendingResume
      ? `临停待10:30复牌 · ${usHolidayClosed ? holidayLiveTxt : `${dualSigTxt}（${pctTxt(fusedEffDeltaPct)}）`}`
      : phase === 'post'
        ? `场内已收盘 ${spotAvg != null ? pctTxt(spotAvg) : '--'} · 以实盘为准${haltSuffix}`
        : spotAnchored && spotAvg != null
          ? `实价 ${pctTxt(spotAvg)} · ${usHolidayClosed ? holidayLiveTxt : dualSigTxt}${haltSuffix}`
          : `${usHolidayClosed ? holidayLiveTxt : `${dualSigTxt}（${pctTxt(fusedEffDeltaPct)}）`}${haltSuffix}`;

  const activeLiveMids = liveItems.filter((x) => !x.halted).map((x) => x.adjLivePct).filter(Number.isFinite);
  const liveMidAvg = activeLiveMids.length ? r2(activeLiveMids.reduce((s, v) => s + v, 0) / activeLiveMids.length) : 0;
  const useSpot = liveItems.some((x) => x.anchor === 'spot' || x.anchor === 'close');
  const liveTone = allHalted
    ? 'warn'
    : useSpot
      ? (liveMidAvg >= 0.15 ? 'up' : liveMidAvg <= -0.15 ? 'down' : 'warn')
      : ((driverPrePct + intradayDeltaPct) >= 0.45 ? 'up' : (driverPrePct + intradayDeltaPct) <= -0.45 ? 'down' : 'warn');

  const lofSources = lof161130 ? { ...lof161130 } : {
    code: '161130', name: '纳斯达克100LOF', available: false, status: 'missing', reason: '161130 行情缺失',
    price: null, chgPct: null, delta15mPct: 0, momentumAvailable: false, turnoverYi: null, halted: false, confidence: 0, weightEff: 0,
  };
  // 161130 实际生效权重来自因子拆解（常规 0.34 / 临停 0.45 / 休市 0.45 或 0.55 / offSession 0）
  const lofEntrySample = items[0]?.factorBreakdown?.open?.find((x) => x.id === 'lof_161130_anchor')
    || liveItems[0]?.factorBreakdown?.find((x) => x.id === 'lof_161130_anchor');
  lofSources.weightEff = lofEntrySample ? lofEntrySample.weightEff : 0;

  const activeFactors = cfgList.filter((f) => f && f.enabled !== false).map((f) => {
    const isLof = f.id === 'lof_161130_anchor';
    const sample = items[0]?.factorBreakdown?.open?.find((x) => x.id === f.id)
      || items[0]?.factorBreakdown?.close?.find((x) => x.id === f.id)
      || liveItems[0]?.factorBreakdown?.find((x) => x.id === f.id);
    return {
      id: f.id,
      name: f.name || f.id,
      group: f.group || 'other',
      mode: f.mode || 'additive',
      scenes: Array.isArray(f.scenes) ? f.scenes : [],
      baseWeight: Number.isFinite(f.baseWeight) ? f.baseWeight : 1,
      enabled: f.enabled !== false,
      registered: !!getFactor(f.id),
      available: isLof ? !!lof161130?.available : (sample ? sample.available : f.enabled !== false),
      reason: isLof ? (lof161130?.reason || '161130 缺失') : (sample ? sample.reason : ''),
    };
  });

  const qExtStatus = qExtActive
    ? 'active'
    : (qqqExtended && qqqExtended.available && qqqExtended.session === 'regular' && qExtFresh ? 'regular_session' : 'holiday_closed');
  const nqStatus = nqActive ? 'active' : 'holiday_closed';

  return {
    version: 'v2',
    schemaVersion: 4,
    engineVersion,
    modelLabel: 'V2 溢价走廊专版（因子化引擎：QQQ夜盘 + NQ00Y + 溢价走廊回归 + 高溢价钝化 Beta + 成交额区间与盘中U型量价拟合 + 国泰-华夏价差 + 161130 均价锚 + 停牌锁定 + 美股休市境内独立定价）',
    usHolidayClosed,
    pricingMode,
    prevCnTradeDate: prevCnDate,
    qqqDate: effQqqDate,
    qqqLatest: effQqqLatest,
    qqq1dPct: rReg,
    regBasePricedIn,
    driverPrePct,
    fxChg1dPct,
    windowLabel,
    direction,
    closeDirection,
    tone,
    haltedCodes,
    pendingResumeCodes,
    activeFactors,
    sources: {
      qqqExtended: {
        ...(qqqExtended || { available: false }),
        weight: wQqq,
        lagSec,
        absAgeSec: qAbsAgeSec,
        active: qExtActive,
        status: qExtStatus,
        spikeClipped,
      },
      nq00y: {
        ...(nq00y || { available: false, symbol: 'NQ00Y', name: '小型纳指当月连续' }),
        postUsCloseDeltaPct: nqUsable ? r2(nqDeltaRaw) : null,
        weight: wNq,
        absAgeSec: nqAbsAgeSec,
        active: nqActive,
        status: nqStatus,
      },
      regBasePricedIn,
      lof161130: lofSources,
      fusedPostDeltaPct: fusedEffDeltaPct,
      fusedRawPostDeltaPct,
      counterNoiseDamped: fusedCounterDamped,
      strongTrendSameDirDamped: fusedSameDirDamped,
      strongTrendSameDirMult: sameDirMult,
      preLockedDeltaPct,
      intradayDeltaPct,
    },
    items: items.map(({ _closeHalfBase, ...rest }) => rest),
    live: {
      nqSymbol: 'NQ00Y',
      nqPrice: nqActive ? (nq00y?.price ?? null) : null,
      nqChgPct: nqActive ? (nq00y?.chgPct ?? null) : null,
      nqDeltaPct: nqUsable ? r2(nqDeltaRaw) : null,
      nqAnchorMode: nq00y?.anchorMode || 'unavailable',
      nqActive,
      qqqExtAvailable: qExtActive,
      qqqExtPrice: qExtActive ? qqqExtended.extPrice : null,
      qqqExtDeltaPct: qExtActive ? qqqExtended.extDeltaPct : null,
      qqqExtSessionLabel: qqqExtended?.sessionLabel || '夜盘',
      qqqExtActive: qExtActive,
      fusedDeltaPct: fusedEffDeltaPct,
      intradayDeltaPct,
      wQqq,
      wNq,
      direction: liveDir,
      tone: liveTone,
      phase,
      phaseLabel,
      sessionProgress: r2(progress),
      spotAvgChgPct: spotAnchored || phase === 'post' ? spotAvg : null,
      items: liveItems,
    },
  };
}

module.exports = {
  computeForecastV2Model,
  v2Sigma20,
  ENGINE_VERSION,
  ENGINE_BOUNDS: BOUNDS,
  ENGINE_PARAMS,
  listRegisteredFactors: listFactors,
  findLofFactorCfg,
  elapsedTradingMin,
};
