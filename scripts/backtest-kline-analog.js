'use strict';

/**
 * Walk-forward 离线自检脚本（Design §4.5）：
 * 对 QQQ（及已落库 ETF）日 K 取最近 asOfCount=500 个 as-of 点（步长 5），
 * 只用 as-of 之前数据跑匹配，计算 P25-P75 覆盖率、方向命中率 vs 全样本基准、MAE 比，
 * 并写入 SQLite kv('kline-analog-calibration:{symbol}:{window}:{horizon}')。
 */

const db = require('../lib/db');
const core = require('../lib/strategies/kline-analog-core');

function runCalibration(symbol = 'QQQ', window = 30, horizon = core.CFG.daily.defaultHorizon, opts = {}) {
  const bars = core.normalizeBars(db.barsGet(symbol, { freq: '1d', limit: 5500 }));
  if (bars.length < window + horizon + 60) {
    return null;
  }
  const feat = core.precomputeDailyFeatures(bars);
  const step = opts.step || core.CFG.backtest.step;
  const maxAsOf = bars.length - 1 - horizon;
  const minAsOf = Math.max(window + 60, maxAsOf - (opts.asOfCount || core.CFG.backtest.asOfCount) * step);

  let tested = 0;
  let covered = 0;
  let dirHit = 0;
  let baseUp = 0;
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
    if (actualRet > 0) baseUp += 1;
    maeModel += Math.abs(midRet - actualRet);
    maeZero += Math.abs(actualRet);
  }

  if (!tested) return null;
  const cal = {
    symbol,
    window,
    horizon,
    asOfCount: tested,
    coveragePct: Math.round((covered / tested) * 1000) / 10,
    hitPct: Math.round((dirHit / tested) * 1000) / 10,
    baseHitPct: Math.round((baseUp / tested) * 1000) / 10,
    maeRatio: maeZero > 0 ? Math.round((maeModel / maeZero) * 1000) / 1000 : 1,
    weak: (maeZero > 0 && (maeModel / maeZero) > 1.05) || (covered / tested) < 0.30 || (covered / tested) > 0.70,
    computedAt: new Date().toISOString(),
  };
  db.kvSet(`kline-analog-calibration:${symbol}:${window}:${horizon}`, cal);
  return cal;
}

if (require.main === module) {
  const syms = process.argv.slice(2);
  const targets = syms.length ? syms : ['QQQ'];
  for (const sym of targets) {
    const t0 = Date.now();
    const cal = runCalibration(sym, 30);
    console.log(`[backtest] ${sym} (${Date.now() - t0}ms):`, JSON.stringify(cal));
  }
}

module.exports = { runCalibration };
