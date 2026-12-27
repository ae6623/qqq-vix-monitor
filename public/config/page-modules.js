'use strict';

/**
 * 声明式页面模块注册表（单一配置源）：集中声明核心页面模块顺序、默认展开与懒加载元数据。
 * 供 page-rail、site-module-fold 及后续按需加载调度器消费，避免跨页面硬编码模块清单。
 */
(function initPageModules(global) {
  const PAGE_MODULES = {
    '/etf': [
      { id: 'etfForecastModule', title: '今日预判与实时预判历史', defaultOpen: true, lazy: false, api: '/api/etf' },
      { id: 'qqqTop3StrategyBox', title: 'QQQ 三大稳健策略', defaultOpen: true, lazy: false, api: '/api/qqq-top3-strategy' },
      { id: 'etfAnalogBox', title: '纳指 ETF 日 K 相似形态匹配与关键点位', defaultOpen: false, lazy: true, api: '/api/etf/analog' },
      { id: 'etfMidtermBox', title: '中期选举走势对比 2026 vs 2018', defaultOpen: false, lazy: true, api: '/api/etf-midterm' },
      { id: 'etfPeersModule', title: 'A 股纳指 ETF 全市场对比', defaultOpen: false, lazy: true, api: '/api/etf-peers' },
      { id: 'etfVerdictCard', title: '场内纳指 ETF 溢价与配置综合判定', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfKillCard', title: '5 日杀溢价评估', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfAnalyticsCard', title: '动态公允价值 · 传导对齐 · 收益归因', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfResearchCard', title: '历史条件统计 · 预测评估 · 替代 ETF 对比', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfCardsCard', title: '三只核心 ETF 实时行情', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfCompareSection', title: '三只纳指 ETF 归一化累计涨跌对比', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfPremiumSection', title: '场内溢价率 (%) 历史走势', defaultOpen: false, lazy: true, api: '/api/etf' },
      { id: 'etfRedeemSection', title: 'QDII 份额变化与净申赎监控', defaultOpen: false, lazy: true, api: '/api/etf' },
    ],
    '/m5': [
      { id: 'm5DecisionSection', title: 'M5+ 决策总控台', defaultOpen: true, lazy: false, api: '/api/state' },
      { id: 'rallyDriverBox', title: '上涨驱动力拆解', defaultOpen: true, lazy: false, api: '/api/rally-driver' },
      { id: 'chandongSignalBox', title: '量化 · 美股买卖点分析系统', defaultOpen: true, lazy: false, api: '/api/chandong/signal' },
      { id: 'm5KlineAnalog', title: 'QQQ 相似 K 线形态匹配与关键点位推演', defaultOpen: true, lazy: false, api: '/api/kline-analog' },
      { id: 'strategyLabBox', title: '多策略回测与实盘加减仓引擎', defaultOpen: false, lazy: true, api: '/api/strategy-lab' },
    ],
    '/flows': [
      { id: 'ctaMainSection', title: 'CTA 趋势与系统性仓位', defaultOpen: true, lazy: false, api: '/api/cta' },
      { id: 'cftcSpecBox', title: 'CFTC 全球资产投机资金持仓', defaultOpen: true, lazy: false, api: '/api/cftc-speculative' },
    ],
    '/ashare': [
      { id: 'ashareFrameSection', title: 'A 股宽基 ETF 与内外盘监控', defaultOpen: true, lazy: false, api: null },
    ],
  };

  function getModulesFor(pathname) {
    const clean = String(pathname || '').replace(/\/+$/, '') || '/';
    return PAGE_MODULES[clean] || [];
  }

  global.PAGE_MODULES = PAGE_MODULES;
  if (global.App) {
    global.App.pageModules = { all: PAGE_MODULES, get: getModulesFor };
  }
})(window);
