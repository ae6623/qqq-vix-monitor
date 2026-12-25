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

test('超级趋势：MA20 ± ATR 波动率通道滞回（上轨 1.5×ATR 过热 / 下轨 1.1×ATR 低吸）', () => {
  const bars = makeCyclicBars(520);
  const closes = bars.map((b) => b.close);
  const ma20 = q3.calcSma(closes, 20);
  const atr = q3.calcAtrWilder(bars, 7);
  const st = q3.runSupertrend(bars);
  assert.ok(st.dir.includes(1) && st.dir.includes(-1), '应同时出现低吸区与过热区');
  assert.ok(!('rawDir' in st) && !('streak' in st), '不再输出旧的原始方向/连续确认字段');
  for (let i = 1; i < bars.length; i++) {
    if (ma20[i] == null || atr[i] == null) continue;
    const upper = ma20[i] + q3.ST_MULTIPLIER * atr[i];
    const lower = ma20[i] - q3.ST_LOWER_MULTIPLIER * atr[i];
    assert.ok(Math.abs(st.finalUpper[i] - upper) < 1e-9);
    assert.ok(Math.abs(st.finalLower[i] - lower) < 1e-9);
    assert.strictEqual(st.line[i], st.dir[i] === 1 ? upper : lower);
    if (st.dir[i] !== st.dir[i - 1]) {
      if (st.dir[i] === -1) assert.ok(bars[i].close >= upper, '过热翻转需收盘 ≥ 上轨');
      else assert.ok(bars[i].close <= lower, '低吸翻转需收盘 ≤ 下轨');
    }
  }
});

test('50-20 均线：正乖离过热（1.026 / 1.028）与负乖离超卖（0.982 / 0.98）阈值', () => {
  const mk = (arr) => arr.map((c, i) => ({ date: `d${i}`, open: c, high: c + 1, low: c - 1, close: c }));
  const base = new Array(60).fill(100);
  assert.strictEqual(q3.runMa5020(mk(base.concat([104]))).sig[60], -1, '≥ MA20×1.026 且 ≥ MA50×1.028 才过热');
  assert.strictEqual(q3.runMa5020(mk(base.concat([102]))).sig[60], 1, '未同时达到双阈值不过热');
  const low = q3.runMa5020(mk(base.concat([104, 96])));
  assert.strictEqual(low.sig[60], -1);
  assert.strictEqual(low.sig[61], 1, '≤ MA20×0.982 或 ≤ MA50×0.98 回到低吸区');
  const notLow = q3.runMa5020(mk(base.concat([104, 99.5])));
  assert.strictEqual(notLow.sig[60], -1);
  assert.strictEqual(notLow.sig[61], -1, '未达到超卖阈值维持过热区');
  const cyclicInd = q3.calcIndicators(makeCyclicBars(520));
  assert.ok(cyclicInd.ma.sig.includes(1) && cyclicInd.ma.sig.includes(-1));
  for (let i = 1; i < cyclicInd.ma.sig.length; i++) {
    const c = cyclicInd.ma.sig[i];
    const prev = cyclicInd.ma.sig[i - 1];
    const m20 = cyclicInd.ma.ma20[i];
    const m50 = cyclicInd.ma.ma50[i];
    if (m20 == null || m50 == null || c === prev) continue;
    const close = cyclicInd.closes[i];
    if (c === -1) assert.ok(close >= m20 * q3.MA_OVERHEAT_SHORT && close >= m50 * q3.MA_OVERHEAT_LONG);
    else assert.ok(close <= m20 * q3.MA_OVERSOLD_SHORT || close <= m50 * q3.MA_OVERSOLD_LONG);
  }
});

