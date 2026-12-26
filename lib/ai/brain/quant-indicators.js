'use strict';

/**
 * 华尔街高级量化补盲指标算子（lib/ai/brain/quant-indicators.js）
 * 直读 SQLite 物理日线底仓（market_bars），零外部请求，复用 shared.js 统计基础算子。
 */

const db = require('../../db');
const {
  r1, r2, returnsMap, pearson, alignedPairReturns, stdev,
  realizedVolPct, pctChange, ratioSeries, zScore252,
} = require('./shared');

const MAG7 = ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA'];

function loadBars(symbol, barsMap, limit = 300) {
  if (barsMap && Object.prototype.hasOwnProperty.call(barsMap, symbol)) {
    return Array.isArray(barsMap[symbol]) ? barsMap[symbol] : [];
  }
  try {
    return db.barsGet(symbol, { freq: '1d', limit });
  } catch {
    return [];
  }
}

/* ==================== 1. 股债动态相关性政体 ==================== */

function computeStockBondCorr(barsMap) {
  const rQ = returnsMap(loadBars('QQQ', barsMap, 120));
  const rT = returnsMap(loadBars('TLT', barsMap, 120));
  const p20 = alignedPairReturns(rQ, rT, 20);
  const p60 = alignedPairReturns(rQ, rT, 60);
  const corr20 = r2(pearson(p20.xs, p20.ys));
  const corr60 = r2(pearson(p60.xs, p60.ys));

  if (corr60 === null) {
    return {
      id: 'stock_bond_corr', name: '股债动态相关性 Corr(QQQ, TLT)', status: 'missing',
      corr20: null, corr60: null, regime: '数据欠缺', reading: '数据欠缺',
      note: '缺少 QQQ 或 TLT 物理日线', navHref: '/liquidity#liqCurve', lineageAssetId: 'raw.bars.qqq_1d',
    };
  }
  let regime = '中性过渡（对冲不稳定）';
  let status = 'warn';
  let note = '股债相关性处于零轴附近，长债避险缓冲效果时强时弱。';
  if (corr60 >= 0.35) {
    regime = '正相关政体（股债同杀 · TLT 对冲失效）';
    status = 'hit';
    note = '美债与纳指同向波动，长端抛售会无缓冲直击 QQQ 且触发 60/40 与风险平价基金同步去杠杆；对冲应选现金/短债或期权而非 TLT。';
  } else if (corr60 <= -0.25) {
    regime = '负相关政体（经典 60/40 对冲有效）';
    status = 'ok';
    note = '股市下跌时长债同步上涨提供缓冲，市场主要交易增长而非利率冲击。';
  }
  return {
    id: 'stock_bond_corr', name: '股债动态相关性 Corr(QQQ, TLT)', status, corr20, corr60, regime,
    reading: `60日 ${corr60 > 0 ? '+' : ''}${corr60.toFixed(2)} · 20日 ${corr20 !== null ? `${corr20 > 0 ? '+' : ''}${corr20.toFixed(2)}` : '--'}`,
    note, navHref: '/liquidity#liqCurve', lineageAssetId: 'raw.bars.qqq_1d',
  };
}

/* ==================== 2. Mag7 两两相关性 & 离散度 ==================== */

