'use strict';

/**
 * AI-Native 指标大脑、全链路预警地图与报表大脑核心引擎（lib/ai/indicator-brain.js）
 *
 * 零新增外部网络请求：全量聚合本地 DataBus / SQLite 物理底仓、WorldState 与撤退雷达，
 * 为工厂大脑（/factory）、AI 哨兵（autopilot.js）、全站抽屉与企业微信提供单一事实来源：
 *   1. qqqChain：QQQ 大盘 5 层传导预警链路（宏观利率 → 波动情绪 → 微观资金 → 量化策略 → 仓位裁决）
 *   2. etfChain：纳指三 ETF 4 层预警链路（海外锚 → 境内溢价走廊 → V1冻结/V2预测与杀溢价 → 逐标操盘）
 *   3. marketAlerts[]：全站大盘/标的实时预警（自带可回溯 evidenceChain[]、counterEvidence[]、原 Tab 导航）
 *   4. executiveReport：实时投研决策总报（五维热力表、多空分歧表、纪律动作清单与 Markdown 研报）
 */

const dataBus = require('../data/data-bus');
const { buildWorldState } = require('../data/fact-snapshot');
const { buildRetreatRadar } = require('../strategies/retreat-radar');
const { buildCioDesk } = require('./cio-desk');

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function fmtPct(v, digits = 1) {
  const n = num(v);
  if (n === null) return '--';
  return `${n > 0 ? '+' : ''}${n.toFixed(digits)}%`;
}

function nodeStatusFromCond(cond) {
  if (!cond) return 'missing';
  if (cond.status === 'hit') return 'hit';
  if (cond.status === 'warn') return 'warn';
  if (cond.status === 'missing' || cond.status === 'unconfigured') return 'missing';
  return 'ok';
}

/* ==================== 1. 构建 QQQ 大盘 5 层传导预警地图 ==================== */

function buildQqqAlertChain({ radar, world, liq, lead, vol, cta, rally, q3, cdQqq }) {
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

  // Layer 1: 宏观与利率气候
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

  // Layer 2: 波动率与情绪反指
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

  // Layer 3: 微观结构与资金流
  const rally10 = rally?.windows?.['10'] || null;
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

  // Layer 4: 核心量化策略引擎
  const radarScore = num(radar?.totalScore);
  const m5Tier = num(s.m5_tier?.tier);
  const q3Avg = num(s.qqq_top3?.avgExposurePct);
  const cdScore = num(cdQqq?.score ?? s.chandong_qqq?.score);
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
      value: cdScore !== null ? `${cdScore}分 · ${cdQqq?.stance || s.chandong_qqq?.stance || '--'}` : '数据欠缺',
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

  // Layer 5: 最终 QQQ 大脑裁决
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

  const layers = [
    { id: 'L1', title: '1. 宏观与利率气候', nodes: l1 },
    { id: 'L2', title: '2. 波动率与情绪反指', nodes: l2 },
    { id: 'L3', title: '3. 微观结构与资金流', nodes: l3 },
    { id: 'L4', title: '4. 核心量化策略引擎', nodes: l4 },
    { id: 'L5', title: '5. QQQ 最终大脑裁决', nodes: l5 },
  ];

  return {
    id: 'qqq',
    name: 'QQQ 大盘全链路预警地图',
    status: overallStatus,
    verdict: radar?.headline || '全站多维指标实时联动研判',
    advice: radar?.advice || '严守 M5+ 与撤退雷达仓位纪律',
    layers,
  };
}

/* ==================== 2. 构建纳指三 ETF 4 层预警链路地图 ==================== */

