'use strict';

/**
 * 市场风险体制与资金流策略契约适配：
 *   1. vol_regime_verdict   — 波动率四维风控判定（VIX/VVIX、期限结构、同标的 VRP、实时告警）
 *   2. leading_qqq_4d       — QQQ 先行与半导体四维趋势预判（SOXX/SOXL、内部广度、跨市场、Mag7/TIPS）
 *   3. cftc_speculative_pos — CFTC 全球资产投机资金持仓与 5 年分位 / OI 占比
 *   4. inst_attitude_4d     — 机构资金态度四维综合判定（CFTC 资管/对冲基金 OI 归一化 + 风格 + 信用/AI）
 */

const volCore = require('../vol-core');
const leading = require('../leading');
const cftcSpec = require('../cftc-speculative');
const institutional = require('../institutional');
const { defineStrategy } = require('./contract');
const { EQUITY_VOL } = require('./macro-thresholds');

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function evaluateVolRegime(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const snap = ctx.snapshot || ctx;
  if (!snap || !snap.spot || !snap.spot['^VIX']) {
    return { ok: false, error: '波动率风控判定需要 snapshot.spot["^VIX"] 与 term/equity 数据' };
  }
  const verdict = volCore.buildVolVerdict(snap);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const risk = Number.isFinite(verdict.risk) ? verdict.risk : 0;
  const score = Math.max(0, Math.min(100, Math.round(100 - risk * 18)));
  const hasSameIdxVrp = verdict.vrpQqq != null || verdict.vrpSpy != null;
  const confidence = hasSameIdxVrp && snap.spot['^VVIX'] ? 0.85 : 0.65;
  return {
    asOf: snap.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [verdict.conclusion],
    metrics: {
      answer: verdict.answer,
      tone: verdict.tone,
      risk,
      vrpBasis: verdict.vrpBasis,
      vrpQqq: verdict.vrpQqq,
      vrpSpy: verdict.vrpSpy,
      indicators: verdict.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, metric: x.metric })),
    },
    detail: { verdict },
  };
}

function evaluateLeadingQqq(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const semi = ctx.semi;
  const indicators = Array.isArray(ctx.indicators) ? ctx.indicators : [];
  const mag7 = Array.isArray(ctx.mag7) ? ctx.mag7 : [];
  if (!semi || !Array.isArray(semi.cards)) {
    return { ok: false, error: 'QQQ 先行四维判定需要 semi（含 cards/rel20d）、indicators 与 mag7 数组' };
  }
  const verdict = leading.buildLeadingVerdict({ semi, indicators, mag7, dfii10: ctx.dfii10 || null });
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((verdict.score + 4) / 8) * 100);
  const confidence = round2(0.5 + 0.1 * Math.abs(verdict.score));
  return {
    asOf: ctx.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [verdict.conclusion],
    metrics: {
      verdict: verdict.verdict,
      tone: verdict.tone,
      rawScore: verdict.score,
      indicators: verdict.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, vote: x.vote, metric: x.metric })),
    },
    detail: { verdict },
  };
}

function evaluateCftcSpeculative(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const assetId = String(ctx.assetId || ctx.id || 'ndx');
  const asset = cftcSpec.CFTC_ASSETS.find((a) => a.id === assetId) || {
    id: assetId,
    name: ctx.name || assetId,
    subName: ctx.subName || '',
    codes: [ctx.contractCode || 'CUSTOM'],
    hasFiveYearPct: ctx.hasFiveYearPct !== false,
  };
  const rows = Array.isArray(ctx.rows) ? ctx.rows : (Array.isArray(input.bars) ? input.bars : []);
  if (rows.length < 2) return { ok: false, error: 'CFTC 投机持仓计算需要至少 2 周的周度 rows（d/long/short/oi）' };
  const { item, curDate } = cftcSpec.computeAsset(asset, ctx.contractCode || asset.codes[0], rows);
  const pctRef = item.pct5yNetPctOi != null ? item.pct5yNetPctOi
    : (item.pct5y && item.pct5y.net != null ? item.pct5y.net
      : (item.post2023Pct && item.post2023Pct.netPctOi != null ? item.post2023Pct.netPctOi : 50));
  const signal = item.net > 0 && item.dNet >= 0 ? 'bullish' : item.net < 0 && item.dNet <= 0 ? 'bearish' : 'neutral';
  const confidence = round2(Math.min(0.9, 0.4 + Math.min(rows.length, 260) / 260 * 0.5));
  return {
    asOf: curDate || input.asOf || null,
    signal,
    score: Math.round(pctRef),
    exposure: null,
    confidence,
    reasons: [`${item.name}（${item.contractCode}）：${item.verdict}；${item.subNote}`],
    metrics: {
      id: item.id,
      net: item.net,
      dNet: item.dNet,
      oi: item.oi,
      netPctOi: item.netPctOi,
      pct5y: item.pct5y,
      pct5yNetPctOi: item.pct5yNetPctOi,
      post2023Pct: item.post2023Pct,
    },
    detail: { item },
  };
}

