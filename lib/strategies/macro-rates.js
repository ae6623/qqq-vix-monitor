'use strict';

/**
 * 宏观流动性、利率路径、美债回购/基差套利、大宗商品与主题参考策略契约适配：
 *   1. liquidity_lens_rating — 全球美元流动性放水/收水四层透镜与五星评级
 *   2. fed_policy_path       — 美联储降/加息路径与萨姆规则双重使命判定
 *   3. treasury_buybacks_4d  — 美债回购与长端托底四维判定（含 90 日长端占比）
 *   4. treasury_basis_trade  — 10Y 美债基差交易套利压力与 QQQ 传导监控
 *   5. commodities_macro_4d  — 大宗商品与贵金属宏观定价四维判定（带符号净分 + 裂解价差）
 *   6. lihuo_wuxing_verdict  — 九紫离火五行强弱与水命既济判定（主题娱乐/情绪参考）
 */

const liquidity = require('../liquidity');
const fed = require('../fed');
const buybacks = require('../buybacks');
const commodities = require('../commodities');
const lihuo = require('../lihuo');
const { defineStrategy } = require('./contract');
const {
  SOFR_IORB_BP, NET_LIQ_4W_BILLIONS, CREDIT_FLOW, BOND_VOL, SAHM_RULE,
} = require('./macro-thresholds');

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function evaluateLiquidityLens(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const rows = Array.isArray(ctx.rows) ? ctx.rows : null;
  const lensInput = rows
    ? {
      net: rows.find((r) => r.key === 'net'),
      walcl: rows.find((r) => r.key === 'walcl'),
      tga: rows.find((r) => r.key === 'tga'),
      tbills: rows.find((r) => r.key === 'tbills'),
      reserves: rows.find((r) => r.key === 'wresbal'),
      sofrIorb: rows.find((r) => r.key === 'sofr_iorb'),
      sofrEffr: rows.find((r) => r.key === 'sofr_effr'),
      hy: rows.find((r) => r.key === 'hy_oas'),
      dxy: rows.find((r) => r.key === 'dxy'),
      rrpChg: ctx.rrpChg ?? null,
    }
    : ctx;
  if (!lensInput || (!lensInput.net && !rows)) {
    return { ok: false, error: '流动性透镜需要 rows 数组或 { net, walcl, tga, reserves, sofrIorb, hy, dxy } 对象' };
  }
  const lens = liquidity.buildLens(lensInput);
  const rating = rows ? liquidity.rate({ rows }) : null;
  const signal = lens.tone === 'up' ? 'bullish' : lens.tone === 'down' ? 'bearish' : 'neutral';
  const score = rating ? rating.stars * 20 : (signal === 'bullish' ? 75 : signal === 'bearish' ? 25 : 50);
  return {
    asOf: lens.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence: lens.answer === '数据不足' ? 0.25 : 0.8,
    reasons: [lens.note, ...(rating ? [`五星评级：${rating.stars}/5（${rating.cn}）`] : [])],
    metrics: {
      answer: lens.answer,
      tone: lens.tone,
      stars: rating ? rating.stars : null,
      ratingCn: rating ? rating.cn : null,
      layers: lens.layers,
    },
    detail: { lens, rating },
  };
}

function evaluateFedPolicy(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  if (ctx.effr == null && ctx.spread2yBp == null && !ctx.unrateRows) {
    return { ok: false, error: '美联储政策判定需要 effr / spread2yBp / 通胀就业指标或 unrateRows' };
  }
  const sahm = ctx.sahm || (Array.isArray(ctx.unrateRows) ? fed.calcSahmRule(ctx.unrateRows) : null);
  const verdict = fed.buildFedVerdict({ ...ctx, sahm });
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = verdict.sahmTriggered ? 20 : Math.max(0, Math.min(100, Math.round(((verdict.cutBias + 4) / 8) * 100)));
  return {
    asOf: ctx.asOf || (sahm && sahm.asOf) || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence: 0.78,
    reasons: [verdict.conclusion],
    metrics: {
      verdict: verdict.verdict,
      tone: verdict.tone,
      cutBias: verdict.cutBias,
      sahmTriggered: verdict.sahmTriggered,
      sahm: verdict.sahm,
      indicators: verdict.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, metric: x.metric })),
    },
    detail: { verdict },
  };
}

