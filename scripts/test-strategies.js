'use strict';

/**
 * 全站统一策略契约、注册表、评估器与策略说明接口/前端挂载离线单测。
 * 运行：node scripts/test-strategies.js
 */

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const strategies = require('../lib/strategies');
const { OUTPUT_FIELDS, INPUT_FIELDS, CONTRACT_VERSION } = require('../lib/strategies/contract');
const { createStrategyRoutes } = require('../server/routes/strategy-api');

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

function weekdayDates(n, start = '2023-01-02') {
  const out = [];
  let t = Date.parse(start + 'T00:00:00Z');
  while (out.length < n) {
    const d = new Date(t);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
    t += 86400000;
  }
  return out;
}

function syntheticBars(n, start = '2023-01-02') {
  const dates = weekdayDates(n, start);
  return dates.map((date, i) => {
    const close = 100 + i * 0.16 + 11 * Math.sin(i / 9) + 5 * Math.sin(i / 23);
    const high = close * 1.012;
    const low = close * 0.988;
    const open = i === 0 ? close : (100 + (i - 1) * 0.16 + 11 * Math.sin((i - 1) / 9) + 5 * Math.sin((i - 1) / 23));
    return { date, open: Number(open.toFixed(2)), high: Number(high.toFixed(2)), low: Number(low.toFixed(2)), close: Number(close.toFixed(2)), volume: 1000000 + i * 1000 };
  });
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
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) { /* ignore */ }
        resolve({ status, json });
      },
    };
    route.handleStrategy(req, res, new URL(urlPath, 'http://127.0.0.1:8787'))
      .then((handled) => { if (handled === false) resolve({ status: 0, handled: false }); })
      .catch(reject);
  });
}

const EXPECTED_GROUPS = {
  etf_forecast: 4,
  qqq_top3: 4,
  quant: 4,
  strategy_lab: 1,
  rally_driver: 1,
  m5: 1,
  cta: 1,
  volatility: 1,
  leading: 1,
  flows: 2,
  macro_liquidity: 2,
  treasury_rates: 2,
  commodities: 1,
  thematic: 1,
};