test('海龟通道：10 日高 + MA20×1.022 过热减半，5 日低 + MA20×0.988 低吸补满', () => {
  const bars = makeTurtleBars();
  const ind = q3.calcIndicators(bars);
  const run = q3.runTurtle(bars, ind, 0);
  assert.deepStrictEqual(Object.keys(run), ['sig']);
  assert.strictEqual(run.sig[59], 1);
  assert.strictEqual(run.sig[60], -1, '创 10 日新高且 ≥ MA20×1.022 转过热');
  assert.strictEqual(run.sig[61], 1, '创 5 日新低且 ≤ MA20×0.988 转低吸（同日低吸优先）');

  const weakHigh = q3.runTurtle(makeTurtleBars({ close60: 101.5 }), q3.calcIndicators(makeTurtleBars({ close60: 101.5 })), 0);
  assert.strictEqual(weakHigh.sig[60], 1, '仅创 10 日高但未达 MA20×1.022 不过热');
  const weakLow = q3.runTurtle(makeTurtleBars({ close61: 99.6 }), q3.calcIndicators(makeTurtleBars({ close61: 99.6 })), 0);
  assert.strictEqual(weakLow.sig[61], -1, '仅跌破 5 日低但未达 MA20×0.988 不低吸');
});

test('共用仓位门控：过热减半需 MA20≥MA50、盈利 ≥ +2% 且站稳 MA200', () => {
  const reduce = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 110, ma20: 105, ma50: 102, ma200: 100,
  });
  assert.strictEqual(reduce.target, 0.5);
  assert.strictEqual(reduce.action, 'reduce');
  assert.strictEqual(reduce.profitTaken, true);
  assert.match(reduce.reason, /波段高位过热止盈/);
  assert.match(reduce.reason, /\+2%/);

  const bearAlign = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 110, ma20: 100, ma50: 105, ma200: 95,
  });
  assert.strictEqual(bearAlign.target, 1);
  assert.strictEqual(bearAlign.action, 'hold', 'MA20 < MA50 空头反弹初期不提前止盈');

  const lowProfit = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 101.5, ma20: 100, ma50: 99, ma200: 90,
  });
  assert.strictEqual(lowProfit.target, 1);
  assert.strictEqual(lowProfit.action, 'hold', '盈利不足 +2% 不提前止盈');

  const belowGuard = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 110, ma20: 105, ma50: 102, ma200: 112,
  });
  assert.strictEqual(belowGuard.target, 1);
  assert.strictEqual(belowGuard.action, 'hold', '未站稳 MA200 不减半');

  const half = q3.decidePosition('turtle', { exposure: 0.5, cost: 100, profitTaken: true, profitPrice: 110 }, {
    signal: -1, close: 120, ma20: 110, ma50: 105, ma200: 100,
  });
  assert.strictEqual(half.target, 0.5);
  assert.strictEqual(half.action, 'hold');
});

test('共用仓位门控：低吸补满需低于前次止盈价 2% 或 ≤ MA20×0.985，或较成本 ≤ -5%', () => {
  const reentry = q3.decidePosition('ma50_20', { exposure: 0.5, cost: 100, profitTaken: true, profitPrice: 102 }, {
    signal: 1, close: 99.5, ma20: 100, ma200: 90,
  });
  assert.strictEqual(reentry.target, 1);
  assert.strictEqual(reentry.action, 'add');
  assert.strictEqual(reentry.profitTaken, false);
  assert.match(reentry.reason, /低于前次止盈价 2%/);

  const blocked = q3.decidePosition('ma50_20', { exposure: 0.5, cost: 100, profitTaken: true, profitPrice: 101 }, {
    signal: 1, close: 100, ma20: 100, ma200: 90,
  });
  assert.strictEqual(blocked.target, 0.5);
  assert.strictEqual(blocked.action, 'hold', '未回踩 2% 且未超卖不追高');

  const deep = q3.decidePosition('supertrend', { exposure: 0.5, cost: 100, profitTaken: true, profitPrice: 90 }, {
    signal: 1, close: 98, ma20: 100, ma200: 90,
  });
  assert.strictEqual(deep.target, 1);
  assert.strictEqual(deep.action, 'add', '≤ MA20×0.985 超卖可补满');
  assert.match(deep.reason, /超卖回踩确认/);

  const cover = q3.decidePosition('turtle', { exposure: 0.5, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 94, ma20: 105, ma200: 120,
  });
  assert.strictEqual(cover.target, 1);
  assert.strictEqual(cover.action, 'add', '较持仓成本 ≤ -5% 补至满仓');
  assert.match(cover.reason, /-5%/);

  const lowZoneCover = q3.decidePosition('supertrend', { exposure: 0.5, cost: 100, profitTaken: true, profitPrice: 90 }, {
    signal: 1, close: 94, ma20: 90, ma50: 85, ma200: 90,
  });
  assert.strictEqual(lowZoneCover.target, 1);
  assert.strictEqual(lowZoneCover.action, 'add', '低吸区未达回踩/深度超卖时成本回撤 ≤ -5% 仍补满');
  assert.match(lowZoneCover.reason, /成本回撤/);

  const neverZero = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false, profitPrice: null }, {
    signal: -1, close: 200, ma20: 180, ma200: 100,
  });
  assert.strictEqual(neverZero.target, 0.5, '永不清仓，最低仅减至 50%');
});

