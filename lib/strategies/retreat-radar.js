'use strict';

/**
 * 策略与风控模块 ② · 本次反弹撤退雷达（Rebound Retreat Radar）
 *
 * 全维度坚持「真实源优先 + 缺数诚实标注」原则：
 * - 维度 1–4 宏观/技术/微观/溢价/CFTC：直读本地 SQLite KV 实时缓存
 * - 维度 5 情绪反指：
 *   1) 中国境内直连东方财富股吧（usQQQ/usTQQQ，lib/retail-sentiment.js，30m 缓存，失败可选降级 ApeWisdom）
 *   2) CNN 官方 put_call_options 子项（CBOE 5 日期权 Put/Call 极端贪婪，零新增请求）
 *   3) CNN 恐慌贪婪总指数
 * - 任何底层指标缺失一律返回 status: 'missing'（前端显式标「◌ 数据欠缺」，绝不假装「未触发/安全」）
 * - 个人两融维保/杠杆属私有账户信息，未由用户填写时默认返回 status: 'unconfigured'（前端标「◌ 未配置」）
 */

const db = require('../db');
const dataBus = require('../data/data-bus');
const { peekRetailSentiment } = require('../retail-sentiment');

const DEFAULT_USER_CONFIG = {
  marginRatioPct: null,
  leverageX: null,
};

const TIERS = [
  {
    id: 'green',
    name: '绿灯进攻',
    shortName: '绿灯进攻',
    pill: '绿灯 · 顺势进攻',
    range: '0–34',
    leverageHint: '1.5–1.8x',
    min: 0,
    max: 34,
    tone: 'ok',
  },
  {
    id: 'amber',
    name: '橙灯压融',
    shortName: '橙灯压融',
    pill: '橙灯 · 压降融资',
    range: '35–59',
    leverageHint: '≤1.15x',
    min: 35,
    max: 59,
    tone: 'warn',
  },
  {
    id: 'red',
    name: '红灯清融',
    shortName: '红灯清融',
    pill: '红灯 · 清零融资',
    range: '60–74',
    leverageHint: '守 1.0x',
    min: 60,
    max: 74,
    tone: 'danger',
  },
  {
    id: 'black',
    name: '黑灯对冲',
    shortName: '黑灯对冲',
    pill: '黑灯 · 减仓对冲',
    range: '75+',
    leverageHint: '减仓/短债',
    min: 75,
    max: 100,
    tone: 'critical',
  },
];

const RATING_CN_SHORT = {
  'extreme fear': '极度恐惧',
  fear: '恐惧',
  neutral: '中性',
  greed: '贪婪',
  'extreme greed': '极度贪婪',
};