(async () => {
  await test('注册表契约：26 个策略、14 个分组、category 枚举合法且不含 evaluate 函数', () => {
    assert.equal(strategies.CONTRACT_VERSION, CONTRACT_VERSION);
    assert.equal(strategies.STRATEGIES.length, 26);
    const cat = strategies.buildCatalog();
    assert.equal(cat.ok, true);
    assert.equal(cat.count, 26);
    assert.deepEqual(cat.contract.inputFields, INPUT_FIELDS);
    assert.deepEqual(cat.contract.outputFields, OUTPUT_FIELDS);
    assert.deepEqual(cat.contract.signals, ['bullish', 'bearish', 'neutral']);
    assert.deepEqual(cat.contract.categories, ['quant', 'macro', 'thematic']);
    assert.equal(cat.strategies.length, 26);
    const groupCounts = {};
    for (const s of cat.strategies) {
      assert.equal(typeof s.evaluate, 'undefined', `${s.id} 不应暴露 evaluate`);
      assert.ok(['quant', 'macro', 'thematic'].includes(s.category), `${s.id} category 非法: ${s.category}`);
      assert.ok(s.id && s.group && s.groupLabel && s.name && s.summary && s.definition, `${s.id} 元数据缺失`);
      assert.ok(Array.isArray(s.standards) && s.standards.length >= 2, `${s.id} 标准不足`);
      assert.ok(Array.isArray(s.formulas) && s.formulas.length >= 1, `${s.id} 缺少公式`);
      for (const f of s.formulas) assert.ok(f.name && f.expr, `${s.id} 公式字段缺失`);
      assert.ok(s.example && s.example.scenario && s.example.result, `${s.id} 缺少示例`);
      assert.ok(s.tab && s.tab.href && s.tab.label && s.tab.module, `${s.id} 缺少 Tab 信息`);
      assert.ok(String(s.tab.anchor).startsWith('#'), `${s.id} 锚点必须以 # 开头`);
      assert.ok(s.codeRef && s.codeRef.file, `${s.id} 缺少 codeRef`);
      assert.ok(fs.existsSync(path.join(ROOT, s.codeRef.file)), `${s.id} codeRef.file 不存在: ${s.codeRef.file}`);
      if (s.codeRef.core) {
        const coreFile = s.codeRef.core.split('#')[0];
        assert.ok(fs.existsSync(path.join(ROOT, coreFile)), `${s.id} codeRef.core 不存在: ${coreFile}`);
      }
      if (s.id === 'strategy_lab') assert.equal(s.variants.length, 24, '策略库应列出 24 套变体');
      groupCounts[s.group] = (groupCounts[s.group] || 0) + 1;
    }
    assert.deepEqual(groupCounts, EXPECTED_GROUPS);
    assert.equal(cat.groups.length, 14);
    for (const g of cat.groups) assert.equal(g.strategies.length, EXPECTED_GROUPS[g.id]);
    assert.ok(cat.tabs.length >= 7);
    for (const t of cat.tabs) assert.ok(t.href && t.label && typeof t.themeAnchors === 'object');
    assert.ok(cat.tabs.some((t) => t.href === '/etf' && t.themeAnchors['#qqqTop3StrategyBox'] === '#qqqTop3StrategyThemeBox'));
  });

  await test('响应统一信封：所有字段齐全、signal 枚举合法、出错返回 ok:false 不抛出', () => {
    const out = strategies.evaluateStrategy('m5_tier', { state: { t1: true, t2: true, m1: true, m2: true, m3: true } });
    for (const key of OUTPUT_FIELDS) assert.ok(Object.prototype.hasOwnProperty.call(out, key), `缺少输出字段 ${key}`);
    assert.equal(out.ok, true);
    assert.equal(out.strategyId, 'm5_tier');
    assert.ok(['bullish', 'bearish', 'neutral'].includes(out.signal));
    assert.ok(Array.isArray(out.reasons) && out.reasons.length > 0);
    const bad = strategies.evaluateStrategy('qqq_supertrend', { bars: [] });
    assert.equal(bad.ok, false);
    assert.equal(bad.strategyId, 'qqq_supertrend');
    assert.ok(bad.error && bad.error.includes('30 根'));
    assert.throws(() => strategies.evaluateStrategy('not_exist', {}), (e) => e && e.code === 'STRATEGY_NOT_FOUND');
  });

  await test('M5+ 五档仓位：技术灯 × 宏观灯 × 战术试仓映射正确', () => {
    const tier1 = strategies.evaluateStrategy('m5_tier', { state: { t1: true, t2: true, m1: true, m2: true, m3: true, tacticalHits: 0 } });
    assert.equal(tier1.metrics.tier, 1);
    assert.equal(tier1.signal, 'bullish');
    assert.equal(tier1.exposure, 1.5);
    assert.equal(tier1.score, 90);
    assert.equal(tier1.metrics.targetPosition, 'TQQQ');

    const tier2 = strategies.evaluateStrategy('m5_tier', { state: { t1: true, t2: true, m1: true, m2: true, m3: false, tacticalHits: 0 } });
    assert.equal(tier2.metrics.tier, 2);
    assert.equal(tier2.signal, 'bullish');
    assert.equal(tier2.exposure, 1);
    assert.equal(tier2.score, 75);

    const tier4 = strategies.evaluateStrategy('m5_tier', { state: { t1: false, m1: false, m2: false, m3: false, tacticalHits: 2 } });
    assert.equal(tier4.metrics.tier, 4);
    assert.equal(tier4.signal, 'neutral');
    assert.equal(tier4.exposure, 0.3);
    assert.equal(tier4.metrics.targetPosition, 'MIX_30_70');

    const tier5 = strategies.evaluateStrategy('m5_tier', { state: {} });
    assert.equal(tier5.metrics.tier, 5);
    assert.equal(tier5.signal, 'bearish');
    assert.equal(tier5.exposure, 0);
    assert.equal(tier5.metrics.alloc, '100% 现金 / 短债');
  });

  await test('QQQ 策略契约：4 个定义同步 v8 四档阶梯波段口径，无旧阈值残留', () => {
    const cat = strategies.buildCatalog();
    const defs = cat.strategies.filter((x) => x.group === 'qqq_top3');
    assert.equal(defs.length, 4);
    const text = JSON.stringify(defs);
    for (const needle of ['BOLL+RSI', '1.8×σ', '1.5×σ', 'RSI(14)', 'KDJ', 'Stochastic', 'Pos20', '85%', '16%', 'MA20×1.01', '40% / 60% / 80% / 100%', '永不清仓', '10 日', '5 日']) {
      assert.ok(text.includes(needle), `缺少 v8 口径 ${needle}`);
    }
    for (const old of ['1.5×ATR', '1.1×ATR', '2×ATR', '1.6×ATR', '1.026', '1.028', '0.982', '0.98', '1.022', '0.988', '0.985', '+2%', '+5%', 'MA200×1', 'MA20 ≥ MA50', '10H', '5L', '50% / 100%']) {
      assert.ok(!text.includes(old), `残留旧口径 ${old}`);
    }
  });

  await test('QQQ 共用四档阶梯波段门控：40%/60%/80%/100% 永不清仓，高位拐头步减、低位止跌步加', () => {
    const reduced = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 1 },
      market: { kind: 'supertrend', signal: -1, close: 110, ma20: 105 },
    });
    assert.equal(reduced.ok, true);
    assert.equal(reduced.exposure, 0.8);
    assert.equal(reduced.signal, 'bearish');
    assert.equal(reduced.metrics.action, 'reduce');
    assert.equal(reduced.metrics.profitTaken, true);
    assert.equal(reduced.score, 80);

    const reducedAgain = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.8 },
      market: { kind: 'ma50_20', signal: -1, close: 110, ma20: 105 },
    });
    assert.equal(reducedAgain.ok, true);
    assert.equal(reducedAgain.exposure, 0.6, '阶梯步减 20% 至 60%');

    const floorGuard = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.4 },
      market: { kind: 'supertrend', signal: -1, close: 110, ma20: 105 },
    });
    assert.equal(floorGuard.ok, true);
    assert.equal(floorGuard.exposure, 0.4, '底仓 40% 永不清仓');
    assert.equal(floorGuard.metrics.action, 'hold');

    const sellGuard = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 1 },
      market: { kind: 'supertrend', signal: -1, close: 99, ma20: 100 },
    });
    assert.equal(sellGuard.ok, true);
    assert.equal(sellGuard.exposure, 1, '收盘跌破 MA20 不步减');

    const added = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.6 },
      market: { kind: 'turtle', signal: 1, close: 100.5, ma20: 100 },
    });
    assert.equal(added.ok, true);
    assert.equal(added.exposure, 0.8);
    assert.equal(added.signal, 'bullish');
    assert.equal(added.metrics.action, 'add');
    assert.equal(added.metrics.profitTaken, true);

    const ceilGuard = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 1 },
      market: { kind: 'turtle', signal: 1, close: 99, ma20: 100 },
    });
    assert.equal(ceilGuard.ok, true);
    assert.equal(ceilGuard.exposure, 1, '满仓 100% 不再加仓');
    assert.equal(ceilGuard.metrics.action, 'hold');

    const buyGuard = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.6 },
      market: { kind: 'turtle', signal: 1, close: 101.5, ma20: 100 },
    });
    assert.equal(buyGuard.ok, true);
    assert.equal(buyGuard.exposure, 0.6, '收盘高于 MA20×1.01 不步加');

    const cooldownSell = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.8, canSell: false },
      market: { kind: 'supertrend', signal: -1, close: 110, ma20: 105 },
    });
    assert.equal(cooldownSell.ok, true);
    assert.equal(cooldownSell.exposure, 0.8, '冷却期不步减');

    const cooldownBuy = strategies.evaluateStrategy('qqq_position_overlay', {
      state: { exposure: 0.6, canBuy: false },
      market: { kind: 'supertrend', signal: 1, close: 99, ma20: 100 },
    });
    assert.equal(cooldownBuy.ok, true);
    assert.equal(cooldownBuy.exposure, 0.6, '冷却期不步加');
  });

  await test('QQQ 三策略统一求值：超级趋势 / 50-20 均线 / 海龟突破', () => {
    const bars = syntheticBars(330);
    for (const id of ['qqq_supertrend', 'qqq_ma50_20', 'qqq_turtle']) {
      const out = strategies.evaluateStrategy(id, { bars });
      assert.equal(out.ok, true, `${id} 应求值成功: ${out.error}`);
      assert.equal(out.strategyId, id);
      assert.equal(out.asOf, bars[bars.length - 1].date);
      assert.ok(['bullish', 'bearish', 'neutral'].includes(out.signal));
      assert.ok(Number.isFinite(out.score) && out.score >= 0 && out.score <= 100, `${id} score 越界: ${out.score}`);
      assert.ok(Number.isFinite(out.exposure) && out.exposure >= 0 && out.exposure <= 1);
      assert.ok(out.metrics && out.metrics.nextTrigger && typeof out.metrics.nextTrigger === 'object', `${id} 缺少 nextTrigger`);
      assert.ok(out.detail && out.detail.latest, `${id} 缺少 detail.latest`);
    }
    const sma = strategies.evaluateStrategy('qqq_ma50_20', { bars });
    assert.ok(Number.isFinite(sma.metrics.ma20) && Number.isFinite(sma.metrics.ma50) && Number.isFinite(sma.metrics.ma200));
  });

  await test('量化三周期共振与三阶六级买卖点：日/周序列求值', () => {
    const bars = syntheticBars(150, '2024-01-02');
    const weekly = bars.filter((_, i) => i % 5 === 4);
    const res = strategies.evaluateStrategy('quant_resonance', { symbol: 'QQQ', daily: bars, weekly });
    assert.equal(res.ok, true, `共振求值失败: ${res.error}`);
    assert.ok(Number.isFinite(res.score) && res.score >= 0 && res.score <= 100);
    assert.ok(res.metrics.verdict && res.metrics.resonance);
    assert.ok(['bullish', 'bearish', 'neutral'].includes(res.signal));

    const sig = strategies.evaluateStrategy('quant_signals', { bars });
    assert.equal(sig.ok, true, `买卖点求值失败: ${sig.error}`);
    assert.ok(Number.isFinite(sig.metrics.totalSignals));
    assert.ok(sig.metrics.latestDate === null || /^\d{4}-\d{2}-\d{2}/.test(String(sig.metrics.latestDate)));
    assert.ok(Array.isArray(sig.detail.signalsTail));
  });

  await test('买卖力道 2.0 与 McClellan 1.0 广度定锚', () => {
    const f2 = strategies.evaluateStrategy('quant_force2', {
      points: [
        { d: '2026-12-24', p50: 62, p200: 55 },
        { d: '2026-12-23', p50: 58, p200: 54 },
        { d: '2026-12-22', p50: 52, p200: 54 },
      ],
    });
    assert.equal(f2.ok, true);
    assert.equal(f2.signal, 'bullish');
    assert.equal(f2.score, 19.8);
    assert.equal(f2.reasons[0], '偏多健康');
    assert.equal(f2.metrics.turningDown, false);

    const rows = Array.from({ length: 80 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 8, 1) + i * 86400000).toISOString().slice(0, 10);
      return { d: date, netAdvPct: -20 + i * 0.8 };
    });
    const mc = strategies.evaluateStrategy('quant_mcclellan', { rows });
    assert.equal(mc.ok, true, `McClellan 求值失败: ${mc.error}`);
    assert.ok(Number.isFinite(mc.score));
    assert.ok(['bullish', 'bearish', 'neutral'].includes(mc.signal));
    assert.ok(Array.isArray(mc.detail.history) && mc.detail.history.length > 0);
  });

  await test('策略库 24 套变体回测：R1 求值与日线不足降级', () => {
    const bars = syntheticBars(300, '2024-01-02');
    const out = strategies.evaluateStrategy('strategy_lab', { bars, params: { strategyId: 'R1' } });
    assert.equal(out.ok, true, `策略库求值失败: ${out.error}`);
    assert.equal(out.metrics.strategyId, 'R1');
    assert.equal(out.metrics.group, 'rec_nolev');
    assert.ok(Number.isFinite(out.metrics.cumReturnPct));
    assert.equal(typeof out.metrics.oosPassed, 'boolean');
    assert.equal(out.detail.weightSeriesTail.length, 20);
    const bad = strategies.evaluateStrategy('strategy_lab', { bars: bars.slice(0, 100) });
    assert.equal(bad.ok, false);
    assert.ok(bad.error.includes('250'));
  });

  await test('上涨驱动力拆解：空头回补主导夹具与统一信封', () => {
    const aligned = Array.from({ length: 6 }, (_, i) => {
      const k = i / 5;
      const lerp = (a, b) => a + (b - a) * k;
      const vols = [100e6, 73.25e6, 73.25e6, 73.25e6, 73.25e6, 42e6];
      return {
        date: `2026-12-${String(17 + i).padStart(2, '0')}`,
        spy: lerp(100, 105.83), spyVol: vols[i], rsp: lerp(100, 103.41), hyg: lerp(100, 100.07),
        arkk: lerp(100, 109.03), xlp: lerp(100, 100.45), vix: lerp(25, 16.95),
      };
    });
    const out = strategies.evaluateStrategy('rally_driver', { aligned, params: { window: 5 } });
    assert.equal(out.ok, true, `上涨驱动力求值失败: ${out.error}`);
    assert.equal(out.metrics.regime, 'short_cover');
    assert.equal(out.metrics.windowDays, 5);
    assert.equal(out.signal, 'neutral');
    assert.ok(out.metrics.shortCoverPct > 80);
    assert.ok(out.detail.diagnosis.dims.length === 5);
  });

  await test('CTA 四维趋势与系统性仓位判定', () => {
    const items = Array.from({ length: 5 }, (_, i) => ({
      symbol: ['ES', 'NQ', 'GC', 'CL', 'ZN'][i],
      assetClass: i < 2 ? '股指' : '商品',
      trendScore: 3, effectivePos: 0.9, flow5d: 0.2, volWeight: 1,
      breakout20: '向上突破', breakout55: '向上突破',
    }));
    const out = strategies.evaluateStrategy('cta_trend', {
      context: {
        summary: { avgTrendScore: 3, equityFlow5d: 0.2, breakoutsUp: 5, breakoutsDown: 0, longs: 5, shorts: 0, neutrals: 0 },
        items,
        macro: { hyOas: { change: 0.05 } },
      },
    });
    assert.equal(out.ok, true, `CTA 求值失败: ${out.error}`);
    assert.equal(out.metrics.verdict, '明确做多趋势');
    assert.equal(out.metrics.tone, 'up');
    assert.equal(out.metrics.dirScore, 3);
    assert.equal(out.metrics.env, 'smooth');
    assert.equal(out.signal, 'bullish');
    assert.equal(out.score, 100);
    assert.equal(out.metrics.indicators.length, 4);
    const empty = strategies.evaluateStrategy('cta_trend', { context: { items: [] } });
    assert.equal(empty.ok, false);
  });

  await test('纳指 ETF V2 多因子引擎：夹具求值与缺失入参降级', () => {
    const nowSec = Math.floor(Date.parse('2026-12-23T02:00:00Z') / 1000);
    const hist = (step) => Array.from({ length: 21 }, (_, i) => ({ v: 100 + i * step }));
    const ctx = {
      etfs: [
        { code: '513100', shortName: '国泰纳指', premiumPct: 8, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.2, volRatio: 1.2, hist: hist(0.5) },
        { code: '513300', shortName: '华夏纳指', premiumPct: 6, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.1, volRatio: 1.1, hist: hist(0.4) },
        { code: '159509', shortName: '纳指科技', premiumPct: 20, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.5, volRatio: 1.3, hist: hist(0.8) },
      ],
      analytics: { fx: { chg1dPct: 0.1 }, items: [] },
      qqqDate: '2026-12-22', qqqLatest: 500, qqq1dPct: 1.2,
      qqqExtended: {
        available: true, session: 'pre', extDeltaPct: 0.3, extTs: nowSec - 60, extVolume: 200000,
        usTradeDate: '2026-12-22', regChgPct: 1.2, regPrice: 500,
      },
      nq00y: { available: true, postUsCloseDeltaPct: 0.28, quoteAt: nowSec - 30 },
      haltMap: {}, preAnchorDeltaPct: null, preAnchorDamped: false, lockPreAnchor: false,
      windowLabel: 'test', phase: 'pm', phaseLabel: '盘中', progress: 0.5, spotAnchored: true,
      lof161130: {
        available: true, status: 'active', price: 1.5, chgPct: 1.8, delta15mPct: 0.2,
        momentumAvailable: true, turnoverYi: 1.5, confidence: 0.8, halted: false, reason: 'ok', momentumWeight15m: 0.20,
      },
      bjtDate: '2026-12-23', nowSec, isWeekday: true, prevCnTradeDate: '2026-12-22',
    };
    const out = strategies.evaluateStrategy('etf_v2_forecast', { context: ctx });
    assert.equal(out.ok, true, `ETF V2 求值失败: ${out.error}`);
    assert.ok(out.metrics.direction && typeof out.metrics.direction === 'string');
    assert.equal(out.metrics.itemCount, 3);
    assert.ok(Array.isArray(out.metrics.activeFactors) && out.metrics.activeFactors.length > 0);
    assert.ok(['bullish', 'bearish', 'neutral'].includes(out.signal));
    const bad = strategies.evaluateStrategy('etf_v2_forecast', {});
    assert.equal(bad.ok, false);
  });

  await test('策略 API 路由：目录 GET、求值 POST、404/405/400 与未匹配返回 false', async () => {
    const route = createStrategyRoutes();
    const cat = await callRoute(route, 'GET', '/api/strategies');
    assert.equal(cat.status, 200);
    assert.equal(cat.json.ok, true);
    assert.equal(cat.json.count, 26);
    assert.equal(cat.json.strategies.length, 26);
    assert.ok(cat.json.strategies.every((s) => typeof s.evaluate === 'undefined'));

    const ev = await callRoute(route, 'POST', '/api/strategies/evaluate', {
      id: 'm5_tier', input: { state: { t1: true, t2: true, m1: true, m2: true, m3: false } },
    });
    assert.equal(ev.status, 200);
    assert.equal(ev.json.ok, true);
    assert.equal(ev.json.strategyId, 'm5_tier');
    assert.equal(ev.json.signal, 'bullish');
    assert.equal(ev.json.score, 75);
    assert.equal(ev.json.exposure, 1);
    assert.equal(ev.json.metrics.tier, 2);

    const nf = await callRoute(route, 'POST', '/api/strategies/evaluate', { id: 'nope', input: {} });
    assert.equal(nf.status, 404);
    assert.equal(nf.json.ok, false);
    assert.ok(nf.json.error.includes('未知策略'));

    const badMethod = await callRoute(route, 'GET', '/api/strategies/evaluate');
    assert.equal(badMethod.status, 405);

    const noId = await callRoute(route, 'POST', '/api/strategies/evaluate', { input: {} });
    assert.equal(noId.status, 400);

    const pass = await callRoute(route, 'GET', '/api/other');
    assert.equal(pass.handled, false);
  });

  await test('策略说明前端共享挂载：页脚入口、旧页壳层与五主题页引用', () => {
    const htmlShell = require('../server/html-shell');
    const pages = ['etf.html', 'index.html', 'flows.html', 'vol.html', 'leading.html', 'liquidity.html'];
    const themes = ['v1-editorial.html', 'v2-terminal.html', 'v3-briefing.html', 'v4-tqqq.html', 'v5-cyberhud.html'];
    assert.ok(htmlShell.THEME_CSS.includes('strategy-guide.css'), '共享壳层 THEME_CSS 缺少 strategy-guide.css');
    assert.ok(htmlShell.BASE_JS.includes('strategy-guide.js'), '共享壳层 BASE_JS 缺少 strategy-guide.js');
    assert.ok(htmlShell.BASE_JS.indexOf('site-footer.js') < htmlShell.BASE_JS.indexOf('strategy-guide.js'), 'BASE_JS 顺序应为 footer 后加载 guide');
    assert.ok(htmlShell.THEMED_COMMON_CSS.includes('strategy-guide.css'), '主题页公共样式缺少 strategy-guide.css');
    assert.ok(htmlShell.THEMED_POST_JS.includes('strategy-guide.js'), '主题页公共脚本缺少 strategy-guide.js');
    for (const page of pages) {
      const head = htmlShell.buildHead(page);
      const scripts = htmlShell.buildScripts(page);
      assert.ok(head.includes('/assets/bundle/core.css?v='), `${page} 默认壳层缺少 core.css 资产包`);
      assert.ok(head.includes('/assets/bundle/theme-ui.css?v='), `${page} 默认壳层缺少 theme-ui.css 资产包`);
      assert.ok(scripts.includes('/assets/bundle/core.js?v='), `${page} 默认壳层缺少 core.js 资产包`);
      assert.ok(!head.includes('href="/strategy-guide.css"'), `${page} 默认模式不应再单文件加载 strategy-guide.css`);
      assert.ok(!scripts.includes('src="/strategy-guide.js"'), `${page} 默认模式不应再单文件加载 strategy-guide.js`);
    }
    for (const file of themes) {
      const html = htmlShell.renderThemedPage(file);
      assert.ok(html.includes('/assets/bundle/themed-common.css?v='), `${file} 默认壳层缺少 themed-common.css 资产包`);
      assert.ok(html.includes('/assets/bundle/themed-post.js?v='), `${file} 默认壳层缺少 themed-post.js 资产包`);
      assert.ok(!html.includes('href="/strategy-guide.css"'), `${file} 默认模式不应再单文件加载 strategy-guide.css`);
      assert.ok(!html.includes('src="/strategy-guide.js"'), `${file} 默认模式不应再单文件加载 strategy-guide.js`);
      assert.ok(!html.includes('<!-- SHELL:HEAD -->') && !html.includes('<!-- SHELL:SCRIPTS -->'), `${file} 壳层占位符未替换`);
    }
    const prevNoBundle = process.env.NO_ASSET_BUNDLE;
    try {
      process.env.NO_ASSET_BUNDLE = '1';
      for (const page of pages) {
        const head = htmlShell.buildHead(page);
        const scripts = htmlShell.buildScripts(page);
        assert.ok(head.includes('/strategy-guide.css'), `${page} 单文件模式缺少 strategy-guide.css`);
        assert.ok(scripts.includes('/strategy-guide.js'), `${page} 单文件模式缺少 strategy-guide.js`);
        if (scripts.includes('/site-footer.js')) {
          assert.ok(scripts.indexOf('/site-footer.js') < scripts.indexOf('/strategy-guide.js'), `${page} 脚本顺序应为 footer 后加载 guide`);
        }
      }
      for (const file of themes) {
        const html = htmlShell.renderThemedPage(file);
        assert.ok(html.includes('href="/strategy-guide.css"'), `${file} 单文件模式缺少 strategy-guide.css`);
        assert.ok(html.includes('src="/strategy-guide.js"'), `${file} 单文件模式缺少 strategy-guide.js`);
      }
    } finally {
      if (prevNoBundle === undefined) delete process.env.NO_ASSET_BUNDLE;
      else process.env.NO_ASSET_BUNDLE = prevNoBundle;
    }
    const footer = fs.readFileSync(path.join(ROOT, 'public', 'site-footer.js'), 'utf8');
    assert.ok(footer.includes('data-strategy-guide-open'), '页脚缺少策略说明入口');
    assert.ok(footer.includes('aria-controls="strategyGuideModal"'));
    const guide = fs.readFileSync(path.join(ROOT, 'public', 'strategy-guide.js'), 'utf8');
    new Function(guide);
    assert.ok(guide.includes('/api/strategies'));
    assert.ok(guide.includes('data-sg-anchor'));
    assert.ok(guide.includes('strategyGuideModal'));
    const css = fs.readFileSync(path.join(ROOT, 'public', 'strategy-guide.css'), 'utf8');
    assert.ok(css.includes('.sg-modal.is-open'));
    assert.ok(css.includes('prefers-reduced-motion'));
  });

  await test('新增 13 套策略求值与 P0 量化修复回归（基差符号反转 / 同标的VRP / 萨姆规则 / CTA避险反向 / AVGO替代ANT）', () => {
    // 1. P0 基差交易符号方向修复：净多(levNet>0, levPct1y=95%) 绝不触发 crowdedShort；极端净空(levNet=-260K, levPct1y=5%) 必须触发
    const longBasis = strategies.evaluateStrategy('treasury_basis_trade', {
      context: {
        ust10y: { levNet: 120000, levPct1y: 95, oi: 2000000 },
        macro: { dgs10: { latest: 4.1, chg20dBp: 0 }, move: { latest: 85 }, sofrIorbBp: 0 },
      },
    });
    assert.equal(longBasis.ok, true);
    assert.equal(longBasis.metrics.crowdedShort, false, '净多头不可误报为极端净空拥挤');

    const shortStress = strategies.evaluateStrategy('treasury_basis_trade', {
      context: {
        ust10y: { levNet: -260000, levPct1y: 5, shortCrowdPct: 95, oi: 2000000 },
        macro: { dgs10: { latest: 4.45, chg20dBp: 22 }, move: { latest: 122 }, sofrIorbBp: 7 },
      },
    });
    assert.equal(shortStress.ok, true);
    assert.equal(shortStress.metrics.crowdedShort, true);
    assert.equal(shortStress.signal, 'bearish');
    assert.equal(shortStress.metrics.shortCrowdPct, 95);

    // 2. P0 波动率风控：同标的 VRP (VXN - QQQ_RV20) + VVIX >= 110 风险升级
    const volCalm = strategies.evaluateStrategy('vol_regime_verdict', {
      context: {
        snapshot: {
          spot: { '^VIX': { price: 15 }, '^VVIX': { price: 92 }, '^VXN': { price: 20 } },
          equity: { QQQ: { rv20: 19 }, SPY: { rv20: 14 } },
          term: { state: 'contango', ratio3m: 0.88, slope3m6m: 1.5 },
          alerts: [],
        },
      },
    });
    assert.equal(volCalm.ok, true);
    assert.equal(volCalm.metrics.vrpBasis, 'VXN−QQQ_RV20');
    assert.equal(volCalm.metrics.vrpQqq, 1);
    assert.equal(volCalm.metrics.vrpSpy, 1);
    assert.equal(volCalm.signal, 'bullish');

    const volVvixWarn = strategies.evaluateStrategy('vol_regime_verdict', {
      context: {
        snapshot: {
          spot: { '^VIX': { price: 16 }, '^VVIX': { price: 118 }, '^VXN': { price: 20 } },
          equity: { QQQ: { rv20: 19 }, SPY: { rv20: 14 } },
          term: { state: 'contango', ratio3m: 0.9, slope3m6m: 1.2 },
          alerts: [],
        },
      },
    });
    assert.equal(volVvixWarn.ok, true);
    assert.ok(volVvixWarn.metrics.risk >= 1, 'VVIX ≥ 110 应计入风控风险分');

    // 3. P0 CTA 避险资产反向计分：避险资产(ZB/GC/DX)多头但股指(ES/NQ)空头 → 风险对齐应偏空
    const ctaRiskOff = strategies.evaluateStrategy('cta_trend', {
      context: {
        summary: { avgTrendScore: 0.5, equityFlow5d: -0.2, qqqRegime: '共振杀跌' },
        items: [
          { key: 'es', assetClass: '股指', trendScore: -3, effectivePos: -1.0, volWeight: 1.0, breakout20: '向下跌破20日低点' },
          { key: 'nq', assetClass: '股指', trendScore: -3, effectivePos: -1.0, volWeight: 1.0, breakout20: '向下跌破20日低点' },
          { key: 'zb', assetClass: '利率', trendScore: 3, effectivePos: 1.0, volWeight: 1.0, breakout20: '向上突破20日高点' },
          { key: 'gc', assetClass: '商品', trendScore: 3, effectivePos: 1.0, volWeight: 1.0, breakout20: '向上突破20日高点' },
          { key: 'dx', assetClass: '外汇', trendScore: 3, effectivePos: 1.0, volWeight: 1.0, breakout20: '向上突破20日高点' },
        ],
      },
    });
    assert.equal(ctaRiskOff.ok, true);
    assert.equal(ctaRiskOff.signal, 'bearish', '避险资产大涨而股指大跌时 CTA 风险偏好应判偏空');
    assert.ok(ctaRiskOff.metrics.riskAlignedAvgScore < -1);

    // 4. P1 美联储萨姆规则衰退预警覆盖
    const unrateRows = Array.from({ length: 16 }, (_, i) => ({
      d: `2025-${String((i % 12) + 1).padStart(2, '0')}-01`,
      v: i < 13 ? 3.7 : 4.4,
    }));
    const fedRecession = strategies.evaluateStrategy('fed_policy_path', {
      context: { effr: 4.5, spread2yBp: -45, corePceYoy: { latest: 2.1 }, unrate: { latest: 4.4 }, unrateRows },
    });
    assert.equal(fedRecession.ok, true);
    assert.equal(fedRecession.metrics.sahmTriggered, true);
    assert.equal(fedRecession.signal, 'bearish', '萨姆规则触发应转为衰退式降息预警(bearish)');

    // 5. 其余新增策略统一信封冒烟
    const etf4d = strategies.evaluateStrategy('etf_4d_verdict', {
      context: {
        etfs: [
          { code: '513100', premiumPct: 2.0, sgState: 'open', volRatio: 0.8, turnoverYi: 10, chg20dPct: 1 },
          { code: '513300', premiumPct: 1.8, sgState: 'open', volRatio: 0, halted: true, turnoverYi: 0, chg20dPct: 1 },
        ],
        qqq20dPct: 5,
      },
    });
    assert.equal(etf4d.ok, true);
    assert.equal(etf4d.signal, 'bullish');

    const kill5d = strategies.evaluateStrategy('etf_kill5d_prob', {
      context: { code: '513100', name: '国泰纳指', premiumPct: 12, sgState: 'paused', volRatio: 1.5, premHist: [] },
    });
    assert.equal(kill5d.ok, true);

    const bars60 = syntheticBars(65, '2026-09-01').map((b) => ({ d: b.date, c: b.close }));
    const proj = strategies.evaluateStrategy('etf_peers_projection', {
      context: {
        items: [{ code: '513100', name: '国泰纳指', price: bars60[bars60.length - 1].c, core: true, benchmark: '纳斯达克100' }],
        histByCode: { '513100': bars60 },
        computeBacktest: false,
      },
    });
    assert.equal(proj.ok, true);

    const lead = strategies.evaluateStrategy('leading_qqq_4d', {
      context: {
        semi: { cards: [{ key: 'SOXX', trendScore: 3, chg20dPct: 6 }, { key: 'SOXL', chg20dPct: 18 }], rel20d: 2 },
        indicators: [
          { key: 'QQQE_QQQ', chg20dPct: 1.2 },
          { key: 'XLY_XLP', chg20dPct: 1.1 },
          { key: 'IWM', trendScore: 2 },
          { key: 'HYG_LQD', chg20dPct: 0.6 },
          { key: 'HG_GC', chg20dPct: 1.5 },
          { key: 'BTC', trendScore: 2, chg20dPct: 8 },
        ],
        mag7: Array.from({ length: 7 }, () => ({ distMa20Pct: 2, distMa60Pct: 4 })),
        dfii10: { chg20dBp: -5 },
      },
    });
    assert.equal(lead.ok, true);
    assert.equal(lead.signal, 'bullish');

    const cftcOut = strategies.evaluateStrategy('cftc_speculative_pos', {
      context: {
        assetId: 'ust10y',
        rows: [
          { d: '2026-12-14', long: 30000, short: 55000, oi: 100000 },
          { d: '2026-12-21', long: 30000, short: 60000, oi: 100000 },
        ],
      },
    });
    assert.equal(cftcOut.ok, true);
    assert.equal(cftcOut.metrics.netPctOi, -30);

    const instOut = strategies.evaluateStrategy('inst_attitude_4d', {
      context: {
        cot: [{ key: 'nq', name: '纳指', amNet: 50000, amChg1w: 2000, amPct1y: 72, lfNet: 10000, lfChg1w: 6000, oi: 300000, lfPct1y: 65 }],
        factors: [
          { key: 'XLK_XLU', chg20dPct: 2.5 },
          { key: 'SPLV_SPHB', chg20dPct: -1.5 },
          { key: 'HYG_IEF', chg20dPct: 0.8 },
          { key: 'AIQ', trendScore: 2, chg20dPct: 4 },
        ],
      },
    });
    assert.equal(instOut.ok, true);
    assert.equal(instOut.signal, 'bullish');

    const liqOut = strategies.evaluateStrategy('liquidity_lens_rating', {
      context: {
        rows: [
          { key: 'net', change: 80, latestDate: '2026-12-23', hist: [{ d: '2026-11-20', v: 6000 }, { d: '2026-12-23', v: 6085 }] },
          { key: 'walcl', tag: '扩表', hist: [{ d: '2026-11-20', v: 7000 }, { d: '2026-12-23', v: 7050 }] },
          { key: 'wresbal', latest: 3200 },
          { key: 'sofr_iorb', latest: 1, latestDate: '2026-12-23' },
          { key: 'hy_oas', change: -8, latestDate: '2026-12-23' },
          { key: 'dxy', change: -0.8, latestDate: '2026-12-23' },
        ],
      },
    });
    assert.equal(liqOut.ok, true);
    assert.equal(liqOut.signal, 'bullish');

    const bbOut = strategies.evaluateStrategy('treasury_buybacks_4d', {
      context: {
        summary: { last30dB: 14, prev30dB: 10, last30dOps: 6, last90dOps: 15, last90dB: 30, last90dLongB: 14, last90dLongSharePct: 46, avgOfferToMax: 2.1, avgFillPct: 100 },
        macro: { dgs30: { latest: 4.5, d20bp: -14 }, move: { latest: 84 } },
      },
    });
    assert.equal(bbOut.ok, true);
    assert.equal(bbOut.signal, 'bullish');

    const commOut = strategies.evaluateStrategy('commodities_macro_4d', {
      context: {
        items: [
          { key: 'CL', close: 65, chg20dPct: -8, trendScore: -2, rsi14: 35 },
          { key: 'GC', close: 2600, trendScore: -2, rsi14: 45 },
          { key: 'HG', close: 4.5, trendScore: 2 },
        ],
        ratios: [
          { key: 'GC_SI', value: 82, chg20dPct: -3 },
          { key: 'HG_GC', value: 1.7, chg20dPct: 3 },
          { key: 'CRACK_321', value: 24, pctRank: 72 },
        ],
        dxyStat: { close: 102, chg20dPct: -1.4 },
        dfii10Stat: { chg20dBp: -4 },
      },
    });
    assert.equal(commOut.ok, true);
    assert.equal(commOut.signal, 'bullish');

    const lihuoMod = require('../lib/lihuo');
    assert.ok(lihuoMod.LIHUO_ASSETS.some((a) => a.symbol === 'AVGO'), '离火资产应使用公开上市标的 AVGO');
    assert.ok(!lihuoMod.LIHUO_ASSETS.some((a) => a.symbol === 'ANT'), '离火资产不应包含未上市标的 ANT');
    const lhOut = strategies.evaluateStrategy('lihuo_wuxing_verdict', {
      context: { date: '2026-12-26', assets: [{ symbol: 'NVDA', score: 75 }, { symbol: 'AVGO', score: 72 }], qqq20d: 3.5 },
    });
    assert.equal(lhOut.ok, true);
    assert.equal(lhOut.metrics.fireIndex, 74);
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
