// 全站单一配置源：版本号、主题列表、Tab 导航、五风格主题页映射与页内锚点。
// 旧页（nav.js）与五风格主题页（theme-chrome.js）必须共同读取本文件，禁止各自复制常量。
(function () {
  'use strict';

  const APP_VERSION = 'v1.2.0 · 2026-12-15 · Release 1.2.0';
  const FOOTER_DISCLAIMER = '不构成任何投资建议，投资要谨慎再谨慎！';
  const THEME_KEY = '__dashboard_theme';
  const DEFAULT_THEME = 'cyberhud';

  const THEMES = [
    { id: 'default', name: '默认暗色', hint: '原始星空布局' },
    { id: 'editorial', name: 'V1 研究年鉴', hint: '白底年报风 · 细线分栏' },
    { id: 'terminal', name: 'V2 精密终端', hint: 'Linear 哑光黑 · 数据密表' },
    { id: 'briefing', name: 'V3 私财简报', hint: '暖纸衬线 · 投行研报' },
    { id: 'tqqq', name: 'V4 TQQQ 十年', hint: '酸黄顶带 · 黑框硬阴影' },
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
      title: '纳指 ETF', titleSub: '溢价与申赎监控',
      sub: '国泰 513100 · 华夏 513300 · 景顺纳指科技 159509 · 实时溢价 / 申赎限购 / 成交拥挤度 / QQQ 叠加',
      hasQqq: true, tickerId: 'etfTicker',
    },
    {
      href: '/leading', label: '纳指监控', aliases: ['/leading.html'],
      title: '纳指', titleSub: '先行监控',
      sub: '半导体先行 · 市场广度 · 信用利差 · 美元/实际利率',
      hasQqq: true, tickerId: 'leadingTicker',
    },
    {
      href: '/institutional', label: '机构', aliases: ['/institutional.html'],
      title: '机构持仓', titleSub: 'Smart Money',
      sub: 'CFTC 官方周度 TFF 持仓 · 7 大机构风格因子 · 36 条金融/AI 动态',
      hasQqq: true, tickerId: 'instTicker',
    },
    {
      href: '/', label: '波动率', aliases: ['/vol', '/vol.html'],
      title: '波动率', titleSub: '实时监控',
      sub: 'CNN 市场情绪 · VIX / VVIX / VXN · 期限结构 · QQQ 日内',
      hasQqq: false, tickerId: 'volTicker',
    },
    {
      href: '/m5', label: 'M5+ 策略', aliases: ['/index.html'],
      title: 'M5+ 策略', titleSub: '风控看板',
      sub: '2 技术灯 + 3 宏观灯 + 左侧试仓 · 五档仓位 · 利润安全池',
      hasQqq: false, tickerId: 'ticker', tickerClass: 'ticker-items',
    },
    {
      href: '/liquidity', label: '全球流动性', aliases: ['/liquidity.html'],
      title: '全球流动性', titleSub: '宏观监控',
      sub: '美联储净流动性 · SOFR / TGA / ON RRP · 美债收益率曲线 · 信用利差',
      hasQqq: true, tickerId: 'liqTicker',
    },
    {
      href: '/cta', label: 'CTA 动量', aliases: ['/cta.html'],
      title: 'CTA 动量', titleSub: '监控',
      sub: '趋势分 · 突破通道 · 波动目标仓位 · 跨资产',
      hasQqq: true, tickerId: 'ctaTicker',
    },
    {
      href: '/commodities', label: '大宗', aliases: ['/commodities.html'],
      title: '大宗商品', titleSub: '贵金属监控',
      sub: '原油 · 黄金 · 白银 · 铜 · 裂解价差与 QQQ 相关性',
      hasQqq: true, tickerId: 'commTicker',
    },
    {
      href: '/fed', label: '美联储', aliases: ['/fed.html'],
      title: '美联储', titleSub: '利率监控',
      sub: '降息/加息期货定价 · 2Y−EFFR 利差 · 短端预期曲线 · 双重使命（PCE & 就业）',
      hasQqq: true, tickerId: 'fedTicker',
    },
    {
      href: '/buybacks', label: '美债回购', aliases: ['/buybacks.html'],
      title: '美债回购', titleSub: '长端监控',
      sub: '美国财政部 Buybacks · 流动性支持 vs 现金管理 · 10Y–30Y 长端托底 · 一级交易商抛压',
      hasQqq: true, tickerId: 'bbTicker',
    },
    {
      href: '/lihuo', label: '九紫离火', aliases: ['/lihuo.html'],
      title: '九紫离火', titleSub: '水命专属监控',
      sub: '下元九运离卦 ☲ · 坎水命格水火既济择日 · 今日农历干支与黄道吉时 · 六大离火资产强弱',
      hasQqq: true, tickerId: 'lihuoTicker',
    },
  ];

  const PACKS = {
    v1: {
      theme: 'editorial',
      name: 'V1 研究年鉴',
      subs: [
        ['综合判定', '#sec-verdict', 'check'],
        ['三标的溢价', '#sec-watchlist', 'eye'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['5 日杀溢价', '#sec-kill5d', 'shield'],
        ['公允价值', '#sec-fairvalue', 'scales'],
        ['历史走势', '#sec-charts', 'chart'],
        ['因子与切换', '#sec-research', 'sliders'],
      ],
    },
    v2: {
      theme: 'terminal',
      name: 'V2 精密终端',
      subs: [
        ['今日预判', '#etfForecastModule', 'target'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['行情总览', '#watchlistBlock', 'gauge'],
        ['单标的诊断', '#inspectorSection', 'magnifier'],
        ['曲线与回测', '#dockSection', 'chart'],
      ],
    },
    v3: {
      theme: 'briefing',
      name: 'V3 私财简报',
      subs: [
        ['今日预判', '#etfForecastModule', 'target'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['晨会结论', '#lead', 'sun'],
        ['决策矩阵', '#matrix', 'grid'],
        ['深度拆解', '#deep', 'layers'],
        ['历史曲线', '#charts', 'chart'],
        ['因子附录', '#appendix', 'book'],
      ],
    },
    v4: {
      theme: 'tqqq',
      name: 'V4 TQQQ 十年',
      subs: [
        ['现在', '#sec-now', 'bolt'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['杀溢价评估', '#sec-deep', 'shield'],
        ['历史曲线', '#sec-charts', 'chart'],
        ['规则与因子', '#sec-rules', 'sliders'],
      ],
    },
    v5: {
      theme: 'cyberhud',
      name: 'V5 赛博 HUD',
      subs: [
        ['策略总览', '#sec-hud', 'home'],
        ['今日预判', '#etfForecastModule', 'target'],
        ['全市场对比', '#etfPeersModule', 'table'],
        ['综合判定', '#sec-verdict', 'check'],
        ['杀溢价', '#sec-kill5d', 'shield'],
        ['公允价值', '#sec-fairvalue', 'scales'],
        ['历史曲线', '#sec-charts', 'chart'],
        ['因子切换', '#sec-research', 'sliders'],
      ],
    },
  };

  // 旧页（非五风格主题页）的页内锚点：键与 TABS.href 对应，由 nav.js 交给共享 PageRail 组件挂载。
  const RAILS = {
    '/etf': [
      ['今日预判', '#etfForecastModule', 'target'],
      ['全市场对比', '#etfPeersModule', 'table'],
      ['综合判定', '#etfVerdictCard', 'check'],
      ['杀溢价评估', '#etfKillCard', 'shield'],
      ['公允价值', '#etfAnalyticsCard', 'scales'],
      ['研究回测', '#etfResearchCard', 'flask'],
      ['核心标的', '#etfCardsGrid', 'layers'],
      ['历史曲线', '#etfCompareSection', 'chart'],
    ],
    '/': [
      ['风险状态', '#volVerdictCard', 'pulse'],
      ['情绪指数', '#fngHero', 'gauge'],
      ['叠加走势', '#volOverlay', 'chart'],
      ['期限结构', '#volTerm', 'layers'],
      ['日内走势', '#volIntraday', 'clock'],
      ['触发告警', '#volAlerts', 'bell'],
      ['告警规则', '#volRules', 'sliders'],
    ],
    '/m5': [
      ['市场脉搏', '#pulse', 'pulse'],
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
    ],
    '/institutional': [
      ['综合判定', '#instVerdict', 'check'],
      ['CFTC 持仓', '#instCftc', 'table'],
      ['风格因子', '#instStyle', 'sliders'],
      ['机构新闻', '#instNews', 'news'],
    ],
    '/liquidity': [
      ['放水收水', '#liqLens', 'waves'],
      ['美元流动性', '#liqGlobal', 'dollar'],
      ['收益率曲线', '#liqCurve', 'trend'],
      ['信贷周期', '#liqCredit', 'cycle'],
      ['日元套利', '#liqJpy', 'split'],
      ['跨境流动性', '#liqCross', 'globe'],
      ['财政期限', '#liqFiscal', 'bank'],
    ],
    '/cta': [
      ['趋势判断', '#ctaVerdict', 'trend'],
      ['跨资产温度', '#ctaRegime', 'thermometer'],
      ['品种信号', '#ctaSignals', 'pulse'],
    ],
    '/commodities': [
      ['宏观定价', '#commVerdict', 'globe'],
      ['走势对比', '#commOverlay', 'chart'],
      ['价差裂解', '#commSpread', 'split'],
      ['品种监控', '#commTable', 'table'],
    ],
    '/fed': [
      ['路径预判', '#fedVerdict', 'route'],
      ['降息定价', '#fedPricing', 'percent'],
      ['双重使命', '#fedMission', 'scales'],
    ],
    '/buybacks': [
      ['传导逻辑', '#bbBrief', 'route'],
      ['综合判定', '#bbVerdict', 'check'],
      ['基差套利', '#bbBasisSection', 'scales'],
      ['累计买回', '#bbCum', 'bars'],
      ['期限桶', '#bbBuckets', 'layers'],
      ['操作明细', '#bbRecent', 'table'],
    ],
    '/lihuo': [
      ['五行强弱', '#lhWuxing', 'sun'],
      ['今日判定', '#lhVerdict', 'check'],
      ['黄历吉时', '#lhAlmanac', 'calendar'],
      ['离火监控', '#lhMonitor', 'chart'],
      ['强弱对比', '#lhCompare', 'bars'],
    ],
  };

  window.SITE_CONFIG = {
    APP_VERSION,
    FOOTER_DISCLAIMER,
    THEME_KEY,
    DEFAULT_THEME,
    THEMES,
    PACK_THEME_PATHS,
    TABS,
    PACKS,
    RAILS,
  };
})();