function evaluateInstAttitude(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const cot = Array.isArray(ctx.cot) ? ctx.cot : [];
  const factors = Array.isArray(ctx.factors) ? ctx.factors : [];
  if (!cot.length && !factors.length) {
    return { ok: false, error: '机构资金态度四维判定需要 cot（CFTC 持仓）与/或 factors（XLK/XLU、HYG/IEF 等因子）' };
  }
  const verdict = institutional.buildInstVerdict(cot, factors);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((verdict.score + 4) / 8) * 100);
  const confidence = round2(cot.length ? 0.8 : 0.6);
  return {
    asOf: ctx.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [verdict.conclusion],
    metrics: {
      verdict: verdict.verdict,
      tone: verdict.tone,
      rawScore: verdict.score,
      indicators: verdict.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, metric: x.metric })),
    },
    detail: { verdict },
  };
}

const VOL_REGIME_DEF = defineStrategy({
  id: 'vol_regime_verdict',
  group: 'volatility',
  category: 'quant',
  groupLabel: '波动率与情绪 · 风控体制',
  name: '波动率四维综合风控判定（含同标的 VRP 与 VVIX）',
  summary: 'VIX/VVIX 水平 + VIX 期限结构 + 同标的隐含/实际波动溢价（VXN−QQQ RV20 / VIX−SPY RV20）+ 实时风控告警。',
  definition: '综合期权隐含波动率水平与波动率之波动率（VVIX）、近远月期限斜率（VIX/VIX3M/VIX6M）、严格同标的配对的波动率风险溢价 VRP（优先 VXN − QQQ RV20，次选 VIX − SPY RV20）以及实时告警，输出低波顺风 / 正常可控 / 波动警戒 / 高波恐慌四档风控体制。',
  standards: [
    `VIX < ${EQUITY_VOL.VIX_CALM} 低波平稳，≥ ${EQUITY_VOL.VIX_WARN} 警戒（risk+1），≥ ${EQUITY_VOL.VIX_PANIC} 恐慌（risk+2）；VVIX ≥ ${EQUITY_VOL.VVIX_WARN} 额外 risk+1。`,
    '期限结构：VIX < 3M < 6M 正常升水；VIX ≥ 3M 倒挂（risk+1）；VIX9D > VIX ≥ 3M 深度倒挂（risk+2）。',
    `同标的 VRP：优先 VXN − QQQ RV20（次选 VIX − SPY RV20）；≥ +${EQUITY_VOL.VRP_RICH} 期权恐慌溢价偏高，≤ ${EQUITY_VOL.VRP_STRESS} 实际波动失控（risk+1）。`,
    'risk ≥ 3 或触发严重告警判「高波恐慌 · 严格防守」，risk ≥ 1 判「波动警戒 · 控制杠杆」。',
  ],
  formulas: [
    { name: '同标的 VRP', expr: 'VRP_QQQ = ^VXN − RV20(QQQ)；VRP_SPY = ^VIX − RV20(SPY)' },
    { name: '期限比', expr: 'ratio3m = ^VIX / ^VIX3M（≥ 1.0 倒挂）' },
  ],
  example: {
    scenario: 'VIX=16.5、VVIX=95、VIX/3M=0.88（升水）、VXN=21.0、QQQ RV20=19.2%（VRP=+1.8）、无告警。',
    result: 'risk=0 → 「低波顺风 · 环境友好」，signal=bullish，score=100。',
    inputHint: '统一输入：input.context = { snapshot: { spot: { "^VIX", "^VVIX", "^VXN" }, equity: { QQQ, SPY }, term, alerts } }。',
  },
  params: [
    { name: 'spot', desc: '^VIX / ^VVIX / ^VXN 现价快照' },
    { name: 'equity', desc: 'QQQ / SPY 的 20 日实现波动率 rv20' },
    { name: 'term', desc: '期限结构 state / ratio3m / slope3m6m' },
  ],
  tab: { href: '/vol', label: '波动率与情绪', module: '波动率综合风控判定', anchor: '#volVerdictCard' },
  codeRef: { file: 'lib/strategies/market-regimes.js', functions: ['evaluateVolRegime'], core: 'lib/vol-core.js#buildVolVerdict', ui: 'public/vol.js' },
  evaluate: evaluateVolRegime,
});

