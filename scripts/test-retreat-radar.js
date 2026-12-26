'use strict';

/**
 * 策略与风控模块 ② · 本次反弹撤退雷达（Rebound Retreat Radar）离线单元测试。
 * 运行：node scripts/test-retreat-radar.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const radar = require('../lib/strategies/retreat-radar');
const { createVolM5Routes } = require('../server/routes/vol-m5-api');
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
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`);
  }
}

function callRoute(route, urlPath) {
  return new Promise((resolve, reject) => {
    const req = Readable.from([]);
    req.method = 'GET';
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
    route.handleVolM5(req, res, new URL(urlPath, 'http://127.0.0.1:8787'))
      .then((handled) => { if (handled === false) resolve({ status: 0, handled: false }); })
      .catch(reject);
  });
}

(async () => {
  await test('5 维权重之和为 100%，满分之和为 100 分，共 16 项撤退条件', () => {
    const out = radar.buildRetreatRadar();
    assert.equal(out.available, true);
    assert.equal(out.dimensions.length, 5);
    const weightSum = out.dimensions.reduce((a, d) => a + d.weightPct, 0);
    const maxSum = out.dimensions.reduce((a, d) => a + d.maxScore, 0);
    const condSum = out.dimensions.reduce((a, d) => a + d.items.length, 0);
    assert.equal(weightSum, 100);
    assert.equal(maxSum, 100);
    assert.equal(condSum, 16);
    assert.equal(out.totalConditions, 16);
    assert.ok(out.totalScore >= 0 && out.totalScore <= 100);
    assert.equal(out.hardRedlines.length, 3);
    assert.equal(out.tiers.length, 4);
  });

  await test('低风险确定性快照落在绿灯进攻区 (0-34)', () => {
    const mockSources = {
      m5: {
        asOf: { qqq: '2026-12-24' },
        market: { qqq: { close: 720, ma200: 650 }, tqqq: { vol30: 55 } },
        macro: { dff: { value: 3.5, change: -0.25 }, baa: { value: 1.5, change: -0.05 }, dfii10: { value: 1.8 } },
        signal: { momentum: { ma20: 705, vixRatio3m: 0.82, fngScore: 42 } },
      },
      liq: {
        curve: [{ key: 'y_10y', latest: 4.1 }, { key: 'tips_10y', latest: 1.8 }],
        credit: [{ key: 'hy_oas', latest: 310 }],
        rows: [{ key: 'net', latest: 6100, hist: [{ v: 5900 }, { v: 5950 }, { v: 6000 }, { v: 6050 }, { v: 6100 }] }],
      },
      lead: {
        semi: { cards: [{ key: 'SOXX', close: 220, ma60: 200, chg5dPct: 3.1, distMa60Pct: 10 }, { key: 'QQQ', ma60: 690 }] },
        mag7: [
          { key: 'NVDA', distMa60Pct: 12 }, { key: 'MSFT', distMa60Pct: 5 }, { key: 'AAPL', distMa60Pct: 4 },
          { key: 'AMZN', distMa60Pct: 6 }, { key: 'META', distMa60Pct: 8 }, { key: 'GOOGL', distMa60Pct: 3 },
          { key: 'TSLA', distMa60Pct: 2 },
        ],
        indicators: [{ key: 'QQQE_QQQ', chg20dPct: 1.2 }],
      },
      etf: { asOf: '2026-12-25', etfs: [{ code: '513300', premiumPct: 5.2 }, { code: '513100', premiumPct: 6.1 }] },
      vol: { spot: { '^VIX': { price: 14.5 } }, term: { ratio3m: 0.82 } },
      fg: { score: 42, previousClose: 40 },
      inst: { cot: [{ key: 'NQ_COT', amNet: 40000, openInterest: 250000 }] },
      slBars: [],
      dailyQqq: {},
    };
    const out = radar.buildRetreatRadar({ sources: mockSources });
    assert.equal(out.totalScore, 0);
    assert.equal(out.tier.id, 'green');
    assert.equal(out.redlineTriggered, false);
    assert.equal(out.gapToRedline, 60);
  });

  await test('触发任一硬红线时强制总分 ≥ 60 进入红灯清融', () => {
    const mockSources = {
      m5: {
        asOf: { qqq: '2026-12-24' },
        market: { qqq: { close: 720, ma200: 650 }, tqqq: { vol30: 55 } },
        macro: { dff: { value: 3.5, change: 0 }, baa: { value: 1.5, change: 0 }, dfii10: { value: 1.8 } },
        signal: { momentum: { ma20: 705, vixRatio3m: 1.05, fngScore: 42 } },
      },
      liq: { curve: [{ key: 'y_10y', latest: 4.1 }], credit: [{ key: 'hy_oas', latest: 310 }], rows: [] },
      lead: { semi: { cards: [{ key: 'SOXX', close: 220, ma60: 200, distMa60Pct: 10 }, { key: 'QQQ', ma60: 690 }] }, mag7: [], indicators: [] },
      etf: { etfs: [{ code: '513300', premiumPct: 5.0 }] },
      vol: { spot: { '^VIX': { price: 24 } }, term: { ratio3m: 1.05 } },
      fg: { score: 42, previousClose: 40 },
      inst: { cot: [] },
      slBars: [],
      dailyQqq: {},
    };
    const out = radar.buildRetreatRadar({ sources: mockSources });
    assert.equal(out.hardRedlines[0].triggered, true);
    assert.equal(out.redlineTriggered, true);
    assert.ok(out.rawScore < 60);
    assert.equal(out.totalScore, 60);
    assert.equal(out.tier.id, 'red');
  });

  await test('用户可调参数（维保 <220% + 社群亢奋）实时抬升第 4/5 维与总分', () => {
    const base = radar.buildRetreatRadar({
      userConfig: { marginRatioPct: 413.7, leverageX: 1.32, thanksLevel: 0, bragLevel: 0 },
    });
    const hot = radar.buildRetreatRadar({
      userConfig: { marginRatioPct: 210, leverageX: 1.85, thanksLevel: 3, bragLevel: 3 },
    });
    assert.equal(hot.dimensions[3].items[2].points, 4);
    assert.equal(hot.dimensions[4].items[0].points, 3);
    assert.equal(hot.dimensions[4].items[1].points, 3);
    assert.equal(hot.rawScore - base.rawScore, 10);
    assert.ok(hot.totalScore >= 60);
  });

  await test('真实 QQQ 本地历史日线回测产出有效统计', () => {
    const out = radar.buildRetreatRadar();
    assert.equal(out.backtest.available, true);
    assert.ok(out.backtest.sampleCount >= 10, `样本数过少: ${out.backtest.sampleCount}`);
    assert.ok(Number.isFinite(out.backtest.dynamicMddPct) && out.backtest.dynamicMddPct < 0);
    assert.ok(Number.isFinite(out.backtest.static18xMddPct) && out.backtest.static18xMddPct < out.backtest.dynamicMddPct);
    assert.ok(out.backtest.dynamicCalmar > out.backtest.static18xCalmar);
  });

  await test('GET /api/retreat-radar 路由返回 200 与有效载荷', async () => {
    const route = createVolM5Routes({ getState: async () => ({}) });
    const res = await callRoute(route, '/api/retreat-radar?margin=215&thanks=3');
    assert.equal(res.status, 200);
    assert.equal(res.json.available, true);
    assert.equal(res.json.userConfig.marginRatioPct, 215);
    assert.equal(res.json.userConfig.thanksLevel, 3);
  });

  await test('架构红线：壳层注入、零硬编码 Hex、零 !important、零重复 esc()', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const html = htmlShell.renderPage('index.html', rawHtml);
    assert.ok(html.includes('retreat-radar.css'), 'index.html 未注入 retreat-radar.css');
    assert.ok(html.includes('retreat-radar.js'), 'index.html 未注入 retreat-radar.js');
    assert.ok(html.indexOf('id="m5RetreatRadar"') > html.indexOf('id="pulse"'), '模块2应位于 #pulse 之后');
    assert.ok(html.indexOf('id="m5RetreatRadar"') < html.indexOf('id="m5ChandongSignal"'), '模块2应位于 #m5ChandongSignal 之前');

    const css = fs.readFileSync(path.join(ROOT, 'public', 'retreat-radar.css'), 'utf8');
    const js = fs.readFileSync(path.join(ROOT, 'public', 'retreat-radar.js'), 'utf8');
    assert.equal(/!important/i.test(css), false, 'retreat-radar.css 不允许包含 !important');
    assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(css), false, 'retreat-radar.css 不允许包含硬编码 Hex');
    assert.equal(/\bfunction\s+esc\s*\(/.test(js), false, 'retreat-radar.js 不允许重复定义 esc()');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n共 ${results.length} 项测试：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (failed.length) process.exit(1);
})();
