'use strict';

/**
 * AI-Native 智能哨兵与全链路自治 API 路由：
 *   - GET  /api/ai/overview        — 返回当前运行模式、Token 用量、WorldState、今日 Plan、最新 Digest、事件流与运行留痕
 *   - POST /api/ai/run             — 手动触发 { action: 'monitor' | 'plan' | 'digest' | 'full', slot?, notify? }
 *   - POST /api/ai/ask             — 自然语言追问 { question }
 *   - POST /api/ai/events/dismiss  — 忽略指定事件 { id }
 *   - GET  /api/ai/config          — 读取 AI 哨兵与企微配置（脱敏，仅 .env/env，不落库）
 *   - POST /api/ai/config          — 保存 AI 哨兵与企微配置（仅写本机 .env 与进程环境，绝不写入 SQLite）
 *   - GET  /api/ai/factory         — 返回 3D 生产工厂 8 工位数据血缘、三 ETF 因子拆解、预警归因与流转时间线
 *   - POST /api/ai/factory/simulate— 零污染 Dry-Run 沙盘推演（任选起点模块与参数，逐步输出真实计算过程）
 *   - POST /api/ai/factory/heal    — 触发白名单 heal_module 一键自愈工程陈旧告警
 *   - POST /api/ai/notify/test     — 发送企业微信 / IM 通道连通性测试消息
 *   - POST /api/ai/llm/test        — 探活 DeepSeek / LLM 连通性（极简 ≤16 tokens）
 */

const db = require('../../lib/db');
const config = require('../../lib/config');
const autopilot = require('../../lib/ai/autopilot');
const { buildFactoryState, simulatePipeline, healAlert } = require('../../lib/factory-state');
const lineage = require('../../lib/data/lineage');
const dataBus = require('../../lib/data/data-bus');
const { buildRetreatRadar } = require('../../lib/strategies/retreat-radar');
const { getRetailSentiment } = require('../../lib/retail-sentiment');
const { getFearGreed } = require('../../lib/api-cache');
const { buildWorldState } = require('../../lib/data/fact-snapshot');
const { buildIndicatorBrain } = require('../../lib/ai/indicator-brain');
const { sendNotification } = require('../../lib/notify');