function evaluateTreasuryBuybacks(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const raw = ctx.summary || ctx;
  const macro = ctx.macro || {};
  const summary = {
    last30dB: raw.last30dB ?? raw.last30dAcceptedB ?? 0,
    prev30dB: raw.prev30dB ?? 0,
    last30dOps: raw.last30dOps ?? 0,
    last90dOps: raw.last90dOps ?? (raw.last90dLongSharePct != null ? 1 : 0),
    last90dB: raw.last90dB ?? 0,
    last90dLongB: raw.last90dLongB ?? 0,
    last90dLongSharePct: raw.last90dLongSharePct,
    longEndSharePct: raw.longEndSharePct ?? raw.longSharePct ?? 0,
    longEndB: raw.longEndB ?? 0,
    totalAcceptedB: raw.totalAcceptedB ?? 0,
    avgOfferToMax: raw.avgOfferToMax ?? raw.recentCoverage ?? null,
    avgFillPct: raw.avgFillPct ?? null,
    dgs30: raw.dgs30 || macro.dgs30 || (macro.dgs10 ? { latest: macro.dgs10.latest, d20bp: macro.dgs10.d20bp ?? macro.dgs10.chg20dBp } : null),
    qqq: raw.qqq || macro.qqq || null,
  };
  if (raw.last30dB == null && raw.last30dAcceptedB == null && raw.longEndSharePct == null && raw.longSharePct == null && raw.last90dLongSharePct == null) {
    return { ok: false, error: '美债回购四维判定需要 summary（last30dB、last90dLongSharePct、avgOfferToMax、dgs30）' };
  }
  const verdict = buybacks.buildBuybacksVerdict(summary);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((verdict.score + 4) / 8) * 100);
  return {
    asOf: ctx.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence: 0.75,
    reasons: [verdict.summary || verdict.label],
    metrics: {
      verdict: verdict.label,
      tone: verdict.tone,
      rawScore: verdict.score,
      indicators: (verdict.dims || []).map((x) => ({ name: x.name, value: x.value, tone: x.tone, conclusion: x.conclusion })),
    },
    detail: { verdict },
  };
}

function evaluateBasisTradeStrategy(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  if (!ctx.ust10y && !ctx.macro && ctx.levNetK == null && ctx.us10y == null) {
    return { ok: false, error: '基差交易压力监控需要 ust10y（CFTC 10Y 杠杆基金持仓）与/或 macro（dgs10/move/sofrIorbBp）' };
  }
  const u = ctx.ust10y || {};
  const m = ctx.macro || {};
  const levNetK = ctx.levNetK != null ? Number(ctx.levNetK)
    : (u.levNetK != null ? Number(u.levNetK) : (u.levNet != null ? round2(Number(u.levNet) / 1000) : null));
  const netPct = ctx.netPct ?? u.netPct ?? u.levPct1y ?? null;
  const shortCrowdPct = ctx.shortCrowdPct ?? u.shortCrowdPct ?? null;
  const oi = Number(u.oi || ctx.oi || 0);
  const netPctOi = ctx.netPctOi ?? u.netPctOi ?? (oi > 0 && u.levNet != null ? round2((Number(u.levNet) / oi) * 100) : null);
  const us10y = ctx.us10y ?? (m.dgs10 ? m.dgs10.latest : null);
  const us10yBp = ctx.us10yBp ?? (m.dgs10 ? (m.dgs10.d20bp ?? m.dgs10.chg20dBp ?? null) : null);
  const moveVal = ctx.moveVal ?? (m.move ? m.move.latest : null);
  const sofrBp = ctx.sofrBp ?? m.sofrIorbBp ?? null;

  const basis = buybacks.evaluateBasisTrade({
    levNetK,
    netPct,
    shortCrowdPct,
    netPctOi,
    pctWindowLabel: ctx.pctWindowLabel || '5Y',
    tyAsOf: ctx.tyAsOf || u.asOf || null,
    tySource: ctx.tySource || 'CFTC',
    us10y,
    us10yBp,
    moveVal,
    moveSrc: ctx.moveSrc || 'MOVE',
    sofrBp,
    sofrSrc: ctx.sofrSrc || 'FRED',
  });
  const effTone = basis.tone === 'down' || basis.conclusion?.tone === 'down'
    ? 'down'
    : (basis.tone === 'up' || basis.conclusion?.tone === 'up' ? 'up' : 'warn');
  const signal = effTone === 'up' ? 'bullish' : effTone === 'down' ? 'bearish' : 'neutral';
  const score = effTone === 'down' ? 22 : effTone === 'up' ? 75 : 50;
  const confidence = basis.crowdedShort && basis.shortCrowdPct != null ? 0.85 : 0.65;
  return {
    asOf: basis.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [basis.note, basis.conclusion ? basis.conclusion.detail : ''].filter(Boolean),
    metrics: {
      regime: basis.label,
      tone: effTone,
      crowdedShort: basis.crowdedShort,
      shortCrowdPct: basis.shortCrowdPct,
      netPctOi: basis.netPctOi,
      levNetK,
      us10y,
      move: moveVal,
      sofrIorbBp: sofrBp,
    },
    detail: { basisTrade: basis },
  };
}

