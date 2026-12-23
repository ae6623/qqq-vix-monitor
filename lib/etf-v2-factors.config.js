'use strict';

/**
 * 纳指 ETF 预判 V2 因子化引擎配置（单一来源）
 *
 * 扩展约定：新增因子只需
 *   1) 在本文件 FACTORS 数组追加一条配置；
 *   2) 在 lib/etf-v2-factors.js 用 registerFactor(id, fn) 注册纯函数。
 * 不需要修改 lib/etf-v2-engine.js，也不需要修改前端（前端按 factorBreakdown 通用渲染）。
 */

const ENGINE_VERSION = 'v2-factor-engine-1.0';

const BOUNDS = Object.freeze({
  // 驱动/单因子极端保护
  maxTotalDriverPct: 12,
  // 区间半宽（动态：sigma20 + 因子分歧度）
  sigmaOpenCoef: 0.30,
  sigmaCloseCoef: 0.36,
  dispOpenCoef: 0.16,
  dispCloseCoef: 0.20,
  openHalfMin: 0.35,
  openHalfMax: 1.60,
  closeHalfMin: 0.42,
  closeHalfMax: 2.00,
  liveHalfMin: 0.24,
  liveHalfMax: 2.00,
  minConeSqrt: 0.04,
  sigmaFallbackPct: 1.5,
  sigmaFallbackTechPct: 2.0,
});

const ENGINE_PARAMS = Object.freeze({
  // 海外双擎融合（QQQ 夜盘 + NQ00Y）
  wQqqBase: 0.55,
  alphaFreshTauSec: 2700,
  lagHardSec: 7200,
  extVolRef: 50000,
  extVolMin: 1000,
  extVolDefaultAlpha: 0.65,
  spikeDiffPct: 0.8,
  spikeVolMax: 100000,
  spikeMaxW: 0.25,
  // 强趋势逆势微扰阻尼
  counterNoiseRegMin: 1.0,
  counterNoiseDeltaMax: 0.45,
  counterNoiseMult: 0.55,
  // 连续趋势回吐 / OU 边界
  trendFadeDriverMin: 1.0,
  trendFadeZMax: 0.8,
  trendFadePausedMult: 0.55,
  trendFadeNormalMult: 0.75,
  ouFadeMin: 0.12,
  ouFadeMax: 1.25,
  liveSpotWeightPower: 0.85,
});

const FACTORS = [
  {
    id: 'qqq_regular_base',
    name: 'QQQ 常规收盘基准',
    group: 'overseas',
    enabled: true,
    scenes: ['open', 'close', 'live'],
    mode: 'base',
    baseWeight: 1.0,
    params: {},
  },
  {
    id: 'overseas_dual_ext',
    name: '海外双擎增量',
    group: 'overseas',
    enabled: true,
    scenes: ['open', 'close', 'live'],
    mode: 'additive',
    baseWeight: 1.0,
    regimeWeights: { strongTrendCounterNoise: 0.55, normal: 1.0 },
    params: {},
  },
  {
    id: 'fx_usdcny',
    name: 'USD/CNY 汇率',
    group: 'macro',
    enabled: true,
    scenes: ['open', 'close', 'live'],
    mode: 'additive',
    baseWeight: 0.85,
    params: {},
  },
  {
    id: 'premium_structure_ou',
    name: '溢价结构 + Z60/OU 回归',
    group: 'valuation',
    enabled: true,
    scenes: ['open', 'close', 'live'],
    mode: 'additive',
    baseWeight: 1.0,
    params: {
      structNodes: [[0, 0.15], [3, 0.22], [10, 0.50], [25, 0.72], [50, 0.90]],
      zAdjScale: 0.20,
      zAdjMin: -0.22,
      zAdjMax: 0.40,
      premBoostMin: 0.15,
      premBoostMax: 1.05,
      pausedBoost: 0.30,
      limitedBoost: 0.12,
      downAmpMin: 0.22,
      downAmpMax: 1.10,
      trendFadeBaseHigh: 0.85,
      trendFadeBaseMid: 0.52,
      trendFadeBaseLow: 0.15,
      zMidThreshold: 10,
      zHighThreshold: 25,
    },
  },
  {
    id: 'oversold_rebound',
    name: '昨日超跌修复',
    group: 'onshore_micro',
    enabled: true,
    scenes: ['open', 'close', 'live'],
    mode: 'additive',
    baseWeight: 1.0,
    params: {
      dropStartPct: 1.0,
      dropFullPct: 2.0,
      maxSignalPct: 0.75,
      absFactor: 0.20,
      driverGateStartPct: 0.10,
      driverGateSpanPct: 0.80,
    },
  },
  {
    id: 'lof_161130_anchor',
    name: '161130 场内均价锚',
    group: 'onshore_anchor',
    enabled: true,
    scenes: ['open', 'live'],
    mode: 'additive',
    baseWeight: 0.22,
    // 顺序即优先级：命中第一个真值状态键即取该绝对权重
    regimeWeights: { offSession: 0, corePendingResume: 0.35, intradayNormal: 0.22 },
    betaByCode: { '513100': 1.0, '513300': 1.0, '159509': 1.15 },
    clip: { min: -2.5, max: 2.5 },
    staleSec: 1800,
    minTurnoverYi: 0.05,
    momentumWeight15m: 0.20,
    params: {
      turnoverRefFullYi: 2.0,
      turnoverRefMinYi: 0.15,
      progressFloor: 0.15,
      confMin: 0.25,
      confMax: 1.0,
      deltaWindowMin: 15,
      deltaToleranceMin: 45,
      maxSamplesPerDay: 64,
      keepDays: 3,
    },
  },
  {
    id: 'intraday_overseas_drift',
    name: '盘中海外增量',
    group: 'overseas',
    enabled: true,
    scenes: ['live'],
    mode: 'additive',
    baseWeight: 1.0,
    params: {},
  },
  {
    id: 'intraday_micro_tilt',
    name: '盘内量比/溢价倾斜',
    group: 'onshore_micro',
    enabled: true,
    scenes: ['live'],
    mode: 'additive',
    baseWeight: 1.0,
    params: {
      phiBase: 0.65,
      phiSlope: 0.28,
      phiVrCap: 1.6,
      phiMin: 0.65,
      phiMax: 1.1,
      premHigh: 12,
      zHigh: 1.0,
      etaUp: 0.72,
      etaDown: 1.22,
    },
  },
  {
    id: 'spot_price_anchor',
    name: '本标的现价锚',
    group: 'market_anchor',
    enabled: true,
    scenes: ['live'],
    mode: 'blend_anchor',
    baseWeight: 1.0,
    params: {},
  },
];

module.exports = {
  ENGINE_VERSION,
  BOUNDS,
  ENGINE_PARAMS,
  FACTORS,
};
