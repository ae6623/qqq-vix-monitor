'use strict';

/** QQQ 三大稳健策略与共用仓位纪律的统一契约适配（核心在 ./qqq-top3-core.js）。 */

const core = require('./qqq-top3-core');
const { defineStrategy, asOfFromBars } = require('./contract');

const {
  ST_ATR_PERIOD, ST_MULTIPLIER, ST_LOWER_MULTIPLIER,
  MA_SHORT, MA_LONG, MA_OVERHEAT_SHORT, MA_OVERHEAT_LONG, MA_OVERSOLD_SHORT, MA_OVERSOLD_LONG,
  TURTLE_ENTRY_HIGH, TURTLE_EXIT_LOW, TURTLE_OVERHEAT_MA20, TURTLE_OVERSOLD_MA20,
  PROFIT_MIN_PCT, PROFIT_MIN_MULT, PROFIT_MA200_GUARD,
  TAKE_PROFIT_REENTRY_DISCOUNT, DEEP_OVERSOLD_MUL, COVER_MUL, FEE_RATE,
} = core;

const pctText = (v) => `${Math.round(v * 1000) / 10}%`;
const PROFIT_PCT = pctText(PROFIT_MIN_PCT);
const PROFIT_MULT = String(Number(PROFIT_MIN_MULT.toFixed(4)));
const REENTRY_PCT = `${Math.round((1 - TAKE_PROFIT_REENTRY_DISCOUNT) * 100)}%`;
const COVER_PCT = `${Math.round((1 - COVER_MUL) * 100)}%`;
const FEE_PCT = `${(FEE_RATE * 100).toFixed(2)}%`;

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
      zone: latest.zone || null,
      profitTaken: !!latest.profitTaken,
      profitPrice: latest.profitPrice != null ? latest.profitPrice : null,
      ma20: core.r2(ind.ma.ma20[lastIdx]),
      ma50: core.r2(ind.ma.ma50[lastIdx]),
      ma200: core.r2(ind.ma.ma200[lastIdx]),
      nextTrigger,
    },
    detail: { latest, nextTrigger, actionsTail: sim.actions.slice(-6) },
  };
}

const SHARED_POSITION_RULES = [
  `初始满仓 100%，永不清仓（仅 50% / 100% 两档滚动做 T），收盘确认、收盘成交，单边手续费 ${FEE_PCT}。`,
  `高位过热（信号 -1）且仓位 100%：仅当多头排列 MA20 ≥ MA50、盈利 ≥ +${PROFIT_PCT}（cost×${PROFIT_MULT}）且收盘 ≥ MA200×${PROFIT_MA200_GUARD} 时减至半仓 50% 止盈，其余情况维持当前仓位。`,
  `低位超卖（信号 +1）且仓位 50%：前次止盈价为空、或收盘 ≤ 前次止盈价×${TAKE_PROFIT_REENTRY_DISCOUNT}（回踩 ${REENTRY_PCT}）、或收盘 ≤ MA20×${DEEP_OVERSOLD_MUL} 时补至满仓 100%；否则暂不追高买回。`,
  `成本回撤补仓：收盘 ≤ 持仓成本×${COVER_MUL}（较成本 -${COVER_PCT}）且仓位 < 100% 时补至满仓 100%。`,
  '任何情况下目标仓位只在 50% 与 100% 之间切换，永不空仓。',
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
  summary: `MA20 ± ATR(${ST_ATR_PERIOD}) 波动率通道（上轨 ${ST_MULTIPLIER}×ATR / 下轨 ${ST_LOWER_MULTIPLIER}×ATR）左侧波段低买高卖，配合共用仓位纪律。`,
  definition: `基于 QQQ 日线计算 ${MA_SHORT} 日均线与 ${ST_ATR_PERIOD} 日 Wilder ATR，构造上轨 MA20 + ${ST_MULTIPLIER}×ATR、下轨 MA20 − ${ST_LOWER_MULTIPLIER}×ATR。收盘 ≥ 上轨进入过热区（-1，准备过半仓止盈），收盘 ≤ 下轨进入低吸区（+1，准备补满），区间内维持上一状态。仓位动作由共用纪律统一决定。`,
  standards: [
    '真实波幅 TR = max(H−L, |H−prevClose|, |L−prevClose|)，ATR 用 Wilder 平滑。',
    `上轨 = MA20 + ${ST_MULTIPLIER}×ATR，下轨 = MA20 − ${ST_LOWER_MULTIPLIER}×ATR。`,
    '收盘 ≥ 上轨 → 过热区（-1）；收盘 ≤ 下轨 → 低吸区（+1）；区间内延续上一状态。',
    `共用仓位：过热减半须多头排列 MA20 ≥ MA50、盈利 ≥ +${PROFIT_PCT} 且收盘 ≥ MA200×${PROFIT_MA200_GUARD}；低吸补满须回踩前次止盈价 ${REENTRY_PCT} 或 ≤ MA20×${DEEP_OVERSOLD_MUL} / 成本 -${COVER_PCT}。`,
  ],
  formulas: [
    { name: 'Wilder ATR', expr: `TR_t = max(H_t−L_t, |H_t−C_{t−1}|, |L_t−C_{t−1}|)；ATR_t = (ATR_{t−1}×${ST_ATR_PERIOD - 1} + TR_t) / ${ST_ATR_PERIOD}` },
    { name: '波动率通道', expr: `upper = MA20 + ${ST_MULTIPLIER}×ATR；lower = MA20 − ${ST_LOWER_MULTIPLIER}×ATR` },
    { name: '区域滞回', expr: 'close ≥ upper → -1（过热）；close ≤ lower → +1（低吸）；否则维持上一区域' },
    { name: '共用仓位', expr: `过热且 MA20 ≥ MA50 且盈利 ≥ +${PROFIT_PCT} 且 close ≥ MA200×${PROFIT_MA200_GUARD} → 50%；低吸且（close ≤ 前次止盈价×${TAKE_PROFIT_REENTRY_DISCOUNT} 或 close ≤ MA20×${DEEP_OVERSOLD_MUL}）→ 100%` },
  ],
  example: {
    scenario: `收盘 $690 高于上轨 $685 进入过热区；若持仓成本 $650（盈利 +6.2% ≥ +${PROFIT_PCT}）、多头排列 MA20 ≥ MA50 且 MA200×${PROFIT_MA200_GUARD} = $600，则满足止盈门控。`,
    result: '信号进入过热区并减至半仓 50% 止盈，记录 profitPrice=$690；下一触发看 upperPrice/lowerPrice 与收盘关系。',
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.positionPct / zone / nextTrigger。',
  },
  params: [
    { name: 'supertrend.atrPeriod', desc: `ATR 周期，默认 ${ST_ATR_PERIOD}` },
    { name: 'supertrend.multiplier', desc: `上轨 ATR 倍数，默认 ${ST_MULTIPLIER}` },
    { name: 'supertrend.lowerMultiplier', desc: `下轨 ATR 倍数，默认 ${ST_LOWER_MULTIPLIER}` },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runSupertrend', 'decidePosition', 'simulateStrategy', 'computeNextTriggers'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('supertrend', input),
});

