'use strict';

/**
 * 策略与风控 · 多策略回测与实盘加减仓引擎离线单测
 * 运行：node scripts/test-strategy-lab.js
 */

const assert = require('node:assert/strict');
const cfg = require('../lib/strategy-lab.config');
const lab = require('../lib/strategy-lab');

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n      ') : e}`);
  }
}
const near = (a, b, eps, msg) => assert.ok(Number.isFinite(a) && Math.abs(a - b) <= eps, `${msg || ''} expected ${b} ± ${eps}, got ${a}`);

function mkDates(count, start) {
  const out = [];
  const d = new Date(`${start || '2010-01-04'}T00:00:00Z`);
  while (out.length < count) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function mkBars(count) {
  const dates = mkDates(count, '2010-01-04');
  const bars = [];
  let px = 100;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 17) * 0.012 + Math.sin(i / 53) * 0.006 + Math.cos(i / 7) * 0.004;
    const drift = i < 1500 ? 0.00055 : 0.0002;
    px = Math.max(5, px * (1 + drift + wave));
    bars.push({ date: dates[i], close: Math.round(px * 100) / 100, adjClose: Math.round(px * 98) / 100 });
  }
  return bars;
}

test('24 套策略配置完整（11 组 · 规则/参数摘要非空）', () => {
  assert.equal(cfg.STRATEGIES.length, 24);
  assert.equal(cfg.GROUPS.length, 11);
  const ids = new Set(cfg.STRATEGIES.map((s) => s.id));
  assert.equal(ids.size, 24);
  for (const id of ['R1', 'R2', 'LL1', 'LL2', 'L1', 'L2', 'OL1', 'OL2', 'O1', 'O2', 'F01A', 'F01B', 'F02A', 'F02B', 'F02C', 'F03A', 'F03B', 'F03C', 'F04A', 'F04B', 'F04C', 'F05A', 'F05B', 'F06A']) {
    assert.ok(ids.has(id), `缺少 ${id}`);
  }
  for (const s of cfg.STRATEGIES) {
    assert.ok(cfg.GROUPS.some((g) => g.id === s.group), `${s.id} 分组无效`);
    assert.ok(Array.isArray(s.rules) && s.rules.length >= 2, `${s.id} rules 不完整`);
    assert.ok(s.paramsSummary && s.paramsSummary.length > 0, `${s.id} paramsSummary 为空`);
    assert.equal(typeof s.allowShort, 'boolean', `${s.id} allowShort 缺失`);
  }
  const longOnly = cfg.STRATEGIES.filter((s) => s.leveraged && !s.allowShort);
  assert.deepEqual(longOnly.map((s) => s.id), ['LL1', 'LL2', 'OL1', 'OL2']);
  for (const s of longOnly) {
    assert.equal(s.params.minLev, 0, `${s.id} minLev 应为 0`);
    assert.ok(s.group === 'rec_lev_long' || s.group === 'watch_lev_long', `${s.id} 分组错误`);
    assert.ok(s.rules.some((r) => /仅做多不做空/.test(r)), `${s.id} 规则缺少仅做多不做空`);
    assert.ok(!s.rules.some((r) => /允许做空|反手做空/.test(r)), `${s.id} 规则仍含做空`);
    assert.ok(/仅做多/.test(s.paramsSummary), `${s.id} 参数摘要缺少仅做多`);
  }
  for (const id of ['L1', 'L2', 'O1', 'O2']) {
    const s = cfg.STRATEGIES.find((x) => x.id === id);
    assert.equal(s.allowShort, true, `${id} allowShort 应为 true`);
  }
});

