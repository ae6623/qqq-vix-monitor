'use strict';

/**
 * 华尔街 CIO 跨市场联动大脑门面（lib/ai/cio-desk.js）
 * 编排 lib/ai/brain/{macro-regime,contagion,allocator}.js 与 lib/ai/quant-radar.js，保持 100% 向后兼容。
 */

const { buildMacroRegime } = require('./brain/macro-regime');
const { buildContagionChains } = require('./brain/contagion');
const { buildCioAllocation, buildScenarioPlaybook } = require('./brain/allocator');
const { buildQuantRadar } = require('./quant-radar');

function buildCioDesk({ world, radar, liq, fed, bb, vol, comm, cta, etfRaw, m5, q3, barsMap } = {}) {
  const macroRegime = buildMacroRegime({ liq, fed, comm, world });
  const contagionChains = buildContagionChains({ liq, bb, vol, cta, etfRaw, m5 });
  const cioAllocation = buildCioAllocation({ world, radar, m5, q3, etfRaw, macroRegime, contagionChains });
  const scenarioPlaybook = buildScenarioPlaybook({ radar, m5, q3, etfRaw, liq });
  const quantRadar = buildQuantRadar({ barsMap: barsMap || null });

  const contagionAlerts = contagionChains
    .filter((c) => c.status === 'hit')
    .map((c) => ({
      id: `mkt:cio:${c.id}`,
      track: 'market',
      line: 'macro',
      severity: c.score >= 80 ? 'P0' : 'P1',
      title: `华尔街跨市场暗线预警：${c.name}（压力 ${c.score}/100）`,
      summary: c.mechanism,
      score: c.score,
      threshold: c.triggerWatch,
      evidenceChain: [
        {
          step: 1, stage: c.tag, assetId: c.lineageAssetId, metric: c.name,
          value: c.reading, rule: `压力分 ${c.score}/100`, status: 'hit',
          contribution: '跨资产暗线主因', navHref: c.navHref,
        },
        {
          step: 2, stage: '宏观政体背景', assetId: 'std.macro.liquidity', metric: macroRegime.name,
          value: macroRegime.decomposition.driverNote,
          rule: `增长 ${macroRegime.growthScore} / 利率压 ${macroRegime.ratePressureScore}`,
          status: macroRegime.status, contribution: '背景约束', navHref: '/liquidity#liqCurve',
        },
      ],
      counterEvidence: [
        `当前统一配仓引擎已自动约束美股目标敞口至 ${cioAllocation.recommendedUsBeta.toFixed(2)}x（Vol-Target 参考 ${cioAllocation.volTargetReferenceBeta.toFixed(2)}x）`,
      ],
      recommendedActions: [cioAllocation.usAccountDirective, c.triggerWatch],
      navHref: c.navHref,
      lineageAssetId: c.lineageAssetId,
    }));

  return {
    macroRegime,
    contagionChains,
    cioAllocation,
    scenarioPlaybook,
    quantRadar,
    hiddenAlerts: [...contagionAlerts, ...(quantRadar.alerts || [])],
  };
}

module.exports = {
  buildCioDesk,
  buildMacroRegime,
  buildContagionChains,
  buildCioAllocation,
  buildScenarioPlaybook,
};
