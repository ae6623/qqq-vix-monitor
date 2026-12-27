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
const {
  buildEtfWatchPlan,
  buildDigestCharts,
  ruleBuildPlan,
  ruleResolveTradingEvent,
  ruleBuildDigest,
  ruleAnswerQuestion,
} = require('./autopilot-rules');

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

/* ---------------- 确定性规则与图表模板已拆至 ./autopilot-rules.js ---------------- */

/* ---------------- 四阶段主流程 ---------------- */

async function runPlan(opts = {}) {
  const world = opts.worldState || buildWorldState();
  const lastDigest = readKv(DIGEST_KV_KEY);
  const etfWatchPlan = buildEtfWatchPlan(world);
  const res = await runAgent({
    phase: 'plan',
    goal: '基于最新 WorldState、纳指三 ETF（国泰 513100 / 华夏 513300 / 纳指科技 159509）实时溢价走廊与上期复盘，制定今日盯盘计划（定调、3-5 条重点观察、覆盖三 ETF 与 VIX 的机读 watchRules 数值阈值、禁忌提醒）。',
    context: { world, etfWatchPlan, lastDigest },
    outputSchemaHint: '{"verdict":"偏多/中性/防守","summary":"一句话定调","focusPoints":["..."],"watchRules":[{"label":"...","path":"coreSignals.etf.items.513100.premPct","op":">=","value":18,"severity":"P0"}],"avoid":["..."],"bullets":["..."]}',
    allowedTools: ['get_world_state', 'query_recent_facts', 'eval_strategy'],
    fallbackFn: () => ruleBuildPlan(world, lastDigest),
    runtime: { worldState: world, ...(opts.runtime || {}) },
    llmOverrides: opts.llmOverrides,
    fetchFn: opts.fetchFn,
    persist: opts.persist !== false,
  });
  const plan = {
    ...res.output,
    etfWatchPlan,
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

function reconcileRecoveredOpsEvents(world, opts = {}) {
  const staleKeys = new Set((world?.opsHealth?.staleCoreModules || []).map((x) => x.key));
  const degradedSources = new Set((world?.opsHealth?.degradedSources || []).map((x) => x.source));
  const healed = [];
  for (const evt of db.aiEventList({ limit: 100 })) {
    if (evt.kind !== 'ops') continue;
    const dedupKey = String(evt.dedupKey || '');
    if (!dedupKey.startsWith('ops:stale:') && !dedupKey.startsWith('ops:source:')) continue;
    if (evt.status !== 'open' && evt.status !== 'escalated') continue;
    if (dedupKey.startsWith('ops:stale:')) {
      const moduleKey = evt.payload?.moduleKey || dedupKey.slice('ops:stale:'.length);
      if (staleKeys.has(moduleKey)) continue;
      const resolution = {
        mode: 'auto-recovered',
        summary: `缓存「${moduleKey}」已恢复正常新鲜度，旧告警自动归档`,
        resolvedAt: new Date().toISOString(),
      };
      if (opts.persist !== false && evt.id) db.aiEventUpdate(evt.id, { status: 'self_healed', resolution });
      healed.push({ eventId: evt.id, dedupKey, moduleKey });
      continue;
    }
    const source = evt.payload?.source || dedupKey.slice('ops:source:'.length);
    if (degradedSources.has(source)) continue;
    const resolution = {
      mode: 'auto-recovered',
      summary: `上游数据源「${source}」已恢复，旧告警自动归档`,
      resolvedAt: new Date().toISOString(),
    };
    if (opts.persist !== false && evt.id) db.aiEventUpdate(evt.id, { status: 'self_healed', resolution });
    healed.push({ eventId: evt.id, dedupKey, source });
  }
  return healed;
}

const AUTO_HEAL_BACKOFF_MS = [15 * 60 * 1000, 30 * 60 * 1000, 60 * 60 * 1000];
const AUTO_HEAL_MAX_ATTEMPTS = 3;
const PROACTIVE_HEAL_COOLDOWN_MS = 5 * 60 * 1000;

const inflightProactiveHeals = new Set();
const lastProactiveHealAt = new Map();
const recentProactiveResults = [];
let lastProactiveSweepAt = null;

function getAutoHealState() {
  return {
    runningModules: [...inflightProactiveHeals],
    runningCount: inflightProactiveHeals.size,
    lastSweepAt: lastProactiveSweepAt,
    recentResults: recentProactiveResults.slice(0, 12),
  };
}

/**
 * 主动全自动后台拉新自愈：只要发现核心缓存陈旧，立即异步拉取新数据并自动归档旧 ops 告警，无需人工点按钮。
 * Single-Flight + 每模块 5 分钟冷却防抖，绝不阻塞 HTTP 请求或引发上游风暴。
 */
function triggerProactiveAutoHeal(world, opts = {}) {
  if (opts.autoHeal === false || opts.persist === false) return { started: [], running: [...inflightProactiveHeals] };
  const staleList = Array.isArray(world?.opsHealth?.staleCoreModules) ? world.opsHealth.staleCoreModules : [];
  if (!staleList.length) return { started: [], running: [...inflightProactiveHeals] };

  const now = Date.now();
  const force = !!opts.force;
  const toStart = [];
  for (const m of staleList) {
    const key = m && m.key;
    if (!key) continue;
    if (inflightProactiveHeals.has(key)) continue;
    const lastAt = lastProactiveHealAt.get(key) || 0;
    if (!force && now - lastAt < PROACTIVE_HEAL_COOLDOWN_MS) continue;
    toStart.push(key);
  }
  if (!toStart.length) return { started: [], running: [...inflightProactiveHeals] };

  lastProactiveSweepAt = new Date(now).toISOString();
  for (const moduleKey of toStart) {
    inflightProactiveHeals.add(moduleKey);
    lastProactiveHealAt.set(moduleKey, now);
    Promise.resolve()
      .then(() => executeTool('heal_module', { moduleKey }, opts.runtime || {}))
      .then((healRes) => {
        const entry = {
          moduleKey,
          ok: !!(healRes && healRes.ok),
          durationMs: healRes?.durationMs ?? 0,
          error: healRes?.ok ? '' : (healRes?.error || '上游降级'),
          at: new Date().toISOString(),
        };
        recentProactiveResults.unshift(entry);
        if (recentProactiveResults.length > 20) recentProactiveResults.length = 20;
        if (entry.ok) {
          // 恢复成功立即归档所有该模块的未关闭 ops 告警
          for (const evt of db.aiEventList({ limit: 80 })) {
            if (evt.kind !== 'ops') continue;
            if (evt.status !== 'open' && evt.status !== 'escalated') continue;
            const mk = evt.payload?.moduleKey || (String(evt.dedupKey || '').startsWith('ops:stale:') ? String(evt.dedupKey).slice('ops:stale:'.length) : '');
            if (mk !== moduleKey) continue;
            db.aiEventUpdate(evt.id, {
              status: 'self_healed',
              resolution: {
                mode: 'proactive-auto-heal',
                summary: `后台全自动拉新「${moduleKey}」成功（耗时 ${entry.durationMs}ms），旧告警已自动归档`,
                healRes,
                resolvedAt: entry.at,
              },
            });
          }
        }
      })
      .catch((e) => {
        recentProactiveResults.unshift({
          moduleKey, ok: false, durationMs: 0, error: String(e && (e.message || e)), at: new Date().toISOString(),
        });
        if (recentProactiveResults.length > 20) recentProactiveResults.length = 20;
      })
      .finally(() => {
        inflightProactiveHeals.delete(moduleKey);
      });
  }

  return { started: toStart, running: [...inflightProactiveHeals] };
}

/** 对仍处于 open/escalated 的可自愈 ops 告警执行有界退避自动重试（无需人工点一键自愈） */
async function autoHealPendingOpsEvents(world, opts = {}) {
  if (opts.autoHeal === false) return [];
  const staleKeys = new Set((world?.opsHealth?.staleCoreModules || []).map((x) => x.key));
  const now = Date.now();
  const attempted = [];
  const seenModules = new Set();

  for (const evt of db.aiEventList({ limit: 50 })) {
    if (evt.kind !== 'ops' || !String(evt.dedupKey || '').startsWith('ops:stale:')) continue;
    if (evt.status !== 'open' && evt.status !== 'escalated') continue;
    const moduleKey = evt.payload?.moduleKey || String(evt.dedupKey).slice('ops:stale:'.length);
    if (!moduleKey || !staleKeys.has(moduleKey) || seenModules.has(moduleKey)) continue;

    const prevAttempts = Number(evt.resolution?.autoHealAttempts) || (evt.resolution?.mode === 'auto-heal-failed' ? 1 : 0);
    if (prevAttempts >= AUTO_HEAL_MAX_ATTEMPTS) continue;
    const lastTryAt = Date.parse(evt.resolution?.resolvedAt || '') || evt.ts || 0;
    const waitMs = AUTO_HEAL_BACKOFF_MS[Math.min(prevAttempts, AUTO_HEAL_BACKOFF_MS.length - 1)];
    if (!opts.forceAutoHeal && now - lastTryAt < waitMs) continue;

    seenModules.add(moduleKey);
    const healRes = await executeTool('heal_module', { moduleKey }, opts.runtime || {});
    const nextAttempts = prevAttempts + 1;
    if (healRes && healRes.ok) {
      const resolution = {
        mode: 'auto-heal',
        autoHealAttempts: nextAttempts,
        summary: `哨兵后台自动重试自愈「${moduleKey}」成功（第 ${nextAttempts} 次 · 耗时 ${healRes.durationMs ?? 0}ms）`,
        healRes,
        resolvedAt: new Date().toISOString(),
      };
      if (evt.id && opts.persist !== false) db.aiEventUpdate(evt.id, { status: 'self_healed', resolution });
      attempted.push({ eventId: evt.id, moduleKey, ok: true, attempt: nextAttempts });
    } else {
      const resolution = {
        mode: 'auto-heal-failed',
        autoHealAttempts: nextAttempts,
        nextRetryMin: nextAttempts < AUTO_HEAL_MAX_ATTEMPTS ? Math.round(AUTO_HEAL_BACKOFF_MS[nextAttempts] / 60000) : null,
        summary: `后台自动重愈「${moduleKey}」第 ${nextAttempts}/${AUTO_HEAL_MAX_ATTEMPTS} 次未完全恢复：${healRes?.error || '仍处于 stale 状态'}`,
        healRes,
        resolvedAt: new Date().toISOString(),
      };
      if (evt.id && opts.persist !== false) db.aiEventUpdate(evt.id, { status: 'escalated', resolution });
      attempted.push({ eventId: evt.id, moduleKey, ok: false, attempt: nextAttempts });
    }
    if (attempted.length >= 2) break; // 每次心跳最多并发外补 2 个模块，防上游风暴
  }
  return attempted;
}

async function runMonitorTick(opts = {}) {
  const curr = opts.worldState || buildWorldState();
  const prevRow = opts.prevWorldState ? { ts: opts.prevWorldState.ts, stateHash: opts.prevWorldState.stateHash, fact: opts.prevWorldState } : db.aiFactLatest();
  const prev = prevRow ? prevRow.fact : null;
  const dailyPlan = opts.dailyPlan || readKv(PLAN_KV_KEY);
  const reconciledOpsEvents = reconcileRecoveredOpsEvents(curr, opts);
  const autoHealedRetries = await autoHealPendingOpsEvents(curr, opts);
  // 任何仍有陈旧的核心模块，直接后台全自动触发拉新（单模块 5m 冷却防抖），不再等人手点
  const proactiveAutoHeal = triggerProactiveAutoHeal(curr, opts);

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
    reconciledOpsEvents,
    autoHealedRetries,
    proactiveAutoHeal,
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

  const charts = buildDigestCharts(world);
  const digest = {
    ...res.output,
    charts,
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
  const etfWatchPlan = buildEtfWatchPlan(world);
  const digestCharts = buildDigestCharts(world);
  const rawPlan = readKv(PLAN_KV_KEY);
  const plan = rawPlan ? { ...rawPlan, etfWatchPlan: rawPlan.etfWatchPlan || etfWatchPlan } : null;
  const rawDigest = readKv(DIGEST_KV_KEY);
  const digest = rawDigest ? { ...rawDigest, charts: digestCharts } : null;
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
    etfWatchPlan,
    digestCharts,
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
  reconcileRecoveredOpsEvents,
  triggerProactiveAutoHeal,
  getAutoHealState,
  runDigest,
  askQuestion,
  testNotify,
  testLlm,
  buildEtfWatchPlan,
  buildDigestCharts,
  getOverview,
  scheduledHeartbeat,
  PLAN_KV_KEY,
  DIGEST_KV_KEY,
};