function computeMag7Dispersion(barsMap) {
  const rets = {};
  const chg20 = [];
  for (const sym of MAG7) {
    const b = loadBars(sym, barsMap, 100);
    if (b.length >= 25) {
      rets[sym] = returnsMap(b);
      const c20 = pctChange(b, 20);
      if (c20 !== null) chg20.push({ sym, chg20: r1(c20) });
    }
  }
  const syms = Object.keys(rets);
  if (syms.length < 4) {
    return {
      id: 'mag7_dispersion', name: 'Mag7 两两相关性与离散度', status: 'missing',
      corr20: null, corr60: null, corrDelta: null, dispersion20Pct: null,
      reading: '数据欠缺', note: 'Mag7 日线样本不足', navHref: '/leading#leadMag7', lineageAssetId: 'std.leading.structure',
    };
  }

  let sum20 = 0, cnt20 = 0, sum60 = 0, cnt60 = 0;
  for (let i = 0; i < syms.length; i++) {
    for (let j = i + 1; j < syms.length; j++) {
      const c20 = pearson(alignedPairReturns(rets[syms[i]], rets[syms[j]], 20).xs, alignedPairReturns(rets[syms[i]], rets[syms[j]], 20).ys);
      if (c20 !== null) { sum20 += c20; cnt20++; }
      const p60 = alignedPairReturns(rets[syms[i]], rets[syms[j]], 60);
      const c60 = pearson(p60.xs, p60.ys);
      if (c60 !== null) { sum60 += c60; cnt60++; }
    }
  }
  const corr20 = cnt20 ? r2(sum20 / cnt20) : null;
  const corr60 = cnt60 ? r2(sum60 / cnt60) : null;
  const corrDelta = (corr20 !== null && corr60 !== null) ? r2(corr20 - corr60) : null;
  const dispersion20Pct = chg20.length >= 4 ? r1(stdev(chg20.map((x) => x.chg20))) : null;
  chg20.sort((a, b) => b.chg20 - a.chg20);
  const leader = chg20[0] || null;
  const laggard = chg20[chg20.length - 1] || null;

  let status = 'ok';
  let note = '龙头内部分化轮动正常，暂未出现“相关性趋向 1”的宏观一刀切抛售。';
  if ((corr20 !== null && corr20 >= 0.65) || (corrDelta !== null && corrDelta >= 0.18)) {
    status = 'hit';
    note = 'Mag7 两两相关性显著飙升（"All Correlations Go to 1"），机构正在按指数/宏观篮子无差别同向交易，系统性波动风险骤增。';
  } else if ((corr20 !== null && corr20 >= 0.48) || (dispersion20Pct !== null && dispersion20Pct >= 9.0)) {
    status = 'warn';
    note = dispersion20Pct >= 9.0
      ? `龙头内部 20 日离散度高达 ${dispersion20Pct}%（领涨 ${leader?.sym} ${leader?.chg20}% vs 掉队 ${laggard?.sym} ${laggard?.chg20}%），资金剧烈分化换手。`
      : '龙头联动度抬头，警惕宏观因素重新主导个股基本面。';
  }

  return {
    id: 'mag7_dispersion', name: 'Mag7 两两相关性与离散度', status,
    corr20, corr60, corrDelta, dispersion20Pct, leader, laggard,
    reading: `20日均相关 ${corr20 ?? '--'} (60日 ${corr60 ?? '--'}) · 20日离散 ${dispersion20Pct ?? '--'}%`,
    note, navHref: '/leading#leadMag7', lineageAssetId: 'std.leading.structure',
  };
}

/* ==================== 3. 科技波动率溢价 & 尾部肥尾 VaR/CVaR ==================== */

