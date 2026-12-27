'use strict';

/**
 * 纳指 ETF 溢价走势相似 K 线与正交联合推演纯算法单测。
 * 用法：node scripts/test-premium-analog.js
 */

const assert = require('assert');
const db = require('../lib/db');
const core = require('../lib/strategies/premium-analog-core');
const klineCore = require('../lib/strategies/kline-analog-core');
const { premiumCorridors } = require('../lib/etf-v2-factors.config');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}\n    ${e.message}`);
    process.exitCode = 1;
  }
}

function makeDate(idx) {
  const base = Date.UTC(2025, 0, 2);
  return new Date(base + idx * 86400 * 1000).toISOString().slice(0, 10);
}

console.log('Running premium-analog-core unit tests...');

// 1. 3日 EMA 平滑显著抑制单日乒乓噪音
test('3日 EMA 平滑抑制 -0.46 单日负自相关乒乓噪音', () => {
  const noisy = [];
  for (let i = 0; i < 60; i++) noisy.push(15 + (i % 2 === 0 ? 2 : -2));
  const sm = core.smoothEma3(noisy);
  const stdRaw = Math.sqrt(noisy.reduce((a, v) => a + (v - 15) ** 2, 0) / noisy.length);
  const stdSm = Math.sqrt(sm.slice(5).reduce((a, v) => a + (v - 15) ** 2, 0) / (sm.length - 5));
  assert.ok(stdSm < stdRaw * 0.45, `平滑后波动应显著下降: raw=${stdRaw.toFixed(2)}, sm=${stdSm.toFixed(2)}`);
});

// 2. 极端历史新高零相似样本时平滑退化到 OU 基准，不崩且方向向均衡中枢回归
test('溢价创极端历史新高零相似样本时平滑退化到 OU 均值回归基准', () => {
  const rows = [];
  for (let i = 0; i < 90; i++) {
    const p = 12 + Math.sin(i / 4) * 2.5;
    rows.push({ d: makeDate(i), prem: p, sgState: 'paused', amtYi: 4 });
  }
  // 最后一天冲到 32%（远超历史最高 14.5%，硬门禁无匹配）
  rows.push({ d: makeDate(90), prem: 32.0, sgState: 'paused', amtYi: 12 });
  const out = core.analyzePremiumAnalog(rows, { code: '513300', corridor: premiumCorridors['513300'], window: 10, horizon: 5 });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.fallbackMode, 'ou_only');
  assert.strictEqual(out.blendWeights.ou, 1);
  assert.ok(out.verdict.endMidPrem < 32.0, `OU 应向中枢回落，实际 ${out.verdict.endMidPrem}`);
  assert.strictEqual(out.verdict.tone, 'down');
  assert.ok(out.verdict.impliedPriceImpactPct < 0);
});

// 3. NMS 独立波段去重：相邻命中间隔 >= ceil(L * 0.6)
test('NMS 独立波段去重与严格 as-of 防未来函数', () => {
  const rows = [];
  for (let i = 0; i < 120; i++) {
    rows.push({ d: makeDate(i), prem: 14 + Math.sin(i / 3) * 4, sgState: 'paused', amtYi: 5 });
  }
  const out = core.analyzePremiumAnalog(rows, { code: '513300', corridor: premiumCorridors['513300'], window: 10, horizon: 5 });
  assert.strictEqual(out.ok, true);
  const idxMap = new Map(rows.map((r, i) => [r.d, i]));
  const ends = out.analogs.map((a) => idxMap.get(a.end));
  for (let i = 0; i < ends.length; i++) {
    assert.ok(ends[i] <= 119 - 5 - 5, `违反严格 as-of: end=${ends[i]}`);
    for (let j = i + 1; j < ends.length; j++) {
      assert.ok(Math.abs(ends[i] - ends[j]) >= 6, `相邻波段间距过近: ${ends[i]} vs ${ends[j]}`);
    }
  }
});

// 4. 方案 α 正交分解零双重计数校验
test('方案 α 正交分解：QQQ 持平时联合跌幅精确等于纯溢价冲击', () => {
  const etfAnalog = {
    ok: true, spot: 2.765,
    levels: { items: [{ key: 'resistance', pct: 0.8 }, { key: 'fib618', pct: -1.4 }] },
    forecast: { paths: { h: [0, 1, 2, 3, 4, 5], up: [2.765, 2.78, 2.79, 2.80, 2.81, 2.82], mid: [2.765, 2.77, 2.775, 2.78, 2.785, 2.79], down: [2.765, 2.75, 2.74, 2.73, 2.72, 2.71], bandLow: [2.765, 2.75, 2.74, 2.73, 2.72, 2.71], bandHigh: [2.765, 2.78, 2.79, 2.80, 2.81, 2.82] } },
  };
  const qqqAnalog = {
    ok: true, spot: 680,
    forecast: { paths: { h: [0, 1, 2, 3, 4, 5], up: [680, 680, 680, 680, 680, 680], mid: [680, 680, 680, 680, 680, 680], down: [680, 680, 680, 680, 680, 680], bandLow: [680, 680, 680, 680, 680, 680], bandHigh: [680, 680, 680, 680, 680, 680] } },
  };
  const premAnalog = {
    ok: true, currentPrem: 20.0,
    corridor: { warnLine: 16, expandLo: 13.5 },
    levels: { p85: 18, p15: 10, fib618: 15 },
    paths: { h: [0, 1, 2, 3, 4, 5], mid: [20, 19.2, 18.4, 17.6, 16.8, 16.0], bandLow: [20, 18.5, 17.5, 16.5, 15.5, 14.5], bandHigh: [20, 20, 19.5, 19, 18.5, 18] },
  };
  const joint = core.buildOrthogonalJointForecast({ etfAnalog, qqqAnalog, premAnalog });
  assert.strictEqual(joint.assetEndPct, 0);
  // (16 - 20) / 120 = -3.33%
  assert.ok(Math.abs(joint.premImpactPct - (-3.33)) <= 0.02, `premImpact=${joint.premImpactPct}`);
  assert.ok(Math.abs(joint.jointEndPct - joint.premImpactPct) <= 0.05, `jointEnd=${joint.jointEndPct} vs prem=${joint.premImpactPct}`);
  assert.strictEqual(joint.resonance.key, 'double_kill');
});

// 5. 实盘三标的 SQLite dynPremHist 端到端回归
test('实盘 SQLite 三标的（513300 / 513100 / 159509）半参数溢价推演与双口径输出', () => {
  const etf = db.kvGet('etf')?.value;
  if (!etf || !etf.analytics || !Array.isArray(etf.analytics.items)) return;
  for (const a of etf.analytics.items) {
    const rows = (a.dynPremHist || []).map((p) => ({ d: p.d, prem: p.v, sgState: 'paused' }));
    const out = core.analyzePremiumAnalog(rows, {
      code: a.code,
      name: a.shortName || a.code,
      corridor: premiumCorridors[a.code] || {},
      kill5d: a.kill5d,
      window: 10,
      horizon: 5,
    });
    assert.strictEqual(out.ok, true);
    assert.ok(out.ou.halfLifeDays >= 1.5 && out.ou.halfLifeDays <= 15);
    assert.ok(Math.abs(out.verdict.expandProbPct + out.verdict.killProbPct - 100) <= 0.2);
    console.log(`    (${a.code}: cur=${out.currentPrem}%, end5=${out.verdict.endMidPrem}%, impact=${out.verdict.impliedPriceImpactPct}%, killEnd=${out.verdict.killProbPct}%, touch2pp=${out.verdict.touchDrop2ppProbPct}%, eps=${out.independentEpisodes}, ESS=${out.ess}, wA=${out.blendWeights.analog}, HL=${out.ou.halfLifeDays}d)`);
  }
});

// 6. 实盘 513300 + QQQ 正交联合推演校验
test('实盘 513300 + QQQ 正交联合推演端到端校验', () => {
  const etf = db.kvGet('etf')?.value;
  const b513300 = db.barsGet('513300', { freq: '1d', limit: 3500 });
  const bQqq = db.barsGet('QQQ', { freq: '1d', limit: 5000 });
  if (!etf || b513300.length < 100 || bQqq.length < 100) return;
  const a513300 = (etf.analytics.items || []).find((x) => x.code === '513300');
  const etfAn = klineCore.analyzeDailyAnalog(b513300, { symbol: '513300', currency: 'CNY', window: 30, horizon: 15 });
  const qqqAn = klineCore.analyzeDailyAnalog(bQqq, { symbol: 'QQQ', currency: 'USD', window: 30, horizon: 15 });
  const premAn = core.analyzePremiumAnalog((a513300.dynPremHist || []).map((p) => ({ d: p.d, prem: p.v, sgState: 'paused' })), {
    code: '513300', corridor: premiumCorridors['513300'], kill5d: a513300.kill5d, window: 10, horizon: 5,
  });
  const joint = core.buildOrthogonalJointForecast({ etfAnalog: etfAn, qqqAnalog: qqqAn, premAnalog: premAn });
  assert.ok(joint && Number.isFinite(joint.jointEndPrice) && joint.formulaText.includes('资产趋势'));
  console.log(`    (513300 joint: ${joint.formulaText} | ${joint.resonance.label})`);
});

console.log(`\nResult: ${passed} tests passed.`);