function evaluateCommoditiesMacro(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const items = Array.isArray(ctx.items) ? ctx.items : (Array.isArray(input.items) ? input.items : []);
  const ratios = Array.isArray(ctx.ratios) ? ctx.ratios : [];
  if (!items.length) return { ok: false, error: '大宗宏观判定需要 items（CL/GC/HG 等分析序列）与 ratios（GC_SI/HG_GC/CRACK_321）' };
  const verdict = commodities.buildCommoditiesVerdict(items, ratios, ctx.dxyStat || null, ctx.dfii10Stat || null);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((verdict.netScore + 4) / 8) * 100);
  return {
    asOf: ctx.asOf || input.asOf || null,
    signal,
    score,
    exposure: null,
    confidence: 0.76,
    reasons: [verdict.conclusion],
    metrics: {
      verdict: verdict.verdict,
      tone: verdict.tone,
      netScore: verdict.netScore,
      indicators: verdict.indicators.map((x) => ({ key: x.key, status: x.status, tone: x.tone, vote: x.vote, metric: x.metric })),
    },
    detail: { verdict },
  };
}

function evaluateLihuoVerdict(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const dateObj = ctx.date ? new Date(ctx.date) : new Date();
  const almanac = ctx.almanac || lihuo.calcAlmanac(dateObj);
  const assets = Array.isArray(ctx.assets) ? ctx.assets : [];
  const validScores = assets.map((a) => a && a.score).filter((x) => Number.isFinite(x));
  const fireIndex = Number.isFinite(ctx.fireIndex)
    ? ctx.fireIndex
    : (validScores.length ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : 50);
  const verdict = lihuo.buildLihuoVerdict(almanac, assets, fireIndex, ctx.qqq20d ?? null);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  return {
    asOf: almanac.solarStr || input.asOf || null,
    signal,
    score: fireIndex,
    exposure: null,
    confidence: round2(assets.length ? 0.5 : 0.3),
    reasons: [verdict.summary],
    metrics: {
      hexagram: verdict.hexagram,
      label: verdict.label,
      tone: verdict.tone,
      fireIndex,
      dayGz: almanac.dayGz,
      waterRelation: almanac.waterRelation,
    },
    detail: { almanac, verdict },
  };
}