function computeVolTailRisk(barsMap) {
  const qqq = loadBars('QQQ', barsMap, 260);
  const vixBars = loadBars('^VIX', barsMap, 260);
  const vxnBars = loadBars('^VXN', barsMap, 60);
  const vix9dBars = loadBars('^VIX9D', barsMap, 60);

  const vixLast = vixBars.length ? Number(vixBars[vixBars.length - 1].close) : null;
  const vxnLast = vxnBars.length ? Number(vxnBars[vxnBars.length - 1].close) : null;
  const vix9dLast = vix9dBars.length ? Number(vix9dBars[vix9dBars.length - 1].close) : null;

  const vxnVixRatio = (vxnLast && vixLast) ? r2(vxnLast / vixLast) : null;
  const vix9dRatio = (vix9dLast && vixLast) ? r2(vix9dLast / vixLast) : null;
  let vixPctile252 = null;
  if (vixBars.length >= 60 && vixLast !== null) {
    const win = vixBars.slice(-252).map((b) => Number(b.close)).filter(Number.isFinite);
    vixPctile252 = Math.round((win.filter((x) => x <= vixLast).length / win.length) * 100);
  }

  let var95Pct = null, cvar95Pct = null, skew252 = null;
  if (qqq.length >= 60) {
    const slice = qqq.slice(-253);
    const rets = [];
    for (let i = 1; i < slice.length; i++) {
      const p = Number(slice[i - 1].close);
      const c = Number(slice[i].close);
      if (p > 0 && c > 0) rets.push((c / p - 1) * 100);
    }
    if (rets.length >= 40) {
      const sorted = rets.slice().sort((a, b) => a - b);
      const cutIdx = Math.max(1, Math.floor(sorted.length * 0.05));
      var95Pct = r2(sorted[cutIdx - 1]);
      cvar95Pct = r2(sorted.slice(0, cutIdx).reduce((a, b) => a + b, 0) / cutIdx);
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const sd = stdev(rets);
      if (sd && sd > 1e-9) {
        skew252 = r2(rets.reduce((a, b) => a + Math.pow((b - mean) / sd, 3), 0) / rets.length);
      }
    }
  }

  let status = 'ok';
  let note = '科技相对波动溢价与短端事件结构温和，肥尾风险在常态区间。';
  if ((vxnVixRatio !== null && vxnVixRatio >= 1.38) || (vix9dRatio !== null && vix9dRatio >= 1.05) || (cvar95Pct !== null && cvar95Pct <= -3.8)) {
    status = 'hit';
    note = (vxnVixRatio >= 1.38)
      ? `VXN/VIX 升至 ${vxnVixRatio}（科技专属恐慌溢价显著高于标普），且 95% 极端尾部单日均亏 ${cvar95Pct ?? '--'}%，严控杠杆防肥尾冲击。`
      : `超短端事件脉冲或左尾肥尾风险触发（VIX9D/VIX ${vix9dRatio ?? '--'} · 95% CVaR ${cvar95Pct ?? '--'}%），坏日子杀伤远超常态波动。`;
  } else if ((vix9dRatio !== null && vix9dRatio <= 0.82) || (cvar95Pct !== null && cvar95Pct <= -3.0)) {
    status = 'warn';
    note = (vix9dRatio <= 0.82)
      ? `VIX9D/VIX 低至 ${vix9dRatio}（超短端卖波动极度自满），叠加 QQQ 95% CVaR ${cvar95Pct ?? '--'}%，小心突发消息引发短端 Gamma 踩踏。`
      : `QQQ 左尾 95% 极端单日预期亏损 ${cvar95Pct}%（VaR ${var95Pct}%），高杠杆尾部承压偏重。`;
  }

  return {
    id: 'vol_tail_risk', name: '科技波动溢价 & 左尾 CVaR 肥尾', status,
    vxnVixRatio, vix9dRatio, vixPctile252, var95Pct, cvar95Pct, skew252,
    reading: `VXN/VIX ${vxnVixRatio ?? '--'} · 9D/VIX ${vix9dRatio ?? '--'} · 95% CVaR ${cvar95Pct !== null ? `${cvar95Pct}%` : '--'}`,
    note, navHref: '/vol#volVerdictCard', lineageAssetId: 'std.vol.snapshot',
  };
}

/* ==================== 4. 杠杆 ETF 波动率损耗测算器 ==================== */

function computeTqqqDrag(barsMap) {
  const qqq = loadBars('QQQ', barsMap, 90);
  const tqqq = loadBars('TQQQ', barsMap, 90);
  const rv20 = r1(realizedVolPct(qqq, 20));
  const rv60 = r1(realizedVolPct(qqq, 60));
  const theoreticalAnnualDecayPct = rv20 !== null ? r1(3 * Math.pow(rv20 / 100, 2) * 100) : null;

  const q20 = pctChange(qqq, 20);
  const t20 = pctChange(tqqq, 20);
  const slippage20Pp = (q20 !== null && t20 !== null) ? r2(t20 - 3 * q20) : null;

  const q60 = pctChange(qqq, 60);
  const t60 = pctChange(tqqq, 60);
  const slippage60Pp = (q60 !== null && t60 !== null) ? r2(t60 - 3 * q60) : null;

  if (rv20 === null) {
    return {
      id: 'tqqq_drag', name: 'TQQQ 杠杆波动率损耗与滑点', status: 'missing',
      rv20: null, theoreticalAnnualDecayPct: null, slippage20Pp: null, slippage60Pp: null,
      reading: '数据欠缺', note: '缺少 QQQ/TQQQ 日线', navHref: '/m5#m5Charts', lineageAssetId: 'derived.m5_state',
    };
  }

  let status = 'ok';
  let note = 'QQQ 波动温和，3x 杠杆波动损耗可控，适合顺势复利。';
  if (theoreticalAnnualDecayPct >= 28 || (slippage60Pp !== null && slippage60Pp <= -8)) {
    status = 'hit';
    note = `当前 QQQ 20日年化实波 ${rv20}%，3x 杠杆理论年化波动损耗高达 -${theoreticalAnnualDecayPct}%（60日实盘相对 3×QQQ 偏差 ${slippage60Pp !== null ? `${slippage60Pp > 0 ? '+' : ''}${slippage60Pp}pp` : '--'}）；震荡高波期死拿高杠杆会持续隐形失血！`;
  } else if (theoreticalAnnualDecayPct >= 16 || (slippage20Pp !== null && slippage20Pp <= -3)) {
    status = 'warn';
    note = `杠杆年化波动损耗升至 -${theoreticalAnnualDecayPct}%，高波动来回拉锯时须控制 TQQQ/融资比例。`;
  }

  return {
    id: 'tqqq_drag', name: 'TQQQ 杠杆波动率损耗与滑点', status,
    rv20, rv60, theoreticalAnnualDecayPct, slippage20Pp, slippage60Pp,
    reading: `理论年化损耗 -${theoreticalAnnualDecayPct}% · 20日滑点 ${slippage20Pp !== null ? `${slippage20Pp > 0 ? '+' : ''}${slippage20Pp}pp` : '--'} · 60日 ${slippage60Pp !== null ? `${slippage60Pp > 0 ? '+' : ''}${slippage60Pp}pp` : '--'}`,
    note, navHref: '/m5#m5Charts', lineageAssetId: 'derived.m5_state',
  };
}

