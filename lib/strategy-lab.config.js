'use strict';

/**
 * 策略与风控 · 多策略回测与实盘加减仓引擎配置（单一事实来源）。
 * 只声明规则与参数；所有回测/实盘数值由 lib/strategy-lab.js 基于真实复权日线实算。
 */

const PERIOD = {
  START_YEAR: 2011,
  START_DATE: '2011-01-01',
  END_YEAR: 2026,
  YEARS: 16,
  TRAIN_RANGE: '2021~2025',
  OOS_START: '2026-01-01',
  WARMUP_START_DATE: '2010-01-01',
  SAMPLE_YEAR_START: 2021,
};

const CACHE = {
  BARS_KEY: 'strategy-lab-bars-v1',
  SNAP_KEY: 'strategy-lab-v3',
  BARS_TTL_MS: 12 * 60 * 60 * 1000,
  SNAP_TTL_MS: 30 * 60 * 1000,
};

const UPSTREAM = {
  YAHOO_PERIOD1: 1262304000, // 2010-01-01T00:00:00Z，保证 2011 首日即具备 MA200
  YAHOO_INTERVAL: '1d',
  SYMBOLS: [
    { key: 'qqq', symbol: 'QQQ', em: '105.QQQ', stooq: 'qqq.us' },
    { key: 'spy', symbol: 'SPY', em: '107.SPY', stooq: 'spy.us' },
  ],
  MIN_BARS: 1000,
  UA: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
};

const ENGINE = {
  VOL_TARGET: 0.22,
  VOL_FLOOR: 0.10,
  VOL_FALLBACK: 0.20,
  NEAR_RSI_GAP: 5,
  NEAR_PRICE_GAP_PCT: 2.5,
  NEAR_MACD_HIST_PCT: 0.35,
  ACTION_WEIGHT_DELTA: 0.01,
};

const GROUPS = [
  { id: 'rec_nolev', label: '推荐（不加杠杆、不做空）', leveraged: false },
  { id: 'rec_lev_long', label: '推荐（仅杠杆做多、不做空）', leveraged: true, allowShort: false },
  { id: 'rec_lev', label: '推荐（放开杠杆与做空）', leveraged: true },
  { id: 'watch_lev_long', label: '观察（仅杠杆做多、不做空）', leveraged: true, allowShort: false },
  { id: 'watch_lev', label: '观察（放开杠杆与做空，样本外未通过）', leveraged: true },
  { id: 'ma_cross', label: '双均线交叉', leveraged: false },
  { id: 'ma_filter', label: '长期均线过滤', leveraged: false },
  { id: 'macd_cross', label: 'MACD 金叉死叉', leveraged: false },
  { id: 'rsi_mr', label: 'RSI 均值回归', leveraged: false },
  { id: 'bb_mr', label: '布林带回归', leveraged: false },
  { id: 'bb_breakout', label: '布林带突破', leveraged: false },
];

const pct = (v) => `${Math.round(v * 100)}%`;

function buildRules(def) {
  const p = def.params || {};
  const rules = [];
  switch (def.kind) {
    case 'rsi_mr':
      rules.push(`RSI(${p.period}) ≤ ${p.buy} 买入`);
      rules.push(`RSI(${p.period}) ≥ ${p.sell} ${p.allowShort ? '卖出 / 反手做空' : '卖出'}`);
      break;
    case 'ma_cross':
      rules.push(`MA${p.fast} 上穿 MA${p.slow} 买入`);
      rules.push(`MA${p.fast} 下穿 MA${p.slow} 卖出`);
      break;
    case 'ma_filter':
      if (p.step != null) {
        rules.push(`周收盘站上 MA${p.buyMa} 加仓 ${pct(p.step)}（最高 100%）`);
        rules.push(`周收盘跌破 MA${p.buyMa} 减仓 ${pct(p.step)}（最低 0%）`);
      } else {
        rules.push(`收盘 > MA${p.buyMa} 买入`);
        rules.push(`收盘 < MA${p.sellMa} 卖出`);
      }
      break;
    case 'macd_cross':
      rules.push(`DIF(${p.fast},${p.slow}) 上穿 DEA(${p.signal}) 买入`);
      rules.push(`DIF(${p.fast},${p.slow}) 下穿 DEA(${p.signal}) 卖出`);
      break;
    case 'bb_mr':
      rules.push(`收盘 ≤ 布林下轨(${p.period}, ${p.mult}σ) 买入`);
      rules.push(`收盘 ≥ 布林中轨(${p.period}) 卖出`);
      break;
    case 'bb_breakout':
      rules.push(`收盘 > 布林上轨(${p.period}, ${p.mult}σ)${p.filterMa ? ` 且站上 MA${p.filterMa}` : ''} 买入`);
      rules.push(`收盘 < 布林${p.exitBand === 'mid' ? '中轨' : '下轨'} 卖出${p.allowShort ? ' / 反手做空' : ''}`);
      break;
    case 'connors_rsi': {
      const rp = p.period || 2;
      rules.push(`RSI(${rp}) ≤ ${p.buy} 且收盘 > MA${p.filterMa} 买入`);
      rules.push(`收盘 > MA${p.exitMa} 卖出`);
      if (p.allowShort) rules.push(`RSI(${rp}) ≥ ${p.shortRsi} 且收盘 < MA${p.filterMa} 反手做空，收盘 < MA${p.exitMa} 平仓`);
      break;
    }
    default:
      break;
  }
  if (p.confirmDays > 1) rules.push(`信号需连续 ${p.confirmDays} 个交易日确认`);
  if (p.freq === 'weekly') rules.push('周频决策：仅周五收盘（或跨周最后交易日）调仓');
  if (def.leveraged) {
    rules.push(def.allowShort
      ? `波动率目标缩放仓位（${p.minLev * 100}% ~ ${p.maxLev * 100}%）`
      : `波动率目标缩放仓位（0% ~ ${p.maxLev * 100}%），仅做多不做空`);
  } else if (p.baseFloor != null) {
    rules.push(`MA${p.bullGuardMa || 200} 上方保留 ${pct(p.baseFloor)} 多头保护底仓`);
  }
  if (p.bullGuardMa && def.leveraged && def.allowShort) rules.push(`MA${p.bullGuardMa} 下方才允许做空，上方禁止做空`);
  return rules;
}