function num(v, fallback = null) {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function r1(v) {
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}

function r2(v) {
  return Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function kvVal(key) {
  const row = db.kvGet(key);
  return row && row.value ? row.value : null;
}

function sanitizeUserConfig(input) {
  const src = input && typeof input === 'object' ? input : {};
  const rawMargin = num(src.marginRatioPct, null);
  const rawLev = num(src.leverageX, null);
  return {
    marginRatioPct: rawMargin !== null ? r1(clamp(rawMargin, 100, 999)) : null,
    leverageX: rawLev !== null ? r2(clamp(rawLev, 0.5, 3.0)) : null,
  };
}

function computeAnnualizedVol(closes, windowSize = 30) {
  if (!Array.isArray(closes) || closes.length < windowSize + 1) return null;
  const slice = closes.slice(-(windowSize + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i += 1) {
    if (slice[i - 1] > 0 && slice[i] > 0) {
      rets.push(Math.log(slice[i] / slice[i - 1]));
    }
  }
  if (rets.length < 10) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance * 252) * 100;
}

function mergeQqqBars(slBars, dailyCloses) {
  const map = new Map();
  if (Array.isArray(slBars)) {
    for (const row of slBars) {
      const d = String((row && row.date) || '').slice(0, 10);
      const c = num(row && (row.adjClose || row.close));
      const rawClose = num(row && row.close, c);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && c > 0) {
        map.set(d, { date: d, close: rawClose, adjClose: c });
      }
    }
  }
  if (dailyCloses && typeof dailyCloses === 'object') {
    for (const [d, v] of Object.entries(dailyCloses)) {
      const c = num(v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && c > 0) {
        if (!map.has(d)) map.set(d, { date: d, close: c, adjClose: c });
        else {
          const prev = map.get(d);
          prev.close = c;
          prev.adjClose = c;
        }
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
}

function computeReboundBacktest(qqqBars) {
  const fallback = {
    available: false,
    yearSpan: '2017–2026',
    years: 0,
    sampleCount: 0,
    safeWinRatePct: null,
    safeWins: 0,
    safeTotal: 0,
    safeAvgGainPct: null,
    redAvoidRatePct: null,
    redAvoidHits: 0,
    redAvoidTotal: 0,
    redAvgDipPct: null,
    dynamicMddPct: null,
    static18xMddPct: null,
    dynamicCalmar: null,
    static18xCalmar: null,
    dynamicCagrPct: null,
    base1xCagrPct: null,
  };
  if (!Array.isArray(qqqBars) || qqqBars.length < 260) return fallback;

  const prices = qqqBars.map((b) => b.adjClose);
  const dates = qqqBars.map((b) => b.date);
  const n = prices.length;

  const ma20 = new Array(n).fill(null);
  const ma60 = new Array(n).fill(null);
  const ma200 = new Array(n).fill(null);
  const vol30 = new Array(n).fill(null);
  const dd60 = new Array(n).fill(0);
  const logRet = new Array(n).fill(0);

  let sum20 = 0;
  let sum60 = 0;
  let sum200 = 0;
  for (let i = 0; i < n; i += 1) {
    const p = prices[i];
    sum20 += p;
    sum60 += p;
    sum200 += p;
    if (i >= 20) sum20 -= prices[i - 20];
    if (i >= 60) sum60 -= prices[i - 60];
    if (i >= 200) sum200 -= prices[i - 200];
    if (i >= 19) ma20[i] = sum20 / 20;
    if (i >= 59) ma60[i] = sum60 / 60;
    if (i >= 199) ma200[i] = sum200 / 200;

    if (i > 0 && prices[i - 1] > 0) {
      logRet[i] = Math.log(p / prices[i - 1]);
    }
    if (i >= 30) {
      let m = 0;
      for (let j = i - 29; j <= i; j += 1) m += logRet[j];
      m /= 30;
      let v = 0;
      for (let j = i - 29; j <= i; j += 1) v += (logRet[j] - m) ** 2;
      vol30[i] = Math.sqrt((v / 29) * 252) * 100;
    }
    if (i >= 60) {
      let hi = p;
      for (let j = i - 59; j <= i; j += 1) {
        if (prices[j] > hi) hi = prices[j];
      }
      dd60[i] = hi > 0 ? ((p / hi) - 1) * 100 : 0;
    }
  }

  let startIdx = dates.findIndex((d) => d >= '2017-01-01');
  if (startIdx < 200) startIdx = 200;
  if (startIdx >= n - 40) return fallback;

  const dailyRisk = new Array(n).fill(20);
  for (let i = startIdx; i < n; i += 1) {
    let s = 12;
    const p = prices[i];
    const m20 = ma20[i];
    const m60 = ma60[i];
    const m200 = ma200[i];
    const v30 = vol30[i] || 18;
    const d60 = dd60[i];

    if (m200 && p < m200) s += 24;
    else if (m200 && p < m200 * 1.02) s += 8;
    if (m60 && p < m60) s += 12;
    if (m20 && p < m20) s += 6;
    if (m60 && m200 && m60 < m200) s += 10;

    if (v30 >= 32) s += 22;
    else if (v30 >= 25) s += 14;
    else if (v30 >= 20) s += 6;

    if (d60 <= -15) s += 10;
    else if (d60 <= -8) s += 5;

    dailyRisk[i] = clamp(Math.round(s), 0, 100);
  }

  const samples = [];
  let lastSampleIdx = -999;
  for (let i = startIdx; i < n - 30; i += 1) {
    if (i - lastSampleIdx < 22) continue;
    let minDd = 0;
    let minPrice = Infinity;
    for (let j = Math.max(startIdx, i - 20); j <= i; j += 1) {
      if (dd60[j] < minDd) minDd = dd60[j];
      if (prices[j] < minPrice) minPrice = prices[j];
    }
    if (minDd > -5.0 || !Number.isFinite(minPrice) || minPrice <= 0) continue;
    const reboundPct = ((prices[i] / minPrice) - 1) * 100;
    if (reboundPct < 3.0) continue;

    const fwd30RetPct = ((prices[i + 30] / prices[i]) - 1) * 100;
    let minFwdPct = 0;
    for (let j = i + 1; j <= i + 30; j += 1) {
      const chg = ((prices[j] / prices[i]) - 1) * 100;
      if (chg < minFwdPct) minFwdPct = chg;
    }
    samples.push({
      date: dates[i],
      score: dailyRisk[i],
      fwd30RetPct,
      minFwdPct,
      secondaryDip: minFwdPct <= -4.0,
    });
    lastSampleIdx = i;
  }

  const safeSamples = samples.filter((s) => s.score < 35);
  const redSamples = samples.filter((s) => s.score >= 60);
  const safeWins = safeSamples.filter((s) => s.fwd30RetPct > 0).length;
  const redAvoidHits = redSamples.filter((s) => s.secondaryDip).length;

  const safeAvgGainPct = safeSamples.length
    ? safeSamples.reduce((a, b) => a + b.fwd30RetPct, 0) / safeSamples.length
    : null;
  const redAvgDipPct = redSamples.length
    ? redSamples.reduce((a, b) => a + b.minFwdPct, 0) / redSamples.length
    : null;

  let eqDyn = 1.0;
  let eq18 = 1.0;
  let eq10 = 1.0;
  let pkDyn = 1.0;
  let pk18 = 1.0;
  let mddDyn = 0;
  let mdd18 = 0;
  const borrowDaily = 0.045 / 252;

  for (let i = startIdx + 1; i < n; i += 1) {
    const r = (prices[i] / prices[i - 1]) - 1;
    const prevScore = dailyRisk[i - 1];
    let lev = 1.8;
    if (prevScore >= 75) lev = 0.7;
    else if (prevScore >= 60) lev = 1.0;
    else if (prevScore >= 35) lev = 1.15;

    const dynRet = lev * r - Math.max(0, lev - 1) * borrowDaily;
    const s18Ret = 1.8 * r - 0.8 * borrowDaily;

    eqDyn = Math.max(0.05, eqDyn * (1 + dynRet));
    eq18 = Math.max(0.05, eq18 * (1 + s18Ret));
    eq10 = Math.max(0.05, eq10 * (1 + r));

    if (eqDyn > pkDyn) pkDyn = eqDyn;
    if (eq18 > pk18) pk18 = eq18;
    mddDyn = Math.min(mddDyn, ((eqDyn / pkDyn) - 1) * 100);
    mdd18 = Math.min(mdd18, ((eq18 / pk18) - 1) * 100);
  }

  const tradingDays = n - startIdx - 1;
  const years = tradingDays / 252;
  const dynCagr = years > 0.5 ? (Math.pow(eqDyn, 1 / years) - 1) * 100 : null;
  const s18Cagr = years > 0.5 ? (Math.pow(eq18, 1 / years) - 1) * 100 : null;
  const baseCagr = years > 0.5 ? (Math.pow(eq10, 1 / years) - 1) * 100 : null;
  const dynCalmar = dynCagr !== null && Math.abs(mddDyn) > 0.1 ? dynCagr / Math.abs(mddDyn) : null;
  const s18Calmar = s18Cagr !== null && Math.abs(mdd18) > 0.1 ? s18Cagr / Math.abs(mdd18) : null;

  const startYear = dates[startIdx].slice(0, 4);
  const endYear = dates[n - 1].slice(0, 4);

  return {
    available: true,
    yearSpan: `${startYear}–${endYear}`,
    years: Math.max(1, Math.round(years)),
    sampleCount: samples.length,
    safeWinRatePct: safeSamples.length ? r1((safeWins / safeSamples.length) * 100) : null,
    safeWins,
    safeTotal: safeSamples.length,
    safeAvgGainPct: r1(safeAvgGainPct),
    redAvoidRatePct: redSamples.length ? r1((redAvoidHits / redSamples.length) * 100) : null,
    redAvoidHits,
    redAvoidTotal: redSamples.length,
    redAvgDipPct: r1(redAvgDipPct),
    dynamicMddPct: r1(mddDyn),
    static18xMddPct: r1(mdd18),
    dynamicCalmar: r2(dynCalmar),
    static18xCalmar: r2(s18Calmar),
    dynamicCagrPct: r1(dynCagr),
    base1xCagrPct: r1(baseCagr),
  };
}

function resolveTier(score) {
  for (const t of TIERS) {
    if (score >= t.min && score <= t.max) return t;
  }
  return TIERS[TIERS.length - 1];
}

function buildHeadline(score, tier, redlineTriggered, p513300, leverageX) {
  const premText = Number.isFinite(p513300) && p513300 >= 15 ? `高溢价 (+${p513300.toFixed(1)}%) ` : '';
  const levPhrase = Number.isFinite(leverageX) ? `从 ${leverageX.toFixed(2)}x 压至` : '压至';
  if (tier.id === 'black') {
    return {
      title: '极度警戒 · 彻底清融并启动防守对冲',
      advice: `当前风险分 ${score} 分已进入黑灯区${redlineTriggered ? '（触发硬红线）' : ''}，立即将融资杠杆${levPhrase} ≤1.0x 并酌情将 20–30% 仓位切换至短债/现金，等待波动率回落后再评估回补。`,
    };
  }
  if (tier.id === 'red') {
    return {
      title: '红灯触发 · 逢反弹清零融资，严守 1x 底仓',
      advice: `风险分 ${score} 分${redlineTriggered ? '（触发清融硬红线）' : '已跨过 60 分红线'}，严格执行「只清融资、不动 1x 底仓」纪律，借助${premText}分批还清全部两融，将杠杆${levPhrase} 1.00x。`,
    };
  }
  if (tier.id === 'amber') {
    const gap = Math.max(0, 60 - score);
    return {
      title: '偏高警戒 · 趁反弹高溢价压降融资，绝不卖 1x 底仓',
      advice: `1x 底仓不动，趁反弹 + 513300 ${premText}分批卖券还款，把杠杆${levPhrase} ≤1.15x（距 60 分清融红线仅差 ${gap} 分）。`,
    };
  }
  return {
    title: '安全进攻区 · 宏观与趋势共振，稳持底仓顺势进攻',
    advice: `当前风险分仅 ${score} 分处于绿灯区，维持 1x 底仓并可按纪律保持 1.3–1.8x 进攻弹性，紧盯 60 分清融红线与两条均线支撑。`,
  };
}

function buildRetreatRadar(opts = {}) {
  const src = opts.sources || {};
  const userConfig = sanitizeUserConfig(opts.userConfig);

  const m5 = src.m5 !== undefined ? src.m5 : dataBus.readAsset('derived.m5_state').data;
  const liq = src.liq !== undefined ? src.liq : dataBus.readAsset('std.macro.liquidity').data;
  const lead = src.lead !== undefined ? src.lead : dataBus.readAsset('std.leading.structure').data;
  const etf = src.etf !== undefined ? src.etf : dataBus.readAsset('std.etf.nasdaq_core').data;
  const vol = src.vol !== undefined ? src.vol : dataBus.readAsset('std.vol.snapshot').data;
  const fg = src.fg !== undefined ? src.fg : dataBus.readAsset('std.sentiment.cnn_fng').data;
  const inst = src.inst !== undefined ? src.inst : dataBus.readAsset('std.flows.institutional').data;
  const retail = src.retail !== undefined ? src.retail : peekRetailSentiment();
  const physQqq = src.slBars === undefined ? dataBus.readAsset('raw.bars.qqq_1d').data : null;
  const slBarsRaw = src.slBars !== undefined
    ? src.slBars
    : (Array.isArray(physQqq) && physQqq.length >= 260 ? physQqq : (kvVal('strategy-lab-bars-v1') || {}).bars?.qqq);
  const dailyQqq = src.dailyQqq !== undefined ? src.dailyQqq : (db.dailyGet('QQQ') || {}).closes;

  const qqqBars = mergeQqqBars(slBarsRaw, dailyQqq);
  const qqqCloses = qqqBars.map((b) => b.close);

  const usAsOf = (m5 && m5.asOf && (m5.asOf.qqq || m5.asOf.tqqq))
    || (qqqBars.length ? qqqBars[qqqBars.length - 1].date : null)
    || new Date().toISOString().slice(0, 10);
  const etfAsOf = (etf && etf.asOf && String(etf.asOf).slice(0, 10)) || usAsOf;

  const qqqClose = num(m5 && m5.market && m5.market.qqq && m5.market.qqq.close, qqqCloses.length ? qqqCloses[qqqCloses.length - 1] : null);
  const qqqMa200 = num(m5 && m5.market && m5.market.qqq && m5.market.qqq.ma200);
  const qqqMa20 = num(m5 && m5.signal && m5.signal.momentum && m5.signal.momentum.ma20);
  const leadQqqCard = Array.isArray(lead && lead.semi && lead.semi.cards)
    ? lead.semi.cards.find((c) => c && c.key === 'QQQ')
    : null;
  let qqqMa60 = num(leadQqqCard && leadQqqCard.ma60);
  if (!Number.isFinite(qqqMa60) && qqqCloses.length >= 60) {
    qqqMa60 = qqqCloses.slice(-60).reduce((a, b) => a + b, 0) / 60;
  }

  let recentReboundPct = null;
  let recentLowDate = null;
  let distFromHighPct = null;
  if (qqqBars.length >= 30 && Number.isFinite(qqqClose)) {
    const winLow = qqqBars.slice(-30);
    let lowBar = winLow[0];
    for (const b of winLow) {
      if (b.close < lowBar.close) lowBar = b;
    }
    if (lowBar && lowBar.close > 0) {
      recentReboundPct = r1(((qqqClose / lowBar.close) - 1) * 100);
      recentLowDate = lowBar.date.slice(5);
    }
    const winHi = qqqBars.slice(-120);
    let hiVal = qqqClose;
    for (const b of winHi) {
      if (b.close > hiVal) hiVal = b.close;
    }
    if (hiVal > 0) distFromHighPct = r1(((qqqClose / hiVal) - 1) * 100);
  }

  /* ==================== 维度 1：宏观与利率气候（权重 30% / 30分） ==================== */
  const dffVal = num(m5 && m5.macro && m5.macro.dff && m5.macro.dff.value);
  const dffChg = num(m5 && m5.macro && m5.macro.dff && m5.macro.dff.change);
  const dffChgBp = Number.isFinite(dffChg) ? Math.round(dffChg * 100) : null;
  let dffPts = 0;
  let dffStatus = 'missing';
  if (Number.isFinite(dffChgBp)) {
    dffStatus = 'safe';
    if (dffChgBp >= 25) { dffPts = 10; dffStatus = 'hit'; }
    else if (dffChgBp >= 10) { dffPts = 5; dffStatus = 'warn'; }
  }

  const curveRows = Array.isArray(liq && liq.curve) ? liq.curve : [];
  const y10Row = curveRows.find((r) => r && r.key === 'y_10y');
  const tipsRow = curveRows.find((r) => r && r.key === 'tips_10y');
  const y10Val = num(y10Row && y10Row.latest);
  const tipsVal = num(tipsRow && tipsRow.latest, num(m5 && m5.macro && m5.macro.dfii10 && m5.macro.dfii10.value));
  let y10Pts = 0;
  let y10Status = 'missing';
  if (Number.isFinite(y10Val) || Number.isFinite(tipsVal)) {
    y10Status = 'safe';
    if (y10Val >= 5.25 && tipsVal >= 2.5) { y10Pts = 8; y10Status = 'hit'; }
    else if (y10Val >= 5.0 && tipsVal >= 2.5) { y10Pts = 7; y10Status = 'hit'; }
    else if (y10Val >= 5.0 || tipsVal >= 2.5) { y10Pts = 4; y10Status = 'warn'; }
    else if (y10Val >= 4.5 || tipsVal >= 2.2) { y10Pts = 2; y10Status = 'warn'; }
  }

  const creditRows = Array.isArray(liq && liq.credit) ? liq.credit : [];
  const hyRow = creditRows.find((r) => r && r.key === 'hy_oas');
  const hyOasRaw = num(hyRow && hyRow.latest);
  const hyOasPct = Number.isFinite(hyOasRaw) ? (hyOasRaw > 30 ? hyOasRaw / 100 : hyOasRaw) : null;
  const baaVal = num(m5 && m5.macro && m5.macro.baa && m5.macro.baa.value);
  const baaChg = num(m5 && m5.macro && m5.macro.baa && m5.macro.baa.change);
  let creditPts = 0;
  let creditStatus = 'missing';
  if (Number.isFinite(hyOasPct) || Number.isFinite(baaVal)) {
    creditStatus = 'safe';
    if ((Number.isFinite(hyOasPct) && hyOasPct > 4.2) || (Number.isFinite(baaChg) && baaChg >= 0.5) || (Number.isFinite(baaVal) && baaVal >= 3.0)) {
      creditPts = 6; creditStatus = 'hit';
    } else if ((Number.isFinite(hyOasPct) && hyOasPct >= 3.8) || (Number.isFinite(baaChg) && baaChg >= 0.25)) {
      creditPts = 3; creditStatus = 'warn';
    }
  }

  const liqRows = Array.isArray(liq && liq.rows) ? liq.rows : [];
  const netRow = liqRows.find((r) => r && r.key === 'net');
  const netLatestB = num(netRow && netRow.latest);
  let netDelta4wB = null;
  if (netRow && Array.isArray(netRow.hist) && netRow.hist.length >= 5) {
    const h = netRow.hist;
    const latestV = num(h[h.length - 1] && h[h.length - 1].v);
    const prev4wV = num(h[h.length - 5] && h[h.length - 5].v);
    if (Number.isFinite(latestV) && Number.isFinite(prev4wV)) netDelta4wB = latestV - prev4wV;
  }
  let netPts = 0;
  let netStatus = 'missing';
  if (Number.isFinite(netDelta4wB)) {
    netStatus = 'safe';
    if (netDelta4wB <= -100) { netPts = 6; netStatus = 'hit'; }
    else if (netDelta4wB < 0) { netPts = 4; netStatus = 'hit'; }
    else if (netDelta4wB < 20) { netPts = 1; netStatus = 'warn'; }
  }

  const dim1Items = [
    {
      id: 'dff_63d',
      title: '联邦利率 DFF 63日上行超门禁 (+25bp)',
      status: dffStatus,
      reading: Number.isFinite(dffVal) && Number.isFinite(dffChgBp)
        ? `${dffVal.toFixed(2)}% (${dffChgBp >= 0 ? '+' : ''}${dffChgBp}bp)`
        : 'FRED DFF 缓存缺失',
      points: dffPts,
      maxPoints: 10,
    },
    {
      id: 'us10y_real',
      title: '10Y 美债破 5% & 实际利率高位压估值',
      status: y10Status,
      reading: Number.isFinite(y10Val) && Number.isFinite(tipsVal)
        ? `10Y ${y10Val.toFixed(2)}% / 实利 ${tipsVal.toFixed(2)}%`
        : '美债收益率缓存缺失',
      points: y10Pts,
      maxPoints: 8,
    },
    {
      id: 'credit_spread',
      title: '信用利差走阔 (HY OAS>4.2% / BAA跳升)',
      status: creditStatus,
      reading: Number.isFinite(hyOasPct) || Number.isFinite(baaVal)
        ? `HY ${Number.isFinite(hyOasPct) ? `${hyOasPct.toFixed(2)}%` : '--'} / BAA ${Number.isFinite(baaVal) ? `${baaVal.toFixed(2)}%` : '--'}`
        : '信用利差缓存缺失',
      points: creditPts,
      maxPoints: 6,
    },
    {
      id: 'fed_net_liq',
      title: '美联储净流动性收紧 (4周转负)',
      status: netStatus,
      reading: Number.isFinite(netLatestB) && Number.isFinite(netDelta4wB)
        ? `$${(netLatestB / 1000).toFixed(2)}T (4周 ${netDelta4wB >= 0 ? '+' : ''}$${Math.round(netDelta4wB)}B)`
        : '净流动性缓存缺失',
      points: netPts,
      maxPoints: 6,
    },
  ];

  /* ==================== 维度 2：技术趋势与波动（权重 25% / 25分） ==================== */
  const hasQqqMa = Number.isFinite(qqqClose) && Number.isFinite(qqqMa200);
  const belowMa200 = hasQqqMa && qqqClose < qqqMa200;
  const belowMa60 = Number.isFinite(qqqClose) && Number.isFinite(qqqMa60) && qqqClose < qqqMa60;
  let maPts = 0;
  let maStatus = 'missing';
  if (hasQqqMa) {
    maStatus = 'safe';
    if (belowMa200 && belowMa60) { maPts = 10; maStatus = 'hit'; }
    else if (belowMa200 || belowMa60) { maPts = 5; maStatus = 'warn'; }
  }

  const tqqqVol30 = num(m5 && m5.market && m5.market.tqqq && m5.market.tqqq.vol30);
  const qqqVol30 = computeAnnualizedVol(qqqCloses, 30);
  let volPts = 0;
  let volStatus = 'missing';
  if (Number.isFinite(tqqqVol30) || Number.isFinite(qqqVol30)) {
    volStatus = 'safe';
    if ((Number.isFinite(tqqqVol30) && tqqqVol30 > 90) || (Number.isFinite(qqqVol30) && qqqVol30 > 28)) {
      volPts = 9; volStatus = 'hit';
    } else if ((Number.isFinite(tqqqVol30) && tqqqVol30 >= 75) || (Number.isFinite(qqqVol30) && qqqVol30 >= 23)) {
      volPts = 4; volStatus = 'warn';
    }
  }

  const vixSpot = num(vol && vol.spot && vol.spot['^VIX'] && vol.spot['^VIX'].price);
  const vixRatio3m = num(vol && vol.term && vol.term.ratio3m, num(m5 && m5.signal && m5.signal.momentum && m5.signal.momentum.vixRatio3m));
  let vixPts = 0;
  let vixStatus = 'missing';
  if (Number.isFinite(vixSpot) || Number.isFinite(vixRatio3m)) {
    vixStatus = 'safe';
    if ((Number.isFinite(vixRatio3m) && vixRatio3m >= 1.0) || (Number.isFinite(vixSpot) && vixSpot >= 28)) {
      vixPts = 6; vixStatus = 'hit';
    } else if ((Number.isFinite(vixRatio3m) && vixRatio3m >= 0.93) || (Number.isFinite(vixSpot) && vixSpot >= 22)) {
      vixPts = 3; vixStatus = 'warn';
    }
  }

  const dim2Items = [
    {
      id: 'qqq_ma',
      title: 'QQQ 仍处 200日 & 60日均线下方',
      status: maStatus,
      reading: hasQqqMa ? `$${qqqClose.toFixed(1)} vs $${qqqMa200.toFixed(1)}` : 'QQQ 日线缓存缺失',
      points: maPts,
      maxPoints: 10,
    },
    {
      id: 'realized_vol',
      title: '实际波动率超线 (TQQQ 30d>90%)',
      status: volStatus,
      reading: Number.isFinite(tqqqVol30)
        ? `${tqqqVol30.toFixed(1)}%${Number.isFinite(qqqVol30) ? ` / QQQ ${qqqVol30.toFixed(1)}%` : ''}`
        : Number.isFinite(qqqVol30)
          ? `QQQ ${qqqVol30.toFixed(1)}%`
          : '波动率缓存缺失',
      points: volPts,
      maxPoints: 9,
    },
    {
      id: 'vix_term',
      title: 'VIX 恐慌飙升或期限倒挂 (>1.0)',
      status: vixStatus,
      reading: Number.isFinite(vixSpot) || Number.isFinite(vixRatio3m)
        ? `VIX ${Number.isFinite(vixSpot) ? vixSpot.toFixed(1) : '--'} / 期限 ${Number.isFinite(vixRatio3m) ? vixRatio3m.toFixed(2) : '--'}`
        : 'VIX 缓存缺失',
      points: vixPts,
      maxPoints: 6,
    },
  ];

  /* ==================== 维度 3：微观基本面与宽度（权重 20% / 20分） ==================== */
  const semiCards = Array.isArray(lead && lead.semi && lead.semi.cards) ? lead.semi.cards : [];
  const soxxCard = semiCards.find((c) => c && c.key === 'SOXX') || null;
  const soxxClose = num(soxxCard && soxxCard.close);
  const soxxMa60 = num(soxxCard && soxxCard.ma60);
  const soxxChg5d = num(soxxCard && soxxCard.chg5dPct);
  const soxxDist60 = num(soxxCard && soxxCard.distMa60Pct);
  let soxxPts = 0;
  let soxxStatus = 'missing';
  if (Number.isFinite(soxxDist60)) {
    soxxStatus = 'safe';
    if (soxxDist60 <= -10) { soxxPts = 7; soxxStatus = 'hit'; }
    else if (soxxDist60 <= -5 && (!Number.isFinite(soxxChg5d) || soxxChg5d < 0)) { soxxPts = 6; soxxStatus = 'hit'; }
    else if (soxxDist60 < 0) { soxxPts = 5; soxxStatus = 'hit'; }
    else if (soxxDist60 < 2 || (Number.isFinite(soxxChg5d) && soxxChg5d <= -3)) { soxxPts = 2; soxxStatus = 'warn'; }
  }

  const mag7All = Array.isArray(lead && lead.mag7) ? lead.mag7 : [];
  const mag7Core = mag7All.filter((x) => x && ['NVDA', 'MSFT', 'AAPL', 'AMZN', 'META', 'GOOGL', 'TSLA'].includes(x.key));
  const mag7Pool = mag7Core.length ? mag7Core : mag7All;
  const mag7Above60 = mag7Pool.filter((x) => Number.isFinite(num(x.distMa60Pct)) && num(x.distMa60Pct) >= 0).length;
  const nvdaRow = mag7Pool.find((x) => x && x.key === 'NVDA') || null;
  const nvdaDist60 = num(nvdaRow && nvdaRow.distMa60Pct);
  let aiPts = 0;
  let aiStatus = 'missing';
  if (mag7Pool.length) {
    aiStatus = 'safe';
    if (mag7Above60 <= 2) { aiPts = 7; aiStatus = 'hit'; }
    else if (mag7Above60 <= 4 && Number.isFinite(nvdaDist60) && nvdaDist60 <= -10) { aiPts = 5; aiStatus = 'hit'; }
    else if (mag7Above60 <= 4 || (Number.isFinite(nvdaDist60) && nvdaDist60 < 0)) { aiPts = 3; aiStatus = 'warn'; }
  }

  const leadInds = Array.isArray(lead && lead.indicators) ? lead.indicators : [];
  const qqqeInd = leadInds.find((i) => i && i.key === 'QQQE_QQQ') || null;
  const breadth20d = num(qqqeInd && qqqeInd.chg20dPct);
  let breadthPts = 0;
  let breadthStatus = 'missing';
  if (Number.isFinite(breadth20d)) {
    breadthStatus = 'safe';
    if (breadth20d <= -3.5) { breadthPts = 6; breadthStatus = 'hit'; }
    else if (breadth20d <= -2.5) { breadthPts = 4; breadthStatus = 'warn'; }
    else if (breadth20d <= -1.0) { breadthPts = 2; breadthStatus = 'warn'; }
  }

  const dim3Items = [
    {
      id: 'soxx_ma60',
      title: '半导体先锋 SOXX 逆势背离破 MA60',
      status: soxxStatus,
      reading: Number.isFinite(soxxDist60)
        ? `5日 ${Number.isFinite(soxxChg5d) ? `${soxxChg5d >= 0 ? '+' : ''}${soxxChg5d.toFixed(1)}%` : '--'} (${soxxDist60 >= 0 ? '+' : ''}${soxxDist60.toFixed(1)}%)`
        : 'SOXX 缓存缺失',
      points: soxxPts,
      maxPoints: 7,
    },
    {
      id: 'ai_leaders_ma60',
      title: 'AI 核心龙头弱于 MA60 (NVDA/微软)',
      status: aiStatus,
      reading: mag7Pool.length
        ? `NVDA ${Number.isFinite(nvdaDist60) ? `${nvdaDist60 >= 0 ? '+' : ''}${nvdaDist60.toFixed(0)}%` : '--'} / Mag7 ${mag7Above60}/${mag7Pool.length}`
        : 'Mag7 缓存缺失',
      points: aiPts,
      maxPoints: 7,
    },
    {
      id: 'breadth_narrow',
      title: '内部广度偏窄 (QQQE − QQQ 走弱)',
      status: breadthStatus,
      reading: Number.isFinite(breadth20d) ? `QQQE-QQQ ${breadth20d >= 0 ? '+' : ''}${breadth20d.toFixed(2)}pp` : '广度缓存缺失',
      points: breadthPts,
      maxPoints: 6,
    },
  ];

  /* ==================== 维度 4：场内溢价与账户结构（权重 15% / 15分） ==================== */
  const etfRows = Array.isArray(etf && etf.etfs) ? etf.etfs : [];
  const getEtfPrem = (code) => {
    const row = etfRows.find((e) => e && String(e.code) === code);
    if (!row) return null;
    return num(row.premiumPct, num(row.navPremiumPct));
  };
  const prem513300 = getEtfPrem('513300');
  const prem513100 = getEtfPrem('513100');
  const maxCorePrem = Math.max(
    Number.isFinite(prem513300) ? prem513300 : -999,
    Number.isFinite(prem513100) ? prem513100 : -999
  );
  let premPts = 0;
  let premStatus = 'missing';
  if (Number.isFinite(prem513300) || Number.isFinite(prem513100)) {
    premStatus = 'safe';
    if ((Number.isFinite(prem513300) && prem513300 >= 18.8) || (Number.isFinite(prem513100) && prem513100 >= 20.0)) {
      premPts = 6; premStatus = 'hit';
    } else if ((Number.isFinite(prem513300) && prem513300 >= 15.0) || (Number.isFinite(prem513100) && prem513100 >= 16.0)) {
      premPts = 3; premStatus = 'warn';
    }
  }

  const cotRows = Array.isArray(inst && inst.cot) ? inst.cot : [];
  const nqCot = cotRows.find((c) => c && c.key === 'NQ_COT') || cotRows[0] || null;
  const nqAmNet = num(nqCot && nqCot.amNet);
  const nqOi = num(nqCot && nqCot.openInterest);
  const nqAmPct = Number.isFinite(nqAmNet) && Number.isFinite(nqOi) && nqOi > 0 ? (nqAmNet / nqOi) * 100 : null;
  let cotPts = 0;
  let cotStatus = 'missing';
  if (Number.isFinite(nqAmPct)) {
    cotStatus = 'safe';
    if (nqAmPct >= 35) { cotPts = 5; cotStatus = 'hit'; }
    else if (nqAmPct >= 25) { cotPts = 1; cotStatus = 'safe'; }
  }

  let marginPts = 0;
  let marginStatus = 'unconfigured';
  let marginReading = '未填写（点右上角配置）';
  if (Number.isFinite(userConfig.marginRatioPct)) {
    marginStatus = 'safe';
    if (userConfig.marginRatioPct < 220) { marginPts = 4; marginStatus = 'hit'; }
    else if (userConfig.marginRatioPct < 260) { marginPts = 2; marginStatus = 'warn'; }
    marginReading = `维保 ${userConfig.marginRatioPct.toFixed(1)}%${Number.isFinite(userConfig.leverageX) ? ` / 杠杆 ${userConfig.leverageX.toFixed(2)}x` : ''}`;
  }

  const dim4Items = [
    {
      id: 'etf_premium',
      title: '513300 溢价突破动态通道门禁 (>18.8%)',
      status: premStatus,
      reading: Number.isFinite(prem513300) || Number.isFinite(prem513100)
        ? `513300 ${Number.isFinite(prem513300) ? `+${prem513300.toFixed(1)}%` : '--'} · 513100 ${Number.isFinite(prem513100) ? `+${prem513100.toFixed(1)}%` : '--'}`
        : 'ETF 溢价缓存缺失',
      points: premPts,
      maxPoints: 6,
    },
    {
      id: 'cftc_nq',
      title: 'CFTC 纳指期货机构多头过度拥挤 (>35%)',
      status: cotStatus,
      reading: Number.isFinite(nqAmPct)
        ? `AM 净多 ${nqAmPct.toFixed(1)}% (${nqAmPct >= 35 ? '拥挤' : nqAmPct >= 25 ? '温和' : '偏轻'})`
        : 'CFTC 持仓缓存缺失',
      points: cotPts,
      maxPoints: 5,
    },
    {
      id: 'margin_ratio',
      title: '两融维保逼近风险线 (<220% 强制压融)',
      status: marginStatus,
      reading: marginReading,
      points: marginPts,
      maxPoints: 4,
      editable: true,
    },
  ];

  /* ==================== 维度 5：社群与期权情绪反指（权重 10% / 10分） ==================== */
  // 5.1 东财股吧（中国境内直连主源，失败可选降级 ApeWisdom，均失败标「数据欠缺」）
  let gubaPts = 0;
  let gubaStatus = 'missing';
  let gubaReading = '东财股吧待拉取 / 暂缺';
  let gubaHot = false;
  if (retail && retail.available) {
    if (retail.source === 'eastmoney_guba' && Number.isFinite(num(retail.euphoriaPct))) {
      const eup = num(retail.euphoriaPct);
      const pan = num(retail.panicPct, 0);
      const netEup = num(retail.netEuphoriaPct, eup - pan);
      const sampleSize = num(retail.sampleSize, 0);
      gubaStatus = 'safe';
      if (eup >= 22 && netEup >= 12 && sampleSize >= 10) {
        gubaPts = 3; gubaStatus = 'hit'; gubaHot = true;
      } else if (eup >= 12 && netEup >= 5 && sampleSize >= 10) {
        gubaPts = 1; gubaStatus = 'warn';
      }
      gubaReading = `东财${retail.windowLabel || '近14日'}${sampleSize}帖 · 亢奋 ${eup.toFixed(1)}% / 恐慌 ${pan.toFixed(1)}%`;
    } else if (retail.source === 'apewisdom_wsb' && Number.isFinite(num(retail.surgeRatio))) {
      const surge = num(retail.surgeRatio);
      gubaStatus = 'safe';
      if (surge >= 2.2) { gubaPts = 3; gubaStatus = 'hit'; gubaHot = true; }
      else if (surge >= 1.5) { gubaPts = 1; gubaStatus = 'warn'; }
      gubaReading = `WSB降级 · 提及 ${retail.mentionsNow} (24h ×${surge.toFixed(1)})`;
    }
  }

  // 5.2 CBOE 期权 Put/Call 极端贪婪（直取 CNN 官方 put_call_options 子项，零新增请求）
  const putCallScore = num(fg && fg.putCall && fg.putCall.score);
  const putCallRating = fg && fg.putCall && fg.putCall.rating ? String(fg.putCall.rating).toLowerCase() : '';
  let putCallPts = 0;
  let putCallStatus = 'missing';
  let putCallReading = '待刷新 CNN 期权子项';
  if (Number.isFinite(putCallScore)) {
    putCallStatus = 'safe';
    if (putCallScore >= 75) { putCallPts = 3; putCallStatus = 'hit'; }
    else if (putCallScore >= 55) { putCallPts = 1; putCallStatus = 'warn'; }
    const cn = RATING_CN_SHORT[putCallRating] || putCallRating || '中性';
    putCallReading = `${Math.round(putCallScore)}/100 (${cn})`;
  }

  // 5.3 CNN 恐慌贪婪总指数
  const fngScore = num(fg && fg.score, num(m5 && m5.signal && m5.signal.momentum && m5.signal.momentum.fngScore));
  const fngPrev = num(fg && fg.previousClose);
  const fngDelta = Number.isFinite(fngScore) && Number.isFinite(fngPrev) ? fngScore - fngPrev : null;
  let fngPts = 0;
  let fngStatus = 'missing';
  if (Number.isFinite(fngScore)) {
    fngStatus = 'safe';
    if (fngScore >= 75) { fngPts = 4; fngStatus = 'hit'; }
    else if (fngScore >= 52) { fngPts = 2; fngStatus = 'warn'; }
  }

  const dim5Items = [
    {
      id: 'guba_fomo',
      title: '东财股吧纳指散户狂热反指 (QQQ/TQQQ 境内直连)',
      status: gubaStatus,
      reading: gubaReading,
      points: gubaPts,
      maxPoints: 3,
      source: retail && retail.available ? retail.sourceName : '缺失',
    },
    {
      id: 'cboe_putcall',
      title: 'CBOE 期权 Put/Call 极端贪婪 (CNN 官方子项)',
      status: putCallStatus,
      reading: putCallReading,
      points: putCallPts,
      maxPoints: 3,
    },
    {
      id: 'cnn_fng',
      title: 'CNN 恐慌贪婪冲入极度贪婪 (>75 撤退)',
      status: fngStatus,
      statusLabel: fngStatus === 'warn' ? '观察' : undefined,
      reading: Number.isFinite(fngScore)
        ? `${Math.round(fngScore)}/100${Number.isFinite(fngDelta) ? ` (较前收 ${fngDelta >= 0 ? '+' : ''}${fngDelta.toFixed(1)})` : ''}`
        : 'CNN 缓存缺失',
      points: fngPts,
      maxPoints: 4,
    },
  ];

  const makeDim = (id, name, weightPct, maxScore, slot, items, summaryFn) => {
    const score = items.reduce((a, b) => a + b.points, 0);
    const hitCount = items.filter((i) => i.status === 'hit').length;
    const warnCount = items.filter((i) => i.status === 'warn').length;
    const missingCount = items.filter((i) => i.status === 'missing' || i.status === 'unconfigured').length;
    const ratio = maxScore > 0 ? score / maxScore : 0;
    const tone = ratio >= 0.6 ? 'danger' : ratio >= 0.35 ? 'warn' : 'ok';
    const meta = summaryFn({ score, maxScore, hitCount, warnCount, missingCount, total: items.length });
    return {
      id,
      name,
      weightPct,
      score,
      maxScore,
      slot,
      hitCount,
      warnCount,
      missingCount,
      totalCount: items.length,
      tone,
      badge: meta.badge,
      note: meta.note,
      items,
    };
  };

  // 非破坏性补充：读取物理底仓 O'Neil 25日机构派发日作为微观结构参考（不改 100 分权重与历史回测口径）
  let oneilDistDays = null;
  try {
    const { computeDistributionMicro } = require('../ai/brain/quant-indicators');
    const dist = computeDistributionMicro();
    if (dist && Number.isFinite(dist.distDays25)) oneilDistDays = dist.distDays25;
  } catch { /* ignore */ }

  const dimensions = [
    makeDim('macro', '宏观与利率气候', 30, 30, 'top', dim1Items, ({ hitCount, total }) => ({
      badge: `${hitCount}/${total} 符合撤退 · ${hitCount >= 2 ? '利率压顶' : hitCount === 1 ? '局部承压' : '整体温和'}`,
      note: creditPts === 0 && netPts === 0 && (dffPts > 0 || y10Pts > 0)
        ? '信用与流动性托底，但高利率锁死估值上限'
        : creditPts > 0 || netPts > 0
          ? '信用或流动性出现收紧信号，宏观进入防守期'
          : '利率、信用与流动性均处于温和区间',
    })),
    makeDim('trend', '技术趋势与波动', 25, 25, 'mid-left', dim2Items, ({ hitCount, total }) => ({
      badge: `${hitCount}/${total} 符合撤退 · ${belowMa200 ? '撞200日线' : '站上200日线'}`,
      note: belowMa200
        ? 'M5+ 仍锁死 1x · 关键生死压力位'
        : volPts > 0
          ? '均线修复但实际波动仍偏高，防冲高回落'
          : '趋势与波动均回到健康进攻区',
    })),
    makeDim('micro', '微观基本面与宽度', 20, 20, 'mid-right', dim3Items, ({ hitCount, total }) => ({
      badge: `${hitCount}/${total} 符合撤退 · ${soxxPts >= 5 ? '芯股掉队' : '结构尚可'}`,
      note: (soxxPts >= 5 && aiPts >= 5
        ? '指数反弹但芯片与 AI 龙头未共振'
        : soxxPts >= 5 || aiPts >= 5
          ? '内部领涨结构分化，持续性待验证'
          : '半导体与核心权重共振走强')
        + (oneilDistDays != null ? `（参考：O'Neil 25日机构派发 ${oneilDistDays} 天${oneilDistDays >= 6 ? '·偏高' : ''}）` : ''),
    })),
    makeDim('premium_account', '场内溢价与账户结构', 15, 15, 'bot-left', dim4Items, ({ hitCount, total }) => ({
      badge: `${hitCount}/${total} 符合 · ${premPts >= 6 ? '溢价适合还融' : '结构平稳'}`,
      note: marginStatus === 'unconfigured'
        ? (premPts >= 6 ? '个人两融未配置 · 高溢价提供减融窗口' : '个人两融未配置（点右上角填写）')
        : marginPts > 0
          ? `维保 ${userConfig.marginRatioPct.toFixed(1)}% 偏紧 · 优先压缩融资敞口`
          : `两融维保 ${userConfig.marginRatioPct.toFixed(1)}% 安全 · ${premPts >= 6 ? '高溢价提供减融红利' : '结构平稳'}`,
    })),
    makeDim('sentiment', '社群与期权情绪反指（辅助）', 10, 10, 'bot-right', dim5Items, ({ hitCount, missingCount, total }) => ({
      badge: missingCount > 0
        ? `${hitCount}/${total} 符合 · ${missingCount} 项缺数`
        : `${hitCount}/${total} 符合 · ${hitCount >= 2 ? '情绪过热' : hitCount === 1 ? '局部偏热' : '尚未见顶狂热'}`,
      note: '东财股吧(境内直连) + CNN 期权 Put/Call & 贪婪指数 · 缺数直标绝不造假',
    })),
  ];

  /* ==================== 三条「明确撤退 / 清零融资」硬红线 ==================== */
  const soxxSupport = Number.isFinite(soxxMa60) ? Math.round(soxxMa60 * 0.9) : 138;
  const redline1Triggered = (Number.isFinite(qqqClose) && Number.isFinite(qqqMa20) && Number.isFinite(qqqMa200) && qqqClose < qqqMa20 && qqqClose < qqqMa200)
    || (Number.isFinite(vixRatio3m) && vixRatio3m > 1.0);
  const redline2Triggered = (Number.isFinite(y10Val) && y10Val > 5.25)
    || (Number.isFinite(hyOasPct) && hyOasPct > 4.2);
  const redline3Triggered = (Number.isFinite(soxxClose) && soxxClose < soxxSupport)
    || (maxCorePrem > 20 && (gubaHot || (Number.isFinite(fngScore) && fngScore >= 75)));

  const hardRedlines = [
    {
      index: 1,
      title: '技术假突破',
      rule: `QQQ 冲 $${Number.isFinite(qqqMa200) ? Math.round(qqqMa200) : 687} (MA200) 失败并回破 MA20 ($${Number.isFinite(qqqMa20) ? Math.round(qqqMa20) : 656})，或 VIX 期限倒挂 > 1.0`,
      triggered: redline1Triggered,
      near: !redline1Triggered && (belowMa200 || (Number.isFinite(vixRatio3m) && vixRatio3m >= 0.93)),
      liveNote: `QQQ $${Number.isFinite(qqqClose) ? qqqClose.toFixed(1) : '--'} · 期限 ${Number.isFinite(vixRatio3m) ? vixRatio3m.toFixed(2) : '--'}`,
    },
    {
      index: 2,
      title: '宏观双杀',
      rule: '美债 10Y 破 5.25%（再加息预期落地），或 HY OAS > 4.2% 信用扩散',
      triggered: redline2Triggered,
      near: !redline2Triggered && ((Number.isFinite(y10Val) && y10Val >= 5.0) || (Number.isFinite(hyOasPct) && hyOasPct >= 3.8)),
      liveNote: `10Y ${Number.isFinite(y10Val) ? `${y10Val.toFixed(2)}%` : '--'} · HY ${Number.isFinite(hyOasPct) ? `${hyOasPct.toFixed(2)}%` : '--'}`,
    },
    {
      index: 3,
      title: '微观+情绪收网',
      rule: `SOXX 破 $${soxxSupport} 支撑，或 513300/513100 溢价 > 20% + 情绪过热 (CNN>75 或 股吧亢奋>22%)`,
      triggered: redline3Triggered,
      near: !redline3Triggered && ((Number.isFinite(soxxClose) && soxxClose <= soxxSupport * 1.04) || maxCorePrem >= 18.8),
      liveNote: `SOXX $${Number.isFinite(soxxClose) ? soxxClose.toFixed(1) : '--'} · 溢价 ${maxCorePrem > -100 ? `+${maxCorePrem.toFixed(1)}%` : '--'}`,
    },
  ];

  const rawScore = dimensions.reduce((a, d) => a + d.score, 0);
  const redlineTriggered = hardRedlines.some((r) => r.triggered);
  const totalScore = redlineTriggered ? Math.max(rawScore, 60) : rawScore;
  const triggeredCount = dimensions.reduce((a, d) => a + d.hitCount, 0);
  const missingCount = dimensions.reduce((a, d) => a + d.missingCount, 0);
  const totalConditions = dimensions.reduce((a, d) => a + d.totalCount, 0);
  const tier = resolveTier(totalScore);
  const headline = buildHeadline(totalScore, tier, redlineTriggered, prem513300, userConfig.leverageX);
  const backtest = computeReboundBacktest(qqqBars);

  const gapToRedline = Math.max(0, 60 - totalScore);
  const alertPill = totalScore >= 60
    ? (redlineTriggered && rawScore < 60 ? '触发硬红线 · 已强制破 60 分' : `已突破 60 分清融红线 (+${totalScore - 60} 分)`)
    : `距 60 分清融红线仅差 ${gapToRedline} 分`;

  return {
    available: true,
    generatedAt: new Date().toISOString(),
    asOf: {
      snapshot: new Date().toISOString().slice(0, 10),
      us: usAsOf,
      cn: etfAsOf,
    },
    snapshotSummary: {
      qqqClose: r2(qqqClose),
      qqqMa200: r2(qqqMa200),
      qqqMa60: r2(qqqMa60),
      qqqMa20: r2(qqqMa20),
      recentLowDate,
      recentReboundPct,
      distFromHighPct,
      oneilDistDays,
    },
    rawScore,
    totalScore,
    maxScore: 100,
    redlineTriggered,
    gapToRedline,
    triggeredCount,
    missingCount,
    totalConditions,
    tier,
    tiers: TIERS,
    alertPill,
    headline: headline.title,
    advice: headline.advice,
    userConfig,
    dimensions,
    hardRedlines,
    backtest,
  };
}

module.exports = {
  DEFAULT_USER_CONFIG,
  TIERS,
  sanitizeUserConfig,
  computeReboundBacktest,
  buildRetreatRadar,
};
