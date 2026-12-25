'use strict';

/* 离线单测：QQQ 三大稳健策略左侧波段引擎（过热/低吸通道、共用止盈门控、触发价闭合、信号归属与合并、回归锁） */
const assert = require('assert');
const crypto = require('crypto');
const q3 = require('../lib/qqq-top3-strategy');
const q3ui = require('../public/qqq-top3-strategy');

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}: ${e.message}`);
  }
}

function makeCyclicBars(n) {
  const bars = [];
  const d = new Date(Date.UTC(2022, 0, 3));
  let i = 0;
  while (bars.length < n) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      const close = 100 + Math.sin(i / 18) * 8 + Math.sin(i / 55) * 14 + (i / 400) * 30;
      bars.push({
        date: d.toISOString().slice(0, 10),
        open: close - 0.2,
        high: close + 1 + (i % 5) * 0.1,
        low: close - 1 - (i % 3) * 0.1,
        close,
      });
      i += 1;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return bars;
}

function makeTurtleBars(overrides) {
  const ov = overrides || {};
  const bars = [];
  const d = new Date(Date.UTC(2023, 0, 2));
  let i = 0;
  while (bars.length < 70) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      let close = 100;
      let high = 101;
      let low = 99;
      if (i === 60) { close = 106; high = 107; low = 105; }
      if (i === 61) { close = 90; high = 91; low = 89; }
      if (ov.close60 != null && i === 60) { close = ov.close60; high = close + 1; low = close - 1; }
      if (ov.close61 != null && i === 61) { close = ov.close61; high = close + 1; low = close - 1; }
      bars.push({ date: d.toISOString().slice(0, 10), open: close, high, low, close });
      i += 1;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return bars;
}

test('最近已完成美股交易日：收盘前回退、收盘后取当日、周末回退周五', () => {
  assert.strictEqual(q3.latestCompletedUsTradingDate(new Date('2026-12-23T20:00:00Z')), '2026-12-22');
  assert.strictEqual(q3.latestCompletedUsTradingDate(new Date('2026-12-23T22:00:00Z')), '2026-12-23');
  assert.strictEqual(q3.latestCompletedUsTradingDate(new Date('2026-12-20T15:00:00Z')), '2026-12-18');
  assert.strictEqual(q3.latestCompletedUsTradingDate(new Date('2026-12-19T15:00:00Z')), '2026-12-18');
  assert.strictEqual(q3.latestCompletedUsTradingDate(new Date('2026-12-21T13:00:00Z')), '2026-12-18');
});

test('超级趋势：BOLL + RSI 拐头四档波段通道（上轨 MA20+1.8σ / 下轨 MA20-1.5σ）', () => {
  const bars = makeCyclicBars(520);
  const closes = bars.map((b) => b.close);
  const ma20 = q3.calcSma(closes, 20);
  const std20 = q3.calcStd(closes, ma20, 20);
  const st = q3.runSupertrend(bars);
  assert.ok(st.dir.includes(1) && st.dir.includes(-1), '应同时出现低吸与过热波段状态');
  assert.ok(st.trigger.includes(1) && st.trigger.includes(-1), '应同时出现见顶与见底拐点触发');
  for (let i = 20; i < bars.length; i++) {
    if (ma20[i] == null || std20[i] == null) continue;
    const upper = ma20[i] + q3.ST_MULTIPLIER * std20[i];
    const lower = ma20[i] - q3.ST_LOWER_MULTIPLIER * std20[i];
    assert.ok(Math.abs(st.finalUpper[i] - upper) < 1e-9);
    assert.ok(Math.abs(st.finalLower[i] - lower) < 1e-9);
    assert.strictEqual(st.line[i], st.dir[i] === 1 ? upper : lower);
  }
});

test('50-20 均线：KDJ 超买死叉减仓与超卖金叉加仓拐点', () => {
  const cyclicInd = q3.calcIndicators(makeCyclicBars(520));
  assert.ok(Array.isArray(cyclicInd.ma.stochK) && Array.isArray(cyclicInd.ma.stochD));
  assert.ok(Array.isArray(cyclicInd.ma.trigger));
  assert.ok(cyclicInd.ma.sig.includes(1), '应输出有效波段状态');
});

test('海龟通道：20 日极值分位 Pos20 + RSI + 前 2 日高低点反转', () => {
  const bars = makeCyclicBars(520);
  const ind = q3.calcIndicators(bars);
  const run = q3.runTurtle(bars, ind, 0);
  assert.ok(Array.isArray(run.sig) && Array.isArray(run.trigger) && Array.isArray(run.pos20));
  assert.ok(run.pos20.some((v) => v != null && v >= 0 && v <= 1));
});

test('共用四档阶梯仓位门控：40% / 60% / 80% / 100% 永不清仓，步进 ±20%', () => {
  const reduce = q3.decidePosition('supertrend', { exposure: 0.8, cost: 100, profitTaken: false, canSell: true, canBuy: true }, {
    signal: -1, trigger: -1, close: 110, ma20: 105, ma50: 102, ma200: 100,
  });
  assert.strictEqual(reduce.target, 0.6);
  assert.strictEqual(reduce.action, 'reduce');
  assert.match(reduce.reason, /80% → 60%/);

  const belowMa20NoSell = q3.decidePosition('supertrend', { exposure: 0.8, cost: 100, profitTaken: false, canSell: true, canBuy: true }, {
    signal: -1, trigger: -1, close: 100, ma20: 105, ma50: 102, ma200: 95,
  });
  assert.strictEqual(belowMa20NoSell.target, 0.8);
  assert.strictEqual(belowMa20NoSell.action, 'hold', '低于 MA20 不在高位减仓');

  const floorGuard = q3.decidePosition('turtle', { exposure: 0.4, cost: 100, profitTaken: true, canSell: true, canBuy: true }, {
    signal: -1, trigger: -1, close: 120, ma20: 110, ma50: 105, ma200: 100,
  });
  assert.strictEqual(floorGuard.target, 0.4);
  assert.strictEqual(floorGuard.action, 'hold', '底仓 40% 永不清仓');
});

test('共用四档阶梯仓位门控：低位拐头加仓 20% 并在 100% 封顶，冷却期拦截连买/连卖', () => {
  const add = q3.decidePosition('ma50_20', { exposure: 0.6, cost: 100, profitTaken: true, canSell: true, canBuy: true }, {
    signal: 1, trigger: 1, close: 99, ma20: 100, ma200: 90,
  });
  assert.strictEqual(add.target, 0.8);
  assert.strictEqual(add.action, 'add');
  assert.match(add.reason, /60% → 80%/);

  const cdBlocked = q3.decidePosition('ma50_20', { exposure: 0.6, cost: 100, profitTaken: true, canSell: true, canBuy: false }, {
    signal: 1, trigger: 1, close: 99, ma20: 100, ma200: 90,
  });
  assert.strictEqual(cdBlocked.target, 0.6);
  assert.strictEqual(cdBlocked.action, 'hold', '冷却期内不连续加仓');

  const ceilGuard = q3.decidePosition('supertrend', { exposure: 1.0, cost: 100, profitTaken: false, canSell: true, canBuy: true }, {
    signal: 1, trigger: 1, close: 95, ma20: 100, ma200: 90,
  });
  assert.strictEqual(ceilGuard.target, 1.0);
  assert.strictEqual(ceilGuard.action, 'hold', '满仓 100% 不再超配');
});

test('徽标与仓位联动：按信号区域与四档阶梯仓位生成', () => {
  assert.strictEqual(q3.badgeFor(1, 1), '低吸区·满仓100%');
  assert.strictEqual(q3.badgeFor(1, 0.6), '低吸区·阶梯60%');
  assert.strictEqual(q3.badgeFor(-1, 0.8), '过热区·阶梯80%');
  assert.strictEqual(q3.badgeFor(-1, 0.4), '过热区·底仓40%');
});

test('下一交易日触发价闭合：超趋双轨 / 均线解析阈值 / 海龟通道与 MA20 偏离', () => {
  const stTrig = { upperPrice: 110, lowerPrice: 90, zone: 'low' };
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 111), { flip: true, zone: 'high' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 105), { flip: false, zone: 'low' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 90), { flip: false, zone: 'low' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', { ...stTrig, zone: 'high' }, 89), { flip: true, zone: 'low' });

  const bars = makeCyclicBars(520);
  const ind = q3.calcIndicators(bars);
  const maTrig = q3.computeNextTriggers('ma50_20', bars, ind, null);
  assert.ok(Number.isFinite(maTrig.longPrice) && Number.isFinite(maTrig.shortPrice));
  assert.strictEqual(maTrig.ma20, q3.r2(ind.ma.ma20[bars.length - 1]));
  assert.strictEqual(maTrig.ma50, q3.r2(ind.ma.ma50[bars.length - 1]));

  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 99), { lowBuy: true, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 110), { lowBuy: false, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 121), { lowBuy: false, highTrim: true });

  const tb = makeTurtleBars();
  const tInd = q3.calcIndicators(tb);
  const tSim = q3.simulateStrategy('turtle', tb, tInd);
  const tTrig = q3.computeNextTriggers('turtle', tb, tInd, tSim);
  assert.strictEqual(tTrig.triggerMode, 'pos20_prev2');
  assert.ok(Number.isFinite(tTrig.breakoutPrice) && Number.isFinite(tTrig.exitPrice));
  assert.ok(Number.isFinite(tTrig.maOverheatPrice) && Number.isFinite(tTrig.maOversoldPrice));
  assert.strictEqual(tTrig.shortPrice, tTrig.exitPrice);
  assert.strictEqual(tTrig.longPrice, tTrig.breakoutPrice);
  assert.ok(!('stopPrice' in tTrig) && !('nextCheckDate' in tTrig));

  const tuTrig = { triggerMode: 'pos20_prev2', breakoutPrice: 97, exitPrice: 108, maOverheatPrice: 100, maOversoldPrice: 101, atTopActive: true, atBotActive: true };
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 107), { lowBuy: false, highTrim: true });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 109), { lowBuy: false, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 98), { lowBuy: true, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', { ...tuTrig, atTopActive: false, atBotActive: false }, 107), { lowBuy: false, highTrim: false });
});

test('快照结构：三策略波段状态、门控规则、触发价与图表序列完整', () => {
  const bars = makeCyclicBars(520);
  const snap = q3.buildSnapshot({ bars, source: 'test', errors: [] });
  assert.strictEqual(snap.ok, true);
  assert.strictEqual(snap.source, 'test');
  assert.strictEqual(snap.latest.date, bars[bars.length - 1].date);
  assert.ok(snap.latest.ma200 > 0);
  for (const k of ['supertrend', 'ma50_20', 'turtle']) {
    const s = snap.latest.strategies[k];
    assert.ok(s && s.badge && s.nextTrigger && s.positionPct != null);
    assert.ok([40, 60, 80, 100].includes(s.positionPct), '仓位只允许四档 40/60/80/100%');
    assert.ok(s.zone === 'low' || s.zone === 'high');
    assert.strictEqual(typeof s.profitTaken, 'boolean');
    assert.strictEqual(s.badge, q3.badgeFor(s.signal === 'long' ? 1 : -1, s.exposure));
    assert.ok(s.rules && typeof s.rules.formula === 'string' && s.rules.formula.length > 10);
    assert.ok(Array.isArray(s.rules.checks) && s.rules.checks.length >= 4);
    assert.ok(s.rules.checks.every((c) => typeof c.label === 'string' && c.label.length > 0 && typeof c.pass === 'boolean'));
  }
  const stRules = snap.latest.strategies.supertrend.rules;
  assert.ok(stRules.checks.some((c) => /布林轨道/.test(c.label)) && stRules.checks.some((c) => /RSI/.test(c.label)));
  assert.match(stRules.formula, /BOLL\+RSI/);
  const maRules = snap.latest.strategies.ma50_20.rules;
  assert.ok(maRules.checks.some((c) => /Stochastic/.test(c.label)) && maRules.checks.some((c) => /RSI/.test(c.label)));
  const tuRules = snap.latest.strategies.turtle.rules;
  assert.ok(tuRules.checks.some((c) => /Pos20/.test(c.label)) && tuRules.checks.some((c) => /前 2 日高低点/.test(c.label)));
  for (const k of ['supertrend', 'ma50_20', 'turtle']) {
    assert.ok(snap.latest.strategies[k].rules.checks.some((c) => /高位减仓门控/.test(c.label)));
    assert.ok(snap.latest.strategies[k].rules.checks.some((c) => /低位加仓门控/.test(c.label)));
  }

  assert.strictEqual(snap.params.supertrend.multiplier, 1.8);
  assert.strictEqual(snap.params.supertrend.lowerMultiplier, 1.5);
  assert.ok(!('confirmDays' in snap.params.supertrend));

  const sf = snap.positionPlan.sharedFormula;
  assert.match(sf, /永不清仓/);
  assert.match(sf, /40% \/ 60% \/ 80% \/ 100%/);
  assert.match(sf, /MA20/);

  assert.strictEqual(snap.chart.levels.ma20, snap.latest.ma20);
  assert.strictEqual(snap.chart.levels.ma50, snap.latest.ma50);
  assert.ok(!('turtleStop' in snap.chart.levels));
  const stTrig = snap.latest.strategies.supertrend.nextTrigger;
  const maTrig = snap.latest.strategies.ma50_20.nextTrigger;
  const tuTrig = snap.latest.strategies.turtle.nextTrigger;
  assert.ok(Number.isFinite(stTrig.upperPrice) && Number.isFinite(stTrig.lowerPrice) && Number.isFinite(stTrig.flipPrice));
  assert.ok(stTrig.zone === 'low' || stTrig.zone === 'high');
  assert.ok(Number.isFinite(maTrig.longPrice) && Number.isFinite(maTrig.shortPrice));
  assert.ok(Number.isFinite(tuTrig.breakoutPrice) && Number.isFinite(tuTrig.exitPrice));
  assert.ok(Number.isFinite(tuTrig.longPrice) && Number.isFinite(tuTrig.shortPrice));
  assert.ok(!('stopPrice' in tuTrig) && !('entryPrice' in snap.latest.strategies.turtle));
  assert.ok(snap.chart.window2y.dates.length > 0);
  const exp = snap.chart.window2y.states.supertrend.exposure;
  assert.ok(exp.every((v) => v === 40 || v === 60 || v === 80 || v === 100));
  const st = snap.backtest.strategies.supertrend.stats;
  assert.deepStrictEqual(Object.keys(st).sort(), ['annualized', 'beatYears', 'calmar', 'maxDrawdown']);
  assert.strictEqual(snap.backtest.sample, 'weekly');
});

test('统计与数据清洗：回撤/年化字段、无效行丢弃与主源优先合并', () => {
  const stats = q3.computeStats(['2024-01-02', '2024-01-03'], [1, 1.1], [1, 1.05]);
  assert.ok(stats.annualized > 0);
  assert.strictEqual(stats.maxDrawdown, 0);
  assert.strictEqual(stats.beatYears, 1);
  assert.strictEqual(q3.maxDrawdown([1, 1.2, 0.9, 1.0]), -0.25);

  const rows = q3._internal.sanitizeRows([
    { date: '2025-01-02', open: 0, high: 0, low: 0, close: 100 },
    { date: 'bad', close: 1 },
    { date: '2025-01-03', open: 101, high: 102, low: 99, close: 101.5 },
  ], '2025-01-03');
  assert.strictEqual(rows.length, 2);
  assert.deepStrictEqual(rows[0], { date: '2025-01-02', open: 100, high: 100, low: 100, close: 100 });
  const merged = q3._internal.mergeRows(
    [{ date: '2025-01-03', open: 1, high: 1, low: 1, close: 111 }],
    [{ date: '2025-01-02', open: 1, high: 1, low: 1, close: 100 }, { date: '2025-01-03', open: 1, high: 1, low: 1, close: 101 }],
  );
  assert.strictEqual(merged[1].close, 111);
});

test('状态定调：MA200 上方多头 / 下方右侧反弹修复 / 弱势防守区三态（v8 四档波段口径）', () => {
  const bull = q3.buildRegime({ close: 700, ma200: 680, ma50: 690, ma20: 685, supertrend: 688, longCount: 3 });
  assert.strictEqual(bull.key, 'bull');
  assert.strictEqual(bull.tone, 'up');
  assert.strictEqual(bull.label, 'MA200 上方 · 多头趋势');
  assert.match(bull.summary, /MA200（\$680）上方/);
  assert.match(bull.summary, /40%–100%/);
  assert.match(bull.summary, /MA20（\$685）/);
  assert.match(bull.summary, /MA20×1\.01/);
  assert.strictEqual(bull.confirmLevel, 680);

  const rebound = q3.buildRegime({ close: 650, ma200: 680, ma50: 640, ma20: 630, supertrend: 645, longCount: 1 });
  assert.strictEqual(rebound.key, 'rebound');
  assert.strictEqual(rebound.tone, 'warn');
  assert.strictEqual(rebound.label, 'MA200 下方 · 右侧反弹修复');
  assert.match(rebound.summary, /反弹修复而非趋势反转/);
  assert.match(rebound.summary, /站稳 MA200（\$680）确认反转/);
  assert.match(rebound.summary, /40%–100%/);
  assert.match(rebound.summary, /MA20（\$630）/);

  const defense = q3.buildRegime({ close: 610, ma200: 680, ma50: 640, ma20: 630, supertrend: 645, longCount: 0 });
  assert.strictEqual(defense.key, 'defense');
  assert.strictEqual(defense.tone, 'down');
  assert.strictEqual(defense.label, 'MA200 下方 · 弱势防守区');
  assert.match(defense.summary, /永不清仓（40%–100% 滚动做 T）/);
  assert.match(defense.summary, /MA20（\$630）/);
  assert.match(defense.summary, /同向冷却 10 日/);

  const reboundByMa50 = q3.buildRegime({ close: 650, ma200: 680, ma50: 645, ma20: 630, supertrend: 700, longCount: 0 });
  assert.strictEqual(reboundByMa50.key, 'rebound');
  const reboundBySt = q3.buildRegime({ close: 650, ma200: 680, ma50: 700, ma20: 630, supertrend: 648, longCount: 0 });
  assert.strictEqual(reboundBySt.key, 'rebound');
});

test('信号归属：图表信号带策略简称、buy/sell、目标仓位与 MA200 位置', () => {
  const bars = makeCyclicBars(520);
  const snap = q3.buildSnapshot({ bars, source: 'test', errors: [] });
  const w = snap.chart.window2y;
  let seen = 0;
  for (const k of ['supertrend', 'ma50_20', 'turtle']) {
    for (const s of w.signals[k]) {
      seen += 1;
      assert.ok(s.action === 'buy' || s.action === 'sell');
      assert.strictEqual(s.strategyKey, k);
      assert.strictEqual(s.strategyShort, { supertrend: '超趋', ma50_20: '均线', turtle: '海龟' }[k]);
      assert.ok([40, 60, 80, 100].includes(s.targetPos));
      assert.strictEqual(typeof s.belowMa200, 'boolean');
      const idx = s.i;
      const expectedBelow = w.close[idx] < w.ma200[idx];
      assert.strictEqual(s.belowMa200, expectedBelow);
    }
  }
  assert.ok(seen > 0, '应至少产生一个历史信号');
  assert.ok(snap.regime && snap.regime.key && snap.regime.label);
});

test('旧缓存归一化：补齐 regime、信号归属与 belowMa200，不改回测字段', () => {
  const old = {
    latest: { close: 650, ma20: 630, ma50: 640, ma200: 680, strategies: { supertrend: { signal: 'long' } } },
    chart: {
      window2y: {
        close: [700, 650],
        ma200: [680, 680],
        supertrend: [690, 645],
        signals: {
          supertrend: [{ i: 0, date: '2026-12-14', action: 'reduce', price: 650, positionPct: 50 }],
          ma50_20: [{ i: 1, date: '2026-12-15', action: 'add', price: 660, positionPct: 100 }],
          turtle: [],
        },
      },
    },
  };
  const out = q3.normalizeSnapshotPayload(old);
  assert.strictEqual(out.regime.key, 'rebound');
  const stSig = out.chart.window2y.signals.supertrend[0];
  assert.strictEqual(stSig.action, 'sell');
  assert.strictEqual(stSig.strategyKey, 'supertrend');
  assert.strictEqual(stSig.strategyShort, '超趋');
  assert.strictEqual(stSig.targetPos, 50);
  assert.strictEqual(stSig.belowMa200, false);
  const maSig = out.chart.window2y.signals.ma50_20[0];
  assert.strictEqual(maSig.action, 'buy');
  assert.strictEqual(maSig.strategyShort, '均线');
  assert.strictEqual(maSig.belowMa200, true);
});

test('前端信号合并与标签：单策略 / 2/3 共振 / 3/3 全共振，反向不混并', () => {
  const sigs = {
    supertrend: [
      { i: 5, date: '2026-12-14', price: 631.8, action: 'sell', strategyKey: 'supertrend', strategyShort: '超趋' },
      { i: 8, date: '2026-12-21', price: 677.99, action: 'buy', strategyKey: 'supertrend', strategyShort: '超趋' },
    ],
    ma50_20: [
      { i: 6, date: '2026-11-05', price: 647.05, action: 'reduce', strategyKey: 'ma50_20', strategyShort: '均线' },
    ],
    turtle: [
      { i: 6, date: '2026-11-05', price: 647.05, action: 'reduce', strategyKey: 'turtle', strategyShort: '海龟' },
      { i: 7, date: '2026-12-18', price: 677.9, action: 'sell', strategyKey: 'turtle', strategyShort: '海龟' },
      { i: 8, date: '2026-12-21', price: 677.99, action: 'buy', strategyKey: 'turtle', strategyShort: '海龟' },
    ],
  };
  const groups = q3ui.groupSignals(sigs, { vStart: 0, vEnd: 20 });
  assert.strictEqual(groups.length, 4);
  const single = groups.find((g) => g.key === '2026-12-14|sell');
  assert.deepStrictEqual(single.strategies, ['supertrend']);
  assert.strictEqual(q3ui.signalGroupLabel(single), '超趋▼ $631.80');
  const pair = groups.find((g) => g.key === '2026-11-05|sell');
  assert.deepStrictEqual(pair.strategies, ['ma50_20', 'turtle']);
  assert.strictEqual(q3ui.signalGroupLabel(pair), '2/3共振▼ $647.05');
  const resonance2 = groups.find((g) => g.key === '2026-12-21|buy');
  assert.deepStrictEqual(resonance2.strategies, ['supertrend', 'turtle']);
  assert.strictEqual(q3ui.signalGroupLabel(resonance2), '2/3共振▲ $677.99');

  const singleGroup = q3ui.groupSignals({
    supertrend: [], ma50_20: [],
    turtle: [{ i: 1, date: '2026-12-18', price: 631.8, action: 'sell', strategyKey: 'turtle', strategyShort: '海龟' }],
  }, { vStart: 0, vEnd: 5 })[0];
  assert.strictEqual(q3ui.signalGroupLabel(singleGroup), '海龟▼ $631.80');

  const all3 = q3ui.groupSignals({
    supertrend: [{ i: 2, date: '2026-12-24', price: 677.9, action: 'buy', strategyKey: 'supertrend', strategyShort: '超趋' }],
    ma50_20: [{ i: 2, date: '2026-12-24', price: 677.9, action: 'add', strategyKey: 'ma50_20', strategyShort: '均线' }],
    turtle: [{ i: 2, date: '2026-12-24', price: 677.9, action: 'buy', strategyKey: 'turtle', strategyShort: '海龟' }],
  }, { vStart: 0, vEnd: 5 })[0];
  assert.strictEqual(q3ui.signalGroupLabel(all3), '3/3全共振▲ $677.90');

  const opposite = q3ui.groupSignals({
    supertrend: [], ma50_20: [],
    turtle: [
      { i: 3, date: '2026-12-24', price: 677.9, action: 'sell', strategyKey: 'turtle', strategyShort: '海龟' },
      { i: 3, date: '2026-12-24', price: 677.9, action: 'buy', strategyKey: 'turtle', strategyShort: '海龟' },
    ],
  }, { vStart: 0, vEnd: 5 });
  assert.strictEqual(opposite.length, 2);
  assert.deepStrictEqual(opposite.map((g) => g.action).sort(), ['buy', 'sell']);

  const sliced = q3ui.groupSignals(sigs, { vStart: 7, vEnd: 8 });
  assert.strictEqual(sliced.every((g) => g.i >= 7 && g.i <= 8), true);
});

test('前端标签防重叠：水平间距 < 58px 逐级错位 14/28px 并加引线，加仓向上减仓向下', () => {
  const laid = q3ui.layoutSignalLabels([
    { x: 100, baseY: 200, action: 'buy', text: 'A' },
    { x: 120, baseY: 200, action: 'buy', text: 'B' },
    { x: 140, baseY: 200, action: 'buy', text: 'C' },
    { x: 250, baseY: 200, action: 'buy', text: 'D' },
  ], { threshold: 58, step: 14, lineH: 14 });
  const byText = Object.fromEntries(laid.map((l) => [l.text, l]));
  assert.strictEqual(byText.A.offset, 0);
  assert.strictEqual(byText.A.leader, false);
  assert.strictEqual(byText.B.offset, -14);
  assert.strictEqual(byText.B.leader, true);
  assert.strictEqual(byText.C.offset, -28);
  assert.strictEqual(byText.C.leader, true);
  assert.strictEqual(byText.D.offset, 0);
  assert.strictEqual(byText.D.leader, false);

  const sells = q3ui.layoutSignalLabels([
    { x: 300, baseY: 120, action: 'sell', text: 'S1' },
    { x: 320, baseY: 120, action: 'sell', text: 'S2' },
  ], { threshold: 58, step: 14, lineH: 14 });
  assert.strictEqual(sells.find((l) => l.text === 'S2').offset, 14);
  assert.strictEqual(sells.find((l) => l.text === 'S2').leader, true);

  const boundary = q3ui.layoutSignalLabels([
    { x: 10, baseY: 20, action: 'buy', text: 'T1' },
    { x: 20, baseY: 20, action: 'buy', text: 'T2' },
  ], { threshold: 58, step: 14, lineH: 14, minY: 0, maxY: 200 });
  assert.strictEqual(boundary.find((l) => l.text === 'T1').y, 20);
  assert.ok(boundary.find((l) => l.text === 'T2').y !== 20);
});

test('前端标签防重叠：按实际宽高错位，2/3 共振长标签与邻近单策略标签不压盖', () => {
  const laid = q3ui.layoutSignalLabels([
    { x: 100, baseY: 200, action: 'buy', text: '超趋▲ $722.51', fontSize: 10, width: 75, height: 15 },
    { x: 162, baseY: 199, action: 'buy', text: '均线▲ $723.28', fontSize: 10, width: 75, height: 15 },
    { x: 300, baseY: 180, action: 'buy', text: '超趋▲ $672.16', fontSize: 10, width: 75, height: 15 },
    { x: 328, baseY: 166, action: 'buy', text: '2/3共振▲ $677.99', fontSize: 10.5, width: 97, height: 15.5 },
  ], { threshold: 58, step: 18, lineH: 17 });
  const byText = Object.fromEntries(laid.map((l) => [l.text, l]));
  assert.strictEqual(byText['超趋▲ $722.51'].offset, 0);
  assert.strictEqual(byText['均线▲ $723.28'].offset, -18);
  assert.strictEqual(byText['均线▲ $723.28'].leader, true);
  assert.strictEqual(byText['超趋▲ $672.16'].offset, 0);
  assert.strictEqual(byText['2/3共振▲ $677.99'].offset, -18);
  assert.strictEqual(byText['2/3共振▲ $677.99'].leader, true);
  const boxes = laid.map((l) => ({
    l: l.x - l.width / 2, r: l.x + l.width / 2, t: l.y - l.height / 2, b: l.y + l.height / 2,
  }));
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const overlap = Math.min(a.r, b.r) - Math.max(a.l, b.l) > 0 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 0;
      assert.strictEqual(overlap, false, '标签矩形不应相交');
    }
  }
});

test('三策略回测回归锁（左侧波段引擎基线）：flat 260 / cycle 520 周频 nav/drawdown 哈希与统计值 100% 不变', () => {
  function makeBars(n, mode) {
    const bars = [];
    const d = new Date(Date.UTC(2022, 0, 3));
    let i = 0;
    while (bars.length < n) {
      const dow = d.getUTCDay();
      if (dow >= 1 && dow <= 5) {
        let close;
        if (mode === 'flat') close = i === 249 ? 50 : 100 + (i % 3) * 0.2;
        else close = 100 + Math.sin(i / 18) * 8 + Math.sin(i / 55) * 14 + (i / 400) * 30;
        bars.push({
          date: d.toISOString().slice(0, 10),
          open: close - 0.2,
          high: close + 1 + (i % 5) * 0.1,
          low: close - 1 - (i % 3) * 0.1,
          close,
        });
        i += 1;
      }
      d.setUTCDate(d.getUTCDate() + 1);
    }
    return bars;
  }
  const hashOf = (st) => crypto.createHash('sha256')
    .update(JSON.stringify({ nav: st.nav, dd: st.drawdown })).digest('hex');
  const baseline = {
    flat: {
      supertrend: { annualized: 0.00156, maxDrawdown: -0.40187, calmar: 0.0039, beatYears: 0, hash: '47fada9264214abd9f0e022813897a0459175757a64755ffe40529b4508ff4f7' },
      ma50_20: { annualized: 0.00156, maxDrawdown: -0.40187, calmar: 0.0039, beatYears: 0, hash: '47fada9264214abd9f0e022813897a0459175757a64755ffe40529b4508ff4f7' },
      turtle: { annualized: 0.00156, maxDrawdown: -0.40187, calmar: 0.0039, beatYears: 0, hash: '47fada9264214abd9f0e022813897a0459175757a64755ffe40529b4508ff4f7' },
      buyHold: { annualized: 0.00195, maxDrawdown: -0.50199, calmar: 0.0039, beatYears: null, hash: '1cb6890bc23b381fb9c3bedcb0bb54baf233dfcfcee86345e1328f86270010a8' },
    },
    cycle: {
      supertrend: { annualized: 0.19278, maxDrawdown: -0.12491, calmar: 1.5434, beatYears: 2, hash: 'f32f7d46cfdcf2f3f2b0d49aefc9f4c6a468fba3c915368389a791ca3c0bffb9' },
      ma50_20: { annualized: 0.12569, maxDrawdown: -0.17356, calmar: 0.7242, beatYears: 0, hash: 'b968397b7cba9bbacf061b08c3c4420b1b3d0e12eed286b84ae02e830a5f33af' },
      turtle: { annualized: 0.12569, maxDrawdown: -0.17356, calmar: 0.7242, beatYears: 0, hash: 'b968397b7cba9bbacf061b08c3c4420b1b3d0e12eed286b84ae02e830a5f33af' },
      buyHold: { annualized: 0.15487, maxDrawdown: -0.20787, calmar: 0.745, beatYears: null, hash: '910fd1e6ba5fd5facf46263aa70d88f576fe5ccf08bee26407c4e8745463514a' },
    },
  };
  for (const [mode, n] of [['flat', 260], ['cycle', 520]]) {
    const snap = q3.buildSnapshot({ bars: makeBars(n, mode), source: 'test', errors: [] });
    for (const k of ['supertrend', 'ma50_20', 'turtle']) {
      const st = snap.backtest.strategies[k];
      const base = baseline[mode][k];
      assert.deepStrictEqual(st.stats, {
        annualized: base.annualized,
        maxDrawdown: base.maxDrawdown,
        calmar: base.calmar,
        beatYears: base.beatYears,
      }, `${mode}/${k} 统计值不得变化`);
      assert.strictEqual(hashOf(st), base.hash, `${mode}/${k} nav/drawdown 哈希不得变化`);
    }
    const bh = snap.backtest.buyHold;
    const bhBase = baseline[mode].buyHold;
    assert.deepStrictEqual(bh.stats, {
      annualized: bhBase.annualized,
      maxDrawdown: bhBase.maxDrawdown,
      calmar: bhBase.calmar,
      beatYears: bhBase.beatYears,
    }, `${mode}/buyHold 统计值不得变化`);
    assert.strictEqual(hashOf(bh), bhBase.hash, `${mode}/buyHold nav/drawdown 哈希不得变化`);
  }
});

console.log(`\nQQQ top3 strategy tests: ${passed}/${passed + failures.length} passed`);
if (failures.length) {
  console.error(failures.map((f) => `${f.name}: ${f.error.stack}`).join('\n'));
  process.exit(1);
}
