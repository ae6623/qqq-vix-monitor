'use strict';

/**
 * AI 智能体受控白名单工具箱（6 个安全工具）：
 *   1. get_world_state    — 读取当前 ~2KB 统一决策事实快照
 *   2. eval_strategy      — 实时调用 26 套标准策略注册表中的任意一套
 *   3. query_recent_facts — 查询近 N 小时历史事实趋势（用于跨帧对比）
 *   4. check_ops_health   — 检查 38 项缓存与上游数据源健康度
 *   5. heal_module        — 受控白名单自愈：单模块强制重采并验证恢复
 *   6. notify_user        — 通过 Webhook 推送重要提醒
 *
 * 物理安全边界：绝不提供写文件、删库、执行 shell 或实盘下单工具。
 */

const db = require('../db');
const cacheRegistry = require('../cache-registry');
const marketHub = require('../data/market-hub');
const catalog = require('../data/catalog');
const lineage = require('../data/lineage');
const { buildWorldState } = require('../data/fact-snapshot');
const { evaluateStrategy, listStrategyDocs } = require('../strategies');
const { sendNotification } = require('../notify');

// 白名单允许自愈刷新的模块映射（惰性 require 避免循环依赖）
const HEALABLE_MODULES = {
  // m5-state 优先走本地快速重建（复用已新鲜的日线/宏观底仓，毫秒级更新 updated_at 防超时），失败再强刷
  'm5-state': async () => {
    const m5 = require('../m5-state');
    try {
      const fast = await m5.refreshNow(false);
      if (fast && fast.signal) return { ...fast, stale: false, source: 'm5-fast-heal' };
    } catch { /* 回退强制回源 */ }
    return m5.getState(true);
  },
  'vol-snapshot': () => require('../api-cache').getVolState({ force: true }),
  'fear-greed': () => require('../api-cache').getFearGreed({ force: true }),
  'retail-sentiment-v1': () => require('../retail-sentiment').getRetailSentiment({ force: true }),
  etf: () => require('../etf').getEtf({ force: true }),
  liquidity: () => require('../liquidity').getLiquidity({ force: true }),
  fed: () => require('../fed').getFed({ force: true }),
  buybacks: () => require('../buybacks').getBuybacks({ force: true }),
  cta: () => require('../cta').getCta({ force: true }),
  leading: () => require('../leading').getLeading({ force: true }),
  commodities: () => require('../commodities').getCommodities({ force: true }),
  'qqq-top3-strategy-v8': () => require('../qqq-top3-strategy').getQqqTop3Strategy({ force: true }),
  'rally-driver-v1': () => require('../rally-driver').getRallyDriver({ force: true }),
  lihuo: () => require('../lihuo').getLihuo({ force: true }),
};

