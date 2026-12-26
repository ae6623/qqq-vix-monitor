'use strict';

/**
 * AI 哨兵 0-Token 确定性规则引擎与简报图表构造器（lib/ai/autopilot-rules.js）
 * 自 lib/ai/autopilot.js 拆出，专注纯规则文案/图表/问答推导，与持久化/调度解耦。
 */

const db = require('../db');
const { buildIndicatorBrain } = require('./indicator-brain');

const CORE_ETFS = [
  { code: '513100', name: '国泰纳指', defaultWarn: 18, note: '老牌主力流动性高，常带情绪溢价' },
  { code: '513300', name: '华夏纳指', defaultWarn: 16, note: '与国泰形成套利走廊，溢价偏低时性价比更优' },
  { code: '159509', name: '纳指科技', defaultWarn: 20, note: '高弹性科技集中，高溢价阶段杀溢价更猛' },
];

function buildEtfWatchPlan(world) {
  const itemsMap = world?.coreSignals?.etf?.items || {};
  const lowestCode = world?.coreSignals?.etf?.lowestPremCode || null;
  const spread = world?.coreSignals?.etf?.cathayHuaxiaSpread ?? null;
  const list = CORE_ETFS.map((meta) => {
    const it = itemsMap[meta.code] || {};
    const premPct = it.premPct ?? null;
    const warnLine = it.warnLine ?? meta.defaultWarn;
    const headroomPct = premPct != null ? Math.round((warnLine - premPct) * 100) / 100 : null;
    let status = 'missing';
    let statusLabel = '待刷新';
    let stance = '当前暂无实时快照，等待 15 分钟整点更新后核对溢价。';
    if (premPct != null) {
      if (premPct >= warnLine) {
        status = 'ceiling';
        statusLabel = '天花板警戒';
        stance = `溢价 ${premPct}% 已达/超过警戒线 ${warnLine}%，严禁追高，警惕盘中杀溢价回归。`;
      } else if (premPct >= warnLine - 2.5) {
        status = 'high';
        statusLabel = '偏高控追';
        stance = `距天花板仅剩 ${headroomPct}% 安全垫，只宜高抛/持有观察，不主动追买。`;
      } else if (meta.code === lowestCode) {
        status = 'prefer';
        statusLabel = '相对低溢价优先';
        stance = `三标的中溢价最低（${premPct}%，余量 ${headroomPct}%），若美股顺风优先关注此标的。`;
      } else {
        status = 'watch';
        statusLabel = '走廊内观察';
        stance = `溢价 ${premPct}% 位于 ${warnLine}% 警戒线下方，结合 V2 预判与申赎状态择机跟踪。`;
      }
    }
    return {
      code: meta.code, name: meta.name, price: it.price ?? null, chgPct: it.chgPct ?? null,
      premPct, warnLine, headroomPct, v2ClosePct: it.v2ClosePct ?? null, sgState: it.sgState || null,
      status, statusLabel, stance, note: meta.note,
    };
  });
  return {
    items: list,
    cathayHuaxiaSpread: spread,
    lowestPremCode: lowestCode,
    spreadHint: spread == null
      ? '待获取国泰/华夏实时溢价后计算价差'
      : (Math.abs(spread) >= 3
        ? `国泰−华夏溢价差 ${spread > 0 ? '+' : ''}${spread}% 已偏离常态，优先低溢价标的防回归`
        : `国泰−华夏溢价差 ${spread > 0 ? '+' : ''}${spread}% 处于正常区间`),
  };
}

