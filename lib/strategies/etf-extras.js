'use strict';

/**
 * 纳指 ETF 扩展策略契约适配（不含 V1 经典预判，严格遵守不修改 V1 边界）：
 *   1. etf_peers_projection — 多标的追赶与交叉概率预测（Conformal + 经验贝叶斯漂移 + Itô 校准）
 *   2. etf_kill5d_prob      — 5 日杀溢价概率评估（动态公允价值口径）
 *   3. etf_4d_verdict       — 场内纳指 ETF 四维溢价与配置综合判定（走廊归一化 + 活跃量比）
 */

const { buildPeersProjection } = require('../etf-projection');
const etfMod = require('../etf');
const { defineStrategy } = require('./contract');

function round2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function evaluatePeersProjection(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const items = Array.isArray(ctx.items) ? ctx.items : (Array.isArray(input.items) ? input.items : []);
  const histByCode = ctx.histByCode || (ctx.hist && ctx.hist.byCode) || null;
  if (!items.length || !histByCode) {
    return { ok: false, error: '多标的追赶预测需要 items（ETF 列表）与 histByCode（各标的日线收盘序列）' };
  }
  const proj = buildPeersProjection({
    items,
    histByCode,
    coreExternal: ctx.coreExternal || null,
    asOfDate: ctx.asOfDate || null,
    bjtDate: ctx.bjtDate || null,
    computeBacktest: ctx.computeBacktest !== false,
  });
  if (!proj || !proj.weekForecast) {
    return { ok: false, error: '多标的追赶预测有效样本不足，无法生成未来 5 日分布' };
  }
  const series = Array.isArray(proj.weekForecast.series) ? proj.weekForecast.series : [];
  const validUp = series.map((s) => s.weekEnd && s.weekEnd.upProb).filter((v) => Number.isFinite(v));
  const avgUpProb = validUp.length ? validUp.reduce((a, b) => a + b, 0) / validUp.length : 0.5;
  const signal = avgUpProb >= 0.55 ? 'bullish' : avgUpProb <= 0.45 ? 'bearish' : 'neutral';
  const cov = proj.backtest && Number.isFinite(proj.backtest.coverage80) ? proj.backtest.coverage80 : null;
  const confidence = cov != null ? round2(Math.max(0.3, Math.min(0.95, 1 - Math.abs(cov - 0.8) * 1.5))) : 0.6;
  return {
    asOf: proj.asOfDate || input.asOf || null,
    signal,
    score: Math.round(avgUpProb * 100),
    exposure: null,
    confidence,
    reasons: [
      `共校准 ${series.length} 只纳指 ETF 未来 5 日路径，平均上涨概率 ${(avgUpProb * 100).toFixed(1)}%`,
      cov != null ? `样本外 80% 区间实测覆盖率 ${(cov * 100).toFixed(1)}%，ECE=${proj.backtest.ece ?? '--'}` : '样本外回测未启用或样本不足',
    ],
    metrics: {
      seriesCount: series.length,
      avgWeekUpProb: round2(avgUpProb),
      coverage80: cov,
      brierUp: proj.backtest ? proj.backtest.brierUp : null,
      ece: proj.backtest ? proj.backtest.ece : null,
    },
    detail: { projection: proj },
  };
}

