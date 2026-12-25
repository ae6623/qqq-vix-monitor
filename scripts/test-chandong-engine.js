'use strict';

/* 离线单测：量化引擎因果性、三阶买卖点、背离、杠杆折扣、回测统计 */
const assert = require('assert');
const engine = require('../lib/chandong-engine');
const breadth = require('../lib/chandong-breadth');

function genBars(n, seed = 1) {
  let x = seed;
  const rnd = () => { x = (x * 48271) % 2147483647; return x / 2147483647; };
  const bars = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const cyc = Math.sin(i / 9) * 0.9 + Math.sin(i / 21) * 1.4;
    const drift = 0.08 * Math.sin(i / 60);
    const ch = cyc * 0.012 + drift * 0.001 + (rnd() - 0.5) * 0.012;
    const o = price;
    price = Math.max(20, price * (1 + ch));
    const c = price;
    const h = Math.max(o, c) * (1 + rnd() * 0.008);
    const l = Math.min(o, c) * (1 - rnd() * 0.008);
    const v = 1000000 * (1 + 2 * Math.abs(ch) * 30) * (i % 23 === 0 ? 2.5 : 1);
    const d = new Date(Date.UTC(2024, 0, 1 + i));
    bars.push({ t: d.toISOString().slice(0, 10), o, h, l, c, v });
  }
  return bars;
}

function aggregateWeekly(daily) {
  const groups = new Map();
  for (const b of daily) {
    const dt = new Date(`${b.t}T00:00:00Z`);
    const dow = dt.getUTCDay();
    const shift = dow === 0 ? -6 : 1 - dow;
    const monday = new Date(dt.getTime() + shift * 86400000).toISOString().slice(0, 10);
    let g = groups.get(monday);
    if (!g) { g = { key: monday, t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }; groups.set(monday, g); }
    else { g.t = b.t; g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; }
  }
  return Array.from(groups.values()).sort((a, b) => (a.key < b.key ? -1 : 1)).map((g) => ({ t: g.t, o: g.o, h: g.h, l: g.l, c: g.c, v: g.v }));
}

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

const daily = genBars(520, 7);
const weekly = aggregateWeekly(daily);
const min30 = genBars(360, 31).map((b, i) => ({ ...b, t: `${b.t} ${String(9 + Math.floor((i % 13) / 2)).padStart(2, '0')}:${i % 2 === 0 ? '00' : '30'}` }));
const ind = engine.computeIndicators(daily);
const sigs = engine.detectSignals(daily, ind);

test('指标全部为有限数值且红线/通道因果预热', () => {
  assert(ind.ema8.every((v) => Number.isFinite(v)));
  assert(ind.ema21.every((v) => Number.isFinite(v)));
  assert(ind.redLine.slice(0, 33).every((v) => v === null));
  assert(ind.redLine.slice(40).some((v) => Number.isFinite(v)));
  assert(ind.regMid.slice(0, 59).every((v) => v === null));
  assert(ind.regMid.slice(100).some((v) => Number.isFinite(v)));
  assert(ind.netForce.every((v) => Number.isFinite(v)));
});

test('因果性：截断尾部 K 线不改变任何历史信号与中枢', () => {
  const cut = 430;
  const fullSig = engine.detectSignals(daily, engine.computeIndicators(daily)).filter((s) => s.idx < cut);
  const partBars = daily.slice(0, cut);
  const partSig = engine.detectSignals(partBars, engine.computeIndicators(partBars));
  assert.deepStrictEqual(partSig.map((s) => [s.idx, s.type, s.price]), fullSig.map((s) => [s.idx, s.type, s.price]));
  const fullZs = engine.computeIndicators(daily).zhongshu.slice(0, cut).map((z) => z && [z.from, z.to, z.zg, z.zd]);
  const partZs = engine.computeIndicators(partBars).zhongshu.map((z) => z && [z.from, z.to, z.zg, z.zd]);
  assert.deepStrictEqual(partZs, fullZs);
});