function buildParamsSummary(def) {
  const p = def.params || {};
  const seg = [];
  if (def.kind === 'rsi_mr') seg.push(`RSI${p.period}`, `买 ${p.buy} / 卖 ${p.sell}`);
  else if (def.kind === 'ma_cross') seg.push(`MA${p.fast}/MA${p.slow}`);
  else if (def.kind === 'ma_filter') seg.push(p.step != null ? `MA${p.buyMa} 阶梯 ${pct(p.step)}` : `MA${p.buyMa}/MA${p.sellMa}`);
  else if (def.kind === 'macd_cross') seg.push(`MACD(${p.fast},${p.slow},${p.signal})`);
  else if (def.kind === 'bb_mr') seg.push(`BOLL(${p.period},${p.mult})`);
  else if (def.kind === 'bb_breakout') seg.push(`BOLL(${p.period},${p.mult})`, p.exitBand === 'mid' ? '中轨离场' : '下轨离场');
  else if (def.kind === 'connors_rsi') seg.push(`RSI${p.period || 2}≤${p.buy}`, `MA${p.exitMa} 离场`, `MA${p.filterMa} 过滤`);
  if (p.confirmDays > 1) seg.push(`确认${p.confirmDays}日`);
  if (p.freq === 'weekly') seg.push('周频');
  if (def.leveraged) seg.push(`${p.minLev * 100}%~${p.maxLev * 100}%${def.allowShort ? '' : ' 仅做多'}`);
  else if (p.baseFloor != null) seg.push(`底仓${pct(p.baseFloor)}`);
  if (p.bullGuardMa) seg.push(`MA${p.bullGuardMa}保护`);
  return seg.join(' · ');
}

