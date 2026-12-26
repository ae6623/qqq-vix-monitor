'use strict';

/**
 * 生产工厂与 AI 核心大脑实时全景聚合器（lib/factory-state.js）：
 *   - 纯本地毫秒级读取 SQLite + cache-registry + market-hub + strategies + autopilot（零额外上游请求）
 *   - 为 8 大工位产出完整数据血缘（inputs → transforms/formula → outputs）
 *   - 深度拆解纳指三 ETF 专线（513100/513300/159509 的海外基准、V1/V2 预判与全部因子逐项贡献）
 *   - 提供预警归因诊断（为何触发 / 影响范围 / 处置步骤 / 一键自愈或追问动作）
 *   - 提供零污染 Dry-Run 沙盘推演引擎 simulatePipeline()（任选起点模块看真实逐步计算过程）
 */

const db = require('./db');
const config = require('./config');
const cacheRegistry = require('./cache-registry');
const marketHub = require('./data/market-hub');
const { buildWorldState, diffFacts } = require('./data/fact-snapshot');
const strategies = require('./strategies');
const autopilot = require('./ai/autopilot');
const { getOpenAiTools, executeTool } = require('./ai/tools');

const UPSTREAM_DEFS = [
  { id: 'tencent', name: '腾讯证券', scope: '美股/港股/A股日K与行情主源', priority: '主源', fallback: 'Yahoo → 新浪' },
  { id: 'eastmoney', name: '东方财富 / 天天基金', scope: '纳指 ETF 实时行情、IOPV、官方净值与申赎', priority: '主源', fallback: '腾讯 / 新浪' },
  { id: 'sina', name: '新浪财经', scope: '美股盘前/夜盘、NQ00Y 期货与 ETF 兜底', priority: '主/备', fallback: '腾讯 / Yahoo' },
  { id: 'yahoo', name: 'Yahoo Finance', scope: 'VIX/VVIX/VXN 分钟线、全球股指/大宗/汇率', priority: '主/备', fallback: '腾讯 / 本地种子' },
  { id: 'fred', name: 'FRED（美联储）', scope: 'DFF / BAA10Y / DFII10 / WALCL / TGA / RRP / SOFR / 萨姆规则', priority: '官方主源', fallback: 'SQLite stale' },
  { id: 'cftc', name: 'CFTC 官方', scope: 'TFF 金融组 + Disaggregated 商品组年度 ZIP 与 Socrata', priority: '官方主源', fallback: 'Socrata API' },
  { id: 'treasury', name: '美国财政部 & 日本财务省', scope: '美债 Buybacks 操作、10Y 拍卖与日债 JGB 2Y/10Y', priority: '官方主源', fallback: 'SQLite stale' },
  { id: 'cnn', name: 'CNN Fear & Greed', scope: '市场恐慌贪婪指数与 120 日历史曲线', priority: '主源', fallback: 'SQLite stale' },
  { id: 'rss', name: '多源金融/AI RSS', scope: '36 条海外金融与 AI 动态（含自愈中文译文）', priority: '主源', fallback: '原文保留' },
];

const DB_TABLES = [
  { table: 'kv', role: '全站模块快照与每日 Plan / Digest 键值存储' },
  { table: 'daily_closes / daily_meta', role: 'QQQ / VIX / ETF / 宏观按日累积历史收盘库' },
  { table: 'analytics_* (7 表)', role: 'PV/UV/点击/曝光/复制 30s 异步批量落库' },
  { table: 'market_facts', role: 'AI-Native WorldState ~2KB 事实快照时间序列' },
  { table: 'agent_events', role: '0-Token 哨兵事件、去重冷却与自愈/升级闭环' },
  { table: 'agent_runs', role: 'AI 大脑执行步骤、工具调用与 Token 审计台账' },
];

function r2(n) {
  return Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) / 100 : null;
}

