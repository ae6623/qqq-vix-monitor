'use strict';

/**
 * Walk-forward 离线回测与权重校准脚本（零第三方依赖）：
 *   1) 对比基线相似 K 线 vs 频域曲率增强相似 K 线（QQQ / 513100 / 513300 / 159509）
 *   2) Walk-forward 样本外评估 8 维频域曲率极简 Logistic 分类器，并输出校准后的极简权重
 */

const db = require('../lib/db');
const core = require('../lib/strategies/kline-analog-core');
const spec = require('../lib/strategies/spectral-features');

function backtestMicroClassifier(symbol, horizon = 1) {
  const bars = core.normalizeBars(db.barsGet(symbol, { freq: '1d', limit: 3500 }));
  if (bars.length < 180) {
    return { symbol, available: false, bars: bars.length };
  }
  const closes = bars.map((b) => b.close);
  const X = [];
  const y = [];
  const dates = [];

  for (let i = 25; i < bars.length - horizon; i++) {
    const f = spec.extractBarSpectralFeatures(closes.slice(0, i + 1));
    if (!f) continue;
    const futureRet = closes[i + horizon] / closes[i] - 1;
    X.push(f);
    y.push(futureRet > 0 ? 1 : 0);
    dates.push(bars[i].date);
  }

  // Walk-forward expanding window: train on first 60%, re-fit every 60 bars
  const startTest = Math.max(120, Math.floor(X.length * 0.6));
  let tested = 0;
  let correct = 0;
  let baseUp = 0;
  let hiConfTested = 0;
  let hiConfCorrect = 0;
  let model = null;

  for (let i = startTest; i < X.length; i++) {
    if (!model || (i - startTest) % 60 === 0) {
      model = spec.fitRidgeLogistic(X.slice(0, i), y.slice(0, i), { lambda: 2.5, lr: 0.08, epochs: 220 });
    }
    const pred = spec.evalMicroClassifier(X[i], model);
    if (!pred) continue;
    const predUp = pred.probUp >= 0.5 ? 1 : 0;
    tested += 1;
    if (predUp === y[i]) correct += 1;
    if (y[i] === 1) baseUp += 1;
    if (Math.abs(pred.probUp - 0.5) >= 0.06) {
      hiConfTested += 1;
      if (predUp === y[i]) hiConfCorrect += 1;
    }
  }

  // 用全量可用历史拟合最新上线权重（供配置参考）
  const latestModel = spec.fitRidgeLogistic(X, y, { lambda: 2.5, lr: 0.08, epochs: 260 });
  const oosHitPct = tested ? Math.round((correct / tested) * 1000) / 10 : 0;
  const baseHitPct = tested ? Math.round((baseUp / tested) * 1000) / 10 : 0;
  const hiConfHitPct = hiConfTested ? Math.round((hiConfCorrect / hiConfTested) * 1000) / 10 : 0;

  return {
    symbol,
    horizon,
    available: true,
    totalSamples: X.length,
    oosTested: tested,
    oosHitPct,
    baseHitPct,
    oosEdgePp: Math.round((oosHitPct - baseHitPct) * 10) / 10,
    hiConfTested,
    hiConfHitPct,
    latestDate: dates[dates.length - 1],
    latestModel,
  };
}

function backtestAnalogCompare(symbol, spectralWeight) {
  const bars = core.normalizeBars(db.barsGet(symbol, { freq: '1d', limit: 3500 }));
  if (bars.length < 150) return { symbol, available: false, bars: bars.length };
  const feat = core.precomputeDailyFeatures(bars);
  const window = 30;
  const horizon = 5;
  const step = 5;
  const maxAsOf = bars.length - 1 - horizon;
  const minAsOf = Math.max(window + 60, maxAsOf - 260 * step);

  const prevW = core.CFG.daily.spectralWeight;
  core.CFG.daily.spectralWeight = spectralWeight;

  let tested = 0;
  let covered = 0;
  let dirHit = 0;
  let maeModel = 0;
  let maeZero = 0;

  for (let asOf = minAsOf; asOf <= maxAsOf; asOf += step) {
    const res = core.matchDailyAnalogs(bars, feat, { window, horizon, asOfIdx: asOf, decimals: 4 });
    if (!res.paths || res.hits < 3) continue;
    const spot = bars[asOf].close;
    const actualClose = bars[asOf + horizon].close;
    const actualRet = (actualClose / spot - 1) * 100;
    const lo = res.paths.bandLow[horizon];
    const hi = res.paths.bandHigh[horizon];
    const midRet = res.stats.p50Pct;
    tested += 1;
    if (actualClose >= lo && actualClose <= hi) covered += 1;
    if ((midRet >= 0 && actualRet >= 0) || (midRet < 0 && actualRet < 0)) dirHit += 1;
    maeModel += Math.abs(midRet - actualRet);
    maeZero += Math.abs(actualRet);
  }

  core.CFG.daily.spectralWeight = prevW;
  return {
    symbol,
    spectralWeight,
    tested,
    coveragePct: tested ? Math.round((covered / tested) * 1000) / 10 : 0,
    hitPct: tested ? Math.round((dirHit / tested) * 1000) / 10 : 0,
    maeRatio: maeZero > 0 ? Math.round((maeModel / maeZero) * 1000) / 1000 : 1,
  };
}

if (require.main === module) {
  const syms = ['QQQ', '513100', '513300', '159509'];
  console.log('=== 1) Micro Spectral-Curvature Classifier Walk-Forward OOS (horizon=1d) ===');
  for (const s of syms) {
    const r = backtestMicroClassifier(s, 1);
    console.log(s, JSON.stringify({
      available: r.available,
      samples: r.totalSamples,
      oosTested: r.oosTested,
      oosHitPct: r.oosHitPct,
      baseHitPct: r.baseHitPct,
      oosEdgePp: r.oosEdgePp,
      hiConfTested: r.hiConfTested,
      hiConfHitPct: r.hiConfHitPct,
    }));
    if (r.latestModel) {
      console.log(`  model(${s}):`, JSON.stringify(r.latestModel));
    }
  }
}

module.exports = { backtestMicroClassifier, backtestAnalogCompare };
