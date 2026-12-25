'use strict';

/**
 * M5+ 五维信号灯与五档仓位映射纯算法（单一事实来源）。
 * 输入仅依赖技术/宏观布尔灯与战术试仓命中数，不触网；数据抓取在 lib/m5-state.js。
 */

const { defineStrategy } = require('./contract');

const TIERS = {
  1: { id: 1, name: '满血进攻', alloc: '1.5x TQQQ', note: '自有资金 + 50% 融资', color: '#f87171' },
  2: { id: 2, name: '减速进攻', alloc: '100% TQQQ', note: '还清融资，不借钱', color: '#38bdf8' },
  3: { id: 3, name: '顺势持股', alloc: '100% QQQ', note: '吃趋势/反弹，不碰杠杆', color: '#f59e0b' },
  4: { id: 4, name: '左侧试仓', alloc: '30% QQQ + 70% SGOV', note: '无杠杆小仓位博弈超跌修复', color: '#a78bfa' },
  5: { id: 5, name: '彻底防守', alloc: '100% 现金 / 短债', note: 'SGOV / BIL 吃利息', color: '#34d399' },
};

const ALLOCATIONS = {
  1: { qqqPct: 0, tqqqPct: 150, sgovPct: 0 },
  2: { qqqPct: 0, tqqqPct: 100, sgovPct: 0 },
  3: { qqqPct: 100, tqqqPct: 0, sgovPct: 0 },
  4: { qqqPct: 30, tqqqPct: 0, sgovPct: 70 },
  5: { qqqPct: 0, tqqqPct: 0, sgovPct: 100 },
};

const TARGET_POSITION = { 1: 'TQQQ', 2: 'TQQQ', 3: 'QQQ', 4: 'MIX_30_70', 5: 'SGOV' };
// QQQ 等效 Beta 敞口（1.5x TQQQ ≈ 4.5x QQQ，1x TQQQ ≈ 3.0x QQQ）
const QQQ_EQUIV_BETA = { 1: 4.5, 2: 3.0, 3: 1.0, 4: 0.3, 5: 0.0 };

function classifyM5Tier(input) {
  const s = input && typeof input === 'object' ? input : {};
  const t1 = !!s.t1;
  const t2 = !!s.t2;
  const m1 = !!s.m1;
  const m2 = !!s.m2;
  const m3 = !!s.m3;
  const tacticalHits = Number.isFinite(Number(s.tacticalHits)) ? Number(s.tacticalHits) : 0;
  const tacticalProbe = s.tacticalProbe != null ? !!s.tacticalProbe : tacticalHits >= 2;
  const techOk = t1 && t2;
  const macroCount = Number.isFinite(Number(s.macroCount))
    ? Number(s.macroCount)
    : [m1, m2, m3].filter(Boolean).length;

  let tier;
  if (techOk && macroCount === 3) tier = 1;
  else if (techOk && macroCount === 2) tier = 2;
  else if (t1 || macroCount >= 2) tier = 3;
  else if (tacticalProbe) tier = 4;
  else tier = 5;

  const convictionScore = Math.min(100, Math.round(
    (t1 ? 25 : 0) + (t2 ? 20 : 0) + macroCount * 15 + (tacticalHits >= 2 ? 10 : tacticalHits === 1 ? 5 : 0),
  ));

  return {
    tier,
    tierMeta: TIERS[tier],
    allocation: ALLOCATIONS[tier],
    targetPosition: TARGET_POSITION[tier],
    convictionScore,
    flags: { t1, t2, m1, m2, m3, techOk, macroCount, tacticalHits, tacticalProbe },
  };
}

function evaluateM5Tier(input) {
  const ctx = input && input.state && typeof input.state === 'object'
    ? input.state
    : (input && input.context && typeof input.context === 'object' ? input.context : input);
  const out = classifyM5Tier(ctx || {});
  const f = out.flags;
  const reasons = [
    `技术灯：QQQ${f.t1 ? '站上' : '低于'} MA200（t1=${f.t1}），TQQQ 30 日波动率${f.t2 ? '受控' : '超红线'}（t2=${f.t2}）`,
    `宏观灯：${f.macroCount}/3（DFF=${f.m1}，BAA=${f.m2}，10Y TIPS=${f.m3}）`,
    `战术试仓命中 ${f.tacticalHits} 项，tacticalProbe=${f.tacticalProbe} → 第 ${out.tier} 档「${out.tierMeta.name}」`,
  ];
  const signal = out.tier <= 3 ? 'bullish' : out.tier === 4 ? 'neutral' : 'bearish';
  const exposure = out.tier === 1 ? 1.5 : out.tier === 2 ? 1 : out.tier === 3 ? 1 : out.tier === 4 ? 0.3 : 0;
  const qqqEquivalentBeta = QQQ_EQUIV_BETA[out.tier];
  const confidence = Math.round((0.45 + 0.45 * (out.convictionScore / 100)) * 100) / 100;
  return {
    asOf: ctx && ctx.asOf ? ctx.asOf : null,
    signal,
    score: out.convictionScore,
    exposure,
    confidence,
    reasons,
    metrics: {
      tier: out.tier,
      tierName: out.tierMeta.name,
      alloc: out.tierMeta.alloc,
      targetPosition: out.targetPosition,
      capitalExposure: exposure,
      qqqEquivalentBeta,
      convictionScore: out.convictionScore,
      macroCount: f.macroCount,
      technicalOk: f.techOk,
      tacticalProbe: f.tacticalProbe,
    },
    detail: { ...out, qqqEquivalentBeta },
  };
}