function fmtPct(v) {
  if (v == null || !Number.isFinite(Number(v))) return '--';
  const n = Number(v);
  return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function statusFromHealth(okCount, warnCount, badCount) {
  if (badCount > 0) return { key: 'alert', label: '告警/待处理', tone: 'up' };
  if (warnCount > 0) return { key: 'warn', label: '部分降级', tone: 'warn' };
  if (okCount > 0) return { key: 'healthy', label: '运行正常', tone: 'down' };
  return { key: 'idle', label: '待机就绪', tone: 'neutral' };
}

/* ---------------- 纳指三 ETF 专线深度拆解（直读真实 kv('etf')） ---------------- */

function buildEtfDeepDetail(etfPlan) {
  let rawEtf = null;
  try { rawEtf = db.kvGet('etf')?.value || null; } catch {}
  const etfsRaw = Array.isArray(rawEtf?.etfs) ? rawEtf.etfs : [];
  const v1Items = Array.isArray(rawEtf?.forecast?.items) ? rawEtf.forecast.items : [];
  const v2 = rawEtf?.forecastV2 || null;
  const v2Items = Array.isArray(v2?.items) ? v2.items : [];
  const src = v2?.sources || {};

  const benchmarks = {
    qqqLatest: r2(v2?.qqqLatest ?? rawEtf?.forecast?.qqqLatest),
    qqq1dPct: r2(v2?.qqq1dPct ?? rawEtf?.forecast?.qqq1dPct),
    qqqDate: v2?.qqqDate || rawEtf?.forecast?.qqqDate || '--',
    usHolidayClosed: !!v2?.usHolidayClosed,
    pricingMode: v2?.pricingMode || (v2?.usHolidayClosed ? 'cn_holiday_independent' : 'dual_overseas_v2'),
    qqqExtPrice: r2(src.qqqExtended?.extPrice),
    qqqExtDeltaPct: r2(src.qqqExtended?.extDeltaPct),
    qqqExtStatus: src.qqqExtended?.status || '--',
    nq00yPrice: r2(src.nq00y?.price),
    nq00yChgPct: r2(src.nq00y?.chgPct),
    nq00yStatus: src.nq00y?.status || '--',
    lof161130Price: r2(src.lof161130?.price),
    lof161130ChgPct: r2(src.lof161130?.chgPct),
    lof161130Status: src.lof161130?.status || '--',
    fxChg1dPct: r2(v2?.fxChg1dPct),
    driverPrePct: r2(v2?.driverPrePct),
  };

  const items = (etfPlan?.items || []).map((planItem) => {
    const code = planItem.code;
    const raw = etfsRaw.find((x) => x.code === code) || {};
    const v1 = v1Items.find((x) => x.code === code) || {};
    const v2i = v2Items.find((x) => x.code === code) || {};
    const closeFactors = Array.isArray(v2i.factorBreakdown?.close) ? v2i.factorBreakdown.close : [];
    const premPct = r2(raw.premiumPct ?? raw.navPremiumPct ?? v2i.premiumPct ?? planItem.premPct);
    const premSource = raw.premiumPct != null ? '实时IOPV' : (raw.navPremiumPct != null ? `官方净值(${raw.navDate || '--'})` : 'V2快照');
    return {
      code,
      name: planItem.name,
      price: r2(raw.price ?? planItem.price),
      chgPct: r2(raw.chgPct ?? planItem.chgPct),
      nav: r2(raw.nav),
      navDate: raw.navDate || '--',
      premPct,
      premSource,
      warnLine: v2i.corridor?.warnLine ?? planItem.warnLine,
      ceiling: v2i.corridor?.ceiling ?? (planItem.warnLine + 2),
      targetAfterKill: v2i.corridor?.targetAfterKill ?? planItem.warnLine,
      breachDropProbPct: v2i.corridor?.breachDropProbPct ?? null,
      premiumZ60: r2(v2i.premiumZ60),
      beta: r2(v2i.beta),
      effectiveBeta: r2(v2i.effectiveBeta),
      sgzt: raw.sgzt || planItem.sgState || '--',
      turnoverYi: r2(raw.turnoverYi),
      avg20AmtYi: r2(raw.avg20AmtYi),
      amtMultiple: r2(raw.amtMultiple),
      v1OpenPct: r2(v1.adjEstPct),
      v1ClosePct: r2(v1.adjClosePct),
      v2OpenPct: r2(v2i.adjEstPct),
      v2ClosePct: r2(v2i.adjClosePct),
      v2Action: v2i.action || planItem.statusLabel,
      v2Note: v2i.note || planItem.stance,
      status: planItem.status,
      statusLabel: planItem.statusLabel,
      factors: closeFactors.map((f) => ({
        id: f.id,
        name: f.name,
        status: f.status,
        rawValue: r2(f.rawValue),
        weightEff: r2(f.weightEff),
        contributionPct: r2(f.contributionPct),
        reason: f.reason || '',
      })),
    };
  });

  return {
    updatedAt: rawEtf?.updatedAt || null,
    verdictLabel: rawEtf?.verdict?.label || '--',
    cathayHuaxiaSpread: etfPlan?.cathayHuaxiaSpread ?? null,
    lowestPremCode: etfPlan?.lowestPremCode || null,
    benchmarks,
    items,
  };
}

/* ---------------- 预警归因诊断引擎（为何触发 / 影响范围 / 怎么处理） ---------------- */

function diagnoseAlert(evt, world) {
  const dedup = String(evt.dedupKey || '');
  const kind = String(evt.kind || '');
  const payload = evt.payload || {};
  const base = {
    id: evt.id,
    ts: evt.ts,
    day: evt.day,
    kind,
    severity: evt.severity,
    status: evt.status,
    dedupKey: dedup,
    title: evt.title,
    stageId: kind === 'ops' ? 'warehouse' : (dedup.startsWith('etf:') ? 'etf_line' : 'sentinel'),
    why: '',
    formula: '',
    impact: '',
    howToHandle: [],
    canHeal: false,
    healModuleKey: null,
    askPrompt: `请结合当前最新数据，详细分析这条预警「${evt.title}」的成因、风险和应对纪律。`,
    resolutionSummary: evt.resolution?.summary || '',
  };

  if (kind === 'ops' && dedup.startsWith('ops:stale:')) {
    const modKey = payload.moduleKey || dedup.replace('ops:stale:', '');
    const mod = payload.staleMod || {};
    base.stageId = 'warehouse';
    base.why = `数据底仓巡检发现核心模块「${mod.label || modKey}」已长时间未刷新（${mod.has ? `距上次更新 ${mod.ageMin} 分钟，超过 2.5×TTL 上限 ${mod.ttlMin ? Math.round(mod.ttlMin * 2.5) : '--'} 分钟` : '本地缓存缺失'}）。常见原因：进程刚启动未完成冷预热、周末/休市上游无新数据，或上游临时超时。`;
    base.formula = `触发条件：!cache.has || cache.ageMs > cache.ttlMs × 2.5`;
    base.impact = `依赖「${mod.label || modKey}」的策略信号与 WorldState 事实帧会沿用旧值（stale），可能导致跨模块共识滞后。`;
    base.howToHandle = [
      `点击下方「⚡ 一键执行 heal_module 自愈刷新」，服务端将自动调用该模块采集器拉取最新数据并回写 SQLite；`,
      `若连续自愈仍失败（如周末休市或上游限流），系统会自动保留旧缓存标 stale 不崩页，可点「✓ 忽略」避免刷屏。`,
    ];
    base.canHeal = evt.status !== 'self_healed' && evt.status !== 'dismissed';
    base.healModuleKey = modKey;
    return base;
  }

  if (kind === 'ops' && dedup.startsWith('ops:source:')) {
    const src = payload.source || dedup.replace('ops:source:', '');
    base.stageId = 'sources';
    base.why = `上游数据探针「${src}」连续失败 ${payload.failStreak || '多'} 次（最后错误：${payload.lastError || '超时/限流'}）。`;
    base.formula = `触发条件：marketHub.failStreak >= 2`;
    base.impact = `系统已自动降级到备用数据源或本地 SQLite 兜底，不会导致页面白屏，但实时性可能略降。`;
    base.howToHandle = [
      `检查网络/上游限流状态（若访问受限可在右上角设置确认 HTTPS_PROXY 是否合理，国内直连源建议留空代理）；`,
      `待上游恢复后下次采集会自动清零失败计数。`,
    ];
    return base;
  }

  if (dedup.startsWith('etf:ceiling:')) {
    const hits = Array.isArray(payload.ceilingHits) ? payload.ceilingHits : [];
    base.stageId = 'etf_line';
    base.why = `场内纳指 ETF 溢价率突破历史走廊警戒线（${hits.map((h) => `${h.name || h.code} ${h.premPct}% ≥ ${h.warnLine}%`).join('、') || '溢价过高'}）。申购暂停/限额期间场内买盘推高溢价，历史上触顶后回落概率高达 75%–80%。`;
    base.formula = `触发条件：ETF 实时/净值溢价率 ≥ 走廊警戒线（513100:18% / 513300:16% / 159509:20%）`;
    base.impact = `即使美股 QQQ 平稳甚至微涨，高溢价场内 ETF 仍可能发生“美股涨、场内杀溢价反跌”的回撤。`;
    base.howToHandle = [
      `切忌在高溢价天花板位置追买；`,
      `对比国泰 513100 / 华夏 513300 / 纳指科技 159509 三者溢价，优先切换到相对低溢价标的或等待溢价回落；`,
      `可点击「🧠 唤起大脑裁决」获取三标的横向对比建议。`,
    ];
    return base;
  }

  if (dedup.startsWith('etf:spread_')) {
    base.stageId = 'etf_line';
    base.why = `国泰 513100 与华夏 513300 追踪同一纳斯达克 100 指数，但当前两者溢价差拉大至 ${payload.spread ?? '>=3'}%，显著偏离历史常态均值。`;
    base.formula = `触发条件：|prem(513100) − prem(513300)| ≥ 3.0%`;
    base.impact = `高溢价一方存在向低溢价一方均值回归的相对跑输风险。`;
    base.howToHandle = [
      `若持有高溢价方，可评估高切低换仓至同指数低溢价 ETF 赚取价差安全垫；`,
      `新开仓严格优先选择溢价更低的同指数标的。`,
    ];
    return base;
  }

  if (dedup.startsWith('m5:tier:')) {
    base.stageId = 'strategies';
    base.why = `M5+ 五维信号灯（2 技术灯 + 3 宏观灯 + 左侧试仓共振）状态发生变化，触发目标仓位档位切换。`;
    base.formula = `触发条件：prev.m5_tier.tier !== curr.m5_tier.tier`;
    base.impact = `直接决定全站主仓位配比（QQQ / TQQQ / SGOV 目标权重）。`;
    base.howToHandle = [
      `前往「策略与风控 (/m5)」核对 5 盏信号灯明细与收盘核对清单；`,
      `按最新档位在次日盘中分步调仓，避免情绪化一把梭哈。`,
    ];
    return base;
  }

  if (dedup.startsWith('vol:') || dedup.startsWith('fed:') || dedup.startsWith('basis:')) {
    base.stageId = 'sentinel';
    base.why = `波动率体制或宏观风险核心阈值被触发（VIX 倒挂/突破 25、萨姆规则 ≥ 0.50pp 或美债基差去杠杆逆风）。`;
    base.formula = `触发条件：VIX倒挂 / VIX≥25 / Sahm≥0.50pp / Basis=bearish`;
    base.impact = `高久期科技股（QQQ）估值倍数组与高杠杆仓位（TQQQ）面临放大回撤风险。`;
    base.howToHandle = [
      `优先检查是否持有高杠杆暴露，对照 M5+ 与 QQQ 三策略执行减仓或切入 SGOV 防守；`,
      `点击「🧠 唤起大脑裁决」让智能体交叉核验流动性与美债波动率。`,
    ];
    return base;
  }

  base.why = `0-Token 哨兵规则或今日 Plan 动态阈值命中（${dedup || kind}）。`;
  base.formula = `触发规则：${dedup || kind}`;
  base.impact = `可能影响当日盯盘定调或跨模块信号一致性。`;
  base.howToHandle = [
    `点击「🧠 唤起大脑裁决」查看跨模块交叉验证结论；`,
    `确认无需操作后可点击「✓ 忽略」归档。`,
  ];
  return base;
}

/* ---------------- 8 工位数据血缘构造器（输入 → 加工算子 → 输出） ---------------- */

function buildStageLineages({ cacheSum, srcHealth, stratList, stratGroups, byCategory, etfDeep, world, worldBytes, openEvents, healedToday, status, overview, toolDefs }) {
  const b = etfDeep.benchmarks;
  const e100 = etfDeep.items[0] || {};
  const e300 = etfDeep.items[1] || {};
  const e509 = etfDeep.items[2] || {};
  const s = world.coreSignals || {};
  return {
    sources: {
      inputs: [
        { name: '腾讯证券 / 新浪财经', sample: `QQQ ${b.qqqLatest ?? '--'} · 161130 ${b.lof161130Price ?? '--'}`, field: '日K / 盘前夜盘 / A股场内' },
        { name: '东方财富 / 天天基金', sample: `513100 净值 ${e100.nav ?? '--'} / 申赎 ${e100.sgzt || '--'}`, field: 'ETF 净值 / IOPV / NQ00Y' },
        { name: 'FRED / CFTC / 财政部', sample: `宏观+持仓+Buybacks`, field: 'DFF / BAA10Y / WALCL / COT' },
        { name: 'Yahoo / CNN / RSS', sample: `VIX ${s.vol_regime?.vix ?? '--'} · F&G ${s.vol_regime?.fngScore ?? '--'}`, field: '波动率分钟线 / 情绪 / 快讯' },
      ],
      transforms: [
        { step: '1', op: '多源降级路由 (market-hub)', formula: '腾讯主源 → Yahoo → 新浪；串行限频队列防 429', codeRef: 'lib/data/market-hub.js' },
        { step: '2', op: '统一 HTTP 容错客户端', formula: '直连优先 / 代理回退，异常记 failStreak 不抛 500', codeRef: 'lib/http-client.js' },
        { step: '3', op: '质量校验与 stale 标记', formula: '检测 HTML 拦截/休市冻结，失败沿用旧快照', codeRef: 'lib/kv-cache.js' },
      ],
      outputs: [
        { name: '标准 OHLCV 日线序列', sample: `QQQ / SPY / ^VIX / 三ETF`, consumer: '写入 SQLite daily_closes' },
        { name: '14 个业务模块快照', sample: `追踪 ${srcHealth.tracked || 0} 探针 · 降级 ${(srcHealth.degraded || []).length}`, consumer: '写入 L1/L2 缓存底仓' },
      ],
    },
    warehouse: {
      inputs: [
        { name: '上游采集原始载荷', sample: `38 项全站模块快照`, field: '各模块 loader() 产出' },
        { name: '只读种子基线 data/seed/', sample: `base.db + raw-yahoo/fred`, field: '首次冷启动兜底' },
        { name: '本机 .env 敏感隔离层', sample: `noDb:true 绝不入库`, field: 'WECOM / DeepSeek Key' },
      ],
      transforms: [
        { step: '1', op: 'L1 内存 SWR + Single-Flight', formula: '命中 <4ms；过期先返旧值后台异步刷，并发合并 1 请求', codeRef: 'lib/api-cache.js' },
        { step: '2', op: 'L2 SQLite 持久化', formula: 'kv / daily_closes / analytics_* 7表 / AI 3表', codeRef: 'lib/db.js' },
        { step: '3', op: '全站缓存健康巡检', formula: `实时统计 ${cacheSum.fresh}/${cacheSum.total} 新鲜，标记 >2.5×TTL 陈旧模块`, codeRef: 'lib/cache-registry.js' },
      ],
      outputs: [
        { name: '新鲜业务快照池', sample: `${cacheSum.fresh}/${cacheSum.total} 项新鲜命中`, consumer: '供给 26 策略车间与全部 API' },
        { name: '本地历史收盘库', sample: `QQQ / ^VIX / ETF 按日累积`, consumer: '供给回测/简报 SVG/技术指标' },
      ],
    },
    strategies: {
      inputs: [
        { name: 'QQQ / TQQQ / SGOV 日线', sample: `QQQ ${s.m5_tier?.qqqClose ?? '--'} vs MA200 ${s.m5_tier?.qqqMa200 ?? '--'}`, field: 'daily_closes + m5-state' },
        { name: '宏观利率与信用序列', sample: `流动性 ${s.liquidity_lens?.stars ?? '--'}★ · 萨姆 ${s.fed_policy?.sahmValue ?? '--'}`, field: 'FRED / 财政部 / CFTC' },
        { name: '波动率与情绪快照', sample: `VIX ${s.vol_regime?.vix ?? '--'} · VRP ${s.vol_regime?.vrpQqq ?? '--'}`, field: 'vol-snapshot + fear-greed' },
      ],
      transforms: [
        { step: '1', op: '共享技术指标库', formula: 'SMA/EMA/Wilder RSI/ATR/BOLL/MACD/O(N)年化波动/Z-Score', codeRef: 'lib/strategies/indicators.js' },
        { step: '2', op: '统一宏观阈值校准', formula: 'SOFR-IORB / NetLiq 4W / MOVE / Sahm 0.50pp / VRP 同标的', codeRef: 'lib/strategies/macro-thresholds.js' },
        { step: '3', op: '26 策略契约统一求值', formula: `quant(${byCategory.quant}) + macro(${byCategory.macro}) + thematic(${byCategory.thematic}) → 统一信封`, codeRef: 'lib/strategies/index.js' },
      ],
      outputs: [
        { name: 'M5+ 五档目标仓位', sample: s.m5_tier ? `第${s.m5_tier.tier}档 · ${s.m5_tier.target}` : '--', consumer: '/m5 与 WorldState' },
        { name: 'QQQ 四档阶梯波段', sample: s.qqq_top3 ? `${s.qqq_top3.resonance} · 均仓${s.qqq_top3.avgExposurePct}%` : '--', consumer: '/etf 与 WorldState' },
        { name: '全站多空信号矩阵', sample: `${stratList.length} 策略 / ${stratGroups.length} 分组`, consumer: 'WorldState 压缩仓' },
      ],
    },
    etf_line: {
      inputs: [
        { name: '海外双擎基准源', sample: `QQQ ${b.qqqLatest ?? '--'}(${fmtPct(b.qqq1dPct)}) · 夜盘 ${fmtPct(b.qqqExtDeltaPct)} · NQ00Y ${fmtPct(b.nq00yChgPct)}`, field: 'sina_usr_qqq + NQ00Y + USD/CNY' },
        { name: '境内场内实时/净值', sample: `513100 ${e100.price ?? '--'}(溢${e100.premPct ?? '--'}%) · 513300 溢${e300.premPct ?? '--'}% · 159509 溢${e509.premPct ?? '--'}%`, field: '东财/腾讯 + 天天基金净值' },
        { name: '161130 均价 & 成交额', sample: `161130 ${b.lof161130Price ?? '--'}(${fmtPct(b.lof161130ChgPct)}) · 513100 额 ${e100.turnoverYi ?? '--'}亿(${e100.amtMultiple ?? '--'}x)`, field: '161130 LOF + 5/10/20日均额' },
      ],
      transforms: [
        { step: '1', op: 'V2 休市隔离与双擎融合', formula: `${b.usHolidayClosed ? '美股休市境内独立定价(海外权重归0)' : 'QQQ常规+夜盘+NQ00Y+汇率加权'} · D_pre ${fmtPct(b.driverPrePct)}`, codeRef: 'lib/etf-v2-engine.js' },
        { step: '2', op: '溢价走廊与钝化 Beta', formula: '高溢价钝化 β_eff(0.62) + 触天花板向目标杀溢价回归 + 国泰-华夏价差走廊', codeRef: 'lib/etf-v2-factors.config.js' },
        { step: '3', op: '成交额四象限 & U型拟合', formula: '5/10/20日均额分位 + 天量拥挤扣减 + V1经典对照(冻结)', codeRef: 'lib/etf.js' },
      ],
      outputs: [
        { name: '国泰 513100 预判与警戒', sample: `溢价 ${e100.premPct ?? '--'}%/${e100.warnLine ?? 18}% · V2收 ${fmtPct(e100.v2ClosePct)} · ${e100.v2Action || '--'}`, consumer: 'Plan 监控 & P0 急报' },
        { name: '华夏 513300 预判与警戒', sample: `溢价 ${e300.premPct ?? '--'}%/${e300.warnLine ?? 16}% · V2收 ${fmtPct(e300.v2ClosePct)} · ${e300.v2Action || '--'}`, consumer: '国泰-华夏价差套利' },
        { name: '纳指科技 159509 预判', sample: `溢价 ${e509.premPct ?? '--'}%/${e509.warnLine ?? 20}% · V2收 ${fmtPct(e509.v2ClosePct)} · ${e509.v2Action || '--'}`, consumer: '高弹性杀溢价风控' },
      ],
    },
    world_state: {
      inputs: [
        { name: '12 维核心策略快照', sample: `M5+ / QQQ3 / 三ETF / VIX / 缠动 / CTA / 宏观`, field: 'SQLite kv 零网络直读' },
        { name: '运维健康探针', sample: `新鲜 ${cacheSum.fresh}/${cacheSum.total} · 降级 ${(srcHealth.degraded || []).length}`, field: 'cache-registry + market-hub' },
      ],
      transforms: [
        { step: '1', op: '无损语义裁剪压缩', formula: `数 MB 原始序列 → ${worldBytes} B 结构化事实 JSON（省 99% Token）`, codeRef: 'lib/data/fact-snapshot.js' },
        { step: '2', op: '多空共识与冲突度计算', formula: `conflict = 2 × min(多${world.consensus.bullish}, 空${world.consensus.bearish}) / 总${world.consensus.total} = ${world.consensus.conflictScore}`, codeRef: 'buildWorldState()' },
        { step: '3', op: 'SHA-1 帧去重入库', formula: `hash ${world.stateHash} 变化或满 30 分钟落盘 market_facts`, codeRef: 'lib/db.js' },
      ],
      outputs: [
        { name: 'WorldState 标准事实帧', sample: `${(worldBytes / 1024).toFixed(2)}KB · ${world.session}`, consumer: '0-Token 哨兵 + AI 大脑' },
        { name: '全站共识温度计', sample: `多${world.consensus.bullish} / 中${world.consensus.neutral} / 空${world.consensus.bearish}`, consumer: '全站抽屉与简报' },
      ],
    },
    sentinel: {
      inputs: [
        { name: '上一帧 vs 当前帧 WorldState', sample: `hash ${world.stateHash}`, field: 'market_facts 前后帧' },
        { name: '今日 Plan 机读阈值规则', sample: `${(overview.plan?.watchRules || []).length} 条生效规则`, field: 'kv(ai-daily-plan-v1)' },
      ],
      transforms: [
        { step: '1', op: '8 类确定性规则 Diff', formula: '换档 / 3/3共振 / 三ETF触顶 / 价差≥3% / VIX倒挂 / 萨姆 / 冲突≥0.5 / 陈旧', codeRef: 'diffFacts()' },
        { step: '2', op: '2 小时去重冷却阀', formula: '按 dedupKey 查 agent_events 防重复刷屏推送', codeRef: 'lib/ai/autopilot.js' },
        { step: '3', op: 'A/B 类事件分流', formula: 'B 类工程故障 → 自动自愈；A 类交易冲突 → 唤醒大脑', codeRef: 'resolveEvent()' },
      ],
      outputs: [
        { name: '待关注高优事件流', sample: `${openEvents.length} 条待处理 · 0 Token`, consumer: '预警处置中心 & AI 大脑' },
        { name: '已自愈工程闭环', sample: `今日已自愈 ${healedToday.length} 条`, consumer: '运维复盘台账' },
      ],
    },
    brain: {
      inputs: [
        { name: 'WorldState + 触发事件', sample: `冲突度 ${world.consensus.conflictScore} · 告警 ${openEvents.length}`, field: '上下文注入' },
        { name: '分阶段量化 Prompt', sample: `plan / resolve / digest / ask + 自定义补充`, field: 'lib/ai/agent.js' },
      ],
      transforms: [
        { step: '1', op: '工程自愈短路优先', formula: 'B 类 ops 事件直接调 heal_module（0 Token）恢复缓存', codeRef: 'lib/ai/tools.js' },
        { step: '2', op: 'ReAct 安全工具循环', formula: `≤4 步调用 ${toolDefs.length} 个白名单只读/有界工具交叉验证`, codeRef: 'lib/ai/agent.js' },
        { step: '3', op: '零配关闭 / DeepSeek 推理', formula: status.mode === 'llm' ? `${status.provider} · ${status.model}（预算 ${status.tokensToday}/${status.dailyTokenCap}）` : '未配 Key 关闭 LLM → 0-Token 规则模板无缝产出', codeRef: 'lib/ai/llm-client.js' },
      ],
      outputs: [
        { name: '结构化裁决 JSON', sample: `定调 / 冲突点 / 分步纪律动作`, consumer: '写入 agent_runs & 企微急报' },
        { name: '实时问答与复盘结论', sample: `支持全站追问与盘后归因`, consumer: 'SiteAiDrawer & 企微' },
      ],
    },
    output: {
      inputs: [
        { name: '大脑定策 / 裁决 / 简报', sample: `Plan: ${overview.plan?.verdict || '待生成'} · Digest: ${overview.digest?.verdict || '待生成'}`, field: 'kv + agent_runs' },
        { name: '企业微信通道配置', sample: status.notify?.configured ? `${status.notify.channelLabel}(.env)` : '待配置 WECOM_WEBHOOK_URL', field: '仅 .env 不入库' },
      ],
      transforms: [
        { step: '1', op: '四时段日历调度', formula: '08:30/21:00 定策 Plan · 15:15/05:30 复盘简报', codeRef: 'server/scheduler.js' },
        { step: '2', op: '企微 Markdown 渲染校验', formula: '色标 + 3800B 截断 + 严格校验 errcode === 0', codeRef: 'lib/notify.js' },
        { step: '3', op: '全站前端实时消费', formula: '11 旧页 + 5 主题页 + 顶栏抽屉 + 3D 工厂驾驶舱', codeRef: 'public/site-ai-drawer.js' },
      ],
      outputs: [
        { name: '企业微信群推送', sample: status.notify?.configured ? '已连通就绪' : '待配置 Webhook', consumer: 'P0 急报 + 早晚简报' },
        { name: '全站可视化看板与抽屉', sample: `17 页共享组件联动`, consumer: '投资风险观察终端' },
      ],
    },
  };
}

/* ---------------- 零污染 Dry-Run 云脑沙盘推演器（从任意模块出发看计算过程） ---------------- */

const STAGE_ORDER = ['sources', 'warehouse', 'strategies', 'etf_line', 'world_state', 'sentinel', 'brain', 'output'];

function simulatePipeline({ startStage = 'sources', overrides = {} } = {}) {
  const startIdx = Math.max(0, STAGE_ORDER.indexOf(startStage));
  const baseWorld = buildWorldState();
  const baseEtfRaw = db.kvGet('etf')?.value || {};
  const baseM5 = db.kvGet('m5-state')?.value || {};
  const baseVol = db.kvGet('vol-snapshot')?.value || {};

  // 构造模拟输入（绝不修改真实 DB / 内存缓存）
  const simVix = Number.isFinite(Number(overrides.vix)) ? Number(overrides.vix) : (baseWorld.coreSignals?.vol_regime?.vix ?? 18.5);
  const simQqqChg = Number.isFinite(Number(overrides.qqqChgPct)) ? Number(overrides.qqqChgPct) : 0;
  const baseQqqClose = baseM5.market?.qqq?.close || baseWorld.coreSignals?.m5_tier?.qqqClose || 680;
  const baseQqqMa200 = baseM5.market?.qqq?.ma200 || baseWorld.coreSignals?.m5_tier?.qqqMa200 || 686;
  const simQqqClose = r2(baseQqqClose * (1 + simQqqChg / 100));

  const getBasePrem = (code, fallback) => {
    const it = baseWorld.coreSignals?.etf?.items?.[code];
    return it?.premPct != null ? it.premPct : fallback;
  };
  const simP100 = Number.isFinite(Number(overrides.prem513100)) ? Number(overrides.prem513100) : getBasePrem('513100', 20.33);
  const simP300 = Number.isFinite(Number(overrides.prem513300)) ? Number(overrides.prem513300) : getBasePrem('513300', 18.83);
  const simP509 = Number.isFinite(Number(overrides.prem159509)) ? Number(overrides.prem159509) : getBasePrem('159509', 40.67);
  const simStaleMod = String(overrides.staleModule || '').trim();

  // 1. 构造模拟 M5+ 信号灯
  const simT1 = simQqqClose >= baseQqqMa200;
  const simT2 = baseM5.signal?.t2 ?? true;
  const simM1 = baseM5.signal?.m1 ?? true;
  const simM2 = baseM5.signal?.m2 ?? true;
  const simM3 = baseM5.signal?.m3 ?? false;
  const m5Eval = strategies.evaluateStrategy('m5_tier', {
    state: { t1: simT1, t2: simT2, m1: simM1, m2: simM2, m3: simM3, tacticalHits: simVix >= 25 ? 2 : 0 },
  });
  const simTier = m5Eval.ok ? m5Eval.metrics?.tier : (baseM5.signal?.tier || 4);
  const simTierName = m5Eval.ok ? m5Eval.metrics?.tierName : (baseM5.signal?.tierName || '观察');
  const simTarget = m5Eval.ok ? m5Eval.metrics?.target : (baseM5.signal?.target || '--');

  // 2. 构造模拟 WorldState（完全走真实 buildWorldState + overrides）
  const simEtfList = [
    { code: '513100', price: baseEtfRaw.etfs?.[0]?.price || 2.249, chgPct: simQqqChg, premiumPct: simP100, sgState: 'paused' },
    { code: '513300', price: baseEtfRaw.etfs?.[1]?.price || 2.765, chgPct: simQqqChg, premiumPct: simP300, sgState: 'limited' },
    { code: '159509', price: baseEtfRaw.etfs?.[2]?.price || 2.873, chgPct: simQqqChg, premiumPct: simP509, sgState: 'limited' },
  ];
  const simVolTerm = simVix >= 28 ? 'backwardation' : 'contango';
  const simCacheSum = cacheRegistry.summary();
  if (simStaleMod) {
    simCacheSum.modules = (simCacheSum.modules || []).map((m) => (
      m.key === simStaleMod ? { ...m, has: true, ageMs: (m.ttlMs || 1800000) * 4 } : m
    ));
  }

  const simWorld = buildWorldState({
    overrides: {
      'm5-state': {
        ...baseM5,
        signal: { ...(baseM5.signal || {}), tier: simTier, tierName: simTierName, target: simTarget, t1: simT1, t2: simT2, m1: simM1, m2: simM2, m3: simM3 },
        market: { ...(baseM5.market || {}), qqq: { ...(baseM5.market?.qqq || {}), close: simQqqClose, ma200: baseQqqMa200 } },
      },
      'vol-snapshot': {
        ...baseVol,
        spot: { ...(baseVol.spot || {}), '^VIX': { price: simVix }, '^VVIX': { price: simVix >= 25 ? 115 : 92 } },
        term: { ...(baseVol.term || {}), state: simVolTerm, ratio3m: simVix >= 28 ? 1.06 : 0.91 },
        verdict: { ...(baseVol.verdict || {}), tone: simVix >= 25 ? 'down' : 'up', answer: simVix >= 25 ? '高波警戒 · 严控杠杆' : '温和顺风' },
      },
      etf: {
        ...baseEtfRaw,
        etfs: simEtfList,
        verdict: { label: simP100 >= 18 || simP300 >= 16 ? '高溢价防杀溢价' : '走廊内平稳', tone: simP100 >= 18 ? 'down' : 'up', score: simP100 >= 18 ? -3 : 2 },
      },
      cacheSummary: simCacheSum,
    },
  });

  const simEtfPlan = autopilot.buildEtfWatchPlan(simWorld);
  const dailyPlan = db.kvGet(autopilot.PLAN_KV_KEY)?.value || null;
  const triggeredEvents = diffFacts(baseWorld, simWorld, dailyPlan);
  const opsEvents = triggeredEvents.filter((e) => e.kind === 'ops');
  const tradeEvents = triggeredEvents.filter((e) => e.kind !== 'ops');
  const p0Events = triggeredEvents.filter((e) => e.severity === 'P0');
  const simWorldBytes = Buffer.byteLength(JSON.stringify(simWorld), 'utf8');

  const allTraces = [
    {
      stageId: 'sources',
      stageName: '1. 上游源定义与采集',
      formula: '腾讯主源 → Yahoo → 新浪多源拉取 & 清洗',
      inputs: { qqqBase: baseQqqClose, simQqqChgPct: simQqqChg, simVix, simPrem: { '513100': simP100, '513300': simP300, '159509': simP509 } },
      calcSteps: [
        `计算模拟 QQQ 现价：${baseQqqClose} × (1 + ${fmtPct(simQqqChg)}) = ${simQqqClose}`,
        `注入波动率读数：VIX = ${simVix}（期限结构推断：${simVolTerm}）`,
        `注入三只纳指 ETF 溢价：513100=${simP100}% / 513300=${simP300}% / 159509=${simP509}%`,
      ],
      outputSummary: `采集产出已标准化并写入内存沙盘（0 污染真实库）`,
    },
    {
      stageId: 'warehouse',
      stageName: '2. L1/L2 缓存底仓',
      formula: 'SWR 新鲜度判定：ageMs > ttlMs × 2.5 标记陈旧',
      inputs: { totalCaches: simCacheSum.total, injectedStaleModule: simStaleMod || '无' },
      calcSteps: [
        `核验全站 ${simCacheSum.total} 项缓存：新鲜 ${simCacheSum.fresh} 项`,
        simStaleMod
          ? `检测到模拟故障模块「${simStaleMod}」超时 4×TTL → 标入 staleCoreModules`
          : `核心底仓无新增模拟超时，保持正常供给`,
      ],
      outputSummary: `陈旧核心模块：${simWorld.opsHealth.staleCoreModules.length} 个`,
    },
    {
      stageId: 'strategies',
      stageName: '3. 26 策略算力车间',
      formula: 'M5+ 技术灯 T1 = (QQQ ≥ MA200)；结合 3 宏观灯映射五档目标仓位',
      inputs: { qqqClose: simQqqClose, ma200: baseQqqMa200, vix: simVix },
      calcSteps: [
        `T1 趋势灯判断：${simQqqClose} ${simT1 ? '≥' : '<'} MA200(${baseQqqMa200}) → ${simT1 ? '亮绿(多头)' : '熄灭(弱势防守)'}`,
        `调用 evaluateStrategy('m5_tier') → 第 ${simTier} 档「${simTierName}」`,
        `输出目标配置：${simTarget}（原档位：第 ${baseWorld.coreSignals?.m5_tier?.tier ?? '--'} 档）`,
      ],
      outputSummary: `M5+ 产出第 ${simTier} 档（${simTarget}） · VIX=${simVix}(${simVolTerm})`,
    },
    {
      stageId: 'etf_line',
      stageName: '4. 纳指三 ETF 专线',
      formula: '安全垫 = 警戒线 − 溢价；国泰华夏价差 = prem(513100) − prem(513300)',
      inputs: { '513100': `${simP100}%`, '513300': `${simP300}%`, '159509': `${simP509}%` },
      calcSteps: [
        ...simEtfPlan.items.map((x) => `${x.name}(${x.code})：${x.premPct}% vs 警戒 ${x.warnLine}% → 余量 ${x.headroomPct}% → 判定「${x.statusLabel}」`),
        `国泰−华夏价差 = ${simP100} − ${simP300} = ${simEtfPlan.cathayHuaxiaSpread > 0 ? '+' : ''}${simEtfPlan.cathayHuaxiaSpread}%（${Math.abs(simEtfPlan.cathayHuaxiaSpread) >= 3 ? '≥3% 触发价差告警' : '区间内'}）`,
      ],
      outputSummary: `触顶标的 ${simWorld.coreSignals.etf.ceilingHits.length} 只 · 最低溢价 ${simEtfPlan.lowestPremCode || '--'}`,
    },
    {
      stageId: 'world_state',
      stageName: '5. WorldState 压缩仓',
      formula: 'conflictScore = 2 × min(bullish, bearish) / total',
      inputs: { prevHash: baseWorld.stateHash, prevConsensus: baseWorld.consensus },
      calcSteps: [
        `压缩全站信号为 ${simWorldBytes} B 事实帧（新 hash: ${simWorld.stateHash}）`,
        `共识变化：多 ${baseWorld.consensus.bullish}→${simWorld.consensus.bullish} / 中 ${baseWorld.consensus.neutral}→${simWorld.consensus.neutral} / 空 ${baseWorld.consensus.bearish}→${simWorld.consensus.bearish}`,
        `冲突度计算：2 × min(${simWorld.consensus.bullish}, ${simWorld.consensus.bearish}) / ${simWorld.consensus.total} = ${simWorld.consensus.conflictScore}`,
      ],
      outputSummary: `新帧 ${(simWorldBytes / 1024).toFixed(2)}KB · 冲突度 ${simWorld.consensus.conflictScore}`,
    },
    {
      stageId: 'sentinel',
      stageName: '6. 0-Token 哨兵质检',
      formula: 'diffFacts(baseWorld, simWorld, dailyPlan) — 0 Token 纯规则扫描',
      inputs: { rulesScanned: 8 + (dailyPlan?.watchRules?.length || 0) },
      calcSteps: triggeredEvents.length
        ? triggeredEvents.map((e) => `命中 [${e.severity}/${e.kind}] ${e.title}`)
        : ['前后事实对比无新增越界跃迁，保持静默（0 告警）'],
      outputSummary: `捕获事件 ${triggeredEvents.length} 条（P0 急报 ${p0Events.length} · 工程 ${opsEvents.length} · 交易 ${tradeEvents.length}）`,
    },
    {
      stageId: 'brain',
      stageName: '7. AI 大脑决策与自愈',
      formula: 'B类工程→heal_module(0 Token)；A类交易冲突→ReAct裁决/规则引擎',
      inputs: { opsEvents: opsEvents.length, tradeEvents: tradeEvents.length },
      calcSteps: [
        opsEvents.length
          ? `工程分流：自动派发 heal_module 自愈 ${opsEvents.map((e) => e.payload?.moduleKey || e.dedupKey).join('、')}`
          : '工程分流：无新增故障，无需自愈',
        tradeEvents.length
          ? `交易分流：唤醒决策引擎裁决 ${tradeEvents.length} 条交易/风控异动，生成纪律建议`
          : '交易分流：无新增交易跃迁，零 Token 休眠',
      ],
      outputSummary: `自动自愈 ${opsEvents.length} 项 · 交易裁决 ${tradeEvents.length} 项`,
    },
    {
      stageId: 'output',
      stageName: '8. 简报产出与企微触达',
      formula: 'P0 事件即时推送 WECOM_WEBHOOK_URL；P1/P2 记入复盘简报',
      inputs: { p0Count: p0Events.length },
      calcSteps: [
        p0Events.length
          ? `立即触发企业微信 Markdown 急报：${p0Events.map((e) => e.title).join('；')}`
          : '无 P0 级急报，不打扰用户手机，等待 15:15 / 05:30 定时汇总简报',
      ],
      outputSummary: p0Events.length ? `将推送 ${p0Events.length} 条企微 P0 急报` : '静默归档，零骚扰',
    },
  ];

  return {
    ok: true,
    dryRun: true,
    startStage: STAGE_ORDER[startIdx],
    params: {
      vix: simVix,
      qqqChgPct: simQqqChg,
      qqqClose: simQqqClose,
      prem513100: simP100,
      prem513300: simP300,
      prem159509: simP509,
      staleModule: simStaleMod || null,
    },
    steps: allTraces.slice(startIdx),
    triggeredEvents: triggeredEvents.map((e) => diagnoseAlert({ ...e, id: 0, status: 'simulated' }, simWorld)),
    consensusDiff: { before: baseWorld.consensus, after: simWorld.consensus },
  };
}

async function healAlert({ eventId = null, moduleKey = '' } = {}) {
  let targetKey = String(moduleKey || '').trim();
  let evt = null;
  if (eventId != null) {
    const list = db.aiEventList({ limit: 50 });
    evt = list.find((e) => Number(e.id) === Number(eventId)) || null;
    if (!targetKey && evt?.payload?.moduleKey) targetKey = String(evt.payload.moduleKey);
    if (!targetKey && evt?.dedupKey?.startsWith('ops:stale:')) targetKey = evt.dedupKey.replace('ops:stale:', '');
  }
  if (!targetKey) return { ok: false, error: '缺少可自愈的 moduleKey' };
  const healRes = await executeTool('heal_module', { moduleKey: targetKey }, {});
  if (evt && evt.id) {
    db.aiEventUpdate(evt.id, {
      status: healRes.ok ? 'self_healed' : 'escalated',
      resolution: {
        mode: 'manual-heal-trigger',
        summary: healRes.ok
          ? `已在工厂控制台触发 heal_module 刷新「${targetKey}」并恢复正常（耗时 ${healRes.durationMs ?? 0}ms）`
          : `触发刷新「${targetKey}」仍未完全恢复：${healRes.error || '上游降级'}`,
        healRes,
        resolvedAt: new Date().toISOString(),
      },
    });
  }
  return { ok: !!healRes.ok, moduleKey: targetKey, eventId: evt?.id || null, healRes };
}

/* ---------------- 主入口：组装完整工厂大脑全景 ---------------- */

function buildFactoryState() {
  const overview = autopilot.getOverview();
  const world = overview.world;
  const status = overview.status;
  const cacheSum = cacheRegistry.summary();
  const srcHealth = marketHub.getSourceHealth();
  const stratCatalog = typeof strategies.buildCatalog === 'function' ? strategies.buildCatalog() : { strategies: [], groups: [] };
  const stratList = Array.isArray(stratCatalog.strategies) ? stratCatalog.strategies : [];
  const stratGroups = Array.isArray(stratCatalog.groups) ? stratCatalog.groups : [];
  const toolDefs = getOpenAiTools().map((t) => t.function || {});
  const recentFacts = db.aiFactList({ limit: 10 });
  const recentEvents = overview.events || [];
  const recentRuns = overview.runs || [];

  const worldBytes = Buffer.byteLength(JSON.stringify(world), 'utf8');
  const byCategory = { quant: 0, macro: 0, thematic: 0 };
  for (const st of stratList) {
    if (st && byCategory[st.category] !== undefined) byCategory[st.category] += 1;
  }

  const etfPlan = overview.etfWatchPlan || autopilot.buildEtfWatchPlan(world);
  const etfDeep = buildEtfDeepDetail(etfPlan);
  const charts = overview.digestCharts || autopilot.buildDigestCharts(world);
  const ceilingCount = (world.coreSignals?.etf?.ceilingHits || []).length;
  const staleCoreCount = (world.opsHealth?.staleCoreModules || []).length;
  const degradedCount = (srcHealth.degraded || []).length;
  const openEvents = recentEvents.filter((e) => e.status === 'open' || e.status === 'escalated');
  const healedToday = recentEvents.filter((e) => e.day === world.day && e.status === 'self_healed');

  const lineages = buildStageLineages({
    cacheSum, srcHealth, stratList, stratGroups, byCategory, etfDeep,
    world, worldBytes, openEvents, healedToday, status, overview, toolDefs,
  });

  const st1 = statusFromHealth(UPSTREAM_DEFS.length - degradedCount, degradedCount, 0);
  const st2 = statusFromHealth(cacheSum.fresh, staleCoreCount, cacheSum.missing?.length || 0);
  const st3 = { key: 'healthy', label: `${stratList.length} 策略就绪`, tone: 'down' };
  const st4 = ceilingCount > 0
    ? { key: 'alert', label: `${ceilingCount} 标的触顶`, tone: 'up' }
    : { key: 'healthy', label: '走廊内运行', tone: 'down' };
  const st5 = {
    key: world.consensus.conflictScore >= 0.5 ? 'warn' : 'healthy',
    label: `多${world.consensus.bullish}/中${world.consensus.neutral}/空${world.consensus.bearish}`,
    tone: world.consensus.conflictScore >= 0.5 ? 'warn' : 'down',
  };
  const st6 = openEvents.length > 0
    ? { key: 'alert', label: `待关注 ${openEvents.length}`, tone: 'up' }
    : { key: 'healthy', label: '0-Token 巡检稳', tone: 'down' };
  const st7 = status.mode === 'llm'
    ? { key: 'active', label: `LLM · ${status.model}`, tone: 'accent' }
    : { key: 'healthy', label: '规则引擎 · 0 Token', tone: 'down' };
  const st8 = status.notify?.configured
    ? { key: 'healthy', label: `${status.notify.channelLabel}已接入`, tone: 'down' }
    : { key: 'warn', label: '企微待配置', tone: 'warn' };

  const stages = [
    {
      id: 'sources',
      idx: 1,
      icon: '📡',
      name: '上游源定义与采集',
      shortName: '上游源采集',
      badgeMetric: `${UPSTREAM_DEFS.length} 源`,
      zone: '数据底仓 · 进料',
      status: st1,
      desc: `9 大官方/市场数据源定义，经 market-hub 多源降级与串行队列拉取（当前降级 ${degradedCount} 源）`,
      lineage: lineages.sources,
      kpis: [
        { label: '已定义上游', value: `${UPSTREAM_DEFS.length} 类` },
        { label: '追踪探针', value: `${srcHealth.tracked || 0} 个` },
        { label: '连续失败源', value: `${degradedCount} 个`, tone: degradedCount > 0 ? 'warn' : 'down' },
        { label: '代理模式', value: config.getConfig('HTTPS_PROXY') ? '代理+直连兜底' : '全直连' },
      ],
      tableTitle: '数据源定义与降级路由清单',
      tableCols: ['数据源', '覆盖数据', '优先级', '降级链'],
      tableRows: UPSTREAM_DEFS.map((u) => [u.name, u.scope, u.priority, u.fallback]),
      inputJson: {
        module: 'lib/data/market-hub.js + lib/http-client.js',
        upstreamCount: UPSTREAM_DEFS.length,
        fallbackPolicy: '腾讯 → Yahoo → 新浪；失败返回 stale 不抛 500',
        proxyConfigured: !!config.getConfig('HTTPS_PROXY'),
      },
      outputJson: { tracked: srcHealth.tracked || 0, degradedCount, degraded: srcHealth.degraded || [] },
    },
    {
      id: 'warehouse',
      idx: 2,
      icon: '🗄️',
      name: 'L1/L2 缓存底仓',
      shortName: 'SQLite 底仓',
      badgeMetric: `${cacheSum.fresh}/${cacheSum.total}`,
      zone: '数据底仓 · 存储',
      status: st2,
      desc: `L1 内存（SWR + Single-Flight）+ L2 SQLite（${cacheSum.fresh}/${cacheSum.total} 新鲜）+ 只读种子基线兜底`,
      lineage: lineages.warehouse,
      kpis: [
        { label: '缓存总项', value: `${cacheSum.present}/${cacheSum.total}` },
        { label: '新鲜命中', value: `${cacheSum.fresh} 项`, tone: cacheSum.fresh >= cacheSum.total ? 'down' : 'warn' },
        { label: '陈旧核心模块', value: `${staleCoreCount} 个`, tone: staleCoreCount > 0 ? 'warn' : 'down' },
        { label: '敏感密钥隔离', value: '仅 .env 不入库', tone: 'down' },
      ],
      tableTitle: 'SQLite 数据底仓表结构 & 核心缓存新鲜度',
      tableCols: ['存储表 / 模块', '职责 / 状态', 'TTL / 详情'],
      tableRows: [
        ...DB_TABLES.map((t) => [t.table, t.role, 'SQLite (node:sqlite)']),
        ...(cacheSum.modules || []).slice(0, 10).map((m) => [
          `${m.label} (${m.key})`,
          m.has ? (m.ageMs != null && m.ttlMs && m.ageMs > m.ttlMs ? `已过期 ${Math.round(m.ageMs / 60000)}m` : '新鲜命中') : '缺失',
          m.ttlMs ? `TTL ${Math.round(m.ttlMs / 60000)}m` : '--',
        ]),
      ],
      inputJson: {
        layers: ['L1 MemCache (microsecond)', 'L2 SQLite data/dashboard.db', 'Readonly Seed data/seed/'],
        secretGuard: 'WECOM_WEBHOOK_URL & AI_API_KEY 标记 noDb:true 严禁写入 SQLite',
      },
      outputJson: {
        total: cacheSum.total, present: cacheSum.present, fresh: cacheSum.fresh,
        missing: cacheSum.missing || [], staleCoreModules: world.opsHealth?.staleCoreModules || [],
      },
    },
    {
      id: 'strategies',
      idx: 3,
      icon: '⚙️',
      name: '26 策略算力车间',
      shortName: '26 策略引擎',
      badgeMetric: `${stratList.length} 套`,
      zone: '量化计算 · 核心',
      status: st3,
      desc: `14 分组 / ${stratList.length} 套统一契约策略确定性算账，复用共享指标库与宏观阈值（ETF V1 冻结）`,
      lineage: lineages.strategies,
      kpis: [
        { label: '统一策略总数', value: `${stratList.length} 套` },
        { label: '分组数', value: `${stratGroups.length} 组` },
        { label: '量化 / 宏观 / 主题', value: `${byCategory.quant} / ${byCategory.macro} / ${byCategory.thematic}` },
        { label: '实时信号覆盖', value: `${(charts.strategyMatrix || []).length} 维` },
      ],
      tableTitle: '全站实时核心策略产出矩阵（红多 / 黄中 / 绿空）',
      tableCols: ['策略维度', '方向信号', '最新关键数值'],
      tableRows: (charts.strategyMatrix || []).map((m) => [
        m.label,
        m.signal === 'bullish' ? '偏多 (bullish)' : m.signal === 'bearish' ? '防守/偏空 (bearish)' : '中性 (neutral)',
        m.metric,
      ]),
      inputJson: {
        contract: 'strategy-contract-1.0',
        sharedIndicators: 'lib/strategies/indicators.js (SMA/EMA/Wilder RSI/ATR/BOLL/MACD/VRP/Z-Score)',
        macroThresholds: 'lib/strategies/macro-thresholds.js (SOFR/NetLiq/MOVE/Sahm)',
      },
      outputJson: {
        totalStrategies: stratList.length,
        groups: stratGroups.map((g) => g.label || g.id),
        byCategory,
        liveMatrix: charts.strategyMatrix || [],
      },
    },
    {
      id: 'etf_line',
      idx: 4,
      icon: '🎯',
      name: '纳指三 ETF 专线',
      shortName: '三 ETF 专线',
      badgeMetric: ceilingCount > 0 ? `${ceilingCount} 触顶` : '3 标的',
      zone: '核心盯盘 · QDII',
      status: st4,
      desc: `国泰 513100（溢${etfDeep.items[0]?.premPct ?? '--'}%）· 华夏 513300（溢${etfDeep.items[1]?.premPct ?? '--'}%）· 纳指科技 159509（溢${etfDeep.items[2]?.premPct ?? '--'}%）全因子拆解`,
      lineage: lineages.etf_line,
      etfDeepDetail: etfDeep,
      kpis: [
        { label: '国泰 513100 溢价', value: etfDeep.items[0]?.premPct != null ? `${etfDeep.items[0].premPct}%` : '--', tone: etfDeep.items[0]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '华夏 513300 溢价', value: etfDeep.items[1]?.premPct != null ? `${etfDeep.items[1].premPct}%` : '--', tone: etfDeep.items[1]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '纳指科技 159509', value: etfDeep.items[2]?.premPct != null ? `${etfDeep.items[2].premPct}%` : '--', tone: etfDeep.items[2]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '国泰−华夏价差', value: etfDeep.cathayHuaxiaSpread != null ? `${etfDeep.cathayHuaxiaSpread > 0 ? '+' : ''}${etfDeep.cathayHuaxiaSpread}%` : '--' },
      ],
      tableTitle: '三标的 V1 vs V2 预判、申赎与溢价走廊明细',
      tableCols: ['标的', '现价 / 溢价(来源)', '警戒/天花板 · 申赎', 'V1收 vs V2收 · 行动'],
      tableRows: etfDeep.items.map((x) => [
        `${x.name} (${x.code})`,
        `${x.price ?? '--'} / ${x.premPct != null ? `${x.premPct}%` : '--'} (${x.premSource})`,
        `${x.warnLine}% / ${x.ceiling}% · ${x.sgzt}`,
        `V1 ${fmtPct(x.v1ClosePct)} | V2 ${fmtPct(x.v2ClosePct)} · ${x.v2Action}`,
      ]),
      inputJson: {
        benchmarks: etfDeep.benchmarks,
        corridorWarnLines: { '513100': 18, '513300': 16, '159509': 20 },
      },
      outputJson: {
        verdict: etfDeep.verdictLabel,
        cathayHuaxiaSpread: etfDeep.cathayHuaxiaSpread,
        items: etfDeep.items,
      },
    },
    {
      id: 'world_state',
      idx: 5,
      icon: '🧬',
      name: 'WorldState 压缩仓',
      shortName: 'WorldState',
      badgeMetric: `${(worldBytes / 1024).toFixed(2)}KB`,
      zone: '事实提纯 · 2KB',
      status: st5,
      desc: `将全站数 MB 缓存无损提纯为 ${(worldBytes / 1024).toFixed(2)}KB 结构化事实帧（hash: ${world.stateHash}），供哨兵与大脑共享`,
      lineage: lineages.world_state,
      kpis: [
        { label: '事实体积', value: `${worldBytes} B` },
        { label: '多空共识', value: `多${world.consensus.bullish} / 中${world.consensus.neutral} / 空${world.consensus.bearish}` },
        { label: '冲突指数', value: `${world.consensus.conflictScore}`, tone: world.consensus.conflictScore >= 0.5 ? 'warn' : 'down' },
        { label: '历史快照帧', value: `${recentFacts.length} 帧(近10)` },
      ],
      tableTitle: 'WorldState 核心字段摘要',
      tableCols: ['维度', '最新摘要', '状态'],
      tableRows: [
        ['交易时段 (session)', world.session, world.asOf],
        ['M5+ 策略', world.coreSignals?.m5_tier ? `第 ${world.coreSignals.m5_tier.tier} 档 ${world.coreSignals.m5_tier.target}` : '暂无', world.coreSignals?.m5_tier?.signal || '--'],
        ['QQQ 三策略', world.coreSignals?.qqq_top3 ? `${world.coreSignals.qqq_top3.resonance} · 均仓 ${world.coreSignals.qqq_top3.avgExposurePct}%` : '暂无', world.coreSignals?.qqq_top3?.signal || '--'],
        ['波动率体制', world.coreSignals?.vol_regime ? `VIX ${world.coreSignals.vol_regime.vix ?? '--'} · ${world.coreSignals.vol_regime.answer}` : '暂无', world.coreSignals?.vol_regime?.signal || '--'],
        ['美联储 / 萨姆', world.coreSignals?.fed_policy ? `${world.coreSignals.fed_policy.verdict} (萨姆:${world.coreSignals.fed_policy.sahmTriggered ? '触发' : '安全'})` : '暂无', world.coreSignals?.fed_policy?.signal || '--'],
      ],
      inputJson: { builder: 'lib/data/fact-snapshot.js -> buildWorldState()', inputCaches: cacheSum.present, networkCalls: 0 },
      outputJson: world,
    },
    {
      id: 'sentinel',
      idx: 6,
      icon: '🛡️',
      name: '0-Token 哨兵质检',
      shortName: '0-Token 哨兵',
      badgeMetric: openEvents.length > 0 ? `${openEvents.length} 告警` : '0 告警',
      zone: '异常监测 · 零成本',
      status: st6,
      desc: `每 10 分钟纯 JS Diff 扫描 8 类规则 + Plan 动态阈值，2 小时防刷屏冷却（待关注 ${openEvents.length} 条）`,
      lineage: lineages.sentinel,
      kpis: [
        { label: 'Token 消耗', value: '0 Token', tone: 'down' },
        { label: 'Plan 机读规则', value: `${(overview.plan?.watchRules || []).length} 条` },
        { label: '待关注事件', value: `${openEvents.length} 条`, tone: openEvents.length > 0 ? 'up' : 'down' },
        { label: '今日已自愈', value: `${healedToday.length} 条`, tone: 'down' },
      ],
      tableTitle: '生效中的哨兵监控规则 & 最近捕获事件',
      tableCols: ['级别 / 类型', '规则或事件标题', '当前状态'],
      tableRows: [
        ...(overview.plan?.watchRules || []).map((r) => [r.severity || 'P1', r.label || r.path, `${r.path} ${r.op} ${r.value}`]),
        ...recentEvents.slice(0, 6).map((e) => [`${e.severity}/${e.kind}`, e.title, e.status]),
      ],
      inputJson: {
        engine: 'lib/data/fact-snapshot.js -> diffFacts(prev, curr, dailyPlan)',
        heartbeat: '每 10 分钟 (server/scheduler.js)',
        cooldownMs: 7200000,
        rulesCovered: ['M5换档', 'QQQ共振', '三ETF溢价走廊', '国泰-华夏价差≥3%', 'VIX倒挂/≥25', '萨姆/基差逆风', '策略冲突≥0.5', '工程缓存陈旧'],
      },
      outputJson: { openCount: openEvents.length, selfHealedToday: healedToday.length, recentEvents: recentEvents.slice(0, 8) },
    },
    {
      id: 'brain',
      idx: 7,
      icon: '🧠',
      name: 'AI 大脑决策与自愈',
      shortName: 'AI 核心大脑',
      badgeMetric: status.mode === 'llm' ? status.model : '0-Token',
      zone: '决策中枢 · ReAct',
      status: st7,
      desc: `B 类工程故障自动 heal_module 自愈；A 类交易冲突由 6 白名单工具智能体裁决（DeepSeek 开箱/未配即零 Token）`,
      lineage: lineages.brain,
      kpis: [
        { label: '运行引擎', value: status.mode === 'llm' ? `${status.provider} · ${status.model}` : '零 Token 规则引擎', tone: status.mode === 'llm' ? 'accent' : 'down' },
        { label: '白名单工具', value: `${toolDefs.length} 个（≤4步）` },
        { label: '今日 Token', value: `${status.tokensToday}/${status.dailyTokenCap}` },
        { label: '历史运行留痕', value: `${recentRuns.length} 次(近15)` },
      ],
      tableTitle: '大脑白名单工具能力 & 最近决策运行台账',
      tableCols: ['工具 / 阶段', '能力说明 / 模型', '结果 / 耗时'],
      tableRows: [
        ...toolDefs.map((t) => [t.name, t.description, '白名单只读/有界']),
        ...recentRuns.slice(0, 5).map((r) => [`[${r.phase}] #${r.id}`, `${r.model} · ${r.summary || '--'}`, `${r.tokens} tok / ${r.durationMs}ms`]),
      ],
      inputJson: {
        agent: 'lib/ai/agent.js (MAX_STEPS=4, phase-specific quant prompts + AI_CUSTOM_PROMPT)',
        llmProvider: status.provider,
        llmConfigured: status.configured,
        secretStorage: '.env / env only (noDb: true)',
        whitelistedTools: toolDefs.map((t) => t.name),
      },
      outputJson: { status, recentRuns: recentRuns.slice(0, 8) },
    },
    {
      id: 'output',
      idx: 8,
      icon: '🚀',
      name: '简报产出与企微触达',
      shortName: '企微与产出',
      badgeMetric: status.notify?.configured ? status.notify.channelLabel : '待配企微',
      zone: '发运中心 · 触达',
      status: st8,
      desc: `定时产出盘前 Plan、可视化 SVG 盘后复盘简报，经企业微信首选通道主动触达与全站 17 页消费`,
      lineage: lineages.output,
      kpis: [
        { label: 'IM 推送通道', value: status.notify?.configured ? status.notify.channelLabel : '未配置', tone: status.notify?.configured ? 'down' : 'warn' },
        { label: '今日定策 Plan', value: overview.plan ? overview.plan.verdict : '未生成' },
        { label: '最新复盘简报', value: overview.digest ? overview.digest.verdict : '未生成' },
        { label: '定时触达槽位', value: '08:30 / 15:15 / 21:00 / 05:30' },
      ],
      tableTitle: '自动化产线发运时刻表与交付通道',
      tableCols: ['产线交付物', '触发时机 / 通道', '当前产出状态'],
      tableRows: [
        ['盘前盯盘定策 Plan', '工作日 08:30（A股） / 21:00（美股）', overview.plan ? `${overview.plan.day} · ${overview.plan.verdict}` : '待触发'],
        ['可视化复盘简报 Digest', '工作日 15:15（A股收盘） / 05:30（美股收盘）', overview.digest ? `${overview.digest.day} · ${overview.digest.verdict}` : '待触发'],
        ['P0 急报即时推送', 'WECOM_WEBHOOK_URL（企业微信 Markdown + errcode 校验）', status.notify?.configured ? `${status.notify.channelLabel} (${status.notify.sourceKey})` : '请在配置面板填写'],
        ['全站前端消费', '11 旧页 + 5 主题页 + /api 组件库 + 顶栏 SiteAiDrawer', '实时联动'],
      ],
      inputJson: { notifyChannel: status.notify, schedulesBjt: ['08:30 plan_cn', '15:15 digest_cn', '21:00 plan_us', '05:30 digest_us'] },
      outputJson: {
        plan: overview.plan ? { day: overview.plan.day, verdict: overview.plan.verdict, summary: overview.plan.summary, rules: (overview.plan.watchRules || []).length } : null,
        digest: overview.digest ? { day: overview.digest.day, slot: overview.digest.slot, verdict: overview.digest.verdict, summary: overview.digest.summary } : null,
      },
    },
  ];

  // 结构化预警诊断清单（优先待关注/升级事件，附完整归因与处置指引）
  const alerts = recentEvents
    .filter((e) => e.status !== 'dismissed')
    .slice(0, 12)
    .map((e) => diagnoseAlert(e, world));

  // 合并决策流转时间线
  const timeline = [];
  for (const e of recentEvents.slice(0, 12)) {
    timeline.push({
      ts: e.ts,
      type: 'event',
      badge: `${e.severity} · ${e.status === 'self_healed' ? '自动自愈' : e.status === 'escalated' ? '升级告警' : e.status === 'dismissed' ? '已忽略' : '待关注'}`,
      tone: e.status === 'self_healed' ? 'down' : (e.severity === 'P0' || e.status === 'escalated' ? 'up' : 'warn'),
      stageId: e.kind === 'ops' ? 'warehouse' : (String(e.dedupKey || '').startsWith('etf:') ? 'etf_line' : 'sentinel'),
      title: e.title,
      detail: e.resolution?.summary || `${e.kind} · ${e.dedupKey}`,
    });
  }
  for (const r of recentRuns.slice(0, 10)) {
    timeline.push({
      ts: r.ts,
      type: 'run',
      badge: `大脑 · ${r.phase}`,
      tone: r.model === 'rule-engine' ? 'down' : 'accent',
      stageId: r.phase === 'plan' || r.phase === 'digest' ? 'output' : 'brain',
      title: r.summary || `执行 ${r.phase} 推理`,
      detail: `模型 ${r.model} · 工具步数 ${r.stepCount} · Token ${r.tokens} · 耗时 ${r.durationMs}ms`,
    });
  }
  for (const f of recentFacts.slice(0, 6)) {
    const c = f.fact?.consensus || {};
    timeline.push({
      ts: f.ts,
      type: 'fact',
      badge: 'WorldState 帧',
      tone: 'neutral',
      stageId: 'world_state',
      title: `事实压缩入库 · hash ${f.stateHash}`,
      detail: `共识 多${c.bullish ?? 0}/中${c.neutral ?? 0}/空${c.bearish ?? 0} · 冲突度 ${c.conflictScore ?? 0}`,
    });
  }
  timeline.sort((a, b) => (b.ts || 0) - (a.ts || 0));

  const marketEventAlerts = alerts.filter((a) => a.kind !== 'ops');
  const opsAlerts = alerts.filter((a) => a.kind === 'ops');
  const opsActiveAlerts = opsAlerts.filter((a) => a.status === 'open' || a.status === 'escalated');
  const opsHealedAlerts = opsAlerts.filter((a) => a.status === 'self_healed');
  const opsAutoHeal = autopilot.getAutoHealState();

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf: world.asOf,
    session: world.session,
    summary: {
      totalStages: stages.length,
      freshCaches: cacheSum.fresh,
      totalCaches: cacheSum.total,
      totalStrategies: stratList.length,
      openEvents: openEvents.length,
      openMarketEvents: marketEventAlerts.filter((a) => a.status === 'open' || a.status === 'escalated').length,
      openOpsEvents: opsActiveAlerts.length,
      selfHealedToday: healedToday.length,
      worldBytes,
      consensus: world.consensus,
      llmMode: status.mode,
      llmModel: status.model,
      notifyChannel: status.notify?.channelLabel || '未配置',
      simDefaults: {
        vix: world.coreSignals?.vol_regime?.vix ?? 18.5,
        qqqChgPct: 0,
        prem513100: etfDeep.items[0]?.premPct ?? 20.33,
        prem513300: etfDeep.items[1]?.premPct ?? 18.83,
        prem159509: etfDeep.items[2]?.premPct ?? 40.67,
      },
    },
    stages,
    alerts,
    marketEventAlerts,
    opsAlerts,
    opsActiveAlerts,
    opsHealedAlerts,
    staleCoreModules: world.opsHealth?.staleCoreModules || [],
    opsAutoHeal,
    timeline: timeline.slice(0, 24),
  };
}

module.exports = {
  buildFactoryState,
  simulatePipeline,
  healAlert,
  diagnoseAlert,
  buildEtfDeepDetail,
  UPSTREAM_DEFS,
  DB_TABLES,
};