test('LL1/LL2/OL1/OL2 全历史仓位恒 >= 0 且不超过 maxLev（不反手做空）', () => {
  const bars = mkBars(4200);
  const closes = bars.map((b) => b.close);
  const dates = bars.map((b) => b.date);
  const ind = lab.computeIndicators(closes);
  const longOnly = cfg.STRATEGIES.filter((s) => s.leveraged && !s.allowShort);
  assert.equal(longOnly.length, 4);
  for (const def of longOnly) {
    const sim = lab.simulate(def, closes, dates, ind);
    assert.equal(sim.w.length, closes.length, `${def.id} 权重长度异常`);
    for (let i = 0; i < sim.w.length; i++) {
      assert.ok(Number.isFinite(sim.w[i]), `${def.id} w[${i}] 非数字`);
      assert.ok(sim.w[i] >= 0, `${def.id} w[${i}]=${sim.w[i]} 出现负仓位`);
      assert.ok(sim.w[i] <= def.params.maxLev + 1e-9, `${def.id} w[${i}]=${sim.w[i]} 超过 ${def.params.maxLev}`);
    }
    assert.ok(sim.w.some((x) => x > 0), `${def.id} 全历史从未做多`);
  }
  const bear = { id: 'LL', kind: 'rsi_mr', leveraged: true, allowShort: false, params: { period: 9, buy: 35, sell: 70, allowShort: false, minLev: 0, maxLev: 2, bullGuardMa: 200, freq: 'daily' } };
  const indOf = (rsi, close, vol) => ({ rsi9: { values: [rsi] }, sma200: [close], vol20: [vol] });
  near(lab.simulate(bear, [80], ['2026-12-23'], indOf(70, 90, 0.2)).w[0], 0, 1e-9, '卖出条件平仓到 0%，不反手做空');
  near(lab.simulate(bear, [80], ['2026-12-23'], indOf(20, 90, 0.2)).w[0], 1.1, 1e-9, '低波动做多缩放 22/20=1.1 倍');
  near(lab.simulate(bear, [100], ['2026-12-23'], indOf(20, 90, 0.2)).w[0], 1.1, 1e-9, '做多仓位与大盘 MA200 位置无关（不做空保护不限制做多）');
  near(lab.simulate(bear, [100], ['2026-12-23'], indOf(20, 90, 0.11)).w[0], 2, 1e-9, '低波动做多上限 2 倍');
});

test('Wilder RSI(9) 值域 0~100，RSI(1) 涨=100 / 跌=0', () => {
  const closes = mkBars(120).map((b) => b.close);
  const ind = lab.computeIndicators(closes);
  for (const p of [1, 9, 14]) {
    const vals = ind[`rsi${p}`].values.filter((v) => v != null);
    assert.ok(vals.length > 50, `RSI${p} 样本不足`);
    for (const v of vals) assert.ok(v >= 0 && v <= 100, `RSI${p}=${v} 越界`);
  }
  const r1 = ind.rsi1.values;
  for (let i = 1; i < closes.length; i++) {
    if (closes[i] > closes[i - 1]) near(r1[i], 100, 1e-9, `rsi1 上涨 i=${i}`);
    else if (closes[i] < closes[i - 1]) near(r1[i], 0, 1e-9, `rsi1 下跌 i=${i}`);
  }
});

test('solveRsiTriggerPrice 反解触发价：回代 RSI(9) 误差 < 0.05', () => {
  const closes = mkBars(200).map((b) => b.close);
  const ind = lab.computeIndicators(closes);
  const n = closes.length;
  const last = ind.rsi9;
  for (const target of [30, 35, 70]) {
    const px = lab.solveRsiTriggerPrice(closes[n - 1], last.avgG[n - 1], last.avgL[n - 1], 9, target);
    assert.ok(px != null && px > 0, `target=${target} 反解失败`);
    const next = closes.concat(px);
    const ind2 = lab.computeIndicators(next);
    near(ind2.rsi9.values[n], target, 0.05, `RSI9 target=${target} 回代`);
  }
});

test('solveMaCrossPrice 反解触发价：回代 MA 差 < 0.02', () => {
  const closes = mkBars(160).map((b) => b.close);
  const i = closes.length - 1;
  const px = lab.solveMaCrossPrice(closes, i, 5, 40);
  assert.ok(px != null && px > 0);
  const ind = lab.computeIndicators(closes.concat(px));
  near(ind.sma5[i + 1], ind.sma40[i + 1], 0.02, 'MA5/MA40 交点');
});

test('solveMacdCrossPrice 反解触发价：回代 MACD hist ≈ 0', () => {
  const closes = mkBars(200).map((b) => b.close);
  const ind = lab.computeIndicators(closes);
  const i = closes.length - 1;
  const md = ind.macd8_26;
  const px = lab.solveMacdCrossPrice(md, i, 8, 26, 9);
  assert.ok(px != null && px > 0);
  const md2 = lab.computeIndicators(closes.concat(px)).macd8_26;
  near(md2.hist[i + 1], 0, 0.01, 'MACD hist 过零');
});