function buildDigestCharts(world) {
  const s = world?.coreSignals || {};
  const matrixSpec = [
    ['m5_tier', 'M5+ 五档仓位', () => s.m5_tier ? `第${s.m5_tier.tier}档 · ${s.m5_tier.target || ''}` : null],
    ['qqq_top3', 'QQQ 三策略', () => s.qqq_top3 ? `${s.qqq_top3.resonance} · 均仓${s.qqq_top3.avgExposurePct ?? '--'}%` : null],
    ['etf', '纳指 ETF 溢价', () => s.etf ? `${s.etf.verdict || '--'} (${s.etf.score ?? '--'})` : null],
    ['vol_regime', '波动率体制', () => s.vol_regime ? `VIX ${s.vol_regime.vix ?? '--'} · ${s.vol_regime.termState || '--'}` : null],
    ['chandong_qqq', '缠动买卖点', () => s.chandong_qqq ? `${s.chandong_qqq.stance || '--'} (${s.chandong_qqq.score ?? '--'})` : null],
    ['leading_qqq', '纳指先行结构', () => s.leading_qqq ? `${s.leading_qqq.verdict || '--'}` : null],
    ['cta_trend', 'CTA 动量仓位', () => s.cta_trend ? `${s.cta_trend.verdict || '--'}` : null],
    ['liquidity_lens', '美元净流动性', () => s.liquidity_lens ? `${s.liquidity_lens.answer || '--'} (${s.liquidity_lens.stars ?? '--'}★)` : null],
    ['fed_policy', '美联储与萨姆', () => s.fed_policy ? `${s.fed_policy.verdict || '--'}` : null],
    ['treasury_basis', '10Y 美债基差', () => s.treasury_basis ? `${s.treasury_basis.label || '--'}` : null],
    ['commodities', '大宗宏观锚', () => s.commodities ? `${s.commodities.verdict || '--'}` : null],
    ['rally_driver', '上涨驱动力', () => s.rally_driver ? `${s.rally_driver.label || '--'}` : null],
  ];
  const strategyMatrix = matrixSpec
    .filter(([k]) => !!s[k])
    .map(([id, label, fmt]) => ({ id, label, signal: s[id].signal || 'neutral', metric: fmt() || '--' }));

  const etfPlan = buildEtfWatchPlan(world);
  const etfPremiums = etfPlan.items.map((x) => ({
    code: x.code, name: x.name, price: x.price, chgPct: x.chgPct, premPct: x.premPct,
    warnLine: x.warnLine, v2ClosePct: x.v2ClosePct, status: x.status, statusLabel: x.statusLabel,
  }));

  let trend20d = { dates: [], qqq: [], vix: [] };
  try {
    const qCloses = db.dailyGet('QQQ')?.closes || {};
    const vCloses = db.dailyGet('^VIX')?.closes || {};
    const commonDays = Object.keys(qCloses)
      .filter((d) => Number.isFinite(Number(qCloses[d])) && Number.isFinite(Number(vCloses[d])))
      .sort()
      .slice(-20);
    if (commonDays.length >= 2) {
      trend20d = {
        dates: commonDays,
        qqq: commonDays.map((d) => Math.round(Number(qCloses[d]) * 100) / 100),
        vix: commonDays.map((d) => Math.round(Number(vCloses[d]) * 100) / 100),
      };
    }
  } catch {}

  return { strategyMatrix, etfPremiums, cathayHuaxiaSpread: etfPlan.cathayHuaxiaSpread, trend20d };
}

function ruleBuildPlan(world, lastDigest) {
  const s = world.coreSignals || {};
  const cons = world.consensus || { bullish: 0, neutral: 0, bearish: 0 };
  const tone = cons.bullish >= cons.bearish + 2 ? '偏多顺风' : cons.bearish >= cons.bullish + 2 ? '偏空防守' : '震荡分化';
  const etfWatchPlan = buildEtfWatchPlan(world);

  const watchRules = [];
  const focusPoints = [];

  for (const e of etfWatchPlan.items) {
    watchRules.push({
      label: `${e.name}(${e.code}) 溢价触及 ${e.warnLine}% 警戒线`,
      path: `coreSignals.etf.items.${e.code}.premPct`,
      op: '>=', value: e.warnLine, severity: 'P0',
    });
  }
  watchRules.push({
    label: '国泰(513100)−华夏(513300) 溢价差突破 3%',
    path: 'coreSignals.etf.cathayHuaxiaSpread', op: '>=', value: 3, severity: 'P1',
  });
  focusPoints.push(
    `纳指三 ETF：${etfWatchPlan.items.map((x) => `${x.name}(${x.code}) 溢价 ${x.premPct != null ? `${x.premPct}%` : '--'}/${x.warnLine}%`).join(' | ')}；${etfWatchPlan.spreadHint}`
  );

  if (s.vol_regime) {
    watchRules.push({ label: 'VIX 突破 25 警戒线', path: 'coreSignals.vol_regime.vix', op: '>=', value: 25, severity: 'P1' });
    focusPoints.push(`波动率：VIX ${s.vol_regime.vix ?? '--'}（${s.vol_regime.answer || '正常'}），紧盯 25 警戒线与期限是否倒挂`);
  }
  if (s.m5_tier) {
    focusPoints.push(`M5+ 仓位：第 ${s.m5_tier.tier} 档「${s.m5_tier.tierName || ''}」（${s.m5_tier.target || ''}），QQQ ${s.m5_tier.qqqClose ?? '--'} vs MA200 ${s.m5_tier.qqqMa200 ?? '--'}`);
  }
  if (s.qqq_top3) {
    focusPoints.push(`QQQ 三策略：当前共振 ${s.qqq_top3.resonance}，三策略平均仓位 ${s.qqq_top3.avgExposurePct ?? '--'}%`);
  }
  if (s.treasury_basis?.crowdedShort) {
    focusPoints.push(`美债基差：10Y 空头拥挤度 ${s.treasury_basis.shortCrowdPct ?? '--'}%，关注 MOVE 与 SOFR-IORB 是否共振收紧`);
  }

  const avoid = [];
  if (s.etf?.ceilingHits?.length) avoid.push(`场内 ${s.etf.ceilingHits.map((x) => `${x.name || x.code}(${x.code})`).join('/')} 已达高溢价走廊，切忌追高`);
  if (s.fed_policy?.sahmTriggered) avoid.push('萨姆规则已触发，防范衰退式盈利杀，严禁盲目加杠杆');
  if (!avoid.length) avoid.push('严守 M5+ 与 QQQ 四档阶梯纪律，单日异动不情绪化追涨杀跌');

  return {
    day: world.day, session: world.session, verdict: tone,
    summary: `全站 ${cons.total} 维核心信号呈「${tone}」（多 ${cons.bullish} / 中 ${cons.neutral} / 空 ${cons.bearish}）${lastDigest?.verdict ? `；承接上期复盘「${lastDigest.verdict}」` : ''}。`,
    etfWatchPlan, focusPoints, watchRules, avoid, bullets: focusPoints.slice(0, 4),
  };
}

