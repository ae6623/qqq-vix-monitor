'use strict';

/**
 * 全站策略注册表：汇总各模块策略定义、统一输入输出契约与执行入口。
 * 页面通过 GET /api/strategies 读取说明；程序/审阅通过 POST /api/strategies/evaluate 执行。
 */

const {
  CONTRACT_VERSION, INPUT_FIELDS, OUTPUT_FIELDS, SIGNAL_VALUES, CATEGORY_VALUES, describeStrategy,
} = require('./contract');

const { ETF_V2_DEF } = require('./etf-v2');
const {
  ETF_PEERS_PROJECTION_DEF, ETF_KILL5D_DEF, ETF_4D_VERDICT_DEF,
} = require('./etf-extras');
const {
  QQQ_SUPERTREND_DEF, QQQ_MA5020_DEF, QQQ_TURTLE_DEF, QQQ_POSITION_DEF,
} = require('./qqq-top3');
const {
  QUANT_RESONANCE_DEF, QUANT_SIGNALS_DEF, QUANT_FORCE2_DEF, QUANT_MCCLELLAN_DEF,
} = require('./quant-buysell');
const { STRATEGY_LAB_DEF } = require('./strategy-lab');
const { RALLY_DRIVER_DEF } = require('./rally-driver');
const { KLINE_ANALOG_QQQ_DEF } = require('./kline-analog');
const { M5_TIER_DEF } = require('./m5-tier');
const { CTA_TREND_DEF } = require('./cta-trend');
const {
  VOL_REGIME_DEF, LEADING_QQQ_DEF, CFTC_SPECULATIVE_DEF, INST_ATTITUDE_DEF,
} = require('./market-regimes');
const {
  LIQUIDITY_LENS_DEF, FED_POLICY_DEF, TREASURY_BUYBACKS_DEF,
  TREASURY_BASIS_TRADE_DEF, COMMODITIES_MACRO_DEF, LIHUO_WUXING_DEF,
} = require('./macro-rates');

const STRATEGIES = [
  ETF_V2_DEF,
  ETF_PEERS_PROJECTION_DEF,
  ETF_KILL5D_DEF,
  ETF_4D_VERDICT_DEF,
  QQQ_SUPERTREND_DEF,
  QQQ_MA5020_DEF,
  QQQ_TURTLE_DEF,
  QQQ_POSITION_DEF,
  QUANT_RESONANCE_DEF,
  QUANT_SIGNALS_DEF,
  QUANT_FORCE2_DEF,
  QUANT_MCCLELLAN_DEF,
  STRATEGY_LAB_DEF,
  RALLY_DRIVER_DEF,
  KLINE_ANALOG_QQQ_DEF,
  M5_TIER_DEF,
  CTA_TREND_DEF,
  VOL_REGIME_DEF,
  LEADING_QQQ_DEF,
  CFTC_SPECULATIVE_DEF,
  INST_ATTITUDE_DEF,
  LIQUIDITY_LENS_DEF,
  FED_POLICY_DEF,
  TREASURY_BUYBACKS_DEF,
  TREASURY_BASIS_TRADE_DEF,
  COMMODITIES_MACRO_DEF,
  LIHUO_WUXING_DEF,
];

const BY_ID = new Map();
for (const def of STRATEGIES) {
  if (BY_ID.has(def.id)) throw new Error(`策略 id 重复: ${def.id}`);
  BY_ID.set(def.id, def);
}

const GROUPS = [];
for (const def of STRATEGIES) {
  let g = GROUPS.find((x) => x.id === def.group);
  if (!g) {
    g = { id: def.group, label: def.groupLabel, strategies: [] };
    GROUPS.push(g);
  }
  g.strategies.push(def.id);
}

const TABS = [];
for (const def of STRATEGIES) {
  const key = def.tab.href;
  if (!TABS.some((t) => t.href === key)) {
    TABS.push({ href: def.tab.href, label: def.tab.label, themeAnchors: {} });
  }
  const tab = TABS.find((t) => t.href === key);
  if (def.tab.themeAnchor) tab.themeAnchors[def.tab.anchor] = def.tab.themeAnchor;
}

function listStrategyDocs() {
  return STRATEGIES.map(describeStrategy);
}

function getStrategyDoc(id) {
  const def = BY_ID.get(String(id || ''));
  return def ? describeStrategy(def) : null;
}

function getStrategy(id) {
  return BY_ID.get(String(id || '')) || null;
}

function evaluateStrategy(id, input) {
  const def = getStrategy(id);
  if (!def) {
    const err = new Error(`未知策略: ${id}`);
    err.code = 'STRATEGY_NOT_FOUND';
    throw err;
  }
  return def.evaluate(input);
}

function buildCatalog() {
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    contract: {
      version: CONTRACT_VERSION,
      inputFields: INPUT_FIELDS,
      outputFields: OUTPUT_FIELDS,
      signals: SIGNAL_VALUES,
      categories: CATEGORY_VALUES,
      note: '统一输入字段按策略所需可选传入；复杂模块入参可放在 context 中透传。输出固定为统一信封，未使用的数值字段为 null；category 区分 quant（量化信号）、macro（宏观环境）、thematic（主题参考）。',
    },
    groups: GROUPS.map((g) => ({ id: g.id, label: g.label, strategies: g.strategies.slice() })),
    tabs: TABS,
    count: STRATEGIES.length,
    strategies: listStrategyDocs(),
  };
}

module.exports = {
  CONTRACT_VERSION,
  STRATEGIES,
  GROUPS,
  TABS,
  listStrategyDocs,
  getStrategyDoc,
  getStrategy,
  evaluateStrategy,
  buildCatalog,
};
