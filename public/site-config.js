// 全站单一配置源：版本号、主题列表、Tab 导航、五风格主题页映射与页内锚点。
// 旧页（nav.js）与五风格主题页（theme-chrome.js）必须共同读取本文件，禁止各自复制常量。
(function () {
  'use strict';

  const APP_VERSION = 'v1.2.0 · 2026-12-15 · Release 1.2.0';
  const FOOTER_DISCLAIMER = '不构成任何投资建议，投资要谨慎再谨慎！';
  const FOOTER_NOTICE = '⚠️本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议';
  const THEME_KEY = '__dashboard_theme';
  const DEFAULT_THEME = 'cyberhud';

  // 纳指 ETF 实时预判历史槽位（整点 + 半点）单一来源；整点沿用旧键 '10'..'15' 兼容历史 KV
  const FORECAST_HISTORY_SLOTS = ['10', '10:30', '11', '11:30', '12', '12:30', '13', '13:30', '14', '14:30', '15'];
  const forecastSlotMinutes = (slot) => {
    const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(String(slot == null ? '' : slot).trim());
    if (!m) return -1;
    return Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  };
  const forecastSlotLabel = (slot) => {
    const mins = forecastSlotMinutes(slot);
    if (mins < 0) return String(slot == null ? '' : slot);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  };

  const THEMES = [
    { id: 'default', name: '默认暗色', hint: '原始星空布局' },
    { id: 'editorial', name: 'V1 研究年鉴', hint: '白底年报风 · 细线分栏' },
    { id: 'terminal', name: 'V2 精密终端', hint: 'Linear 哑光黑 · 数据密表' },
    { id: 'briefing', name: 'V3 私财简报', hint: '暖纸衬线 · 投行研报' },
    { id: 'tqqq', name: 'V4 TQQQ 十年', hint: '黑白强调 · 黑框硬阴影' },
    { id: 'cyberhud', name: 'V5 赛博 HUD', hint: '深空金边 · 发光面板' },
  ];

  const PACK_THEME_PATHS = {
    editorial: '/etf/editorial',
    terminal: '/etf/terminal',
    briefing: '/etf/briefing',
    tqqq: '/etf/tqqq',
    cyberhud: '/etf/cyberhud',
  };

  const TABS = [
    {
      href: '/etf', label: '纳指ETF', aliases: ['/etf.html'],
      title: '纳指 ETF', titleSub: '',
      sub: '国泰 513100 · 华夏 513300 · 景顺纳指科技 159509 · 实时溢价 / 申赎限购 / 成交拥挤度 / QQQ 叠加',
      hasQqq: true, tickerId: 'etfTicker',
    },
    {
      href: '/m5', label: '策略与风控', aliases: ['/index.html'],
      title: '策略与风控', titleSub: 'M5+ 决策总控台',
      sub: '波动率核心告警摘要 · 2 技术灯 + 3 宏观灯 + 左侧试仓 · 五档仓位 · 利润安全池',
      hasQqq: false, tickerId: 'ticker', tickerClass: 'ticker-items',
    },
    {
      href: '/ashare', label: 'A股监控', aliases: ['/ashare.html'],
      title: 'A股监控', titleSub: '',
      sub: '宽基 ETF 池成交额 · 内外盘买卖估算 · 规模加权走势 · A队资金动向',
      hasQqq: false, tickerId: 'ashareTicker', tickerClass: 'ticker-items',
    },
    {
      href: '/vol', label: '波动率与情绪', aliases: ['/vol.html'],
      title: '波动率', titleSub: '与情绪',
      sub: 'CNN 市场情绪 · VIX / VVIX / VXN · 期限结构 · QQQ 日内 · 金融与 AI 动态',
      hasQqq: false, tickerId: 'volTicker',
    },
    {
      href: '/leading', label: '纳指先行与结构', aliases: ['/leading.html'],
      title: '纳指先行', titleSub: '与结构',
      sub: '半导体先行 · Mag7 站位 · 市场广度 · 风格因子轮动 · 信用利差',
      hasQqq: true, tickerId: 'leadingTicker',
    },
    {
      href: '/flows', label: '资金流与仓位', aliases: ['/cta.html', '/institutional.html'],
      title: '资金流与仓位', titleSub: 'Positioning & Flows',
      sub: 'CTA 趋势与系统性仓位 · 跨资产/品种动量 · CFTC 机构持仓与全球资产投机资金持仓',
      hasQqq: true, tickerId: 'ctaTicker',
    },
    {
      href: '/liquidity', label: '美元流动性与利率', aliases: ['/liquidity.html', '/fed.html', '/buybacks.html'],
      title: '美元流动性', titleSub: '与利率',
      sub: '美联储路径与双重使命 · 净流动性 / SOFR / TGA / RRP · 收益率曲线 · 信贷 · 日元套息 · 美债回购',
      hasQqq: true, tickerId: 'liqTicker',
    },
    {
      href: '/commodities', label: '宏观大宗定价', aliases: ['/commodities.html'],
      title: '大宗商品', titleSub: '宏观定价',
      sub: '原油 · 黄金 · 白银 · 铜 · 裂解价差与 QQQ 相关性',
      hasQqq: true, tickerId: 'commTicker',
    },
    {
      href: '/lihuo', label: '九紫离火', aliases: ['/lihuo.html'],
      title: '九紫离火', titleSub: '特色主题监控',
      sub: '下元九运离卦 ☲ · 坎水命格水火既济择日 · 今日农历干支与黄道吉时 · 离火核心资产强弱',
      hasQqq: true, tickerId: 'lihuoTicker',
    },
    {
      href: '/factory', label: 'AI大脑', aliases: ['/factory.html'],
      title: 'AI大脑', titleSub: '全链路决策中枢',
      sub: '3D 生产工厂链路 · 数据底仓定义/采集/存储 · 26 策略车间 · 0-Token 哨兵与大脑决策流转',
      hasQqq: false, tickerId: 'factoryTicker',
    },
  ];

  // 非 Tab 辅助页（底部入口或独立文档页）：供 nav.js 读取标题与顶栏能力，不进入顶部主导航
  const AUX_PAGES = {
    '/api': {
      href: '/api',
      label: '组件库',
      title: '组件库', titleSub: '与文档',
      sub: '共享组件清单 · 组件规范 · 调用说明 · 真实截图示例',
      hasQqq: false,
      showLive: false,
      showRefresh: false,
      showSettings: true,
      tickerId: 'apiTicker',
      tickerClass: 'api-ticker',
      tickerMarquee: false,
    },
  };

  const PACKS = {
    v1: {
      theme: 'editorial',
      name: 'V1 研究年鉴',
      subs: [
        ['综合判定', '#sec-verdict', 'check'],
        ['三标的溢价', '#sec-watchlist', 'eye'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['QQQ三策略', '#qqqTop3StrategyThemeBox', 'trend'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['5 日杀溢价', '#sec-kill5d', 'shield'],
        ['公允价值', '#sec-fairvalue', 'scales'],
        ['历史走势', '#sec-charts', 'chart'],
        ['因子与切换', '#sec-research', 'sliders'],
      ],
      fold: { host: '.main-wrap', skip: ['sec-forecast'] },
    },
    v2: {
      theme: 'terminal',
      name: 'V2 精密终端',
      subs: [
        ['今日预判', '#etfForecastModule', 'target'],
        ['QQQ三策略', '#qqqTop3StrategyThemeBox', 'trend'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['行情总览', '#watchlistBlock', 'gauge'],
        ['单标的诊断', '#inspectorSection', 'magnifier'],
        ['曲线与回测', '#dockSection', 'chart'],
      ],
      fold: { host: 'main.desk' },
    },
    v3: {
      theme: 'briefing',
      name: 'V3 私财简报',
      subs: [
        ['今日预判', '#etfForecastModule', 'target'],
        ['QQQ三策略', '#qqqTop3StrategyThemeBox', 'trend'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['晨会结论', '#lead', 'sun'],
        ['决策矩阵', '#matrix', 'grid'],
        ['深度拆解', '#deep', 'layers'],
        ['历史曲线', '#charts', 'chart'],
        ['因子附录', '#appendix', 'book'],
      ],
      fold: { host: 'main.page' },
    },
    v4: {
      theme: 'tqqq',
      name: 'V4 TQQQ 十年',
      subs: [
        ['现在', '#sec-now', 'bolt'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['QQQ三策略', '#qqqTop3StrategyThemeBox', 'trend'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['杀溢价评估', '#sec-deep', 'shield'],
        ['历史曲线', '#sec-charts', 'chart'],
        ['规则与因子', '#sec-rules', 'sliders'],
      ],
      fold: { host: 'main.wrap' },
    },
    v5: {
      theme: 'cyberhud',
      name: 'V5 赛博 HUD',
      subs: [
        ['策略总览', '#sec-hud', 'home'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['QQQ三策略', '#qqqTop3StrategyThemeBox', 'trend'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['综合判定', '#sec-verdict', 'check'],
        ['杀溢价', '#sec-kill5d', 'shield'],
        ['公允价值', '#sec-fairvalue', 'scales'],
        ['历史曲线', '#sec-charts', 'chart'],
        ['因子切换', '#sec-research', 'sliders'],
      ],
      fold: { host: 'main.shell', skip: ['sec-forecast'] },
    },
  };

  // 旧页（非五风格主题页）的页内锚点：键与 TABS.href 对应，由 nav.js 交给共享 PageRail 组件挂载。
  const RAILS = {
    '/etf': [
      ['今日预判', '#etfForecastModule', 'target'],
      ['QQQ三策略', '#qqqTop3StrategyBox', 'trend'],
      ['全市场对比', '#etfPeersModule', 'table'],
      ['综合判定', '#etfVerdictCard', 'check'],
      ['杀溢价评估', '#etfKillCard', 'shield'],
      ['公允价值', '#etfAnalyticsCard', 'scales'],
      ['研究回测', '#etfResearchCard', 'flask'],
      ['核心标的', '#etfCardsGrid', 'layers'],
      ['历史曲线', '#etfCompareSection', 'chart'],
    ],
    '/vol': [
      ['风险状态', '#volVerdictCard', 'pulse'],
      ['情绪指数', '#fngHero', 'gauge'],
      ['叠加走势', '#volOverlay', 'chart'],
      ['期限结构', '#volTerm', 'layers'],
      ['日内走势', '#volIntraday', 'clock'],
      ['触发告警', '#volAlerts', 'bell'],
      ['告警规则', '#volRules', 'sliders'],
      ['金融动态', '#volNews', 'news'],
    ],
    '/m5': [
      ['市场脉搏', '#pulse', 'pulse'],
      ['量化买卖点', '#m5ChandongSignal', 'bolt'],
      ['撤退雷达', '#m5RetreatRadar', 'check'],
      ['策略回测', '#m5StrategyLab', 'scales'],
      ['波动率告警', '#m5VolAlerts', 'bell'],
      ['上涨动能', '#m5RallyDriver', 'trend'],
      ['当前策略', '#m5Hero', 'compass'],
      ['触发与安全池', '#m5Levels', 'shield'],
      ['价格与波动', '#m5Charts', 'chart'],
      ['宏观变化', '#m5Macro', 'globe'],
      ['回补路径', '#m5Paths', 'route'],
      ['仓位映射', '#m5Tiers', 'pie'],
    ],
    '/leading': [
      ['综合预判', '#leadVerdict', 'check'],
      ['半导体先锋', '#leadSemi', 'chip'],
      ['Mag7 站位', '#leadMag7', 'star'],
      ['广度先行', '#leadBreadth', 'bars'],
      ['风格因子', '#leadStyle', 'sliders'],
    ],
    '/flows': [
      ['趋势判断', '#ctaVerdict', 'trend'],
      ['跨资产温度', '#ctaRegime', 'thermometer'],
      ['品种信号', '#ctaSignals', 'pulse'],
      ['CFTC 持仓', '#cftc', 'table'],
      ['CFTC 投机持仓', '#cftcSpeculative', 'chart'],
    ],
    '/liquidity': [
      ['放水收水', '#liqLens', 'waves'],
      ['美元流动性', '#liqGlobal', 'dollar'],
      ['收益率曲线', '#liqCurve', 'trend'],
      ['信贷周期', '#liqCredit', 'cycle'],
      ['日元套利', '#liqJpy', 'split'],
      ['跨境流动性', '#liqCross', 'globe'],
      ['财政期限', '#liqFiscal', 'bank'],
      ['美联储路径', '#fed', 'route'],
      ['美债回购', '#buybacks', 'bank'],
    ],
    '/commodities': [
      ['宏观定价', '#commVerdict', 'globe'],
      ['走势对比', '#commOverlay', 'chart'],
      ['价差裂解', '#commSpread', 'split'],
      ['品种监控', '#commTable', 'table'],
    ],
    '/ashare': [
      ['A队监控', '#ashareShell', 'waves'],
      ['嵌入页', '#ashareFrameWrap', 'eye'],
      ['口径说明', '#globalGlossary', 'book'],
    ],
    '/lihuo': [
      ['五行强弱', '#lhWuxing', 'sun'],
      ['今日判定', '#lhVerdict', 'check'],
      ['黄历吉时', '#lhAlmanac', 'calendar'],
      ['离火监控', '#lhMonitor', 'chart'],
      ['强弱对比', '#lhCompare', 'bars'],
    ],
    '/factory': [
      ['3D 工厂', '#fac3dSection', 'globe'],
      ['指标活地图', '#facBrainMapSection', 'compass'],
      ['指标预警', '#facAlertsSection', 'bell'],
      ['技术运维', '#facOpsSection', 'shield'],
      ['动态血缘', '#facLineageSection', 'split'],
      ['生产工作流', '#facWorkflowSection', 'route'],
      ['血缘与产物', '#facInspectorSection', 'eye'],
      ['沙盘推演', '#facSimSection', 'chart'],
      ['流转时间线', '#facTimelineSection', 'calendar'],
    ],
  };

  // 埋点模块命名（点分 A.B.C.D.E… 规则，层级可无限扩展：主题.一级.二级.三级[.四级…]）：
  // 同一语义模块在所有主题页使用相同的 code 后缀，再由 currentTheme() 拼接主题前缀区分不同主题；
  // 大模块（一级/二级等前缀层级）全站统一，仅靠后的细分子模块允许不同主题存在差异。
  const ANALYTICS_MODULES = {
    m5RetreatRadar: { code: 'm5.retreat.radar', name: '本次反弹撤退雷达' },
    m5ChandongSignal: { code: 'm5.chandong.signal', name: '量化美股买卖点分析系统' },
    m5StrategyLab: { code: 'm5.strategy.lab', name: '多策略回测与实盘加减仓' },
    m5VolAlerts: { code: 'm5.overview.alerts', name: '波动率告警摘要' },
    m5RallyDriver: { code: 'm5.overview.rally', name: '上涨驱动力拆解' },
    pulse: { code: 'm5.market.fng', name: '市场情绪' },
    m5Hero: { code: 'm5.overview.verdict', name: '今日结论' },
    m5Levels: { code: 'm5.overview.levels', name: '自动价位' },
    m5Charts: { code: 'm5.charts.trend', name: '趋势灯' },
    m5Macro: { code: 'm5.market.macro', name: '宏观灯' },
    m5Paths: { code: 'm5.strategy.paths', name: '情景推演' },
    m5Tiers: { code: 'm5.strategy.tiers', name: '五档仓位' },
    etfVerdictCard: { code: 'etf.overview.verdict', name: '综合判定' },
    etfForecastModule: { code: 'etf.realtime.forecast', name: '实时预判' },
    etfKillCard: { code: 'etf.realtime.kill', name: '5日杀溢价' },
    etfPeersModule: { code: 'etf.market.peers', name: '全市场对比' },
    etfAnalyticsCard: { code: 'etf.analytics.overview', name: '溢价分析' },
    etfResearchCard: { code: 'etf.research.conditions', name: '条件统计' },
    etfCardsGrid: { code: 'etf.overview.cards', name: '核心卡片' },
    etfKlinePanel: { code: 'etf.charts.kline', name: 'K线图' },
    etfCompareSection: { code: 'etf.market.compare', name: '走势对比' },
    'sec-verdict': { code: 'etf.overview.verdict', name: '综合判定' },
    'sec-watchlist': { code: 'etf.overview.watchlist', name: '溢价总览' },
    'sec-forecast': { code: 'etf.realtime.forecast', name: '实时预判' },
    'sec-kill5d': { code: 'etf.realtime.kill', name: '5日杀溢价' },
    'sec-fairvalue': { code: 'etf.realtime.fairvalue', name: '动态公允价值' },
    'sec-charts': { code: 'etf.charts.history', name: '历史走势' },
    'sec-research': { code: 'etf.research.conditions', name: '条件统计' },
    'sec-summary': { code: 'etf.market.summary', name: '交投申赎' },
    'sec-hud': { code: 'etf.overview.hud', name: '策略共振' },
    v2L1Strip: { code: 'etf.overview.watchlist', name: '三标监控' },
    watchlistBlock: { code: 'etf.overview.watchlist', name: '溢价总览' },
    inspectorSection: { code: 'etf.realtime.kill', name: '单标的深度诊断' },
    dockSection: { code: 'etf.charts.history', name: '图表与研究' },
    lead: { code: 'etf.overview.verdict', name: '风控定调' },
    matrix: { code: 'etf.realtime.forecast', name: '预判与决策矩阵' },
    deep: { code: 'etf.realtime.kill', name: '单标的深度拆解' },
    charts: { code: 'etf.charts.history', name: '历史走势' },
    appendix: { code: 'etf.research.conditions', name: '研究附录' },
    'sec-now': { code: 'etf.realtime.forecast', name: '溢价总账与预判' },
    'sec-deep': { code: 'etf.realtime.kill', name: '5日杀溢价' },
    'sec-rules': { code: 'etf.research.conditions', name: '因子与规则' },
    volVerdictCard: { code: 'vol.overview.verdict', name: '波动率综合判定' },
    fngHero: { code: 'vol.overview.fng', name: '恐慌贪婪' },
    volOverlay: { code: 'vol.charts.overlay', name: '波动率叠加' },
    volCards: { code: 'vol.charts.vix', name: 'VIX 走势' },
    volTerm: { code: 'vol.charts.term', name: '期限结构' },
    volIntraday: { code: 'vol.charts.intraday', name: '日内走势' },
    volAlerts: { code: 'vol.rules.alerts', name: '告警' },
    volRules: { code: 'vol.rules.rules', name: '规则' },
    volNews: { code: 'vol.news.main', name: '金融动态' },
    leadVerdict: { code: 'leading.overview.verdict', name: '趋势先判' },
    leadSemi: { code: 'leading.semi.main', name: '半导体先锋' },
    leadMag7: { code: 'leading.mag7.overview', name: '科技七巨头' },
    leadBreadth: { code: 'leading.breadth.main', name: '内部广度' },
    leadStyle: { code: 'leading.style.main', name: '风格因子' },
    liqLens: { code: 'liquidity.overview.lens', name: '流动性判定' },
    liqGlobal: { code: 'liquidity.global.main', name: '全球流动性' },
    liqCurve: { code: 'liquidity.rates.curve', name: '收益率曲线' },
    liqCredit: { code: 'liquidity.credit.main', name: '信用周期' },
    liqJpy: { code: 'liquidity.fx.jpy', name: '美日套利' },
    liqCross: { code: 'liquidity.fx.cross', name: '跨境美元' },
    liqFiscal: { code: 'liquidity.fiscal.main', name: '财政期限' },
    fedVerdict: { code: 'fed.overview.verdict', name: '政策路径预判' },
    fedPricing: { code: 'fed.overview.pricing', name: '期货定价' },
    fedMission: { code: 'fed.overview.mission', name: '双重使命' },
    ctaVerdict: { code: 'cta.overview.verdict', name: '趋势综合判定' },
    ctaRegime: { code: 'cta.overview.regime', name: '跨资产温度' },
    ctaSignals: { code: 'cta.signals.main', name: '品种信号' },
    cftcSpeculative: { code: 'flows.cftc.speculative', name: 'CFTC全球资产投机资金持仓' },
    instVerdict: { code: 'institutional.overview.verdict', name: '机构态度判定' },
    instCftc: { code: 'institutional.cftc.main', name: '持仓报告' },
    instStyle: { code: 'institutional.style.main', name: '风格因子' },
    instNews: { code: 'institutional.news.main', name: '金融快讯' },
    commVerdict: { code: 'commodities.overview.verdict', name: '商品宏观判定' },
    commOverlay: { code: 'commodities.overview.overlay', name: '商品叠加' },
    commSpread: { code: 'commodities.spread.main', name: '跨品种价差' },
    bbBrief: { code: 'buybacks.overview.brief', name: '传导逻辑' },
    bbVerdict: { code: 'buybacks.overview.verdict', name: '综合判定' },
    bbBasisSection: { code: 'buybacks.basis.main', name: '基差套利' },
    bbCum: { code: 'buybacks.charts.cum', name: '累计买回' },
    bbBuckets: { code: 'buybacks.data.buckets', name: '期限桶' },
    bbRecent: { code: 'buybacks.data.recent', name: '操作明细' },
    lhWuxing: { code: 'lihuo.wuxing.main', name: '五行强弱' },
    lhVerdict: { code: 'lihuo.overview.verdict', name: '今日判定' },
    lhAlmanac: { code: 'lihuo.almanac.main', name: '黄历吉时' },
    lhMonitor: { code: 'lihuo.monitor.main', name: '离火监控' },
    lhCompare: { code: 'lihuo.compare.main', name: '强弱对比' },
    ashareFrame: { code: 'ashare.frame.main', name: 'A股监控嵌入' },
    clHero: { code: 'api.overview.hero', name: '组件库概览' },
    clCatalog: { code: 'api.catalog.main', name: '组件目录' },
    clDocs: { code: 'api.docs.rules', name: '组件规范与维护' },
    fac3dSection: { code: 'factory.scene.3d', name: '3D 生产工厂与 AI 大脑' },
    facBrainMapSection: { code: 'factory.brain.map', name: '指标大脑与报表大脑活地图' },
    facLineageSection: { code: 'factory.lineage.dag', name: '全站数据依赖动态流转图' },
    facWorkflowSection: { code: 'factory.workflow.rail', name: '生产工作流链路' },
    facInspectorSection: { code: 'factory.inspector.io', name: '数据血缘链路图与节点产物' },
    facSimSection: { code: 'factory.simulator.main', name: '云脑沙盘推演计算过程' },
    facAlertsSection: { code: 'factory.alerts.market', name: '大盘指标预警中心' },
    facOpsSection: { code: 'factory.ops.autoheal', name: '技术链路与全自动自愈中心' },
    facTimelineSection: { code: 'factory.timeline.main', name: '大脑决策流转时间线' },
  };

  // 从服务端 DB 缓存注入的 window.__SITE_LAYOUT__ 同步 Tab 顺序/名称与模块元数据
  const DEFAULT_TAB_MAP = new Map(TABS.map((t, i) => [t.href, { label: t.label, index: i + 1 }]));

  function applyLayoutToTabs(layout) {
    if (!layout || !Array.isArray(layout.tabs) || !layout.tabs.length) return;
    const byHref = new Map();
    const byCode = new Map();
    layout.tabs.forEach((lt, idx) => {
      if (!lt) return;
      const item = { ...lt, _ord: Number.isFinite(Number(lt.index)) ? Number(lt.index) : idx + 1 };
      if (lt.href) byHref.set(lt.href, item);
      if (lt.tabCode) byCode.set(lt.tabCode, item);
    });
    TABS.forEach((tab, i) => {
      const code = String(tab.href || '').replace(/^\//, '') || 'etf';
      const lt = byHref.get(tab.href) || byCode.get(code);
      const def = DEFAULT_TAB_MAP.get(tab.href);
      if (lt) {
        tab.tabId = lt.tabId || `tab-${code}`;
        tab.tabCode = lt.tabCode || code;
        tab.index = lt._ord;
        tab.label = lt.tabName || (def ? def.label : tab.label);
        tab.dataSources = Array.isArray(lt.dataSources) ? lt.dataSources : [];
        tab.modules = Array.isArray(lt.modules) ? lt.modules : [];
      } else {
        tab.index = 1000 + i;
      }
    });
    TABS.sort((a, b) => (a.index || 999) - (b.index || 999));
  }

  function getTabLayout(pathname) {
    const clean = String(pathname || location.pathname || '/').replace(/\/+$/, '') || '/';
    const layout = window.__SITE_LAYOUT__;
    const tabs = (layout && Array.isArray(layout.tabs) && layout.tabs.length) ? layout.tabs : TABS;
    if (/^\/etf(\/|$)/.test(clean)) {
      return tabs.find((t) => t.tabCode === 'etf' || t.href === '/etf') || null;
    }
    if (clean === '/' || clean === '/index.html') {
      return tabs.find((t) => t.tabCode === 'm5' || t.href === '/m5') || null;
    }
    return tabs.find((t) => {
      if (t.href === clean) return true;
      const cfgTab = TABS.find((x) => x.href === t.href);
      return !!(cfgTab && Array.isArray(cfgTab.aliases) && cfgTab.aliases.includes(clean));
    }) || null;
  }

  function applyLayout(layout) {
    if (!layout || !Array.isArray(layout.tabs)) return;
    window.__SITE_LAYOUT__ = layout;
    applyLayoutToTabs(layout);
    try {
      window.dispatchEvent(new CustomEvent('site:layoutchange', { detail: { layout } }));
    } catch (_) { /* ignore */ }
  }

  if (window.__SITE_LAYOUT__) {
    applyLayoutToTabs(window.__SITE_LAYOUT__);
  }

  window.SITE_CONFIG = {
    APP_VERSION,
    FOOTER_DISCLAIMER,
    FOOTER_NOTICE,
    THEME_KEY,
    DEFAULT_THEME,
    FORECAST_HISTORY_SLOTS,
    forecastSlotMinutes,
    forecastSlotLabel,
    THEMES,
    PACK_THEME_PATHS,
    TABS,
    AUX_PAGES,
    PACKS,
    RAILS,
    ANALYTICS_MODULES,
    applyLayout,
    getTabLayout,
  };
})();