const QQQ_MA5020_DEF = defineStrategy({
  id: 'qqq_ma50_20',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 50-20 均线策略',
  summary: `MA20 / MA50 乖离通道（过热 ≥ MA20×${MA_OVERHEAT_SHORT} 且 ≥ MA50×${MA_OVERHEAT_LONG}；低吸 ≤ MA20×${MA_OVERSOLD_SHORT} 或 ≤ MA50×${MA_OVERSOLD_LONG}）：正乖离过热减半、负乖离超卖补满。`,
  definition: `以 ${MA_SHORT} 日与 ${MA_LONG} 日均线的乖离率约束仓位：收盘 ≥ MA20×${MA_OVERHEAT_SHORT} 且 ≥ MA50×${MA_OVERHEAT_LONG} 进入过热区；收盘 ≤ MA20×${MA_OVERSOLD_SHORT} 或 ≤ MA50×${MA_OVERSOLD_LONG} 进入低吸区；其余维持上一状态。下一触发价用次日均线解析求解，保证展示阈值与实际信号闭合。`,
  standards: [
    `过热区：close ≥ MA20×${MA_OVERHEAT_SHORT} 且 close ≥ MA50×${MA_OVERHEAT_LONG}。`,
    `低吸区：close ≤ MA20×${MA_OVERSOLD_SHORT} 或 close ≤ MA50×${MA_OVERSOLD_LONG}。`,
    '不满足任一条件时沿用上一状态（滞回），过滤震荡反复。',
    `共用仓位纪律同上（多头排列 MA20 ≥ MA50、盈利 ≥ +${PROFIT_PCT} 且站稳 MA200×${PROFIT_MA200_GUARD} 才过热减半，回踩前次止盈价 ${REENTRY_PCT} / 深度超卖 ≤ MA20×${DEEP_OVERSOLD_MUL} / 成本 -${COVER_PCT} 才补满，永不清仓）。`,
  ],
  formulas: [
    { name: '均线', expr: `MA20_t = (1/${MA_SHORT})Σ C；MA50_t = (1/${MA_LONG})Σ C` },
    { name: '次日阈值', expr: 'nextMaBound(S, N, mult) = mult×S / (N − mult)，S 为截至当日近 N−1 日收盘和' },
    { name: '触发价', expr: `longPrice = max(nextMaBound(S20,${MA_SHORT},${MA_OVERSOLD_SHORT}), nextMaBound(S50,${MA_LONG},${MA_OVERSOLD_LONG}))；shortPrice = max(nextMaBound(S20,${MA_SHORT},${MA_OVERHEAT_SHORT}), nextMaBound(S50,${MA_LONG},${MA_OVERHEAT_LONG}))` },
  ],
  example: {
    scenario: `收盘 $700、MA20 $665、MA50 $630：700 ≥ 665×${MA_OVERHEAT_SHORT} = 682.29 且 700 ≥ 630×${MA_OVERHEAT_LONG} = 647.64。`,
    result: `进入过热区；若同时盈利 ≥ +${PROFIT_PCT}、MA20 ≥ MA50 且站稳 MA200×${PROFIT_MA200_GUARD} 则减半止盈，否则维持当前仓位；下一低吸阈值取 longPrice，下一过热阈值取 shortPrice。`,
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.nextTrigger 含 longPrice/shortPrice。',
  },
  params: [
    { name: 'ma.short', desc: `短均线，默认 ${MA_SHORT}` },
    { name: 'ma.long', desc: `长均线，默认 ${MA_LONG}` },
    { name: 'ma.overheatShort', desc: `短均线正乖离过热阈值，默认 ${MA_OVERHEAT_SHORT}` },
    { name: 'ma.overheatLong', desc: `长均线正乖离过热阈值，默认 ${MA_OVERHEAT_LONG}` },
    { name: 'ma.oversoldShort', desc: `短均线负乖离超卖阈值，默认 ${MA_OVERSOLD_SHORT}` },
    { name: 'ma.oversoldLong', desc: `长均线负乖离超卖阈值，默认 ${MA_OVERSOLD_LONG}` },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runMa5020', 'nextMaBound', 'computeNextTriggers', 'decidePosition', 'simulateStrategy'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('ma50_20', input),
});

const QQQ_TURTLE_DEF = defineStrategy({
  id: 'qqq_turtle',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 海龟突破策略',
  summary: `${TURTLE_ENTRY_HIGH} 日高 / ${TURTLE_EXIT_LOW} 日低通道 + MA20 偏离：过热减半、超卖补满，无周度检查与 ATR 止损。`,
  definition: `左侧波段版海龟通道：收盘突破前 ${TURTLE_ENTRY_HIGH} 日最高价且 ≥ MA20×${TURTLE_OVERHEAT_MA20} 进入过热区（准备过半仓止盈）；收盘跌破前 ${TURTLE_EXIT_LOW} 日最低价且 ≤ MA20×${TURTLE_OVERSOLD_MA20} 进入低吸区（准备补满）；其余维持上一状态。仓位动作由共用纪律统一决定。`,
  standards: [
    `过热区：close > 前 ${TURTLE_ENTRY_HIGH} 日最高价 且 close ≥ MA20×${TURTLE_OVERHEAT_MA20}。`,
    `低吸区：close < 前 ${TURTLE_EXIT_LOW} 日最低价 且 close ≤ MA20×${TURTLE_OVERSOLD_MA20}；同一天低吸优先于过热。`,
    '其余情况沿用上一状态（滞回）。',
    `无周度检查与 ATR 止损；减半须多头排列 MA20 ≥ MA50、盈利 ≥ +${PROFIT_PCT} 且站稳 MA200×${PROFIT_MA200_GUARD}，永不清仓。`,
  ],
  formulas: [
    { name: '通道', expr: `prior10H = max(H_{t−${TURTLE_ENTRY_HIGH}..t−1})；prior5L = min(L_{t−${TURTLE_EXIT_LOW}..t−1})` },
    { name: '过热/低吸', expr: `过热 = close > prior10H 且 close ≥ MA20×${TURTLE_OVERHEAT_MA20}；低吸 = close < prior5L 且 close ≤ MA20×${TURTLE_OVERSOLD_MA20}` },
    { name: '下一阈值', expr: `longPrice = min(exitPrice, nextMaBound(S20,${MA_SHORT},${TURTLE_OVERSOLD_MA20}))；shortPrice = max(breakoutPrice, nextMaBound(S20,${MA_SHORT},${TURTLE_OVERHEAT_MA20}))` },
  ],
  example: {
    scenario: `收盘 $695 创前 ${TURTLE_ENTRY_HIGH} 日新高（前高 $690）且 ≥ MA20×${TURTLE_OVERHEAT_MA20} = $684.74（MA20 $670），进入过热区。`,
    result: `若盈利 ≥ +${PROFIT_PCT}、MA20 ≥ MA50 且站稳 MA200×${PROFIT_MA200_GUARD} 则减半止盈，否则维持当前仓位；下一触发看 shortPrice / longPrice。`,
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.nextTrigger 含 breakoutPrice/exitPrice/longPrice/shortPrice。',
  },
  params: [
    { name: 'turtle.entryHigh', desc: `过热突破周期，默认前 ${TURTLE_ENTRY_HIGH} 日高` },
    { name: 'turtle.exitLow', desc: `低吸跌破周期，默认前 ${TURTLE_EXIT_LOW} 日低` },
    { name: 'turtle.overheatMa20', desc: `过热 MA20 偏离阈值，默认 ${TURTLE_OVERHEAT_MA20}` },
    { name: 'turtle.oversoldMa20', desc: `低吸 MA20 偏离阈值，默认 ${TURTLE_OVERSOLD_MA20}` },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runTurtle', 'decidePosition', 'simulateStrategy', 'computeNextTriggers'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('turtle', input),
});

const QQQ_POSITION_DEF = defineStrategy({
  id: 'qqq_position_overlay',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 三策略共用仓位纪律',
  summary: `左侧波段共用仓位状态机：永不清仓，多头排列 MA20 ≥ MA50、盈利 ≥ +${PROFIT_PCT} 且站稳 MA200×${PROFIT_MA200_GUARD} 过热减半，回踩止盈价 ${REENTRY_PCT} / 深度超卖 ≤ MA20×${DEEP_OVERSOLD_MUL} / 成本 -${COVER_PCT} 补满。`,
  definition: `三套 QQQ 策略共用同一仓位决策函数 decidePosition(kind, state, market)，把波段过热/低吸信号、多头排列 MA20 ≥ MA50、MA200 门控、MA20 乖离、持仓成本与前次止盈价统一折算为目标仓位（仅 50% / 100%，永不空仓）。`,
  standards: SHARED_POSITION_RULES,
  formulas: [
    { name: '过热止盈门控', expr: `inProfitHigh = (MA20 缺失或 MA50 缺失或 MA20 ≥ MA50) 且 (cost ≤ 0 或 close ≥ cost×${PROFIT_MULT}) 且 (MA200 缺失 或 close ≥ MA200×${PROFIT_MA200_GUARD})` },
    { name: '过热减半', expr: 'signal = -1 且 exposure > 0.5 且 inProfitHigh → target=0.5，profitTaken=true，profitPrice=close' },
    { name: '低吸补满', expr: `signal = +1 且 exposure < 1 且（profitPrice 为空 或 close ≤ profitPrice×${TAKE_PROFIT_REENTRY_DISCOUNT} 或 close ≤ MA20×${DEEP_OVERSOLD_MUL}）→ target=1，profitTaken=false` },
    { name: '成本回撤补仓', expr: `cost > 0 且 close ≤ cost×${COVER_MUL} 且 exposure < 1 → target=1，profitTaken=false` },
    { name: '永不清仓', expr: '其余情况维持当前 exposure（50% 或 100%），目标仓位不会低于 0.5' },
  ],
  example: {
    scenario: 'signal=-1、close=720、cost=650、MA20=690、MA50=680、MA200=600、exposure=1。',
    result: `盈利 +10.8% ≥ +${PROFIT_PCT}、MA20(690) ≥ MA50(680) 且 720 ≥ 600×${PROFIT_MA200_GUARD}=600 → 减至半仓 50% 止盈并记录 profitPrice=720；若 MA20 < MA50、盈利不足 +${PROFIT_PCT} 或 close 未站稳 MA200×${PROFIT_MA200_GUARD}，则维持 100%。`,
    inputHint: '统一输入：{ state: { exposure, cost, profitTaken?, profitPrice? }, market: { kind?, signal, close, ma200, ma20, ma50 } }。',
  },
  params: [
    { name: 'state.exposure', desc: '当前仓位 0.5 / 1' },
    { name: 'state.cost', desc: '持仓成本价' },
    { name: 'state.profitPrice', desc: `前次止盈价（用于 ${REENTRY_PCT} 回踩门控）` },
    { name: 'market.signal', desc: '策略信号 +1 低吸区 / -1 过热区' },
    { name: 'market.ma50', desc: '50 日均线（用于 MA20 ≥ MA50 多头排列门控）' },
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
      profitPrice: st.profitPrice != null && Number.isFinite(Number(st.profitPrice)) ? Number(st.profitPrice) : null,
    };
    const market = {
      signal: Number(m.signal) >= 0 ? 1 : -1,
      close: Number(m.close),
      ma200: m.ma200 == null ? null : Number(m.ma200),
      ma20: m.ma20 == null ? null : Number(m.ma20),
      ma50: m.ma50 == null ? null : Number(m.ma50),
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
