'use strict';

/**
 * 策略与风控 · 上涨驱动力拆解纯函数离线单测
 * 运行：node scripts/test-rally-driver.js
 */

const assert = require('node:assert/strict');
const {
  computeWindowDiagnosis,
  buildRecentSpyCards,
  alignSeries,
} = require('../lib/rally-driver');

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`);
  }
}
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b} ± ${eps}, got ${a}`);

/** 6 个共同交易日，最后一天为 t，第 0 天为 t-5 基准日 */
function mkAligned({ base, end, vols }) {
  return Array.from({ length: 6 }, (_, i) => {
    const k = i / 5;
    const lerp = (a, b) => a + (b - a) * k;
    return {
      date: `2026-12-${String(17 + i).padStart(2, '0')}`,
      spy: lerp(base.spy, end.spy),
      spyVol: vols[i],
      rsp: lerp(base.rsp, end.rsp),
      hyg: lerp(base.hyg, end.hyg),
      arkk: lerp(base.arkk, end.arkk),
      xlp: lerp(base.xlp, end.xlp),
      vix: lerp(base.vix, end.vix),
    };
  });
}

test('空头回补主导：PLAN 反演数据（SPY +5.83% / RSP +3.41% / HYG +0.07% / ARKK +9.03% / VIX -8.05）', () => {
  const aligned = mkAligned({
    base: { spy: 100, rsp: 100, hyg: 100, arkk: 100, xlp: 100, vix: 25 },
    end: { spy: 105.83, rsp: 103.41, hyg: 100.07, arkk: 109.03, xlp: 100.45, vix: 16.95 },
    vols: [100e6, 73.25e6, 73.25e6, 73.25e6, 73.25e6, 42e6],
  });
  const d = computeWindowDiagnosis(aligned, 5);
  assert.ok(d, '应返回窗口诊断');
  assert.equal(d.windowDays, 5);
  assert.equal(d.asOfDate, '2026-12-22');
  assert.equal(d.baseDate, '2026-12-17');
  near(d.metrics.spyPct, 5.83, 0.01);
  near(d.metrics.rspPct, 3.41, 0.01);
  near(d.metrics.hygPct, 0.07, 0.01);
  near(d.metrics.arkkPct, 9.03, 0.01);
  near(d.metrics.breadthDiff, -2.42, 0.01);
  near(d.metrics.squeezeSpread, 5.62, 0.01);
  near(d.metrics.volRetention, 42 / 67, 0.01);
  near(d.metrics.vixDelta, -8.05, 0.01);

  const byId = Object.fromEntries(d.dims.map((x) => [x.id, x]));
  near(byId.breadth.sNew, (-2.42 + 2.8) / 3.8, 1e-6);
  near(byId.credit.sNew, 0.07 / 1.6324, 1e-4);
  near(byId.squeeze.sNew, 1 - (5.62 - 0.8) / 6.2, 1e-6);
  near(byId.volume.sNew, (0.63 - 0.48) / 0.57, 1e-4);
  near(byId.vix_collapse.sNew, 0, 1e-9);

  assert.ok(d.shortCoverPct > 80, `空头回补应 > 80%，实际 ${d.shortCoverPct}`);
  near(d.shortCoverPct + d.newBuyPct, 100, 1e-9, '占比闭合 100%');
  assert.equal(d.regime, 'short_cover');
  assert.equal(d.tone, 'warn');
  assert.equal(d.label, '空头回补与机制性买盘主导');
  assert.ok(d.summary.includes('近 5 日 SPY 涨'));
  assert.ok(d.summary.includes('空头止损回补'));
  for (const dim of d.dims) {
    near(dim.shortSharePct + dim.newSharePct, 100, 1e-9);
  }
});

test('新增买盘主导：等权/信用债同步走强、量能稳定且 VIX 平稳 → newBuy > 60%', () => {
  const aligned = mkAligned({
    base: { spy: 100, rsp: 100, hyg: 100, arkk: 100, xlp: 100, vix: 20 },
    end: { spy: 104, rsp: 105, hyg: 102.5, arkk: 105.5, xlp: 100.5, vix: 19.5 },
    vols: [50e6, 50e6, 50e6, 50e6, 50e6, 50e6],
  });
  const d = computeWindowDiagnosis(aligned, 5);
  assert.ok(d.newBuyPct > 60, `新增买盘应 > 60%，实际 ${d.newBuyPct}`);
  near(d.newBuyPct + d.shortCoverPct, 100, 1e-9);
  assert.equal(d.regime, 'new_buying');
  assert.equal(d.tone, 'up');
  assert.equal(d.label, '新增广谱买盘主导');
  const byId = Object.fromEntries(d.dims.map((x) => [x.id, x]));
  near(byId.breadth.sNew, 1, 1e-9);
  near(byId.credit.sNew, 1, 1e-9);
  near(byId.vix_collapse.sNew, 1, 1e-9);
  assert.ok(d.summary.includes('同步走强'));
});

test('下跌窗口防呆：SPY -3% 强制输出「回调抛压区间 · 观察承接」且不出现空头回补主导上涨', () => {
  const aligned = mkAligned({
    base: { spy: 100, rsp: 100, hyg: 100, arkk: 100, xlp: 100, vix: 20 },
    end: { spy: 97, rsp: 96, hyg: 98, arkk: 92, xlp: 99, vix: 28 },
    vols: [50e6, 50e6, 50e6, 50e6, 50e6, 50e6],
  });
  const d = computeWindowDiagnosis(aligned, 5);
  near(d.metrics.spyPct, -3, 0.01);
  assert.equal(d.regime, 'down_pressure');
  assert.equal(d.tone, 'down');
  assert.equal(d.label, '回调抛压区间 · 观察承接');
  assert.ok(d.summary.includes('近 5 日 SPY 回调 3.00%'));
  assert.ok(!d.summary.includes('空头回补与机制性买盘主导'));
  assert.ok(d.shortCoverPct + d.newBuyPct === 100);
});