function evaluateKill5d(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const currentPrem = ctx.currentPrem != null ? Number(ctx.currentPrem)
    : (ctx.premiumPct != null ? Number(ctx.premiumPct) : (ctx.curPrem != null ? Number(ctx.curPrem) : null));
  if (currentPrem == null || !Number.isFinite(currentPrem)) {
    return { ok: false, error: '5 日杀溢价评估需要 premiumPct/currentPrem（当前动态溢价率）' };
  }
  const stateMap = ctx.stateMap instanceof Map
    ? ctx.stateMap
    : new Map(Object.entries(ctx.stateMap && typeof ctx.stateMap === 'object' ? ctx.stateMap : {}));
  const stateDates = Array.isArray(ctx.stateDates) ? ctx.stateDates : [...stateMap.keys()].sort();
  const dynCompleted = Array.isArray(ctx.dynCompleted) ? ctx.dynCompleted
    : (Array.isArray(ctx.premHist) ? ctx.premHist : []);
  const out = etfMod.buildKill5dForEtf({
    etf: ctx.etf || { code: ctx.code || '513100', name: ctx.name || '纳指ETF', sgState: ctx.sgState || 'limited', volRatio: ctx.volRatio ?? 1 },
    kline: Array.isArray(ctx.kline) ? ctx.kline : (Array.isArray(ctx.etfHist) ? ctx.etfHist : []),
    navs: Array.isArray(ctx.navs) ? ctx.navs : [],
    benchRows: Array.isArray(ctx.benchRows) ? ctx.benchRows : (Array.isArray(ctx.qqqHist) ? ctx.qqqHist : []),
    fxRows: Array.isArray(ctx.fxRows) ? ctx.fxRows : (Array.isArray(ctx.fxHist) ? ctx.fxHist : []),
    benchLabel: ctx.benchLabel || 'QQQ',
    benchProxy: !!ctx.benchProxy,
    stateMap,
    stateDates,
    dynCompleted,
    currentPrem,
    bjtDate: ctx.bjtDate || input.asOf || new Date().toISOString().slice(0, 10),
    valuationSource: ctx.valuationSource || 'dynamic_fv',
  });
  if (!out) return { ok: false, error: '5 日杀溢价评估返回空结果' };
  const kp = out.killProb5d || {};
  const sim = out.similarHistoryStats || {};
  const prob01 = Number.isFinite(kp.pointEst) ? kp.pointEst : (Number.isFinite(sim.hitRate2pp) ? sim.hitRate2pp : null);
  const probPct = prob01 != null ? round2(prob01 * 100) : null;
  const signal = probPct != null ? (probPct >= 60 ? 'bearish' : probPct <= 30 ? 'bullish' : 'neutral') : 'neutral';
  const sampleN = kp.sampleCount ?? sim.sampleCount ?? 0;
  const confidence = round2(Math.min(0.9, 0.35 + (Math.min(sampleN, 120) / 120) * 0.55));
  return {
    asOf: out.asOfDate || input.asOf || null,
    signal,
    score: probPct != null ? Math.round(100 - probPct) : 50,
    exposure: null,
    confidence,
    reasons: [kp.reason || sim.note || `当前动态溢价 ${currentPrem.toFixed(2)}%，5 日杀溢价评估完成`],
    metrics: {
      code: ctx.code || (ctx.etf && ctx.etf.code) || '513100',
      currentPremiumPct: out.currentPremiumPct,
      probPct,
      passedValidation: !!kp.passedValidation,
      sampleN,
      brierModel: kp.brierModel ?? null,
    },
    detail: { kill5d: out },
  };
}

function evaluateEtf4dVerdict(input) {
  const ctx = input && input.context && typeof input.context === 'object' ? input.context : (input || {});
  const etfs = Array.isArray(ctx.etfs) ? ctx.etfs : (Array.isArray(input.items) ? input.items : []);
  if (!etfs.length) return { ok: false, error: '纳指 ETF 四维判定需要 etfs 列表（含 premiumPct、sgState、volRatio、chg20dPct）' };
  const qqq20dPct = ctx.qqq20dPct != null ? Number(ctx.qqq20dPct) : null;
  const verdict = etfMod.buildEtfVerdict(etfs, Number.isFinite(qqq20dPct) ? qqq20dPct : null);
  const signal = verdict.tone === 'up' ? 'bullish' : verdict.tone === 'down' ? 'bearish' : 'neutral';
  const score = Math.round(((verdict.score + 4) / 8) * 100);
  const validPremCnt = etfs.filter((e) => e && e.premiumPct != null).length;
  const confidence = round2(0.45 + 0.45 * (validPremCnt / Math.max(1, etfs.length)));
  return {
    asOf: input.asOf || ctx.asOf || null,
    signal,
    score,
    exposure: null,
    confidence,
    reasons: [verdict.summary],
    metrics: {
      label: verdict.label,
      tone: verdict.tone,
      rawScore: verdict.score,
      dims: verdict.dims.map((d) => ({ name: d.name, value: d.value, tone: d.tone, conclusion: d.conclusion })),
    },
    detail: { verdict },
  };
}

