'use strict';

/** 纳指 ETF 预判 V2 多因子引擎统一契约适配；核心在 ../etf-v2-engine.js 与 ../etf-v2-factors*.js。 */

const engine = require('../etf-v2-engine');
const { defineStrategy } = require('./contract');

function evaluateEtfV2(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : {};
  if (!ctx || !Array.isArray(ctx.etfs) || !ctx.etfs.length) {
    return { ok: false, error: 'ETF V2 预判需要 input.context 提供引擎入参（至少 etfs / analytics / qqq 序列与时段字段）' };
  }
  const out = engine.computeForecastV2Model(ctx);
  const signal = out.tone === 'up' ? 'bullish' : out.tone === 'down' ? 'bearish' : 'neutral';
  const items = Array.isArray(out.items) ? out.items : [];
  const iopvRatio = items.length ? items.filter((it) => it.iopvAvailable).length / items.length : 0;
  const srcConf = out.usHolidayClosed ? 0.7 : ((out.sources?.qqqExtended?.active ? 0.5 : 0) + (out.sources?.nq00y?.active ? 0.5 : 0));
  const confidence = Math.round((0.55 * Math.max(0.35, srcConf) + 0.45 * Math.max(0.4, iopvRatio)) * 100) / 100;
  return {
    asOf: out.qqqDate || input.asOf || null,
    signal,
    score: Number.isFinite(Number(out.driverPrePct)) ? Number(out.driverPrePct) : null,
    exposure: null,
    confidence,
    reasons: [`方向：${out.direction}`, `收盘预期：${out.closeDirection}`],
    metrics: {
      direction: out.direction,
      closeDirection: out.closeDirection,
      tone: out.tone,
      driverPrePct: out.driverPrePct,
      regBasePricedIn: out.regBasePricedIn,
      qqq1dPct: out.qqq1dPct,
      usHolidayClosed: !!out.usHolidayClosed,
      pricingMode: out.pricingMode,
      haltedCodes: out.haltedCodes || [],
      pendingResumeCodes: out.pendingResumeCodes || [],
      liveTone: out.live ? out.live.tone : null,
      livePhase: out.live ? out.live.phase : null,
      fusedDeltaPct: out.live ? out.live.fusedDeltaPct : null,
      itemCount: items.length,
      activeFactors: (out.activeFactors || []).filter((f) => f.enabled !== false).map((f) => f.id),
    },
    detail: {
      version: out.version,
      schemaVersion: out.schemaVersion,
      engineVersion: out.engineVersion,
      modelLabel: out.modelLabel,
      qqqDate: out.qqqDate,
      qqqLatest: out.qqqLatest,
      direction: out.direction,
      closeDirection: out.closeDirection,
      tone: out.tone,
      driverPrePct: out.driverPrePct,
      usHolidayClosed: out.usHolidayClosed,
      pricingMode: out.pricingMode,
      haltedCodes: out.haltedCodes,
      pendingResumeCodes: out.pendingResumeCodes,
      activeFactors: out.activeFactors,
      live: out.live,
    },
  };
}

