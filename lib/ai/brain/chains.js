'use strict';

/**
 * 指标大脑传导预警地图子模块（lib/ai/brain/chains.js）
 *   - buildQqqAlertChain: QQQ 大盘 5 层传导预警地图
 *   - buildEtfAlertChain: 纳指三 ETF（513100 / 513300 / 159509）4 层传导预警地图
 */

const { num, fmtPct, nodeStatusFromCond } = require('./shared');

function buildQqqAlertChain({ radar, world, cta, rally, cdQqq }) {
  const dims = Array.isArray(radar?.dimensions) ? radar.dimensions : [];
  const findItem = (dimId, itemId) => {
    const d = dims.find((x) => x.id === dimId);
    return d && Array.isArray(d.items) ? d.items.find((i) => i.id === itemId) : null;
  };

  const dffItem = findItem('macro', 'dff_63d');
  const y10Item = findItem('macro', 'us10y_real');
  const credItem = findItem('macro', 'credit_spread');
  const netItem = findItem('macro', 'fed_net_liq');
  const maItem = findItem('trend', 'qqq_ma');
  const volItem = findItem('trend', 'realized_vol');
  const vixItem = findItem('trend', 'vix_term');
  const soxxItem = findItem('micro', 'soxx_ma60');
  const aiItem = findItem('micro', 'ai_leaders_ma60');
  const brItem = findItem('micro', 'breadth_narrow');
  const cftcItem = findItem('premium_account', 'cftc_nq');
  const gubaItem = findItem('sentiment', 'guba_fomo');
  const pcoItem = findItem('sentiment', 'cboe_putcall');
  const fngItem = findItem('sentiment', 'cnn_fng');

  const s = world?.coreSignals || {};
  const cons = world?.consensus || { bullish: 0, neutral: 0, bearish: 0, conflictScore: 0 };

  const l1 = [
    {
      id: 'qqq_dff', name: '联邦利率 DFF 63日', value: dffItem?.reading || '数据欠缺',
      threshold: '+25bp 门禁', status: nodeStatusFromCond(dffItem), assetId: 'raw.macro.fred_core', navHref: '/liquidity#fed',
    },
    {
      id: 'qqq_10y', name: '10Y 美债 & 实利', value: y10Item?.reading || '数据欠缺',
      threshold: '10Y ≥5.0% / 实利≥2.5%', status: nodeStatusFromCond(y10Item), assetId: 'std.macro.liquidity', navHref: '/liquidity#liqCurve',
    },
    {
      id: 'qqq_credit', name: '信用利差 HY/BAA', value: credItem?.reading || '数据欠缺',
      threshold: 'HY >4.2%', status: nodeStatusFromCond(credItem), assetId: 'std.macro.liquidity', navHref: '/liquidity#liqCredit',
    },
    {
      id: 'qqq_netliq', name: 'Fed 净流动性 4周', value: netItem?.reading || '数据欠缺',
      threshold: '4周转负收紧', status: nodeStatusFromCond(netItem), assetId: 'std.macro.liquidity', navHref: '/liquidity#liqGlobal',
    },
    {
      id: 'qqq_basis', name: '美债基差 & 萨姆规则',
      value: s.fed_policy?.sahmTriggered ? '萨姆触发！' : (s.treasury_basis?.label || '正常观察'),
      threshold: '萨姆≥0.5 / 基差拥挤',
      status: s.fed_policy?.sahmTriggered ? 'hit' : (s.treasury_basis?.crowdedShort ? 'warn' : (s.treasury_basis || s.fed_policy ? 'ok' : 'missing')),
      assetId: 'std.macro.buybacks', navHref: '/liquidity#buybacks',
    },
  ];

  const l2 = [
    {
      id: 'qqq_vix', name: 'VIX & 3M 期限结构', value: vixItem?.reading || '数据欠缺',
      threshold: 'VIX≥28 / 期限>1.0', status: nodeStatusFromCond(vixItem), assetId: 'std.vol.snapshot', navHref: '/vol#volVerdictCard',
    },
    {
      id: 'qqq_rvol', name: 'TQQQ / QQQ 30d 波动', value: volItem?.reading || '数据欠缺',
      threshold: 'TQQQ >90% / QQQ >28%', status: nodeStatusFromCond(volItem), assetId: 'derived.m5_state', navHref: '/m5#m5Charts',
    },
    {
      id: 'qqq_putcall', name: 'CBOE Put/Call (CNN)', value: pcoItem?.reading || '数据欠缺',
      threshold: '≥75 极度贪婪', status: nodeStatusFromCond(pcoItem), assetId: 'std.sentiment.cnn_fng', navHref: '/vol#fngHero',
    },
    {
      id: 'qqq_fng', name: 'CNN 恐慌贪婪总分', value: fngItem?.reading || '数据欠缺',
      threshold: '>75 极度贪婪', status: nodeStatusFromCond(fngItem), assetId: 'std.sentiment.cnn_fng', navHref: '/m5#pulse',
    },
    {
      id: 'qqq_guba', name: '东财股吧境内情绪', value: gubaItem?.reading || '数据欠缺',
      threshold: '亢奋≥22% & 净≥12pp', status: nodeStatusFromCond(gubaItem), assetId: 'std.sentiment.retail_guba', navHref: '/m5#m5RetreatRadar',
    },
  ];

  const rallySnap = rally?.snapshot || rally;
  const rally10 = rallySnap?.windows?.['10'] || null;
  const shortCoverPct = num(rally10?.shortCoverPct);
  const l3 = [
    {
      id: 'qqq_soxx', name: '半导体先锋 SOXX', value: soxxItem?.reading || '数据欠缺',
      threshold: '破 MA60 背离', status: nodeStatusFromCond(soxxItem), assetId: 'std.leading.structure', navHref: '/leading#leadSemi',
    },
    {
      id: 'qqq_mag7', name: 'Mag7 AI 龙头站位', value: aiItem?.reading || '数据欠缺',
      threshold: '半数以下弱于 MA60', status: nodeStatusFromCond(aiItem), assetId: 'std.leading.structure', navHref: '/leading#leadMag7',
    },
    {
      id: 'qqq_breadth', name: '内部广度 QQQE-QQQ', value: brItem?.reading || '数据欠缺',
      threshold: '≤ -2.5pp 走窄', status: nodeStatusFromCond(brItem), assetId: 'std.leading.structure', navHref: '/leading#leadBreadth',
    },
    {
      id: 'qqq_cftc', name: 'CFTC 纳指期货持仓', value: cftcItem?.reading || '数据欠缺',
      threshold: 'AM 净多 >35% 拥挤', status: nodeStatusFromCond(cftcItem), assetId: 'std.flows.institutional', navHref: '/flows#cftc',
    },
    {
      id: 'qqq_rally', name: '上涨驱动力拆解',
      value: shortCoverPct !== null ? `回补 ${shortCoverPct.toFixed(0)}% / 买盘 ${(100 - shortCoverPct).toFixed(0)}%` : '数据欠缺',
      threshold: '空头回补 >65% 伪反弹',
      status: shortCoverPct === null ? 'missing' : (shortCoverPct >= 65 ? 'hit' : shortCoverPct >= 55 ? 'warn' : 'ok'),
      assetId: 'derived.rally_driver', navHref: '/m5#m5RallyDriver',
    },
  ];

  const radarScore = num(radar?.totalScore);
  const m5Tier = num(s.m5_tier?.tier);
  const q3Avg = num(s.qqq_top3?.avgExposurePct);
  const cdPayload = cdQqq?.payload || cdQqq;
  const cdScore = num(cdPayload?.score ?? cdPayload?.summary?.score ?? s.chandong_qqq?.score);
  const cdStance = cdPayload?.verdict || cdPayload?.summary?.stance || s.chandong_qqq?.stance || '--';
  const l4 = [
    {
      id: 'strat_radar', name: '本次反弹撤退雷达',
      value: radarScore !== null ? `${radarScore}/100 · ${radar.tier?.shortName || ''}` : '数据欠缺',
      threshold: '≥60 红灯清融 / ≥75 黑灯',
      status: radarScore === null ? 'missing' : (radarScore >= 60 ? 'hit' : radarScore >= 35 ? 'warn' : 'ok'),
      assetId: 'derived.retreat_radar', navHref: '/m5#m5RetreatRadar',
    },
    {
      id: 'strat_m5', name: 'M5+ 五档仓位灯',
      value: m5Tier !== null ? `第 ${m5Tier} 档 · ${s.m5_tier?.tierName || ''}` : '数据欠缺',
      threshold: '档位 ≥4 防守试仓',
      status: m5Tier === null ? 'missing' : (m5Tier >= 4 ? 'hit' : m5Tier === 3 ? 'warn' : 'ok'),
      assetId: 'derived.m5_state', navHref: '/m5#m5Hero',
    },
    {
      id: 'strat_qqq3', name: 'QQQ 三大稳健策略(v8)',
      value: q3Avg !== null ? `${s.qqq_top3?.resonance || '--'} · 均仓 ${q3Avg}%` : '数据欠缺',
      threshold: '3/3 看空共振防守',
      status: q3Avg === null ? 'missing' : (s.qqq_top3?.signal === 'bearish' ? 'hit' : s.qqq_top3?.signal === 'neutral' ? 'warn' : 'ok'),
      assetId: 'derived.qqq_top3', navHref: '/etf#qqqTop3StrategyBox',
    },
    {
      id: 'strat_chandong', name: '量化买卖点(三周期)',
      value: cdScore !== null ? `${cdScore}分 · ${cdStance}` : '数据欠缺',
      threshold: '<45 弱势 / 卖点压制',
      status: cdScore === null ? 'missing' : (cdScore < 45 ? 'hit' : cdScore < 58 ? 'warn' : 'ok'),
      assetId: 'derived.chandong_qqq', navHref: '/m5#m5ChandongSignal',
    },
    {
      id: 'strat_cta', name: 'CTA 跨资产动量',
      value: s.cta_trend?.verdict || (cta?.verdict?.label) || '数据欠缺',
      threshold: '系统性去杠杆转空',
      status: s.cta_trend ? (s.cta_trend.signal === 'bearish' ? 'hit' : s.cta_trend.signal === 'neutral' ? 'warn' : 'ok') : 'missing',
      assetId: 'derived.cta', navHref: '/flows#ctaVerdict',
    },
  ];

  const qqqClose = num(radar?.snapshotSummary?.qqqClose ?? s.m5_tier?.qqqClose);
  const qqqMa200 = num(radar?.snapshotSummary?.qqqMa200 ?? s.m5_tier?.qqqMa200);
  const qqqMa20 = num(radar?.snapshotSummary?.qqqMa20);
  const overallStatus = (radarScore >= 60 || m5Tier >= 5) ? 'hit' : (radarScore >= 35 || m5Tier >= 4 || cons.conflictScore >= 0.45) ? 'warn' : 'ok';
  const l5 = [
    {
      id: 'call_qqq_main', name: 'QQQ 大脑综合定调',
      value: radar?.tier?.pill || (overallStatus === 'hit' ? '红灯 · 严控杠杆' : overallStatus === 'warn' ? '橙灯 · 分化谨慎' : '绿灯 · 顺势进攻'),
      threshold: `全站多${cons.bullish}/中${cons.neutral}/空${cons.bearish}`,
      status: overallStatus,
      assetId: 'product.world_state', navHref: '/m5#m5RetreatRadar',
    },
    {
      id: 'call_qqq_levels', name: '下一关键生死价位',
      value: qqqClose ? `现 $${qqqClose.toFixed(1)} · MA200 $${qqqMa200 ? qqqMa200.toFixed(0) : '--'} · MA20 $${qqqMa20 ? qqqMa20.toFixed(0) : '--'}` : '数据欠缺',
      threshold: '跌破 MA20 触发技术硬红线',
      status: maItem ? nodeStatusFromCond(maItem) : 'missing',
      assetId: 'derived.m5_state', navHref: '/m5#m5Levels',
    },
  ];

  return {
    id: 'qqq',
    name: 'QQQ 大盘全链路预警地图',
    status: overallStatus,
    verdict: radar?.headline || '全站多维指标实时联动研判',
    advice: radar?.advice || '严守 M5+ 与撤退雷达仓位纪律',
    layers: [
      { id: 'L1', title: '1. 宏观与利率气候', nodes: l1 },
      { id: 'L2', title: '2. 波动率与情绪反指', nodes: l2 },
      { id: 'L3', title: '3. 微观结构与资金流', nodes: l3 },
      { id: 'L4', title: '4. 核心量化策略引擎', nodes: l4 },
      { id: 'L5', title: '5. QQQ 最终大脑裁决', nodes: l5 },
    ],
  };
}

