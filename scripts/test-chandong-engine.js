'use strict';

/* 离线单测：禅动引擎因果性、三阶买卖点、背离、杠杆折扣、回测统计 */
const assert = require('assert');
const engine = require('../lib/chandong-engine');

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

test('三阶买卖点 B1/B2/B3/S1/S2/S3 均可因果触发', () => {
  const counts = {};
  for (const s of sigs) counts[s.type] = (counts[s.type] || 0) + 1;
  for (const t of ['B1', 'B2', 'B3', 'S1', 'S2', 'S3']) {
    assert((counts[t] || 0) > 0, `缺少 ${t}，实际=${JSON.stringify(counts)}`);
  }
  assert(sigs.every((s) => s.idx >= 0 && s.idx < daily.length));
  assert(sigs.every((s) => (s.type.startsWith('B') ? s.side === 'buy' : s.side === 'sell')));
  assert(sigs.some((s) => s.reason && s.price > 0));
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
  const manual = Math.round((out.scoreParts.weekly * 25 + out.scoreParts.daily * 30 + out.scoreParts.force * 25) / 80);
  assert.strictEqual(out.score, manual);
  assert(out.risk.items.some((it) => it.title.includes('30F')));
});

test('扫描行标记：多头买点/高位警戒/背离/红线之上', () => {
  const out = engine.analyze({ symbol: 'QQQ', name: '纳指 100 ETF', daily, weekly, min30 });
  const row = engine.buildScanRow(out);
  assert(row && row.symbol === 'QQQ');
  assert.strictEqual(typeof row.flags.buy, 'boolean');
  assert.strictEqual(typeof row.flags.sell, 'boolean');
  assert.strictEqual(typeof row.flags.divergence, 'boolean');
  assert.strictEqual(row.flags.aboveRed, out.kpis.redLine.above);
  assert(row.verdict && row.resonance && row.stateLabel);
});

console.log(`\n通过 ${passed}/${passed + failures.length}`);
if (failures.length) {
  for (const f of failures) console.error(`\n[${f.name}]\n`, f.error);
  process.exit(1);
}