function buildEtfAlertChain({ etfRaw, world, radar }) {
  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const byCode = new Map(etfs.map((e) => [String(e.code), e]));
  const v2 = etfRaw?.forecastV2 || {};
  const v1 = etfRaw?.forecast || {};
  const src = v2.sources || {};
  const kill5d = etfRaw?.kill5d || {};

  const getPrem = (code) => {
    const e = byCode.get(code);
    return e ? num(e.premiumPct, num(e.navPremiumPct)) : null;
  };
  const p100 = getPrem('513100');
  const p300 = getPrem('513300');
  const p509 = getPrem('159509');
  const spread = p100 !== null && p300 !== null ? Math.round((p100 - p300) * 100) / 100 : null;

  // Layer 1: 海外定价锚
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

  // Layer 2: 境内三标的实盘与溢价走廊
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

  // Layer 3: 预测与杀溢价风控模型（V1 冻结只读展示）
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

  // Layer 4: 三 ETF 操盘裁决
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

  const layers = [
    { id: 'L1', title: '1. 海外基准与定价锚', nodes: l1 },
    { id: 'L2', title: '2. 境内三标的溢价走廊', nodes: l2 },
    { id: 'L3', title: '3. 预判与杀溢价模型', nodes: l3 },
    { id: 'L4', title: '4. 三 ETF 操盘裁决', nodes: l4 },
  ];

  return {
    id: 'etf',
    name: '纳指三 ETF 全链路预警地图（513100 / 513300 / 159509）',
    status: etfStatus,
    verdict: ceilingCount > 0 ? `${ceilingCount} 只核心 ETF 触及溢价警戒线，严禁追高；相对低溢价优先关注 ${lowestCode}` : '三标的位于合理溢价走廊，按 V2 预判节奏跟踪',
    advice: (radar?.totalScore >= 60 && killHigh > 0)
      ? '结合 QQQ 红灯清融信号，优先借 513300/513100 高溢价分批卖券还款降杠杆，绝不追买 159509 超高溢价筹码。'
      : `优先对照 V1/V2 实时差异与 5 日杀溢价通道，需要配置时优先低溢价标的（当前 ${lowestCode}）。`,
    layers,
  };
}

/* ==================== 3. 生成带完整可回溯 evidenceChain[] 的大盘预警 ==================== */