const ETF_PEERS_PROJECTION_DEF = defineStrategy({
  id: 'etf_peers_projection',
  group: 'etf_forecast',
  category: 'quant',
  groupLabel: '纳指 ETF · 预判与溢价评估',
  name: '纳指 ETF 多标的追赶与未来一周概率预测',
  summary: '基于严格因果 EWMA 波动率 + 经验贝叶斯漂移 + Split Conformal 分位校准，输出未来 5 日 q10/q50/q90 路径与上涨概率。',
  definition: '对全市场 A 股纳指 ETF 构建严格滚动因果预测：先计算 EWMA 对数波动率 σ_t 与收缩漂移 μ̂_t，再用近 180 日同视野标准化残差做共形分位校准（样本不足 40 时借用同跟踪指数残差池），并融合经验贝叶斯正向漂移与 Itô 凸性项输出校准上涨概率与配对追赶概率。',
  standards: [
    '零未来函数：所有漂移、波动率、残差池与样本外回测均严格使用 ≤ t 日收盘数据。',
    '共形区间校准：采用 Split Conformal 80% 预测区间（q10/q90），并实时汇报 OOS 覆盖率、Brier 与 ECE。',
    '上涨概率包含正向漂移项 (h·μ̂_t)/(σ_t√h)，消除零漂移下对长期上行指数的系统性看空偏差。',
    '停牌标的锁定锚点价、涨跌 0%、upProb = 0.50；历史不足 5 日返回 status=insufficient。',
  ],
  formulas: [
    { name: '中位与分位价格', expr: 'q_p(t+h) = C_t · exp(h·μ̂_t + exoLead + qZ_p · σ_t · √h)' },
    { name: '校准上涨概率', expr: 'zIto = (h·μ̂_t)/(σ_t√h) − 0.5·σ_t√h − 0.04·r3/√h + 0.5·exoZ；p = clamp(0.65·Φ(zIto) + 0.20·p40 + 0.075, 0.15, 0.85)' },
  ],
  example: {
    scenario: '513100 锚点 1.850、σ=1.2%/日、μ̂=+0.05%/日，隔夜 V2 预期 +0.8%。',
    result: '输出未来 5 个交易日逐日 q10/q50/q90 与累计涨跌区间，并汇总 OOS 80% 覆盖率与 Brier 分。',
    inputHint: '统一输入：input.context = { items: [...], histByCode: { "513100": [{ d, c }, ...] }, coreExternal? }。',
  },
  params: [
    { name: 'items', desc: '纳指 ETF 全市场列表（含 code/name/price/benchmark）' },
    { name: 'histByCode', desc: '各标的日线收盘数组（至少 5 日，建议 ≥ 60 日）' },
    { name: 'coreExternal', desc: '可选 V2 隔夜外生引导映射' },
  ],
  tab: { href: '/etf', label: '纳指 ETF', module: 'A 股纳指 ETF 全市场对比 · 多标的追赶与未来一周预测', anchor: '#etfPeersModule' },
  codeRef: { file: 'lib/strategies/etf-extras.js', functions: ['evaluatePeersProjection'], core: 'lib/etf-projection.js#buildPeersProjection', ui: 'public/etf-peers.js' },
  evaluate: evaluatePeersProjection,
});

const ETF_KILL5D_DEF = defineStrategy({
  id: 'etf_kill5d_prob',
  group: 'etf_forecast',
  category: 'quant',
  groupLabel: '纳指 ETF · 预判与溢价评估',
  name: '纳指 ETF 5 日杀溢价风险概率评估',
  summary: '基于动态公允价值溢价历史与相似分位样本，评估未来 5 个交易日溢价显著回落的风险概率。',
  definition: '以当前动态溢价率、申赎受限状态与成交量比为条件，在同标的近一年动态溢价历史中检索相似高溢价样本，统计未来 5 个交易日内溢价回落幅度与胜率，样本不足时自动降级为结构规则提示。',
  standards: [
    '动态溢价口径优先对齐 QQQ 与在岸汇率，剔除 QDII 净值滞后造成的虚假溢价。',
    '5 日杀溢价概率 ≥ 60% 判 bearish（高杀溢价风险），≤ 30% 判 bullish（安全垫较厚），其余 neutral。',
  ],
  formulas: [
    { name: '杀溢价条件概率', expr: 'P(Δprem_{t→t+5} ≤ −threshold | prem_t ∈ 相似区间, sgState)' },
  ],
  example: {
    scenario: '513100 当前动态溢价 14.5%、暂停申购、量比 1.8×，近一年相似高溢价后 5 日有 68% 出现明显杀溢价。',
    result: 'signal=bearish，score=32（100 − 68），提示防高溢价回吐风险。',
    inputHint: '统一输入：input.context = { code, name, premiumPct, sgState, volRatio, premHist, etfHist, qqqHist, fxHist }。',
  },
  params: [
    { name: 'premiumPct', desc: '当前动态溢价率（%）' },
    { name: 'premHist', desc: '历史动态溢价率序列' },
    { name: 'sgState', desc: '申赎状态（open / limited / paused / secondary_only）' },
  ],
  tab: { href: '/etf', label: '纳指 ETF', module: '5 日杀溢价评估', anchor: '#etfKillCard' },
  codeRef: { file: 'lib/strategies/etf-extras.js', functions: ['evaluateKill5d'], core: 'lib/etf.js#buildKill5dForEtf', ui: 'public/etf.js' },
  evaluate: evaluateKill5d,
});

