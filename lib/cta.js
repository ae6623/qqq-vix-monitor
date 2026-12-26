'use strict';

/**
 * CTA（趋势跟踪 / 管理期货）监控：跨资产动量、均线位置、突破通道、
 * ATR 波动率与波动目标仓位权重。
 *
 * 数据源：
 *   - Yahoo Finance 日线（期货连续合约 / 美元指数 / USD/JPY / QQQ）
 *   - FRED HY OAS 与 10Y 国债收益率，作为信用与利率环境辅助
 *
 * 所有数值由公开行情推导，不是任何机构的真实持仓或净值。
 */

const marketHub = require('./data/market-hub');
const { fetchYahooOhlc } = require('./data/yahoo-ohlc');
const db = require('./db');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');
const { atrWilder, rollingLogVolAnn, pearson: sharedPearson } = require('./strategies/indicators');
const { CREDIT_FLOW } = require('./strategies/macro-thresholds');

const KV_KEY = 'cta';
const TTL_MS = 30 * 60 * 1000;
const TARGET_VOL_PCT = 12;

const UNIVERSE = [
  { key: 'es', symbol: 'ES=F', name: '标普 500 期货', assetClass: '股指', riskSign: 1 },
  { key: 'nq', symbol: 'NQ=F', name: '纳指 100 期货', assetClass: '股指', riskSign: 1 },
  { key: 'zb', symbol: 'ZB=F', name: '美债 30Y 期货', assetClass: '利率', riskSign: -1 },
  { key: 'cl', symbol: 'CL=F', name: 'WTI 原油期货', assetClass: '商品', riskSign: 1 },
  { key: 'gc', symbol: 'GC=F', name: '黄金期货', assetClass: '商品', riskSign: -1 },
  { key: 'dx', symbol: 'DX-Y.NYB', name: '美元指数', assetClass: '外汇', riskSign: -1 },
  { key: 'jpy', symbol: 'JPY=X', name: 'USD/JPY', assetClass: '外汇', riskSign: 1 },
];
const SAFE_HAVEN_KEYS = new Set(['zb', 'gc', 'dx']);

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