function buildMarketAlerts({ radar, world, etfRaw, rally, retail }) {
  const alerts = [];
  const s = world?.coreSignals || {};
  const cons = world?.consensus || { bullish: 0, neutral: 0, bearish: 0, conflictScore: 0 };
  const dims = Array.isArray(radar?.dimensions) ? radar.dimensions : [];

  // 预警 1：QQQ 撤退雷达（≥35 橙灯 / ≥60 红灯 / ≥75 黑灯）
  if (radar && Number.isFinite(radar.totalScore) && radar.totalScore >= 35) {
    const sev = radar.totalScore >= 60 ? 'P0' : 'P1';
    const evidenceChain = dims.map((d, idx) => {
      const topHits = (d.items || []).filter((i) => i.points > 0).map((i) => `${i.title.split('(')[0].trim()}: ${i.reading} (+${i.points})`).join('；');
      return {
        step: idx + 1,
        stage: d.name,
        assetId: d.id === 'macro' ? 'std.macro.liquidity' : d.id === 'trend' ? 'derived.m5_state' : d.id === 'micro' ? 'std.leading.structure' : d.id === 'premium_account' ? 'std.etf.nasdaq_core' : 'std.sentiment.cnn_fng',
        metric: `${d.name} (${d.weightPct}%)`,
        value: topHits || '本维安全/未触发',
        rule: `权重 ${d.maxScore} 分`,
        status: d.score >= d.maxScore * 0.6 ? 'hit' : d.score > 0 ? 'warn' : 'ok',
        contribution: `+${d.score}/${d.maxScore}分`,
        navHref: d.id === 'macro' ? '/liquidity#liqCurve' : d.id === 'micro' ? '/leading#leadSemi' : d.id === 'premium_account' ? '/etf#etfCardsGrid' : '/m5#m5RetreatRadar',
      };
    });
    const counterEvidence = [];
    const creditItem = dims[0]?.items?.find((i) => i.id === 'credit_spread');
    const netItem = dims[0]?.items?.find((i) => i.id === 'fed_net_liq');
    const vixItem = dims[1]?.items?.find((i) => i.id === 'vix_term');
    if (creditItem?.status === 'safe') counterEvidence.push(`信用利差未恶化（${creditItem.reading}），非系统性信用危机`);
    if (netItem?.status === 'safe') counterEvidence.push(`Fed 净流动性仍正增长（${netItem.reading}），底仓流动性托底`);
    if (vixItem?.status === 'safe') counterEvidence.push(`VIX 期限结构未倒挂（${vixItem.reading}），尚未发生恐慌踩踏`);

    alerts.push({
      id: 'mkt:qqq:retreat_radar',
      track: 'market',
      line: 'qqq',
      severity: sev,
      title: `QQQ 本次反弹撤退雷达 ${radar.totalScore}/100 分（${radar.tier?.pill || ''}）`,
      summary: `${radar.headline}（${radar.alertPill}，共 ${radar.triggeredCount}/${radar.totalConditions} 项条件触发）`,
      score: radar.totalScore,
      threshold: '≥35 橙灯压融 / ≥60 红灯清融 / ≥75 黑灯对冲',
      evidenceChain,
      counterEvidence,
      recommendedActions: [
        radar.advice,
        '点击下方「导航至撤退雷达」可复核 16 项明细并配置个人两融维保比例实时试算',
      ],
      navHref: '/m5#m5RetreatRadar',
      lineageAssetId: 'derived.retreat_radar',
    });
  }

  // 预警 2：纳指三 ETF 溢价天花板与杀溢价风险
  const etfs = Array.isArray(etfRaw?.etfs) ? etfRaw.etfs : [];
  const ceilings = [];
  const rules = [
    { code: '513100', name: '国泰纳指', warn: 18 },
    { code: '513300', name: '华夏纳指', warn: 16 },
    { code: '159509', name: '纳指科技', warn: 20 },
  ];
  for (const r of rules) {
    const row = etfs.find((e) => String(e.code) === r.code);
    const prem = row ? num(row.premiumPct, num(row.navPremiumPct)) : null;
    if (prem !== null && prem >= r.warn) ceilings.push({ ...r, prem, price: num(row.price) });
  }
  if (ceilings.length) {
    alerts.push({
      id: 'mkt:etf:premium_ceiling',
      track: 'market',
      line: 'etf',
      severity: ceilings.length >= 2 ? 'P0' : 'P1',
      title: `纳指 ETF 高溢价警戒：${ceilings.map((c) => `${c.name}(+${c.prem.toFixed(1)}%)`).join(' / ')}`,
      summary: `${ceilings.length} 只核心场内纳指 ETF 突破溢价天花板，短期杀溢价回归风险显著抬升`,
      score: Math.round(Math.max(...ceilings.map((c) => c.prem))),
      threshold: '513100≥18% / 513300≥16% / 159509≥20%',
      evidenceChain: ceilings.map((c, idx) => ({
        step: idx + 1,
        stage: `场内溢价 · ${c.code}`,
        assetId: 'std.etf.nasdaq_core',
        metric: `${c.name} (${c.code}) 实时溢价`,
        value: `现价 ¥${c.price ? c.price.toFixed(3) : '--'} · 溢价 +${c.prem.toFixed(2)}%`,
        rule: `≥ ${c.warn}% 天花板警戒`,
        status: 'hit',
        contribution: `超线 +${(c.prem - c.warn).toFixed(2)}pp`,
        navHref: '/etf#etfCardsGrid',
      })),
      counterEvidence: [
        '高溢价阶段若同时叠加美股强趋势，溢价可能高位钝化，但新开仓盈亏比极差',
      ],
      recommendedActions: [
        '严禁在溢价天花板上方追买；已有融资仓位可借高溢价分批卖券还款降低杠杆',
        '若确需调仓，优先关注三标的中相对最低溢价标的，对照 /etf 模块 5 日杀溢价通道',
      ],
      navHref: '/etf#etfKillCard',
      lineageAssetId: 'std.etf.nasdaq_core',
    });
  }

  // 预警 3：期权与市场情绪极端反指（CBOE Put/Call ≥ 75 或 CNN ≥ 75 或 东财股吧狂热）
  const pcoItem = dims[4]?.items?.find((i) => i.id === 'cboe_putcall');
  const fngItem = dims[4]?.items?.find((i) => i.id === 'cnn_fng');
  const gubaItem = dims[4]?.items?.find((i) => i.id === 'guba_fomo');
  if (pcoItem?.status === 'hit' || fngItem?.status === 'hit' || gubaItem?.status === 'hit') {
    const chain = [];
    if (pcoItem) chain.push({ step: 1, stage: '期权反指', assetId: 'std.sentiment.cnn_fng', metric: 'CBOE Put/Call (CNN)', value: pcoItem.reading, rule: '≥75 极度贪婪', status: nodeStatusFromCond(pcoItem), contribution: `+${pcoItem.points}/3分`, navHref: '/vol#fngHero' });
    if (fngItem) chain.push({ step: 2, stage: '情绪总分', assetId: 'std.sentiment.cnn_fng', metric: 'CNN 恐慌贪婪', value: fngItem.reading, rule: '>75 撤退区', status: nodeStatusFromCond(fngItem), contribution: `+${fngItem.points}/4分`, navHref: '/m5#pulse' });
    if (gubaItem) chain.push({ step: 3, stage: '境内散户', assetId: 'std.sentiment.retail_guba', metric: '东财股吧(境内直连)', value: gubaItem.reading, rule: '亢奋≥22%', status: nodeStatusFromCond(gubaItem), contribution: `+${gubaItem.points}/3分`, navHref: '/m5#m5RetreatRadar' });

    alerts.push({
      id: 'mkt:sentiment:extreme_greed',
      track: 'market',
      line: 'qqq',
      severity: 'P1',
      title: `期权/情绪反指过热：${pcoItem?.status === 'hit' ? `CBOE Put/Call ${pcoItem.reading}` : '散户情绪进入高位警戒'}`,
      summary: '期权市场看涨押注极度拥挤，历史上反弹末段常先由期权贪婪见顶再传导至现货回撤',
      score: dims[4]?.score ?? null,
      threshold: 'Put/Call ≥75 或 CNN ≥75 或 股吧亢奋 ≥22%',
      evidenceChain: chain,
      counterEvidence: gubaItem?.status === 'safe'
        ? [`境内东财股吧尚未见顶狂热（${gubaItem.reading}），情绪过热主要集中在海外期权端`]
        : [],
      recommendedActions: [
        '警惕高位追涨 Call 盘获利了结引发的急回撤，反弹逢高兑现杠杆筹码',
      ],
      navHref: '/vol#fngHero',
      lineageAssetId: 'std.sentiment.cnn_fng',
    });
  }

  // 预警 4：微观结构背离（SOXX 破 MA60 & Mag7 掉队）
  const soxxItem = dims[2]?.items?.find((i) => i.id === 'soxx_ma60');
  const aiItem = dims[2]?.items?.find((i) => i.id === 'ai_leaders_ma60');
  const brItem = dims[2]?.items?.find((i) => i.id === 'breadth_narrow');
  if (soxxItem?.status === 'hit' && (aiItem?.status === 'hit' || brItem?.status === 'warn' || brItem?.status === 'hit')) {
    alerts.push({
      id: 'mkt:micro:semi_divergence',
      track: 'market',
      line: 'qqq',
      severity: 'P1',
      title: '微观领涨结构背离：半导体 SOXX 与 AI 核心龙头弱于 MA60',
      summary: '指数虽有反弹，但纳指最核心的半导体先锋与权重龙头未能共振修复，谨防弱反抽二次探底',
      score: dims[2]?.score ?? null,
      threshold: 'SOXX 破 MA60 且 AI 龙头/内部广度同步走弱',
      evidenceChain: [
        { step: 1, stage: '半导体先行', assetId: 'std.leading.structure', metric: 'SOXX 相对 MA60', value: soxxItem.reading, rule: '破 MA60 走弱', status: 'hit', contribution: `+${soxxItem.points}/7分`, navHref: '/leading#leadSemi' },
        { step: 2, stage: '核心龙头', assetId: 'std.leading.structure', metric: 'NVDA / Mag7 站位', value: aiItem?.reading || '--', rule: '半数以下站上 MA60', status: nodeStatusFromCond(aiItem), contribution: `+${aiItem?.points || 0}/7分`, navHref: '/leading#leadMag7' },
        { step: 3, stage: '市场广度', assetId: 'std.leading.structure', metric: 'QQQE − QQQ 20日', value: brItem?.reading || '--', rule: '等权跑输权重', status: nodeStatusFromCond(brItem), contribution: `+${brItem?.points || 0}/6分`, navHref: '/leading#leadBreadth' },
      ],
      counterEvidence: ['若后续 SOXX 重新放量收复 MA60 且 NVDA 企稳，则背离告警自动解除'],
      recommendedActions: [
        '半导体未收复 MA60 前不轻言趋势反转，维持防御性仓位上限，关注 SOXX 支撑位是否失守',
      ],
      navHref: '/leading#leadVerdict',
      lineageAssetId: 'std.leading.structure',
    });
  }

  // 预警 5：全站策略剧烈多空分歧（conflictScore ≥ 0.45）
  if (cons.conflictScore >= 0.45) {
    const bullNames = Object.entries(s).filter(([, v]) => v && v.signal === 'bullish').map(([k]) => k);
    const bearNames = Object.entries(s).filter(([, v]) => v && v.signal === 'bearish').map(([k]) => k);
    alerts.push({
      id: 'mkt:consensus:conflict',
      track: 'market',
      line: 'macro',
      severity: cons.conflictScore >= 0.6 ? 'P1' : 'P2',
      title: `全站策略剧烈分歧（冲突度 ${cons.conflictScore} · 多 ${cons.bullish} vs 空 ${cons.bearish}）`,
      summary: '不同周期/维度模型给出相反方向信号，属于典型高噪震荡切换期，切忌单边满仓押注',
      score: Math.round(cons.conflictScore * 100),
      threshold: '冲突度 ≥ 0.45',
      evidenceChain: [
        { step: 1, stage: '看多阵营', assetId: 'product.world_state', metric: `多头策略 (${cons.bullish})`, value: bullNames.join(', ') || '无', rule: '偏向顺势', status: 'ok', contribution: `${cons.bullish} 票`, navHref: '/m5#m5StrategyLab' },
        { step: 2, stage: '看空/防守阵营', assetId: 'product.world_state', metric: `防守策略 (${cons.bearish})`, value: bearNames.join(', ') || '无', rule: '偏向防守', status: 'hit', contribution: `${cons.bearish} 票`, navHref: '/m5#m5RetreatRadar' },
      ],
      counterEvidence: ['中性观望策略占 ' + cons.neutral + ' 票，市场正等待关键均线或宏观数据选边'],
      recommendedActions: [
        '冲突期只用底仓应对、严控融资杠杆，等待多空共振方向明朗后再调仓',
      ],
      navHref: '/m5#m5StrategyLab',
      lineageAssetId: 'product.world_state',
    });
  }

  // 预警 6：上涨驱动力空头回补占比过高（伪反弹）
  const sc10 = num(rally?.windows?.['10']?.shortCoverPct);
  if (sc10 !== null && sc10 >= 65) {
    alerts.push({
      id: 'mkt:rally:short_cover',
      track: 'market',
      line: 'qqq',
      severity: 'P1',
      title: `上涨驱动力预警：近 10 日空头回补占比 ${sc10.toFixed(1)}%（谨防伪反弹）`,
      summary: '本轮反弹主要由空头平仓驱动而非增量机构买盘入场，回补结束后易出现动能衰减',
      score: Math.round(sc10),
      threshold: '空头回补占比 ≥ 65%',
      evidenceChain: [
        { step: 1, stage: '动能拆解', assetId: 'derived.rally_driver', metric: '10日空头回补 vs 新增买盘', value: `回补 ${sc10.toFixed(1)}% / 新增 ${(100 - sc10).toFixed(1)}%`, rule: '≥65% 偏脆弱', status: 'hit', contribution: '主因', navHref: '/m5#m5RallyDriver' },
      ],
      counterEvidence: [],
      recommendedActions: ['切勿把空头回补反弹误判为新主升浪，逢高降杠杆为主'],
      navHref: '/m5#m5RallyDriver',
      lineageAssetId: 'derived.rally_driver',
    });
  }

  // 按严重级别 P0 > P1 > P2 排序
  const rank = { P0: 0, P1: 1, P2: 2 };
  alerts.sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));
  return alerts;
}