function sendJson(res, status, obj) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function createAiRoutes() {
  async function handleAi(req, res, url) {
    const p = url.pathname;
    if (!p.startsWith('/api/ai/')) return false;

    if (p === '/api/ai/factory') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      // 只要检测到核心缓存陈旧，后台立即自动拉新自愈（不阻塞本次响应、每模块 5m 冷却防抖）
      if (req.method === 'GET') {
        try {
          const w = buildWorldState();
          if (w.opsHealth?.staleCoreModules?.length) autopilot.triggerProactiveAutoHeal(w);
        } catch { /* ignore */ }
      }
      const data = buildFactoryState();
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end();
        return true;
      }
      sendJson(res, 200, data);
      return true;
    }

    if (p === '/api/ai/factory/simulate') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      try {
        const out = simulatePipeline({
          startStage: String(body.startStage || 'sources'),
          overrides: body.overrides && typeof body.overrides === 'object' ? body.overrides : {},
        });
        sendJson(res, 200, out);
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    if (p === '/api/ai/factory/heal') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      try {
        const out = await healAlert({ eventId: body.eventId, moduleKey: body.moduleKey });
        sendJson(res, out.ok ? 200 : 400, out);
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    if (p === '/api/ai/factory/heal-all') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      try {
        const w = buildWorldState();
        const resHeal = autopilot.triggerProactiveAutoHeal(w, { force: true });
        sendJson(res, 200, { ok: true, ...resHeal, opsAutoHeal: autopilot.getAutoHealState() });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    if (p === '/api/ai/brain/overview') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const data = buildIndicatorBrain();
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end();
        return true;
      }
      sendJson(res, 200, data);
      return true;
    }

    if (p === '/api/ai/brain/report') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const data = buildIndicatorBrain();
      sendJson(res, 200, { ok: true, report: data.executiveReport, summary: data.summary });
      return true;
    }

    if (p === '/api/ai/brain/report/push') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      try {
        const brain = buildIndicatorBrain();
        const rpt = brain.executiveReport;
        const bullets = [
          `QQQ 总定调：${rpt.headline}（撤退分 ${rpt.retreatScore ?? '--'}/100）`,
          `纳指三 ETF：${rpt.etfHeadline}`,
          `大盘预警：P0 ${rpt.alertCounts.p0} 条 · P1 ${rpt.alertCounts.p1} 条`,
          ...(rpt.actionChecklist || []).slice(0, 3).map((c) => `[${c.severity}] ${c.action}`),
        ];
        const pushRes = await sendNotification({
          severity: rpt.alertCounts.p0 > 0 ? 'P0' : 'P1',
          title: `AI 工厂大脑投研总报（${rpt.day}）`,
          bullets,
          footer: '落雨 AI 报表大脑 · 一键推送',
        });
        sendJson(res, 200, { ok: !!pushRes?.ok, pushRes });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
      }
      return true;
    }

    if (p === '/api/ai/lineage/graph') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const data = lineage.getLiveGraph();
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end();
        return true;
      }
      sendJson(res, 200, data);
      return true;
    }

    if (p === '/api/ai/lineage/asset') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const assetId = url.searchParams.get('id') || '';
      const detail = lineage.getAssetDetail(assetId);
      if (!detail) {
        sendJson(res, 404, { ok: false, error: `未找到数据资产: ${assetId}` });
        return true;
      }
      sendJson(res, 200, { ok: true, ...detail });
      return true;
    }

    if (p === '/api/ai/lineage/runs') {
      if (req.method !== 'GET') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const traceId = url.searchParams.get('traceId') || '';
      const assetId = url.searchParams.get('assetId') || '';
      const status = url.searchParams.get('status') || '';
      const limit = Number(url.searchParams.get('limit')) || 40;
      sendJson(res, 200, { ok: true, ...lineage.getTraceTimeline({ traceId, assetId, status, limit }) });
      return true;
    }

    if (p === '/api/ai/lineage/run') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      const assetId = String(body.assetId || '').trim();
      const traceId = lineage.newTraceId('fac');
      const startedAt = Date.now();
      try {
        if (assetId === 'derived.retreat_radar') {
          const out = buildRetreatRadar();
          const meta = lineage.recordAssetRun({
            assetId,
            payload: out,
            triggerType: 'manual_factory',
            traceId,
            sourceUsed: 'data-bus',
            status: 'ok',
            startedAt,
            finishedAt: Date.now(),
            rowsOut: out.dimensions ? out.dimensions.length : 0,
          });
          sendJson(res, 200, { ok: true, traceId, meta });
          return true;
        }
        if (assetId === 'product.world_state') {
          const ws = buildWorldState();
          const meta = lineage.recordAssetRun({
            assetId,
            payload: ws,
            triggerType: 'manual_factory',
            traceId,
            sourceUsed: 'fact-snapshot',
            status: 'ok',
            startedAt,
            finishedAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, traceId, meta });
          return true;
        }
        if (assetId === 'std.sentiment.retail_guba') {
          const rs = await getRetailSentiment({ force: true });
          sendJson(res, 200, { ok: true, traceId, available: !!rs.available, source: rs.source || null });
          return true;
        }
        if (assetId === 'std.sentiment.cnn_fng') {
          const fg = await getFearGreed({ force: true });
          const meta = lineage.recordAssetRun({
            assetId,
            payload: fg,
            triggerType: 'manual_factory',
            traceId,
            sourceUsed: 'cnn',
            status: fg && fg.stale ? 'degraded' : 'ok',
            startedAt,
            finishedAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, traceId, meta });
          return true;
        }
        if (assetId === 'raw.bars.qqq_1d' || assetId === 'raw.bars.vix_1d') {
          const bf = dataBus.backfillPhysicalCore();
          const meta = lineage.recordAssetRun({
            assetId,
            payload: { asOf: new Date().toISOString().slice(0, 10), source: 'backfill-core' },
            triggerType: 'manual_factory',
            traceId,
            sourceUsed: 'sqlite-backfill',
            status: 'ok',
            startedAt,
            finishedAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, traceId, meta, backfill: bf });
          return true;
        }
        // 其余资产走只读校验记账，确保不触发高风险任意写
        const env = dataBus.readAsset(assetId);
        const meta = lineage.recordAssetRun({
          assetId,
          payload: env.data,
          triggerType: 'manual_factory',
          traceId,
          sourceUsed: env.ok ? 'sqlite-verify' : '',
          status: env.missing ? 'failed' : env.stale ? 'degraded' : 'ok',
          startedAt,
          finishedAt: Date.now(),
          error: env.missing ? '当前物理底仓缺数' : '',
        });
        if (!meta) {
          sendJson(res, 404, { ok: false, error: `未知资产: ${assetId}` });
          return true;
        }
        sendJson(res, 200, { ok: true, traceId, meta });
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String((e && e.message) || e) });
      }
      return true;
    }

    if (p === '/api/ai/overview') {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        sendJson(res, 405, { ok: false, error: '仅支持 GET' });
        return true;
      }
      const data = autopilot.getOverview();
      if (req.method === 'HEAD') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end();
        return true;
      }
      sendJson(res, 200, data);
      return true;
    }

    if (p === '/api/ai/run') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      const action = String(body.action || 'monitor').trim();
      try {
        if (action === 'monitor') {
          const out = await autopilot.runMonitorTick({ autoResolve: body.autoResolve !== false });
          sendJson(res, 200, out);
        } else if (action === 'plan') {
          const out = await autopilot.runPlan();
          sendJson(res, 200, out);
        } else if (action === 'digest') {
          const out = await autopilot.runDigest(String(body.slot || 'manual'), { notify: body.notify === true });
          sendJson(res, 200, out);
        } else if (action === 'full') {
          const monitor = await autopilot.runMonitorTick({ autoResolve: true });
          const plan = await autopilot.runPlan();
          const digest = await autopilot.runDigest('manual', { notify: body.notify === true });
          sendJson(res, 200, { ok: true, monitor, plan: plan.plan, digest: digest.digest });
        } else {
          sendJson(res, 400, { ok: false, error: `未知 action: ${action}（支持 monitor/plan/digest/full）` });
        }
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    if (p === '/api/ai/ask') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      const question = String(body.question || '').trim();
      if (!question) {
        sendJson(res, 400, { ok: false, error: '缺少 question 参数' });
        return true;
      }
      const out = await autopilot.askQuestion(question);
      sendJson(res, out.ok ? 200 : 400, out);
      return true;
    }

    if (p === '/api/ai/events/dismiss') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      let body;
      try { body = await readJsonBody(req); } catch (e) {
        sendJson(res, e.status || 400, { ok: false, error: e.message });
        return true;
      }
      const ok = db.aiEventUpdate(body.id, { status: 'dismissed' });
      sendJson(res, ok ? 200 : 404, { ok, id: body.id });
      return true;
    }

    if (p === '/api/ai/config') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        const items = config.listConfig({ group: config.AI_CONFIG_GROUP });
        if (req.method === 'HEAD') {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end();
          return true;
        }
        sendJson(res, 200, {
          ok: true,
          group: config.AI_CONFIG_GROUP,
          storage: '仅本机 .env（已 .gitignore 忽略）与环境变量，绝不写入 SQLite 数据库',
          items,
        });
        return true;
      }
      if (req.method === 'POST') {
        let body;
        try { body = await readJsonBody(req); } catch (e) {
          sendJson(res, e.status || 400, { ok: false, error: e.message });
          return true;
        }
        const rawUpdates = body && typeof body.values === 'object' ? body.values : body;
        const allowedKeys = new Set(config.SCHEMA.filter((s) => s.group === config.AI_CONFIG_GROUP).map((s) => s.key));
        const filtered = {};
        for (const [k, v] of Object.entries(rawUpdates || {})) {
          if (!allowedKeys.has(k)) continue;
          const str = String(v == null ? '' : v).trim();
          // 脱敏占位符（包含 •••）代表用户未修改该密钥，跳过覆盖
          if (str.includes('••')) continue;
          filtered[k] = str;
        }
        if (!Object.keys(filtered).length) {
          sendJson(res, 200, {
            ok: true,
            saved: [],
            unchanged: true,
            noDb: true,
            items: config.listConfig({ group: config.AI_CONFIG_GROUP }),
          });
          return true;
        }
        try {
          const out = config.saveConfigBatch(filtered, { group: config.AI_CONFIG_GROUP, reason: 'ai-drawer-save' });
          sendJson(res, 200, {
            ok: true,
            ...out,
            items: config.listConfig({ group: config.AI_CONFIG_GROUP }),
          });
        } catch (e) {
          sendJson(res, 400, { ok: false, error: String(e && (e.message || e)) });
        }
        return true;
      }
      sendJson(res, 405, { ok: false, error: '仅支持 GET / POST' });
      return true;
    }

    if (p === '/api/ai/notify/test') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      try {
        const out = await autopilot.testNotify();
        sendJson(res, 200, out);
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    if (p === '/api/ai/llm/test') {
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '仅支持 POST' });
        return true;
      }
      try {
        const out = await autopilot.testLlm();
        sendJson(res, 200, out);
      } catch (e) {
        sendJson(res, 500, { ok: false, error: String(e && (e.message || e)) });
      }
      return true;
    }

    sendJson(res, 404, { ok: false, error: `未知 AI 接口: ${p}` });
    return true;
  }

  return { handleAi };
}

module.exports = { createAiRoutes };