function buildEtfAlertChain({ etfRaw, world, radar }) {
  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const byCode = new Map(etfs.map((e) => [String(e.code), e]));
  const v2 = etfRaw?.forecastV2 || {};
  const v1 = etfRaw?.forecast || {};
  const src = v2.sources || {};

  const getPrem = (code) => {
    const e = byCode.get(code);
    return e ? num(e.premiumPct, num(e.navPremiumPct)) : null;
  };
  const p100 = getPrem('513100');
  const p300 = getPrem('513300');
  const p509 = getPrem('159509');
  const spread = p100 !== null && p300 !== null ? Math.round((p100 - p300) * 100) / 100 : null;

  const qqq1d = num(v2.qqq1dPct ?? v1.qqq1dPct);
  const qqqLatest = num(v2.qqqLatest ?? v1.qqqLatest);
  const extDelta = num(src.qqqExtended?.extDeltaPct);
  const nqChg = num(src.nq00y?.chgPct);
  const fxChg = num(src.usdcny?.chgPct ?? etfRaw?.analytics?.usdcny?.chgPct);
  const l1 = [
    {
      id: 'etf_qqq_anchor', name: 'QQQ 常规收盘基准',
      value: qqqLatest !== null ? `$${qqqLatest.toFixed(2)} (${fmtPct(qqq1d, 2)})` : '数据欠缺',
      threshold: '美股隔夜基准锚',
      status: qqqLatest === null ? 'missing' : (Math.abs(qqq1d || 0) >= 1.5 ? 'warn' : 'ok'),
      assetId: 'raw.bars.qqq_1d', navHref: '/etf#etfForecastModule',
    },
    {
      id: 'etf_ext_nq', name: 'QQQ 夜盘 + NQ00Y 期货',
      value: v2.usHolidayClosed ? '美股休市(切境内独立定价)' : `夜盘 ${fmtPct(extDelta, 2)} · 期货 ${fmtPct(nqChg, 2)}`,
      threshold: '双擎海外增量',
      status: v2.usHolidayClosed ? 'warn' : (extDelta === null && nqChg === null ? 'missing' : (Math.abs(nqChg || 0) >= 1.0 ? 'warn' : 'ok')),
      assetId: 'derived.etf_forecast_v2', navHref: '/etf#etfForecastModule',
    },
    {
      id: 'etf_lof161130', name: '161130 场内均价因子',
      value: src.lof161130?.available ? `涨跌 ${fmtPct(src.lof161130.chgPct, 2)} (有效)` : '非盘中/休市待机',
      threshold: '盘中境内实时均价锚',
      status: src.lof161130?.available ? 'ok' : 'warn',
      assetId: 'std.etf.peers_market', navHref: '/etf#etfPeersModule',
    },
    {
      id: 'etf_fx', name: 'USD/CNY 汇率传导',
      value: fxChg !== null ? fmtPct(fxChg, 2) : '沿用昨收',
      threshold: '汇率换算修正',
      status: fxChg !== null ? 'ok' : 'warn',
      assetId: 'std.etf.nasdaq_core', navHref: '/etf#etfForecastModule',
    },
  ];

  const mkEtfNode = (code, name, warnLine) => {
    const e = byCode.get(code);
    const prem = getPrem(code);
    const price = num(e?.price);
    const st = prem === null ? 'missing' : (prem >= warnLine ? 'hit' : prem >= warnLine - 2.5 ? 'warn' : 'ok');
    return {
      id: `etf_${code}`,
      name: `${name} (${code})`,
      value: prem !== null ? `¥${price ? price.toFixed(3) : '--'} · 溢价 +${prem.toFixed(2)}%` : '数据欠缺',
      threshold: `警戒线 ${warnLine}%`,
      status: st,
      assetId: 'std.etf.nasdaq_core',
      navHref: '/etf#etfCardsGrid',
    };
  };
  const l2 = [
    mkEtfNode('513100', '国泰纳指', 18),
    mkEtfNode('513300', '华夏纳指', 16),
    mkEtfNode('159509', '纳指科技', 20),
    {
      id: 'etf_spread', name: '国泰−华夏溢价差',
      value: spread !== null ? `${spread > 0 ? '+' : ''}${spread.toFixed(2)}pp` : '数据欠缺',
      threshold: '|价差| ≥ 3pp 套利偏离',
      status: spread === null ? 'missing' : (Math.abs(spread) >= 3 ? 'hit' : Math.abs(spread) >= 1.8 ? 'warn' : 'ok'),
      assetId: 'std.etf.nasdaq_core', navHref: '/etf#etfCardsGrid',
    },
  ];

  const v1Count = Array.isArray(v1.items) ? v1.items.length : 0;
  const v2Count = Array.isArray(v2.items) ? v2.items.length : 0;
  const killHigh = [p100, p300, p509].filter((x) => x !== null && x >= 18).length;
  const l3 = [
    {
      id: 'etf_v1_ro', name: 'V1 经典预判 (冻结只读)',
      value: v1Count ? `已产出 ${v1Count} 标的区间` : '待更新',
      threshold: '零改动基准对照',
      status: v1Count ? 'ok' : 'missing',
      assetId: 'derived.etf_forecast_v1', navHref: '/etf#etfForecastModule',
    },
    {
      id: 'etf_v2_eng', name: 'V2 多因子双擎预判',
      value: v2Count ? `${v2.engineVersion || 'v2'} · ${v2Count} 标的` : '待更新',
      threshold: '含溢价回归与 161130 因子',
      status: v2Count ? 'ok' : 'missing',
      assetId: 'derived.etf_forecast_v2', navHref: '/etf#etfDiffBox',
    },
    {
      id: 'etf_kill5d', name: '5 日杀溢价通道风险',
      value: killHigh > 0 ? `${killHigh}/3 标的处高溢价区` : '温和区间',
      threshold: '溢价 ≥18% 随时杀估值',
      status: killHigh >= 2 ? 'hit' : killHigh === 1 ? 'warn' : (etfs.length ? 'ok' : 'missing'),
      assetId: 'std.etf.nasdaq_core', navHref: '/etf#etfKillCard',
    },
  ];

  const ceilingCount = [
    p100 !== null && p100 >= 18,
    p300 !== null && p300 >= 16,
    p509 !== null && p509 >= 20,
  ].filter(Boolean).length;
  const lowestCode = world?.coreSignals?.etf?.lowestPremCode || (p300 !== null && (p100 === null || p300 <= p100) ? '513300' : '513100');
  const etfStatus = ceilingCount >= 2 ? 'hit' : ceilingCount === 1 ? 'warn' : (etfs.length ? 'ok' : 'missing');
  const l4 = [
    {
      id: 'call_etf_ceiling', name: '三标的追高风控结论',
      value: ceilingCount > 0 ? `${ceilingCount}/3 触及天花板 · 严禁追高` : '走廊内平稳运行',
      threshold: `当前相对低溢价：${lowestCode || '--'}`,
      status: etfStatus,
      assetId: 'std.etf.nasdaq_core', navHref: '/etf#etfVerdictCard',
    },
    {
      id: 'call_etf_deleverage', name: '联动 QQQ 减融窗口',
      value: (radar?.totalScore >= 35 && killHigh > 0) ? '高溢价+高风险=极佳还融窗口' : '常规持有观察',
      threshold: '撤退分≥35 且溢价≥18%',
      status: (radar?.totalScore >= 60 && killHigh > 0) ? 'hit' : (radar?.totalScore >= 35 && killHigh > 0) ? 'warn' : 'ok',
      assetId: 'derived.retreat_radar', navHref: '/m5#m5RetreatRadar',
    },
  ];

  return {
    id: 'etf',
    name: '纳指三 ETF 全链路预警地图（513100 / 513300 / 159509）',
    status: etfStatus,
    verdict: ceilingCount > 0 ? `${ceilingCount} 只核心 ETF 触及溢价警戒线，严禁追高；相对低溢价优先关注 ${lowestCode}` : '三标的位于合理溢价走廊，按 V2 预判节奏跟踪',
    advice: (radar?.totalScore >= 60 && killHigh > 0)
      ? '结合 QQQ 红灯清融信号，优先借 513300/513100 高溢价分批卖券还款降杠杆，绝不追买 159509 超高溢价筹码。'
      : `优先对照 V1/V2 实时差异与 5 日杀溢价通道，需要配置时优先低溢价标的（当前 ${lowestCode}）。`,
    layers: [
      { id: 'L1', title: '1. 海外基准与定价锚', nodes: l1 },
      { id: 'L2', title: '2. 境内三标的溢价走廊', nodes: l2 },
      { id: 'L3', title: '3. 预判与杀溢价模型', nodes: l3 },
      { id: 'L4', title: '4. 三 ETF 操盘裁决', nodes: l4 },
    ],
  };
}

module.exports = { buildQqqAlertChain, buildEtfAlertChain };