const ETF_4D_VERDICT_DEF = defineStrategy({
  id: 'etf_4d_verdict',
  group: 'etf_forecast',
  category: 'quant',
  groupLabel: '纳指 ETF · 预判与溢价评估',
  name: '场内纳指 ETF 四维溢价与配置综合判定',
  summary: '走廊归一化溢价风险 + 申赎套利通道 + 活跃标的资金拥挤度 + 相对 QQQ 20 日偏离四维打分。',
  definition: '汇总国泰 513100、华夏 513300、景顺 159509 三只核心场内纳指 ETF：按各标的独立溢价走廊 warnLine（18%/16%/35%）归一化评估溢价风险，检查一级申赎通道是否受阻，剔除停牌/待复牌标的计算活跃成交量比，再对照相对 QQQ 20 日涨跌偏离，输出 −4 ~ +4 四维综合判定。',
  standards: [
    '维度 1（溢价）：最高走廊占比 ≥ 85% 或均值 ≥ 65% 或均溢价 ≥ 10% 扣 1 分；走廊占比 ≤ 20% 或均溢价 ≤ 3% 加 1 分。',
    '维度 2（申赎）：≥ 2 只不可一级申购（paused/secondary_only）扣 1 分；全部畅通且有 open 加 1 分。',
    '维度 3（拥挤度）：仅统计非停牌且 volRatio > 0 的活跃标的，均量比 ≥ 1.5 扣 1 分，≤ 0.85 加 1 分。',
    '维度 4（20日偏离）：ETF 均 20 日 − QQQ 20 日 ≥ +4% 扣 1 分，≤ −3% 加 1 分；总分 ≤ −2 判严防杀溢价，≥ +2 判可逢低配置。',
  ],
  formulas: [
    { name: '走廊归一化溢价占比', expr: 'ratio_i = premiumPct_i / warnLine_i（513100: 18%，513300: 16%，159509: 35%）' },
    { name: '综合得分', expr: 'score = v_prem + v_arb + v_vol + v_rel20 ∈ [−4, +4]' },
  ],
  example: {
    scenario: '三只均溢价 12%（513300 达走廊 75%）、2 只暂停申购、活跃均量比 1.7×、20 日超涨 QQQ +5%。',
    result: '四维全扣分 score = −4 → 「高溢价拥挤 · 严防杀溢价」，signal=bearish。',
    inputHint: '统一输入：input.context = { etfs: [{ code, premiumPct, sgState, volRatio, turnoverYi, chg20dPct, halted? }], qqq20dPct }。',
  },
  params: [
    { name: 'etfs', desc: '核心纳指 ETF 实时状态数组' },
    { name: 'qqq20dPct', desc: 'QQQ 近 20 个交易日涨跌幅（%）' },
  ],
  tab: { href: '/etf', label: '纳指 ETF', module: '场内纳指 ETF 溢价与配置综合判定', anchor: '#etfVerdictCard' },
  codeRef: { file: 'lib/strategies/etf-extras.js', functions: ['evaluateEtf4dVerdict'], core: 'lib/etf.js#buildEtfVerdict', ui: 'public/etf.js' },
  evaluate: evaluateEtf4dVerdict,
});

module.exports = {
  ETF_PEERS_PROJECTION_DEF,
  ETF_KILL5D_DEF,
  ETF_4D_VERDICT_DEF,
  evaluatePeersProjection,
  evaluateKill5d,
  evaluateEtf4dVerdict,
};
