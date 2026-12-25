'use strict';

/** 量化 · 美股买卖点分析系统的统一契约适配（核心在 ../chandong-engine.js 与 ../chandong-breadth.js）。 */

const engine = require('../chandong-engine');
const breadth = require('../chandong-breadth');
const { defineStrategy } = require('./contract');

const TAB_M5 = {
  href: '/m5', label: '策略与风控', module: '量化 · 美股买卖点分析系统',
  anchor: '#m5ChandongSignal',
};

function ctxOf(input) {
  return input && input.context && typeof input.context === 'object' ? input.context : (input || {});
}

function evalQuantResonance(input) {
  const ctx = ctxOf(input);
  const daily = ctx.daily || input.bars;
  if (!Array.isArray(daily) || daily.length < 80) {
    return { ok: false, error: '三周期共振分析至少需要 80 根日线（context.daily 或 bars）' };
  }
  const analysis = engine.analyze({
    ...ctx,
    symbol: ctx.symbol || input.symbol || 'QQQ',
    daily,
    weekly: ctx.weekly || input.weeklyBars,
    min30: ctx.min30 || input.min30Bars,
    breadth: ctx.breadth,
  });
  const score = analysis.score;
  const signal = score >= 65 ? 'bullish' : score < 50 ? 'bearish' : 'neutral';
  const exposure = analysis.position ? analysis.position.maxPct / 100 : null;
  const reasons = [
    `${analysis.verdict}（综合分 ${score}）`,
    `周期共振：${analysis.resonance.label}`,
    analysis.breadthAnchor && analysis.breadthAnchor.available
      ? `大盘定锚：${analysis.breadthAnchor.label} ${analysis.breadthAnchor.value}（折扣 ${analysis.breadthAnchor.discountFactor}）`
      : '大盘定锚：未接入',
  ];
  return {
    asOf: analysis.asOf,
    signal,
    score,
    exposure,
    confidence: null,
    reasons,
    metrics: {
      verdict: analysis.verdict,
      verdictTone: analysis.verdictTone,
      resonance: analysis.resonance.label,
      resonanceKey: analysis.resonance.key,
      positionRange: analysis.position ? analysis.position.rangeLabel : null,
      scoreParts: analysis.scoreParts,
      scoreWeights: analysis.scoreWeights,
      scoreAdjust: analysis.scoreAdjust,
      breadthAnchor: analysis.breadthAnchor || null,
    },
    detail: {
      verdict: analysis.verdict,
      verdictTone: analysis.verdictTone,
      score: analysis.score,
      scoreParts: analysis.scoreParts,
      scoreWeights: analysis.scoreWeights,
      scoreAdjust: analysis.scoreAdjust,
      position: analysis.position,
      kpis: analysis.kpis,
      resonance: {
        label: analysis.resonance.label,
        short: analysis.resonance.short,
        key: analysis.resonance.key,
        has30: analysis.resonance.has30,
      },
      breadthAnchor: analysis.breadthAnchor || null,
      risk: analysis.risk,
      signalsRecent: analysis.signalsRecent,
      notes: analysis.notes,
    },
  };
}

function evalQuantSignals(input) {
  const ctx = ctxOf(input);
  const rawBars = Array.isArray(input.bars) ? input.bars : (ctx.bars || ctx.daily);
  const bars = engine.normalizeOrderedBars(rawBars);
  if (bars.length < 60) return { ok: false, error: '三阶六级买卖点至少需要 60 根日线（input.bars）' };
  const ind = engine.computeIndicators(bars);
  const signals = engine.detectSignals(bars, ind);
  const latest = signals.length ? signals[signals.length - 1] : null;
  const meta = latest ? engine.signalMeta(latest.type) : null;
  const signal = !latest ? 'neutral' : meta.side === 'buy' ? 'bullish' : 'bearish';
  return {
    asOf: bars[bars.length - 1].t,
    signal,
    score: latest ? (meta.tier === 'strong' ? 90 : meta.tier === 'confirm' ? 70 : 45) : 50,
    exposure: null,
    confidence: null,
    reasons: latest ? [latest.reason || latest.label] : ['当前窗口未触发三阶六级或预警信号'],
    metrics: {
      totalSignals: signals.length,
      latestType: latest ? latest.type : null,
      latestLabel: latest ? latest.label : null,
      latestSide: latest ? meta.side : null,
      latestTier: latest ? meta.tier : null,
      latestDate: latest ? latest.date : null,
      latestPrice: latest ? latest.price : null,
      close: Number(ind.closes[bars.length - 1].toFixed(2)),
    },
    detail: {
      latest: latest || null,
      signalsTail: signals.slice(-10),
      countsByType: signals.reduce((acc, s) => { acc[s.type] = (acc[s.type] || 0) + 1; return acc; }, {}),
    },
  };
}