test('因果性：截断后的指标值与原序列同位置完全一致', () => {
  const cut = 380;
  const full = engine.computeIndicators(daily);
  const part = engine.computeIndicators(daily.slice(0, cut));
  for (const key of ['ema8', 'ema21', 'redLine', 'regMid', 'regUpper', 'regLower', 'netForce']) {
    for (let i = 0; i < cut; i++) {
      const a = full[key][i];
      const b = part[key][i];
      if (a == null || b == null) assert.strictEqual(a, b, `${key}[${i}] null 不一致`);
      else assert(Math.abs(a - b) < 1e-9, `${key}[${i}] 发生未来函数漂移`);
    }
  }
});

test('三阶六级信号 B1/B2/B3/S1/S2/S3 与 warn_buy/warn_sell 均可因果触发', () => {
  const counts = {};
  for (const s of sigs) counts[s.type] = (counts[s.type] || 0) + 1;
  for (const t of ['warn_buy', 'warn_sell', 'B1', 'B2', 'B3', 'S1', 'S2', 'S3']) {
    assert((counts[t] || 0) > 0, `缺少 ${t}，实际=${JSON.stringify(counts)}`);
  }
  assert(!counts.pre_buy && !counts.pre_sell, '不应再输出 pre_buy/pre_sell');
  assert(sigs.every((s) => s.idx >= 0 && s.idx < daily.length));
  assert(sigs.every((s) => s.side === engine.signalMeta(s.type).side));
  assert(sigs.every((s) => s.tier === engine.signalMeta(s.type).tier));
  assert(sigs.every((s) => s.shortLabel === engine.signalMeta(s.type).shortLabel));
  assert.strictEqual(engine.signalMeta('warn_buy').tier, 'warn');
  assert.strictEqual(engine.signalMeta('warn_buy').shortLabel, '预B');
  assert.strictEqual(engine.signalMeta('warn_buy').label, '预警B');
  assert.strictEqual(engine.signalMeta('warn_buy').side, 'buy');
  assert.strictEqual(engine.signalMeta('warn_sell').tier, 'warn');
  assert.strictEqual(engine.signalMeta('warn_sell').shortLabel, '预S');
  assert.strictEqual(engine.signalMeta('warn_sell').label, '预警S');
  assert.strictEqual(engine.signalMeta('warn_sell').side, 'sell');
  assert.strictEqual(engine.signalMeta('pre_buy').tier, 'warn');
  assert.strictEqual(engine.signalMeta('pre_sell').label, '预警S');
  const warns = sigs.filter((s) => s.type === 'warn_buy' || s.type === 'warn_sell');
  assert(warns.every((s) => s.tier === 'warn' && s.label === (s.type === 'warn_buy' ? '预警B' : '预警S')));
  assert(warns.every((s) => Array.isArray(s.reasons) && s.reasons.length > 0 && s.reasons.join('；') === s.reason));
  assert(sigs.some((s) => s.reason && s.price > 0));
});

test('预警信号因果性：截断尾部 K 线不改变历史 预警B/预警S', () => {
  const preSigs = sigs.filter((s) => s.type === 'warn_buy' || s.type === 'warn_sell');
  assert(preSigs.length > 0);
  for (const target of [preSigs[0], preSigs[preSigs.length - 1]]) {
    const cut = target.idx + 1;
    const partBars = daily.slice(0, cut);
    const partSigs = engine.detectSignals(partBars, engine.computeIndicators(partBars));
    const fullHistory = sigs.filter((s) => s.idx < cut).map((s) => [s.idx, s.type, s.price, s.side, s.tier]);
    const partHistory = partSigs.map((s) => [s.idx, s.type, s.price, s.side, s.tier]);
    assert.deepStrictEqual(partHistory, fullHistory, `cut=${cut} 出现未来函数漂移`);
    assert(partSigs.some((s) => s.idx === target.idx && s.type === target.type));
  }
});

