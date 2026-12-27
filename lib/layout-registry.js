'use strict';

/**
 * 全站 Tab 与模块结构化注册表（单一事实来源 + SQLite 持久化 + 内存缓存）。
 * - Tab 字段：tabId, tabCode, tabName, href, index, dataSources, modules
 * - Module 字段：moduleId, moduleCode, moduleName, tabCode, index, dataSource, aliases
 * 保存后立即写入 SQLite kv('site-layout-v1') 并刷新进程内存缓存；页面首屏通过 html-shell.js 直接注入 DB 缓存。
 */

const db = require('./db');

const KV_KEY = 'site-layout-v1';
const SCHEMA_VERSION = 1;

function mod(tabCode, moduleId, moduleCode, moduleName, api, source, aliases) {
  const out = {
    moduleId,
    moduleCode,
    moduleName,
    tabCode,
    index: 0,
    dataSource: { api: api || '', source: source || '' },
  };
  if (Array.isArray(aliases) && aliases.length) out.aliases = aliases;
  return out;
}

const DEFAULT_TABS = [
  {
    tabId: 'tab-etf',
    tabCode: 'etf',
    tabName: '纳指ETF',
    href: '/etf',
    index: 1,
    dataSources: [
      { api: '/api/etf', source: '腾讯/新浪实时行情 · 天天基金净值 · Yahoo/Stooq' },
      { api: '/api/etf/analog', source: 'SQLite market_bars · 新浪/腾讯 15m/日K' },
      { api: '/api/qqq-top3-strategy', source: 'MarketHub QQQ 复权日线' },
      { api: '/api/etf-peers', source: '全市场 A 股纳指 ETF 实时与日线' },
      { api: '/api/etf-midterm', source: 'QQQ / SPX 历史中期选举日线' },
    ],
    modules: [
      mod('etf', 'etfForecastModule', 'etf.forecast', '今日预判与实时预判历史（含 V1/V2 与相似 K 线）', '/api/etf + /api/etf/analog', '新浪/腾讯实时行情 + QQQ 夜盘 + SQLite 历史库', ['sec-forecast']),
      mod('etf', 'qqqTop3StrategyBox', 'etf.qqq_top3', 'QQQ 三大稳健策略（超级趋势 / 50-20 均线 / 海龟）', '/api/qqq-top3-strategy', 'MarketHub QQQ 复权日线', ['qqqTop3StrategyThemeBox']),
      mod('etf', 'etfMidtermBox', 'etf.midterm', '中期选举走势对比 2026 vs 2018', '/api/etf-midterm', 'QQQ / SPX 历史日线'),
      mod('etf', 'etfPeersModule', 'etf.peers', 'A 股纳指 ETF 全市场对比', '/api/etf-peers', '腾讯/新浪全市场 QDII ETF 池'),
      mod('etf', 'etfVerdictCard', 'etf.verdict', '场内纳指 ETF 溢价与配置综合判定', '/api/etf', '溢价/申赎/拥挤度/QQQ 偏离四维合成', ['sec-verdict', 'lead']),
      mod('etf', 'etfKillCard', 'etf.kill5d', '5 日杀溢价评估', '/api/etf', '动态公允价值与历史相似溢价样本', ['sec-kill5d']),
      mod('etf', 'etfAnalyticsCard', 'etf.analytics', '动态公允价值 · 传导对齐 · 收益归因', '/api/etf', '净值/汇率/期货夜盘公允价值模型', ['sec-fairvalue', 'matrix']),
      mod('etf', 'etfResearchCard', 'etf.research', '历史条件统计 · 预测评估 · 替代 ETF 对比', '/api/etf', 'SQLite 历史统计与样本外回测', ['sec-research']),
      mod('etf', 'etfCardsCard', 'etf.cards', '三只核心 ETF 实时行情', '/api/etf', '513100 国泰 / 513300 华夏 / 159509 纳指科技', ['sec-watchlist', 'watchlistBlock']),
      mod('etf', 'etfCompareSection', 'etf.compare', '三只纳指 ETF 归一化累计涨跌对比', '/api/etf', '三 ETF 与 QQQ 历史收盘序列', ['sec-charts', 'dockSection']),
      mod('etf', 'etfPremCard', 'etf.premium', '官方净值溢价（事后口径）历史走势', '/api/etf', '天天基金官方净值 + 场内收盘价'),
      mod('etf', 'etfFlowCard', 'etf.flow', '场内净申购 / 净赎回资金流对比', '/api/etf', 'QDII 份额变化与成交额估算'),
      mod('etf', 'etfVolumeCard', 'etf.volume', '场内成交拥挤度与申购 / 赎回额度状态', '/api/etf', '场内成交额 + 基金限购公告'),
    ],
  },
  {
    tabId: 'tab-m5',
    tabCode: 'm5',
    tabName: '策略与风控',
    href: '/m5',
    index: 2,
    dataSources: [
      { api: '/api/state', source: 'M5+ 五维信号引擎（QQQ/TQQQ/FRED/CBOE）' },
      { api: '/api/retreat-radar', source: '宏观利率/技术/广度/溢价/东财股吧情绪' },
      { api: '/api/chandong', source: 'MarketHub 美股周/日/30F + 相似 K 线' },
      { api: '/api/strategy-lab', source: '26 套量化策略回测引擎（16 年日线）' },
      { api: '/api/rally-driver', source: 'RSP/SPY/HYG/ARKK/XLP/VIX 五维广度' },
    ],
    modules: [
      mod('m5', 'pulse', 'm5.pulse', '市场情绪与实时波动率', '/api/vol + /api/fear-greed', 'CNN 情绪 + CBOE VIX/VVIX/VXN'),
      mod('m5', 'm5RetreatRadar', 'm5.retreat_radar', '本次反弹撤退雷达 · 多维加权撤退判定', '/api/retreat-radar', '利率/趋势/广度/ETF溢价/东财股吧情绪'),
      mod('m5', 'm5ChandongSignal', 'm5.chandong_signal', '量化 · 美股买卖点分析系统（含相似 K 线推演）', '/api/chandong + /api/kline-analog', 'MarketHub 美股多周期 + SQLite 相似 K 线'),
      mod('m5', 'm5StrategyLab', 'm5.strategy_lab', '多策略回测与实盘加减仓引擎 · QQQ / SPY', '/api/strategy-lab', '2011 年至今 QQQ/SPY 复权日线（26 套策略）'),
      mod('m5', 'm5VolAlerts', 'm5.vol_alerts', '波动率核心告警摘要', '/api/vol', 'CBOE 波动率告警与盘前风控规则'),
      mod('m5', 'm5RallyDriver', 'm5.rally_driver', '上涨驱动力拆解 · 新增买盘 vs 空头回补', '/api/rally-driver', 'RSP/SPY 广度差 + HYG + ARKK/XLP + VIX'),
      mod('m5', 'm5Hero', 'm5.hero', '收盘核对清单与五维信号灯', '/api/state', 'M5+ 技术双灯 + 宏观三灯 + 五档仓位'),
      mod('m5', 'm5Levels', 'm5.levels', '买入 / 卖出触发价与模拟账本', '/api/state', 'M5+ 触发价计算 + 模拟仓位账本'),
      mod('m5', 'm5Charts', 'm5.charts', 'QQQ 趋势与 TQQQ 波动率', '/api/state', 'MarketHub QQQ / TQQQ 历史日线'),
      mod('m5', 'm5Macro', 'm5.macro', '宏观三灯：利率 / 信用 / 实际利率', '/api/state', 'FRED 美债利率 / HY OAS / TIPS 实际利率'),
      mod('m5', 'm5Paths', 'm5.paths', '历史路径与情景推演', '/api/state', 'M5+ 历史档位切换路径'),
      mod('m5', 'm5Tiers', 'm5.tiers', '五档仓位规则与说明', '/api/state', 'M5+ 规则定义表'),
    ],
  },
  {
    tabId: 'tab-ashare',
    tabCode: 'ashare',
    tabName: 'A股监控',
    href: '/ashare',
    index: 3,
    dataSources: [
      { api: '/api/ashare', source: '腾讯/新浪 A 股宽基 ETF 实时行情与资金流' },
    ],
    modules: [
      mod('ashare', 'ashareShell', 'ashare.shell', 'A队监控 · 宽基 ETF 资金动向', '/api/ashare', '沪深300/中证500/中证1000/创业板 ETF 池'),
    ],
  },
  {
    tabId: 'tab-vol',
    tabCode: 'vol',
    tabName: '波动率与情绪',
    href: '/vol',
    index: 4,
    dataSources: [
      { api: '/api/vol', source: 'CBOE VIX/VVIX/VXN/期限结构 + Yahoo/新浪日内' },
      { api: '/api/fear-greed', source: 'CNN Fear & Greed Index' },
      { api: '/api/news', source: '金融与 AI 快讯聚合' },
    ],
    modules: [
      mod('vol', 'volVerdictCard', 'vol.verdict', '波动率综合判定', '/api/vol', 'CBOE VIX/VVIX/VXN 综合风险模型'),
      mod('vol', 'fngHero', 'vol.fear_greed', 'CNN 恐惧与贪婪指数', '/api/fear-greed', 'CNN Fear & Greed 7 因子'),
      mod('vol', 'volOverlay', 'vol.overlay', '波动率与 QQQ 叠加走势', '/api/vol', 'CBOE VIX 历史 + QQQ 日线'),
      mod('vol', 'volCards', 'vol.cards', '波动率核心指标', '/api/vol', 'VIX / VVIX / VXN / VIX9D / VIX3M / SKEW'),
      mod('vol', 'volTerm', 'vol.term', 'VIX 日内走势与期限结构', '/api/vol', 'CBOE VIX 期限结构曲线'),
      mod('vol', 'volIntraday', 'vol.intraday', 'QQQ 与 SPY 日内走势', '/api/vol', '新浪/Yahoo 美股日内分时'),
      mod('vol', 'volAlerts', 'vol.alerts', '波动率历史告警记录', '/api/vol', 'SQLite 告警流水'),
      mod('vol', 'volRules', 'vol.rules', '波动率风控规则阈值', '/api/vol', '共享宏观风控阈值表'),
      mod('vol', 'volNews', 'vol.news', '金融与 AI 市场动态', '/api/news', '财经快讯源与翻译缓存'),
    ],
  },
  {
    tabId: 'tab-leading',
    tabCode: 'leading',
    tabName: '纳指先行与结构',
    href: '/leading',
    index: 5,
    dataSources: [
      { api: '/api/leading', source: 'MarketHub 半导体(SOX/SMH)/Mag7/RSP/HYG/风格因子' },
    ],
    modules: [
      mod('leading', 'leadVerdict', 'leading.verdict', '纳指先行综合研判', '/api/leading', '多维先行指标加权评分'),
      mod('leading', 'leadSemi', 'leading.semi', '半导体先行指标', '/api/leading', 'SMH / SOXX / NVDA / AVGO 相对强弱'),
      mod('leading', 'leadMag7', 'leading.mag7', 'Mag7 权重股站位', '/api/leading', 'AAPL/MSFT/NVDA/AMZN/GOOGL/META/TSLA'),
      mod('leading', 'leadBreadth', 'leading.breadth', '市场广度与等权背离', '/api/leading', 'RSP vs SPY / QQQE vs QQQ'),
      mod('leading', 'leadStyle', 'leading.style', '风格因子轮动与信用利差', '/api/leading', 'IWF/IWD/IWM/HYG/LQD'),
    ],
  },
  {
    tabId: 'tab-flows',
    tabCode: 'flows',
    tabName: '资金流与仓位',
    href: '/flows',
    index: 6,
    dataSources: [
      { api: '/api/cta', source: 'MarketHub 跨资产动量与 CTA 系统性仓位模型' },
      { api: '/api/cftc-speculative', source: 'CFTC 官方周度 TFF + Disaggregated 持仓报告' },
    ],
    modules: [
      mod('flows', 'ctaVerdict', 'flows.cta_verdict', 'CTA 趋势与系统性仓位结论', '/api/cta', 'CTA 多周期动量与波动率目标模型'),
      mod('flows', 'ctaRegime', 'flows.cta_regime', 'CTA 政体与跨资产暴露', '/api/cta', '股/债/汇/商品跨资产 CTA 仓位'),
      mod('flows', 'ctaSignals', 'flows.cta_signals', '分品种 CTA 趋势信号明细', '/api/cta', 'MarketHub 跨资产日线'),
      mod('flows', 'cftc', 'flows.cftc_inst', 'CFTC 机构持仓与杠杆资金', '/api/cta', 'CFTC TFF 纳指/标普期货持仓'),
      mod('flows', 'cftcSpeculative', 'flows.cftc_spec', 'CFTC | 全球资产投机资金持仓', '/api/cftc-speculative', 'CFTC TFF + Disaggregated 5年分位与52周净头寸'),
    ],
  },
  {
    tabId: 'tab-liquidity',
    tabCode: 'liquidity',
    tabName: '美元流动性与利率',
    href: '/liquidity',
    index: 7,
    dataSources: [
      { api: '/api/liquidity', source: 'FRED(WALCL/TGA/RRP/SOFR/DGS10/DGS2/HY OAS) + 腾讯外汇' },
      { api: '/api/fed', source: 'FRED 利率/通胀/就业 + 美联储期货定价' },
      { api: '/api/buybacks', source: '美国财政部 TreasuryDirect 回购公告与明细' },
    ],
    modules: [
      mod('liquidity', 'liqLens', 'liquidity.lens', '美元净流动性总览', '/api/liquidity', 'FRED WALCL − TGA − RRP'),
      mod('liquidity', 'liqGlobal', 'liquidity.global', '全球央行流动性与货币供应', '/api/liquidity', 'FRED 全球 M2 与央行资产负债表'),
      mod('liquidity', 'liqCurve', 'liquidity.curve', '美债收益率曲线与期限利差', '/api/liquidity', 'FRED DGS2 / DGS10 / DGS30 / 10Y-2Y'),
      mod('liquidity', 'liqCredit', 'liquidity.credit', '信用利差与金融压力', '/api/liquidity', 'FRED BAMLH0A0HYM2 / SOFR'),
      mod('liquidity', 'liqJpy', 'liquidity.jpy', '日元套息交易风险', '/api/liquidity', '腾讯外汇 USDJPY + 美日利差'),
      mod('liquidity', 'liqCross', 'liquidity.cross', '流动性与纳指相关性对照', '/api/liquidity', '净流动性 vs QQQ 领先滞后回归'),
      mod('liquidity', 'liqFiscal', 'liquidity.fiscal', '财政发债与 TGA 抽水监控', '/api/liquidity', 'FRED WTREGEN / 财政部发债节奏'),
      mod('liquidity', 'fed', 'liquidity.fed', '美联储路径与双重使命', '/api/fed', 'FRED CPI/PCE/失业率/点阵图与期货隐含路径'),
      mod('liquidity', 'buybacks', 'liquidity.buybacks', '美债回购与长端托底', '/api/buybacks', '美国财政部美债回购操作与基差监控'),
    ],
  },
  {
    tabId: 'tab-commodities',
    tabCode: 'commodities',
    tabName: '宏观大宗定价',
    href: '/commodities',
    index: 8,
    dataSources: [
      { api: '/api/commodities', source: '新浪全球期货(CL/GC/SI/HG/HO/BZ) + Yahoo 兜底' },
    ],
    modules: [
      mod('commodities', 'commVerdict', 'commodities.verdict', '大宗商品宏观定价综合研判', '/api/commodities', '原油/黄金/白银/铜宏观通胀与衰退信号'),
      mod('commodities', 'commOverlay', 'commodities.overlay', '大宗商品与 QQQ 叠加走势', '/api/commodities', '新浪期货历史日线 + QQQ'),
      mod('commodities', 'commSpread', 'commodities.spread', '裂解价差与金铜比结构', '/api/commodities', '原油裂解价差 / 金油比 / 金铜比'),
    ],
  },
  {
    tabId: 'tab-lihuo',
    tabCode: 'lihuo',
    tabName: '九紫离火',
    href: '/lihuo',
    index: 9,
    dataSources: [
      { api: '/api/lihuo', source: '离线干支历法 + MarketHub 离火核心资产(AI/能源/算力/黄金)' },
    ],
    modules: [
      mod('lihuo', 'lhWuxing', 'lihuo.wuxing', '五行生克与今日干支', '/api/lihuo', '本地干支择日引擎'),
      mod('lihuo', 'lhVerdict', 'lihuo.verdict', '离火主题综合研判', '/api/lihuo', '离火资产强弱 + 择日参考'),
      mod('lihuo', 'lhAlmanac', 'lihuo.almanac', '今日黄历与吉时参考', '/api/lihuo', '本地农历历法'),
      mod('lihuo', 'lhMonitor', 'lihuo.monitor', '离火核心资产实时监控', '/api/lihuo', 'MarketHub 离火主题标的'),
      mod('lihuo', 'lhCompare', 'lihuo.compare', '离火资产相对强弱对比', '/api/lihuo', '历史归一化走势对比'),
    ],
  },
  {
    tabId: 'tab-factory',
    tabCode: 'factory',
    tabName: 'AI大脑',
    href: '/factory',
    index: 10,
    dataSources: [
      { api: '/api/factory/overview', source: 'L0–L4 物理数据底仓 + 26 策略车间 + 华尔街 CIO 联动' },
      { api: '/api/ai/status', source: 'AI 哨兵 0-Token 巡检 + SQLite market_facts/agent_events' },
    ],
    modules: [
      mod('factory', 'fac3dSection', 'factory.3d', '3D 生产工厂全景链路', '/api/factory/overview', 'Three.js 实时链路拓扑 + 节点健康度'),
      mod('factory', 'facBrainMapSection', 'factory.brain_map', '华尔街 CIO 跨市场联动与活体导航地图', '/api/factory/overview', '四象限政体 + 5 暗线 + 6 项微结构雷达'),
      mod('factory', 'facAlertsSection', 'factory.alerts', '指标预警归因与处置中心', '/api/ai/status', 'SQLite agent_events + 规则/LLM 归因'),
      mod('factory', 'facOpsSection', 'factory.ops', '技术链路全自动拉新与自愈中心', '/api/factory/overview', '缓存健康度 + heal_module 自动退避重试'),
      mod('factory', 'facLineageSection', 'factory.lineage', '全站动态数据血缘图', '/api/factory/lineage', 'lib/data/lineage.js 物理底仓上下游依赖'),
      mod('factory', 'facWorkflowSection', 'factory.workflow', '数据层采集 → 加工 → 策略产出工位流', '/api/factory/overview', 'L0–L4 工位执行监控'),
      mod('factory', 'facInspectorSection', 'factory.inspector', '单指标/单策略计算过程透视器', '/api/factory/overview', '实时入参/中间态/输出检视'),
      mod('factory', 'facSimSection', 'factory.sim', '双杀压测与多情景模拟器', '/api/factory/overview', '跨资产冲击传导模型'),
      mod('factory', 'facTimelineSection', 'factory.timeline', 'AI 哨兵事件流与复盘简报', '/api/ai/status', 'SQLite agent_runs + DeepSeek/规则简报'),
    ],
  },
];