test('isWeekDecision 周频闸门：周五/周内最后交易日为决策日，周中冻结', () => {
  const dates = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-28'];
  assert.equal(lab.isWeekDecision(dates, 0), false); // Mon
  assert.equal(lab.isWeekDecision(dates, 1), false); // Tue
  assert.equal(lab.isWeekDecision(dates, 2), false); // Wed
  assert.equal(lab.isWeekDecision(dates, 3), false); // Thu
  assert.equal(lab.isWeekDecision(dates, 4), true);  // Fri
  assert.equal(lab.isWeekDecision(dates, 5), false); // next Mon
  assert.equal(lab.isWeekDecision(['2026-12-23', '2026-12-24', '2026-12-28'], 1), true); // 节前最后交易日
});

test('无前视：修改未来收盘价不影响此前仓位，收益只由 t 日仓位 × t→t+1 收益构成', () => {
  const closes = [100, 101, 103, 102, 105, 110, 108, 112, 115, 120];
  const dates = mkDates(closes.length);
  const ind = lab.computeIndicators(closes);
  const def = { id: 'T', kind: 'ma_cross', params: { fast: 2, slow: 3, freq: 'daily' } };
  const a = lab.simulate(def, closes, dates, ind);
  const altered = closes.slice();
  altered[9] = 60;
  const b = lab.simulate(def, altered, dates, lab.computeIndicators(altered));
  for (let i = 0; i < closes.length - 1; i++) {
    assert.equal(a.w[i], b.w[i], `w[${i}] 不应受未来价影响`);
  }
  const adj = [100, 110, 121];
  const w = [1, 0, 1];
  const stats = lab.computeStats(adj, ['2010-12-31', '2011-01-03', '2011-01-04'], w, { applyCosts: false });
  near(stats.cumReturnPct, 10, 0.11, '2011 起首日仅 w[1] 生效'); // w[1]=0 -> 只有 2010 基线不产生收益
  const stats2 = lab.computeStats([100, 100, 110], ['2010-12-31', '2011-01-03', '2011-01-04'], [9, 1, 0], { applyCosts: false });
  near(stats2.cumReturnPct, 10, 0.11, 'w[0] 不计入 2011 收益');
  // 开启真实摩擦成本（双边 5bp + 4.5% 融资成本）时，高换手/高杠杆应严格低于零成本收益，且输出 Sharpe/Calmar/换手率
  const statsWithCost = lab.computeStats([100, 100, 110], ['2010-12-31', '2011-01-03', '2011-01-04'], [9, 1, 0], { applyCosts: true });
  assert.ok(statsWithCost.cumReturnPct < stats2.cumReturnPct, '扣减换手与融资成本后收益应严格低于零成本');
  assert.ok(Number.isFinite(statsWithCost.annualTurnover) && statsWithCost.annualTurnover > 0, '应输出年化换手率');
  assert.ok('sharpe' in statsWithCost && 'calmar' in statsWithCost && 'cagrPct' in statsWithCost, '应输出 Sharpe/Calmar/CAGR');
});

test('MA200 多头保护：baseFloor 仅在大盘位于 MA200 上方生效；杠杆策略在 MA200 上方禁止做空 + 波动率目标仓位', () => {
  const date = ['2026-12-23'];
  const indOf = (rsi, close, vol) => ({
    rsi9: { values: [rsi] },
    sma200: [close],
    vol20: [vol],
  });
  const r1 = { id: 'R1', kind: 'rsi_mr', params: { period: 9, buy: 35, sell: 70, baseFloor: 1, bullGuardMa: 200, freq: 'daily' } };
  near(lab.simulate(r1, [100], date, indOf(70, 90, 0.2)).w[0], 1, 1e-9, 'R1 上方卖出信号被底仓 100% 覆盖');
  near(lab.simulate(r1, [80], date, indOf(70, 90, 0.2)).w[0], 0, 1e-9, 'R1 跌破 MA200 不享受底仓');
  const lev = { id: 'L', kind: 'rsi_mr', leveraged: true, params: { period: 9, buy: 35, sell: 70, allowShort: true, minLev: -1, maxLev: 2, bullGuardMa: 200, freq: 'daily' } };
  near(lab.simulate(lev, [100], date, indOf(70, 90, 0.2)).w[0], 0, 1e-9, '杠杆上方禁止做空');
  near(lab.simulate(lev, [80], date, indOf(70, 90, 0.2)).w[0], -1, 1e-6, '杠杆下方允许做空（-1 倍）');
  near(lab.simulate(lev, [100], date, indOf(35, 90, 0.11)).w[0], 2, 1e-9, '低波动目标仓位上限 2 倍');
  near(lab.simulate(lev, [100], date, indOf(35, 90, 0.44)).w[0], 0.5, 1e-9, '高波动目标仓位 22/44=0.5 倍');
});

