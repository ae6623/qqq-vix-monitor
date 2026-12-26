'use strict';

/**
 * AI-Native 全链路自治编排器（Plan → Monitor → Resolve → Digest）：
 *   1. runPlan()        — 每日 08:30 / 21:00 生成当日盯盘计划与结构化 watchRules
 *   2. runMonitorTick() — 每 10 分钟零 Token Diff，发现交易跃迁/策略冲突/工程故障
 *   3. resolveEvent()   — 工程事件先自动自愈（heal_module）再视结果升级；交易/冲突事件唤醒智能体裁决与 P0 推送
 *   4. runDigest(slot)  — 15:15 A 股收盘 / 05:30 美股收盘自动生成复盘简报
 *   5. askQuestion(q)   — 基于最新 WorldState + Plan + Digest + Events 一键问答
 */

const db = require('../db');
const { buildWorldState, diffFacts } = require('../data/fact-snapshot');
const { getStatus: getLlmStatus, testConnection: testLlmConnection } = require('./llm-client');
const { runAgent } = require('./agent');
const { executeTool } = require('./tools');
const { sendNotification, getNotifyStatus } = require('../notify');

const PLAN_KV_KEY = 'ai-daily-plan-v1';
const DIGEST_KV_KEY = 'ai-latest-digest-v1';
const EVENT_COOLDOWN_MS = 2 * 3600 * 1000;
const FACT_SAVE_INTERVAL_MS = 30 * 60 * 1000;

function readKv(key) {
  try { return db.kvGet(key)?.value || null; } catch { return null; }
}

function bjtClock(nowMs = Date.now()) {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  return {
    day: bjt.toISOString().slice(0, 10),
    hhmm: `${String(bjt.getUTCHours()).padStart(2, '0')}:${String(bjt.getUTCMinutes()).padStart(2, '0')}`,
    dow: bjt.getUTCDay(),
  };
}

/* ---------------- 确定性规则引擎降级模板（无 AI_API_KEY 时零成本闭环） ---------------- */