function ruleResolveTradingEvent(evt, world) {
  const cons = world.consensus || {};
  const s = world.coreSignals || {};
  const conflicts = [];
  if (cons.bullish >= 2 && cons.bearish >= 2) {
    conflicts.push(`多空分歧（多 ${cons.bullish} vs 空 ${cons.bearish}，冲突度 ${cons.conflictScore}）`);
  }
  if (s.m5_tier?.signal === 'bullish' && s.etf?.ceilingHits?.length) {
    conflicts.push('美股趋势尚可但境内 ETF 溢价过高，美股与 A 股场内节奏需分开处理');
  }

  const actions = [];
  if (evt.kind === 'risk' && String(evt.dedupKey).startsWith('etf:ceiling')) {
    actions.push('场内高溢价标的暂停追买，若需配置优先等待溢价回落或切低溢价同行');
  } else if (evt.kind === 'signal' && String(evt.dedupKey).startsWith('m5:tier')) {
    actions.push(`按 M5+ 最新第 ${s.m5_tier?.tier} 档（${s.m5_tier?.target || '--'}）执行次日开盘调仓核对`);
  } else if (evt.kind === 'macro') {
    actions.push('宏观风险灯转红，优先降低高杠杆暴露并核查 MOVE / VIX 期限结构');
  } else {
    actions.push('结合 M5+ 档位与 QQQ 三策略仓位计划分步应对，不单凭单一指标满仓押注');
  }

  return {
    summary: `${evt.title}；当前全站共识 多 ${cons.bullish ?? 0} / 中 ${cons.neutral ?? 0} / 空 ${cons.bearish ?? 0}。`,
    verdict: evt.severity === 'P0' ? '高优先风控响应' : '重点观察与纪律执行',
    conflicts, actions, bullets: [evt.title, ...actions],
  };
}

