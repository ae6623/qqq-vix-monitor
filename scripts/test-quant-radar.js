'use strict';

/**
 * 离线单测：华尔街高级量化补盲雷达（lib/ai/quant-radar.js）
 */

const assert = require('assert');
const {
  buildQuantRadar,
  computeStockBondCorr,
  computeTqqqDrag,
  computeDistributionMicro,
} = require('../lib/ai/quant-radar');
const { buildIndicatorBrain } = require('../lib/ai/indicator-brain');
const autopilot = require('../lib/ai/autopilot');

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e.message });
    console.error(`FAIL  ${name}\n      ${e.message}`);
  }
}

function synthBars(rets, base = 100, vols = null) {
  const out = [];
  let px = base;
  const t0 = Date.UTC(2026, 0, 1);
  for (let i = 0; i < rets.length; i++) {
    px = px * (1 + rets[i]);
    const d = new Date(t0 + i * 86400000).toISOString().slice(0, 10);
    out.push({ date: d, close: px, volume: vols ? vols[i] : 1000000 });
  }
  return out;
}

(async () => {
  await test('股债动态相关性准确区分正相关同杀与负相关对冲政体', () => {
    const qRets = Array.from({ length: 70 }, (_, i) => (i % 2 === 0 ? 0.012 : -0.01));
    const posTlt = synthBars(qRets.map((r) => r * 0.8));
    const negTlt = synthBars(qRets.map((r) => -r * 0.8));
    const qqq = synthBars(qRets);

    const pos = computeStockBondCorr({ QQQ: qqq, TLT: posTlt });
    assert.strictEqual(pos.status, 'hit');
    assert(pos.corr60 >= 0.8, `期望正相关 >= 0.8，实际 ${pos.corr60}`);

    const neg = computeStockBondCorr({ QQQ: qqq, TLT: negTlt });
    assert.strictEqual(neg.status, 'ok');
    assert(neg.corr60 <= -0.8, `期望负相关 <= -0.8，实际 ${neg.corr60}`);
  });

  await test('TQQQ 波动率损耗测算器在高波动震荡下精准捕获 3σ² 损耗与负滑点', () => {
    // 每天交替 +3% / -2.91%（震荡零涨幅，但高波动导致 3x 持续失血）
    const qRets = Array.from({ length: 70 }, (_, i) => (i % 2 === 0 ? 0.03 : -0.0291));
    const tRets = qRets.map((r) => r * 3);
    const drag = computeTqqqDrag({ QQQ: synthBars(qRets, 500), TQQQ: synthBars(tRets, 50) });
    assert.strictEqual(drag.status, 'hit');
    assert(drag.theoreticalAnnualDecayPct >= 40, `高波震荡下理论损耗应 >=40%，实际 ${drag.theoreticalAnnualDecayPct}`);
    assert(drag.slippage60Pp < -5, `60日滑点应显著为负，实际 ${drag.slippage60Pp}`);
  });

  await test('O\'Neil 25日机构派发日计数精准识别放量下跌 ≥6 天高危红线', () => {
    const qRets = Array.from({ length: 40 }, (_, i) => (i >= 20 && i % 2 === 0 ? -0.008 : 0.004));
    const vols = Array.from({ length: 40 }, (_, i) => (i >= 20 && i % 2 === 0 ? 5000000 : 2000000));
    const micro = computeDistributionMicro({ QQQ: synthBars(qRets, 600, vols), SPY: synthBars(qRets.map((r) => r * 0.5), 500) });
    assert.strictEqual(micro.status, 'hit');
    assert(micro.distDays25 >= 6, `应检出 >=6 个派发日，实际 ${micro.distDays25}`);
  });

  await test('真实物理 SQLite 底仓全量产出 6 项指标、USD/JPY 补盲并与大脑/哨兵闭合', async () => {
    const qr = buildQuantRadar();
    assert.strictEqual(qr.cards.length, 5);
    assert.strictEqual(qr.crossAssetCanaries.items.length, 5);
    const jpy = qr.crossAssetCanaries.items.find((x) => x.id === 'usdjpy');
    assert(jpy && jpy.latest > 100 && jpy.status !== 'missing', `USD/JPY 应由物理底仓补盲成功，实际 ${JSON.stringify(jpy)}`);

    const brain = buildIndicatorBrain();
    assert(brain.cioDesk && brain.cioDesk.quantRadar);
    assert(brain.executiveReport.markdown.includes('华尔街量化微结构补盲'));

    const askRes = await autopilot.askQuestion('现在股债相关性、TQQQ 波动损耗和 O\'Neil 派发日怎么样？', { persist: false });
    assert.strictEqual(askRes.ok, true);
    assert(JSON.stringify(askRes.answer).includes('量化微结构补盲'));
  });

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n共 ${results.length} 项测试：通过 ${results.length - failed}，失败 ${failed}`);
  process.exit(failed ? 1 : 0);
})();