const LIQUIDITY_LENS_DEF = defineStrategy({
  id: 'liquidity_lens_rating',
  group: 'macro_liquidity',
  category: 'macro',
  groupLabel: '全球流动性 · 美元流动性与联储',
  name: '全球美元流动性四层透镜与五星评级',
  summary: '净流动性 4 周方向（±$40B 死区）+ 驱动源 + 回购资金价格（SOFR−IORB 统一阈值）+ HY/DXY 信用传导（含死区）与五星评级。',
  definition: '按「数量方向 → 驱动源 → 资金价格 → 信用传导」四层解构全球美元流动性：采用 ±$40B 死区过滤 TGA 税期噪声，以共享宏观看板阈值 SOFR−IORB（≤ −2bp 偏松 / ≥ +5bp 偏紧）衡量货币市场松紧，并以 HY OAS ±5bp 与 DXY ±0.5% 死区确认流动性是否真正传导至风险资产。',
  standards: [
    `数量方向：净流动性 4 周变动 > +$${NET_LIQ_4W_BILLIONS.DEADBAND}B 判放水，< −$${NET_LIQ_4W_BILLIONS.DEADBAND}B 判收水，区间内判持平。`,
    `资金价格：SOFR−IORB ≥ +${SOFR_IORB_BP.WARN}bp 或 SOFR−EFFR ≥ +${SOFR_IORB_BP.WARN}bp 判偏紧；≤ ${SOFR_IORB_BP.LOOSE}bp 判偏松；≤ +${SOFR_IORB_BP.NORMAL_MAX}bp 归常态。`,
    `信用传导：HY OAS 周变 ≤ −${CREDIT_FLOW.HY_OAS_WEEK_DEADBAND_BP}bp 且 DXY 周变 ≤ −${CREDIT_FLOW.DXY_WEEK_DEADBAND_PCT}% 判传导顺畅；反向同向走阔判传导受阻。`,
    '五星评级：净流动性回升 / 扩表 / 准备金 ≥ $2.9T / SOFR−IORB ≤ +2bp / 美元未走强，每项 1 星（1–5 星）。',
  ],
  formulas: [
    { name: '净流动性', expr: 'NetLiq = WALCL − TGA − RRP（单位：$B）' },
    { name: '有效放水判定', expr: 'Δ4w(NetLiq) > +40B 且 资金价格不偏紧 且 信用传导不受阻' },
  ],
  example: {
    scenario: '净流动性 4 周 +$85B、准备金 $3.2T、SOFR−IORB +1bp、HY 周变 −8bp、DXY 周变 −0.9%。',
    result: '「有效放水」+ 4–5 星，signal=bullish。',
    inputHint: '统一输入：input.context = { rows: [...] } 或 { net, walcl, tga, reserves, sofrIorb, hy, dxy }。',
  },
  params: [
    { name: 'net / walcl / tga / reserves', desc: '流动性数量序列行（含 hist 与 latest）' },
    { name: 'sofrIorb / sofrEffr', desc: '回购利差（bp）' },
    { name: 'hy / dxy', desc: 'HY OAS 与 DXY 周变动' },
  ],
  tab: { href: '/liquidity', label: '全球流动性', module: '美元流动性放水/收水四层透镜', anchor: '#liqLens' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateLiquidityLens'], core: 'lib/liquidity.js#buildLens,rate', ui: 'public/liquidity.js' },
  evaluate: evaluateLiquidityLens,
});

const FED_POLICY_DEF = defineStrategy({
  id: 'fed_policy_path',
  group: 'macro_liquidity',
  category: 'macro',
  groupLabel: '全球流动性 · 美元流动性与联储',
  name: '美联储政策路径与萨姆规则双重使命判定',
  summary: '期货/1Y/2Y 短端政策定价 + 核心 PCE/CPI 通胀约束 + 就业降温与萨姆规则衰退识别（区分预防性 vs 衰退式降息）。',
  definition: '结合联邦基金期货隐含利率（ZQ=F）、1Y/2Y 美债与 EFFR 利差、核心 PCE/CPI 通胀水平以及非农/初请/失业率，计算萨姆规则（UNRATE 3M 均值 − 过去 12M 最低 3M 均值 ≥ 0.50pp）以区分对科技股利好的「预防性降息」与触发盈利杀的「衰退式降息预警」。',
  standards: [
    '市场定价：2Y−EFFR ≤ −12bp 或 1Y−EFFR ≤ −15bp 或 ZQ 隐含降息 ≥ 8bp 计偏鸽；≥ +20bp 计加息定价。',
    '通胀约束：核心 PCE ≥ 2.8% / 核心 CPI ≥ 3.0% / T5YIE ≥ 2.6% 扣减降息偏向；核心 PCE ≤ 2.2% 打开宽松窗口。',
    `萨姆规则：Sahm ≥ +${SAHM_RULE.RECESSION_TRIGGER_PP.toFixed(2)}pp 强制输出「衰退式降息预警 · 警惕盈利杀」（tone=down），不再按纯利好计分。`,
  ],
  formulas: [
    { name: '萨姆规则', expr: 'Sahm_t = MA3(UNRATE)_t − min_{k=1..12}(MA3(UNRATE)_{t−k})，触发线 ≥ 0.50pp' },
    { name: '短端政策利差', expr: 'spread2yBp = (DGS2 − EFFR) × 100；spread1yBp = (DGS1 − EFFR) × 100' },
  ],
  example: {
    scenario: '2Y−EFFR = −40bp、核心 PCE 2.1%、Sahm = +0.60pp（触发）。',
    result: '尽管降息定价强，但萨姆规则已触发 → 「衰退式降息预警 · 警惕盈利杀」，signal=bearish。',
    inputHint: '统一输入：input.context = { effr, zqImplied, spread1yBp, spread2yBp, corePceYoy, unrate, unrateRows }。',
  },
  params: [
    { name: 'effr / spread1yBp / spread2yBp', desc: '政策利率与 1Y/2Y 利差（bp）' },
    { name: 'unrateRows / sahm', desc: '月度失业率序列或预计算萨姆规则对象' },
  ],
  tab: { href: '/liquidity', label: '全球流动性', module: '美联储路径与双重使命', anchor: '#fedVerdict' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateFedPolicy'], core: 'lib/fed.js#buildFedVerdict,calcSahmRule', ui: 'public/liquidity.js' },
  evaluate: evaluateFedPolicy,
});

const TREASURY_BUYBACKS_DEF = defineStrategy({
  id: 'treasury_buybacks_4d',
  group: 'treasury_rates',
  category: 'macro',
  groupLabel: '美债回购与基差 · 长端利率监控',
  name: '美债回购与长端托底四维判定',
  summary: '近 30 日实买规模 + 近 90 日滚动长端买回占比 + 投标倍数 + 10Y 收益率与 MOVE 波动率环境四维打分。',
  definition: '评估美国财政部买回（Buybacks）操作对长端美债流动性的边际托底力度：结合近 30 日接受金额、近 90 日滚动长端（10Y–30Y）占比（避免被早期历史稀释）、一级交易商投标倍数及 DGS10 / MOVE 宏观压力环境，输出 −4 ~ +4 四维判定。',
  standards: [
    '近 30 日实买 ≥ $8B 计 +1，< $3B 计 −1。',
    '近 90 日长端占比（无则回退全样本）≥ 20% 计 +1，< 10% 计 −1。',
    `10Y 收益率 20 日走高 ≥ +20bp 或 MOVE ≥ ${BOND_VOL.MOVE_STRESS} 计 −1；收益率下行 ≥ 10bp 且 MOVE < ${BOND_VOL.MOVE_CALM} 计 +1。`,
  ],
  formulas: [
    { name: '近 90 日长端占比', expr: 'last90dLongSharePct = sum(90d 10Y–30Y Accepted) / sum(90d Total Accepted) × 100%' },
  ],
  example: {
    scenario: '近 30 日买回 $12B、近 90 日长端占比 28%、投标倍数 4.2×、MOVE=84 且 10Y 回落 15bp。',
    result: '四维共振 +4 → 「长端托底顺风 · 利率温和」，signal=bullish。',
    inputHint: '统一输入：input.context = { summary: { last30dAcceptedB, last90dLongSharePct, recentCoverage }, macro: { dgs10, move } }。',
  },
  params: [
    { name: 'summary', desc: '近 30 日/90 日回购统计与投标倍数' },
    { name: 'macro', desc: 'DGS10 20日变动与 MOVE 指数' },
  ],
  tab: { href: '/liquidity', label: '全球流动性', module: '美债回购与长端托底 · 综合判定', anchor: '#bbVerdict' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateTreasuryBuybacks'], core: 'lib/buybacks.js#buildBuybacksVerdict', ui: 'public/liquidity.js' },
  evaluate: evaluateTreasuryBuybacks,
});

const TREASURY_BASIS_TRADE_DEF = defineStrategy({
  id: 'treasury_basis_trade',
  group: 'treasury_rates',
  category: 'macro',
  groupLabel: '美债回购与基差 · 长端利率监控',
  name: '10Y 美债基差交易套利压力与 QQQ 传导监控',
  summary: '修复净空拥挤分位符号方向，联合 5 年 CFTC 杠杆基金净空、OI 占比、US10Y 突破、MOVE 与 SOFR−IORB 判断套利中性 / 估值杀 / 去杠杆冲击 / 轧空。',
  definition: '监控对冲基金在 CBOT 10Y 美债期货上的巨额净空头（基差交易核心代理）：以净空拥挤分位 shortCrowdPct（数值越高表示净空越极端，与净多 1Y 分位严格反向）结合 5 年 CFTC 分位与净空占 OI 比例，交叉验证 US10Y 收益率突破、MOVE 债市波动率与 SOFR−IORB 回购资金面，识别套利中性、估值压制、平仓去杠杆风险与轧空反弹四类情景。',
  standards: [
    '净空拥挤判定：仅在净空（levNet < 0）且 shortCrowdPct ≥ 75% 或净空超过 150K 手时触发 crowdedShort=true（彻底消除净多高分位误报）。',
    `流动性压力：MOVE ≥ ${BOND_VOL.MOVE_STRESS} 或 SOFR−IORB ≥ +${SOFR_IORB_BP.WARN}bp → 叠加拥挤净空判「去杠杆冲击风险」（tone=down）。`,
    '估值压制：US10Y ≥ 4.30% 且 20 日上行 ≥ +15bp → 叠加拥挤净空判「长端估值杀」（tone=down）。',
    '轧空燃料：拥挤净空 + US10Y 20 日快速下行 ≤ −15bp 且 MOVE 温和 → 判「轧空反弹燃料」（tone=up）。',
  ],
  formulas: [
    { name: '净空拥挤分位', expr: 'shortCrowdPct = 100 − netPct5y（优先 5 年净空分位；越大表示净空越拥挤）' },
    { name: '净空占 OI 比例', expr: 'netPctOi = (levNet / oi) × 100%' },
  ],
  example: {
    scenario: '10Y 美债杠杆基金净空 −260K 手（shortCrowdPct=96%）、MOVE=122、SOFR−IORB=+7bp。',
    result: 'crowdedShort=true + 流动性压力触发 → 「拥挤平仓 · 去杠杆冲击风险」，signal=bearish。',
    inputHint: '统一输入：input.context = { ust10y: { levNet, levPct1y, shortCrowdPct, oi }, macro: { dgs10, move, sofrIorbBp } }。',
  },
  params: [
    { name: 'ust10y', desc: 'CFTC 10Y 美债杠杆基金净头寸、分位与 OI' },
    { name: 'macro', desc: 'US10Y 水平/20日变动、MOVE 指数、SOFR−IORB 利差' },
  ],
  tab: { href: '/liquidity', label: '全球流动性', module: '美债回购与长端托底 · 基差套利压力监控', anchor: '#bbBasisSection' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateBasisTradeStrategy'], core: 'lib/buybacks.js#evaluateBasisTrade', ui: 'public/liquidity.js' },
  evaluate: evaluateBasisTradeStrategy,
});

const COMMODITIES_MACRO_DEF = defineStrategy({
  id: 'commodities_macro_4d',
  group: 'commodities',
  category: 'macro',
  groupLabel: '大宗商品 · 宏观通胀与景气定价',
  name: '大宗商品与贵金属四维宏观定价判定',
  summary: '能源通胀（结合 3-2-1 裂解价差）+ 黄金/金银比避险 + 铜金比景气 + 美元/实际利率锚，采用对称带符号净分（−4~+4）与对数比值 Z-Score。',
  definition: '对能源、贵金属、工业金属与美元/实际利率做对称四维投票（每维 +1 / 0 / −1），并把 3-2-1 炼油裂解价差纳入能源判断以区分需求拉动与供给冲击；所有比值（金银比/金油比/铜金比）采用对数 Z-Score 保证分子分母尺度对称。',
  standards: [
    '能源（WTI + CRACK_321）：20 日急涨 ≥ +8% 且趋势多头计 −1（按裂解价差分位标注需求/供给驱动）；回落 ≥ 6% 计 +1。',
    '贵金属：黄金多头且金银比走高 ≥ +2% 计 −1；白银跑赢黄金或避险溢价回吐计 +1。',
    '铜金比：20 日 ≥ +2% 且铜趋势多头计 +1；≤ −2% 计 −1。',
    '美元/实际利率：DXY ≥ +1.5% 或实际利率 ≥ +15bp 计 −1；DXY ≤ −1.0% 且实际利率平稳计 +1。',
  ],
  formulas: [
    { name: '3-2-1 裂解价差', expr: 'CRACK_321 = (2·RB·42 + 1·HO·42 − 3·CL) / 3（$/桶）' },
    { name: '比值对数 Z-Score', expr: 'Z = (ln(R_t) − mean(ln(R))) / std(ln(R))' },
  ],
  example: {
    scenario: 'WTI 回落 −8%（+1）、白银跑赢黄金（+1）、铜金比走强 +3%（+1）、DXY −1.5%（+1）。',
    result: 'netScore=+4 → 「低通胀 + 景气/汇率顺风 · 利好科技」，signal=bullish，score=100。',
    inputHint: '统一输入：input.context = { items: [...], ratios: [...], dxyStat, dfii10Stat }。',
  },
  params: [
    { name: 'items', desc: 'CL / GC / HG 等品种分析对象' },
    { name: 'ratios', desc: 'GC_SI / HG_GC / CRACK_321 宏观价差对象' },
  ],
  tab: { href: '/commodities', label: '大宗商品', module: '大宗商品对纳指宏观定价判定', anchor: '#commVerdict' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateCommoditiesMacro'], core: 'lib/commodities.js#buildCommoditiesVerdict,buildMacroRatios', ui: 'public/commodities.js' },
  evaluate: evaluateCommoditiesMacro,
});

const LIHUO_WUXING_DEF = defineStrategy({
  id: 'lihuo_wuxing_verdict',
  group: 'thematic',
  category: 'thematic',
  groupLabel: '九紫离火 · 主题情绪参考（非量化主信号）',
  name: '九紫离火五行强弱与水命既济判定（主题参考）',
  summary: '8 只公开上市 AI/算力核心标的（已将未上市 ANT 替换为 AVGO）统一均线+动量评分，与干支黄历结合生成主题情绪参考。',
  definition: '面向主题观察与情绪参考：对 NVDA/SOXX/TSLA/SMH/META/MSFT/GOOGL/AVGO 与基准 QQQ 使用完全统一的 calcAssetScore（MA20/MA60/20日涨跌/相对 QQQ 强弱，0–100 量纲）计算离火总指数与五行雷达分，并结合当日干支建除生成水命操盘参考文案（归类为 thematic，不参与量化主仓位决策）。',
  standards: [
    '资产列表全部为公开可交易美股标的（已移除私有公司 ANT，替换为博通 AVGO）。',
    '五行（火/木/金/土/水）全部采用统一 calcAssetScore 量纲，消除雷达图跨量纲扭曲。',
    '明确归类 category=thematic，仅作为主题动量与情绪纪律辅助参考。',
  ],
  formulas: [
    { name: '单标的离火分', expr: 'score = clamp(50 ± 15(MA20) ± 15(MA60) + clip(chg20d·1.1, ±15) + clip(relQqq·0.8, ±10), 5, 98)' },
  ],
  example: {
    scenario: '8 大离火支柱均值 72 分且遇金水旺日。',
    result: '䷾ 水火既济（金水助身），主题情绪偏顺风。',
    inputHint: '统一输入：input.context = { date?, assets: [{ symbol, score }], qqq20d? }。',
  },
  params: [
    { name: 'assets', desc: '离火 8 标的评分数组' },
    { name: 'date', desc: '可选 ISO 日期字符串，默认当日' },
  ],
  tab: { href: '/lihuo', label: '九紫离火', module: '今日水火既济判定与离火强弱总览', anchor: '#lhVerdict' },
  codeRef: { file: 'lib/strategies/macro-rates.js', functions: ['evaluateLihuoVerdict'], core: 'lib/lihuo.js#buildLihuoVerdict,calcAssetScore,calcAlmanac', ui: 'public/lihuo.js' },
  evaluate: evaluateLihuoVerdict,
});

module.exports = {
  LIQUIDITY_LENS_DEF,
  FED_POLICY_DEF,
  TREASURY_BUYBACKS_DEF,
  TREASURY_BASIS_TRADE_DEF,
  COMMODITIES_MACRO_DEF,
  LIHUO_WUXING_DEF,
  evaluateLiquidityLens,
  evaluateFedPolicy,
  evaluateTreasuryBuybacks,
  evaluateBasisTradeStrategy,
  evaluateCommoditiesMacro,
  evaluateLihuoVerdict,
};