// 初始化默认 1-based index
DEFAULT_TABS.forEach((tab, ti) => {
  tab.index = ti + 1;
  tab.modules.forEach((m, mi) => {
    m.index = mi + 1;
  });
});

let cachedLayout = null;

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_TABS));
}

function normalizeText(v, fallback, maxLen = 40) {
  const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  if (!s) return fallback;
  return s.slice(0, maxLen);
}

/** 将 DB 保存的自定义排序/名称安全合并到代码最新默认定义上（新增项自动追加，删除项自动忽略） */
function mergeWithDefaults(saved) {
  const defaults = cloneDefaults();
  const savedTabs = saved && Array.isArray(saved.tabs) ? saved.tabs : [];
  if (!savedTabs.length) {
    return {
      version: SCHEMA_VERSION,
      customized: false,
      updatedAt: (saved && saved.updatedAt) || null,
      tabs: defaults,
    };
  }

  const savedTabMap = new Map();
  savedTabs.forEach((st, idx) => {
    if (!st || typeof st !== 'object') return;
    const code = String(st.tabCode || '').trim();
    if (!code) return;
    savedTabMap.set(code, { ...st, _order: Number.isFinite(Number(st.index)) ? Number(st.index) : idx + 1 });
  });

  const mergedTabs = defaults.map((defTab, di) => {
    const st = savedTabMap.get(defTab.tabCode);
    const tabOrder = st ? st._order : (1000 + di);
    const tabName = st ? normalizeText(st.tabName, defTab.tabName, 24) : defTab.tabName;

    const savedMods = st && Array.isArray(st.modules) ? st.modules : [];
    const savedModMap = new Map();
    savedMods.forEach((sm, mi) => {
      if (!sm || typeof sm !== 'object') return;
      const key = String(sm.moduleId || sm.moduleCode || '').trim();
      if (!key) return;
      savedModMap.set(key, { ...sm, _order: Number.isFinite(Number(sm.index)) ? Number(sm.index) : mi + 1 });
    });

    const mergedMods = defTab.modules.map((defMod, mi) => {
      const sm = savedModMap.get(defMod.moduleId) || savedModMap.get(defMod.moduleCode);
      return {
        ...defMod,
        moduleName: sm ? normalizeText(sm.moduleName, defMod.moduleName, 60) : defMod.moduleName,
        _order: sm ? sm._order : (1000 + mi),
      };
    });
    mergedMods.sort((a, b) => a._order - b._order);
    mergedMods.forEach((m, i) => {
      m.index = i + 1;
      delete m._order;
    });

    return {
      ...defTab,
      tabName,
      modules: mergedMods,
      _order: tabOrder,
    };
  });

  mergedTabs.sort((a, b) => a._order - b._order);
  mergedTabs.forEach((t, i) => {
    t.index = i + 1;
    delete t._order;
  });

  return {
    version: SCHEMA_VERSION,
    customized: true,
    updatedAt: (saved && saved.updatedAt) || null,
    tabs: mergedTabs,
  };
}