const ETF_V2_DEF = defineStrategy({
  id: 'etf_v2_forecast',
  group: 'etf_forecast',
  groupLabel: '纳指ETF · 实时预判 V2',
  name: '纳指 ETF 预判 V2 多因子引擎',
  summary: '海外夜盘双擎 + 溢价走廊回归 + 高溢价钝化 Beta + 成交额量价 + 161130 均价锚 + 停牌/美股休市定价模式。',
  definition: '面向境内纳指 ETF（513100 / 513300 / 159509 等）的日内与收盘预判引擎：先融合 QQQ 夜盘与 NQ00Y 海外双擎得到基础驱动，再按状态权重合成注册因子（溢价走廊、高溢价钝化 Beta、国泰-华夏价差走廊、161130 均价锚、成交额四象限与盘中 U 型量价拟合、跨标的 Beta 等），逐组裁剪并给出动态区间；停牌锁定、临停复牌与美股休市分别走独立定价模式。新增因子只需追加配置 + 注册纯函数，不改引擎与前端。',
  standards: [
    '引擎只负责海外双擎融合、因子求值/裁剪/跨标的 Beta/状态权重/置信度加权、连续合成、动态区间半宽、现价锚定 blend、停牌/临盘锁定与 factorBreakdown 输出。',
    '驱动阈值：driverPrePct ≥ +0.55% → 偏强高开 / tone=up；≤ −0.55% → 偏弱低开 / tone=down；其间 → 平开震荡 / tone=warn。',
    '溢价走廊：513100 中位 13.6%、警示 18%、天花板 20%；513300 中位 10.1%、警示 16%、天花板 18%；触及天花板走杀溢价回归与高溢价 Beta 钝化。',
    '高溢价钝化：溢价越高，上涨传导 β 打折、下跌传导叠加杀溢价；溢价走廊 + 国泰-华夏价差 + 161130 均价锚共同构成回归约束。',
    '停牌/临停：全部标的停牌 → 锁定停牌价 0.00%；部分停牌锁定停牌标的；早盘临停待 10:30 复牌走 pending_resume 流程。',
    '美股休市：屏蔽冻结的海外源，切换为境内独立定价模式（以境内因子与 A 股/夜盘代理权重矩阵计算）。',
    '区间半宽：由 20 日波动 σ20 与因子分歧度动态生成，并受 BOUNDS 最小/最大半宽约束；盘中 live 半宽按 sqrt(1−进度) 收敛。',
  ],
  formulas: [
    { name: '海外双擎', expr: 'fusedDelta = wQqq × QQQ夜盘变动 + wNq × NQ00Y变动（基础权重 wQqqBase=0.55，按新鲜度/成交量衰减与溢出保护调整）' },
    { name: '驱动裁剪', expr: 'driverPrePct = clamp(driverRawPct + 因子Σ, −12%, +12%)；与 FX 叠加：corridorDriverPct = driverPrePct + 0.85 × fxChg1dPct' },
    { name: '单因子/组裁剪', expr: '因子贡献 = clamp(weightEff × rawSignal, min, max)；按 microstructure / overseas_ext / volume_flow 组上限裁剪后再求总和' },
    { name: '动态区间', expr: 'halfBase = f(σ20, dispersion, open/close 系数)；half = clamp(halfBase, minHalf, maxHalf)；盘中 halfLive ∝ sqrt(1 − progress)' },
    { name: '方向判定', expr: 'driverPrePct ≥ 0.55 → 双擎偏强高开；≤ −0.55 → 双擎偏弱低开；否则 双擎平开震荡' },
  ],
  example: {
    scenario: 'QQQ 夜盘 +1.1%、NQ00Y +0.9%，513100 当前溢价 12.5%（低于警示线），双擎合成 driverPrePct ≈ +0.9%。',
    result: '输出 direction=「双擎偏强高开」、tone=up、signal=bullish；若 513100 溢价升至 20% 天花板，则触发溢价警示并压低上涨传导 β（杀溢价回归）。',
    inputHint: '统一输入：input.context 传入 computeForecastV2Model 的完整入参（etfs、analytics、qqqDate/qqqLatest/qqq1dPct/qqqExtended、nq00y、phase/progress/bjtMin 等，与 /api/etf 内部一致）；输出 metrics.direction/driverPrePct/live。',
  },
  params: [
    { name: 'etfs/analytics', desc: 'ETF 行情与诊断快照' },
    { name: 'qqqExtended/nq00y', desc: '海外双擎：QQQ 夜盘与 NQ00Y 报价' },
    { name: 'phase/progress/bjtMin', desc: '交易时段：pre / live / post 与进度' },
    { name: 'usHolidayClosed/prevCnTradeDate', desc: '美股休市境内独立定价模式字段' },
  ],
  tab: { href: '/etf', label: '纳指ETF', module: '① 今日预判', anchor: '#etfForecastModule' },
  codeRef: { file: 'lib/strategies/etf-v2.js', functions: ['evaluateEtfV2'], core: 'lib/etf-v2-engine.js#computeForecastV2Model', config: 'lib/etf-v2-factors.config.js', ui: 'public/etf.js' },
  evaluate: evaluateEtfV2,
});

module.exports = { ETF_V2_DEF, evaluateEtfV2 };
