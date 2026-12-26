'use strict';

/**
 * 大盘可回溯预警组装与统一去重排序子模块（lib/ai/brain/alerts.js）
 */

const { num, nodeStatusFromCond } = require('./shared');

const SEV_RANK = { P0: 0, P1: 1, P2: 2 };

function buildMarketAlerts({ radar, world, etfRaw, rally }) {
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
      counterEvidence: ['高溢价阶段若同时叠加美股强趋势，溢价可能高位钝化，但新开仓盈亏比极差'],
      recommendedActions: [
        '严禁在溢价天花板上方追买；已有融资仓位可借高溢价分批卖券还款降低杠杆',
        '若确需调仓，优先关注三标的中相对最低溢价标的，对照 /etf 模块 5 日杀溢价通道',
      ],
      navHref: '/etf#etfKillCard',
      lineageAssetId: 'std.etf.nasdaq_core',
    });
  }

  // 预警 3：期权与市场情绪极端反指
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
      recommendedActions: ['警惕高位追涨 Call 盘获利了结引发的急回撤，反弹逢高兑现杠杆筹码'],
      navHref: '/vol#fngHero',
      lineageAssetId: 'std.sentiment.cnn_fng',
    });
  }

  // 预警 4：微观结构背离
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
      recommendedActions: ['半导体未收复 MA60 前不轻言趋势反转，维持防御性仓位上限，关注 SOXX 支撑位是否失守'],
      navHref: '/leading#leadVerdict',
      lineageAssetId: 'std.leading.structure',
    });
  }

  // 预警 5：全站策略剧烈多空分歧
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
      counterEvidence: [`中性观望策略占 ${cons.neutral} 票，市场正等待关键均线或宏观数据选边`],
      recommendedActions: ['冲突期只用底仓应对、严控融资杠杆，等待多空共振方向明朗后再调仓'],
      navHref: '/m5#m5StrategyLab',
      lineageAssetId: 'product.world_state',
    });
  }

  // 预警 6：上涨驱动力空头回补占比过高（兼容 { snapshot: { windows } } 与平铺结构）
  const rallySnap = rally?.snapshot || rally;
  const sc10 = num(rallySnap?.windows?.['10']?.shortCoverPct);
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

  return alerts.sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9));
}

function mergeAndRankAlerts(baseAlerts, hiddenAlerts) {
  const base = Array.isArray(baseAlerts) ? baseAlerts : [];
  const hasPrem = base.some((b) => b.id === 'mkt:etf:premium_ceiling');
  const seen = new Set(base.map((b) => b.id));
  const extra = (Array.isArray(hiddenAlerts) ? hiddenAlerts : []).filter((h) => {
    if (!h || seen.has(h.id)) return false;
    if (h.id === 'mkt:cio:chain_carry_etf_squeeze' && hasPrem) return false;
    seen.add(h.id);
    return true;
  });
  return [...base, ...extra].sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9));
}

module.exports = { buildMarketAlerts, mergeAndRankAlerts };