/** 逐点均线：返回与 closes 等长的数组，前 period-1 个为 null */
function smaSeries(closes, period) {
  const out = new Array(closes.length).fill(null);
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= period) sum -= closes[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcAtr(candles, period = 20) {
  if (!Array.isArray(candles) || candles.length < period + 1) return null;
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const closes = candles.map((c) => c.close);
  const series = atrWilder(highs, lows, closes, period);
  return series[series.length - 1];
}

function calcAnnVol(closes, lookback = 20) {
  if (!Array.isArray(closes) || closes.length < lookback + 1) return null;
  const series = rollingLogVolAnn(closes, lookback);
  return series[series.length - 1];
}

function breakoutOf(candles, period, close) {
  if (candles.length < period + 1) return { signal: '数据不足', high: null, low: null };
  const win = candles.slice(-(period + 1), -1);
  const high = Math.max(...win.map((c) => c.high));
  const low = Math.min(...win.map((c) => c.low));
  const signal = close > high ? `向上突破${period}日高点` : close < low ? `向下跌破${period}日低点` : '区间震荡';
  return { signal, high: round(high, 2), low: round(low, 2) };
}

/* -------- 边际流向：有效仓位的一阶差分 -------- */

/** flow5d：−1.5 ~ +1.5 的仓位变化，>0 净买入（加多/平空），<0 净卖出（减多/加空） */
function flowAction(flow5d) {
  if (flow5d == null) return '数据不足';
  if (flow5d >= 0.25) return '强力买入';
  if (flow5d >= 0.06) return '温和买入';
  if (flow5d <= -0.25) return '强力卖出';
  if (flow5d <= -0.06) return '温和卖出';
  return '观望 / 持仓稳定';
}

/** 归因：趋势分跳动说明是破位/翻多，权重跳动说明是波动率控仓，都没有则不下结论 */
function flowDriver(scoreDiff5d, weightDiff5d) {
  if (scoreDiff5d != null && Math.abs(scoreDiff5d) >= 2) {
    return scoreDiff5d > 0 ? '趋势翻多驱动（突破均线）' : '趋势破位驱动（跌破均线）';
  }
  if (weightDiff5d != null && Math.abs(weightDiff5d) >= 0.08) {
    return weightDiff5d > 0 ? '波动率回落驱动（被动加杠杆）' : '波动率飙升驱动（被动降杠杆）';
  }
  return '无明显调仓';
}

function pearson(x, y) {
  return sharedPearson(x, y, 2);
}

/** 品种与 QQQ 的联动：1日/5日 QQQ 涨跌 + 近 20 日「仓位变化 vs QQQ 日涨跌」相关性 */
function qqqLinkage(item, candles) {
  if (!candles || candles.length < 7) return null;
  const idxOf = new Map();
  candles.forEach((c, i) => idxOf.set(c.date, i));
  let idx = candles.length - 1;
  while (idx >= 0 && candles[idx].date > item.asOf) idx--;
  if (idx < 1) return null;
  const cur = candles[idx];
  const ret = (k) => (idx >= k ? round((cur.close / candles[idx - k].close - 1) * 100, 2) : null);
  const xs = [], ys = [];
  for (const p of item.dpRecent || []) {
    const j = idxOf.get(p.d);
    if (j > 0 && candles[j - 1].close) {
      xs.push(p.dp);
      ys.push(candles[j].close / candles[j - 1].close - 1);
    }
  }
  const corr = xs.length >= 5 ? round(pearson(xs.slice(-20), ys.slice(-20)), 2) : null;
  const qqqRet5dPct = ret(5);
  return {
    asOf: cur.date,
    qqqRet1dPct: ret(1),
    qqqRet5dPct,
    corr20d: corr,
    // 四象限联动只对权益品种（ES/NQ）有意义，其余品种只给相关性不贴状态
    regime: item.assetClass === '股指' ? linkageRegime(item.flow5d, qqqRet5dPct) : null,
  };
}

/** 权益类 CTA 5日流向 × QQQ 5日涨跌 → 四象限联动状态 */
function linkageRegime(flow5d, qqqRet5dPct) {
  if (flow5d == null || qqqRet5dPct == null) return '数据不足';
  if (flow5d > 0.06 && qqqRet5dPct > 0.5) return '顺风助涨';
  if (flow5d < -0.06 && qqqRet5dPct < -0.5) return '共振杀跌';
  if (flow5d < -0.06 && qqqRet5dPct > 0.5) return '被动压制';
  if (flow5d > 0.06 && qqqRet5dPct < -0.5) return '回补托底';
  return '中性震荡';
}

function analyzeAsset(asset, candles) {
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1];
  const ma20 = smaSeries(closes, 20);
  const ma60 = smaSeries(closes, 60);
  const ma120 = smaSeries(closes, 120);
  const i = closes.length - 1;
  const c20 = ma20[i], c60 = ma60[i], c120 = ma120[i];
  const atr20 = calcAtr(candles, 20);
  const annVolPct = calcAnnVol(closes, 20);

  let trendScore = 0;
  if (c20 != null) trendScore += last.close > c20 ? 1 : -1;
  if (c60 != null) trendScore += last.close > c60 ? 1 : -1;
  if (c120 != null) trendScore += last.close > c120 ? 1 : -1;

  const b20 = breakoutOf(candles, 20, last.close);
  const b55 = breakoutOf(candles, 55, last.close);
  const volWeight = annVolPct && annVolPct > 0
    ? round(Math.min(1.5, Math.max(0.2, TARGET_VOL_PCT / annVolPct)), 2)
    : 1;
  const prev5 = candles[Math.max(0, candles.length - 6)];
  const change5dPct = prev5 && prev5.close ? round((last.close / prev5.close - 1) * 100, 2) : null;

  // 逐日有效仓位 = (趋势分 / 3) × 波动权重，用于 1日 / 5日 边际流向
  const scoreAt = (k) => (ma20[k] == null ? 0 : closes[k] > ma20[k] ? 1 : -1)
    + (ma60[k] == null ? 0 : closes[k] > ma60[k] ? 1 : -1)
    + (ma120[k] == null ? 0 : closes[k] > ma120[k] ? 1 : -1);
  const volSeries = rollingLogVolAnn(closes, 20);
  const weightAt = (k) => (volSeries[k] && volSeries[k] > 0
    ? Math.min(1.5, Math.max(0.2, TARGET_VOL_PCT / volSeries[k]))
    : 1);
  const posSeries = closes.map((_, k) => (scoreAt(k) / 3) * weightAt(k));
  const pos = posSeries[i];
  const flow1d = i >= 1 ? pos - posSeries[i - 1] : null;
  const flow5d = i >= 5 ? pos - posSeries[i - 5] : null;
  const scoreDiff5d = i >= 5 ? trendScore - scoreAt(i - 5) : null;
  const weightDiff5d = i >= 5 ? weightAt(i) - weightAt(i - 5) : null;
  const dpRecent = [];
  for (let k = Math.max(1, closes.length - 21); k < closes.length; k++) {
    dpRecent.push({ d: candles[k].date, dp: round(posSeries[k] - posSeries[k - 1], 4) });
  }

  const hist = [];
  for (let k = Math.max(0, candles.length - 320); k < candles.length; k++) {
    hist.push({
      d: candles[k].date,
      v: round(candles[k].close, 2),
      m20: round(ma20[k], 2),
      m60: round(ma60[k], 2),
      m120: round(ma120[k], 2),
    });
  }

  return {
    key: asset.key,
    symbol: asset.symbol,
    name: asset.name,
    assetClass: asset.assetClass,
    asOf: last.date,
    close: round(last.close, 2),
    change5dPct,
    ma20: round(c20, 2),
    ma60: round(c60, 2),
    ma120: round(c120, 2),
    distMa60Pct: c60 ? round((last.close / c60 - 1) * 100, 2) : null,
    atr20: round(atr20, 2),
    annVolPct: round(annVolPct, 2),
    volWeight,
    breakout20: b20.signal,
    breakout55: b55.signal,
    high20: b20.high,
    low20: b20.low,
    trendScore,
    bias: trendScore >= 2 ? '趋势做多' : trendScore <= -2 ? '趋势做空' : '中性观望',
    effectivePos: round(pos, 3),
    flow1d: round(flow1d, 3),
    flow5d: round(flow5d, 3),
    action: flowAction(flow5d),
    driver: flowDriver(scoreDiff5d, weightDiff5d),
    distMa20Pct: c20 ? round((last.close / c20 - 1) * 100, 2) : null,
    hist,
    dpRecent,
  };
}