test('动作汇总 consensus：无杠杆/杠杆/杠杆做多分别取均值，临界按距离排序，verdictByScope 三口径齐全', () => {
  const strategies = [
    { id: 'R1', name: 'R1', group: 'rec_nolev', leveraged: false, allowShort: false, qqq: { live: { posPct: 100, prevPosPct: 100, action: '不动', zone: 'HOLD_LONG', zoneLabel: '', triggerHint: '', triggerPrice: 100, distPct: 3 } } },
    { id: 'R2', name: 'R2', group: 'rec_nolev', leveraged: false, allowShort: false, qqq: { live: { posPct: 50, prevPosPct: 50, action: '不动', zone: 'NEAR_BUY', zoneLabel: '', triggerHint: '', triggerPrice: 98, distPct: 2 } } },
    { id: 'LL1', name: 'LL1', group: 'rec_lev_long', leveraged: true, allowShort: false, qqq: { live: { posPct: 100, prevPosPct: 100, action: '不动', zone: 'HOLD_LONG', zoneLabel: '', triggerHint: '', triggerPrice: 100, distPct: 5 } } },
    { id: 'OL1', name: 'OL1', group: 'watch_lev_long', leveraged: true, allowShort: false, qqq: { live: { posPct: 0, prevPosPct: 0, action: '不动', zone: 'NEAR_BUY', zoneLabel: '', triggerHint: '', triggerPrice: 97, distPct: 0.5 } } },
    { id: 'L1', name: 'L1', group: 'rec_lev', leveraged: true, allowShort: true, qqq: { live: { posPct: -50, prevPosPct: 0, action: '做空', zone: 'SELL', zoneLabel: '', triggerHint: '', triggerPrice: 99, distPct: 1 } } },
    { id: 'O2', name: 'O2', group: 'watch_lev', leveraged: true, allowShort: true, qqq: { live: { posPct: 0, prevPosPct: 0, action: '不动', zone: 'NEAR_BUY', zoneLabel: '', triggerHint: '', triggerPrice: 97, distPct: 0.25 } } },
  ];
  const s = lab.buildActionSummary(strategies, 'qqq', { aboveMa200: false });
  assert.equal(s.symbol, 'QQQ');
  assert.equal(s.noLevConsensusPct, 75);
  assert.equal(s.levConsensusPct, 13);
  assert.equal(s.levLongConsensusPct, 50);
  assert.ok(s.levLongConsensusPct >= 0);
  assert.equal(s.buyNow.length, 0);
  assert.equal(s.sellNow.length, 1);
  assert.equal(s.sellNow[0].id, 'L1');
  assert.equal(s.sellNow[0].allowShort, true);
  assert.deepEqual(s.nearBuy.map((x) => x.id), ['O2', 'OL1', 'R2']);
  assert.equal(s.nearBuy.find((x) => x.id === 'OL1').allowShort, false);
  assert.ok(/跌破 MA200/.test(s.verdictText));
  assert.ok(/L1/.test(s.verdictText));
  for (const k of ['nolev', 'lev_long', 'all']) {
    assert.ok(s.verdictByScope && typeof s.verdictByScope[k] === 'string' && s.verdictByScope[k].length > 0, `verdictByScope.${k} 缺失`);
  }
  assert.ok(/无杠杆策略共识仓位 75%/.test(s.verdictByScope.nolev));
  assert.ok(/维持现有仓位/.test(s.verdictByScope.nolev));
  assert.ok(/杠杆做多（不做空）策略共识仓位 50%/.test(s.verdictByScope.lev_long));
  assert.ok(/维持现有仓位/.test(s.verdictByScope.lev_long));
  assert.ok(/L1/.test(s.verdictByScope.all));
  assert.equal(s.verdictByScope.all, s.verdictText);
});

