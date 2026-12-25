'use strict';

/**
 * 五风格交付包的数据桥：
 * 把本站缓存（SQLite kv + data/state-cache.json）转换为交付包 live-adapter.js 约定的原始接口格式：
 *   /data/public_etf.json / /data/public_vol.json / /data/public_m5.json
 * 只读缓存，不直接触发任何上游采集。
 */

const fs = require('fs');
const path = require('path');
const db = require('./db');
const { RATING_CN } = require('./fear-greed');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'state-cache.json');
const COLOR_MAP = { '513100': '#2563eb', '513300': '#7c3aed', '159509': '#d97706' };
const BENCH_GROUP = { '513100': 'NDX', '513300': 'NDX', '159509': 'NDXT' };

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const r = (v, d = 4) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);

function kvValue(key) {
  try {
    const row = db.kvGet(key);
    return row && row.value ? row.value : null;
  } catch {
    return null;
  }
}

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    try {
      const row = db.kvGet('m5-state');
      return row && row.value ? row.value : null;
    } catch {
      return null;
    }
  }
}

function toneScore(t) {
  if (t === 'down' || t === 'danger') return -1;
  if (t === 'up' || t === 'good') return 1;
  return 0;
}

function attribution(series, n) {
  const pts = series.filter((p) => p.close > 0 && p.premium != null);
  if (pts.length <= n) return { price_ret: 0, nav_ret: 0, premium_contrib: 0, qqq_ret: 0, vs_qqq: 0 };
  const p0 = pts[pts.length - 1 - n];
  const p1 = pts[pts.length - 1];
  const nav = (p) => p.close / (1 + p.premium);
  const price_ret = p1.close / p0.close - 1;
  const nav_ret = nav(p1) / nav(p0) - 1;
  const premium_contrib = (1 + price_ret) / (1 + nav_ret) - 1;
  const qqq_ret = p0.qqq && p1.qqq ? p1.qqq / p0.qqq - 1 : 0;
  return {
    price_ret: r(price_ret, 4),
    nav_ret: r(nav_ret, 4),
    premium_contrib: r(premium_contrib, 4),
    qqq_ret: r(qqq_ret, 4),
    vs_qqq: r(price_ret - qqq_ret, 4),
  };
}