function macroChange(series) {
  if (!series || !series.length) return null;
  const latest = series[series.length - 1];
  const prev = series[Math.max(0, series.length - 6)];
  return {
    latest: round(latest.value, 2),
    date: latest.date,
    change: prev && prev !== latest ? round(latest.value - prev.value, 2) : null,
  };
}

function fmtSigned(v, d = 2) {
  if (v == null || !Number.isFinite(v)) return '--';
  const r = round(v, d);
  if (r === 0) return (0).toFixed(d);
  return `${r > 0 ? '+' : ''}${r.toFixed(d)}`;
}

/**
 * CTA 当前做多 / 做空趋势判断（四维：均线趋势 + 仓位流向 + 突破通道 + 波动/宏观环境）
 * 全部由现有快照派生，不新增外部数据源。
 */
function buildTrendJudgment(summary, items = [], macro = {}) {
  const sum = summary || {};
  const list = Array.isArray(items) ? items : [];
  const riskSignOf = (x) => (x && Number.isFinite(Number(x.riskSign))
    ? Number(x.riskSign)
    : (SAFE_HAVEN_KEYS.has(x?.key) ? -1 : 1));
  const riskOnItems = list.filter((x) => riskSignOf(x) > 0);
  const safeHavenItems = list.filter((x) => riskSignOf(x) < 0);

  // 风险偏好对齐趋势分：风险资产(ES/NQ/CL/JPY)看涨为正，避险资产(ZB/GC/DX)看涨为负，避免避险资产大涨被误计为权益偏多
  const riskScores = list.filter((x) => Number.isFinite(x?.trendScore)).map((x) => x.trendScore * riskSignOf(x));
  const riskAlignedAvgScore = riskScores.length
    ? round(riskScores.reduce((a, b) => a + b, 0) / riskScores.length, 2)
    : sum.avgTrendScore;
  const riskLongs = list.filter((x) => Number.isFinite(x?.trendScore) && (x.trendScore * riskSignOf(x)) >= 2).length;
  const riskShorts = list.filter((x) => Number.isFinite(x?.trendScore) && (x.trendScore * riskSignOf(x)) <= -2).length;
  const riskNeutrals = Math.max(0, list.length - riskLongs - riskShorts);
  const rawLongs = sum.longs ?? list.filter((x) => x.trendScore >= 2).length;
  const rawShorts = sum.shorts ?? list.filter((x) => x.trendScore <= -2).length;
  const rawAvg = sum.avgTrendScore;

  // 1. 均线趋势结构（区分风险资产 vs 避险资产方向）
  let c1Status = '分化 / 中性', c1Tone = 'warn', c1Vote = 0;
  if (riskAlignedAvgScore == null) { c1Status = '数据不足'; c1Tone = 'flat'; }
  else if (riskAlignedAvgScore >= 1 && riskLongs > riskShorts) { c1Status = '风险偏好偏多'; c1Tone = 'up'; c1Vote = 1; }
  else if (riskAlignedAvgScore <= -1 && riskShorts > riskLongs) { c1Status = '避险 / 偏空占优'; c1Tone = 'down'; c1Vote = -1; }
  const c1 = {
    key: 'maTrend',
    title: '1. 跨资产风险偏好结构',
    status: c1Status,
    tone: c1Tone,
    vote: c1Vote,
    metric: `风险对齐分 ${fmtSigned(riskAlignedAvgScore, 2)}（偏多 ${riskLongs} / 偏空 ${riskShorts} / 中 ${riskNeutrals}；原始多${rawLongs}空${rawShorts}）`,
    rule: '风险资产(ES/NQ/CL/JPY)顺向计分、避险资产(ZB/GC/DX)反向计分；对齐均分 ≥ +1.0 且偏多占优判偏多，≤ −1.0 判偏空',
  };

  // 2. 仓位与边际流向
  const equityItems = list.filter((x) => x.assetClass === '股指');
  const eqPosVals = equityItems.map((x) => x.effectivePos).filter((v) => Number.isFinite(v));
  const equityPos = eqPosVals.length ? round(eqPosVals.reduce((a, b) => a + b, 0) / eqPosVals.length, 2) : null;
  const allPosVals = list.map((x) => x.effectivePos).filter((v) => Number.isFinite(v));
  const avgPos = allPosVals.length ? round(allPosVals.reduce((a, b) => a + b, 0) / allPosVals.length, 2) : null;
  const eqFlow = sum.equityFlow5d;

  let c2Status = '观望 / 稳定', c2Tone = 'flat', c2Vote = 0;
  if (eqFlow == null && equityPos == null) { c2Status = '数据不足'; }
  else if ((eqFlow != null && eqFlow >= 0.06) || (equityPos != null && equityPos >= 0.35 && (eqFlow == null || eqFlow > -0.06))) {
    c2Status = '做多 / 净买入'; c2Tone = 'up'; c2Vote = 1;
  } else if ((eqFlow != null && eqFlow <= -0.06) || (equityPos != null && equityPos <= -0.35 && (eqFlow == null || eqFlow < 0.06))) {
    c2Status = '做空 / 净卖出'; c2Tone = 'down'; c2Vote = -1;
  }
  const c2 = {
    key: 'positioning',
    title: '2. 仓位与 5 日流向',
    status: c2Status,
    tone: c2Tone,
    vote: c2Vote,
    metric: `权益流向 ${fmtSigned(eqFlow, 2)} · 权益仓位 ${fmtSigned(equityPos, 2)}（全市场 ${fmtSigned(avgPos, 2)}）`,
    rule: '权益 5 日流向 ≥ +0.06 或仓位 ≥ +0.35 偏多；反向对称偏空',
  };

  // 3. 突破通道广度（风险资产向上突破 + 避险资产向下突破 = Risk-On，反向 = Risk-Off）
  const bo20Up = sum.breakoutsUp ?? list.filter((x) => String(x.breakout20 || '').startsWith('向上')).length;
  const bo20Down = sum.breakoutsDown ?? list.filter((x) => String(x.breakout20 || '').startsWith('向下')).length;
  const riskBoUp = riskOnItems.filter((x) => String(x.breakout20 || '').startsWith('向上')).length
    + safeHavenItems.filter((x) => String(x.breakout20 || '').startsWith('向下')).length;
  const riskBoDown = riskOnItems.filter((x) => String(x.breakout20 || '').startsWith('向下')).length
    + safeHavenItems.filter((x) => String(x.breakout20 || '').startsWith('向上')).length;
  const bo55Up = list.filter((x) => String(x.breakout55 || '').startsWith('向上')).length;
  const bo55Down = list.filter((x) => String(x.breakout55 || '').startsWith('向下')).length;

  let c3Status = '区间震荡', c3Tone = 'flat', c3Vote = 0;
  if (list.length ? riskBoUp > riskBoDown : bo20Up > bo20Down) { c3Status = '风险资产突破占优'; c3Tone = 'up'; c3Vote = 1; }
  else if (list.length ? riskBoDown > riskBoUp : bo20Down > bo20Up) { c3Status = '避险 / 向下破位占优'; c3Tone = 'down'; c3Vote = -1; }
  const c3 = {
    key: 'breakout',
    title: '3. 突破通道广度',
    status: c3Status,
    tone: c3Tone,
    vote: c3Vote,
    metric: `风险对齐 20日 ↑${riskBoUp} / ↓${riskBoDown}（全品种 ↑${bo20Up} / ↓${bo20Down} · 55日 ↑${bo55Up} / ↓${bo55Down}）`,
    rule: '风险资产向上突破与避险资产向下突破计偏多；反向计偏空',
  };

  // 4. 波动控仓与宏观环境
  const volWeights = list.map((x) => x.volWeight).filter((v) => Number.isFinite(v));
  const avgVolWeight = volWeights.length ? round(volWeights.reduce((a, b) => a + b, 0) / volWeights.length, 2) : null;
  const hy = macro?.hyOas;
  const hyChangeBp = hy && Number.isFinite(hy.change) ? Math.round(hy.change * 100) : null;
  const qqqRegime = sum.qqqRegime || '数据不足';

  let c4Status = '波动中性', c4Tone = 'flat', env = 'neutral';
  if (avgVolWeight == null) { c4Status = '数据不足'; }
  else if (avgVolWeight < 0.65 || (hyChangeBp != null && hyChangeBp > CREDIT_FLOW.HY_OAS_STRESS_5D_BP)) {
    c4Status = '波动 / 信用压制'; c4Tone = 'warn'; env = 'drag';
  } else if (avgVolWeight >= 0.85 && (hyChangeBp == null || hyChangeBp <= 15)) {
    c4Status = '环境顺畅'; c4Tone = 'up'; env = 'smooth';
  }
  const hyText = hyChangeBp == null ? 'HY --' : `HY 5日 ${hyChangeBp > 0 ? '+' : ''}${hyChangeBp}bp`;
  const c4 = {
    key: 'volMacro',
    title: '4. 波动控仓与宏观',
    status: c4Status,
    tone: c4Tone,
    vote: 0,
    metric: `均权 ${avgVolWeight == null ? '--' : avgVolWeight.toFixed(2) + '×'} · ${hyText} · ${qqqRegime}`,
    rule: `均权 ≥ 0.85× 且 HY 未大幅走阔顺畅；均权 < 0.65× 或 HY > +${CREDIT_FLOW.HY_OAS_STRESS_5D_BP}bp 压制杠杆`,
  };

  const dirScore = c1Vote + c2Vote + c3Vote;
  let verdict = '多空分化 / 震荡观望';
  let tone = 'warn';
  if (list.length < 4) {
    verdict = '数据不足';
    tone = 'flat';
  } else if (dirScore >= 2) {
    verdict = env === 'drag' ? '偏多 · 波动压制' : '明确做多趋势';
    tone = env === 'drag' ? 'warn' : 'up';
  } else if (dirScore === 1) {
    verdict = '温和偏多';
    tone = 'up';
  } else if (dirScore <= -2) {
    verdict = env === 'drag' ? '偏空 · 波动压制' : '明确做空趋势';
    tone = env === 'drag' ? 'warn' : 'down';
  } else if (dirScore === -1) {
    verdict = '温和偏空';
    tone = 'down';
  }

  const conclusion = `风险对齐均线${c1Status}（对齐分 ${fmtSigned(riskAlignedAvgScore, 2)}，原始均分 ${fmtSigned(rawAvg, 2)}）、仓位流向${c2Status}（权益 5 日流向 ${fmtSigned(eqFlow, 2)}，权益仓位 ${fmtSigned(equityPos, 2)}）、20 日突破${c3Status}（对齐 ↑${riskBoUp}/↓${riskBoDown}），叠加杠杆环境为「${c4Status}」（均权 ${avgVolWeight == null ? '--' : avgVolWeight.toFixed(2) + '×'}） → 综合判定 CTA 当前处于「${verdict}」（方向票 ${dirScore > 0 ? '+' : ''}${dirScore} / 3）。`;

  // 5. CTA × CFTC 拥挤度与双向轧空/踩踏象限矩阵
  const indicators = [c1, c2, c3, c4];
  const squeezeMatrix = [];
  try {
    const cftcSpec = db.kvGet('cftc-speculative-v1')?.value;
    const bb = db.kvGet('buybacks')?.value;
    const zbItem = list.find((x) => x.symbol === 'ZB=F');
    const nqItem = list.find((x) => x.symbol === 'NQ=F');
    const gcItem = list.find((x) => x.symbol === 'GC=F');
    const clItem = list.find((x) => x.symbol === 'CL=F');
    const cftcItems = Array.isArray(cftcSpec?.items) ? cftcSpec.items : [];
    const findCftc = (re) => cftcItems.find((x) => re.test(`${x.key || ''} ${x.name || ''}`));
    const nqCftc = findCftc(/nasdaq|nq|纳指/i);
    const gcCftc = findCftc(/gold|gc|黄金/i);
    const clCftc = findCftc(/crude|wti|cl|原油/i);

    if (zbItem && bb?.basisTrade) {
      const crowd = bb.basisTrade.shortCrowdPct;
      squeezeMatrix.push({
        asset: '30Y/10Y 美债',
        ctaScore: zbItem.trendScore,
        crowdPct: crowd,
        regime: zbItem.trendScore <= -3 && crowd >= 90 ? '极端空头拥挤（双向轧空/踩踏燃料）' : '中性观察',
        tone: zbItem.trendScore <= -3 && crowd >= 90 ? 'warn' : 'flat',
      });
    }
    for (const [label, ctaIt, cfIt] of [['纳指 NQ', nqItem, nqCftc], ['黄金 GC', gcItem, gcCftc], ['原油 CL', clItem, clCftc]]) {
      if (!ctaIt || !cfIt) continue;
      const pct = cfIt.pctile ?? cfIt.percentile ?? null;
      const extreme = (ctaIt.trendScore >= 2 && pct >= 85) || (ctaIt.trendScore <= -2 && pct <= 15);
      squeezeMatrix.push({
        asset: label,
        ctaScore: ctaIt.trendScore,
        crowdPct: pct,
        regime: extreme ? (ctaIt.trendScore > 0 ? '多头趋势+持仓拥挤（防踩踏）' : '空头趋势+持仓冰点（防轧空）') : '常规持仓区间',
        tone: extreme ? 'warn' : 'flat',
      });
    }
    if (squeezeMatrix.length) {
      const hot = squeezeMatrix.filter((x) => x.tone === 'warn');
      indicators.push({
        key: 'ctaCftcSqueeze',
        title: '5. CTA × CFTC 拥挤与轧空象限',
        status: hot.length ? `${hot.length} 品种极端拥挤` : '持仓结构温和',
        tone: hot.length ? 'warn' : 'up',
        vote: 0,
        metric: squeezeMatrix.map((x) => `${x.asset} CTA:${x.ctaScore} / 拥挤:${x.crowdPct ?? '--'}%`).join(' · '),
        rule: 'CTA 满仓(±3) 叠加 CFTC 持仓极值(≥90% / ≤15%)，极易触发双向暴力轧空或踩踏',
      });
    }
  } catch { /* ignore */ }

  return {
    verdict,
    tone,
    dirScore,
    riskAlignedAvgScore,
    env,
    conclusion,
    squeezeMatrix,
    indicators,
  };
}