const M5_TIER_DEF = defineStrategy({
  id: 'm5_tier',
  group: 'm5',
  groupLabel: '策略与风控 · M5+ 五档仓位',
  name: 'M5+ 五维信号灯与五档仓位映射',
  summary: '技术面（MA200 + TQQQ 波动率）+ 宏观（DFF/BAA/10Y TIPS）+ 战术试仓（反弹/恐慌/波动缓和）共同决定 5 档仓位。',
  definition: '以 QQQ 复权价相对 MA200、TQQQ 30 日年化波动率是否 ≤ 90% 作为技术灯；以 DFF 90 日历日变动 ≤ 0.25、BAA 利差变动 ≤ 0.5 且水平 < 3.0、DFII10 变动 ≤ 0.35 作为宏观三灯；再结合 QQQ 短线反弹、情绪恐慌、VIX 期限结构缓和的战术试仓命中数，映射 1–5 档仓位。',
  standards: [
    '第 1 档（满血进攻）：技术灯全亮（t1 且 t2）且宏观 3/3 → 1.5x TQQQ（自有资金 + 50% 融资）。',
    '第 2 档（减速进攻）：技术灯全亮且宏观 2/3 → 100% TQQQ。',
    '第 3 档（顺势持股）：仅 t1 成立或宏观 ≥ 2 → 100% QQQ。',
    '第 4 档（左侧试仓）：t1 不成立且宏观 < 2，但战术试仓命中 ≥ 2 项 → 30% QQQ + 70% SGOV。',
    '第 5 档（彻底防守）：以上均不满足 → 100% SGOV。',
    '战术信号：condBounce = 1 日涨幅 ≥ 1% 或 5 日 ≥ 2% 或站上 MA20；condFear = 恐贪 ≤ 30 或 RSI14 ≤ 42；condVolEase = VIX 3M 期限比 < 1；命中 ≥ 2 或（1 日 ≥ 1.5% 且命中 ≥ 1）触发 tacticalProbe。',
  ],
  formulas: [
    { name: '技术灯', expr: 't1 = QQQ.adj > MA200；t2 = vol30(TQQQ) ≤ 0.90' },
    { name: '宏观灯', expr: 'm1 = ΔDFF(90d) ≤ 0.25；m2 = ΔBAA(90d) ≤ 0.5 且 BAA < 3.0；m3 = ΔDFII10(90d) ≤ 0.35' },
    { name: '信念分', expr: 'conviction = min(100, 25·t1 + 20·t2 + 15·macroCount + (tacticalHits≥2 ? 10 : tacticalHits=1 ? 5 : 0))' },
    { name: '档位映射', expr: 'techOk & macro=3 → 1；techOk & macro=2 → 2；t1 || macro≥2 → 3；tacticalProbe → 4；否则 5' },
  ],
  example: {
    scenario: 'QQQ 站上 MA200（t1=1）、TQQQ 波动率 85% 受控（t2=1）、宏观 DFF 变动 +0.26 不满足但 BAA/DFII10 满足（macroCount=2）。',
    result: 'tier=2「减速进攻」→ 100% TQQQ，convictionScore = 25 + 20 + 2×15 = 75（战术命中另加 0~10）。',
    inputHint: '统一输入：{ state: { t1, t2, m1, m2, m3, tacticalHits, asOf? } }。',
  },
  params: [
    { name: 't1/t2', desc: '技术灯布尔值' },
    { name: 'm1/m2/m3', desc: '宏观三灯布尔值' },
    { name: 'tacticalHits', desc: '战术试仓命中数 0~3' },
  ],
  tab: { href: '/m5', label: '策略与风控', module: '五维信号灯与五档仓位', anchor: '#m5Hero' },
  codeRef: { file: 'lib/strategies/m5-tier.js', functions: ['classifyM5Tier', 'evaluateM5Tier'], ui: 'public/app.js' },
  evaluate: evaluateM5Tier,
});

module.exports = {
  TIERS,
  ALLOCATIONS,
  TARGET_POSITION,
  QQQ_EQUIV_BETA,
  classifyM5Tier,
  M5_TIER_DEF,
};