function evalForce2(input) {
  const ctx = ctxOf(input);
  const points = Array.isArray(input.points) ? input.points : (Array.isArray(ctx.points) ? ctx.points : []);
  if (!points.length) return { ok: false, error: '买卖力道 2.0 需要 points: [{ d, p50, p200 }]' };
  const series = breadth.buildForce2Series(points);
  if (!series.length) return { ok: false, error: 'points 无有效 P50/P200 数值' };
  const latest = series[series.length - 1];
  const signal = latest.tone === 'up' ? 'bullish' : latest.tone === 'down' ? 'bearish' : 'neutral';
  return {
    asOf: latest.d,
    signal,
    score: latest.value,
    exposure: null,
    confidence: null,
    reasons: [latest.status],
    metrics: {
      value: latest.value,
      delta1d: latest.delta1d,
      turningDown: latest.turningDown,
      status: latest.status,
      tone: latest.tone,
      p50: latest.p50,
      p200: latest.p200,
    },
    detail: { latest, tail: series.slice(-20) },
  };
}

function evalMcClellan(input) {
  const ctx = ctxOf(input);
  const rows = Array.isArray(input.rows) ? input.rows : (Array.isArray(ctx.rows) ? ctx.rows : []);
  if (!rows.length) return { ok: false, error: 'McClellan 1.0 需要 rows: [{ d, adv, dec }] 或 [{ d, netAdvPct }]' };
  const out = breadth.calcMcClellan(rows, input.params || ctx);
  if (out.value == null) return { ok: false, error: 'rows 无有效涨跌家数或净上涨占比' };
  const signal = out.tone === 'up' ? 'bullish' : out.tone === 'down' ? 'bearish' : 'neutral';
  return {
    asOf: out.d,
    signal,
    score: out.value,
    exposure: null,
    confidence: null,
    reasons: [out.status],
    metrics: {
      value: out.value,
      delta1d: out.delta1d,
      turningDown: out.turningDown,
      status: out.status,
      tone: out.tone,
      osc: out.osc,
      netAdvPct: out.netAdvPct,
      k: out.k,
      fast: out.fast,
      slow: out.slow,
    },
    detail: { history: out.history },
  };
}

