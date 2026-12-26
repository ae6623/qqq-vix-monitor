'use strict';

/**
 * 离线单测：华尔街 CIO 跨市场联动大脑（lib/ai/cio-desk.js）与指标大脑/哨兵联动
 */

const assert = require('assert');
const { buildCioDesk, buildMacroRegime, buildContagionChains, buildCioAllocation, buildScenarioPlaybook } = require('../lib/ai/cio-desk');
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

(async () => {
  await test('宏观政体四象限准确识别高实利锁顶与滞胀/衰退政体', () => {
    const cap = buildMacroRegime({
      liq: {
        curve: [
          { key: 'y_10y', latest: 5.02 },
          { key: 'tips_10y', latest: 2.86 },
          { key: 'bei_10y', latest: 2.16 },
          { key: 'y_2s10s', latest: 17 },
        ],
        credit: [
          { key: 'hy_oas', latest: 355 },
          { key: 'ccc_oas', latest: 13.3 },
        ],
        rows: [{ key: 'net', latest: 5890 }, { key: 'sofr_iorb', latest: 4 }],
      },
      fed: { verdict: { sahmTriggered: false } },
      comm: { verdict: { indicators: [{ key: 'growth', vote: 0 }, { key: 'energy', vote: 0 }] } },
      world: { coreSignals: { fed_policy: { sahmTriggered: false } } },
    });
    assert.strictEqual(cap.key, 'reflation_cap');
    assert.strictEqual(cap.quadrants.filter((q) => q.active).length, 1);
    assert(cap.decomposition.driverNote.includes('实际利率 2.86%'));

    const crunch = buildMacroRegime({
      liq: {
        curve: [{ key: 'y_10y', latest: 3.8 }, { key: 'tips_10y', latest: 1.5 }, { key: 'bei_10y', latest: 1.9 }, { key: 'y_2s10s', latest: -30 }],
        credit: [{ key: 'hy_oas', latest: 540 }],
        rows: [],
      },
      fed: { verdict: { sahmTriggered: true } },
      comm: { verdict: { indicators: [{ key: 'growth', vote: -1 }] } },
      world: { coreSignals: { fed_policy: { sahmTriggered: true } } },
    });
    assert.strictEqual(crunch.key, 'deflation_crunch');
  });

  await test('5 条跨市场暗线准确捕捉负 VRP 暗雷并避免 MOVE 低位时过度触发基差 P0', () => {
    const chains = buildContagionChains({
      liq: {
        rows: [{ key: 'sofr_iorb', latest: 4 }, { key: 'sofr_effr', latest: 5 }, { key: 'net', change: 14.8 }, { key: 'wresbal', latest: 2995 }],
        curve: [{ key: 'y_10y', latest: 5.02 }],
        credit: [{ key: 'hy_oas', latest: 355 }, { key: 'ccc_oas', latest: 13.32 }],
        carry: [{ key: 'carry_2y', latest: 298, change: 13 }],
      },
      bb: { basisTrade: { shortCrowdPct: 99, items: [{}, {}, { value: '82.7' }] } },
      vol: { spot: { '^VIX': { price: 14.82 }, '^VVIX': { price: 79.1 } }, term: { ratio3m: 0.79 }, verdict: { vrpQqq: -9.08 } },
      cta: { items: [{ symbol: 'ZB=F', trendScore: -3 }, { symbol: 'NQ=F', trendScore: 1 }, { symbol: 'ES=F', trendScore: -1 }], summary: { avgTrendScore: -0.43 } },
      etfRaw: { etfs: [{ code: '513100', premiumPct: 20.3 }, { code: '513300', premiumPct: 18.8 }, { code: '159509', premiumPct: 40.6 }] },
      m5: { market: { tqqq: { vol30: 109.1 } } },
    });
    assert.strictEqual(chains.length, 5);
    const vrp = chains.find((c) => c.id === 'chain_vrp_shadow');
    const basis = chains.find((c) => c.id === 'chain_basis_unwind');
    assert.strictEqual(vrp.status, 'hit');
    assert(vrp.score >= 80);
    assert.strictEqual(basis.status, 'warn', `MOVE 82.7 时基差应保持 warn 而非过早 hit，实际 ${basis.score}/${basis.status}`);
  });

  await test('机构级统一配仓与双杀压力测试矩阵计算严谨无 NaN', () => {
    const desk = buildCioDesk({
      world: { coreSignals: { m5_tier: { tier: 3, qqqBeta: 1.0 }, qqq_top3: { avgExposurePct: 100, resonance: '3/3_buy' }, cta_trend: { signal: 'bullish', verdict: '做多' } } },
      radar: { totalScore: 61, snapshotSummary: { qqqClose: 680.84, qqqMa200: 686.6, qqqMa20: 657.0, qqqVol30: 36.4 } },
      etfRaw: { etfs: [{ code: '513100', premiumPct: 20.33 }, { code: '513300', premiumPct: 18.84 }, { code: '159509', premiumPct: 40.56 }] },
      liq: { curve: [{ key: 'y_10y', latest: 5.02 }, { key: 'tips_10y', latest: 2.86 }, { key: 'bei_10y', latest: 2.16 }], credit: [{ key: 'hy_oas', latest: 355 }], rows: [] },
    });
    assert.strictEqual(desk.cioAllocation.recommendedUsBeta, 1.0);
    assert(desk.cioAllocation.volTargetReferenceBeta < 0.8, '高波动时 Vol-Target 弹性参考应自动压缩');
    assert.strictEqual(desk.cioAllocation.etfActions.length, 3);
    assert.strictEqual(desk.scenarioPlaybook.stressMatrix.length, 4);
    const pullback = desk.scenarioPlaybook.stressMatrix.find((s) => s.id === 'rate_cap_pullback');
    assert(pullback.etf513100Pct < pullback.qqqPct, '高溢价回调情景下 513100 跌幅应深于 QQQ 现货（双杀效应）');
    assert(pullback.etf159509Pct < pullback.etf513100Pct, '超高溢价 159509 双杀跌幅应更深');
  });

  await test('IndicatorBrain 与 AI 哨兵问答完成全链路双向集成', async () => {
    const brain = buildIndicatorBrain();
    assert(brain.cioDesk && brain.cioDesk.macroRegime && brain.cioDesk.cioAllocation);
    assert(brain.summary.macroRegimeName);
    assert(brain.executiveReport.markdown.includes('华尔街 CIO 宏观拆解与跨市场暗线'));

    const askRes = await autopilot.askQuestion('现在处于什么宏观政体？CIO 统一配仓建议几成仓？有哪些跨市场暗线？', { persist: false });
    assert.strictEqual(askRes.ok, true);
    const txt = JSON.stringify(askRes.answer);
    assert(txt.includes('华尔街 CIO 政体') && txt.includes('统一配仓指令'), 'AI 哨兵问答应直接引用 CIO Desk 实时数据');
  });

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n共 ${results.length} 项测试：通过 ${results.length - failed}，失败 ${failed}`);
  process.exit(failed ? 1 : 0);
})();