test('buildLive 区间分类与触发价/规则清单（构造触发场景）', () => {
  const bars = mkBars(4200);
  const n = bars.length;
  bars[n - 1].close = bars[n - 1].close * 0.86;
  bars[n - 1].adjClose = bars[n - 1].close * 0.98;
  const out = lab.analyzeSymbol('qqq', bars);
  const ids = Object.keys(out.results);
  assert.equal(ids.length, 24);
  const zones = new Set(['BUY', 'SELL', 'NEAR_BUY', 'NEAR_SELL', 'HOLD_LONG', 'HOLD_SHORT', 'FLAT']);
  for (const id of ids) {
    const r = out.results[id];
    for (const k of ['beatYears', 'totalYears', 'cumReturnPct', 'maxDrawdownPct', 'trainReturnPct', 'oosReturnPct', 'oosExcessPct', 'oosPassed']) {
      assert.ok(r[k] != null && (Number.isFinite(r[k]) || typeof r[k] === 'boolean'), `${id} ${k}=${r[k]}`);
    }
    assert.ok(zones.has(r.live.zone), `${id} 非法 zone=${r.live.zone}`);
    assert.ok(Number.isFinite(r.live.posPct), `${id} posPct 非数字`);
    assert.ok(Array.isArray(r.live.ruleChecks) && r.live.ruleChecks.length >= 2, `${id} ruleChecks 缺失`);
    const def = cfg.STRATEGIES.find((s) => s.id === id);
    for (const c of r.live.ruleChecks) {
      assert.ok(typeof c.text === 'string' && typeof c.met === 'boolean');
      assert.ok(['met', 'unmet', 'pending', 'confirmed', 'idle'].includes(c.state), `${id} 非法 state=${c.state}`);
      if (!def.allowShort) assert.ok(!/做空/.test(c.text), `${id} 仅做多策略出现做空文案：${c.text}`);
    }
    assert.ok(Array.isArray(r.yearly) && r.yearly.length >= 15, `${id} yearly 年数不足`);
    for (const y of r.yearly) {
      assert.ok(Number.isFinite(y.stratPct) && Number.isFinite(y.bhPct) && typeof y.beat === 'boolean');
    }
  }
  const rsiBars = bars.slice();
  const r1 = out.results.R1.live;
  assert.ok(Number.isFinite(r1.posPct));
  assert.ok(rsiBars.length === n);
});