const LEADING_QQQ_DEF = defineStrategy({
  id: 'leading_qqq_4d',
  group: 'leading',
  category: 'quant',
  groupLabel: '纳指先行 · 跨市场领先指标',
  name: 'QQQ 先行与半导体四维趋势预判',
  summary: '半导体先锋（SOXX/SOXL 复合损耗与 5 日累计领先相关）+ 内部广度 + 跨市场先行 + 纯 Mag7 与 10Y 实际利率四维打分。',
  definition: '通过四个独立维度预判 QQQ 未来 1–4 周方向：① SOXX 均线与相对强弱（附 SOXL 复合 3x 理论回报与波动率损耗）；② QQQE/QQQ、XLY/XLP、IWM 内部广度；③ HYG/LQD、铜金比、BTC 跨市场风险偏好；④ 科技七巨头（去重 MU 后 7 只）均线站位与 FRED 10Y 实际利率（DFII10）。',
  standards: [
    '四个维度各投 +1 / 0 / −1 票，总分 score ∈ [−4, +4]。',
    'score ≥ +3 强偏多先行，+1~+2 温和偏多，0 信号分化，−1~−2 偏空预警，≤ −3 全面预警。',
    'SOXL 3x 理论回报采用严格复利 (1+r)^3 − 1，并单列波动率损耗 −3·σ²·(20/252)。',
  ],
  formulas: [
    { name: '3x 理论复合回报与损耗', expr: 'theoretical3x = (1 + r_20d)^3 − 1；volDrag20d = −3 · σ_ann² · (20 / 252)' },
    { name: '5 日累计领先相关', expr: 'corr(R_5d(SOXX, t−5→t), R_5d(QQQ, t→t+5))' },
  ],
  example: {
    scenario: 'SOXX 趋势 +3 跑赢 QQQ、广度扩散 +1、跨市场 +1、Mag7 6/7 站上 MA20 且实际利率回落。',
    result: '四维全票 +4 → 「强偏多先行 · 顺风看涨」，signal=bullish，score=100。',
    inputHint: '统一输入：input.context = { semi, indicators, mag7, dfii10 }。',
  },
  params: [
    { name: 'semi', desc: 'buildSemiModule 输出（含 SOXX/SOXL 卡片与 rel20d）' },
    { name: 'indicators', desc: 'QQQE_QQQ / XLY_XLP / IWM / HYG_LQD / HG_GC / BTC 指标数组' },
    { name: 'mag7', desc: '纯 7 只科技巨头均线站位数组' },
  ],
  tab: { href: '/leading', label: '纳指先行', module: 'QQQ 先行四维综合预判', anchor: '#leadVerdict' },
  codeRef: { file: 'lib/strategies/market-regimes.js', functions: ['evaluateLeadingQqq'], core: 'lib/leading.js#buildLeadingVerdict,buildSemiModule', ui: 'public/leading.js' },
  evaluate: evaluateLeadingQqq,
});

const CFTC_SPECULATIVE_DEF = defineStrategy({
  id: 'cftc_speculative_pos',
  group: 'flows',
  category: 'quant',
  groupLabel: '资金流与仓位 · 机构与 CFTC 持仓',
  name: 'CFTC 全球资产投机资金持仓与 5 年分位引擎',
  summary: '金融资产（TFF 杠杆基金）+ 大宗商品（Disaggregated 基金经理）8 标的周度多空拆解、OI 占比归一化与 5 年/2023+ 分位。',
  definition: '解析 CFTC 官方年度 ZIP 报告（Socrata 兜底），计算多空净头寸、周度增减仓拆解（Δ净 = Δ多 − Δ空）、未平仓合约占比（netPctOi = Net / OI），并对无口径断层资产输出 5 年净头寸及 OI 占比双分位，对跨 2023 口径调整的股指合约额外输出 2023 以来同口径滚动分位。',
  standards: [
    '恒等式校验：net = long − short，dNet = dLong − dShort。',
    'OI 归一化：netPctOi = (long − short) / oi × 100%，消除合约总规模扩容引起的绝对手数漂移。',
    '纳指/标普保留 hasFiveYearPct=false（不跨 2023 断层报 5 年分位），但提供 post2023Pct 同口径滚动分位。',
  ],
  formulas: [
    { name: '净头寸与 OI 占比', expr: 'net = long − short；netPctOi = (net / oi) × 100%' },
    { name: '历史分位', expr: 'pct = count(x ≤ cur) / N × 100%' },
  ],
  example: {
    scenario: '10Y 美债期货杠杆基金多头 30K、空头 60K、OI 90K，上期净空 25K。',
    result: 'net=−30,000（netPctOi=−33.33%），周变 −5,000 → 「净空扩大」。',
    inputHint: '统一输入：input.context = { assetId: "ust10y"|"ndx"|"wti"|..., rows: [{ d, long, short, oi }] }。',
  },
  params: [
    { name: 'assetId', desc: '标的 ID（ndx/spx/btc/ust10y/wti/natgas/palladium/corn）' },
    { name: 'rows', desc: '按日期升序的周度持仓数组（d/long/short/oi）' },
  ],
  tab: { href: '/flows', label: '资金流与仓位', module: 'CFTC 全球资产投机资金持仓', anchor: '#cftcSpeculative' },
  codeRef: { file: 'lib/strategies/market-regimes.js', functions: ['evaluateCftcSpeculative'], core: 'lib/cftc-speculative.js#computeAsset', ui: 'public/cftc-speculative.js' },
  evaluate: evaluateCftcSpeculative,
});