test('单指标缺失：HYG 缺失时该维 sNew=null，其余维度按可用权重重归一化', () => {
  const aligned = mkAligned({
    base: { spy: 100, rsp: 100, hyg: 100, arkk: 100, xlp: 100, vix: 20 },
    end: { spy: 102, rsp: 102, hyg: 102, arkk: 102, xlp: 100, vix: 19.2 },
    vols: [50e6, 50e6, 50e6, 50e6, 50e6, 50e6],
  });
  aligned[0].hyg = null;
  aligned[5].hyg = null;
  const d = computeWindowDiagnosis(aligned, 5);
  const byId = Object.fromEntries(d.dims.map((x) => [x.id, x]));
  assert.equal(d.metrics.hygPct, null);
  assert.equal(byId.credit.sNew, null);
  assert.equal(byId.credit.rawText, '—');
  assert.equal(byId.credit.shortSharePct, null);
  assert.equal(byId.credit.newSharePct, null);

  const valid = d.dims.filter((x) => x.sNew != null);
  const wSum = valid.reduce((s, x) => s + x.weight, 0);
  near(wSum, 0.76, 1e-9, '可用权重和应为 0.26+0.20+0.15+0.15');
  const expectNew = valid.reduce((s, x) => s + x.weight * x.sNew, 0) / wSum * 100;
  near(d.newBuyPct, Math.round(expectNew * 10) / 10, 1e-9);
  near(d.shortCoverPct, Math.round((100 - expectNew) * 10) / 10, 1e-9);
  near(d.newBuyPct + d.shortCoverPct, 100, 1e-9);
  assert.ok(d.newBuyPct > 85, '缺失信用债后仍按可用权重得到偏高新增买盘');
});

test('三窗口 5/10/20 均可计算且各自占比闭合', () => {
  const aligned = Array.from({ length: 22 }, (_, i) => ({
    date: `2026-11-${String(i + 1).padStart(2, '0')}`,
    spy: 100 + i * 0.5,
    spyVol: 50e6 + (i % 3) * 5e6,
    rsp: 100 + i * 0.55,
    hyg: 100 + i * 0.12,
    arkk: 100 + i * 0.7,
    xlp: 100 + i * 0.05,
    vix: 22 - i * 0.15,
  }));
  for (const win of [5, 10, 20]) {
    const d = computeWindowDiagnosis(aligned, win);
    assert.ok(d, `近 ${win} 日应可计算`);
    assert.equal(d.windowDays, win);
    assert.equal(d.asOfDate, aligned[aligned.length - 1].date);
    assert.equal(d.baseDate, aligned[aligned.length - 1 - win].date);
    near(d.newBuyPct + d.shortCoverPct, 100, 1e-9);
  }
  assert.equal(computeWindowDiagnosis(aligned.slice(0, 20), 20), null, '样本长度等于窗口时应返回 null');
});

test('最近 6 格 SPY 量价卡：日期/涨跌/成交量格式与红涨绿跌数值字段', () => {
  const dates = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22'];
  const closes = [100, 98.7, 99.8, 103.1, 104.2, 104.8, 104.4];
  const vols = [60e6, 76e6, 65e6, 76e6, 102e6, 50e6, 42e6];
  const aligned = Array.from({ length: 7 }, (_, i) => ({
    date: dates[i],
    spy: closes[i],
    spyVol: vols[i],
    rsp: 100, hyg: 100, arkk: 100, xlp: 100, vix: 20,
  }));
  const cards = buildRecentSpyCards(aligned, 6);
  assert.equal(cards.length, 6);
  assert.equal(cards[0].date, '2026-12-15');
  assert.equal(cards[0].md, '12-15');
  assert.equal(cards[0].chgPct, -1.3);
  assert.equal(cards[0].volText, '76M');
  assert.equal(cards[1].chgPct, 1.1);
  assert.equal(cards[2].chgPct, 3.3);
  assert.equal(cards[3].chgPct, 1.1);
  assert.equal(cards[4].chgPct, 0.6);
  assert.equal(cards[5].date, '2026-12-22');
  assert.equal(cards[5].md, '12-22');
  assert.equal(cards[5].chgPct, -0.4, '12-22 应下跌（绿）');
  assert.equal(cards[5].volText, '42M');
  assert.equal(cards[5].close, 104.4);
});

test('日期交集对齐：缺失日自动剔除，不按数组下标错位', () => {
  const mk = (dates, base) => dates.map((d, i) => ({ date: d, close: base + i, volume: 1000 + i }));
  const dates = ['2026-12-18', '2026-12-19', '2026-12-22'];
  const series = {
    spy: mk(dates, 100),
    rsp: mk(['2026-12-18', '2026-12-19', '2026-12-22'], 100),
    hyg: mk(['2026-12-18', '2026-12-19', '2026-12-22'], 100),
    arkk: mk(['2026-12-18', '2026-12-19', '2026-12-22'], 100),
    xlp: mk(['2026-12-19', '2026-12-22'], 100),
    vix: mk(['2026-12-18', '2026-12-19', '2026-12-22'], 20),
  };
  const aligned = alignSeries(series);
  assert.deepEqual(aligned.map((x) => x.date), ['2026-12-19', '2026-12-22']);
  assert.equal(aligned[1].xlp, 101);
  assert.equal(aligned[1].spyVol, 1002);
});

// ===== 汇总 =====
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