/* ==================== 4. 报表大脑：生成实时全站投研总报与 Markdown ==================== */

function buildExecutiveReport({ qqqChain, etfChain, marketAlerts, radar, world, cioDesk }) {
  const cons = world?.consensus || { bullish: 0, neutral: 0, bearish: 0, conflictScore: 0 };
  const p0 = marketAlerts.filter((a) => a.severity === 'P0');
  const p1 = marketAlerts.filter((a) => a.severity === 'P1');
  const dims = Array.isArray(radar?.dimensions) ? radar.dimensions : [];

  const scoreRows = dims.map((d) => ({
    dimension: d.name,
    weightPct: d.weightPct,
    score: d.score,
    maxScore: d.maxScore,
    tone: d.tone,
    badge: d.badge,
    note: d.note,
  }));

  const actionChecklist = [];
  for (const a of marketAlerts.slice(0, 4)) {
    if (a.recommendedActions && a.recommendedActions[0]) {
      actionChecklist.push({
        severity: a.severity,
        line: a.line.toUpperCase(),
        action: a.recommendedActions[0],
        navHref: a.navHref,
      });
    }
  }
  if (!actionChecklist.length) {
    actionChecklist.push({
      severity: 'OK',
      line: 'ALL',
      action: '当前全站大盘与 ETF 未触发高危红线，维持既定 M5+ 与 QQQ 三策略纪律仓位。',
      navHref: '/m5',
    });
  }

  const day = world?.day || new Date().toISOString().slice(0, 10);
  const regime = cioDesk?.macroRegime;
  const alloc = cioDesk?.cioAllocation;
  const qRadar = cioDesk?.quantRadar;
  const stressHits = (cioDesk?.contagionChains || []).filter((c) => c.status === 'hit' || c.status === 'warn');
  const mdLines = [
    `# 落雨 AI 工厂大脑 · 投研决策总报（${day}）`,
    '',
    `- **宏观政体象限**：${regime ? `${regime.name}（增长 ${regime.growthScore} / 利率压 ${regime.ratePressureScore}）` : '--'}`,
    `- **CIO 统一配仓**：美股纪律敞口 **${alloc ? `${alloc.recommendedUsBeta.toFixed(2)}x` : '--'}**（Vol-Target 弹性参考 ${alloc ? `${alloc.volTargetReferenceBeta.toFixed(2)}x` : '--'} · ${alloc?.radarCapLabel || '--'}）`,
    `- **QQQ 总定调**：${qqqChain.verdict}（撤退雷达 **${radar?.totalScore ?? '--'}/100** · ${radar?.tier?.pill || '--'}）`,
    `- **纳指三 ETF 定调**：${etfChain.verdict}`,
    `- **全站策略共识**：多 ${cons.bullish} / 中 ${cons.neutral} / 空 ${cons.bearish}（冲突度 ${cons.conflictScore}）`,
    `- **实时大盘预警**：P0 高危 ${p0.length} 条 · P1 重点 ${p1.length} 条 · 共 ${marketAlerts.length} 条`,
    '',
    '## 一、华尔街 CIO 宏观拆解与跨市场暗线',
    ...(regime ? [`- **利率拆解**：${regime.decomposition.driverNote}`, `- **政体战术**：${regime.playbook}`] : []),
    ...(alloc ? [`- **美股账户指令**：${alloc.usAccountDirective}`] : []),
    ...stressHits.map((c) => `- **[${c.status === 'hit' ? '高危暗线' : '观察暗线'} ${c.score}/100] ${c.name}**：${c.reading}`),
    ...(qRadar && Array.isArray(qRadar.cards) ? [
      '',
      '### 华尔街量化微结构补盲（物理日线底仓直算）',
      ...qRadar.cards.map((c) => `- **${c.name}**（${c.status}）：${c.reading}`),
    ] : []),
    '',
    '## 二、五维风险雷达总表',
    '| 维度 | 权重 | 风险分 | 实时状态 | 一句话研判 |',
    '|---|---:|---:|---|---|',
    ...scoreRows.map((r) => `| ${r.dimension} | ${r.weightPct}% | ${r.score}/${r.maxScore} | ${r.badge} | ${r.note} |`),
    '',
    '## 三、大盘与标的预警及核心证据链',
    ...(marketAlerts.length
      ? marketAlerts.flatMap((a) => [
          `### [${a.severity}] ${a.title}`,
          `- 摘要：${a.summary}`,
          ...a.evidenceChain.slice(0, 5).map((e) => `  - 证据 ${e.step}（${e.stage}）：${e.metric} = **${e.value}**（门禁 ${e.rule} · ${e.contribution}）`),
          `- 建议动作：${(a.recommendedActions || [])[0] || '--'}`,
          '',
        ])
      : ['- 当前无触发大盘高危预警。', '']),
    '## 四、今日操盘纪律清单',
    ...actionChecklist.map((c, idx) => `${idx + 1}. **[${c.severity} · ${c.line}]** ${c.action}`),
  ];

  return {
    day,
    generatedAt: new Date().toISOString(),
    headline: qqqChain.verdict,
    etfHeadline: etfChain.verdict,
    retreatScore: radar?.totalScore ?? null,
    retreatTier: radar?.tier?.pill || '--',
    consensus: cons,
    alertCounts: { p0: p0.length, p1: p1.length, total: marketAlerts.length },
    scoreRows,
    actionChecklist,
    markdown: mdLines.join('\n'),
  };
}