function readCtaFallback() {
  const out = {};
  const snap = db.kvGet(KV_KEY)?.value;
  if (!snap || typeof snap !== 'object') return out;
  const toRows = (hist) => (Array.isArray(hist) ? hist : [])
    .map((r) => ({ d: r.d, v: Number(r.v) }))
    .filter((r) => r.d && Number.isFinite(r.v) && r.v > 0);
  for (const it of snap.items || []) {
    if (!it?.symbol || out[it.symbol]) continue;
    const rows = toRows(it.hist);
    if (rows.length) out[it.symbol] = rows;
  }
  if (!out.QQQ) {
    const rows = toRows(snap.qqq);
    if (rows.length) out.QQQ = rows;
  }
  return out;
}

async function collect() {
  const oldSnap = db.kvGet(KV_KEY)?.value || null;
  const oldItems = new Map((oldSnap?.items || []).map((it) => [it.symbol, it]));
  const fallback = readCtaFallback();
  const tasks = [
    ...UNIVERSE.map((asset) => ({ type: 'asset', asset })),
    { type: 'qqq' },
    { type: 'fred', id: 'BAMLH0A0HYM2', label: 'FRED HY OAS' },
    { type: 'fred', id: 'DGS10', label: 'FRED DGS10' },
  ];
  const results = await Promise.allSettled(tasks.map(async (t) => {
    if (t.type === 'asset') {
      const res = await marketHub.getDailyBars(t.asset.symbol, { minRows: 130, fallbackRows: fallback[t.asset.symbol] || null });
      return { asset: t.asset, rows: res.rows, stale: res.stale, error: res.error || '' };
    }
    if (t.type === 'qqq') {
      const res = await marketHub.getDailyBars('QQQ', { minRows: 130, fallbackRows: fallback.QQQ || null });
      return { qqq: res.rows, stale: res.stale, error: res.error || '' };
    }
    const res = await marketHub.getMacroSeries(t.id, { days: 30 });
    return {
      hy: t.id === 'BAMLH0A0HYM2' ? res.rows : null,
      dgs10: t.id === 'DGS10' ? res.rows : null,
    };
  }));
  const errors = [];
  const infoBySym = new Map();
  let qqqCandles = null;
  let hySeries = null;
  let dgs10Series = null;
  results.forEach((r, idx) => {
    const t = tasks[idx];
    if (r.status === 'rejected') {
      const label = t.asset?.symbol || t.label || t.id;
      errors.push(`${label}: ${r.reason?.message || r.reason}`);
      return;
    }
    const v = r.value;
    if (v.asset) {
      infoBySym.set(v.asset.symbol, v);
      if (v.stale && v.error) errors.push(`${v.asset.symbol}: ${v.error}`);
    } else if (v.qqq) {
      qqqCandles = v.qqq;
      if (v.stale && v.error) errors.push(`QQQ: ${v.error}`);
    } else if (v.hy) hySeries = v.hy;
    else if (v.dgs10) dgs10Series = v.dgs10;
  });
  const items = [];
  for (const asset of UNIVERSE) {
    const info = infoBySym.get(asset.symbol);
    if (!info) continue;
    if (info.stale && oldItems.has(asset.symbol)) {
      items.push(oldItems.get(asset.symbol));
      continue;
    }
    try {
      items.push(analyzeAsset(asset, info.rows));
    } catch (e) {
      errors.push(`${asset.symbol}: ${e.message}`);
    }
  }

  if (items.length < 4) throw new Error('CTA 可用品种不足：' + errors.join('; '));

  if (qqqCandles) {
    for (const it of items) it.qqqLinkage = qqqLinkage(it, qqqCandles);
  }

  const avgTrendScore = round(items.reduce((s, x) => s + x.trendScore, 0) / items.length, 2);
  const longs = items.filter((x) => x.trendScore >= 2).length;
  const shorts = items.filter((x) => x.trendScore <= -2).length;

  // 权益类 CTA（ES + NQ）的综合 5 日流向，是与 QQQ 最直接的压力/推力
  const equity = items.filter((x) => x.assetClass === '股指' && x.qqqLinkage);
  const eqFlows = equity.map((x) => x.flow5d).filter((v) => v != null);
  const equityFlow5d = eqFlows.length ? round(eqFlows.reduce((a, b) => a + b, 0) / eqFlows.length, 3) : null;
  const qqqRet5dPct = equity.length ? equity[0].qqqLinkage.qqqRet5dPct : null;
  const equitySignal = equityFlow5d == null
    ? '数据不足'
    : equityFlow5d > 0.06 ? '近期净买入'
      : equityFlow5d < -0.06 ? '近期净卖出' : '仓位平稳';

  const summary = {
    tracked: items.length,
    avgTrendScore,
    longs,
    shorts,
    neutrals: items.length - longs - shorts,
    breakoutsUp: items.filter((x) => x.breakout20.startsWith('向上')).length,
    breakoutsDown: items.filter((x) => x.breakout20.startsWith('向下')).length,
    equityFlow5d,
    equitySignal,
    qqqRet5dPct,
    qqqRegime: linkageRegime(equityFlow5d, qqqRet5dPct),
    regime: avgTrendScore >= 1
      ? '顺势偏多主导'
      : avgTrendScore <= -1 ? '顺势偏空主导' : '跨品种分化 / 震荡',
    regimeNote: avgTrendScore >= 1
      ? '多数品种站上中长均线且向上突破，趋势跟踪策略的风险偏好偏高。'
      : avgTrendScore <= -1
        ? '多数品种跌破中长均线且向下突破，趋势策略偏防御或持有空头。'
        : '多空信号相互抵消，趋势策略最容易在假突破里回撤，仓位应更依赖波动率调节。',
  };

  const macro = {
    hyOas: macroChange(hySeries),
    dgs10: macroChange(dgs10Series),
  };
  const trendJudgment = buildTrendJudgment(summary, items, macro);
  const qqq = qqqCandles
    ? qqqCandles.slice(-320).map((c) => ({ d: c.date, v: round(c.close, 2) }))
    : [];
  const asOfList = items.map((x) => x.asOf).filter(Boolean).sort();
  return {
    generatedAt: new Date().toISOString(),
    asOf: asOfList.length ? asOfList[asOfList.length - 1] : null,
    summary,
    trendJudgment,
    macro,
    qqq,
    items,
    errors,
  };
}

function normalizeCtaSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  let out = snap;
  let qqqLocal = null;
  if (!Array.isArray(out.qqq) || out.qqq.length === 0) {
    qqqLocal = getLocalSeries('QQQ', { limit: 320 });
    if (qqqLocal.length) out = { ...out, qqq: qqqLocal };
  }
  if (qqqLocal && qqqLocal.length >= 7 && Array.isArray(out.items)) {
    const candles = qqqLocal.map((p) => ({ date: p.d, close: p.v }));
    let itemsChanged = false;
    const items = out.items.map((it) => {
      if (!it || it.qqqLinkage) return it;
      const linkage = qqqLinkage(it, candles);
      if (!linkage) return it;
      itemsChanged = true;
      return { ...it, qqqLinkage: linkage };
    });
    if (itemsChanged) {
      out = { ...out, items };
      if (out.summary) {
        const equity = items.filter((x) => x.assetClass === '股指' && x.qqqLinkage);
        const qqqRet5dPct = equity.length ? equity[0].qqqLinkage.qqqRet5dPct : null;
        const equityFlow5d = out.summary.equityFlow5d;
        const equitySignal = equityFlow5d == null ? '数据不足'
          : equityFlow5d > 0.06 ? '近期净买入'
            : equityFlow5d < -0.06 ? '近期净卖出' : '仓位平稳';
        const summary = { ...out.summary, equitySignal, qqqRet5dPct, qqqRegime: linkageRegime(equityFlow5d, qqqRet5dPct) };
        out = { ...out, summary, trendJudgment: buildTrendJudgment(summary, items, out.macro) };
      }
    }
  }
  if (!out.trendJudgment && out.summary && Array.isArray(out.items)) {
    out = { ...out, trendJudgment: buildTrendJudgment(out.summary, out.items, out.macro) };
  }
  return out;
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: 'CTA监控',
  collect,
  validate: (v) => !!(v && Array.isArray(v.items)),
  normalize: normalizeCtaSnapshot,
});

function warmupCta() {
  return cache.warmup();
}

async function getCta({ force = false } = {}) {
  return cache.get({ force });
}

module.exports = { getCta, warmupCta, collect, buildTrendJudgment, fetchYahooOhlc, KV_KEY, TTL_MS };
