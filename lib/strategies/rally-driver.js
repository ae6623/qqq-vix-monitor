'use strict';

/** 上涨驱动力拆解（5 维诊断）统一契约适配；公式核心在 ../rally-driver.js。 */

const rally = require('../rally-driver');
const { defineStrategy } = require('./contract');

function evaluateRallyDriver(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const params = input && input.params && typeof input.params === 'object' ? input.params : {};
  const windowDays = Number(params.window || ctx.window || 10);
  let aligned = Array.isArray(input.aligned) ? input.aligned : (Array.isArray(ctx.aligned) ? ctx.aligned : null);
  if (!aligned) {
    const series = input.series || ctx.series;
    if (!series || typeof series !== 'object') {
      return { ok: false, error: '上涨驱动力需要 aligned 对齐序列或 series（spy/rsp/hyg/arkk/xlp/vix）' };
    }
    aligned = rally.alignSeries(series);
  }
  const diag = rally.computeWindowDiagnosis(aligned, windowDays);
  if (!diag) return { ok: false, error: `对齐序列长度不足，无法计算 ${windowDays} 日窗口` };
  const signal = diag.regime === 'new_buying' ? 'bullish' : diag.regime === 'down_pressure' ? 'bearish' : 'neutral';
  return {
    asOf: diag.asOfDate,
    signal,
    score: diag.newBuyPct,
    exposure: null,
    confidence: null,
    reasons: [diag.summary],
    metrics: {
      regime: diag.regime,
      label: diag.label,
      tone: diag.tone,
      newBuyPct: diag.newBuyPct,
      shortCoverPct: diag.shortCoverPct,
      windowDays: diag.windowDays,
      ...diag.metrics,
    },
    detail: { diagnosis: diag, dims: diag.dims },
  };
}

const RALLY_DRIVER_DEF = defineStrategy({
  id: 'rally_driver',
  group: 'rally_driver',
  groupLabel: '策略与风控 · 上涨驱动力',
  name: '上涨驱动力拆解（新增买盘 vs 空头回补）',
  summary: '5 维量化诊断近 5/10/20 日上涨质量：广度、信用、空头挤压、量能留存、VIX 坍塌。',
  definition: '将 SPY、RSP（等权）、HYG（高收益债）、ARKK/RSP（高 Beta vs 等权）与 XLP 防御流出偏移、VIX 与 SPY 成交量对齐后，按 5 个维度分别映射到“新增买盘占比” sNew ∈ [0,1]，按 0.26/0.24/0.20/0.15/0.15 权重加权（缺失维度按有效权重归一化）得到新增买盘占比与空头回补占比，并判定行情驱动类型。',
  standards: [
    '波动率坍塌维度权重 0.15；量价持续性 0.15；高 Beta/空头挤压 0.20（ARKK − RSP 超额与 XLP 防御流出）；信用 0.24；广度 0.26。',
    '权重仅对有效维度归一化：newBuyRaw = Σ(w_i × sNew_i) / Σw_i，newBuyPct = round(newBuyRaw×100, 1)，shortCoverPct = 100 − newBuyPct。',
    '行情分类优先级：SPY 窗口涨跌 ≤ −0.5% → down_pressure「回调抛压区间」；否则 shortCoverPct ≥ 65 → short_cover「空头回补主导」；否则 shortCoverPct < 45 → new_buying「新增广谱买盘主导」；其余 mixed「存量切仓与回补拉锯」。',
    '窗口默认 10 日，可切换 5/10/20 日；数据缺失时对应维度自动剔除并重新归一化。',
  ],
  formulas: [
    { name: '广度 sNew', expr: 'breadthDiff = rspPct − spyPct；sNew = clamp((breadthDiff + 2.8) / 3.8, 0, 1)' },
    { name: '信用 sNew', expr: 'sNew = clamp(hygPct / max(0.6, 0.28 × max(spyPct, 0.5)), 0, 1)' },
    { name: '挤压 sNew', expr: 'squeezeSpread = arkkPct − rspPct；defDrain = max(0, −xlpPct)；sNew = 1 − clamp((max(0, squeezeSpread−0.8) + 0.5×defDrain) / 6.2, 0, 1)' },
    { name: '量能 sNew', expr: 'volRetention = 最新日成交量 / 窗口均量；sNew = clamp((volRetention − 0.48) / 0.57, 0, 1)' },
    { name: 'VIX sNew', expr: 'sNew = 1 − clamp((−vixDelta − 0.8) / 6.8, 0, 1)' },
  ],
  example: {
    scenario: '近 10 日 SPY +3.2%、RSP +3.8%、HYG +1.8%、ARKK − RSP = +1.2%、XLP +0.4%、量能留存 88%、VIX −1.5 点。',
    result: '大部分维度 sNew 较高 → newBuyPct > 55%、shortCoverPct < 45 → regime=new_buying「新增广谱买盘主导」，signal=bullish，score=newBuyPct。',
    inputHint: '统一输入：{ aligned: [{ date, spy, spyVol, rsp, hyg, arkk, xlp, vix }] } 或 { series: { spy: [...], rsp: [...], ... } }，params.window = 5|10|20。',
  },
  params: [
    { name: 'series/aligned', desc: '6 条对齐日线序列（spy, rsp, hyg, arkk, xlp, vix，可含 spyVol）' },
    { name: 'window', desc: '诊断窗口，默认 10 日，支持 5/10/20' },
  ],
  tab: { href: '/m5', label: '策略与风控', module: '上涨驱动力拆解', anchor: '#m5RallyDriver' },
  codeRef: { file: 'lib/strategies/rally-driver.js', functions: ['evaluateRallyDriver'], core: 'lib/rally-driver.js#computeWindowDiagnosis,alignSeries', ui: 'public/rally-driver.js' },
  evaluate: evaluateRallyDriver,
});

module.exports = { RALLY_DRIVER_DEF, evaluateRallyDriver };