test('徽标与仓位联动：按信号区域与实际仓位生成，不再出现 100% 配减半徽标', () => {
  assert.strictEqual(q3.badgeFor(1, 1), '低吸区·满仓100%');
  assert.strictEqual(q3.badgeFor(1, 0.5), '低吸区·半仓50%');
  assert.strictEqual(q3.badgeFor(-1, 1), '过热区·满仓持有');
  assert.strictEqual(q3.badgeFor(-1, 0.5), '过热区·减半50%');
});

test('下一交易日触发价闭合：超趋双轨 / 均线解析阈值 / 海龟通道与 MA20 偏离', () => {
  const stTrig = { upperPrice: 110, lowerPrice: 90, zone: 'low' };
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 111), { flip: true, zone: 'high' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 105), { flip: false, zone: 'low' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', stTrig, 90), { flip: false, zone: 'low' });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', { ...stTrig, zone: 'high' }, 89), { flip: true, zone: 'low' });

  const bars = makeCyclicBars(520);
  const ind = q3.calcIndicators(bars);
  let downIdx = -1;
  let upIdx = -1;
  for (let i = 80; i < bars.length; i++) {
    if (downIdx < 0 && ind.ma.sig[i] === -1) downIdx = i;
    if (i > 80 && upIdx < 0 && ind.ma.sig[i] === 1 && ind.ma.sig[i - 1] === 1) upIdx = i;
  }
  assert.ok(downIdx > 0 && upIdx > 0);
  const runNext = (idx, nextClose) => {
    const sub = bars.slice(0, idx + 1);
    const subInd = q3.calcIndicators(sub);
    const nextBars = sub.concat([{ date: 'next', open: nextClose, high: nextClose + 1, low: nextClose - 1, close: nextClose }]);
    return { trig: q3.computeNextTriggers('ma50_20', sub, subInd, null), sig: q3.runMa5020(nextBars).sig[sub.length] };
  };
  const down = runNext(downIdx, 0);
  assert.strictEqual(runNext(downIdx, down.trig.longPrice - 0.02).sig, 1, '跌破 longPrice 次日应转低吸区');
  assert.strictEqual(runNext(downIdx, down.trig.longPrice + 0.02).sig, -1, '未跌破 longPrice 维持过热区');
  const up = runNext(upIdx, 0);
  assert.strictEqual(runNext(upIdx, up.trig.shortPrice + 0.02).sig, -1, '突破 shortPrice 次日应转过热区');
  assert.strictEqual(runNext(upIdx, up.trig.shortPrice - 0.02).sig, 1, '未突破 shortPrice 维持低吸区');
  assert.strictEqual(down.trig.ma20, q3.r2(ind.ma.ma20[downIdx]));
  assert.strictEqual(down.trig.ma50, q3.r2(ind.ma.ma50[downIdx]));

  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 99), { lowBuy: true, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 110), { lowBuy: false, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 100, shortPrice: 120 }, 121), { lowBuy: false, highTrim: true });

  const tb = makeTurtleBars();
  const tInd = q3.calcIndicators(tb);
  const tSim = q3.simulateStrategy('turtle', tb, tInd);
  const tTrig = q3.computeNextTriggers('turtle', tb, tInd, tSim);
  assert.ok(Number.isFinite(tTrig.breakoutPrice) && Number.isFinite(tTrig.exitPrice));
  assert.ok(Number.isFinite(tTrig.maOverheatPrice) && Number.isFinite(tTrig.maOversoldPrice));
  assert.strictEqual(tTrig.shortPrice, Math.max(tTrig.breakoutPrice, tTrig.maOverheatPrice));
  assert.strictEqual(tTrig.longPrice, Math.min(tTrig.exitPrice, tTrig.maOversoldPrice));
  assert.ok(!('stopPrice' in tTrig) && !('nextCheckDate' in tTrig));

  const tuTrig = { breakoutPrice: 110, exitPrice: 95, maOverheatPrice: 105, maOversoldPrice: 98 };
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 111), { lowBuy: false, highTrim: true });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 109), { lowBuy: false, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 94), { lowBuy: true, highTrim: false });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', tuTrig, 96), { lowBuy: false, highTrim: false });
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
    assert.ok(s.positionPct === 50 || s.positionPct === 100, '仓位只允许 50% / 100%');
    assert.ok(s.zone === 'low' || s.zone === 'high');
    assert.strictEqual(typeof s.profitTaken, 'boolean');
    assert.strictEqual(s.badge, q3.badgeFor(s.signal === 'long' ? 1 : -1, s.exposure));
    assert.ok(s.rules && typeof s.rules.formula === 'string' && s.rules.formula.length > 10);
    assert.ok(Array.isArray(s.rules.checks) && s.rules.checks.length >= 5);
    assert.ok(s.rules.checks.every((c) => typeof c.label === 'string' && c.label.length > 0 && typeof c.pass === 'boolean'));
  }
  const stRules = snap.latest.strategies.supertrend.rules;
  assert.ok(stRules.checks.some((c) => /上轨/.test(c.label)) && stRules.checks.some((c) => /下轨/.test(c.label)));
  assert.match(stRules.formula, /1\.1×ATR/);
  assert.match(stRules.formula, /MA20 ≥ MA50/);
  assert.ok(stRules.checks.some((c) => /MA20 ≥ MA50/.test(c.label)));
  const maRules = snap.latest.strategies.ma50_20.rules;
  assert.ok(maRules.checks.some((c) => /1\.026/.test(c.label)) && maRules.checks.some((c) => /1\.028/.test(c.label)));
  assert.ok(maRules.checks.some((c) => /0\.982/.test(c.label)) && maRules.checks.some((c) => /0\.98/.test(c.label)));
  const tuRules = snap.latest.strategies.turtle.rules;
  assert.ok(tuRules.checks.some((c) => /前 10 日高/.test(c.label)) && tuRules.checks.some((c) => /前 5 日低/.test(c.label)));
  assert.ok(!tuRules.checks.some((c) => /周度检查日|ATR 止损/.test(c.label)));
  assert.match(tuRules.formula, /无周度检查与 ATR 止损/);
  for (const k of ['supertrend', 'ma50_20', 'turtle']) {
    assert.ok(snap.latest.strategies[k].rules.checks.some((c) => /过热减半门控/.test(c.label)));
    assert.ok(snap.latest.strategies[k].rules.checks.some((c) => /低吸补仓门控/.test(c.label)));
  }

  assert.strictEqual(snap.params.supertrend.multiplier, 1.5);
  assert.strictEqual(snap.params.supertrend.lowerMultiplier, 1.1);
  assert.ok(!('confirmDays' in snap.params.supertrend));
  assert.strictEqual(snap.params.ma.overheatShort, 1.026);
  assert.strictEqual(snap.params.ma.overheatLong, 1.028);
  assert.strictEqual(snap.params.ma.oversoldShort, 0.982);
  assert.strictEqual(snap.params.ma.oversoldLong, 0.98);
  assert.strictEqual(snap.params.turtle.overheatMa20, 1.022);
  assert.strictEqual(snap.params.turtle.oversoldMa20, 0.988);
  assert.deepStrictEqual(snap.params.profitGate, { minProfitPct: 0.02, ma200Guard: 1, reentryDiscount: 0.98, deepOversoldMul: 0.985 });
  assert.ok(!('takeProfitMul' in snap.params) && !('takeProfitMul' in snap.positionPlan));

  const sf = snap.positionPlan.sharedFormula;
  assert.match(sf, /永不清仓/);
  assert.match(sf, /\+2%/);
  assert.match(sf, /MA200×1/);
  assert.match(sf, /2%|MA20×0\.985/);
  assert.match(sf, /-5%/);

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
  assert.ok(exp.every((v) => v === 100 || v === 50));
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