test('信号确认明确方向、触发条件与状态：待确认/今日确认/维持已确认/空仓无信号', () => {
  const def = cfg.STRATEGIES.find((s) => s.id === 'LL1');
  const closes = [100, 100, 100, 100, 100, 100];
  const dates = mkDates(6, '2026-12-18');
  const indOf = (vals) => ({
    rsi14: { values: vals, avgG: vals.map(() => 1), avgL: vals.map(() => 1) },
    sma200: vals.map(() => 100),
    vol20: vals.map(() => 0.22),
  });
  const ind = indOf([50, 20, 20, 20, 55, 55]);
  const sim = lab.simulate(def, closes, dates, ind);
  assert.equal(sim.committed, 1);
  assert.equal(sim.pendingTarget, null);
  assert.deepEqual(sim.lastConfirm, { from: 0, target: 1, day: 3 });
  const pick = (live) => live.ruleChecks.find((c) => /^信号确认：/.test(c.text));
  const ctxOf = (i, over) => ({
    ind, closes, dates, i, w: sim.w, dirGate: sim.dirGate,
    committed: 'committed' in over ? over.committed : sim.committed,
    pendingTarget: 'pendingTarget' in over ? over.pendingTarget : sim.pendingTarget,
    pendingDays: 'pendingDays' in over ? over.pendingDays : sim.pendingDays,
    lastConfirm: 'lastConfirm' in over ? over.lastConfirm : sim.lastConfirm,
    aboveMa200: true, confirmDays: sim.confirmDays, intraday: false,
  });

  const idle = pick(lab.buildLive(def, ctxOf(0, { committed: 0, pendingTarget: null, pendingDays: 0, lastConfirm: null })));
  assert.equal(idle.state, 'idle');
  assert.equal(idle.met, false);
  assert.ok(/当前无待确认信号/.test(idle.text) && /当前维持空仓/.test(idle.text), idle.text);
  assert.ok(!/做空/.test(idle.text));

  const pending = pick(lab.buildLive(def, ctxOf(1, { committed: 0, pendingTarget: 1, pendingDays: 1, lastConfirm: null })));
  assert.equal(pending.state, 'pending');
  assert.equal(pending.met, false);
  assert.ok(/正在确认「买入（做多）」信号/.test(pending.text), pending.text);
  assert.ok(/RSI\(14\) ≤ 40/.test(pending.text) && /连续 1\/3 个交易日/.test(pending.text), pending.text);
  assert.ok(!/做空/.test(pending.text));

  const today = pick(lab.buildLive(def, ctxOf(3, { committed: 1, pendingTarget: null, pendingDays: 0, lastConfirm: sim.lastConfirm })));
  assert.equal(today.state, 'confirmed');
  assert.equal(today.met, true);
  assert.ok(/今日确认「买入（做多）」信号/.test(today.text), today.text);
  assert.ok(/RSI\(14\) ≤ 40/.test(today.text) && /连续 3 个交易日已满/.test(today.text), today.text);

  const maintain = lab.buildLive(def, ctxOf(4, { committed: 1, pendingTarget: null, pendingDays: 0, lastConfirm: sim.lastConfirm }));
  const cm = pick(maintain);
  assert.equal(cm.state, 'confirmed');
  assert.equal(cm.met, true);
  assert.ok(/已确认「买入（做多）」信号并维持/.test(cm.text), cm.text);
  assert.ok(/RSI\(14\) ≤ 40/.test(cm.text) && new RegExp(`确认日 ${dates[3]}`).test(cm.text), cm.text);
  assert.ok(!/3\/3|做空/.test(cm.text), cm.text);
  const rsiRows = maintain.ruleChecks.filter((c) => /^RSI\(14\)/.test(c.text));
  assert.equal(rsiRows.length, 2);
  assert.ok(rsiRows.every((c) => c.met === false && c.state === 'unmet'));

  const sellVals = [50, 20, 20, 20, 70, 70, 70, 70];
  const sellInd = {
    rsi14: { values: sellVals, avgG: sellVals.map(() => 1), avgL: sellVals.map(() => 1) },
    sma200: sellVals.map(() => 100),
    vol20: sellVals.map(() => 0.22),
  };
  const sellSim = lab.simulate(def, closes.concat(100, 100), dates.concat('2026-12-28', '2026-12-29'), sellInd);
  const sellPending = pick(lab.buildLive(def, {
    ind: sellInd, closes: closes.concat(100, 100), dates: dates.concat('2026-12-28', '2026-12-29'),
    i: 4, w: sellSim.w, dirGate: sellSim.dirGate, committed: 1, pendingTarget: 0, pendingDays: 1,
    lastConfirm: { from: 0, target: 1, day: 3 },
    aboveMa200: true, confirmDays: sellSim.confirmDays, intraday: false,
  }));
  assert.equal(sellPending.state, 'pending');
  assert.equal(sellPending.met, false);
  assert.ok(/正在确认「卖出（平多）」信号/.test(sellPending.text), sellPending.text);
  assert.ok(/RSI\(14\) ≥ 60/.test(sellPending.text) && /连续 1\/3 个交易日/.test(sellPending.text), sellPending.text);
});

test('buildSnapshot 输出结构与 sources 传递', () => {
  const qqq = mkBars(420);
  const spy = mkBars(420).map((b, i) => ({ ...b, close: b.close * 0.8 + (i % 7) * 0.1 }));
  const snap = lab.buildSnapshot({ qqq, spy }, null, { qqq: 'yahoo', spy: 'yahoo' });
  assert.equal(snap.available, true);
  assert.equal(snap.stale, false);
  assert.equal(snap.strategies.length, 24);
  assert.equal(snap.groups.length, 11);
  assert.deepEqual(snap.sources, { qqq: 'yahoo', spy: 'yahoo' });
  assert.ok(snap.benchmarks && snap.benchmarks.qqq && snap.benchmarks.spy);
  assert.ok(snap.actionSummary && snap.actionSummary.qqq && snap.actionSummary.spy);
  for (const sym of ['qqq', 'spy']) {
    const a = snap.actionSummary[sym];
    assert.ok(Number.isFinite(a.levLongConsensusPct) && a.levLongConsensusPct >= 0, `${sym} levLongConsensusPct 异常`);
    for (const k of ['nolev', 'lev_long', 'all']) {
      assert.ok(a.verdictByScope && typeof a.verdictByScope[k] === 'string' && a.verdictByScope[k].length > 0, `${sym} verdictByScope.${k} 缺失`);
    }
  }
  assert.equal(snap.period.startYear, 2011);
  assert.equal(snap.period.years, 16);
  for (const s of snap.strategies) {
    assert.equal(typeof s.allowShort, 'boolean', `${s.id} allowShort 缺失`);
    assert.ok(s.qqq && s.qqq.live && s.qqq.live.zone, `${s.id} qqq 缺失`);
    assert.ok(s.spy && s.spy.live && s.spy.live.zone, `${s.id} spy 缺失`);
  }
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);