test('单根 K 线互斥优先级：已有确认/强信号时不叠加 预警B/预警S', () => {
  const byIdx = new Map();
  for (const s of sigs) {
    if (!byIdx.has(s.idx)) byIdx.set(s.idx, []);
    byIdx.get(s.idx).push(s);
  }
  for (const [idx, list] of byIdx) {
    if (list.length <= 1) continue;
    const hasConfirm = list.some((s) => s.tier !== 'warn');
    const hasEarly = list.some((s) => s.tier === 'warn');
    assert(!(hasConfirm && hasEarly), `idx=${idx} 同根同时出现确认与预警: ${list.map((s) => s.type).join(',')}`);
  }
  assert.strictEqual(engine.signalMeta('B3').tier, 'strong');
  assert.strictEqual(engine.signalMeta('B1').tier, 'confirm');
  assert.strictEqual(engine.signalMeta('S3').tier, 'strong');
});

test('预警信号 4 根 K 线冷却期防刷屏', () => {
  for (const type of ['warn_buy', 'warn_sell']) {
    const idxs = sigs.filter((s) => s.type === type).map((s) => s.idx);
    assert(idxs.length > 1, `${type} 样本不足`);
    for (let k = 1; k < idxs.length; k++) {
      assert(idxs[k] - idxs[k - 1] >= 4, `${type} 冷却不足: ${idxs[k - 1]} -> ${idxs[k]}`);
    }
  }
});

test('背离检测：顶背离/底背离均有识别且带布尔数组', () => {
  assert(ind.topDiv.some(Boolean), '未识别到顶背离');
  assert(ind.bottomDiv.some(Boolean), '未识别到底背离');
  assert.strictEqual(ind.topDiv.length, daily.length);
  assert.strictEqual(ind.bottomDiv.length, daily.length);
});

test('筹码峰：24 档且 POC 为最大成交量档', () => {
  const vp = engine.volumeProfile(daily.slice(-120), 24);
  assert.strictEqual(vp.buckets.length, 24);
  assert(vp.poc != null && Number.isFinite(vp.poc));
  const max = vp.buckets.reduce((a, b) => (b.vol > a.vol ? b : a));
  assert.strictEqual(max.isPoc, true);
  assert.strictEqual(max.mid, vp.poc);
  const pctSum = vp.buckets.reduce((s, b) => s + b.pct, 0);
  assert(Math.abs(pctSum - 100) < 0.5, `POC 分位合计=${pctSum}`);
});

test('杠杆 ETF 仓位折扣：TQQQ/SOXL 0.6 且亮徽章', () => {
  const normal = engine.positionPlan(85, false);
  const lev = engine.positionPlan(85, true);
  assert.strictEqual(normal.minPct, 70);
  assert.strictEqual(normal.maxPct, 80);
  assert.strictEqual(lev.leverageFactor, 0.6);
  assert(lev.maxPct < normal.maxPct);
  assert(lev.maxPct === Math.round((normal.maxPct * 0.6) / 5) * 5);
  assert.strictEqual(lev.badge, '杠杆ETF · 防损耗');
  const low = engine.positionPlan(40, false);
  assert(/防守/.test(low.rangeLabel));
  assert(low.maxPct <= 15);
});

test('2 年回测：5/10/20 根胜率与均收益统计闭合', () => {
  const bt = engine.backtestSignals(daily, sigs, [5, 10, 20]);
  assert.strictEqual(bt.horizons.length, 3);
  for (const h of bt.horizons) {
    assert([5, 10, 20].includes(h.horizon));
    assert(h.n > 0, `h=${h.horizon} 无样本`);
    assert(h.winRate >= 0 && h.winRate <= 100);
    assert(h.avgRet != null && Number.isFinite(h.avgRet));
    assert(h.buyN + h.sellN === h.n);
  }
  const manual = engine.backtestSignals(
    [{ t: 'd0', c: 100 }, { t: 'd1', c: 101 }, { t: 'd2', c: 103 }, { t: 'd3', c: 104 }, { t: 'd4', c: 105 }, { t: 'd5', c: 110 }, { t: 'd6', c: 90 }],
    [{ idx: 0, type: 'B1', side: 'buy' }],
    [5]
  );
  const h5 = manual.horizons[0];
  assert.strictEqual(h5.n, 1);
  assert.strictEqual(h5.winRate, 100);
  assert.strictEqual(h5.avgRet, 10);
});