const RAW_STRATEGIES = [
  { id: 'R1', group: 'rec_nolev', name: 'RSI 均值回归 (9日)', criterion: '跑赢年数最多', kind: 'rsi_mr', recommended: true,
    params: { period: 9, buy: 35, sell: 70, baseFloor: 1, bullGuardMa: 200, freq: 'daily' } },
  { id: 'R2', group: 'rec_nolev', name: 'RSI 回调买入 · 简单版', criterion: '回调买入 · 简单版', kind: 'rsi_mr', recommended: true,
    params: { period: 14, buy: 30, sell: 70, baseFloor: 1, bullGuardMa: 200, freq: 'daily' } },
  { id: 'LL1', group: 'rec_lev_long', name: 'RSI 均值回归 · 杠杆做多版', criterion: '跑赢年数最多', kind: 'rsi_mr', leveraged: true, recommended: true,
    params: { period: 14, buy: 40, sell: 60, confirmDays: 3, allowShort: false, minLev: 0, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'LL2', group: 'rec_lev_long', name: 'RSI 均值回归 · 杠杆做多控回撤', criterion: '不输买入持有且回撤最小', kind: 'rsi_mr', leveraged: true, recommended: true,
    params: { period: 14, buy: 30, sell: 55, allowShort: false, minLev: 0, maxLev: 1.5, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'L1', group: 'rec_lev', name: 'RSI 均值回归 · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'rsi_mr', leveraged: true, recommended: true,
    params: { period: 14, buy: 40, sell: 60, confirmDays: 3, allowShort: true, minLev: -1, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'L2', group: 'rec_lev', name: 'RSI 均值回归 · 回撤最小', criterion: '不输买入持有且回撤最小', kind: 'rsi_mr', leveraged: true, recommended: true,
    params: { period: 14, buy: 30, sell: 55, allowShort: true, minLev: -0.5, maxLev: 1.5, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'OL1', group: 'watch_lev_long', name: '康纳斯 RSI(2) · 杠杆做多版', criterion: '跑赢年数最多', kind: 'connors_rsi', leveraged: true,
    params: { period: 2, buy: 10, shortRsi: 90, exitMa: 3, filterMa: 100, allowShort: false, minLev: 0, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'OL2', group: 'watch_lev_long', name: '布林带突破 · 杠杆做多版', criterion: '跑赢年数最多', kind: 'bb_breakout', leveraged: true,
    params: { period: 10, mult: 1.5, confirmDays: 3, filterMa: 200, allowShort: false, exitBand: 'lower', minLev: 0, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'O1', group: 'watch_lev', name: '康纳斯 RSI(2) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'connors_rsi', leveraged: true,
    params: { period: 2, buy: 10, shortRsi: 90, exitMa: 3, filterMa: 100, allowShort: true, minLev: -1, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'O2', group: 'watch_lev', name: '布林带突破 · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'bb_breakout', leveraged: true,
    params: { period: 10, mult: 1.5, confirmDays: 3, filterMa: 200, allowShort: true, exitBand: 'lower', minLev: -1, maxLev: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F01A', group: 'ma_cross', name: '双均线交叉 (5/40) · 平均每年领先最多', criterion: '平均每年领先最多', kind: 'ma_cross',
    params: { fast: 5, slow: 40, baseFloor: 0.8, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F01B', group: 'ma_cross', name: '双均线交叉 (5/40) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'ma_cross',
    params: { fast: 5, slow: 40, confirmDays: 3, baseFloor: 0.5, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F02A', group: 'ma_filter', name: '长期均线过滤 (50/20) · 平均每年领先最多', criterion: '平均每年领先最多', kind: 'ma_filter',
    params: { buyMa: 50, sellMa: 20, baseFloor: 0.8, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F02B', group: 'ma_filter', name: '长期均线过滤 (MA50 阶梯) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'ma_filter',
    params: { buyMa: 50, sellMa: 50, step: 0.25, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'F02C', group: 'ma_filter', name: '长期均线过滤 (50/20) · 回撤最小', criterion: '不输买入持有且回撤最小', kind: 'ma_filter',
    params: { buyMa: 50, sellMa: 20, confirmDays: 2, baseFloor: 0.8, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F03A', group: 'macd_cross', name: 'MACD 金叉死叉 (8,26,9) · 平均每年领先最多', criterion: '平均每年领先最多', kind: 'macd_cross',
    params: { fast: 8, slow: 26, signal: 9, confirmDays: 3, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F03B', group: 'macd_cross', name: 'MACD 金叉死叉 (8,21,9) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'macd_cross',
    params: { fast: 8, slow: 21, signal: 9, confirmDays: 3, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F03C', group: 'macd_cross', name: 'MACD 金叉死叉 (8,26,9) · 回撤最小', criterion: '不输买入持有且回撤最小', kind: 'macd_cross',
    params: { fast: 8, slow: 26, signal: 9, confirmDays: 3, baseFloor: 0.5, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F04A', group: 'rsi_mr', name: 'RSI 均值回归 (14日) · 平均每年领先最多', criterion: '平均每年领先最多', kind: 'rsi_mr',
    params: { period: 14, buy: 40, sell: 70, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'F04B', group: 'rsi_mr', name: 'RSI 均值回归 (14日) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'rsi_mr',
    params: { period: 14, buy: 40, sell: 60, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F04C', group: 'rsi_mr', name: 'RSI 均值回归 (14日) · 回撤最小', criterion: '不输买入持有且回撤最小', kind: 'rsi_mr',
    params: { period: 14, buy: 40, sell: 60, confirmDays: 2, bullGuardMa: 200, freq: 'daily' } },
  { id: 'F05A', group: 'bb_mr', name: '布林带回归 (30,1.5) · 平均每年领先最多', criterion: '平均每年领先最多', kind: 'bb_mr',
    params: { period: 30, mult: 1.5, baseFloor: 0.8, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'F05B', group: 'bb_mr', name: '布林带回归 (30,1.5) · 跑赢年数最多', criterion: '跑赢年数最多', kind: 'bb_mr',
    params: { period: 30, mult: 1.5, baseFloor: 0.5, bullGuardMa: 200, freq: 'weekly' } },
  { id: 'F06A', group: 'bb_breakout', name: '布林带突破 (20,2.0) · 无杠杆稳健版', criterion: '无杠杆稳健版', kind: 'bb_breakout',
    params: { period: 20, mult: 2.0, confirmDays: 2, exitBand: 'mid', baseFloor: 0.5, bullGuardMa: 200, freq: 'daily' } },
];

const STRATEGIES = RAW_STRATEGIES.map((def) => {
  const leveraged = !!def.leveraged;
  const allowShort = !!(def.params && def.params.allowShort);
  const out = {
    id: def.id,
    group: def.group,
    name: def.name,
    criterion: def.criterion,
    kind: def.kind,
    leveraged,
    allowShort,
    recommended: !!def.recommended,
    params: def.params,
  };
  out.rules = buildRules(out);
  out.paramsSummary = buildParamsSummary(out);
  return out;
});

module.exports = { PERIOD, CACHE, UPSTREAM, ENGINE, GROUPS, STRATEGIES };
