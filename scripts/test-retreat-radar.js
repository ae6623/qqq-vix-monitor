'use strict';

/**
 * 策略与风控模块 ② · 本次反弹撤退雷达（Rebound Retreat Radar）离线单元测试。
 * 覆盖：5 维 100 分权重、东财股吧解析、CNN putCall 子项、全维度缺数 missing 口径、个人账户未配置 unconfigured 口径与架构红线。
 * 运行：node scripts/test-retreat-radar.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const radar = require('../lib/strategies/retreat-radar');
const retailSent = require('../lib/retail-sentiment');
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
    assert.equal(out.dimensions.reduce((a, d) => a + d.weightPct, 0), 100);
    assert.equal(out.dimensions.reduce((a, d) => a + d.maxScore, 0), 100);
    assert.equal(out.dimensions.reduce((a, d) => a + d.items.length, 0), 16);
    assert.equal(out.totalConditions, 16);
    assert.ok(out.totalScore >= 0 && out.totalScore <= 100);
    assert.equal(out.hardRedlines.length, 3);
    assert.equal(out.tiers.length, 4);
    // 默认未填个人两融参数时应诚实标 unconfigured，不假装安全
    const marginItem = out.dimensions[3].items.find((i) => i.id === 'margin_ratio');
    assert.equal(marginItem.status, 'unconfigured');
    assert.equal(marginItem.points, 0);
  });

  await test('东财股吧 HTML 解析与亢奋/恐慌词频统计准确', () => {
    const now = Date.parse('2026-12-26T12:00:00+08:00');
    const mockPosts = [
      { post_id: '1', post_title: '纳指又要暴涨新高了哈哈哈', post_publish_time: '2026-12-25 22:00:00', post_click_count: 100 },
      { post_id: '2', post_title: '梭哈全仓稳赚不赔起飞', post_publish_time: '2026-12-24 20:00:00', post_click_count: 80 },
      { post_id: '3', post_title: '暴跌崩盘赶紧割肉跑路', post_publish_time: '2026-12-23 18:00:00', post_click_count: 50 },
      { post_id: '4', post_title: '圣诞快乐各位', post_publish_time: '2026-12-24 21:00:00', post_click_count: 20 },
    ];
    const html = `<script>var article_list=${JSON.stringify({ re: mockPosts })};</script>`;
    const parsed = retailSent.parseGubaArticleList(html);
    assert.equal(parsed.length, 4);
    const stats = retailSent.analyzeGubaPosts(parsed, now);
    assert.equal(stats.sampleSize, 4);
    assert.equal(stats.euphoriaCount, 2);
    assert.equal(stats.panicCount, 1);
    assert.equal(stats.euphoriaPct, 50);
    assert.equal(stats.panicPct, 25);
    assert.equal(stats.netEuphoriaPct, 25);
  });

  await test('缺数诚实标注：底层源缺失时一律返回 status=missing 而非伪装 safe', () => {
    const out = radar.buildRetreatRadar({
      sources: {
        m5: null,
        liq: null,
        lead: null,
        etf: null,
        vol: null,
        fg: null,
        inst: null,
        retail: { available: false },
        slBars: [],
        dailyQqq: {},
      },
    });
    const allItems = out.dimensions.flatMap((d) => d.items);
    const nonMargin = allItems.filter((i) => i.id !== 'margin_ratio');
    for (const item of nonMargin) {
      assert.equal(item.status, 'missing', `缺数时 ${item.id} 应标 missing，实际为 ${item.status}`);
      assert.equal(item.points, 0);
    }
    const margin = allItems.find((i) => i.id === 'margin_ratio');
    assert.equal(margin.status, 'unconfigured');
    assert.equal(out.missingCount, 16);
    assert.equal(out.totalScore, 0);
  });

  await test('低风险确定性快照落在绿灯进攻区 (0-34) 且全维度非缺数', () => {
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
      fg: { score: 42, previousClose: 40, putCall: { score: 38, rating: 'fear' } },
      inst: { cot: [{ key: 'NQ_COT', amNet: 40000, openInterest: 250000 }] },
      retail: { available: true, source: 'eastmoney_guba', sourceName: '东财股吧(境内直连)', sampleSize: 50, windowLabel: '近14日', euphoriaPct: 4.0, panicPct: 6.0, netEuphoriaPct: -2.0 },
      slBars: [],
      dailyQqq: {},
    };
    const out = radar.buildRetreatRadar({ sources: mockSources, userConfig: { marginRatioPct: 350, leverageX: 1.2 } });
    assert.equal(out.totalScore, 0);
    assert.equal(out.missingCount, 0);
    assert.equal(out.tier.id, 'green');
    assert.equal(out.redlineTriggered, false);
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
      fg: { score: 42, previousClose: 40, putCall: { score: 85, rating: 'extreme greed' } },
      inst: { cot: [] },
      retail: { available: false },
      slBars: [],
      dailyQqq: {},
    };
    const out = radar.buildRetreatRadar({ sources: mockSources });
    assert.equal(out.hardRedlines[0].triggered, true);
    assert.equal(out.redlineTriggered, true);
    assert.equal(out.dimensions[4].items[1].points, 3);
    assert.equal(out.dimensions[4].items[0].status, 'missing');
    assert.ok(out.rawScore < 60);
    assert.equal(out.totalScore, 60);
    assert.equal(out.tier.id, 'red');
  });

  await test('用户填写低维保 (<220%) 实时抬升第 4 维与总分', () => {
    const uncfg = radar.buildRetreatRadar();
    const lowMargin = radar.buildRetreatRadar({ userConfig: { marginRatioPct: 210, leverageX: 1.85 } });
    assert.equal(uncfg.dimensions[3].items[2].status, 'unconfigured');
    assert.equal(lowMargin.dimensions[3].items[2].status, 'hit');
    assert.equal(lowMargin.dimensions[3].items[2].points, 4);
    assert.equal(lowMargin.rawScore - uncfg.rawScore, 4);
  });

  await test('真实 QQQ 本地历史日线回测产出有效统计', () => {
    const out = radar.buildRetreatRadar();
    assert.equal(out.backtest.available, true);
    assert.ok(out.backtest.sampleCount >= 10, `样本数过少: ${out.backtest.sampleCount}`);
    assert.ok(Number.isFinite(out.backtest.dynamicMddPct) && out.backtest.dynamicMddPct < 0);
    assert.ok(Number.isFinite(out.backtest.static18xMddPct) && out.backtest.static18xMddPct < out.backtest.dynamicMddPct);
    assert.ok(out.backtest.dynamicCalmar > out.backtest.static18xCalmar);
  });

  await test('GET /api/retreat-radar 路由返回 200 且携带境内东财股吧与 CNN putCall 实时数据', async () => {
    const route = createVolM5Routes({ getState: async () => ({}) });
    const res = await callRoute(route, '/api/retreat-radar?margin=215');
    assert.equal(res.status, 200);
    assert.equal(res.json.available, true);
    assert.equal(res.json.userConfig.marginRatioPct, 215);
    const dim5 = res.json.dimensions[4];
    assert.equal(dim5.items[0].id, 'guba_fomo');
    assert.equal(dim5.items[1].id, 'cboe_putcall');
    assert.notEqual(dim5.items[0].status, 'missing');
    assert.notEqual(dim5.items[1].status, 'missing');
  });

  await test('架构红线：壳层注入、零硬编码 Hex、零 !important、零重复 esc()', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
    const html = htmlShell.renderPage('index.html', rawHtml);
    assert.ok(html.includes('retreat-radar.css'), 'index.html 未注入 retreat-radar.css');
    assert.ok(html.includes('retreat-radar.js'), 'index.html 未注入 retreat-radar.js');
    assert.ok(html.indexOf('id="m5RetreatRadar"') > html.indexOf('id="m5ChandongSignal"'), '模块3应位于 #m5ChandongSignal 之后');
    assert.ok(html.indexOf('id="m5RetreatRadar"') < html.indexOf('id="m5StrategyLab"'), '模块3应位于 #m5StrategyLab 之前');
    const layoutReg = fs.readFileSync(path.join(ROOT, 'lib', 'layout-registry.js'), 'utf8');
    const m5Start = layoutReg.indexOf("tabCode: 'm5'");
    const m5Block = layoutReg.slice(m5Start, layoutReg.indexOf("tabCode: 'ashare'", m5Start));
    assert.ok(m5Start >= 0 && m5Block.indexOf("'m5ChandongSignal'") >= 0 && m5Block.indexOf("'m5ChandongSignal'") < m5Block.indexOf("'m5RetreatRadar'"), '布局注册表默认 m5 顺序须为 ② m5ChandongSignal → ③ m5RetreatRadar');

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