test('回测表独立包含 warn_buy / warn_sell 统计行与 5/10/20 根指标', () => {
  const bt = engine.backtestSignals(daily, sigs, [5, 10, 20]);
  for (const type of ['warn_buy', 'warn_sell']) {
    const row = bt.byType[type];
    assert(row, `byType 缺少 ${type}`);
    assert.strictEqual(row.type, type);
    assert.strictEqual(row.tier, 'warn');
    assert.strictEqual(row.side, type === 'warn_buy' ? 'buy' : 'sell');
    assert.strictEqual(row.label, type === 'warn_buy' ? '预警B' : '预警S');
    assert.strictEqual(row.shortLabel, type === 'warn_buy' ? '预B' : '预S');
    assert(row.count > 0);
    assert.strictEqual(row.horizons.length, 3);
    for (const h of row.horizons) {
      assert([5, 10, 20].includes(h.horizon));
      assert(h.n > 0);
      assert(h.winRate >= 0 && h.winRate <= 100);
      assert(h.avgRet != null && Number.isFinite(h.avgRet));
    }
  }
  const manual = engine.backtestSignals(
    [{ t: 'd0', c: 100 }, { t: 'd1', c: 90 }, { t: 'd2', c: 95 }, { t: 'd3', c: 96 }, { t: 'd4', c: 97 }, { t: 'd5', c: 90 }],
    [{ idx: 0, type: 'warn_buy', side: 'buy' }, { idx: 0, type: 'warn_sell', side: 'sell' }],
    [5]
  );
  assert.strictEqual(manual.horizons[0].buyN, 1);
  assert.strictEqual(manual.horizons[0].sellN, 1);
  assert.strictEqual(manual.horizons[0].buyWinRate, 0);
  assert.strictEqual(manual.horizons[0].sellWinRate, 100);
});

test('预警评分微调：最新 3 根 预警B +4 / 预警S -5，风控与分批计划联动', () => {
  for (const [type, expectedAdj, shortText, label] of [
    ['warn_buy', 4, '预B', '预警B'],
    ['warn_sell', -5, '预S', '预警S'],
  ]) {
    const target = sigs.find((s) => s.type === type && s.idx > 120);
    assert(target, `缺少 ${type} 样本`);
    const partDaily = daily.slice(0, target.idx + 1);
    const out = engine.analyze({
      symbol: 'QQQ', name: '纳指 100 ETF',
      daily: partDaily,
      weekly: aggregateWeekly(partDaily),
      min30: [],
    });
    assert.strictEqual(out.scoreAdjust.warn, expectedAdj);
    assert.strictEqual(out.resonance.daily.latestSignal.type, type);
    const raw = (out.scoreParts.weekly * 25 + out.scoreParts.daily * 30 + out.scoreParts.force * 25) / 80;
    const expected = Math.round(Math.max(0, Math.min(100, raw + expectedAdj)));
    assert.strictEqual(out.score, expected);
    assert(out.risk.warn.some((it) => it.title.includes(label) && it.detail.includes(label) && it.detail.includes(shortText)));
    assert(out.plan.summary.includes(shortText) && out.plan.summary.includes(label));
    assert(out.scan.latestSignal && out.scan.latestSignal.type === type);
    assert.strictEqual(out.scan.latestSignal.tier, 'warn');
    assert.strictEqual(out.scan.latestSignal.label, label);
    if (type === 'warn_buy') assert.strictEqual(out.scan.flags.buy_zone, true);
    if (type === 'warn_sell') assert.strictEqual(out.scan.flags.sell_zone, true);
    assert.strictEqual(out.scan.flags.buy, out.scan.flags.buy_zone);
    assert.strictEqual(out.scan.flags.sell, out.scan.flags.sell_zone);
  }
});

