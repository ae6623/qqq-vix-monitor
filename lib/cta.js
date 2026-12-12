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

const db = require('./db');
const { curlGet, fetchFred, PROXY } = require('./liquidity');

const KV_KEY = 'cta';
const TTL_MS = 30 * 60 * 1000;
const TARGET_VOL_PCT = 12;

const UNIVERSE = [
  { key: 'es', symbol: 'ES=F', name: '标普 500 期货', assetClass: '股指' },
  { key: 'nq', symbol: 'NQ=F', name: '纳指 100 期货', assetClass: '股指' },
  { key: 'zb', symbol: 'ZB=F', name: '美债 30Y 期货', assetClass: '利率' },
  { key: 'cl', symbol: 'CL=F', name: 'WTI 原油期货', assetClass: '商品' },
  { key: 'gc', symbol: 'GC=F', name: '黄金期货', assetClass: '商品' },
  { key: 'dx', symbol: 'DX-Y.NYB', name: '美元指数', assetClass: '外汇' },
  { key: 'jpy', symbol: 'JPY=X', name: 'USD/JPY', assetClass: '外汇' },
];

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

/** Yahoo chart 日线 OHLC（需浏览器头 + 本机代理），range 默认 2 年 */
async function fetchYahooOhlc(symbol, range = '2y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      // Yahoo 直连在本机会返回 HTML 验证页（200），必须走本机代理
      text = await curlGet(url, { timeout: 20, proxy: PROXY || undefined, headers });
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      lastErr = new Error(`Yahoo ${symbol} 返回非 JSON（${String(text).slice(0, 40).replace(/\s+/g, ' ')}）`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const r = json.chart?.result?.[0];
    if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
    const q = r.indicators?.quote?.[0] || {};
    const rows = [];
    (r.timestamp || []).forEach((t, i) => {
      const c = q.close?.[i];
      if (c == null || !Number.isFinite(c)) return;
      const h = Number.isFinite(q.high?.[i]) ? q.high[i] : c;
      const l = Number.isFinite(q.low?.[i]) ? q.low[i] : c;
      const o = Number.isFinite(q.open?.[i]) ? q.open[i] : c;
      rows.push({ date: new Date(t * 1000).toISOString().slice(0, 10), open: o, high: h, low: l, close: c });
    });
    const meta = r.meta || {};
    if (Number.isFinite(meta.regularMarketPrice) && meta.regularMarketTime) {
      const d = new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10);
      if (rows.length && rows[rows.length - 1].date < d) {
        const p = meta.regularMarketPrice;
        rows.push({ date: d, open: p, high: p, low: p, close: p });
      }
    }
    if (rows.length < 130) throw new Error(`Yahoo ${symbol} 数据不足（${rows.length} 点）`);
    return rows;
  }
  throw lastErr || new Error(`Yahoo ${symbol} 请求失败`);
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
  if (candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose)));
  }
  const recent = trs.slice(-period);
  return recent.reduce((a, b) => a + b, 0) / period;
}