function ruleBuildPlan(world, lastDigest) {
  const s = world.coreSignals || {};
  const cons = world.consensus || { bullish: 0, neutral: 0, bearish: 0 };
  const tone = cons.bullish >= cons.bearish + 2 ? '偏多顺风' : cons.bearish >= cons.bullish + 2 ? '偏空防守' : '震荡分化';

  const watchRules = [];
  const focusPoints = [];
  if (s.vol_regime) {
    watchRules.push({
      label: 'VIX 突破 25 警戒线',
      path: 'coreSignals.vol_regime.vix',
      op: '>=',
      value: 25,
      severity: 'P1',
    });
    focusPoints.push(`波动率：VIX ${s.vol_regime.vix ?? '--'}（${s.vol_regime.answer || '正常'}），紧盯 25 警戒线与期限是否倒挂`);
  }
  if (s.etf?.items?.['513100']) {
    const e100 = s.etf.items['513100'];
    watchRules.push({
      label: '513100 溢价触及 18% 走廊天花板',
      path: 'coreSignals.etf.items.513100.premPct',
      op: '>=',
      value: 18,
      severity: 'P0',
    });
    focusPoints.push(`纳指 ETF：513100 溢价 ${e100.premPct ?? '--'}%（警戒线 ${e100.warnLine}%），高溢价严防追高杀溢价`);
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
  if (s.etf?.ceilingHits?.length) avoid.push(`场内 ${s.etf.ceilingHits.map((x) => x.code).join('/')} 已达高溢价走廊，切忌追高`);
  if (s.fed_policy?.sahmTriggered) avoid.push('萨姆规则已触发，防范衰退式盈利杀，严禁盲目加杠杆');
  if (!avoid.length) avoid.push('严守 M5+ 与 QQQ 四档阶梯纪律，单日异动不情绪化追涨杀跌');

  return {
    day: world.day,
    session: world.session,
    verdict: tone,
    summary: `全站 ${cons.total} 维核心信号呈「${tone}」（多 ${cons.bullish} / 中 ${cons.neutral} / 空 ${cons.bearish}）${lastDigest?.verdict ? `；承接上期复盘「${lastDigest.verdict}」` : ''}。`,
    focusPoints,
    watchRules,
    avoid,
    bullets: focusPoints.slice(0, 4),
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
    conflicts,
    actions,
    bullets: [evt.title, ...actions],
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
    slot,
    day: world.day,
    asOf: world.asOf,
    verdict,
    summary: `【${slot === 'cn_close' ? 'A股收盘' : slot === 'us_close' ? '美股收盘' : '定时'}简报】全站呈「${verdict}」，缓存健康 ${world.opsHealth.freshCaches}/${world.opsHealth.totalCaches}，已自动自愈 ${healed.length} 项异常。`,
    bullets,
    actions,
    planAlignment: plan ? `对照今日 Plan「${plan.verdict}」持续跟踪 ${plan.watchRules?.length || 0} 条规则` : '尚未生成今日 Plan',
    opsSummary: {
      totalEvents: recentEvents.length,
      selfHealed: healed.length,
      escalated: openHigh.length,
      freshCaches: world.opsHealth.freshCaches,
      totalCaches: world.opsHealth.totalCaches,
    },
  };
}

function ruleAnswerQuestion(question, world, plan, digest, events) {
  const q = String(question || '').trim();
  const s = world.coreSignals || {};
  const cons = world.consensus || {};
  const hits = [];
  if (/溢价|etf|513100|513300|159509/i.test(q) && s.etf) {
    hits.push(`纳指 ETF 判定「${s.etf.verdict || '--'}」（得分 ${s.etf.score ?? '--'}）；走廊警戒命中：${s.etf.ceilingHits?.length ? s.etf.ceilingHits.map((x) => `${x.code} ${x.premPct}%`).join('、') : '无'}。`);
  }
  if (/m5|仓位|加仓|减仓|tqqq|sgov/i.test(q) && s.m5_tier) {
    hits.push(`M5+ 当前第 ${s.m5_tier.tier} 档「${s.m5_tier.tierName || ''}」，目标配置 ${s.m5_tier.target || '--'}（QQQ 等效 Beta ${s.m5_tier.qqqBeta ?? '--'}x）。`);
  }
  if (/qqq|三策略|波段/i.test(q) && s.qqq_top3) {
    hits.push(`QQQ 三策略共振「${s.qqq_top3.resonance}」，平均仓位 ${s.qqq_top3.avgExposurePct ?? '--'}%，现价 ${s.qqq_top3.close ?? '--'} vs MA20 ${s.qqq_top3.ma20 ?? '--'}。`);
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

/* ---------------- 四阶段主流程 ---------------- */

async function runPlan(opts = {}) {
  const world = opts.worldState || buildWorldState();
  const lastDigest = readKv(DIGEST_KV_KEY);
  const res = await runAgent({
    phase: 'plan',
    goal: '基于最新 WorldState 与上期复盘，制定今日盯盘计划（定调、3-5 条重点观察、2-4 条可机读 watchRules 数值阈值、禁忌提醒）。',
    context: { world, lastDigest },
    outputSchemaHint: '{"verdict":"偏多/中性/防守","summary":"一句话定调","focusPoints":["..."],"watchRules":[{"label":"...","path":"coreSignals.vol_regime.vix","op":">=","value":25,"severity":"P1"}],"avoid":["..."],"bullets":["..."]}',
    allowedTools: ['get_world_state', 'query_recent_facts', 'eval_strategy'],
    fallbackFn: () => ruleBuildPlan(world, lastDigest),
    runtime: { worldState: world, ...(opts.runtime || {}) },
    llmOverrides: opts.llmOverrides,
    fetchFn: opts.fetchFn,
    persist: opts.persist !== false,
  });
  const plan = {
    ...res.output,
    day: world.day,
    session: world.session,
    generatedAt: new Date().toISOString(),
    mode: res.mode,
    model: res.model,
    runId: res.runId,
  };
  if (opts.persist !== false) db.kvSet(PLAN_KV_KEY, plan);
  return { ok: true, plan, run: res };
}

async function resolveEvent(evt, world, opts = {}) {
  // B 类工程事件：先确定性自愈（不浪费 LLM Token），恢复则静默归档；失败才升级
  if (evt.kind === 'ops' && evt.payload?.moduleKey) {
    const healRes = await executeTool('heal_module', { moduleKey: evt.payload.moduleKey }, opts.runtime || {});
    if (healRes && healRes.ok) {
      const resolution = {
        mode: 'auto-heal',
        summary: `已自动刷新模块「${evt.payload.moduleKey}」并恢复正常（耗时 ${healRes.durationMs ?? 0}ms）`,
        healRes,
        resolvedAt: new Date().toISOString(),
      };
      if (evt.id && opts.persist !== false) db.aiEventUpdate(evt.id, { status: 'self_healed', resolution });
      return { ok: true, status: 'self_healed', resolution };
    }
    const resolution = {
      mode: 'auto-heal-failed',
      summary: `自动自愈模块「${evt.payload.moduleKey}」失败：${healRes?.error || '仍处于 stale 状态'}，已升级人工关注`,
      healRes,
      resolvedAt: new Date().toISOString(),
    };
    if (evt.id && opts.persist !== false) db.aiEventUpdate(evt.id, { status: 'escalated', resolution });
    if (opts.notify !== false) {
      await (opts.notifyFn || sendNotification)({
        severity: 'P1',
        title: `工程自愈失败：${evt.title}`,
        bullets: [resolution.summary],
        footer: '落雨 AI 运维哨兵',
      });
    }
    return { ok: false, status: 'escalated', resolution };
  }

  // A 类交易/风控/冲突事件：唤醒 Agent 跨模块裁决
  const res = await runAgent({
    phase: 'resolve',
    goal: `分析并裁决刚触发的事件「${evt.title}」，核对跨模块冲突并给出明确、克制的纪律行动建议。`,
    context: { event: evt, world },
    outputSchemaHint: '{"summary":"一句话结论","verdict":"行动定调","conflicts":["..."],"actions":["..."],"bullets":["..."]}',
    allowedTools: ['get_world_state', 'eval_strategy', 'query_recent_facts', 'check_ops_health'],
    triggerEventId: evt.id || null,
    fallbackFn: () => ruleResolveTradingEvent(evt, world),
    runtime: { worldState: world, ...(opts.runtime || {}) },
    llmOverrides: opts.llmOverrides,
    fetchFn: opts.fetchFn,
    persist: opts.persist !== false,
  });

  const resolution = {
    mode: res.mode,
    model: res.model,
    runId: res.runId,
    ...res.output,
    resolvedAt: new Date().toISOString(),
  };
  const nextStatus = evt.severity === 'P0' ? 'escalated' : 'open';
  if (evt.id && opts.persist !== false) db.aiEventUpdate(evt.id, { status: nextStatus, resolution });

  if (evt.severity === 'P0' && opts.notify !== false) {
    await (opts.notifyFn || sendNotification)({
      severity: 'P0',
      title: evt.title,
      bullets: [
        resolution.summary || '',
        ...(Array.isArray(resolution.actions) ? resolution.actions : []),
      ].filter(Boolean),
      footer: `模型: ${res.model} · 落雨 AI 哨兵`,
    });
  }
  return { ok: true, status: nextStatus, resolution, run: res };
}

async function runMonitorTick(opts = {}) {
  const curr = opts.worldState || buildWorldState();
  const prevRow = opts.prevWorldState ? { ts: opts.prevWorldState.ts, stateHash: opts.prevWorldState.stateHash, fact: opts.prevWorldState } : db.aiFactLatest();
  const prev = prevRow ? prevRow.fact : null;
  const dailyPlan = opts.dailyPlan || readKv(PLAN_KV_KEY);

  // 状态变化或超过 30 分钟保存一帧事实快照
  let factSaved = false;
  if (opts.persist !== false) {
    const hashChanged = !prevRow || prevRow.stateHash !== curr.stateHash;
    const overdue = !prevRow || (curr.ts - prevRow.ts >= FACT_SAVE_INTERVAL_MS);
    if (hashChanged || overdue) {
      db.aiFactSave(curr);
      factSaved = true;
    }
  }

  const rawEvents = diffFacts(prev, curr, dailyPlan);
  const triggered = [];
  const resolutions = [];

  for (const evt of rawEvents) {
    const dup = opts.persist !== false ? db.aiEventRecentByDedup(evt.dedupKey, opts.cooldownMs ?? EVENT_COOLDOWN_MS) : null;
    if (dup) continue;
    const id = opts.persist !== false ? db.aiEventSave(evt) : 0;
    const saved = { ...evt, id };
    triggered.push(saved);
    if (opts.autoResolve !== false) {
      const r = await resolveEvent(saved, curr, opts);
      resolutions.push({ eventId: id, dedupKey: evt.dedupKey, ...r });
    }
  }

  return {
    ok: true,
    asOf: curr.asOf,
    stateHash: curr.stateHash,
    factSaved,
    rawEventCount: rawEvents.length,
    triggeredCount: triggered.length,
    triggered,
    resolutions,
  };
}

async function runDigest(slot = 'manual', opts = {}) {
  const world = opts.worldState || buildWorldState();
  const plan = readKv(PLAN_KV_KEY);
  const recentEvents = db.aiEventList({ limit: 30 }).filter((e) => e.day === world.day);
  const res = await runAgent({
    phase: 'digest',
    goal: `生成【${slot}】盘后/阶段复盘简报：总结 26 策略综合方向、今日触发事件与工程自愈情况，并列出下一交易时段应对清单。`,
    context: { slot, world, plan, todayEvents: recentEvents.slice(0, 12) },
    outputSchemaHint: '{"verdict":"顺风偏多/中性震荡/逆风防守","summary":"简报摘要","bullets":["..."],"actions":["..."],"planAlignment":"对照今日Plan复盘"}',
    allowedTools: ['get_world_state', 'query_recent_facts', 'check_ops_health'],
    fallbackFn: () => ruleBuildDigest(slot, world, recentEvents, plan),
    runtime: { worldState: world, ...(opts.runtime || {}) },
    llmOverrides: opts.llmOverrides,
    fetchFn: opts.fetchFn,
    persist: opts.persist !== false,
  });

  const digest = {
    ...res.output,
    slot,
    day: world.day,
    asOf: world.asOf,
    generatedAt: new Date().toISOString(),
    mode: res.mode,
    model: res.model,
    runId: res.runId,
  };
  if (opts.persist !== false) db.kvSet(DIGEST_KV_KEY, digest);
  if (opts.notify === true) {
    await (opts.notifyFn || sendNotification)({
      severity: 'P2',
      title: `落雨每日复盘（${slot}）· ${digest.verdict || ''}`,
      bullets: [digest.summary, ...(Array.isArray(digest.bullets) ? digest.bullets.slice(0, 4) : [])].filter(Boolean),
      footer: `模型: ${res.model}`,
    });
  }
  return { ok: true, digest, run: res };
}

async function askQuestion(question, opts = {}) {
  const q = String(question || '').trim();
  if (!q) return { ok: false, error: '请输入你想询问的问题' };
  const world = opts.worldState || buildWorldState();
  const plan = readKv(PLAN_KV_KEY);
  const digest = readKv(DIGEST_KV_KEY);
  const recentEvents = db.aiEventList({ limit: 10 });
  const res = await runAgent({
    phase: 'ask',
    goal: `直接回答用户关于当前盘面、策略或系统状态的追问：「${q}」。`,
    context: { question: q, world, plan, digest, recentEvents },
    outputSchemaHint: '{"summary":"直接结论","verdict":"偏多/中性/防守","bullets":["关键数据依据1","关键数据依据2"],"actions":["纪律参考"]}',
    allowedTools: ['get_world_state', 'eval_strategy', 'query_recent_facts', 'check_ops_health'],
    fallbackFn: () => ruleAnswerQuestion(q, world, plan, digest, recentEvents),
    runtime: { worldState: world, ...(opts.runtime || {}) },
    llmOverrides: opts.llmOverrides,
    fetchFn: opts.fetchFn,
    persist: opts.persist !== false,
  });
  return {
    ok: true,
    question: q,
    mode: res.mode,
    model: res.model,
    runId: res.runId,
    durationMs: res.durationMs,
    answer: res.output,
  };
}

function getOverview() {
  const world = buildWorldState();
  const llm = getLlmStatus();
  const notify = getNotifyStatus();
  const plan = readKv(PLAN_KV_KEY);
  const digest = readKv(DIGEST_KV_KEY);
  const events = db.aiEventList({ limit: 25 });
  const runs = db.aiRunList({ limit: 15 });
  const openCount = events.filter((e) => e.status === 'open' || e.status === 'escalated').length;
  const selfHealedToday = events.filter((e) => e.day === world.day && e.status === 'self_healed').length;
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    status: {
      ...llm,
      notify,
      session: world.session,
      openEvents: openCount,
      selfHealedToday,
      freshCaches: world.opsHealth.freshCaches,
      totalCaches: world.opsHealth.totalCaches,
    },
    world,
    plan,
    digest,
    events,
    runs: runs.map((r) => ({
      id: r.id,
      ts: r.ts,
      day: r.day,
      phase: r.phase,
      model: r.model,
      tokens: (r.tokensIn || 0) + (r.tokensOut || 0),
      stepCount: Array.isArray(r.steps) ? r.steps.length : 0,
      summary: r.output?.summary || '',
      durationMs: r.durationMs,
    })),
  };
}

// 供 server/scheduler.js 定时调用的日历触发器（避免同一窗口重复跑）
let lastScheduledSlots = {};
async function scheduledHeartbeat() {
  const clock = bjtClock();
  const out = { monitor: null, plan: null, digest: null };
  try {
    out.monitor = await runMonitorTick({ autoResolve: true });
  } catch (e) {
    console.warn('[ai-autopilot] monitor tick 异常:', e.message);
  }
  const slotKey = (tag) => `${clock.day}:${tag}`;
  // 08:30-08:45 A股盘前定策；21:00-21:15 美股盘前定策
  if (clock.dow >= 1 && clock.dow <= 5) {
    if (clock.hhmm >= '08:30' && clock.hhmm < '08:45' && !lastScheduledSlots[slotKey('plan_cn')]) {
      lastScheduledSlots[slotKey('plan_cn')] = true;
      out.plan = await runPlan().catch((e) => ({ ok: false, error: e.message }));
    }
    if (clock.hhmm >= '21:00' && clock.hhmm < '21:15' && !lastScheduledSlots[slotKey('plan_us')]) {
      lastScheduledSlots[slotKey('plan_us')] = true;
      out.plan = await runPlan().catch((e) => ({ ok: false, error: e.message }));
    }
    if (clock.hhmm >= '15:15' && clock.hhmm < '15:30' && !lastScheduledSlots[slotKey('digest_cn')]) {
      lastScheduledSlots[slotKey('digest_cn')] = true;
      out.digest = await runDigest('cn_close', { notify: true }).catch((e) => ({ ok: false, error: e.message }));
    }
    if (clock.hhmm >= '05:30' && clock.hhmm < '05:45' && !lastScheduledSlots[slotKey('digest_us')]) {
      lastScheduledSlots[slotKey('digest_us')] = true;
      out.digest = await runDigest('us_close', { notify: true }).catch((e) => ({ ok: false, error: e.message }));
    }
  }
  return out;
}

async function testNotify(opts = {}) {
  const world = opts.worldState || buildWorldState();
  const cons = world.consensus || {};
  const s = world.coreSignals || {};
  const bullets = [
    `全站策略共识：多 ${cons.bullish ?? 0} / 中 ${cons.neutral ?? 0} / 空 ${cons.bearish ?? 0}（冲突度 ${cons.conflictScore ?? 0}）`,
    s.m5_tier ? `M5+ 策略：第 ${s.m5_tier.tier} 档「${s.m5_tier.tierName || ''}」→ ${s.m5_tier.target || '--'}` : 'M5+ 策略：暂无快照',
    s.vol_regime ? `波动率：VIX ${s.vol_regime.vix ?? '--'}（${s.vol_regime.answer || '--'}）` : '波动率：暂无快照',
    `缓存健康：${world.opsHealth.freshCaches}/${world.opsHealth.totalCaches} 项新鲜`,
  ];
  return (opts.notifyFn || sendNotification)({
    severity: 'P2',
    title: '落雨 AI 哨兵 · 企业微信通道连通测试',
    bullets,
    footer: `模式: 零 Token 规则哨兵 · ${world.asOf.slice(0, 16).replace('T', ' ')} UTC`,
  }, opts);
}

async function testLlm(opts = {}) {
  return testLlmConnection({ overrides: opts.llmOverrides, fetchFn: opts.fetchFn });
}

module.exports = {
  runPlan,
  runMonitorTick,
  resolveEvent,
  runDigest,
  askQuestion,
  testNotify,
  testLlm,
  getOverview,
  scheduledHeartbeat,
  PLAN_KV_KEY,
  DIGEST_KV_KEY,
};