test('大盘买卖力道 2.0：公式、等价式、分档与拐头判定', () => {
  assert.strictEqual(breadth.calcForce2(55, 60), 13);
  const alt = 0.7 * (2 * 55 - 100) + 0.3 * (2 * 60 - 100);
  assert(Math.abs(breadth.calcForce2(55, 60) - alt) < 1e-9);
  assert.strictEqual(breadth.calcForce2(150, 150), 100);
  assert.strictEqual(breadth.calcForce2(-50, -50), -100);
  assert.strictEqual(breadth.classifyForce2(30).status, '多头强势');
  assert.strictEqual(breadth.classifyForce2(29.9).status, '偏多健康');
  assert.strictEqual(breadth.classifyForce2(9.9).status, '多空拉锯');
  assert.strictEqual(breadth.classifyForce2(-9.9).status, '多空拉锯');
  assert.strictEqual(breadth.classifyForce2(-10).status, '偏弱承压');
  assert.strictEqual(breadth.classifyForce2(-29.9).status, '偏弱承压');
  assert.strictEqual(breadth.classifyForce2(-30).status, '深度超卖/空头主导');
  const series = breadth.buildForce2Series([
    { d: '2026-01-01', p50: 50, p200: 50 },
    { d: '2026-01-02', p50: 40, p200: 45 },
    { d: '2026-01-03', p50: 35, p200: 40 },
  ]);
  assert.strictEqual(series.length, 3);
  assert.strictEqual(series[2].turningDown, true);
  assert(series[2].delta1d < 0);
  assert.strictEqual(series[2].value, breadth.calcForce2(35, 40));
});

test('大盘买卖力道 1.0：McClellan 净上涨占比 EMA19/EMA39 与 k=1.51 递推', () => {
  assert.strictEqual(breadth.netAdvPct(600, 400), 20);
  assert.strictEqual(breadth.netAdvPct(300, 300), 0);
  const ema = breadth.emaSeries([10, 20], 19);
  assert.strictEqual(ema[0], 10);
  assert(Math.abs(ema[1] - (10 + (2 / 20) * (20 - 10))) < 1e-9);
  const res = breadth.calcMcClellan([
    { d: '2026-01-01', netAdvPct: 0 },
    { d: '2026-01-02', netAdvPct: 10 },
    { d: '2026-01-03', netAdvPct: 0 },
    { d: '2026-01-04', netAdvPct: -8 },
  ], { k: 2 });
  assert.strictEqual(res.k, 2);
  assert.strictEqual(res.history.length, 4);
  for (let i = 1; i < res.history.length; i++) {
    const diff = res.history[i].value - res.history[i - 1].value;
    assert(Math.abs(diff - 2 * res.history[i].osc) < 0.01, `递推不一致 i=${i}`);
  }
  const again = breadth.calcMcClellan([
    { d: '2026-01-01', netAdvPct: 0 },
    { d: '2026-01-02', netAdvPct: 10 },
    { d: '2026-01-03', netAdvPct: 0 },
    { d: '2026-01-04', netAdvPct: -8 },
  ]);
  assert.strictEqual(again.k, 1.51);
  assert(again.history[3].value < res.history[3].value);
  assert(again.status && again.tone);
});

test('代理口径广度：显式 sourceMode=proxy 且 P50/P200 与公式自洽', () => {
  const dates = [];
  for (let i = 0; i < 220; i++) dates.push(new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10));
  const map = {};
  const syms = new Set([].concat(breadth.PROXY_BASKETS.spx, breadth.PROXY_BASKETS.ndx, breadth.PROXY_BASKETS.market));
  for (const sym of syms) {
    map[sym] = dates.map((t, i) => {
      const c = 100 + Math.sin((i + (sym.length % 7)) / 11) * 18 + i * 0.04;
      return { t, o: c, h: c * 1.01, l: c * 0.99, c, v: 1000 };
    });
  }
  const out = breadth.buildProxyPayload(map, { config: { k: 1.51 } });
  assert.strictEqual(out.sourceMode, 'proxy');
  assert.strictEqual(out.available, true);
  assert(out.note.includes('代理口径'));
  assert.strictEqual(out.spx.sourceMode, 'proxy');
  assert(out.spx.available && out.spx.value === breadth.calcForce2(out.spx.p50, out.spx.p200));
  assert(out.ndx.available && out.ndx.value === breadth.calcForce2(out.ndx.p50, out.ndx.p200));
  assert(out.mcclellan.available && Number.isFinite(out.mcclellan.value));
  assert(out.mcclellan.history.length >= 2);
  assert(typeof out.asOf === 'string' && out.asOf.length >= 10);
});