function calcAnnVol(closes, lookback = 20) {
  if (closes.length < lookback + 1) return null;
  const slice = closes.slice(-(lookback + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) rets.push(slice[i] / slice[i - 1] - 1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function breakoutOf(candles, period, close) {
  if (candles.length < period + 1) return { signal: '数据不足', high: null, low: null };
  const win = candles.slice(-(period + 1), -1);
  const high = Math.max(...win.map((c) => c.high));
  const low = Math.min(...win.map((c) => c.low));
  const signal = close > high ? `向上突破${period}日高点` : close < low ? `向下跌破${period}日低点` : '区间震荡';
  return { signal, high: round(high, 2), low: round(low, 2) };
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
    hist,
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

async function collect() {
  const tasks = [
    ...UNIVERSE.map((a) => fetchYahooOhlc(a.symbol).then((candles) => ({ asset: a, candles }))),
    fetchYahooOhlc('QQQ').then((candles) => ({ qqq: candles })),
    fetchFred('BAMLH0A0HYM2', 30).then((s) => ({ hy: s })),
    fetchFred('DGS10', 30).then((s) => ({ dgs10: s })),
  ];
  const results = await Promise.allSettled(tasks);
  const errors = [];
  const items = [];
  let qqqCandles = null;
  let hySeries = null;
  let dgs10Series = null;
  results.forEach((r, idx) => {
    if (r.status === 'rejected') {
      const label = idx < UNIVERSE.length ? UNIVERSE[idx].symbol : idx === UNIVERSE.length ? 'QQQ' : idx === UNIVERSE.length + 1 ? 'FRED HY OAS' : 'FRED DGS10';
      errors.push(`${label}: ${r.reason?.message || r.reason}`);
      return;
    }
    const v = r.value;
    if (v.asset) {
      try {
        items.push(analyzeAsset(v.asset, v.candles));
      } catch (e) {
        errors.push(`${v.asset.symbol}: ${e.message}`);
      }
    } else if (v.qqq) qqqCandles = v.qqq;
    else if (v.hy) hySeries = v.hy;
    else if (v.dgs10) dgs10Series = v.dgs10;
  });

  if (items.length < 4) throw new Error('CTA 可用品种不足：' + errors.join('; '));

  const avgTrendScore = round(items.reduce((s, x) => s + x.trendScore, 0) / items.length, 2);
  const longs = items.filter((x) => x.trendScore >= 2).length;
  const shorts = items.filter((x) => x.trendScore <= -2).length;
  const summary = {
    tracked: items.length,
    avgTrendScore,
    longs,
    shorts,
    neutrals: items.length - longs - shorts,
    breakoutsUp: items.filter((x) => x.breakout20.startsWith('向上')).length,
    breakoutsDown: items.filter((x) => x.breakout20.startsWith('向下')).length,
    regime: avgTrendScore >= 1
      ? '顺势偏多主导'
      : avgTrendScore <= -1 ? '顺势偏空主导' : '跨品种分化 / 震荡',
    regimeNote: avgTrendScore >= 1
      ? '多数品种站上中长均线且向上突破，趋势跟踪策略的风险偏好偏高。'
      : avgTrendScore <= -1
        ? '多数品种跌破中长均线且向下突破，趋势策略偏防御或持有空头。'
        : '多空信号相互抵消，趋势策略最容易在假突破里回撤，仓位应更依赖波动率调节。',
  };

  const qqq = qqqCandles
    ? qqqCandles.slice(-320).map((c) => ({ d: c.date, v: round(c.close, 2) }))
    : [];
  const asOfList = items.map((x) => x.asOf).filter(Boolean).sort();
  return {
    generatedAt: new Date().toISOString(),
    asOf: asOfList.length ? asOfList[asOfList.length - 1] : null,
    summary,
    macro: {
      hyOas: macroChange(hySeries),
      dgs10: macroChange(dgs10Series),
    },
    qqq,
    items,
    errors,
  };
}

function readCache() {
  const row = db.kvGet(KV_KEY);
  if (row && row.value && Array.isArray(row.value.items)) return { ...row.value, _at: row.updatedAt };
  return null;
}

let mem = null;
let memAt = 0;
let inflight = null;

async function getCta({ force = false } = {}) {
  if (!force && mem && Date.now() - memAt < TTL_MS) {
    return { ...mem, cached: true, stale: false };
  }
  if (!force) {
    const disk = readCache();
    if (disk && Date.now() - (disk._at || Date.parse(disk.generatedAt)) < TTL_MS) {
      mem = disk; memAt = disk._at || Date.parse(disk.generatedAt);
      return { ...disk, cached: true, stale: false };
    }
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const snap = await collect();
      mem = snap; memAt = Date.now();
      db.kvSet(KV_KEY, snap);
      return { ...snap, cached: false, stale: false };
    } catch (e) {
      const old = mem || readCache();
      if (old) return { ...old, cached: true, stale: true, errors: [String(e.message || e)] };
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

module.exports = { getCta, collect, KV_KEY };
