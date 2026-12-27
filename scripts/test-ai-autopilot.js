'use strict';

/**
 * AI-Native 统一数据事实层、零 Token 哨兵、单智能体工具闭环与全链路自治离线单测。
 * 运行：node scripts/test-ai-autopilot.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Readable } = require('stream');

const { buildWorldState, diffFacts } = require('../lib/data/fact-snapshot');
const config = require('../lib/config');
const notify = require('../lib/notify');
const llmClient = require('../lib/ai/llm-client');
const { runAgent, buildSystemPrompt } = require('../lib/ai/agent');
const autopilot = require('../lib/ai/autopilot');
const { buildFactoryState, simulatePipeline, diagnoseAlert } = require('../lib/factory-state');
const { createAiRoutes } = require('../server/routes/ai-api');
const htmlShell = require('../server/html-shell');

const ROOT = path.join(__dirname, '..');
const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n      ') : e}`);
  }
}

function callRoute(route, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:8787' };
    const chunks = [];
    let status = 0;
    const res = {
      writeHead(s) { status = s; },
      end(c) {
        if (c != null) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
        resolve({ status, json });
      },
    };
    route.handleAi(req, res, new URL(urlPath, 'http://127.0.0.1:8787'))
      .then((handled) => { if (handled === false) resolve({ status: 0, handled: false }); })
      .catch(reject);
  });
}

(async () => {
  await test('统一事实快照 WorldState：压缩全站状态至 <4KB 并正确计算多空共识与冲突度', () => {
    const w = buildWorldState({
      now: Date.parse('2026-12-26T02:30:00Z'),
      overrides: {
        'm5-state': {
          asOf: { qqq: '2026-12-25' },
          signal: { tier: 2, tierName: '减速进攻', target: '100% TQQQ', t1: true, t2: true, m1: true, m2: true, m3: false },
          market: { qqq: { close: 620, ma200: 580 }, tqqq: { vol30: 72 } },
        },
        'vol-snapshot': {
          spot: { '^VIX': { price: 17.2 }, '^VVIX': { price: 96 }, '^VXN': { price: 21.5 } },
          term: { state: 'contango', ratio3m: 0.91 },
          verdict: { answer: '低波顺风 · 环境友好', tone: 'up', risk: 0, vrpQqq: 1.8 },
          alerts: [],
        },
        etf: {
          etfs: [{ code: '513100', price: 1.85, chgPct: 0.6, premiumPct: 19.2, sgState: 'paused' }],
          verdict: { label: '高溢价拥挤 · 严防杀溢价', tone: 'down', score: -3 },
          forecastV2: { items: [{ code: '513100', adjClosePct: 0.4 }] },
        },
        fed: { verdict: { verdict: '衰退式降息预警', tone: 'down', cutBias: 2, sahmTriggered: true, sahm: { value: 0.55 } } },
        cacheSummary: { total: 38, present: 38, fresh: 37, missing: [], modules: [{ key: 'etf', label: '纳指ETF主快照', has: true, ttlMs: 900000, ageMs: 3600000 }] },
        sourceHealth: { tracked: 1, degraded: [{ source: 'yahoo:QQQ', failStreak: 3, lastError: 'HTTP 429' }], all: [] },
      },
    });
    const bytes = Buffer.byteLength(JSON.stringify(w), 'utf8');
    assert.ok(bytes < 4096, `WorldState 应高度压缩 (<4KB)，实际 ${bytes}B`);
    assert.equal(w.coreSignals.m5_tier.tier, 2);
    assert.equal(w.coreSignals.etf.ceilingHits.length, 1);
    assert.equal(w.coreSignals.etf.ceilingHits[0].code, '513100');
    assert.equal(w.coreSignals.fed_policy.sahmTriggered, true);
    assert.equal(w.opsHealth.staleCoreModules.length, 1);
    assert.equal(w.opsHealth.degradedSources.length, 1);
  });

  await test('零 Token 哨兵 diffFacts：精准捕获换档、共振、走廊天花板、萨姆规则、Plan 动态规则与工程故障', () => {
    const prev = {
      ts: 1000, day: '2026-12-26',
      coreSignals: {
        m5_tier: { tier: 2, tierName: '减速进攻' },
        qqq_top3: { resonance: 'split', avgExposurePct: 80 },
        etf: { ceilingHits: [] },
        vol_regime: { vix: 18, vvix: 95, termState: 'contango', ratio3m: 0.92 },
        fed_policy: { sahmTriggered: false },
        treasury_basis: { signal: 'neutral' },
      },
      consensus: { bullish: 5, neutral: 3, bearish: 1, conflictScore: 0.22 },
      opsHealth: { staleCoreModules: [], degradedSources: [] },
    };
    const curr = {
      ts: 2000, day: '2026-12-26',
      coreSignals: {
        m5_tier: { tier: 3, tierName: '顺势持股' },
        qqq_top3: { resonance: '3/3_sell', avgExposurePct: 60 },
        etf: { ceilingHits: [{ code: '513100', premPct: 19.5, warnLine: 18 }] },
        vol_regime: { vix: 27, vvix: 115, termState: 'backwardation', ratio3m: 1.05 },
        fed_policy: { sahmTriggered: true, sahmValue: 0.54 },
        treasury_basis: { signal: 'bearish', shortCrowdPct: 92 },
      },
      consensus: { bullish: 3, neutral: 2, bearish: 4, conflictScore: 0.67 },
      opsHealth: {
        staleCoreModules: [{ key: 'cta', label: 'CTA 趋势与仓位', has: true, ageMin: 95 }],
        degradedSources: [{ source: 'yahoo:ES=F', failStreak: 2, lastError: 'timeout' }],
      },
    };
    const plan = {
      watchRules: [{ label: 'VIX 破 25', path: 'coreSignals.vol_regime.vix', op: '>=', value: 25, severity: 'P1' }],
    };
    const evts = diffFacts(prev, curr, plan);
    const keys = new Set(evts.map((e) => e.dedupKey));
    assert.ok(keys.has('m5:tier:3'), '应检测 M5 换档');
    assert.ok(keys.has('qqq_top3:3/3_sell'), '应检测 QQQ 3/3 共振');
    assert.ok(keys.has('etf:ceiling:513100'), '应检测 ETF 走廊天花板');
    assert.ok(keys.has('vol:backwardation:backwardation'), '应检测 VIX 倒挂');
    assert.ok(keys.has('fed:sahm_triggered'), '应检测萨姆规则触发');
    assert.ok(keys.has('basis:bearish'), '应检测基差转逆风');
    assert.ok(keys.has('plan:coreSignals.vol_regime.vix:>=:25'), '应检测 Plan 动态阈值');
    assert.ok(keys.has('ops:stale:cta'), '应检测核心缓存陈旧');
    assert.ok(keys.has('ops:source:yahoo:ES=F'), '应检测数据源连续失败');
  });

  await test('已恢复数据源与缓存告警自动归档，仍降级数据源事件保持开启', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qqq-ai-reconcile-'));
    try {
      const code = `
        const db = require('./lib/db');
        const ap = require('./lib/ai/autopilot');
        const srcId = db.aiEventSave({ kind: 'ops', dedupKey: 'ops:source:yahoo:PL=F', title: '源告警', payload: { source: 'yahoo:PL=F' } });
        const staleId = db.aiEventSave({ kind: 'ops', dedupKey: 'ops:stale:cta', title: '缓存告警', payload: { moduleKey: 'cta' } });
        const activeId = db.aiEventSave({ kind: 'ops', dedupKey: 'ops:source:yahoo:PA=F', title: '仍降级', payload: { source: 'yahoo:PA=F' } });
        const healed = ap.reconcileRecoveredOpsEvents({
          opsHealth: {
            staleCoreModules: [],
            degradedSources: [{ source: 'yahoo:PA=F', failStreak: 2, lastError: 'HTTP 429' }],
          },
        });
        const byId = Object.fromEntries(db.aiEventList({ limit: 50 }).map((x) => [x.id, x]));
        console.log(JSON.stringify({
          healed,
          src: byId[srcId]?.status,
          stale: byId[staleId]?.status,
          active: byId[activeId]?.status,
        }));
      `;
      const out = spawnSync(process.execPath, ['-e', code], {
        cwd: ROOT,
        env: { ...process.env, APP_DATA_DIR: tmp, APP_CONFIG_DIR: tmp },
        encoding: 'utf8',
      });
      assert.equal(out.status, 0, out.stderr || out.stdout);
      const line = out.stdout.trim().split(/\r?\n/).pop();
      const parsed = JSON.parse(line);
      assert.equal(parsed.src, 'self_healed');
      assert.equal(parsed.stale, 'self_healed');
      assert.equal(parsed.active, 'open');
      assert.equal(parsed.healed.length, 2);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  await test('Webhook 推送器：自动识别飞书 / 企业微信 / 钉钉 / Telegram 并构造合法载荷', () => {
    assert.equal(notify.detectChannel('https://open.feishu.cn/open-apis/bot/v2/hook/abc'), 'feishu');
    assert.equal(notify.detectChannel('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x'), 'wecom');
    assert.equal(notify.detectChannel('https://oapi.dingtalk.com/robot/send?access_token=x'), 'dingtalk');
    assert.equal(notify.detectChannel('https://api.telegram.org/bot123/sendMessage'), 'telegram');
    assert.equal(notify.detectChannel('https://example.com/hook'), 'generic');
    const feishu = notify.buildPayload('feishu', { severity: 'P0', title: '测试急报', bullets: ['点1'] });
    assert.equal(feishu.msg_type, 'text');
    assert.ok(feishu.content.text.includes('测试急报'));
  });

  await test('单智能体 ReAct 循环：支持工具调用(eval_strategy)并在无 Key 时优雅降级规则引擎', async () => {
    // 1. 模拟两轮 OpenAI Function Calling（第1轮调 eval_strategy，第2轮输出结构化 JSON）
    let callCount = 0;
    const mockFetch = async () => {
      callCount += 1;
      if (callCount === 1) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            model: 'mock-gpt',
            usage: { prompt_tokens: 120, completion_tokens: 30 },
            choices: [{
              message: {
                role: 'assistant',
                content: '',
                tool_calls: [{
                  id: 'call_1',
                  type: 'function',
                  function: {
                    name: 'eval_strategy',
                    arguments: JSON.stringify({ id: 'm5_tier', input: { state: { t1: true, t2: true, m1: true, m2: true, m3: true } } }),
                  },
                }],
              },
            }],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          model: 'mock-gpt',
          usage: { prompt_tokens: 200, completion_tokens: 60 },
          choices: [{
            message: {
              role: 'assistant',
              content: JSON.stringify({ summary: 'M5+ 满血第 1 档，保持趋势多头', verdict: '偏多顺风', bullets: ['t1/t2/m1-3 全绿'], actions: ['按规则持有'] }),
            },
          }],
        }),
      };
    };

    const res = await runAgent({
      phase: 'resolve',
      goal: '核验 M5+ 档位',
      context: {},
      allowedTools: ['eval_strategy'],
      llmOverrides: { baseUrl: 'https://mock.llm/v1', apiKey: 'test-key', model: 'mock-gpt' },
      fetchFn: mockFetch,
      persist: false,
    });
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'llm');
    assert.equal(res.steps.length, 1);
    assert.equal(res.steps[0].tool, 'eval_strategy');
    assert.equal(res.steps[0].ok, true);
    assert.equal(res.output.verdict, '偏多顺风');
    assert.equal(res.tokensIn, 320);

    // 2. 无 API Key 时自动降级确定性规则引擎
    const fb = await runAgent({
      phase: 'plan',
      goal: '制定计划',
      context: {},
      llmOverrides: { baseUrl: 'https://api.deepseek.com/v1', apiKey: '', model: 'deepseek-chat' },
      fallbackFn: () => ({ summary: '规则引擎已接管', verdict: '中性观察', bullets: [] }),
      persist: false,
    });
    assert.equal(fb.ok, true);
    assert.equal(fb.mode, 'rule-fallback');
    assert.equal(fb.model, 'rule-engine');
    assert.equal(fb.output.summary, '规则引擎已接管');
  });

  await test('全链路自治闭环：Plan → 工程自动自愈(self_healed) → 交易冲突裁决与 P0 推送 → Digest → Ask', async () => {
    const mockWorld = buildWorldState({
      now: Date.parse('2026-12-26T02:35:00Z'),
      overrides: {
        'm5-state': { signal: { tier: 2, tierName: '减速进攻', target: '100% TQQQ', t1: true, t2: true, m1: true, m2: true, m3: false } },
        etf: { etfs: [{ code: '513100', price: 1.9, chgPct: 1.2, premiumPct: 19.0, sgState: 'paused' }], verdict: { label: '高溢价警戒', tone: 'down', score: -2 } },
        cacheSummary: { total: 38, present: 38, fresh: 37, missing: [], modules: [{ key: 'cta', label: 'CTA 趋势', has: true, ttlMs: 1800000, ageMs: 7200000 }] },
        sourceHealth: { tracked: 0, degraded: [], all: [] },
      },
    });
    const noKey = { baseUrl: 'https://api.deepseek.com/v1', apiKey: '' };

    const planRes = await autopilot.runPlan({ worldState: mockWorld, llmOverrides: noKey, persist: false });
    assert.equal(planRes.ok, true);
    assert.ok(planRes.plan.summary && Array.isArray(planRes.plan.watchRules));

    const pushed = [];
    const healed = [];
    const monRes = await autopilot.runMonitorTick({
      worldState: mockWorld,
      prevWorldState: {
        ts: mockWorld.ts - 600000,
        stateHash: 'prev-hash',
        coreSignals: { m5_tier: { tier: 1 }, etf: { ceilingHits: [] } },
        consensus: { bullish: 3, neutral: 1, bearish: 0, conflictScore: 0 },
        opsHealth: { staleCoreModules: [], degradedSources: [] },
      },
      dailyPlan: planRes.plan,
      llmOverrides: noKey,
      persist: false,
      notifyFn: async (msg) => { pushed.push(msg); return { ok: true }; },
      runtime: {
        healOverride: async (key) => { healed.push(key); return { ok: true, moduleKey: key, durationMs: 12 }; },
      },
    });
    assert.equal(monRes.ok, true);
    assert.ok(healed.includes('cta'), '工程陈旧模块应自动调用 heal_module 自愈');
    assert.ok(monRes.resolutions.some((r) => r.status === 'self_healed'), '工程故障应标记 self_healed');
    assert.ok(pushed.length >= 1, 'P0 级换档/高溢价事件应触发 Webhook 推送');

    const digRes = await autopilot.runDigest('cn_close', { worldState: mockWorld, llmOverrides: noKey, persist: false });
    assert.equal(digRes.ok, true);
    assert.ok(digRes.digest.summary.includes('简报'));

    const askRes = await autopilot.askQuestion('纳指 ETF 溢价高不高？', { worldState: mockWorld, llmOverrides: noKey, persist: false });
    assert.equal(askRes.ok, true);
    assert.ok(askRes.answer.summary.includes('ETF'));
  });

  await test('DeepSeek 开箱预设、未配置即关闭（0 请求）与企微 errcode 校验', async () => {
    // 1. 未配 Key 且未配本机模型 → 自动关闭 LLM，绝不调用 fetch
    let called = 0;
    const offCfg = llmClient.getLlmConfig({ baseUrl: '', model: '', apiKey: '' });
    assert.equal(offCfg.configured, false);
    assert.equal(offCfg.provider, 'unconfigured');
    const offRes = await llmClient.chatCompletion({
      messages: [{ role: 'user', content: 'hi' }],
      overrides: { baseUrl: '', model: '', apiKey: '' },
      fetchFn: async () => { called += 1; throw new Error('不应触发网络请求'); },
    });
    assert.equal(offRes.ok, false);
    assert.equal(offRes.model, 'rule-engine');
    assert.equal(called, 0, '未配置 LLM 时应严格 0 网络请求');

    // 2. 仅填 AI_API_KEY（BaseURL/Model 留空）→ 自动直连 DeepSeek deepseek-chat
    const dsCfg = llmClient.getLlmConfig({ baseUrl: '', model: '', apiKey: 'sk-deepseek-demo' });
    assert.equal(dsCfg.configured, true);
    assert.equal(dsCfg.provider, 'deepseek');
    assert.equal(dsCfg.baseUrl, 'https://api.deepseek.com/v1');
    assert.equal(dsCfg.model, 'deepseek-chat');

    let capturedUrl = '';
    let capturedBody = null;
    const pingRes = await llmClient.testConnection({
      overrides: { baseUrl: '', model: '', apiKey: 'sk-deepseek-demo' },
      fetchFn: async (u, init) => {
        capturedUrl = u;
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            model: 'deepseek-chat',
            usage: { prompt_tokens: 6, completion_tokens: 2 },
            choices: [{ message: { role: 'assistant', content: 'OK' } }],
          }),
        };
      },
    });
    assert.equal(pingRes.ok, true);
    assert.equal(capturedUrl, 'https://api.deepseek.com/v1/chat/completions');
    assert.equal(capturedBody.model, 'deepseek-chat');
    assert.equal(capturedBody.max_tokens, 16);

    // 3. deepseek-reasoner 跳过 temperature/tools 并读取 reasoning_content
    let reasonerBody = null;
    const rRes = await llmClient.chatCompletion({
      messages: [{ role: 'user', content: 'test' }],
      tools: [{ type: 'function', function: { name: 'dummy' } }],
      overrides: { baseUrl: '', model: 'deepseek-reasoner', apiKey: 'sk-deepseek-demo' },
      fetchFn: async (_u, init) => {
        reasonerBody = JSON.parse(init.body);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            model: 'deepseek-reasoner',
            usage: { prompt_tokens: 10, completion_tokens: 5 },
            choices: [{ message: { role: 'assistant', content: '', reasoning_content: '推理结论' } }],
          }),
        };
      },
    });
    assert.equal(rRes.ok, true);
    assert.equal(rRes.content, '推理结论');
    assert.equal(reasonerBody.temperature, undefined);
    assert.equal(reasonerBody.tools, undefined);

    // 4. 企微 Markdown 载荷与 HTTP 200 errcode != 0 失败判定
    const wcPayload = notify.buildPayload('wecom', { severity: 'P0', title: '513100 溢价急报', bullets: ['溢价 19.5%'], footer: '落雨哨兵' });
    assert.equal(wcPayload.msgtype, 'markdown');
    assert.ok(wcPayload.markdown.content.includes('<font color="warning">'));
    const wcErr = await notify.sendNotification(
      { severity: 'P2', title: '测试', bullets: ['hello'] },
      {
        webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=bad',
        fetchFn: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ errcode: 93000, errmsg: 'invalid webhook url' }) }),
      }
    );
    assert.equal(wcErr.ok, false, '企微 HTTP 200 但 errcode !== 0 应判定失败');
    assert.equal(wcErr.errcode, 93000);
    const wcOk = await notify.sendNotification(
      { severity: 'P2', title: '测试', bullets: ['hello'] },
      {
        webhookUrl: 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=good',
        fetchFn: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ errcode: 0, errmsg: 'ok' }) }),
      }
    );
    assert.equal(wcOk.ok, true);
    assert.equal(wcOk.channel, 'wecom');
  });

  await test('三 ETF 监控 Plan、简报图表数据、专业分阶段 Prompt 与 noDb 不落库安全隔离', async () => {
    // 1. noDb 安全隔离：AI/IM 敏感配置绝不进入 DB 与备份导出
    for (const k of ['WECOM_WEBHOOK_URL', 'NOTIFY_WEBHOOK_URL', 'AI_API_KEY', 'AI_BASE_URL', 'AI_MODEL', 'AI_CUSTOM_PROMPT']) {
      assert.equal(config.isNoDbKey(k), true, `${k} 必须标记 noDb=true`);
    }
    const aiCfgList = config.listConfig({ group: config.AI_CONFIG_GROUP });
    assert.ok(aiCfgList.length >= 7);
    assert.ok(aiCfgList.every((x) => x.noDb === true));
    const bak = config.backupConfig();
    assert.equal(bak.values.AI_API_KEY, undefined, 'backupConfig 不得包含 AI_API_KEY');
    assert.equal(bak.values.WECOM_WEBHOOK_URL, undefined, 'backupConfig 不得包含 WECOM_WEBHOOK_URL');

    // 2. 国泰 513100 / 华夏 513300 / 纳指科技 159509 三标的监控与价差告警
    const w3 = buildWorldState({
      now: Date.parse('2026-12-26T04:10:00Z'),
      overrides: {
        etf: {
          etfs: [
            { code: '513100', price: 1.92, chgPct: 0.8, premiumPct: 18.4, sgState: 'paused' },
            { code: '513300', price: 1.65, chgPct: 0.5, premiumPct: 12.2, sgState: 'limited' },
            { code: '159509', price: 1.78, chgPct: 1.1, premiumPct: 19.2, sgState: 'paused' },
          ],
          verdict: { label: '偏高溢价分化', tone: 'down', score: -2 },
          forecastV2: { items: [{ code: '513100', adjClosePct: 0.3 }, { code: '513300', adjClosePct: 0.5 }, { code: '159509', adjClosePct: 0.9 }] },
        },
        'm5-state': { signal: { tier: 2, tierName: '减速进攻', target: '100% TQQQ', t1: true, t2: true, m1: true, m2: true, m3: false } },
        'vol-snapshot': { spot: { '^VIX': { price: 18.2 } }, term: { state: 'contango' }, verdict: { answer: '温和顺风', tone: 'up' } },
      },
    });
    assert.equal(w3.coreSignals.etf.cathayHuaxiaSpread, 6.2);
    assert.equal(w3.coreSignals.etf.lowestPremCode, '513300');
    const evts = diffFacts({ ts: 1, day: w3.day, coreSignals: { etf: { ceilingHits: [], cathayHuaxiaSpread: 1.2 } }, consensus: { bullish: 1, bearish: 0, conflictScore: 0 }, opsHealth: { staleCoreModules: [], degradedSources: [] } }, w3);
    assert.ok(evts.some((e) => e.dedupKey.startsWith('etf:spread_513100_513300')), '国泰-华夏价差>=3%应触发 P1 事件');

    const planRes = await autopilot.runPlan({ worldState: w3, llmOverrides: { apiKey: '' }, persist: false });
    assert.equal(planRes.plan.etfWatchPlan.items.length, 3);
    assert.deepEqual(planRes.plan.etfWatchPlan.items.map((x) => x.code), ['513100', '513300', '159509']);
    assert.equal(planRes.plan.etfWatchPlan.items[0].status, 'ceiling');
    assert.equal(planRes.plan.etfWatchPlan.items[1].status, 'prefer');
    assert.ok(planRes.plan.watchRules.some((r) => r.path.includes('513300')));
    assert.ok(planRes.plan.watchRules.some((r) => r.path.includes('159509')));

    // 3. 复盘简报图表数据（策略矩阵 + 三 ETF 溢价）
    const charts = autopilot.buildDigestCharts(w3);
    assert.ok(charts.strategyMatrix.length >= 3);
    assert.equal(charts.etfPremiums.length, 3);

    // 4. 分阶段专业 Prompt 与自定义提示词拼接
    const pPlan = buildSystemPrompt('plan', '我偏稳健，只看低溢价');
    assert.ok(pPlan.includes('513100') && pPlan.includes('513300') && pPlan.includes('159509'));
    assert.ok(pPlan.includes('我偏稳健，只看低溢价'));
    const pDigest = buildSystemPrompt('digest', '');
    assert.ok(pDigest.includes('深度复盘简报'));
  });

  await test('AI API 路由与前端壳层共享挂载检查', async () => {
    const route = createAiRoutes();
    const ov = await callRoute(route, 'GET', '/api/ai/overview');
    assert.equal(ov.status, 200);
    assert.equal(ov.json.ok, true);
    assert.ok(ov.json.status && ov.json.status.notify && ov.json.world && ov.json.etfWatchPlan && ov.json.digestCharts);

    const cfgGet = await callRoute(route, 'GET', '/api/ai/config');
    assert.equal(cfgGet.status, 200);
    assert.equal(cfgGet.json.ok, true);
    assert.ok(Array.isArray(cfgGet.json.items) && cfgGet.json.items.every((x) => x.noDb === true));

    const cfgNoop = await callRoute(route, 'POST', '/api/ai/config', { values: { AI_API_KEY: 'sk-••••••12' } });
    assert.equal(cfgNoop.status, 200);
    assert.equal(cfgNoop.json.unchanged, true);

    const askBad = await callRoute(route, 'POST', '/api/ai/ask', {});
    assert.equal(askBad.status, 400);

    const askOk = await callRoute(route, 'POST', '/api/ai/ask', { question: '当前数据源和缓存健康吗？' });
    assert.equal(askOk.status, 200);
    assert.equal(askOk.json.ok, true);

    const notifyTest = await callRoute(route, 'POST', '/api/ai/notify/test', {});
    assert.equal(notifyTest.status, 200);
    assert.equal(typeof notifyTest.json.ok, 'boolean');

    const llmTest = await callRoute(route, 'POST', '/api/ai/llm/test', {});
    assert.equal(llmTest.status, 200);
    assert.equal(typeof llmTest.json.ok, 'boolean');

    const badMethod = await callRoute(route, 'POST', '/api/ai/overview', {});
    assert.equal(badMethod.status, 405);

    const pass = await callRoute(route, 'GET', '/api/other');
    assert.equal(pass.handled, false);

    // 壳层与顶栏共享挂载
    assert.ok(htmlShell.THEME_CSS.includes('site-ai-drawer.css'));
    assert.ok(htmlShell.BASE_JS.includes('site-ai-drawer.js'));
    assert.ok(htmlShell.THEMED_COMMON_CSS.includes('site-ai-drawer.css'));
    assert.ok(htmlShell.THEMED_POST_JS.includes('site-ai-drawer.js'));
    const hdr = fs.readFileSync(path.join(ROOT, 'public', 'site-header.js'), 'utf8');
    assert.ok(hdr.includes('data-ai-drawer-open'));
    const drawerJs = fs.readFileSync(path.join(ROOT, 'public', 'site-ai-drawer.js'), 'utf8');
    new Function(drawerJs);
    assert.ok(!/function\s+esc\s*\(/.test(drawerJs), 'site-ai-drawer.js 不得重复定义 esc()');
    const drawerCss = fs.readFileSync(path.join(ROOT, 'public', 'site-ai-drawer.css'), 'utf8');
    assert.ok(!/!important/i.test(drawerCss), 'site-ai-drawer.css 不得使用 !important');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(drawerCss), 'site-ai-drawer.css 不得硬编码 Hex 颜色');
  });

  await test('3D 生产工厂与 AI 大脑页（/factory）：8 工位数据、接口、尾 Tab 与零债务检查', async () => {
    const fac = buildFactoryState();
    assert.equal(fac.ok, true);
    assert.equal(fac.stages.length, 8);
    assert.equal(fac.summary.totalStrategies, 27, '工厂汇总策略数应为 27 套');
    assert.deepEqual(
      fac.stages.map((s) => s.id),
      ['sources', 'warehouse', 'strategies', 'etf_line', 'world_state', 'sentinel', 'brain', 'output']
    );
    assert.ok(fac.stages.every((s) => s.inputJson && s.outputJson && Array.isArray(s.kpis) && s.kpis.length >= 4));
    assert.ok(fac.stages.every((s) => s.lineage && s.lineage.inputs.length >= 2 && s.lineage.transforms.length >= 2 && s.lineage.outputs.length >= 2), '全部 8 工位必须包含完整 lineage 血缘');
    const etfStage = fac.stages.find((s) => s.id === 'etf_line');
    assert.ok(etfStage.etfDeepDetail && etfStage.etfDeepDetail.items.length === 3 && etfStage.etfDeepDetail.benchmarks, '工位 4 必须包含三 ETF 深度拆解');
    assert.ok(Array.isArray(fac.alerts), '工厂状态必须返回结构化预警归因清单');
    assert.ok(Array.isArray(fac.timeline));

    // 沙盘推演 dry-run：从工位 4 (etf_line) 出发，应产出 5 站计算步骤 (4..8)
    const sim = simulatePipeline({
      startStage: 'etf_line',
      overrides: { vix: 31, qqqChgPct: -4.2, prem513100: 22.5, prem513300: 16.5, prem159509: 42.0 },
    });
    assert.equal(sim.ok, true);
    assert.equal(sim.dryRun, true);
    assert.equal(sim.steps.length, 5);
    assert.equal(sim.steps[0].stageId, 'etf_line');
    assert.ok(sim.steps.every((st) => st.formula && Array.isArray(st.calcSteps) && st.calcSteps.length >= 1));

    // 预警归因诊断：B 类 ops 陈旧告警必须支持 canHeal
    const diagOps = diagnoseAlert({ id: 9, kind: 'ops', severity: 'P2', status: 'open', dedupKey: 'ops:stale:cta', title: '核心缓存异常：CTA', payload: { moduleKey: 'cta', staleMod: { label: 'CTA', has: true, ageMin: 120, ttlMin: 30 } } }, {});
    assert.equal(diagOps.canHeal, true);
    assert.equal(diagOps.healModuleKey, 'cta');
    assert.ok(diagOps.why.includes('CTA') && diagOps.formula.includes('2.5'));

    const route = createAiRoutes();
    const res = await callRoute(route, 'GET', '/api/ai/factory');
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.equal(res.json.stages.length, 8);

    const simRoute = await callRoute(route, 'POST', '/api/ai/factory/simulate', { startStage: 'strategies', overrides: { vix: 29 } });
    assert.equal(simRoute.status, 200);
    assert.equal(simRoute.json.ok, true);
    assert.equal(simRoute.json.steps.length, 6);

    // 壳层注册与尾 Tab 检查
    assert.ok(htmlShell.PAGE_SHELL['factory.html'], 'factory.html 必须接入 html-shell');
    const siteCfg = fs.readFileSync(path.join(ROOT, 'public', 'site-config.js'), 'utf8');
    assert.ok(/href:\s*'\/factory',\s*label:\s*'AI大脑'/.test(siteCfg), 'site-config.js 必须登记尾 Tab /factory');

    const facJs = fs.readFileSync(path.join(ROOT, 'public', 'factory.js'), 'utf8');
    const fac3dJs = fs.readFileSync(path.join(ROOT, 'public', 'factory-3d.js'), 'utf8');
    new Function(facJs);
    new Function(fac3dJs);
    assert.ok(!/function\s+esc\s*\(/.test(facJs), 'factory.js 不得重复定义 esc()');
    const facCss = fs.readFileSync(path.join(ROOT, 'public', 'factory.css'), 'utf8');
    assert.ok(!/!important/i.test(facCss), 'factory.css 不得使用 !important');
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(facCss), 'factory.css 不得硬编码 Hex 颜色');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\nAI Autopilot tests: ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