/* ==================== 5. O'Neil 25日机构派发日与相对动量 ==================== */

function computeDistributionMicro(barsMap) {
  const qqq = loadBars('QQQ', barsMap, 90);
  const spy = loadBars('SPY', barsMap, 90);
  if (qqq.length < 30) {
    return {
      id: 'distribution_micro', name: "O'Neil 25日机构派发日与相对动量", status: 'missing',
      distDays25: null, distDates: [], qqqSpyAlpha20Pp: null, volSqueezeRatio: null,
      reading: '数据欠缺', note: '缺少 QQQ OHLCV 物理日线', navHref: '/m5#m5RallyDriver', lineageAssetId: 'raw.bars.qqq_1d',
    };
  }

  const tail26 = qqq.slice(-26);
  const distDates = [];
  for (let i = 1; i < tail26.length; i++) {
    const prev = tail26[i - 1];
    const cur = tail26[i];
    const ret = (cur.close / prev.close - 1) * 100;
    if (ret <= -0.20 && cur.volume > 0 && prev.volume > 0 && cur.volume > prev.volume) {
      distDates.push({ date: cur.date, retPct: r2(ret) });
    }
  }
  const distDays25 = distDates.length;
  const q20 = pctChange(qqq, 20);
  const s20 = pctChange(spy, 20);
  const qqqSpyAlpha20Pp = (q20 !== null && s20 !== null) ? r2(q20 - s20) : null;
  const rv10 = realizedVolPct(qqq, 10);
  const rv60 = realizedVolPct(qqq, 60);
  const volSqueezeRatio = (rv10 !== null && rv60 !== null && rv60 > 0) ? r2(rv10 / rv60) : null;

  let status = 'ok';
  let note = '过去 25 交易日未见机构密集放量派发，量价筹码结构健康。';
  if (distDays25 >= 6) {
    status = 'hit';
    note = `近 25 交易日累计出现 ${distDays25} 个 O'Neil 放量派发日（≥6 高危见顶红线），表明机构正在借反弹悄然派发筹码，切忌盲目追高。`;
  } else if (distDays25 >= 4 || (volSqueezeRatio !== null && volSqueezeRatio >= 1.35)) {
    status = 'warn';
    note = distDays25 >= 4
      ? `近 25 日已累计 ${distDays25} 个机构放量派发日（临界承压），同时波动扩张比 RV10/RV60 = ${volSqueezeRatio ?? '--'}，需紧盯关键均线得失。`
      : `短期波动率相对 60 日显著扩张（RV10/RV60 = ${volSqueezeRatio}），处于高波动变盘期。`;
  } else if (volSqueezeRatio !== null && volSqueezeRatio <= 0.65) {
    status = 'warn';
    note = `波动率极致压缩（RV10/RV60 = ${volSqueezeRatio}），往往预示即将出现单边大方向突破或破位。`;
  }

  return {
    id: 'distribution_micro', name: "O'Neil 25日机构派发日与相对动量", status,
    distDays25, distDates: distDates.slice(-6), qqqSpyAlpha20Pp, volSqueezeRatio,
    reading: `派发日 ${distDays25} 天/25日 · QQQ-SPY 20日 ${qqqSpyAlpha20Pp !== null ? `${qqqSpyAlpha20Pp > 0 ? '+' : ''}${qqqSpyAlpha20Pp}pp` : '--'} · RV10/60 ${volSqueezeRatio ?? '--'}`,
    note, navHref: '/m5#m5RallyDriver', lineageAssetId: 'raw.bars.qqq_1d',
  };
}

