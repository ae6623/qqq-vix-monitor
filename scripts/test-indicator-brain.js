'use strict';

/**
 * AI-Native 指标大脑、QQQ/ETF 全链路预警地图与报表大脑离线单元测试。
 * 运行：node scripts/test-indicator-brain.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { buildIndicatorBrain } = require('../lib/ai/indicator-brain');
const { createAiRoutes } = require('../server/routes/ai-api');

const ROOT = path.join(__dirname, '..');
const results = [];

async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`);
  }
}

function callAiRoute(route, method, urlPath) {
  return new Promise((resolve, reject) => {
    const req = Readable.from([]);
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:8787' };
    const chunks = [];
    let status = 0;
    const res = {
      writeHead(s) { status = s; },
      end(c) {
        if (c != null) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* ignore */ }
        resolve({ status, text, json });
      },
    };
    route.handleAi(req, res, new URL(urlPath, 'http://127.0.0.1:8787'))
      .then(() => {})
      .catch(reject);
  });
}

(async () => {
  await test('本地内置 Three.js 静态依赖存在且有效', () => {
    const f = path.join(ROOT, 'public', 'vendor', 'three.min.js');
    assert.ok(fs.existsSync(f), '缺少 public/vendor/three.min.js');
    assert.ok(fs.statSync(f).size > 200000, 'three.min.js 文件过小');
  });

  await test('QQQ 5 层预警地图与纳指 ETF 4 层预警地图节点与导航锚点完整', () => {
    const brain = buildIndicatorBrain();
    assert.equal(brain.ok, true);
    assert.equal(brain.qqqChain.layers.length, 5);
    assert.equal(brain.etfChain.layers.length, 4);
    const allNodes = [
      ...brain.qqqChain.layers.flatMap((l) => l.nodes),
      ...brain.etfChain.layers.flatMap((l) => l.nodes),
    ];
    assert.ok(allNodes.length >= 30, `指标节点过少: ${allNodes.length}`);
    for (const n of allNodes) {
      assert.ok(n.id && n.name && n.navHref && n.navHref.startsWith('/'), `节点 ${n.id} 缺少跳转锚点`);
      assert.ok(['ok', 'warn', 'hit', 'missing'].includes(n.status), `节点 ${n.id} 状态非法: ${n.status}`);
    }
  });

  await test('大盘实时预警自带完整可回溯 evidenceChain[] 与建议动作', () => {
    const brain = buildIndicatorBrain();
    assert.ok(Array.isArray(brain.marketAlerts) && brain.marketAlerts.length >= 2, `当前实盘应触发至少 2 条大盘预警，实际 ${brain.marketAlerts.length}`);
    for (const al of brain.marketAlerts) {
      assert.equal(al.track, 'market');
      assert.ok(['P0', 'P1', 'P2'].includes(al.severity));
      assert.ok(Array.isArray(al.evidenceChain) && al.evidenceChain.length >= 1, `预警 ${al.id} 缺少可回溯证据链`);
      for (const ev of al.evidenceChain) {
        assert.ok(ev.stage && ev.metric && ev.value && ev.navHref, `证据项不完整: ${JSON.stringify(ev)}`);
      }
      assert.ok(Array.isArray(al.recommendedActions) && al.recommendedActions.length >= 1);
    }
  });

  await test('报表大脑产出结构化五维评分表、操盘清单与 Markdown 研报', () => {
    const brain = buildIndicatorBrain();
    const rpt = brain.executiveReport;
    assert.equal(rpt.scoreRows.length, 5);
    assert.ok(rpt.actionChecklist.length >= 1);
    assert.ok(rpt.markdown.includes('# 落雨 AI 工厂大脑 · 投研决策总报'));
    assert.ok(rpt.markdown.includes('五维风险雷达总表'));
  });

  await test('GET /api/ai/brain/overview 与 /api/ai/brain/report 路由返回 200', async () => {
    const route = createAiRoutes();
    const ov = await callAiRoute(route, 'GET', '/api/ai/brain/overview');
    assert.equal(ov.status, 200);
    assert.equal(ov.json.ok, true);
    assert.equal(ov.json.qqqChain.layers.length, 5);
    const rp = await callAiRoute(route, 'GET', '/api/ai/brain/report');
    assert.equal(rp.status, 200);
    assert.equal(rp.json.ok, true);
    assert.ok(rp.json.report.markdown.length > 100);
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n共 ${results.length} 项测试：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (failed.length) process.exit(1);
})();