function loadFromDb() {
  try {
    const row = db.kvGet(KV_KEY);
    return mergeWithDefaults(row && row.value ? row.value : null);
  } catch {
    return mergeWithDefaults(null);
  }
}

function getLayout({ forceDb = false } = {}) {
  if (!cachedLayout || forceDb) {
    cachedLayout = loadFromDb();
  }
  return cachedLayout;
}

function saveLayout(payload) {
  if (!payload || !Array.isArray(payload.tabs) || !payload.tabs.length) {
    throw new Error('布局数据缺少 tabs 数组');
  }
  const now = new Date().toISOString();
  const merged = mergeWithDefaults({ tabs: payload.tabs, updatedAt: now });
  const toStore = {
    version: SCHEMA_VERSION,
    updatedAt: now,
    tabs: merged.tabs.map((t) => ({
      tabId: t.tabId,
      tabCode: t.tabCode,
      tabName: t.tabName,
      index: t.index,
      modules: t.modules.map((m) => ({
        moduleId: m.moduleId,
        moduleCode: m.moduleCode,
        moduleName: m.moduleName,
        index: m.index,
      })),
    })),
  };
  db.kvSet(KV_KEY, toStore);
  // 立即刷新内存缓存，保证后续所有请求与 HTML 注入直接命中最新 DB 缓存
  cachedLayout = mergeWithDefaults(toStore);
  return cachedLayout;
}

function resetLayout() {
  const now = new Date().toISOString();
  db.kvSet(KV_KEY, { version: SCHEMA_VERSION, updatedAt: now, tabs: [] });
  cachedLayout = mergeWithDefaults({ updatedAt: now, tabs: [] });
  return cachedLayout;
}

function getInlineScript() {
  const layout = getLayout();
  const safeJson = JSON.stringify(layout).replace(/</g, '\\u003c');
  return `<script>window.__SITE_LAYOUT__=${safeJson};</script>`;
}

module.exports = {
  KV_KEY,
  SCHEMA_VERSION,
  DEFAULT_TABS,
  getLayout,
  saveLayout,
  resetLayout,
  getInlineScript,
};