const QUANT_RESONANCE_DEF = defineStrategy({
  id: 'quant_resonance',
  group: 'quant',
  groupLabel: '策略与风控 · 量化美股买卖点',
  name: '量化三周期共振综合评分与仓位',
  summary: '周线 25 / 日线 30 / 买卖力道 25 / 30F 20 加权评分，叠加预警修正与大盘力道定锚。',
  definition: '对周线、日线、30 分钟（如有）与日线买卖力道分别打分（0–100），按 25/30/25/20 权重加权（30F 缺失时按剩余权重归一化），叠加最近 2 根日线内的预B +4 / 预S −5 修正，得到综合分与判定；再用 MA200、EMA8/21、主力红线、通道位置给出结构趋势与建议仓位。大盘买卖力道 2.0 为负且连续拐头向下时，仓位上限再乘 0.70 风控折扣。',
  standards: [
    '判定阈值：综合分 ≥ 80「强势多头 · 右侧进攻」，≥ 65「多头占优 · 回踩布防」，≥ 50「震荡分歧 · 控制仓位」，< 50「弱势防守 · 等待企稳」。',
    '结构趋势：close > 主力红线且 EMA8 > EMA21 → bull；close < 红线且 EMA8 < EMA21 → bear；其余 neutral。',
    '仓位区间：≥80 → 70%–80%；≥65 → 50%–60%；≥50 → 25%–35%；<50 → 0%–15% 防守。',
    '杠杆 ETF（TQQQ/SOXL）仓位上限乘 0.6 防损耗，且至少给 5%；非杠杆按原区间。',
    '大盘定锚：标的属于纳指/标普相关池时，取对应买卖力道 2.0；value < 0 且 turningDown=true → 仓位上限 × 0.70；value ≥ 20 且 delta1d > 0 → 提示广度多头共振。',
    '三周期共振标签：周/日/30F 同为 bull → 三周期多头共振；周 bull 日 bear → 日周背离；周/日同 bear → 空头压制；仅日 bull 且 30F 回撤/仅日 bear 且 30F 反弹分别标注。',
  ],
  formulas: [
    { name: '综合分', expr: 'raw = (weekly×25 + daily×30 + force×25 + intraday×20) / weightSum；无 30F 时 weightSum = 80' },
    { name: '预警修正', expr: 'score = clamp(round(raw + ΣwarnAdjust), 0, 100)，最近 2 根日线内 warn_buy=+4，warn_sell=−5' },
    { name: '日线评分', expr: 'close>红线 +25；距红线 >−2% +10；EMA8>EMA21 +25；close>EMA8 +15；EMA8上行 +10；通道位置 30–80 +15；底背离 +5 / 顶背离 −10' },
    { name: '买卖力道评分', expr: 'netForce>0 +35 否则 +5；bullForce>bearForce +25；net 回升 +20；底背离 +20 / 顶背离 −20；确认买卖信号 ±10' },
    { name: '大盘定锚折扣', expr: 'anchor.value < 0 且 turningDown → maxPct = baseMaxPct × 0.70，minPct = baseMinPct × 0.70' },
  ],
  example: {
    scenario: '周线 70、日线 75、力道 80、30F 65 → raw = (70×25 + 75×30 + 80×25 + 65×20) / 100 = 73.75；近 2 日无预警 → score = 74。',
    result: '判定「多头占优 · 回踩布防」，基础仓位 50%–60%；若大盘买卖力道 2.0 为 −5 且连续拐头向下，则仓位收缩为 35%–42%。',
    inputHint: '统一输入：input.context = { symbol, daily, weekly, min30, breadth }（与 /api/chandong 入参一致）；输出 score/exposure/verdict/resonance。',
  },
  params: [
    { name: 'daily', desc: '日线 K 线，至少 80 根（字段 t/o/h/l/c/v 或 date/open/high/low/close/volume）' },
    { name: 'weekly/min30', desc: '周线与 30 分钟 K 线，可为空；30F 缺失时评分按日/周/力道归一化' },
    { name: 'breadth', desc: '大盘买卖力道 2.0/1.0 快照，用于仓位折扣与共振提示' },
  ],
  tab: TAB_M5,
  codeRef: { file: 'lib/strategies/quant-buysell.js', functions: ['evalQuantResonance'], core: 'lib/chandong-engine.js#analyze', ui: 'public/chandong-signal.js' },
  evaluate: evalQuantResonance,
});

