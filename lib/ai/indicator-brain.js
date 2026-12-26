'use strict';

/**
 * AI-Native 指标大脑统一门面（lib/ai/indicator-brain.js）
 * 编排 lib/ai/brain/{chains,alerts,report}.js 与 lib/ai/cio-desk.js，对外保持 100% 稳定契约。
 */

const db = require('../db');
const dataBus = require('../data/data-bus');
const { buildWorldState } = require('../data/fact-snapshot');
const { buildRetreatRadar } = require('../strategies/retreat-radar');
const { buildCioDesk } = require('./cio-desk');
const { buildQqqAlertChain, buildEtfAlertChain } = require('./brain/chains');
const { buildMarketAlerts, mergeAndRankAlerts } = require('./brain/alerts');
const { buildExecutiveReport } = require('./brain/report');

function buildIndicatorBrain(opts = {}) {
  const world = opts.world || buildWorldState();
  const radar = opts.radar || buildRetreatRadar();
  const read = (key, assetId) => (opts[key] !== undefined ? opts[key] : dataBus.readAsset(assetId).data);

  const liq = read('liq', 'std.macro.liquidity');
  const fed = read('fed', 'std.macro.fed');
  const bb = read('bb', 'std.macro.buybacks');
  const comm = read('comm', 'std.macro.commodities');
  const lead = read('lead', 'std.leading.structure');
  const vol = read('vol', 'std.vol.snapshot');
  const etfRaw = read('etfRaw', 'std.etf.nasdaq_core');
  const cta = read('cta', 'derived.cta');
  const rally = read('rally', 'derived.rally_driver');
  const m5 = read('m5', 'derived.m5_state');
  const q3 = read('q3', 'derived.qqq_top3');
  const cdQqq = opts.cdQqq !== undefined ? opts.cdQqq : (db.kvGet('chandong-sym-QQQ')?.value || null);
  const retail = read('retail', 'std.sentiment.retail_guba');

  const qqqChain = buildQqqAlertChain({ radar, world, liq, lead, vol, cta, rally, q3, cdQqq });
  const etfChain = buildEtfAlertChain({ etfRaw, world, radar });
  const cioDesk = buildCioDesk({ world, radar, liq, fed, bb, vol, comm, cta, etfRaw, m5, q3 });

  const baseAlerts = buildMarketAlerts({ radar, world, etfRaw, rally, retail });
  const marketAlerts = mergeAndRankAlerts(baseAlerts, cioDesk.hiddenAlerts);
  const executiveReport = buildExecutiveReport({ qqqChain, etfChain, marketAlerts, radar, world, cioDesk });

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    asOf: world.asOf,
    day: world.day,
    session: world.session,
    qqqChain,
    etfChain,
    cioDesk,
    marketAlerts,
    executiveReport,
    summary: {
      qqqStatus: qqqChain.status,
      etfStatus: etfChain.status,
      retreatScore: radar?.totalScore ?? null,
      retreatTier: radar?.tier?.pill || '--',
      macroRegimeKey: cioDesk.macroRegime.key,
      macroRegimeName: cioDesk.macroRegime.name,
      cioTargetBeta: cioDesk.cioAllocation.recommendedUsBeta,
      cioVolRefBeta: cioDesk.cioAllocation.volTargetReferenceBeta,
      hiddenStressHits: (cioDesk.contagionChains || []).filter((c) => c.status === 'hit').length,
      p0Alerts: executiveReport.alertCounts.p0,
      p1Alerts: executiveReport.alertCounts.p1,
      totalMarketAlerts: marketAlerts.length,
      opsStaleCount: (world?.opsHealth?.staleCoreModules || []).length,
    },
  };
}

module.exports = {
  buildIndicatorBrain,
  buildQqqAlertChain,
  buildEtfAlertChain,
  buildMarketAlerts,
  buildExecutiveReport,
};
