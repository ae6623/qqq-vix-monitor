'use strict';

/* 离线单测：QQQ 三大稳健策略引擎（防抖确认 / MA200 铁律 / 成本纪律 / 海龟周频与止损 / 触发价闭合） */
const assert = require('assert');
const q3 = require('../lib/qqq-top3-strategy');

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

function makeWeekdayBars(n) {
  const bars = [];
  let d = new Date(Date.UTC(2023, 0, 2));
  let i = 0;
  while (bars.length < n) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      const close = i === 249 ? 50 : 100 + (i % 3) * 0.2;
      bars.push({
        date: d.toISOString().slice(0, 10),
        open: close - 0.2,
        high: i === 249 ? 55 : close + 1,
        low: i === 249 ? 48 : close - 1,
        close,
      });
      i += 1;
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return bars;
}

test('超级趋势：原始方向连续 3 日才确认翻转，不足 3 日保持旧向', () => {
  const raw = [1, -1, -1, -1, 1, 1, 1];
  const out = q3.confirmSupertrend(raw, 3);
  assert.deepStrictEqual(out.dir, [1, 1, 1, -1, -1, -1, 1]);
  assert.strictEqual(out.streak[2], 3);
  assert.strictEqual(out.streak[3], 3);
});

test('超级趋势：少于 3 日的单日/两日假突破不翻转', () => {
  const out = q3.confirmSupertrend([1, -1, -1, 1, -1, 1, 1, 1], 3);
  assert.deepStrictEqual(out.dir, [1, 1, 1, 1, 1, 1, 1, 1]);
});

test('MA200 铁律：看空但收盘在 MA200 上方坚决不卖', () => {
  const d = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false }, {
    signal: -1, newBullish: false, close: 105, ma200: 100,
  });
  assert.strictEqual(d.target, 1);
  assert.strictEqual(d.action, 'hold');
  assert.match(d.reason, /坚决不卖/);
});

test('MA200 铁律：看空且收盘跌破 MA200 才减至半仓 50%', () => {
  const d = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false }, {
    signal: -1, newBullish: false, close: 99, ma200: 100,
  });
  assert.strictEqual(d.target, 0.5);
  assert.strictEqual(d.action, 'reduce');
  assert.match(d.reason, /减至半仓/);
});

test('成本纪律：较成本 +20% 止盈减半并锁定 profitTaken', () => {
  const d = q3.decidePosition('supertrend', { exposure: 1, cost: 100, profitTaken: false }, {
    signal: 1, newBullish: false, close: 120, ma200: 90,
  });
  assert.strictEqual(d.target, 0.5);
  assert.strictEqual(d.action, 'reduce');
  assert.strictEqual(d.profitTaken, true);
  assert.match(d.reason, /\+20%/);
});

test('成本纪律：较成本 -5% 补至满仓；50-20 止盈后需等新看多信号', () => {
  const add = q3.decidePosition('turtle', { exposure: 0.5, cost: 100, profitTaken: false }, {
    signal: -1, newBullish: false, close: 95, ma200: 90,
  });
  assert.strictEqual(add.target, 1);
  assert.strictEqual(add.action, 'add');
  assert.match(add.reason, /-5%/);

  const blocked = q3.decidePosition('ma50_20', { exposure: 0.5, cost: 100, profitTaken: true }, {
    signal: -1, newBullish: false, close: 95, ma200: 90,
  });
  assert.strictEqual(blocked.target, 0.5);
  assert.strictEqual(blocked.action, 'hold');
  assert.match(blocked.reason, /等待下一次新看多信号/);
});

test('海龟周频检查：识别每周最后交易日，周五收盘才确认本周检查点', () => {
  const bars = [
    { date: '2024-01-01' }, { date: '2024-01-02' }, { date: '2024-01-03' },
    { date: '2024-01-04' }, { date: '2024-01-05' }, { date: '2024-01-08' },
  ];
  const flags = q3.weekCheckFlags(bars);
  assert.deepStrictEqual(flags, [false, false, false, false, true, false]);
  assert.strictEqual(q3.nextWeeklyCheckDate('2024-01-05'), '2024-01-12');
  assert.strictEqual(q3.nextWeeklyCheckDate('2024-01-08'), '2024-01-12');
});

