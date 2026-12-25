'use strict';

/** QQQ 三大稳健策略与共用仓位纪律的统一契约适配（核心在 ./qqq-top3-core.js）。 */

const core = require('./qqq-top3-core');
const { defineStrategy, asOfFromBars } = require('./contract');

function normalizeBars(input) {
  const src = Array.isArray(input.bars) ? input.bars : [];
  return src.map((b) => {
    if (!b || typeof b !== 'object') return null;
    const date = String(b.date != null ? b.date : (b.t || '')).slice(0, 10);
    const close = Number(b.close != null ? b.close : b.c);
    const highRaw = Number(b.high != null ? b.high : b.h);
    const lowRaw = Number(b.low != null ? b.low : b.l);
    if (!date || !Number.isFinite(close) || close <= 0) return null;
    return {
      date,
      open: Number.isFinite(Number(b.open != null ? b.open : b.o)) ? Number(b.open != null ? b.open : b.o) : close,
      high: Number.isFinite(highRaw) && highRaw > 0 ? Math.max(highRaw, close) : close,
      low: Number.isFinite(lowRaw) && lowRaw > 0 ? Math.min(lowRaw, close) : close,
      close,
    };
  }).filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

function evalQqqStrategy(kind, input) {
  const bars = normalizeBars(input);
  if (bars.length < 30) return { ok: false, error: '至少需要 30 根含 date/open/high/low/close 的日线' };
  const params = input.params && typeof input.params === 'object' ? input.params : {};
  const ind = core.calcIndicators(bars);
  const sim = core.simulateStrategy(kind, bars, ind, {
    feeRate: params.feeRate,
    startDate: params.startDate || core.START_DATE,
  });
  const latest = sim.latest;
  const nextTrigger = core.computeNextTriggers(kind, bars, ind, sim);
  const lastIdx = bars.length - 1;
  const reasons = [latest.reason || '策略当前状态'];
  return {
    asOf: bars[lastIdx].date,
    signal: latest.signal === 'long' ? 'bullish' : 'bearish',
    score: latest.positionPct,
    exposure: latest.exposure,
    confidence: null,
    reasons,
    metrics: {
      close: core.r2(bars[lastIdx].close),
      positionPct: latest.positionPct,
      cost: latest.cost,
      badge: latest.badge,
      ma20: core.r2(ind.ma.ma20[lastIdx]),
      ma50: core.r2(ind.ma.ma50[lastIdx]),
      ma200: core.r2(ind.ma.ma200[lastIdx]),
      rawSignal: latest.rawSignal || latest.signal,
      nextTrigger,
    },
    detail: { latest, nextTrigger, actionsTail: sim.actions.slice(-6) },
  };
}

const SHARED_POSITION_RULES = [
  '初始满仓 100%，收盘确认、收盘成交，单边手续费 0.05%。',
  '看空且收盘低于 MA200：减至半仓 50%；但若收盘低于 MA20×0.95（短线超卖）则暂缓割肉，维持仓位。',
  '看空但收盘仍在 MA200 上方：坚决不卖；MA200 数据不足时也不减仓。',
  '成本止盈：较成本 ≥ +20% 且（趋势转弱或收盘 ≥ MA20×1.08 过热）→ 减至 50%；健康上涨不中途止盈。',
  '成本补仓：较成本 ≤ −5% 且仓位 < 100% → 补至满仓（50-20 均线止盈后须等新看多信号）。',
  '50-20 止盈后进入 5 个交易日冷却期：若未回撤至止盈价 × 0.98 以下，新看多不追高买回。',
];

const TAB_QQQ = {
  href: '/etf', label: '纳指ETF', module: '② QQQ 三大稳健策略',
  anchor: '#qqqTop3StrategyBox', themeAnchor: '#qqqTop3StrategyThemeBox',
};

const QQQ_SUPERTREND_DEF = defineStrategy({
  id: 'qqq_supertrend',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 超级趋势（Supertrend）',
  summary: 'ATR(7) 通道翻转线 + 连续 2 日确认，配合 QQQ 共用仓位纪律。',
  definition: '基于 QQQ 日线计算 7 日 Wilder ATR，构造 HL2 ± 2×ATR 上下轨；收盘突破轨道触发原始方向翻转，原始方向需连续 2 个交易日保持不变才确认，避免单日假突破。仓位动作由共用纪律统一决定。',
  standards: [
    '真实波幅 TR = max(H−L, |H−prevClose|, |L−prevClose|)，ATR(7) 用 Wilder 平滑。',
    '上轨 = (H+L)/2 + 2×ATR，下轨 = (H+L)/2 − 2×ATR；价格带随 ATR 更新并取历史极值约束。',
    '收盘突破翻转线改变 rawDir（+1 看多 / −1 看空），连续 2 日同向才写入确认方向 dir。',
    '最终多空信号 + 共用仓位规则 → 0% / 50% / 100% 仓位动作。',
  ],
  formulas: [
    { name: 'Wilder ATR', expr: 'TR_t = max(H_t−L_t, |H_t−C_{t−1}|, |L_t−C_{t−1}|)；ATR_t = (ATR_{t−1}×6 + TR_t) / 7' },
    { name: '通道线', expr: 'upper = HL2 + 2×ATR；lower = HL2 − 2×ATR；line = 当前方向对应轨道' },
    { name: '2 日确认', expr: 'rawDir 连续 2 个交易日相同 → dir = rawDir；否则保持上一确认方向' },
    { name: '共用仓位', expr: '看空且 close < MA200 → 50%（close < MA20×0.95 暂缓）；成本 ≥ +20% 且（转弱或 close ≥ MA20×1.08）→ 50%' },
  ],
  example: {
    scenario: '2026-12-18 收盘 $677.90 上穿超级趋势翻转线，rawDir 与 dir 均为 +1。',
    result: '信号为看多、共用仓位补至 100%，图表标注买入；下一触发看 supertrend.flipPrice 收盘是否跌破。',
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.positionPct / nextTrigger。',
  },
  params: [
    { name: 'atrPeriod', desc: 'ATR 周期，默认 7' },
    { name: 'multiplier', desc: '轨道 ATR 倍数，默认 2' },
    { name: 'confirmDays', desc: '方向确认天数，默认 2' },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runSupertrend', 'confirmSupertrend', 'decidePosition', 'simulateStrategy', 'computeNextTriggers'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('supertrend', input),
});

const QQQ_MA5020_DEF = defineStrategy({
  id: 'qqq_ma50_20',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 50-20 均线策略',
  summary: 'MA20 与 MA50 双均线条件判定多空，避免顶部追高与低位杀跌。',
  definition: '以 20 日与 50 日均线共同约束方向：收盘站上 MA20 且（MA20 ≥ MA50 或收盘 > MA50）判看多；收盘同时跌破 MA20 与 MA50 判看空；其余维持上一状态。下一触发价用次日均线解析求解，保证展示阈值与实际信号闭合。',
  standards: [
    '看多：close > MA20 且（MA20 ≥ MA50 或 close > MA50）。',
    '看空：close < MA20 且 close < MA50。',
    '不满足任一条件时沿用上一方向（滞回），过滤震荡反复。',
    '共用仓位纪律同上（MA200 滤网、超卖暂缓、过热/转弱止盈、5 日冷却）。',
  ],
  formulas: [
    { name: '均线', expr: 'MA20_t = (1/20)Σ C；MA50_t = (1/50)Σ C' },
    { name: '次日阈值', expr: 't20 = A/19，t50 = B/49，tAlign = (20B − 50A)/30（A/B 为截至当日近 19/49 日收盘和）' },
    { name: '触发价', expr: 'shortPrice = min(t20, t50)；longPrice = max(t20, min(tAlign, t50))' },
  ],
  example: {
    scenario: '2026-12-21 收盘 $677.99 站上 MA20 且 MA20 反转向上，满足看多条件。',
    result: '信号看多，共用仓位补至 100%；下一看空触发价取 min(t20, t50)，下一看多触发价取 max(t20, min(tAlign, t50))。',
    inputHint: '统一输入：{ bars: [{ date, close }] }；输出 metrics.nextTrigger 含 longPrice/shortPrice。',
  },
  params: [
    { name: 'ma.short', desc: '短均线，默认 20' },
    { name: 'ma.long', desc: '长均线，默认 50' },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runMa5020', 'computeNextTriggers', 'decidePosition', 'simulateStrategy'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('ma50_20', input),
});

const QQQ_TURTLE_DEF = defineStrategy({
  id: 'qqq_turtle',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 海龟突破策略',
  summary: '周度 10 日高突破入场、5 日低离场，叠加日频 2×ATR 硬止损。',
  definition: '经典海龟通道的周频检查版本：每周最后一个交易日收盘突破前 10 日高点视为看多突破，跌破前 5 日低点或触发 2×ATR 止损则离场；非周检查日若收盘跌破止损价则立即离场，避免死等周五放大回撤。',
  standards: [
    '周检查日：close > 前 10 日最高价（且未同时跌破前 5 日低点）→ 看多；close < 前 5 日最低价 → 离场。',
    '止损价 = 入场价 − 2×ATR(7)；周检查日跌破止损离场。',
    '非周检查日：若 close < 止损价，立即看空离场（日频硬止损）。',
    '看多突破且原为看空时标记 newBullish，共用仓位规则补至 100%。',
  ],
  formulas: [
    { name: '通道', expr: 'prior10H = max(H_{t−10..t−1})；prior5L = min(L_{t−5..t−1})' },
    { name: '突破/离场', expr: '看多 = close > prior10H；离场 = close < prior5L 或 close < stop' },
    { name: '止损', expr: 'stop = entryPrice − 2×ATR(7)；跌破后非周检查日也即时离场' },
    { name: '周检查日', expr: '周五或下一交易日进入新周时判定为周检查日' },
  ],
  example: {
    scenario: '周检查日收盘突破前 10 日高，入场价即为当日收盘价，止损设为 entry − 2×ATR(7)。',
    result: '信号看多并补至 100%；若随后任意交易日收盘跌破止损价，即使不是周五也立即转空离场；下一周检查日为 nextCheckDate。',
    inputHint: '统一输入：{ bars: [{ date, high, low, close }] }；输出 metrics.nextTrigger 含 breakoutPrice/exitPrice/stopPrice/nextCheckDate。',
  },
  params: [
    { name: 'entryHigh', desc: '突破周期，默认前 10 日高' },
    { name: 'exitLow', desc: '离场周期，默认前 5 日低' },
    { name: 'atrStopMult', desc: 'ATR 止损倍数，默认 2' },
    { name: 'weekly', desc: '周度检查，另叠加非周检查日日频硬止损' },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runTurtle', 'weekCheckFlags', 'nextWeeklyCheckDate', 'decidePosition', 'simulateStrategy'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('turtle', input),
});

const QQQ_POSITION_DEF = defineStrategy({
  id: 'qqq_position_overlay',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 三策略共用仓位纪律',
  summary: '趋势信号进入统一仓位状态机：MA200 滤网、超卖暂缓、过热/转弱止盈、-5% 补仓与 5 日冷却。',
  definition: '三套 QQQ 策略共用同一仓位决策函数 decidePosition(kind, state, market)，把趋势信号、MA200 位置、MA20 乖离、持仓成本与止盈冷却统一折算为目标仓位（0% / 50% / 100%）。',
  standards: SHARED_POSITION_RULES,
  formulas: [
    { name: '超卖/过热', expr: 'oversold = close < MA20×0.95；overheated = close ≥ MA20×1.08' },
    { name: '看空减仓', expr: 'signal=−1 且 close < MA200：oversold 则维持，否则减至 0.5' },
    { name: '止盈', expr: 'cost>0 且 close ≥ cost×1.2 且 exposure>0.5 且（signal=−1 或 overheated）→ 0.5 且 profitTaken=true' },
    { name: '补仓', expr: 'close ≤ cost×0.95 且 exposure<1（ma50_20 已止盈除外）→ 1；新看多且冷却期/未回撤 2% 则不追高' },
    { name: '冷却', expr: '止盈后 profitCooldown=5 个交易日；仅当 close ≤ 止盈价×0.98 才解除追高限制' },
  ],
  example: {
    scenario: 'signal=-1、close=647、MA200=665、MA20=680、持仓 100%。',
    result: 'close < MA20×0.95 = 646，超过阈值 1 美元 → 未超卖，按 MA200 下方看空减至 50%；若 close=640 则触发超卖暂缓，维持 100%。',
    inputHint: '统一输入：{ state: { exposure, cost, profitTaken, profitCooldown?, profitPrice? }, market: { kind?, signal, newBullish, close, ma200, ma20 } }。',
  },
  params: [
    { name: 'state.exposure', desc: '当前仓位 0~1' },
    { name: 'state.cost', desc: '持仓成本价' },
    { name: 'market.signal', desc: '趋势信号 +1 看多 / -1 看空' },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['decidePosition', 'simulateStrategy'], ui: 'public/qqq-top3-strategy.js' },
  evaluate(input) {
    const st = input.state && typeof input.state === 'object' ? input.state : {};
    const m = input.market && typeof input.market === 'object' ? input.market : {};
    const kind = m.kind || 'supertrend';
    const state = {
      exposure: Number.isFinite(Number(st.exposure)) ? Number(st.exposure) : 1,
      cost: Number.isFinite(Number(st.cost)) ? Number(st.cost) : 0,
      profitTaken: !!st.profitTaken,
      profitCooldown: Number.isFinite(Number(st.profitCooldown)) ? Number(st.profitCooldown) : 0,
      profitPrice: st.profitPrice != null && Number.isFinite(Number(st.profitPrice)) ? Number(st.profitPrice) : null,
    };
    const market = {
      signal: Number(m.signal) >= 0 ? 1 : -1,
      newBullish: !!m.newBullish,
      close: Number(m.close),
      ma200: m.ma200 == null ? null : Number(m.ma200),
      ma20: m.ma20 == null ? null : Number(m.ma20),
    };
    if (!Number.isFinite(market.close) || market.close <= 0) {
      return { ok: false, error: 'market.close 必须为正数' };
    }
    const out = core.decidePosition(kind, state, market);
    const signal = out.action === 'add' ? 'bullish' : out.action === 'reduce' ? 'bearish' : 'neutral';
    return {
      asOf: input.asOf || null,
      signal,
      score: Math.round(out.target * 100),
      exposure: out.target,
      confidence: null,
      reasons: [out.reason],
      metrics: { action: out.action, target: out.target, profitTaken: out.profitTaken, exposureBefore: state.exposure },
      detail: out,
    };
  },
});

module.exports = {
  QQQ_SUPERTREND_DEF,
  QQQ_MA5020_DEF,
  QQQ_TURTLE_DEF,
  QQQ_POSITION_DEF,
  normalizeBars,
  asOfFromBars,
};