const QUANT_SIGNALS_DEF = defineStrategy({
  id: 'quant_signals',
  group: 'quant',
  groupLabel: '策略与风控 · 量化美股买卖点',
  name: '量化三阶六级买卖点（预B/预S + B1/B2/B3/S1/S2/S3）',
  summary: '基于缠论中枢、主力红线、EMA8/21、净力道与背离的一阶预警 + 三阶确认买卖点（严格因果）。',
  definition: '以 0.6×VWMA20 + 0.4×EMA34(枢轴) 构造主力红线，EMA8/21 判断短期多空，60 根对数回归通道给出通道位置，成交量加权多空力道之差为净力道；在低位/中枢下方寻找底背离/空头衰竭的 B1、回踩红线/前低的 B2、放量突破中枢回踩的 B3；高位对称给出 S1/S2/S3；同根 K 线无确认信号时评估预B/预S 一阶预警。',
  standards: [
    'B1（一买）：低位（通道位置 ≤ 28 或 close ≤ 中枢 ZD×1.01）且（底背离或净力道由 ≤0 翻正且前前根 ≤0）。',
    'B2（二买）：EMA8 > EMA21，回踩红线不破（low ≤ red×1.035、low ≥ red×0.92、close ≥ red×0.985）或回踩前 4 日低点不破，且 EMA8 拐头向上、净力道转强（net > 0 且 net > netPrev）。',
    'B3（三买）：中枢存在，close > ZG、close > 红线、EMA8 > EMA21；前 5 根曾放量（量 > 20 日均量×1.2）突破 ZG 且当根 low > ZG。',
    'S1（一卖）：高位（通道位置 ≥ 72 或 close ≥ ZG×0.99）且（顶背离或净力道由 ≥0 翻负且前前根 ≥0）。',
    'S2（二卖）：EMA8 < EMA21，反抽红线不过（high ∈ [red×0.965, red×1.08] 且 close ≤ red×1.015），EMA8 拐头向下且净力道转弱。',
    'S3（三卖）：中枢存在，close < ZD 且 close < 红线；前 6 根曾跌破 ZD 且当根 high ≤ ZD×1.01。',
    '优先级：同根 K 线按 B1→B2→B3→S1→S2→S3 顺序只取首个；同类型信号至少间隔 4 根 K 线（冷却）。',
    '预B（warn_buy）：无确认信号时，近 5 根有底背离且净力道回升 / 试探红线防守 / 通道位置 ≤22 / 净力道深度超卖（≤−20 或 ≤−2%×close）任一触发。',
    '预S（warn_sell）：无确认信号时，近 5 根有顶背离且红柱缩短 / 通道位置 ≥80 / 高于 EMA21 超 6% / 高位力道连续 3 根衰减且回到 EMA8 附近任一触发；预B 优先于预S。',
  ],
  formulas: [
    { name: '主力红线', expr: 'redLine = 0.6 × VWMA20 + 0.4 × EMA34( (H+L+C)/3 )，需至少 34 根 K 线' },
    { name: '净力道', expr: 'bullRaw_t = max(ΔC,0)×clamp(V_t/avgVol20_t, 0.2, 5)；bearRaw 对称；netForce = EMA6(bullRaw) − EMA6(bearRaw)' },
    { name: '通道位置', expr: '对最近 60 根 ln(C) 做线性回归，mid = exp(fit_end)，upper/lower = mid×exp(±1.8σ)；pos = clamp((lnC−lnlower)/(lnupper−lnlower)×100, 0, 100)' },
    { name: '顶/底背离', expr: '顶背离：close ≥ 前 15 根最高且 netForce 低于前 15 根最高净力道；底背离对称' },
  ],
  example: {
    scenario: '日线低位通道位置 20%，出现底背离且净力道由负翻正 → 触发 B1，标记「一买 (B1) · 下轨/中枢底背离」。',
    result: '输出 side=buy、tier=confirm、score=70；若仅近 5 根出现顶背离萌芽且红柱缩短，无确认信号时则输出预S（warn_sell，score=45）提示收紧止盈。',
    inputHint: '统一输入：{ bars: [{ date|t, open|o, high|h, low|l, close|c, volume|v }] }；输出 metrics.latestType / detail.signalsTail。',
  },
  params: [
    { name: 'bars', desc: '至少 60 根日线（仅使用当时及历史数据，严格因果）' },
  ],
  tab: TAB_M5,
  codeRef: { file: 'lib/strategies/quant-buysell.js', functions: ['evalQuantSignals'], core: 'lib/chandong-engine.js#detectSignals,computeIndicators', ui: 'public/chandong-signal.js' },
  evaluate: evalQuantSignals,
});