test('海龟：仅在周五周检查点响应突破/5 日低/2ATR 止损并触发减半', () => {
  const bars = makeWeekdayBars(260);
  const flags = q3.weekCheckFlags(bars);
  assert.strictEqual(flags[249], true);
  assert.strictEqual(flags[248], false);
  const ind = q3.calcIndicators(bars);
  const sim = q3.simulateStrategy('turtle', bars, ind);
  for (let i = 1; i < bars.length; i++) {
    if (sim.signalArr[i] !== sim.signalArr[i - 1]) assert.strictEqual(flags[i], true, `信号变化点 ${bars[i].date} 必须是周检查日`);
  }
  const crash = sim.actions.find((a) => a.date === bars[249].date);
  assert.ok(crash, '周五跌破 5 日低/止损且低于 MA200 应减仓');
  assert.strictEqual(crash.action, 'reduce');
  assert.strictEqual(crash.exposureAfter, 0.5);
});

test('下一交易日触发价闭合：超趋翻转 / 均线多空阈值 / 海龟突破与止损', () => {
  const stLong = q3.checkNextTrigger('supertrend', { rawDir: 'long', flipPrice: 100 }, 99);
  assert.deepStrictEqual(stLong, { rawDir: -1 });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', { rawDir: 'long', flipPrice: 100 }, 101), { rawDir: 1 });
  assert.deepStrictEqual(q3.checkNextTrigger('supertrend', { rawDir: 'short', flipPrice: 100 }, 101), { rawDir: 1 });

  const ma = q3.checkNextTrigger('ma50_20', { longPrice: 105, shortPrice: 95 }, 106);
  assert.deepStrictEqual(ma, { newBullish: true, bearish: false });
  assert.deepStrictEqual(q3.checkNextTrigger('ma50_20', { longPrice: 105, shortPrice: 95 }, 94), { newBullish: false, bearish: true });

  assert.deepStrictEqual(q3.checkNextTrigger('turtle', { breakoutPrice: 110, exitPrice: 95, stopPrice: 90 }, 111), { longBreak: true, shortBreak: false });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', { breakoutPrice: 110, exitPrice: 95, stopPrice: 90 }, 94), { longBreak: false, shortBreak: true });
  assert.deepStrictEqual(q3.checkNextTrigger('turtle', { breakoutPrice: 110, exitPrice: 95, stopPrice: 90 }, 89), { longBreak: false, shortBreak: true });
});

test('快照结构：三策略状态、MA200 防线、下一触发价与图表序列完整', () => {
  const bars = makeWeekdayBars(260);
  const snap = q3.buildSnapshot({ bars, source: 'test', errors: [] });
  assert.strictEqual(snap.ok, true);
  assert.strictEqual(snap.source, 'test');
  assert.strictEqual(snap.latest.date, bars[259].date);
  assert.ok(snap.latest.ma200 > 0);
  for (const k of ['supertrend', 'ma50_20', 'turtle']) {
    const s = snap.latest.strategies[k];
    assert.ok(s && s.badge && s.nextTrigger && s.positionPct != null);
    assert.ok(s.rules && typeof s.rules.formula === 'string' && s.rules.formula.length > 10);
    assert.ok(Array.isArray(s.rules.checks) && s.rules.checks.length >= 4);
    assert.ok(s.rules.checks.every((c) => typeof c.label === 'string' && c.label.length > 0 && typeof c.pass === 'boolean'));
  }
  assert.ok(snap.latest.strategies.supertrend.rules.checks.some((c) => /连续/.test(c.label)));
  assert.ok(snap.latest.strategies.turtle.rules.checks.some((c) => /周度检查日/.test(c.label)));
  assert.ok(typeof snap.positionPlan.sharedFormula === 'string' && /MA200/.test(snap.positionPlan.sharedFormula));
  assert.ok(Number.isFinite(snap.latest.strategies.supertrend.nextTrigger.flipPrice));
  assert.ok(Number.isFinite(snap.latest.strategies.ma50_20.nextTrigger.longPrice));
  assert.ok(Number.isFinite(snap.latest.strategies.ma50_20.nextTrigger.shortPrice));
  assert.ok(Number.isFinite(snap.latest.strategies.turtle.nextTrigger.breakoutPrice));
  assert.ok(Number.isFinite(snap.latest.strategies.turtle.nextTrigger.stopPrice));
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

console.log(`\nQQQ top3 strategy tests: ${passed}/${passed + failures.length} passed`);
if (failures.length) {
  console.error(failures.map((f) => `${f.name}: ${f.error.stack}`).join('\n'));
  process.exit(1);
}
