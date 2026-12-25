'use strict';

/** CTA 动量与系统性仓位四维趋势判定统一契约适配；核心在 ../cta.js。 */

const cta = require('../cta');
const { defineStrategy } = require('./contract');

function evaluateCtaTrend(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const summary = ctx.summary || { avgTrendScore: ctx.avgTrendScore, equityFlow5d: ctx.equityFlow5d };
  const items = Array.isArray(ctx.items) ? ctx.items : (Array.isArray(input.items) ? input.items : []);
  const macro = ctx.macro && typeof ctx.macro === 'object' ? ctx.macro : {};
  if (!items.length) return { ok: false, error: 'CTA 趋势判定需要 items（品种趋势/流向行）与 summary（平均趋势分、权益 5 日流向）' };
  const judgment = cta.buildTrendJudgment(summary, items, macro);
  const signal = judgment.tone === 'up' ? 'bullish' : judgment.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((judgment.dirScore + 3) / 6) * 100);
  const confidence = items.length >= 6 ? 0.82 : items.length >= 4 ? 0.65 : 0.35;
  return {
    asOf: input.asOf || ctx.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [judgment.conclusion],
    metrics: {
      verdict: judgment.verdict,
      tone: judgment.tone,
      dirScore: judgment.dirScore,
      riskAlignedAvgScore: judgment.riskAlignedAvgScore ?? null,
      env: judgment.env,
      indicators: judgment.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, vote: x.vote, metric: x.metric })),
    },
    detail: { judgment },
  };
}

const CTA_TREND_DEF = defineStrategy({
  id: 'cta_trend',
  group: 'cta',
  groupLabel: '资金流与仓位 · CTA 趋势',
  name: 'CTA 四维趋势与系统性仓位判定',
  summary: '7 品种均线趋势分 + 有效仓位（波动率目标）+ 20 日突破广度 + 波动/信用环境，三票方向 + 一维杠杆环境。',
  definition: '对股指/利率/商品/外汇 7 个 CTA 品种分别计算 MA20/60/120 趋势分、20 日年化波动率与波动目标权重，得到有效仓位代理与 5 日流向；再用四个维度合成 CTA 当前做多/做空趋势：① 均线趋势结构投票，② 仓位与 5 日流向投票，③ 20 日突破通道广度投票，④ 波动控仓与宏观杠杆环境修饰（不投票，仅决定方向判定是否被降级为“波动压制”）。',
  standards: [
    '趋势分：收盘 > MA20/60/120 各 +1，低于各 −1，合计 −3 ~ +3；≥ +2 趋势做多、≤ −2 趋势做空、其余中性。',
    '有效仓位 = 趋势分 ÷ 3 × 波动权重；波动权重 = clip(12% ÷ 年化波动率, 0.2, 1.5)；5 日流向 = 当前有效仓位 − 5 个交易日前有效仓位。',
    '维度 1：区分风险资产（ES/NQ/CL/JPY 顺向计分）与避险资产（ZB/GC/DX 反向计分），风险对齐均分 ≥ +1.0 且偏多占优 → +1；≤ −1.0 且偏空占优 → −1；否则 0。',
    '维度 2：权益（ES+NQ）5 日流向 ≥ +0.06 或权益有效仓位 ≥ +0.35（且 5 日流向不 < −0.06）→ +1；反向对称 −1；否则 0。',
    '维度 3：风险资产向上突破 + 避险资产向下突破多于反向 → +1；反向多于正向 → −1；否则 0。',
    '维度 4：均权 ≥ 0.85× 且 HY 5 日变动 ≤ +15bp → 顺畅；均权 < 0.65× 或 HY 5 日变动 > +20bp → 波动/信用压制（drag）。',
    '方向票合计 dirScore ∈ [−3, +3]：≥ +2 明确做多（drag 时降级偏多·波动压制），+1 温和偏多，≤ −2 明确做空（drag 时降级偏空·波动压制），−1 温和偏空，0 多空分化/震荡观望；items < 4 判数据不足。',
  ],
  formulas: [
    { name: '趋势分', expr: 'trendScore = 1[C>MA20] + 1[C>MA60] + 1[C>MA120] − 1[C<MA20] − 1[C<MA60] − 1[C<MA120]' },
    { name: '年化波动率 / 权重', expr: 'σ = std(20 日日收益) × sqrt(252)；volWeight = clamp(12 / (σ×100), 0.2, 1.5)' },
    { name: '有效仓位', expr: 'effectivePos = (trendScore / 3) × volWeight，范围 −1.5 ~ +1.5' },
    { name: '5 日流向', expr: 'flow5d = effectivePos_t − effectivePos_{t−5}；动作分档：≥+0.25 强力买入，≥+0.06 温和买入，≤−0.25 强力卖出，≤−0.06 温和卖出' },
    { name: '20/55 日突破', expr: 'close 创 N 日新高 → 向上突破；创 N 日新低 → 向下突破；否则区间震荡' },
    { name: '方向票', expr: 'dirScore = voteMA + votePositioning + voteBreakout；verdict 由 dirScore 与环境 env ∈ {smooth, neutral, drag} 决定' },
  ],
  example: {
    scenario: '7 品种平均趋势分 +1.4（多 4 空 1）、权益 5 日流向 +0.10、20 日突破 ↑5/↓1、均权 0.92×、HY 5 日 +5bp。',
    result: '三维方向票 = +3，环境顺畅 → verdict「明确做多趋势」、tone=up、signal=bullish、score=100（dirScore=+3 归一化）。',
    inputHint: '统一输入：input.context = { summary: { avgTrendScore, equityFlow5d, breakoutsUp, breakoutsDown, qqqRegime }, items: [...], macro: { hyOas: { change } } }；输出 metrics.verdict/dirScore/env。',
  },
  params: [
    { name: 'items', desc: 'CTA 品种行（趋势分、effectivePos、5 日流向、20/55 日突破、volWeight、assetClass）' },
    { name: 'summary', desc: '平均趋势分、权益 5 日流向、突破广度计数等汇总' },
    { name: 'macro.hyOas', desc: '高收益债利差与 5 日变动' },
  ],
  tab: { href: '/flows', label: '资金流与仓位', module: 'CTA 当前做多/做空趋势判断', anchor: '#ctaVerdict' },
  codeRef: { file: 'lib/strategies/cta-trend.js', functions: ['evaluateCtaTrend'], core: 'lib/cta.js#buildTrendJudgment,analyzeAsset', ui: 'public/flows.js' },
  evaluate: evaluateCtaTrend,
});

module.exports = { CTA_TREND_DEF, evaluateCtaTrend };
