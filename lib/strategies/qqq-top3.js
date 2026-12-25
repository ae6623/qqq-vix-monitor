'use strict';

/** QQQ 三大稳健策略与共用仓位纪律的统一契约适配（核心在 ./qqq-top3-core.js）。 */

const core = require('./qqq-top3-core');
const { defineStrategy, asOfFromBars } = require('./contract');

const {
  ST_MULTIPLIER, ST_LOWER_MULTIPLIER, MA_SHORT, MA_LONG, MA_FAST,
  RSI_PERIOD, BOLL_RSI_HIGH, BOLL_RSI_LOW,
  KDJ_PERIOD, KDJ_HIGH, KDJ_LOW, KDJ_RSI_HIGH, KDJ_RSI_LOW,
  POS_PERIOD, POS_HIGH, POS_LOW,
  MIN_EXPOSURE, MAX_EXPOSURE, STEP_EXPOSURE, INITIAL_EXPOSURE,
  SAME_DIR_COOLDOWN, ANY_DIR_COOLDOWN, FEE_RATE,
} = core;

const pctText = (v) => `${Math.round(v * 1000) / 10}%`;
const INIT_PCT = pctText(INITIAL_EXPOSURE);
const MIN_PCT = Math.round(MIN_EXPOSURE * 100);
const MAX_PCT = Math.round(MAX_EXPOSURE * 100);
const STEP_PCT = Math.round(STEP_EXPOSURE * 100);
const POS_HIGH_PCT = Math.round(POS_HIGH * 100);
const POS_LOW_PCT = Math.round(POS_LOW * 100);
const FEE_PCT = `${(FEE_RATE * 100).toFixed(2)}%`;
const STAIR_STEPS = [];
for (let p = MIN_PCT; p <= MAX_PCT; p += STEP_PCT) STAIR_STEPS.push(p);
const STAIR_PCT_TEXT = STAIR_STEPS.map((p) => `${p}%`).join(' / ');
const MA_FAST_TEXT = `MA${MA_FAST}`;
const MA_SHORT_TEXT = `MA${MA_SHORT}`;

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
  `四档阶梯波段仓位：初始 ${INIT_PCT}，仅在 ${STAIR_PCT_TEXT} 四档间滚动（永不清仓），收盘确认、收盘成交，单边手续费 ${FEE_PCT}。`,
  `高位过热后出现见顶拐头（信号 -1）且收盘 ≥ ${MA_SHORT_TEXT}，且仓位 > ${MIN_PCT}% 时步减 ${STEP_PCT}% 锁利（同向冷却 ${SAME_DIR_COOLDOWN} 日、反向冷却 ${ANY_DIR_COOLDOWN} 日）。`,
  `低位超卖后出现止跌拐头（信号 +1）且收盘 ≤ ${MA_SHORT_TEXT}×1.01，且仓位 < ${MAX_PCT}% 时步加 ${STEP_PCT}% 低吸（同向冷却 ${SAME_DIR_COOLDOWN} 日、反向冷却 ${ANY_DIR_COOLDOWN} 日）。`,
  `底仓 ${MIN_PCT}% 永不清仓，满仓 ${MAX_PCT}% 后等待高位拐头分批止盈；任何情况下目标仓位只取 ${STAIR_PCT_TEXT}。`,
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
  summary: `BOLL+RSI 四档阶梯波段：${MA_SHORT_TEXT} ± 标准差通道（上轨 ${ST_MULTIPLIER}σ / 下轨 ${ST_LOWER_MULTIPLIER}σ），近 5 日触及上轨或 RSI(${RSI_PERIOD}) ≥ ${BOLL_RSI_HIGH} 后跌破 ${MA_FAST_TEXT} 收阴 → 减仓 ${STEP_PCT}%；触及下轨或 RSI ≤ ${BOLL_RSI_LOW} 后站上 ${MA_FAST_TEXT} 收阳 → 加仓 ${STEP_PCT}%，${MIN_PCT}%–${MAX_PCT}% 永不清仓。`,
  definition: `基于 QQQ 日线计算 ${MA_SHORT} 日均线、${MA_SHORT} 日收盘标准差 σ（布林通道）与 ${RSI_PERIOD} 日 Wilder RSI，构造上轨 ${MA_SHORT_TEXT} + ${ST_MULTIPLIER}σ、下轨 ${MA_SHORT_TEXT} − ${ST_LOWER_MULTIPLIER}σ。近 5 日出现触及上轨或 RSI ≥ ${BOLL_RSI_HIGH} 的过热背景后，当日跌破 ${MA_FAST_TEXT} 且收阴触发见顶拐头（-1，步减 ${STEP_PCT}%）；近 5 日出现触及下轨或 RSI ≤ ${BOLL_RSI_LOW} 的超卖背景后，当日站上 ${MA_FAST_TEXT} 且收阳触发止跌拐头（+1，步加 ${STEP_PCT}%）。仓位在 ${STAIR_PCT_TEXT} 四档阶梯滚动，由共用纪律统一决定。`,
  standards: [
    `布林标准差通道：σ = ${MA_SHORT} 日收盘标准差，上轨 = ${MA_SHORT_TEXT} + ${ST_MULTIPLIER}×σ，下轨 = ${MA_SHORT_TEXT} − ${ST_LOWER_MULTIPLIER}×σ。`,
    `过热拐头：近 5 日收盘曾 ≥ 上轨或 RSI(${RSI_PERIOD}) ≥ ${BOLL_RSI_HIGH}，当日收盘跌破 ${MA_FAST_TEXT} 且收阴 → 信号 -1。`,
    `低吸拐头：近 5 日收盘曾 ≤ 下轨或 RSI ≤ ${BOLL_RSI_LOW}，当日收盘站上 ${MA_FAST_TEXT} 且收阳 → 信号 +1。`,
    `共用四档纪律：${STAIR_PCT_TEXT} 永不清仓，高位拐头且收盘 ≥ ${MA_SHORT_TEXT} 步减 ${STEP_PCT}%，低位止跌且收盘 ≤ ${MA_SHORT_TEXT}×1.01 步加 ${STEP_PCT}%，同向冷却 ${SAME_DIR_COOLDOWN} 日 / 反向冷却 ${ANY_DIR_COOLDOWN} 日。`,
  ],
  formulas: [
    { name: '布林通道', expr: `σ_t = STD(${MA_SHORT})；upper = ${MA_SHORT_TEXT} + ${ST_MULTIPLIER}×σ；lower = ${MA_SHORT_TEXT} − ${ST_LOWER_MULTIPLIER}×σ` },
    { name: 'RSI 背景', expr: `RSI_t = Wilder(${RSI_PERIOD})；过热 ≥ ${BOLL_RSI_HIGH} / 超卖 ≤ ${BOLL_RSI_LOW}` },
    { name: '拐头确认', expr: `近 5 日过热且 close < ${MA_FAST_TEXT} 且 close < prevClose → -1；近 5 日超卖且 close > ${MA_FAST_TEXT} 且 close > prevClose → +1` },
    { name: '四档阶梯', expr: `target ∈ {${STAIR_PCT_TEXT}}；步长 ±${STEP_PCT}%，初始 ${INIT_PCT}%，永不清仓` },
  ],
  example: {
    scenario: `近 5 日收盘曾高于上轨或 RSI(${RSI_PERIOD}) ≥ ${BOLL_RSI_HIGH}；当日收盘回落至 ${MA_FAST_TEXT} 下方并收阴（如 close 690、prevClose 695、${MA_FAST_TEXT} 696），触发 -1。`,
    result: `若当前仓位 ${INIT_PCT} 且收盘 690 ≥ ${MA_SHORT_TEXT}（假设 670），步减 ${STEP_PCT}% 至 ${pctText(INITIAL_EXPOSURE - STEP_EXPOSURE)}；若仓位已是底仓 ${MIN_PCT}% 或收盘跌破 ${MA_SHORT_TEXT}，则维持当前仓位。`,
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.positionPct / badge / zone / nextTrigger。',
  },
  params: [
    { name: 'supertrend.multiplier', desc: `上轨标准差倍数，默认 ${ST_MULTIPLIER}` },
    { name: 'supertrend.lowerMultiplier', desc: `下轨标准差倍数，默认 ${ST_LOWER_MULTIPLIER}` },
    { name: 'supertrend.rsiPeriod', desc: `RSI 周期，默认 ${RSI_PERIOD}` },
    { name: 'supertrend.rsiHigh', desc: `过热 RSI 阈值，默认 ${BOLL_RSI_HIGH}` },
    { name: 'supertrend.rsiLow', desc: `超卖 RSI 阈值，默认 ${BOLL_RSI_LOW}` },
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
  summary: `KDJ 超买超卖拐点四档阶梯波段：近 5 日 K(${KDJ_PERIOD},3) ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH} 后 K/D 死叉收阴 → 减仓 ${STEP_PCT}%；K ≤ ${KDJ_LOW} 且 RSI ≤ ${KDJ_RSI_LOW} 后 K/D 金叉收阳 → 加仓 ${STEP_PCT}%，${MIN_PCT}%–${MAX_PCT}% 永不清仓。`,
  definition: `沿用 50-20 策略名称与 MA${MA_SHORT}/MA${MA_LONG} 均线背景，v8 以 ${KDJ_PERIOD} 日随机指标 KDJ（K/D 3 日平滑）配合 ${RSI_PERIOD} 日 RSI 捕捉波段拐点：近 5 日 K ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH} 后，当日 K/D 死叉且收阴触发 -1；近 5 日 K ≤ ${KDJ_LOW} 且 RSI ≤ ${KDJ_RSI_LOW} 后，当日 K/D 金叉且收阳触发 +1。仓位在 ${STAIR_PCT_TEXT} 四档阶梯滚动，由共用纪律统一决定。`,
  standards: [
    `KDJ/Stochastic(${KDJ_PERIOD},3)：K = SMA3(rawK)，D = SMA3(K)，rawK 取 ${KDJ_PERIOD} 日高低区间收盘位置。`,
    `过热拐头：近 5 日 K(${KDJ_PERIOD},3) ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH}，当日 K/D 死叉且收阴 → 信号 -1。`,
    `低吸拐头：近 5 日 K ≤ ${KDJ_LOW} 且 RSI ≤ ${KDJ_RSI_LOW}，当日 K/D 金叉且收阳 → 信号 +1。`,
    `共用四档纪律：${STAIR_PCT_TEXT} 永不清仓，高位拐头且收盘 ≥ ${MA_SHORT_TEXT} 步减 ${STEP_PCT}%，低位止跌且收盘 ≤ ${MA_SHORT_TEXT}×1.01 步加 ${STEP_PCT}%，同向冷却 ${SAME_DIR_COOLDOWN} 日 / 反向冷却 ${ANY_DIR_COOLDOWN} 日。`,
  ],
  formulas: [
    { name: 'KDJ', expr: `rawK_t = (C_t − LL${KDJ_PERIOD}) / (HH${KDJ_PERIOD} − LL${KDJ_PERIOD})×100；K = SMA3(rawK)；D = SMA3(K)` },
    { name: 'RSI 背景', expr: `RSI_t = Wilder(${RSI_PERIOD})；高位 ≥ ${KDJ_RSI_HIGH} / 低位 ≤ ${KDJ_RSI_LOW}` },
    { name: '拐点确认', expr: `近 5 日 K ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH} 后 K/D 死叉收阴 → -1；K ≤ ${KDJ_LOW} 且 RSI ≤ ${KDJ_RSI_LOW} 后金叉收阳 → +1` },
    { name: '四档阶梯', expr: `target ∈ {${STAIR_PCT_TEXT}}；步长 ±${STEP_PCT}%，初始 ${INIT_PCT}%，永不清仓` },
  ],
  example: {
    scenario: `近 5 日 K 曾 ≥ ${KDJ_HIGH} 且 RSI ≥ ${KDJ_RSI_HIGH}；当日 K 下穿 D 形成死叉且收盘下跌（如 close 700、prevClose 703），触发 -1。`,
    result: `若当前仓位 ${INIT_PCT} 且收盘 700 ≥ ${MA_SHORT_TEXT}（假设 680），步减 ${STEP_PCT}% 至 ${pctText(INITIAL_EXPOSURE - STEP_EXPOSURE)}；若已处底仓 ${MIN_PCT}% 或收盘低于 ${MA_SHORT_TEXT}，则维持当前仓位。`,
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.positionPct / badge / nextTrigger。',
  },
  params: [
    { name: 'ma.short', desc: `短均线背景，默认 ${MA_SHORT}` },
    { name: 'ma.long', desc: `长均线背景，默认 ${MA_LONG}` },
    { name: 'kdj.period', desc: `随机指标周期，默认 ${KDJ_PERIOD}` },
    { name: 'kdj.high', desc: `K 超买阈值，默认 ${KDJ_HIGH}` },
    { name: 'kdj.low', desc: `K 超卖阈值，默认 ${KDJ_LOW}` },
    { name: 'kdj.rsiHigh', desc: `RSI 高位阈值，默认 ${KDJ_RSI_HIGH}` },
    { name: 'kdj.rsiLow', desc: `RSI 低位阈值，默认 ${KDJ_RSI_LOW}` },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['runMa5020', 'decidePosition', 'simulateStrategy', 'computeNextTriggers'], ui: 'public/qqq-top3-strategy.js' },
  sharedRules: SHARED_POSITION_RULES,
  evaluate: (input) => evalQqqStrategy('ma50_20', input),
});