function ruleBuildDigest(slot, world, recentEvents, plan) {
  const cons = world.consensus || {};
  const s = world.coreSignals || {};
  const healed = recentEvents.filter((e) => e.status === 'self_healed');
  const openHigh = recentEvents.filter((e) => e.status !== 'self_healed' && e.status !== 'dismissed' && (e.severity === 'P0' || e.severity === 'P1'));
  const verdict = cons.bullish >= cons.bearish + 2 ? '顺风偏多' : cons.bearish >= cons.bullish + 2 ? '逆风防守' : '中性震荡';

  const bullets = [
    `全站共识：多 ${cons.bullish ?? 0} / 中 ${cons.neutral ?? 0} / 空 ${cons.bearish ?? 0}（冲突度 ${cons.conflictScore ?? 0}）`,
    s.m5_tier ? `M5+ 策略：第 ${s.m5_tier.tier} 档「${s.m5_tier.tierName || ''}」→ ${s.m5_tier.target || ''}` : 'M5+ 策略：暂无快照',
    s.qqq_top3 ? `QQQ 三策略：共振 ${s.qqq_top3.resonance}，均仓 ${s.qqq_top3.avgExposurePct ?? '--'}%` : 'QQQ 三策略：暂无快照',
    s.vol_regime ? `波动率体制：${s.vol_regime.answer}（VIX ${s.vol_regime.vix ?? '--'}，VVIX ${s.vol_regime.vvix ?? '--'}）` : '波动率：暂无快照',
    `运维自愈：今日共监控事件 ${recentEvents.length} 条，自动自愈 ${healed.length} 条，待关注高优 ${openHigh.length} 条`,
  ];

  const actions = [];
  if (openHigh.length) actions.push(`优先处理 ${openHigh.length} 条高优事件：${openHigh.slice(0, 2).map((x) => x.title).join('；')}`);
  if (s.etf?.ceilingHits?.length) actions.push(`高溢价警惕：${s.etf.ceilingHits.map((x) => `${x.code}(${x.premPct}%)`).join('、')}`);
  if (!actions.length) actions.push('各核心模块与缓存健康平稳，维持既定仓位纪律即可');

  return {
    slot, day: world.day, asOf: world.asOf, verdict,
    summary: `【${slot === 'cn_close' ? 'A股收盘' : slot === 'us_close' ? '美股收盘' : '定时'}简报】全站呈「${verdict}」，缓存健康 ${world.opsHealth.freshCaches}/${world.opsHealth.totalCaches}，已自动自愈 ${healed.length} 项异常。`,
    bullets, actions,
    planAlignment: plan ? `对照今日 Plan「${plan.verdict}」持续跟踪 ${plan.watchRules?.length || 0} 条规则` : '尚未生成今日 Plan',
    opsSummary: {
      totalEvents: recentEvents.length, selfHealed: healed.length, escalated: openHigh.length,
      freshCaches: world.opsHealth.freshCaches, totalCaches: world.opsHealth.totalCaches,
    },
  };
}

