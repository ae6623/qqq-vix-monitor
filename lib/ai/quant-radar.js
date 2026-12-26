'use strict';

/**
 * 华尔街高级量化补盲雷达门面（lib/ai/quant-radar.js）
 * 编排 lib/ai/brain/{quant-indicators,quant-alerts}.js，对外保持 100% 稳定契约。
 */

const {
  computeStockBondCorr,
  computeMag7Dispersion,
  computeVolTailRisk,
  computeTqqqDrag,
  computeDistributionMicro,
  computeCrossAssetCanaries,
} = require('./brain/quant-indicators');
const { buildQuantAlerts } = require('./brain/quant-alerts');

function buildQuantRadar({ barsMap = null } = {}) {
  const stockBondCorr = computeStockBondCorr(barsMap);
  const mag7Dispersion = computeMag7Dispersion(barsMap);
  const volTailRisk = computeVolTailRisk(barsMap);
  const tqqqDrag = computeTqqqDrag(barsMap);
  const distributionMicro = computeDistributionMicro(barsMap);
  const crossAssetCanaries = computeCrossAssetCanaries(barsMap);

  const cards = [stockBondCorr, mag7Dispersion, volTailRisk, tqqqDrag, distributionMicro];
  const alerts = buildQuantAlerts({ stockBondCorr, mag7Dispersion, tqqqDrag, distributionMicro, crossAssetCanaries });

  return {
    generatedAt: new Date().toISOString(),
    stockBondCorr,
    mag7Dispersion,
    volTailRisk,
    tqqqDrag,
    distributionMicro,
    crossAssetCanaries,
    cards,
    alerts,
    summary: {
      hitCards: cards.filter((c) => c.status === 'hit').length + (crossAssetCanaries.hitCount > 0 ? 1 : 0),
      warnCards: cards.filter((c) => c.status === 'warn').length,
      alertCount: alerts.length,
    },
  };
}

module.exports = {
  buildQuantRadar,
  computeStockBondCorr,
  computeMag7Dispersion,
  computeVolTailRisk,
  computeTqqqDrag,
  computeDistributionMicro,
  computeCrossAssetCanaries,
};
