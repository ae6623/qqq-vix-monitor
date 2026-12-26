'use strict';

/**
 * 生产工厂与 AI 核心大脑实时全景聚合器（lib/factory-state.js）：
 *   - 纯本地毫秒级读取 SQLite + cache-registry + market-hub + strategies + autopilot（零额外上游请求）
 *   - 输出 8 大生产工位（含输入/输出 JSON、结构化产物、健康状态与 3D 空间坐标元数据）与合并决策流转时间线
 */

const db = require('./db');
const config = require('./config');
const cacheRegistry = require('./cache-registry');
const marketHub = require('./data/market-hub');
const strategies = require('./strategies');
const autopilot = require('./ai/autopilot');
const { getOpenAiTools } = require('./ai/tools');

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

function statusFromHealth(okCount, warnCount, badCount) {
  if (badCount > 0) return { key: 'alert', label: '告警/待处理', tone: 'up' };
  if (warnCount > 0) return { key: 'warn', label: '部分降级', tone: 'warn' };
  if (okCount > 0) return { key: 'healthy', label: '运行正常', tone: 'down' };
  return { key: 'idle', label: '待机就绪', tone: 'neutral' };
}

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
  const charts = overview.digestCharts || autopilot.buildDigestCharts(world);
  const ceilingCount = (world.coreSignals?.etf?.ceilingHits || []).length;
  const staleCoreCount = (world.opsHealth?.staleCoreModules || []).length;
  const degradedCount = (srcHealth.degraded || []).length;
  const openEvents = recentEvents.filter((e) => e.status === 'open' || e.status === 'escalated');
  const healedToday = recentEvents.filter((e) => e.day === world.day && e.status === 'self_healed');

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
      outputJson: {
        tracked: srcHealth.tracked || 0,
        degradedCount,
        degraded: srcHealth.degraded || [],
      },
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
        total: cacheSum.total,
        present: cacheSum.present,
        fresh: cacheSum.fresh,
        missing: cacheSum.missing || [],
        staleCoreModules: world.opsHealth?.staleCoreModules || [],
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
      desc: `国泰 513100 · 华夏 513300 · 纳指科技 159509 实时溢价走廊、安全垫、V2 预判与国泰-华夏价差`,
      kpis: [
        { label: '国泰 513100 溢价', value: etfPlan.items[0]?.premPct != null ? `${etfPlan.items[0].premPct}%` : '--', tone: etfPlan.items[0]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '华夏 513300 溢价', value: etfPlan.items[1]?.premPct != null ? `${etfPlan.items[1].premPct}%` : '--', tone: etfPlan.items[1]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '纳指科技 159509', value: etfPlan.items[2]?.premPct != null ? `${etfPlan.items[2].premPct}%` : '--', tone: etfPlan.items[2]?.status === 'ceiling' ? 'up' : 'down' },
        { label: '国泰−华夏价差', value: etfPlan.cathayHuaxiaSpread != null ? `${etfPlan.cathayHuaxiaSpread > 0 ? '+' : ''}${etfPlan.cathayHuaxiaSpread}%` : '--' },
      ],
      tableTitle: '三标的实时监控 Plan 明细',
      tableCols: ['标的', '现价 / 溢价', '警戒线 / 状态', 'AI 盯盘立场'],
      tableRows: (etfPlan.items || []).map((x) => [
        `${x.name} (${x.code})`,
        `${x.price ?? '--'} / ${x.premPct != null ? `${x.premPct}%` : '--'}`,
        `${x.warnLine}% · ${x.statusLabel}`,
        x.stance,
      ]),
      inputJson: {
        targets: ['513100 (国泰纳指)', '513300 (华夏纳指)', '159509 (景顺纳指科技)'],
        corridorWarnLines: { '513100': 18, '513300': 16, '159509': 20 },
        spreadAlertThresholdPct: 3.0,
      },
      outputJson: etfPlan,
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
      inputJson: {
        builder: 'lib/data/fact-snapshot.js -> buildWorldState()',
        inputCaches: cacheSum.present,
        networkCalls: 0,
      },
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
      outputJson: {
        openCount: openEvents.length,
        selfHealedToday: healedToday.length,
        recentEvents: recentEvents.slice(0, 8),
      },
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
      outputJson: {
        status,
        recentRuns: recentRuns.slice(0, 8),
      },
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
      inputJson: {
        notifyChannel: status.notify,
        schedulesBjt: ['08:30 plan_cn', '15:15 digest_cn', '21:00 plan_us', '05:30 digest_us'],
      },
      outputJson: {
        plan: overview.plan ? { day: overview.plan.day, verdict: overview.plan.verdict, summary: overview.plan.summary, rules: (overview.plan.watchRules || []).length } : null,
        digest: overview.digest ? { day: overview.digest.day, slot: overview.digest.slot, verdict: overview.digest.verdict, summary: overview.digest.summary } : null,
      },
    },
  ];

  // 合并决策流转时间线（事件 + 大脑运行 + 事实快照帧）
  const timeline = [];
  for (const e of recentEvents.slice(0, 12)) {
    timeline.push({
      ts: e.ts,
      type: 'event',
      badge: `${e.severity} · ${e.status === 'self_healed' ? '自动自愈' : e.status === 'escalated' ? '升级告警' : e.status === 'dismissed' ? '已忽略' : '待关注'}`,
      tone: e.status === 'self_healed' ? 'down' : (e.severity === 'P0' || e.status === 'escalated' ? 'up' : 'warn'),
      stageId: e.kind === 'ops' ? 'brain' : 'sentinel',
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
      selfHealedToday: healedToday.length,
      worldBytes,
      consensus: world.consensus,
      llmMode: status.mode,
      llmModel: status.model,
      notifyChannel: status.notify?.channelLabel || '未配置',
    },
    stages,
    timeline: timeline.slice(0, 24),
  };
}

module.exports = {
  buildFactoryState,
  UPSTREAM_DEFS,
  DB_TABLES,
};