test('大盘 2.0 风控联动：偏弱拐头置顶排雷 + 仓位上限 ×0.70 幂等；强势共振正向确认', () => {
  const baseAnalysis = () => {
    const pos = engine.positionPlan(70, false);
    return {
      symbol: 'SPY',
      available: true,
      score: 70,
      isLeveraged: false,
      position: pos,
      risk: { pass: [{ title: 'P', detail: 'p' }], warn: [{ title: 'W', detail: 'w' }], items: [{ title: 'P' }, { title: 'W' }] },
      plan: { summary: `最近信号 2026-01-01 多头结构，${pos.rangeLabel}仓位内分批执行。` },
    };
  };
  const weakBreadth = {
    available: true, sourceMode: 'proxy',
    spx: { value: -12.4, delta1d: -2.5, turningDown: true, status: '偏弱承压', tone: 'down' },
    ndx: { value: 25.2, delta1d: 1.3, turningDown: false, status: '偏多健康', tone: 'up' },
    mcclellan: { value: 3, delta1d: -1 },
  };
  const basePos = engine.positionPlan(70, false);
  const out = engine.applyMarketBreadth(baseAnalysis(), weakBreadth);
  assert.strictEqual(out.risk.warn[0].code, 'breadth');
  assert(out.risk.warn[0].detail.includes('大盘买卖力道 2.0（-12.4，较上日 -2.5）偏弱拐头，警惕个股假突破'));
  assert(Math.abs(out.position.maxPct - basePos.maxPct * 0.7) < 1e-6);
  assert.strictEqual(out.position.breadthFactor, 0.7);
  assert(out.plan.summary.includes(out.position.rangeLabel));
  assert(!out.plan.summary.includes(basePos.rangeLabel));
  const twice = engine.applyMarketBreadth(out, weakBreadth);
  assert.strictEqual(twice.position.maxPct, out.position.maxPct);
  assert.strictEqual(twice.risk.warn.filter((it) => it.code === 'breadth').length, 1);
  // QQQ 锚定 NDX：NDX 未偏弱拐头，不应触发排雷/折扣
  const qqqBase = { ...baseAnalysis(), symbol: 'QQQ' };
  const qqqOut = engine.applyMarketBreadth(qqqBase, weakBreadth);
  assert.strictEqual(qqqOut.position.maxPct, basePos.maxPct);
  assert(!qqqOut.risk.warn.some((it) => it.code === 'breadth'));
  // 强势共振正向确认（QQQ -> NDX 25.2 +1.3）
  assert(qqqOut.risk.pass.some((it) => it.code === 'breadth' && it.detail.includes('大盘买卖力道 2.0（+25.2）广度多头共振，支持右侧顺势持仓')));
  // SPY 强势共振（SPX >= 20 且 delta > 0）
  const strongSpy = { ...weakBreadth, spx: { value: 20, delta1d: 0.5, turningDown: false } };
  const spyStrong = engine.applyMarketBreadth(baseAnalysis(), strongSpy);
  assert(spyStrong.risk.pass.some((it) => it.code === 'breadth' && it.detail.includes('+20')));
  assert.strictEqual(spyStrong.position.maxPct, basePos.maxPct);
});

test('缠论中枢因果确认且 ZG > ZD', () => {
  const zs = engine.buildZhongshu(daily);
  assert(zs.latest, '应构建出中枢');
  assert(zs.latest.zg > zs.latest.zd);
  assert(zs.latest.confirmIdx >= zs.latest.to);
});