function buildRawEtf(etf) {
  const updatedAt = etf.updatedAt || new Date().toISOString();
  const qqqMap = {};
  for (const p of etf.qqqHist || []) if (p && p.d) qqqMap[p.d] = p.v;

  const anByCode = {};
  for (const it of (etf.analytics && etf.analytics.items) || []) anByCode[it.code] = it;
  const fxRaw = (etf.analytics && etf.analytics.fx) || {};
  const fairByCode = anByCode;

  const rawEtfs = (etf.etfs || []).map((e) => {
    const an = anByCode[e.code] || {};
    const fair = an.fair || {};
    const dynHist = Array.isArray(an.dynPremHist) ? an.dynPremHist : [];
    const premPctMap = {};
    for (const p of dynHist) if (p && p.d && Number.isFinite(p.v)) premPctMap[p.d] = p.v;
    const navPremMap = {};
    for (const p of e.premHist || []) if (p && p.d && Number.isFinite(p.v)) navPremMap[p.d] = p.v;

    const hist = Array.isArray(e.hist) ? e.hist : [];
    const lastDay = hist.length ? hist[hist.length - 1].d : updatedAt.slice(0, 10);
    const livePremPct = num(e.premiumPct) ?? num(fair.dynamicPremiumPct) ?? num(e.navPremiumPct) ?? 0;
    const expostPremPct = num(e.navPremiumPct) ?? 0;
    if (premPctMap[lastDay] == null) premPctMap[lastDay] = livePremPct;

    // 2026-12-17 这类 A 股交易日没有对应美股收盘，沿用最近一个已知 QQQ 收盘价（隔夜映射）
    let lastQqq = null;
    const series = hist.map((h) => {
      const o = Number.isFinite(h.open) ? h.open : h.v;
      const prem = premPctMap[h.d] != null ? premPctMap[h.d] : navPremMap[h.d];
      const q = qqqMap[h.d] != null ? qqqMap[h.d] : lastQqq;
      if (qqqMap[h.d] != null) lastQqq = qqqMap[h.d];
      return {
        date: h.d,
        open: r(o, 3),
        high: r(Math.max(o, h.v), 3),
        low: r(Math.min(o, h.v), 3),
        close: r(h.v, 3),
        premium: prem != null ? r(prem / 100, 4) : null,
        qqq: q != null ? r(q, 2) : null,
      };
    });

    const last = hist.length ? hist[hist.length - 1] : {};
    const prevClose = hist.length >= 2 ? hist[hist.length - 2].v : null;
    const open = Number.isFinite(last.open) ? last.open : e.price;
    const iopv = num(e.iopv) ?? num(fair.fairNav) ?? num(e.nav) ?? num(e.price);
    const k5 = an.kill5d || {};
    const sim = k5.similarHistoryStats || {};
    const all = k5.allHistoryStats || {};
    const premVals = Object.values(premPctMap).filter(Number.isFinite);
    const premAvg = premVals.length ? premVals.reduce((s, v) => s + v, 0) / premVals.length : livePremPct;
    const upMove = (sim.targetMoves || []).find((m) => m.key === 'up3pp');
    const riskLabel = livePremPct >= 30 ? '极高溢价 · 严防杀溢价' : livePremPct >= 15 ? '高溢价警戒 · 禁追高' : '溢价温和';

    const kp = {
      sample_n: sim.sampleCount || all.sampleCount || 0,
      bucket_label: sim.note || '相近溢价区间',
      prob_drop_2pp: Number.isFinite(sim.hitRate2pp) ? sim.hitRate2pp / 100 : null,
      prob_drop_3pp: Number.isFinite(sim.hitRate35pp) ? sim.hitRate35pp / 100 : null,
      prob_up_2pp: upMove && Number.isFinite(upMove.hitRatePct) ? upMove.hitRatePct / 100 : null,
      avg_5d_chg_pp: Number.isFinite(sim.medianFutureEndPct) ? r(sim.medianFutureEndPct - livePremPct, 2) : null,
      worst_5d_chg_pp: Number.isFinite(sim.maxDrawdownPp) ? r(-Math.abs(sim.maxDrawdownPp), 2) : null,
      percentile: Number.isFinite(k5.premiumPercentile120d) ? r(k5.premiumPercentile120d / 100, 4) : null,
      min: premVals.length ? r(Math.min(...premVals) / 100, 4) : 0,
      max: premVals.length ? r(Math.max(...premVals) / 100, 4) : 0,
      mean: r(premAvg / 100, 4),
    };

    const premiumSource = num(e.iopv) != null
      ? '腾讯实时 IOPV'
      : (num(fair.dynamicPremiumPct) != null ? '动态公允价值（模型估算）' : '官方净值事后口径');
    const quoteTime = (e.quality && e.quality.quoteAt)
      ? String(e.quality.quoteAt).replace('T', ' ').slice(0, 19)
      : `${lastDay} ${String(updatedAt).slice(11, 19)}`;

    return {
      code: e.code,
      name: String(e.name || e.code).replace(/\s+/g, ''),
      short_name: e.shortName || e.name || e.code,
      benchmark: e.benchmark || '纳斯达克100',
      benchmark_group: BENCH_GROUP[e.code] || 'NDX',
      color: COLOR_MAP[e.code] || e.color || '#2563eb',
      price: num(e.price) ?? 0,
      change_pct: Number.isFinite(e.chgPct) ? e.chgPct / 100 : 0,
      open,
      high: Math.max(open || 0, num(e.price) ?? 0) || open,
      low: Math.min(open || 0, num(e.price) ?? 0) || open,
      prev_close: prevClose,
      turnover: Number.isFinite(e.turnoverYi) ? e.turnoverYi * 1e8 : null,
      avg_turnover_20d: Number.isFinite(e.avg20AmtYi) && e.avg20AmtYi > 0 ? e.avg20AmtYi * 1e8 : null,
      turnover_rate: Number.isFinite(e.turnoverRate) ? e.turnoverRate / 100 : null,
      vol_ratio: num(e.volRatio),
      iopv,
      official_nav: num(e.nav),
      official_nav_date: e.navDate || null,
      premium_source: premiumSource,
      live_premium: r(livePremPct / 100, 4),
      expost_premium: r(expostPremPct / 100, 4),
      risk_tier: livePremPct >= 30 ? 'extreme' : livePremPct >= 15 ? 'high' : 'normal',
      risk_label: riskLabel,
      sub_status: e.sgzt || '场内买入',
      red_status: e.shzt || '场内卖出',
      restricted_days_30: (Number(e.paused30d) || 0) + (Number(e.limited30d) || 0),
      quote_time: quoteTime,
      kill_premium_5d: kp,
      attribution_5d: attribution(series, 5),
      attribution_20d: attribution(series, 20),
      history: series,
      flow_history: (Array.isArray(e.flowHist) ? e.flowHist : []).slice(-90).map((p) => ({
        d: p.d,
        shares_yi: num(p.sharesYiEst),
        net_shares_yi: num(p.netSharesYiEst),
        net_amt_yi: num(p.netAmtYiEst),
        anomaly: !!p.anomaly,
      })),
      net5d_amt_yi: num(e.net5dAmtYiEst),
      net20d_amt_yi: num(e.net20dAmtYiEst),
      net5d_incomplete: !!e.net5dIncomplete,
      net20d_incomplete: !!e.net20dIncomplete,
      latest_shares_yi: num(e.latestSharesYi),
    };
  });

  const v = etf.verdict || {};
  const rawVerdict = {
    score: Number.isFinite(v.score) ? v.score : 0,
    max_score: 4,
    headline: v.label || '',
    action: v.summary || '',
    cards: (v.dims || []).map((d) => ({
      name: d.name,
      score: toneScore(d.tone),
      status: d.conclusion || '',
      value: d.value || '',
      sub: d.detail || '',
    })),
  };

  const compare = (etf.research && etf.research.compare) || {};
  const swEst = ((compare.switchCost || {}).estimates || [])[0];
  const crossNote = (compare.crossBenchmark || {}).note || '';
  const rawSwitch = swEst && swEst.estimateAvailable ? {
    available: true,
    pair: [swEst.from, swEst.to],
    dearer_code: swEst.from,
    dearer_name: '',
    cheaper_code: swEst.to,
    cheaper_name: '',
    dearer_premium: swEst.highPremiumPct / 100,
    cheaper_premium: swEst.lowPremiumPct / 100,
    gross_spread: swEst.premiumGapPp / 100,
    friction: swEst.assumedCostPct / 100,
    net_advantage: swEst.netAdvantagePp / 100,
    note_159509: crossNote,
  } : {
    available: false,
    note_159509: crossNote,
  };

  return {
    generated_at: updatedAt,
    generated_at_utc: updatedAt,
    fx: {
      pair: 'USD/CNY',
      price: num(fxRaw.value),
      prev_close: null,
      change_1d: Number.isFinite(fxRaw.chg1dPct) ? fxRaw.chg1dPct / 100 : null,
      change_20d: null,
      fred_date: fxRaw.date || null,
    },
    verdict: rawVerdict,
    switch_calc: rawSwitch,
    etfs: rawEtfs,
  };
}