/* ==================== 6. 跨资产流动性金丝雀（含 USD/JPY 补盲） ==================== */

function computeCrossAssetCanaries(barsMap) {
  const jpy = loadBars('JPY=X', barsMap, 260);
  const hyg = loadBars('HYG', barsMap, 260);
  const lqd = loadBars('LQD', barsMap, 260);
  const xly = loadBars('XLY', barsMap, 260);
  const xlp = loadBars('XLP', barsMap, 260);
  const iwm = loadBars('IWM', barsMap, 260);
  const qqq = loadBars('QQQ', barsMap, 260);
  const btc = loadBars('BTC-USD', barsMap, 260);

  function mkCanary(id, name, series, { digits = 2, warnLowChg = -3, hitLowChg = -6, navHref, desc }) {
    if (!series || series.length < 22) {
      return { id, name, latest: null, chg20Pct: null, z252: null, status: 'missing', navHref, desc };
    }
    const latest = Number(series[series.length - 1].close);
    const chg20 = pctChange(series, 20);
    const z = zScore252(series);
    const status = chg20 !== null ? (chg20 <= hitLowChg ? 'hit' : chg20 <= warnLowChg ? 'warn' : 'ok') : 'ok';
    return { id, name, latest: Number(latest.toFixed(digits)), chg20Pct: r1(chg20), z252: r2(z), status, navHref, desc };
  }

  const items = [
    mkCanary('usdjpy', 'USD/JPY 日元套息锚(底仓补盲)', jpy, { digits: 2, warnLowChg: -2.0, hitLowChg: -3.5, navHref: '/liquidity#liqCarry', desc: '日元急升(跌幅≤-3.5%)诱发全球套息交易平仓冲击' }),
    mkCanary('hyg_lqd', 'HYG/LQD 实时信用偏好', ratioSeries(hyg, lqd, 260), { digits: 3, warnLowChg: -1.2, hitLowChg: -2.5, navHref: '/leading#leadCross', desc: '高频可交易信用比，领先 FRED 滞后信用利差' }),
    mkCanary('xly_xlp', 'XLY/XLP 进攻vs防御消费', ratioSeries(xly, xlp, 260), { digits: 3, warnLowChg: -3.0, hitLowChg: -6.0, navHref: '/leading#leadBreadth', desc: '资金拥抱可选进攻还是躲入必需防御' }),
    mkCanary('iwm_qqq', 'IWM/QQQ 大小盘广度轮动', ratioSeries(iwm, qqq, 260), { digits: 3, warnLowChg: -3.5, hitLowChg: -6.5, navHref: '/leading#leadBreadth', desc: '罗素2000相对纳指强弱，衡量风险偏好外溢宽度' }),
    mkCanary('btc', 'BTC-USD 边际美元流动金丝雀', btc, { digits: 0, warnLowChg: -10.0, hitLowChg: -18.0, navHref: '/leading#leadCross', desc: '24×7 全球边际流动性最敏感先锋指标' }),
  ];

  const hitCount = items.filter((x) => x.status === 'hit').length;
  const warnCount = items.filter((x) => x.status === 'warn').length;
  return {
    id: 'cross_asset_canaries', name: '跨资产流动性金丝雀（物理底仓实时补盲）',
    status: hitCount > 0 ? 'hit' : warnCount >= 2 ? 'warn' : 'ok',
    items, hitCount, warnCount,
  };
}

module.exports = {
  computeStockBondCorr,
  computeMag7Dispersion,
  computeVolTailRisk,
  computeTqqqDrag,
  computeDistributionMicro,
  computeCrossAssetCanaries,
};