test('完整分析载荷：定调/共振/KPI/风控/计划/天梯/回测/扫描行', () => {
  const out = engine.analyze({
    symbol: 'TQQQ', name: '3 倍做多纳指 ETF', isLeveraged: true,
    daily, weekly, min30, updatedAt: '2026-12-25T00:00:00.000Z',
  });
  assert.strictEqual(out.available, true);
  assert(out.score >= 0 && out.score <= 100);
  assert(out.position.leverageFactor === 0.6);
  assert(out.position.badge.includes('防损耗'));
  assert(out.kpis.redLine.value > 0);
  assert(out.kpis.ema.ema8 > 0 && out.kpis.ema.ema21 > 0);
  assert(out.kpis.channelPos >= 0 && out.kpis.channelPos <= 100);
  assert(out.resonance.label && out.resonance.weekly && out.resonance.daily && out.resonance.intraday);
  assert(out.risk.pass.length + out.risk.warn.length >= 5);
  assert(out.plan.batches.length === 4);
  assert(out.levels.length >= 7);
  assert(out.backtest.horizons.length === 3);
  assert(out.signalsRecent.length > 0);
  assert.strictEqual(out.charts.daily.bars.length, 240);
  assert.strictEqual(out.charts.daily.overlay.ema8.length, 240);
  assert.strictEqual(out.charts.daily.force.net.length, 240);
  assert.strictEqual(out.charts.weekly.bars.length, Math.min(160, weekly.length));
  assert.strictEqual(out.charts['30m'].available, true);
  assert(out.scan && out.scan.symbol === 'TQQQ');
  assert(out.scan.flags && typeof out.scan.flags.aboveRed === 'boolean');
});

test('30F 缺失优雅降级且综合分按剩余权重重归一化', () => {
  const out = engine.analyze({ symbol: 'QQQ', name: '纳指 100 ETF', daily, weekly, min30: [] });
  assert.strictEqual(out.resonance.has30, false);
  assert.strictEqual(out.charts['30m'].available, false);
  assert(out.charts['30m'].note.includes('30F 暂缺'));
  assert.strictEqual(out.resonance.intraday.summary.includes('30F 暂缺'), true);
  assert(out.score >= 0 && out.score <= 100);
  const weights = out.scoreWeights;
  assert.strictEqual(weights.intraday, 0);
  const manual = Math.round((out.scoreParts.weekly * 25 + out.scoreParts.daily * 30 + out.scoreParts.force * 25) / 80 + (out.scoreAdjust.warn || 0));
  assert.strictEqual(out.score, manual);
  assert(out.risk.items.some((it) => it.title.includes('30F')));
});

test('扫描行标记：多头买点/高位警戒/背离/红线之上', () => {
  const out = engine.analyze({ symbol: 'QQQ', name: '纳指 100 ETF', daily, weekly, min30 });
  const row = engine.buildScanRow(out);
  assert(row && row.symbol === 'QQQ');
  assert.strictEqual(typeof row.flags.buy_zone, 'boolean');
  assert.strictEqual(typeof row.flags.sell_zone, 'boolean');
  assert.strictEqual(row.flags.buy, row.flags.buy_zone);
  assert.strictEqual(row.flags.sell, row.flags.sell_zone);
  assert.strictEqual(typeof row.flags.divergence, 'boolean');
  assert.strictEqual(row.flags.aboveRed, out.kpis.redLine.above);
  assert(row.verdict && row.resonance && row.stateLabel);
  assert(Object.prototype.hasOwnProperty.call(row, 'latestSignal30m'));
  if (out.resonance.intraday.latestSignal) {
    assert(row.latestSignal30m && row.latestSignal30m.type === out.resonance.intraday.latestSignal.type);
    assert(row.latestSignal30m.tier === out.resonance.intraday.latestSignal.tier);
  }
  assert(engine.SIGNAL_ORDER.indexOf('warn_buy') >= 0 && engine.SIGNAL_ORDER.indexOf('warn_sell') >= 0);
});

console.log(`\n通过 ${passed}/${passed + failures.length}`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n`, f.error);
  process.exit(1);
}