function buildRawVol(vol, fg, state) {
  const vix = vol && vol.spot && vol.spot['^VIX'] ? num(vol.spot['^VIX'].price) : null;
  const volFg = (vol && vol.fearGreed) || {};
  const score = num(fg && fg.score) ?? num(volFg.score);
  const ratingKey = (fg && (fg.rating || '')) || volFg.rating || '';
  const ratingCn = (fg && fg.ratingCn) || volFg.ratingCn || RATING_CN[ratingKey] || ratingKey || '';
  const m = state && state.signal && state.signal.momentum;
  return {
    generated_at: (vol && vol.generatedAt) || new Date().toISOString(),
    fear_greed: { score, rating_cn: ratingCn },
    vol_metrics: { vix_live: vix },
    left_side_reference: m && Number.isFinite(m.tacticalHits) ? { hits: m.tacticalHits, total: 3 } : null,
  };
}

function buildRawM5(state, usDate) {
  const gen = (state && state.generatedAt) || new Date().toISOString();
  if (!state || !state.signal) return { generated_at: gen, current: null };
  const sig = state.signal;
  const asOf = usDate || (state.asOf && state.asOf.qqq) || gen.slice(0, 10);
  const targetText = sig.tier != null
    ? `档位 ${sig.tier} · ${sig.tierName || ''}`.trim()
    : (sig.target || '');
  return {
    generated_at: gen,
    current: {
      latest_completed_us_trading_day: asOf,
      effective_us_trading_day: gen.slice(0, 10),
      target: targetText,
      target_label: sig.target || (sig.tierName ? `${sig.tierName}` : ''),
      previous_target: '',
    },
  };
}

let cache = { key: '', etf: '', vol: '', m5: '' };

/** 返回已序列化的三分接口响应（输入指纹不变则直接复用字符串） */
function getPackFeedsJson() {
  const etfRow = db.kvGet('etf');
  const etf = etfRow && etfRow.value;
  if (!etf || !Array.isArray(etf.etfs) || !etf.etfs.length) return null;
  const volRow = db.kvGet('vol-snapshot');
  const fgRow = db.kvGet('fear-greed');
  const state = loadState();
  const key = [
    etf.updatedAt || '',
    etfRow.updatedAt || '',
    volRow ? volRow.updatedAt : '',
    fgRow ? fgRow.updatedAt : '',
    state ? (state.generatedAt || '') : '',
    state ? (state.fetchedAt || '') : '',
  ].join('|');
  if (cache.key === key) return cache;
  const rawEtf = buildRawEtf(etf);
  const rawVol = buildRawVol(volRow && volRow.value, fgRow && fgRow.value, state);
  const qqqHist = Array.isArray(etf.qqqHist) ? etf.qqqHist : [];
  const usDate = (etf.forecast && etf.forecast.qqqDate)
    || (qqqHist.length ? qqqHist[qqqHist.length - 1].d : null);
  const rawM5 = buildRawM5(state, usDate);
  cache = { key, etf: JSON.stringify(rawEtf), vol: JSON.stringify(rawVol), m5: JSON.stringify(rawM5) };
  return cache;
}

module.exports = { getPackFeedsJson, buildRawEtf, buildRawVol, buildRawM5 };