const QUANT_FORCE2_DEF = defineStrategy({
  id: 'quant_force2',
  group: 'quant',
  groupLabel: '策略与风控 · 量化美股买卖点',
  name: '大盘买卖力道 2.0（Force 2.0）',
  summary: '标普/纳指 P50 与 P200 成分广度加权成 −100 ~ +100 的力道值并分档。',
  definition: '标普/纳指买卖力道 2.0 由 50 日与 200 日均线上方成分占比加权得到，天然落在 [−100, +100]：正值越大多头广度越强，负值越小空头主导越深；用于量化买卖点系统的广度定锚。',
  standards: [
    '≥ +30：多头强势；≥ +10：偏多健康；(−10, +10)：多空拉锯；≤ −10：偏弱承压；≤ −30：深度超卖/空头主导。',
    '连续两日下降且当日继续下降（value < prev < prev2）判定 turningDown=true。',
    '正且连续拐头向下 → 量化系统仓位上限 ×0.70；≥ +20 且日环比为正 → 广度多头共振提示。',
  ],
  formulas: [
    { name: '力道 2.0', expr: 'Force2 = clamp(1.4×clamp(P50,0,100) + 0.6×clamp(P200,0,100) − 100, −100, +100)' },
    { name: '日变动 / 拐头', expr: 'delta1d = Force2_t − Force2_{t−1}；turningDown = (Force2_t < Force2_{t−1} < Force2_{t−2})' },
  ],
  example: {
    scenario: '输入 points=[{d:"2026-12-24", p50:62, p200:55}, {d:"2026-12-23", p50:58, p200:54}, {d:"2026-12-22", p50:52, p200:54}]。',
    result: '最新 Force2 = 1.4×62 + 0.6×55 − 100 = 19.8 → 「偏多健康」，delta1d 为正、非拐头向下；不触发仓位折扣。',
    inputHint: '统一输入：{ points: [{ d, p50, p200 }] }（按日期升序或自动排序）。',
  },
  params: [
    { name: 'points', desc: '按日期的 { d, p50, p200 } 序列，p50/p200 为 0~100 占比' },
  ],
  tab: TAB_M5,
  codeRef: { file: 'lib/strategies/quant-buysell.js', functions: ['evalForce2'], core: 'lib/chandong-breadth.js#buildForce2Series', ui: 'public/chandong-signal.js' },
  evaluate: evalForce2,
});

const QUANT_MCCLELLAN_DEF = defineStrategy({
  id: 'quant_mcclellan',
  group: 'quant',
  groupLabel: '策略与风控 · 量化美股买卖点',
  name: 'McClellan 1.0（全市场力道定锚）',
  summary: '净上涨占比 EMA19 − EMA39 的 1.51 倍累积，判断多头/空头累积与回补。',
  definition: '把每日涨跌家数折算为净上涨占比（AD%），计算其 EMA19 与 EMA39 之差作为振荡项，再以 k=1.51 累积成 McClellan 1.0 力道线；用于判断全市场广度累积方向。',
  standards: [
    '力度 ≥ 0 且日变动 < 0 → 多头累积走弱；力度 ≥ 0 → 多头累积。',
    '力度 < 0 且日变动 < 0 → 空头累积；力度 < 0 且日变动 ≥ 0 → 空头回补。',
  ],
  formulas: [
    { name: '净上涨占比', expr: 'AD%_t = 100 × (adv − dec) / (adv + dec)，可为 0 时返回 null' },
    { name: '振荡项', expr: 'Osc_t = EMA19(AD%)_t − EMA39(AD%)_t' },
    { name: '累积线', expr: 'Force_t = Force_{t−1} + k × Osc_t，Force_0 = 0，k 默认 1.51' },
  ],
  example: {
    scenario: 'rows 连续 5 日净上涨占比从 +20% 升至 +35%，EMA19 高于 EMA39 且差值扩大。',
    result: 'Force 值持续上升、delta1d > 0、value ≥ 0 → 状态「多头累积」，signal=bullish；输出最近 60 点 history。',
    inputHint: '统一输入：{ rows: [{ d, adv, dec }] } 或 [{ d, netAdvPct }]，可选 params { k, fast:19, slow:39 }。',
  },
  params: [
    { name: 'k', desc: '累积系数，默认 1.51' },
    { name: 'fast/slow', desc: 'EMA 周期，默认 19 / 39' },
  ],
  tab: TAB_M5,
  codeRef: { file: 'lib/strategies/quant-buysell.js', functions: ['evalMcClellan'], core: 'lib/chandong-breadth.js#calcMcClellan', ui: 'public/chandong-signal.js' },
  evaluate: evalMcClellan,
});

module.exports = {
  QUANT_RESONANCE_DEF,
  QUANT_SIGNALS_DEF,
  QUANT_FORCE2_DEF,
  QUANT_MCCLELLAN_DEF,
};