test('状态定调：MA200 上方多头 / 下方右侧反弹修复 / 弱势防守区三态（新波段口径）', () => {
  const bull = q3.buildRegime({ close: 700, ma200: 680, ma50: 690, ma20: 685, supertrend: 688, longCount: 3 });
  assert.strictEqual(bull.key, 'bull');
  assert.strictEqual(bull.tone, 'up');
  assert.strictEqual(bull.label, 'MA200 上方 · 多头趋势');
  assert.match(bull.summary, /MA200（\$680）×1/);
  assert.match(bull.summary, /盈利 ≥ \+2%/);
  assert.match(bull.summary, /MA20 ≥ MA50/);
  assert.strictEqual(bull.confirmLevel, 680);

  const rebound = q3.buildRegime({ close: 650, ma200: 680, ma50: 640, ma20: 630, supertrend: 645, longCount: 1 });
  assert.strictEqual(rebound.key, 'rebound');
  assert.strictEqual(rebound.tone, 'warn');
  assert.strictEqual(rebound.label, 'MA200 下方 · 右侧反弹修复');
  assert.match(rebound.summary, /反弹修复而非趋势反转/);
  assert.match(rebound.summary, /站稳 MA200（\$680）确认反转/);
  assert.match(rebound.summary, /低位超卖可按波段补满/);
  assert.match(rebound.summary, /MA20 ≥ MA50/);

  const defense = q3.buildRegime({ close: 610, ma200: 680, ma50: 640, ma20: 630, supertrend: 645, longCount: 0 });
  assert.strictEqual(defense.key, 'defense');
  assert.strictEqual(defense.tone, 'down');
  assert.strictEqual(defense.label, 'MA200 下方 · 弱势防守区');
  assert.match(defense.summary, /永不清仓（50%–100% 滚动做 T）/);
  assert.match(defense.summary, /MA20（\$630）企稳/);
  assert.match(defense.summary, /盈利 ≥ \+2%/);
  assert.match(defense.summary, /MA20 ≥ MA50/);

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
      assert.ok(s.targetPos === 50 || s.targetPos === 100);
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
      supertrend: { annualized: 0.00195, maxDrawdown: -0.50199, calmar: 0.0039, beatYears: 0, hash: '1cb6890bc23b381fb9c3bedcb0bb54baf233dfcfcee86345e1328f86270010a8' },
      ma50_20: { annualized: 0.00195, maxDrawdown: -0.50199, calmar: 0.0039, beatYears: 0, hash: '1cb6890bc23b381fb9c3bedcb0bb54baf233dfcfcee86345e1328f86270010a8' },
      turtle: { annualized: 0.00195, maxDrawdown: -0.50199, calmar: 0.0039, beatYears: 0, hash: '1cb6890bc23b381fb9c3bedcb0bb54baf233dfcfcee86345e1328f86270010a8' },
      buyHold: { annualized: 0.00195, maxDrawdown: -0.50199, calmar: 0.0039, beatYears: null, hash: '1cb6890bc23b381fb9c3bedcb0bb54baf233dfcfcee86345e1328f86270010a8' },
    },
    cycle: {
      supertrend: { annualized: 0.06396, maxDrawdown: -0.19669, calmar: 0.3252, beatYears: 0, hash: 'c4a7ca4f7641a6f47121fe46886a8cc376c73020acef2bd8b913e73563ccf6cc' },
      ma50_20: { annualized: 0.07477, maxDrawdown: -0.1978, calmar: 0.378, beatYears: 0, hash: '5003bc6fcd69cfd8b1790ade80649b1376d43b7692d98ac61771cf76b05af23b' },
      turtle: { annualized: 0.15487, maxDrawdown: -0.20787, calmar: 0.745, beatYears: 0, hash: '910fd1e6ba5fd5facf46263aa70d88f576fe5ccf08bee26407c4e8745463514a' },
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