const QQQ_TURTLE_DEF = defineStrategy({
  id: 'qqq_turtle',
  group: 'qqq_top3',
  groupLabel: '纳指ETF · QQQ 三大稳健策略',
  name: 'QQQ 海龟突破策略',
  summary: `${POS_PERIOD} 日极值分位反转四档阶梯波段：近 4 日 Pos20 ≥ ${POS_HIGH_PCT}% 且 RSI ≥ ${KDJ_RSI_HIGH} 后跌破前 2 日低点 → 减仓 ${STEP_PCT}%；Pos20 ≤ ${POS_LOW_PCT}% 且 RSI ≤ ${KDJ_RSI_LOW} 后站上前 2 日高点 → 加仓 ${STEP_PCT}%，${MIN_PCT}%–${MAX_PCT}% 永不清仓。`,
  definition: `左侧波段版海龟极值反转：计算 ${POS_PERIOD} 日通道位置 Pos20 = (close − LL${POS_PERIOD}) / (HH${POS_PERIOD} − LL${POS_PERIOD})。近 4 日 Pos20 ≥ ${POS_HIGH_PCT}% 且 RSI ≥ ${KDJ_RSI_HIGH} 后，当日收盘跌破前 2 日低点触发见顶拐头（-1，步减 ${STEP_PCT}%）；近 4 日 Pos20 ≤ ${POS_LOW_PCT}% 且 RSI ≤ ${KDJ_RSI_LOW} 后，当日收盘站上前 2 日高点触发止跌拐头（+1，步加 ${STEP_PCT}%）。仓位在 ${STAIR_PCT_TEXT} 四档阶梯滚动，无周度检查与 ATR 止损。`,
  standards: [
    `Pos20 = (close − ${POS_PERIOD} 日最低价) / (${POS_PERIOD} 日最高价 − ${POS_PERIOD} 日最低价)。`,
    `过热反转：近 4 日 Pos20 ≥ ${POS_HIGH_PCT}% 且 RSI ≥ ${KDJ_RSI_HIGH}，当日收盘跌破前 2 日低点 → 信号 -1。`,
    `低吸反转：近 4 日 Pos20 ≤ ${POS_LOW_PCT}% 且 RSI ≤ ${KDJ_RSI_LOW}，当日收盘站上前 2 日高点 → 信号 +1。`,
    `共用四档纪律：${STAIR_PCT_TEXT} 永不清仓，高位拐头且收盘 ≥ ${MA_SHORT_TEXT} 步减 ${STEP_PCT}%，低位止跌且收盘 ≤ ${MA_SHORT_TEXT}×1.01 步加 ${STEP_PCT}%，同向冷却 ${SAME_DIR_COOLDOWN} 日 / 反向冷却 ${ANY_DIR_COOLDOWN} 日；无周度检查与 ATR 止损。`,
  ],
  formulas: [
    { name: '通道分位', expr: `Pos20_t = (C_t − LL${POS_PERIOD}) / (HH${POS_PERIOD} − LL${POS_PERIOD})` },
    { name: '顶底背景', expr: `近 4 日 Pos20 ≥ ${POS_HIGH_PCT / 100} 且 RSI ≥ ${KDJ_RSI_HIGH}（顶） / Pos20 ≤ ${POS_LOW_PCT / 100} 且 RSI ≤ ${KDJ_RSI_LOW}（底）` },
    { name: '反转确认', expr: '顶背景且 close < min(low_{t−1}, low_{t−2}) → -1；底背景且 close > max(high_{t−1}, high_{t−2}) → +1' },
    { name: '四档阶梯', expr: `target ∈ {${STAIR_PCT_TEXT}}；步长 ±${STEP_PCT}%，初始 ${INIT_PCT}%，永不清仓` },
  ],
  example: {
    scenario: `前 4 日 Pos20 曾 ≥ ${POS_HIGH_PCT}% 且 RSI ≥ ${KDJ_RSI_HIGH}；当日收盘跌破前 2 日低点（如前 2 日低点 692、close 690），触发 -1。`,
    result: `若当前仓位 ${INIT_PCT} 且收盘 690 ≥ ${MA_SHORT_TEXT}（假设 670），步减 ${STEP_PCT}% 至 ${pctText(INITIAL_EXPOSURE - STEP_EXPOSURE)}；若已处底仓 ${MIN_PCT}% 或收盘低于 ${MA_SHORT_TEXT}，则维持当前仓位。`,
    inputHint: '统一输入：{ bars: [{ date, open, high, low, close }] }；输出 metrics.positionPct / badge / nextTrigger。',
  },
  params: [
    { name: 'turtle.posPeriod', desc: `Pos 通道周期，默认 ${POS_PERIOD} 日` },
    { name: 'turtle.posHigh', desc: `高分位阈值，默认 ${POS_HIGH}` },
    { name: 'turtle.posLow', desc: `低分位阈值，默认 ${POS_LOW}` },
    { name: 'turtle.rsiHigh', desc: `高位 RSI 阈值，默认 ${KDJ_RSI_HIGH}` },
    { name: 'turtle.rsiLow', desc: `低位 RSI 阈值，默认 ${KDJ_RSI_LOW}` },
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
  summary: `左侧波段四档阶梯仓位状态机：永不清仓，${STAIR_PCT_TEXT} 滚动；高位见顶拐头且收盘 ≥ ${MA_SHORT_TEXT} 步减 ${STEP_PCT}%，低位止跌拐头且收盘 ≤ ${MA_SHORT_TEXT}×1.01 步加 ${STEP_PCT}%，同向冷却 ${SAME_DIR_COOLDOWN} 日 / 反向冷却 ${ANY_DIR_COOLDOWN} 日。`,
  definition: `三套 QQQ 策略共用同一仓位决策函数 decidePosition(kind, state, market)，把波段拐头信号（signal/trigger）、${MA_SHORT_TEXT} 位置门控、当前阶梯仓位与冷却状态统一折算为目标仓位（仅 ${STAIR_PCT_TEXT} 四档，永不空仓）。`,
  standards: SHARED_POSITION_RULES,
  formulas: [
    { name: '高位减仓', expr: `trigger = -1 且 close ≥ ${MA_SHORT_TEXT} 且 exposure > ${MIN_EXPOSURE} 且可卖 → target = max(${MIN_EXPOSURE}, exposure − ${STEP_EXPOSURE})，action=reduce` },
    { name: '低位加仓', expr: `trigger = +1 且 close ≤ ${MA_SHORT_TEXT}×1.01 且 exposure < ${MAX_EXPOSURE} 且可买 → target = min(${MAX_EXPOSURE}, exposure + ${STEP_EXPOSURE})，action=add` },
    { name: '冷却', expr: `同向冷却 ${SAME_DIR_COOLDOWN} 日、反向冷却 ${ANY_DIR_COOLDOWN} 日；冷却中维持当前阶梯仓位` },
    { name: '底仓防护', expr: `exposure = ${MIN_EXPOSURE} 时不再减仓；exposure = ${MAX_EXPOSURE} 时不再加仓；其余 hold` },
  ],
  example: {
    scenario: `signal=-1（高位见顶拐头）、close=110、${MA_SHORT_TEXT}=105、exposure=1、可卖。`,
    result: `110 ≥ 105 且 ${INIT_PCT} > ${MIN_PCT}% → 减至阶梯 ${pctText(MAX_EXPOSURE - STEP_EXPOSURE)}，action=reduce；若 exposure=${MIN_PCT}% 或 close 跌破 ${MA_SHORT_TEXT}，则维持当前仓位。`,
    inputHint: '统一输入：{ state: { exposure, canSell?, canBuy? }, market: { kind?, signal 或 trigger, close, ma20 } }；输出 metrics.action / target / exposureBefore。',
  },
  params: [
    { name: 'state.exposure', desc: `当前阶梯仓位，取值 ${STAIR_PCT_TEXT}（小数 ${STAIR_STEPS.map((p) => p / 100).join(' / ')}）` },
    { name: 'state.canSell', desc: '同向/反向冷却是否允许减仓（默认 true）' },
    { name: 'state.canBuy', desc: '同向/反向冷却是否允许加仓（默认 true）' },
    { name: 'market.signal', desc: '策略信号 +1 止跌拐头 / -1 见顶拐头（与 trigger 等价）' },
    { name: 'market.close', desc: `当日收盘价（用于 ${MA_SHORT_TEXT} 位置门控）` },
    { name: 'market.ma20', desc: `${MA_SHORT} 日均线（减仓要求 close ≥ ${MA_SHORT_TEXT}，加仓要求 close ≤ ${MA_SHORT_TEXT}×1.01）` },
  ],
  tab: TAB_QQQ,
  codeRef: { file: 'lib/strategies/qqq-top3-core.js', functions: ['decidePosition', 'simulateStrategy'], ui: 'public/qqq-top3-strategy.js' },
  evaluate(input) {
    const st = input.state && typeof input.state === 'object' ? input.state : {};
    const m = input.market && typeof input.market === 'object' ? input.market : {};
    const kind = m.kind || 'supertrend';
    const state = {
      exposure: Number.isFinite(Number(st.exposure)) ? Number(st.exposure) : 1,
      canSell: st.canSell !== false,
      canBuy: st.canBuy !== false,
    };
    const market = {
      trigger: m.trigger != null ? Number(m.trigger) : (Number(m.signal) >= 0 ? 1 : -1),
      close: Number(m.close),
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
