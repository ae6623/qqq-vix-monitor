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
      { id: 'm5Hero', title: '收盘核对清单与五维信号灯', defaultOpen: true, lazy: false, api: '/api/state' },
      { id: 'pulse', title: '市场情绪与实时波动率', defaultOpen: true, lazy: false, api: '/api/vol' },
      { id: 'm5VolAlerts', title: '波动率核心告警摘要', defaultOpen: true, lazy: false, api: '/api/vol' },
      { id: 'volVerdictCard', title: '当前波动率风险状态', defaultOpen: false, lazy: true, api: '/api/vol' },
      { id: 'leadVerdict', title: 'QQQ 趋势先行预判', defaultOpen: false, lazy: true, api: '/api/leading' },
      { id: 'm5RetreatRadar', title: '本次反弹撤退雷达', defaultOpen: false, lazy: true, api: '/api/retreat-radar' },
      { id: 'm5RallyDriver', title: '上涨驱动力拆解', defaultOpen: false, lazy: true, api: '/api/rally-driver' },
      { id: 'm5ChandongSignal', title: '量化 · 美股买卖点分析系统', defaultOpen: false, lazy: true, api: '/api/chandong/signal' },
      { id: 'm5StrategyLab', title: '多策略回测与实盘加减仓引擎', defaultOpen: false, lazy: true, api: '/api/strategy-lab' },
      { id: 'leadSemi', title: '半导体先锋 · SOXX 与 SOXL', defaultOpen: false, lazy: true, api: '/api/leading' },
      { id: 'leadMag7', title: '科技七巨头（Mag7 + MU）', defaultOpen: false, lazy: true, api: '/api/leading' },
      { id: 'leadBreadth', title: '内部广度与估值压制', defaultOpen: false, lazy: true, api: '/api/leading' },
      { id: 'leadStyle', title: '机构风格与 Smart Money 因子', defaultOpen: false, lazy: true, api: '/api/institutional' },
    ],
    '/liquidity': [
      { id: 'liqLens', title: '放水收水与美元净流动性', defaultOpen: true, lazy: false, api: '/api/liquidity' },
      { id: 'liqGlobal', title: '全球央行流动性与货币供应', defaultOpen: true, lazy: false, api: '/api/liquidity' },
      { id: 'fedVerdict', title: '美联储路径与双重使命', defaultOpen: false, lazy: true, api: '/api/fed' },
      { id: 'bbBrief', title: '美债回购与长端托底', defaultOpen: false, lazy: true, api: '/api/buybacks' },
      { id: 'ctaVerdict', title: 'CTA 趋势与系统性仓位', defaultOpen: false, lazy: true, api: '/api/cta' },
      { id: 'cftcSpeculative', title: 'CFTC 全球资产投机资金持仓', defaultOpen: false, lazy: true, api: '/api/cftc-speculative' },
      { id: 'commVerdict', title: '宏观大宗定价', defaultOpen: false, lazy: true, api: '/api/commodities' },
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