const INST_ATTITUDE_DEF = defineStrategy({
  id: 'inst_attitude_4d',
  group: 'flows',
  category: 'quant',
  groupLabel: '资金流与仓位 · 机构与 CFTC 持仓',
  name: '机构资金态度四维综合判定',
  summary: 'CFTC 资管仓位 + 对冲基金周变（OI 占比 ±1.5% 归一化）+ 进攻/防御风格比（XLK/XLU、SPLV/SPHB）+ 信用与 AI 资金。',
  definition: '综合长线机构（Asset Managers）1 年分位、对冲基金（Leveraged Funds）周度净变占总持仓 OI 比例（消除不同合约规模偏差）、股市进攻/防御因子轮动以及高收益信用/AI 主题 ETF 动量，输出 −4 ~ +4 四维机构资金态度判定。',
  standards: [
    '维度 1（资管）：净多 > 0 且 1Y 分位 ≥ 55% 计 +1；净空或分位 ≤ 30% 计 −1。',
    '维度 2（对冲基金）：有 OI 时按单周净变占 OI ≥ +1.5% 计 +1、≤ −1.5% 计 −1（无 OI 回退 ±3,000 手）。',
    '维度 3（风格）：XLK/XLU 20 日 ≥ +1.5% 且低波/高贝塔 ≤ 0 计 +1；反向计 −1。',
    '维度 4（信用+AI）：HYG/IEF 20 日 ≥ +0.3% 且 AIQ 趋势 ≥ +1 计 +1；反向计 −1。',
  ],
  formulas: [
    { name: '对冲基金 OI 归一化周变', expr: 'lfChgPctOi = (lfChg1w / oi) × 100%（阈值 ±1.5%）' },
    { name: '综合得分', expr: 'score = v_am + v_lf + v_style + v_creditAi ∈ [−4, +4]' },
  ],
  example: {
    scenario: '资管 1Y 分位 72%（+1）、对冲基金周增占 OI +2.1%（+1）、XLK/XLU +2.4%（+1）、HYG/IEF 与 AIQ 共振（+1）。',
    result: 'score=+4 → 「机构全面偏多 · 顺风加仓」，signal=bullish，score=100。',
    inputHint: '统一输入：input.context = { cot: [{ key, name, amNet, amPct1y, lfNet, lfChg1w, oi, lfPct1y }], factors: [...] }。',
  },
  params: [
    { name: 'cot', desc: 'CFTC 股指持仓行（含 amNet/amPct1y/lfNet/lfChg1w/oi）' },
    { name: 'factors', desc: 'XLK_XLU / SPLV_SPHB / HYG_IEF / AIQ / QUAL_SPY / MTUM_SPY 因子数组' },
  ],
  tab: { href: '/flows', label: '资金流与仓位', module: '机构资金态度与 CFTC 持仓', anchor: '#cftc' },
  codeRef: { file: 'lib/strategies/market-regimes.js', functions: ['evaluateInstAttitude'], core: 'lib/institutional.js#buildInstVerdict', ui: 'public/flows.js' },
  evaluate: evaluateInstAttitude,
});

module.exports = {
  VOL_REGIME_DEF,
  LEADING_QQQ_DEF,
  CFTC_SPECULATIVE_DEF,
  INST_ATTITUDE_DEF,
  evaluateVolRegime,
  evaluateLeadingQqq,
  evaluateCftcSpeculative,
  evaluateInstAttitude,
};