/* ==================== 主入口：组装完整指标大脑 ==================== */

function buildIndicatorBrain(opts = {}) {
  const world = opts.world || buildWorldState();
  const radar = opts.radar || buildRetreatRadar();
  const liq = opts.liq !== undefined ? opts.liq : dataBus.readAsset('std.macro.liquidity').data;
  const fed = opts.fed !== undefined ? opts.fed : dataBus.readAsset('std.macro.fed').data;
  const bb = opts.bb !== undefined ? opts.bb : dataBus.readAsset('std.macro.buybacks').data;
  const comm = opts.comm !== undefined ? opts.comm : dataBus.readAsset('std.macro.commodities').data;
  const lead = opts.lead !== undefined ? opts.lead : dataBus.readAsset('std.leading.structure').data;
  const vol = opts.vol !== undefined ? opts.vol : dataBus.readAsset('std.vol.snapshot').data;
  const etfRaw = opts.etfRaw !== undefined ? opts.etfRaw : dataBus.readAsset('std.etf.nasdaq_core').data;
  const cta = opts.cta !== undefined ? opts.cta : dataBus.readAsset('derived.cta').data;
  const rally = opts.rally !== undefined ? opts.rally : dataBus.readAsset('derived.rally_driver').data;
  const m5 = opts.m5 !== undefined ? opts.m5 : dataBus.readAsset('derived.m5_state').data;
  const q3 = opts.q3 !== undefined ? opts.q3 : dataBus.readAsset('derived.qqq_top3').data;
  const cdQqq = opts.cdQqq !== undefined ? opts.cdQqq : (require('../db').kvGet('chandong-sym-QQQ')?.value || null);
  const retail = opts.retail !== undefined ? opts.retail : dataBus.readAsset('std.sentiment.retail_guba').data;

  const qqqChain = buildQqqAlertChain({ radar, world, liq, lead, vol, cta, rally, q3, cdQqq });
  const etfChain = buildEtfAlertChain({ etfRaw, world, radar });
  const cioDesk = buildCioDesk({ world, radar, liq, fed, bb, vol, comm, cta, etfRaw, m5, q3 });

  const baseAlerts = buildMarketAlerts({ radar, world, etfRaw, rally, retail });
  // 合并华尔街跨市场高危暗线预警（避免和已有纯溢价告警重复）
  const extraHidden = (cioDesk.hiddenAlerts || []).filter((h) => h.id !== 'mkt:cio:chain_carry_etf_squeeze' || !baseAlerts.some((b) => b.id === 'mkt:etf:premium_ceiling'));
  const rank = { P0: 0, P1: 1, P2: 2 };
  const marketAlerts = [...baseAlerts, ...extraHidden].sort((a, b) => (rank[a.severity] ?? 9) - (rank[b.severity] ?? 9));

  const executiveReport = buildExecutiveReport({ qqqChain, etfChain, marketAlerts, radar, world, cioDesk });

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf: world.asOf,
    day: world.day,
    session: world.session,
    qqqChain,
    etfChain,
    cioDesk,
    marketAlerts,
    executiveReport,
    summary: {
      qqqStatus: qqqChain.status,
      etfStatus: etfChain.status,
      retreatScore: radar?.totalScore ?? null,
      retreatTier: radar?.tier?.pill || '--',
      macroRegimeKey: cioDesk.macroRegime.key,
      macroRegimeName: cioDesk.macroRegime.name,
      cioTargetBeta: cioDesk.cioAllocation.recommendedUsBeta,
      cioVolRefBeta: cioDesk.cioAllocation.volTargetReferenceBeta,
      hiddenStressHits: (cioDesk.contagionChains || []).filter((c) => c.status === 'hit').length,
      p0Alerts: executiveReport.alertCounts.p0,
      p1Alerts: executiveReport.alertCounts.p1,
      totalMarketAlerts: marketAlerts.length,
      opsStaleCount: (world?.opsHealth?.staleCoreModules || []).length,
    },
  };
}

module.exports = {
  buildIndicatorBrain,
  buildQqqAlertChain,
  buildEtfAlertChain,
  buildMarketAlerts,
  buildExecutiveReport,
};