function ruleAnswerQuestion(question, world, plan, digest, events) {
  const q = String(question || '').trim();
  const s = world.coreSignals || {};
  const cons = world.consensus || {};
  const hits = [];
  if (/溢价|etf|513100|513300|159509|国泰|华夏|纳指科技/i.test(q) && s.etf) {
    const ep = buildEtfWatchPlan(world);
    hits.push(`纳指 ETF 综合判定「${s.etf.verdict || '--'}」（得分 ${s.etf.score ?? '--'}）；${ep.spreadHint}。`);
    for (const item of ep.items) {
      hits.push(`${item.name}(${item.code})：现价 ${item.price ?? '--'}，溢价 ${item.premPct != null ? `${item.premPct}%` : '--'}（警戒 ${item.warnLine}%，状态：${item.statusLabel}）— ${item.stance}`);
    }
  }
  if (/m5|仓位|加仓|减仓|tqqq|sgov/i.test(q) && s.m5_tier) {
    hits.push(`M5+ 当前第 ${s.m5_tier.tier} 档「${s.m5_tier.tierName || ''}」，目标配置 ${s.m5_tier.target || '--'}（QQQ 等效 Beta ${s.m5_tier.qqqBeta ?? '--'}x）。`);
  }
  if (/qqq|三策略|波段/i.test(q) && s.qqq_top3) {
    hits.push(`QQQ 三策略共振「${s.qqq_top3.resonance}」，平均仓位 ${s.qqq_top3.avgExposurePct ?? '--'}%，现价 ${s.qqq_top3.close ?? '--'} vs MA20 ${s.qqq_top3.ma20 ?? '--'}。`);
  }
  if (/预警|红灯|撤退|大盘|风险|为什么|出问题|链路|报表|总报|政体|象限|暗线|配仓|几成仓|杠杆|压力测试|双杀|轧空|cio|股债|tlt|离散|相关性|派发日|损耗|滑点|var|cvar|肥尾|vxn|日元|usdjpy|金丝雀/i.test(q)) {
    try {
      const brain = buildIndicatorBrain({ world });
      const cio = brain.cioDesk;
      hits.push(`指标大脑总览：QQQ 定调「${brain.qqqChain.verdict}」（撤退雷达 ${brain.summary.retreatScore ?? '--'}/100），实时大盘预警 ${brain.marketAlerts.length} 条（P0 ${brain.summary.p0Alerts} / P1 ${brain.summary.p1Alerts}）。`);
      if (cio) {
        hits.push(`华尔街 CIO 政体：${cio.macroRegime.name}（增长 ${cio.macroRegime.growthScore} / 利率压 ${cio.macroRegime.ratePressureScore}）— ${cio.macroRegime.decomposition.driverNote}`);
        hits.push(`统一配仓指令：美股纪律敞口 ${cio.cioAllocation.recommendedUsBeta.toFixed(2)}x（Vol-Target 弹性参考 ${cio.cioAllocation.volTargetReferenceBeta.toFixed(2)}x · ${cio.cioAllocation.radarCapLabel}）；${cio.cioAllocation.usAccountDirective}`);
        const qr = cio.quantRadar;
        if (qr) {
          hits.push(`量化微结构补盲：股债60d相关 ${qr.stockBondCorr.corr60 ?? '--'}（${qr.stockBondCorr.regime}）；O'Neil 25日派发日 ${qr.distributionMicro.distDays25 ?? '--'} 天；TQQQ 理论年化波动损耗 -${qr.tqqqDrag.theoreticalAnnualDecayPct ?? '--'}%（60日滑点 ${qr.tqqqDrag.slippage60Pp ?? '--'}pp）；95% CVaR ${qr.volTailRisk.cvar95Pct ?? '--'}%。`);
        }
        const topStress = (cio.contagionChains || []).filter((c) => c.status === 'hit').slice(0, 2);
        for (const st of topStress) {
          hits.push(`高危暗线 [${st.score}/100] ${st.name}：${st.reading}`);
        }
      }
      for (const al of brain.marketAlerts.slice(0, 2)) {
        const evSummary = (al.evidenceChain || []).slice(0, 3).map((e) => `${e.stage}:${e.value}`).join(' → ');
        hits.push(`[${al.severity}] ${al.title}｜推导链：${evSummary}`);
      }
    } catch { /* ignore */ }
  }
  if (/vix|波动|恐慌|vrp/i.test(q) && s.vol_regime) {
    hits.push(`波动率风控「${s.vol_regime.answer}」：VIX ${s.vol_regime.vix ?? '--'}，VVIX ${s.vol_regime.vvix ?? '--'}，同标的 VRP ${s.vol_regime.vrpQqq ?? '--'}，期限 ${s.vol_regime.termState || '--'}。`);
  }
  if (/联储|降息|宏观|流动|美债|基差|萨姆/i.test(q)) {
    if (s.liquidity_lens) hits.push(`美元流动性：${s.liquidity_lens.answer}（${s.liquidity_lens.stars ?? '--'} 星）。`);
    if (s.fed_policy) hits.push(`美联储路径：${s.fed_policy.verdict}（萨姆规则：${s.fed_policy.sahmTriggered ? '已触发' : '未触发'}）。`);
    if (s.treasury_basis) hits.push(`10Y 基差套利：${s.treasury_basis.label}（空头拥挤 ${s.treasury_basis.shortCrowdPct ?? '--'}%）。`);
  }
  if (/故障|缓存|健康|运维|数据源/i.test(q)) {
    hits.push(`缓存健康 ${world.opsHealth.freshCaches}/${world.opsHealth.totalCaches}，陈旧核心模块：${world.opsHealth.staleCoreModules?.length ? world.opsHealth.staleCoreModules.map((x) => x.label).join('、') : '无'}。`);
  }
  if (!hits.length) {
    hits.push(`全站当前共识：多 ${cons.bullish ?? 0} / 中 ${cons.neutral ?? 0} / 空 ${cons.bearish ?? 0}（冲突度 ${cons.conflictScore ?? 0}）。`);
    if (plan?.summary) hits.push(`今日 Plan：${plan.summary}`);
    if (digest?.summary) hits.push(`最新简报：${digest.summary}`);
    if (events.length) hits.push(`最近事件：${events.slice(0, 2).map((e) => `[${e.severity}/${e.status}] ${e.title}`).join('；')}`);
  }
  return {
    summary: hits[0],
    verdict: plan?.verdict || digest?.verdict || '中性观察',
    bullets: hits,
    actions: plan?.avoid || ['当前为零 Token 确定性规则模式；配置 WECOM_WEBHOOK_URL 可自动推送至企业微信'],
  };
}

module.exports = {
  CORE_ETFS,
  buildEtfWatchPlan,
  buildDigestCharts,
  ruleBuildPlan,
  ruleResolveTradingEvent,
  ruleBuildDigest,
  ruleAnswerQuestion,
};