const TOOL_SPECS = [
  {
    name: 'get_world_state',
    description: '获取全站最新 2KB 统一决策事实快照（含 26 套策略核心信号、多空共振度与 38 项缓存健康度）',
    parameters: { type: 'object', properties: {}, required: [] },
    async execute(_args, runtime) {
      return runtime?.worldState || buildWorldState();
    },
  },
  {
    name: 'eval_strategy',
    description: '调用全站 26 套标准化策略中的任意一套进行离线验证或情景测算',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '策略 ID（如 m5_tier / treasury_basis_trade / vol_regime_verdict / fed_policy_path）' },
        input: { type: 'object', description: '策略标准输入参数' },
      },
      required: ['id'],
    },
    async execute(args) {
      const id = String(args?.id || '').trim();
      if (!id) return { ok: false, error: '缺少策略 id', available: listStrategyDocs().map((s) => s.id) };
      try {
        return evaluateStrategy(id, args?.input || {});
      } catch (e) {
        return { ok: false, error: e.message };
      }
    },
  },
  {
    name: 'query_recent_facts',
    description: '查询最近 N 小时的历史决策事实快照，用于比较趋势与状态变化',
    parameters: {
      type: 'object',
      properties: {
        hours: { type: 'number', description: '回溯小时数（默认 24，上限 168）' },
        limit: { type: 'number', description: '返回条数（默认 6，上限 20）' },
      },
      required: [],
    },
    async execute(args) {
      const hours = Math.max(1, Math.min(168, Number(args?.hours) || 24));
      const limit = Math.max(1, Math.min(20, Number(args?.limit) || 6));
      const rows = db.aiFactList({ hours, limit });
      return rows.map((r) => ({
        id: r.id,
        asOf: r.fact?.asOf || new Date(r.ts).toISOString(),
        session: r.session,
        consensus: r.fact?.consensus || null,
        m5Tier: r.fact?.coreSignals?.m5_tier?.tier ?? null,
        qqqResonance: r.fact?.coreSignals?.qqq_top3?.resonance || null,
        vix: r.fact?.coreSignals?.vol_regime?.vix ?? null,
      }));
    },
  },
  {
    name: 'check_ops_health',
    description: '检查全站 38 项模块缓存新鲜度与上游数据源故障统计',
    parameters: { type: 'object', properties: {}, required: [] },
    async execute() {
      const c = cacheRegistry.summary();
      const s = marketHub.getSourceHealth();
      return {
        totalCaches: c.total,
        presentCaches: c.present,
        freshCaches: c.fresh,
        missing: c.missing,
        staleModules: c.modules.filter((m) => !m.fresh).map((m) => ({ key: m.key, label: m.label, ageMin: m.ageMs != null ? Math.round(m.ageMs / 60000) : null })),
        degradedSources: s.degraded,
      };
    },
  },
  {
    name: 'heal_module',
    description: '受控工程自愈工具：对指定白名单模块执行强制回源刷新或清退避，并返回恢复结果',
    parameters: {
      type: 'object',
      properties: {
        moduleKey: { type: 'string', description: '白名单模块 key（如 etf / vol-snapshot / liquidity / cta / fed / buybacks / m5-state）' },
      },
      required: ['moduleKey'],
    },
    async execute(args, runtime) {
      const key = String(args?.moduleKey || '').trim();
      if (runtime?.healOverride) return runtime.healOverride(key);
      const runner = HEALABLE_MODULES[key];
      if (!runner) {
        return { ok: false, moduleKey: key, error: `模块不在自愈白名单内（允许：${Object.keys(HEALABLE_MODULES).join(', ')}）` };
      }
      const t0 = Date.now();
      const asset = catalog.findByKvKey(key);
      try {
        const res = await Promise.race([
          runner(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('自愈刷新超时(35s)')), 35000)),
        ]);
        const stale = !!(res && res.stale);
        const durationMs = Date.now() - t0;
        if (asset) {
          try {
            lineage.recordAssetRun({
              assetId: asset.id,
              payload: res,
              triggerType: 'ai_auto_heal',
              sourceUsed: (res && res.source) || 'heal_module',
              status: stale ? 'degraded' : 'ok',
              startedAt: t0,
              finishedAt: Date.now(),
            });
          } catch { /* ignore */ }
        }
        return {
          ok: !stale,
          moduleKey: key,
          stale,
          durationMs,
          errors: Array.isArray(res?.errors) ? res.errors.slice(0, 3) : [],
        };
      } catch (e) {
        const errMsg = String(e && (e.message || e)).slice(0, 160);
        if (asset) {
          try {
            lineage.recordAssetRun({
              assetId: asset.id,
              payload: null,
              triggerType: 'ai_auto_heal',
              sourceUsed: 'heal_module',
              status: 'failed',
              startedAt: t0,
              finishedAt: Date.now(),
              error: errMsg,
            });
          } catch { /* ignore */ }
        }
        return { ok: false, moduleKey: key, durationMs: Date.now() - t0, error: errMsg };
      }
    },
  },
  {
    name: 'notify_user',
    description: '通过配置的 Webhook（飞书/企微/钉钉/Telegram）推送关键提醒或简报',
    parameters: {
      type: 'object',
      properties: {
        severity: { type: 'string', enum: ['P0', 'P1', 'P2'] },
        title: { type: 'string' },
        bullets: { type: 'array', items: { type: 'string' } },
      },
      required: ['title'],
    },
    async execute(args, runtime) {
      if (runtime?.notifyOverride) return runtime.notifyOverride(args);
      return sendNotification({
        severity: args?.severity || 'P1',
        title: args?.title || 'AI 哨兵提醒',
        bullets: Array.isArray(args?.bullets) ? args.bullets : [],
        footer: '落雨 AI-Native 哨兵',
      });
    },
  },
];

const TOOL_MAP = new Map(TOOL_SPECS.map((t) => [t.name, t]));

function getOpenAiTools(allowedNames = null) {
  const allow = Array.isArray(allowedNames) && allowedNames.length ? new Set(allowedNames) : null;
  return TOOL_SPECS
    .filter((t) => !allow || allow.has(t.name))
    .map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      },
    }));
}

async function executeTool(name, rawArgs, runtime = {}) {
  const spec = TOOL_MAP.get(String(name || ''));
  if (!spec) return { ok: false, error: `未授权工具: ${name}` };
  let args = rawArgs;
  if (typeof rawArgs === 'string') {
    try { args = JSON.parse(rawArgs || '{}'); } catch { args = {}; }
  }
  return spec.execute(args || {}, runtime);
}

module.exports = {
  TOOL_SPECS,
  HEALABLE_MODULES,
  getOpenAiTools,
  executeTool,
};
