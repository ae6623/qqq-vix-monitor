'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, ensureDir, fetchSpark, fetchChart } = require('./vol-data');
const db = require('./db');
const marketHub = require('./data/market-hub');
const { EQUITY_VOL } = require('./strategies/macro-thresholds');

const TERM_SYMBOLS = ['^VIX9D', '^VIX', '^VIX3M', '^VIX6M'];

// 日线属于按天数据，12 小时回源一次足够
const DAILY_TTL_MS = 12 * 3600 * 1000;

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

function mean(a) {
  return a.reduce((x, y) => x + y, 0) / a.length;
}

function stdev(a) {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((acc, x) => acc + (x - m) ** 2, 0) / (a.length - 1));
}

function etParts(ms = Date.now()) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(ms));
  const get = (t) => fmt.find((p) => p.type === t)?.value;
  return { day: get('weekday'), hour: Number(get('hour')), minute: Number(get('minute')) };
}

function isMarketOpen(ms = Date.now()) {
  const { day, hour, minute } = etParts(ms);
  if (day === 'Sat' || day === 'Sun') return false;
  const mins = hour * 60 + minute;
  return mins >= 9 * 60 + 30 && mins <= 16 * 60;
}

function parseSpark(payload) {
  const out = {};
  const rows = payload.spark?.result || payload.result || [];
  for (const row of rows) {
    const resp = row.response?.[0];
    if (!resp) continue;
    const meta = resp.meta || {};
    const q = resp.indicators?.quote?.[0] || {};
    const bars = [];
    (resp.timestamp || []).forEach((t, i) => {
      const v = q.close?.[i];
      if (v != null) bars.push({ t, v });
    });
    const last = bars[bars.length - 1];
    const prices = bars.map((b) => b.v);
    out[row.symbol] = {
      prevClose: meta.previousClose ?? meta.chartPreviousClose ?? last?.v ?? null,
      price: meta.regularMarketPrice ?? last?.v ?? null,
      high: meta.regularMarketDayHigh ?? (prices.length ? Math.max(...prices) : null),
      low: meta.regularMarketDayLow ?? (prices.length ? Math.min(...prices) : null),
      bars,
      lastBarTime: last ? last.t * 1000 : null,
    };
  }
  return out;
}

const SPOT_SYMBOLS = ['^VIX', '^VVIX', '^VXN', '^VIX9D', '^VIX3M', '^VIX6M'];
const EQUITY_SYMBOLS = ['QQQ', 'SPY'];

/** 统一日线底座：SQLite 12 小时内直接复用，过期走多源（Yahoo → CBOE / 新浪 / 腾讯） */
async function loadDaily(symbol, opts = {}) {
  const { force = false } = opts;
  const res = await marketHub.getDailyBars(symbol, {
    minRows: 30,
    maxAgeMs: DAILY_TTL_MS,
    force,
  });
  const closes = (res.rows || []).map((r) => ({
    t: Math.floor(Date.parse(r.date + 'T00:00:00Z') / 1000),
    v: r.close,
  })).filter((p) => Number.isFinite(p.t) && Number.isFinite(p.v) && p.v > 0);
  if (!closes.length) throw new Error(`${symbol} 日线为空`);
  const fromDb = String(res.source || '').startsWith('sqlite') || res.source === 'snapshot-stale';
  return {
    symbol,
    fetchedAt: new Date(res.fetchedAt || Date.now()).toISOString(),
    closes,
    fromDb,
    stale: !!res.stale,
    error: res.error || '',
  };
}

/** 将标准日线转为 Yahoo spark 兼容结构，供 fetchSpark 失败时复用 buildSnapshot 全链路 */
function rowsToSparkRow(symbol, rows) {
  const arr = Array.isArray(rows) ? rows : [];
  if (!arr.length) return null;
  const last = arr[arr.length - 1];
  const prev = arr.length > 1 ? arr[arr.length - 2] : null;
  const price = Number(last.close);
  const prevClose = Number(prev?.close);
  const high = Number.isFinite(Number(last.high)) && Number(last.high) > 0 ? Number(last.high) : price;
  const low = Number.isFinite(Number(last.low)) && Number(last.low) > 0 ? Number(last.low) : price;
  return {
    symbol,
    response: [{
      meta: {
        previousClose: Number.isFinite(prevClose) && prevClose > 0 ? prevClose : price,
        regularMarketPrice: price,
        regularMarketDayHigh: high,
        regularMarketDayLow: low,
      },
      timestamp: arr.map((r) => Math.floor(Date.parse(r.date + 'T21:00:00Z') / 1000)),
      indicators: { quote: [{ close: arr.map((r) => r.close) }] },
    }],
  };
}

function buildFallbackRaw({ spots = {}, equities = {} } = {}) {
  const result = [];
  for (const sym of SPOT_SYMBOLS) {
    const row = rowsToSparkRow(sym, spots[sym]);
    if (row) result.push(row);
  }
  for (const sym of EQUITY_SYMBOLS) {
    const row = rowsToSparkRow(sym, equities[sym]);
    if (row) result.push(row);
  }
  return { spark: { result } };
}

/** 分钟线：只用于算日内 RV 和量比，缓存 30 分钟内不复用请求结果 */
let minuteCache = { at: 0, map: {} };
const MINUTE_TTL_MS = 30 * 60 * 1000;

async function loadMinuteVolume(symbol, opts = {}) {
  const { force = false } = opts;
  if (!force && minuteCache.map[symbol] && Date.now() - minuteCache.at < MINUTE_TTL_MS) {
    return minuteCache.map[symbol];
  }
  const payload = await fetchChart(symbol, '1d', '1m').catch(() => null);
  if (!payload) return minuteCache.map[symbol] || null;
  const r = payload.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0] || {};
  const bars = [];
  (r?.timestamp || []).forEach((t, i) => {
    if (q.close?.[i] != null) bars.push({ t, price: q.close[i], volume: q.volume?.[i] || 0 });
  });
  minuteCache.map[symbol] = bars;
  minuteCache.at = Date.now();
  return bars;
}

function realizedVolDaily(closes, n = 20) {
  const arr = closes.slice(-(n + 1));
  const rets = [];
  for (let i = 1; i < arr.length; i++) rets.push(Math.log(arr[i].v / arr[i - 1].v));
  if (!rets.length) return null;
  return stdev(rets) * Math.sqrt(252) * 100;
}

function realizedVolIntraday(bars) {
  if (!bars || bars.length < 10) return null;
  const rets = [];
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].v > 0 && bars[i - 1].v > 0) rets.push(Math.log(bars[i].v / bars[i - 1].v));
  }
  if (rets.length < 5) return null;
  const sd = stdev(rets);
  return { annual: sd * Math.sqrt(252 * 390) * 100, daily: sd * Math.sqrt(390) * 100 };
}

function volumeRatio(bars, win = 30) {
  const vols = (bars || []).map((b) => b.volume || 0).filter((v) => v > 0);
  if (vols.length < win * 2) return null;
  const recent = vols.slice(-win);
  const prior = vols.slice(-win * 3, -win);
  const base = mean(prior);
  if (!base) return null;
  return mean(recent) / base;
}

function termStructure(spot) {
  const v9 = spot['^VIX9D']?.price;
  const vix = spot['^VIX']?.price;
  const v3 = spot['^VIX3M']?.price;
  const v6 = spot['^VIX6M']?.price;
  const ratio3m = vix && v3 ? vix / v3 : null;
  const ratio6m = vix && v6 ? vix / v6 : null;
  let state = 'unknown';
  if (vix && v3 && v6) {
    if (vix >= v3) state = v9 && v9 > vix ? 'backwardation-severe' : 'backwardation';
    else if (vix < v3 && v3 < v6) state = 'contango';
    else state = 'mixed';
  }
  return {
    vix9d: v9, vix, vix3m: v3, vix6m: v6,
    ratio3m: ratio3m == null ? null : round(ratio3m, 4),
    ratio6m: ratio6m == null ? null : round(ratio6m, 4),
    slope3m6m: v3 && v6 ? round(v6 - v3, 2) : null,
    spotPremium: !!(vix && v3 && vix >= v3),
    state,
  };
}

function evalAlerts(snapshot) {
  const alerts = [];
  const vix = snapshot.spot['^VIX'];
  const qqq = snapshot.equity.QQQ;
  const term = snapshot.term;

  if (vix && vix.changePct != null && vix.changePct >= 10) {
    alerts.push({
      id: 'vix_jump', level: 'warning', title: 'VIX 日内急涨',
      value: round(vix.changePct, 2),
      detail: `VIX ${vix.price}，较前收 ${vix.prevClose} 上涨 ${vix.changePct.toFixed(2)}%（阈值 10%）`,
    });
  }
  if (vix && vix.price != null && vix.price >= 25) {
    const critical = vix.price >= 30;
    alerts.push({
      id: critical ? 'vix_level_30' : 'vix_level_25',
      level: critical ? 'critical' : 'warning',
      title: critical ? 'VIX 突破 30（恐慌区）' : 'VIX 突破 25（警戒区）',
      value: round(vix.price, 2),
      detail: `VIX 现价 ${vix.price}，日内振幅 ${vix.amplitudePct?.toFixed(2)}%`,
    });
  }
  if (term.spotPremium) {
    alerts.push({
      id: 'term_backwardation', level: term.state === 'backwardation-severe' ? 'critical' : 'warning',
      title: '波动率期限结构倒挂',
      value: round(term.ratio3m, 4),
      detail: `VIX ${term.vix} ≥ VIX3M ${term.vix3m}（比值 ${term.ratio3m}），现货升水近月期限代理`,
    });
  }
  if (vix && qqq) {
    const dropFromHigh = vix.high ? (vix.high - vix.price) / vix.high * 100 : 0;
    const qqqUp = qqq.changePct != null && qqq.changePct >= 0.8;
    const volumeOk = qqq.volumeRatio != null && qqq.volumeRatio >= 1.5;
    if (dropFromHigh >= 12 && qqqUp && volumeOk) {
      alerts.push({
        id: 'vol_fade_rebound', level: 'info', title: '波动率高位回落 + 放量反弹',
        value: round(dropFromHigh, 2),
      detail: `VIX 自日内高点回落 ${dropFromHigh.toFixed(1)}%，QQQ ${qqq.changePct.toFixed(2)}%，量比 ${qqq.volumeRatio.toFixed(2)}`,
      });
    }
  }
  return alerts;
}

/**
 * 波动率综合风控判定（四维：VIX 水平、期限结构、IV-RV 溢价、实时告警）
 */
function buildVolVerdict(snapshot) {
  const vix = snapshot?.spot?.['^VIX'];
  const vvix = snapshot?.spot?.['^VVIX'];
  const vxn = snapshot?.spot?.['^VXN'];
  const qqq = snapshot?.equity?.QQQ;
  const spy = snapshot?.equity?.SPY;
  const term = snapshot?.term || {};
  const alerts = snapshot?.alerts || [];

  const vixVal = vix?.price ?? null;
  const vvixVal = vvix?.price ?? null;
  let c1Status = '数据不足', c1Tone = 'flat', risk = 0;
  if (vixVal != null) {
    if (vixVal >= EQUITY_VOL.VIX_PANIC) { c1Status = '恐慌区'; c1Tone = 'down'; risk += 2; }
    else if (vixVal >= EQUITY_VOL.VIX_WARN) { c1Status = '警戒区'; c1Tone = 'warn'; risk += 1; }
    else if (vixVal >= EQUITY_VOL.VIX_CALM) { c1Status = '中性偏高'; c1Tone = 'warn'; }
    else { c1Status = '低波平稳'; c1Tone = 'up'; }
  }
  const vvixElevated = vvixVal != null && vvixVal >= EQUITY_VOL.VVIX_WARN;
  if (vvixElevated) {
    risk += 1;
    if (c1Tone === 'up') { c1Status = '低波但 VVIX 抬升'; c1Tone = 'warn'; }
    else if (c1Tone === 'warn' && c1Status === '中性偏高') { c1Status = '中性偏高 · VVIX 警戒'; }
  }
  const c1 = {
    key: 'vixLevel',
    title: '1. VIX / VVIX 恐慌水平',
    status: c1Status,
    tone: c1Tone,
    metric: `VIX ${vixVal == null ? '--' : vixVal.toFixed(2)} · VVIX ${vvixVal == null ? '--' : vvixVal.toFixed(1)}${vvixElevated ? '（偏高）' : ''}`,
    rule: `< ${EQUITY_VOL.VIX_CALM} 低波平稳；${EQUITY_VOL.VIX_CALM}–${EQUITY_VOL.VIX_WARN} 中性；≥ ${EQUITY_VOL.VIX_WARN} 警戒；≥ ${EQUITY_VOL.VIX_PANIC} 恐慌；VVIX ≥ ${EQUITY_VOL.VVIX_WARN} 提示波动率尾部风险`,
  };

  let c2Status = '数据不足', c2Tone = 'flat';
  if (term.state === 'backwardation-severe') { c2Status = '深度倒挂'; c2Tone = 'down'; risk += 2; }
  else if (term.state === 'backwardation') { c2Status = '期限倒挂'; c2Tone = 'down'; risk += 1; }
  else if (term.state === 'contango') { c2Status = '正常升水'; c2Tone = 'up'; }
  else if (term.state === 'mixed') { c2Status = '曲线平坦'; c2Tone = 'warn'; }
  const c2 = {
    key: 'termStructure',
    title: '2. 期限结构',
    status: c2Status,
    tone: c2Tone,
    metric: `VIX/3M ${term.ratio3m == null ? '--' : term.ratio3m.toFixed(3)} · 6M−3M ${term.slope3m6m == null ? '--' : (term.slope3m6m > 0 ? '+' : '') + term.slope3m6m.toFixed(2)}`,
    rule: 'VIX < 3M < 6M 为正常升水；VIX ≥ 3M 为避险倒挂',
  };

  // 同标的 VRP 配对：优先 VXN − QQQ RV20（纳指同口径），次选 VIX − SPY RV20（标普同口径），避免跨指数错配
  const vxnVal = vxn?.price ?? null;
  const qqqRv20 = qqq?.rv20 ?? null;
  const spyRv20 = spy?.rv20 ?? null;
  const vrpQqq = vxnVal != null && qqqRv20 != null ? round(vxnVal - qqqRv20, 2) : null;
  const vrpSpy = vixVal != null && spyRv20 != null ? round(vixVal - spyRv20, 2) : null;
  let spread = vrpQqq;
  let vrpBasis = 'VXN−QQQ_RV20';
  let rv20 = qqqRv20;
  let ivLabel = 'VXN';
  if (spread == null && vrpSpy != null) {
    spread = vrpSpy;
    vrpBasis = 'VIX−SPY_RV20';
    rv20 = spyRv20;
    ivLabel = 'VIX';
  } else if (spread == null && vixVal != null && qqqRv20 != null) {
    spread = round(vixVal - qqqRv20, 2);
    vrpBasis = 'VIX−QQQ_RV20(降级)';
    rv20 = qqqRv20;
    ivLabel = 'VIX';
  }
  let c3Status = '数据不足', c3Tone = 'flat';
  if (spread != null) {
    if (spread >= EQUITY_VOL.VRP_RICH) { c3Status = '隐含溢价偏高'; c3Tone = 'warn'; }
    else if (spread <= EQUITY_VOL.VRP_STRESS) { c3Status = '实际波动超预期'; c3Tone = 'down'; risk += 1; }
    else { c3Status = '定价均衡'; c3Tone = 'up'; }
  }
  const spyNote = vrpQqq != null && vrpSpy != null ? ` · SPY VRP ${vrpSpy > 0 ? '+' : ''}${vrpSpy.toFixed(2)}` : '';
  const c3 = {
    key: 'volSpread',
    title: '3. 同标的隐含 vs 实际波动（VRP）',
    status: c3Status,
    tone: c3Tone,
    vrpBasis,
    vrpQqq,
    vrpSpy,
    metric: `${vrpBasis} ${spread == null ? '--' : (spread > 0 ? '+' : '') + spread.toFixed(2)}（${ivLabel} vs RV20 ${rv20 == null ? '--' : rv20.toFixed(2) + '%'}）${spyNote}`,
    rule: `优先使用同标的 VXN−QQQ RV20（次选 VIX−SPY RV20）；≥ +${EQUITY_VOL.VRP_RICH} 期权恐慌溢价偏高，≤ ${EQUITY_VOL.VRP_STRESS} 表示实际波动失控`,
  };

  const hasCrit = alerts.some((a) => a.level === 'critical');
  const hasWarn = alerts.some((a) => a.level === 'warning');
  let c4Status = '无风险告警', c4Tone = 'up';
  if (hasCrit) { c4Status = `严重告警 (${alerts.length})`; c4Tone = 'down'; risk += 1; }
  else if (hasWarn) { c4Status = `警戒告警 (${alerts.length})`; c4Tone = 'warn'; }
  else if (alerts.length) { c4Status = `机会提示 (${alerts.length})`; c4Tone = 'up'; }
  const c4 = {
    key: 'alerts',
    title: '4. 实时风控告警',
    status: c4Status,
    tone: c4Tone,
    metric: alerts.length ? alerts.map((a) => a.title).slice(0, 2).join(' · ') : '当前无触发规则',
    rule: '监控 VIX 急涨 ≥10%、破 25/30 与期限倒挂',
  };

  let answer = '正常可控', tone = 'up';
  if (vixVal == null) { answer = '数据不足'; tone = 'flat'; }
  else if (risk >= 3 || hasCrit) { answer = '高波恐慌 · 严格防守'; tone = 'down'; }
  else if (risk >= 1 || hasWarn) { answer = '波动警戒 · 控制杠杆'; tone = 'warn'; }
  else if (vixVal < EQUITY_VOL.VIX_CALM && !vvixElevated && term.state === 'contango') { answer = '低波顺风 · 环境友好'; tone = 'up'; }

  const conclusion = `VIX ${vixVal == null ? '--' : vixVal.toFixed(2)} / VVIX ${vvixVal == null ? '--' : vvixVal.toFixed(1)}（${c1Status}）、期限结构${c2Status}（VIX/3M ${term.ratio3m == null ? '--' : term.ratio3m.toFixed(3)}）、同标的 VRP ${spread == null ? '--' : (spread > 0 ? '+' : '') + spread.toFixed(2)}（${c3Status}）、${c4Status} → 综合风控判定为「${answer}」。`;

  // 5. 华尔街微结构反哺：科技相对波动溢价（VXN/VIX）、9日脉冲（VIX9D/VIX）与左尾 95% CVaR 肥尾
  let tailRisk = null;
  const indicators = [c1, c2, c3, c4];
  try {
    const { computeVolTailRisk } = require('./ai/brain/quant-indicators');
    const tr = computeVolTailRisk();
    if (tr && tr.status !== 'missing') {
      tailRisk = tr;
      indicators.push({
        key: 'tailRisk',
        title: '5. 科技溢价与左尾肥尾（CVaR）',
        status: tr.status === 'hit' ? '尾部警戒' : tr.status === 'warn' ? '短端自满/肥尾' : '尾部温和',
        tone: tr.status === 'hit' ? 'down' : tr.status === 'warn' ? 'warn' : 'up',
        metric: tr.reading,
        rule: 'VXN/VIX ≥1.38 科技专属恐慌；VIX9D/VIX ≤0.82 短端卖波自满；QQQ 95% CVaR 量化坏日子平均亏损',
      });
    }
  } catch { /* ignore */ }

  return { answer, tone, risk, vrpQqq, vrpSpy, vrpBasis, tailRisk, conclusion, indicators };
}

function buildSnapshot(raw) {
  const spot = parseSpark(raw.spark);
  const equity = {};
  for (const sym of ['QQQ', 'SPY']) {
    const s = spot[sym];
    if (!s) continue;
    equity[sym] = {
      price: round(s.price, 2),
      prevClose: round(s.prevClose, 2),
      changePct: s.prevClose ? round((s.price / s.prevClose - 1) * 100, 2) : null,
      high: round(s.high, 2),
      low: round(s.low, 2),
      lastBarTime: s.lastBarTime,
      series: s.bars.map((b) => ({ t: b.t * 1000, v: round(b.v, 2) })),
    };
  }
  const spots = {};
  for (const sym of ['^VIX', '^VVIX', '^VXN', '^VIX9D', '^VIX3M', '^VIX6M']) {
    const s = spot[sym];
    if (!s) continue;
    spots[sym] = {
      price: round(s.price, 2),
      prevClose: round(s.prevClose, 2),
      changePct: s.prevClose ? round((s.price / s.prevClose - 1) * 100, 2) : null,
      high: round(s.high, 2),
      low: round(s.low, 2),
      amplitudePct: s.prevClose ? round((s.high - s.low) / s.prevClose * 100, 2) : null,
      lastBarTime: s.lastBarTime,
      series: s.bars.map((b) => ({ t: b.t * 1000, v: round(b.v, 2) })),
    };
  }
  const term = termStructure(spots);
  const snapshot = {
    generatedAt: new Date().toISOString(),
    marketOpen: isMarketOpen(),
    spot: spots,
    equity,
    term,
    alerts: [],
  };
  snapshot.alerts = evalAlerts(snapshot);
  snapshot.verdict = buildVolVerdict(snapshot);
  return snapshot;
}

async function collect(opts = {}) {
  ensureDir();
  const { force = false } = opts;
  let raw;
  let degraded = false;
  let sparkError = '';
  try {
    raw = await fetchSpark();
  } catch (e) {
    // Yahoo spark 单源失效时降级：现货指数走 CBOE 官方 CSV，权益走多源日线，仍复用完整快照判定
    sparkError = e.message || String(e);
    const load = (sym) => marketHub.getDailyBars(sym, {
      minRows: 30,
      maxAgeMs: DAILY_TTL_MS,
    }).then((r) => r.rows).catch(() => []);
    const [vix, vvix, vxn, vix9d, vix3m, vix6m, qqq, spy] = await Promise.all([
      ...SPOT_SYMBOLS.map(load),
      ...EQUITY_SYMBOLS.map(load),
    ]);
    const spots = {
      '^VIX': vix, '^VVIX': vvix, '^VXN': vxn,
      '^VIX9D': vix9d, '^VIX3M': vix3m, '^VIX6M': vix6m,
    };
    const equities = { QQQ: qqq, SPY: spy };
    raw = buildFallbackRaw({ spots, equities });
    if (!raw.spark.result.some((r) => r.symbol === '^VIX')) {
      throw new Error(`波动率数据源全部不可用（Yahoo：${sparkError}；CBOE/多源日线未返回 ^VIX）`);
    }
    degraded = true;
  }
  const snapshot = buildSnapshot(raw);

  // 分钟线与日线全部并行；日线走库，12 小时内不回源
  const [minQ, minS, dailyQ, dailyS] = await Promise.all([
    loadMinuteVolume('QQQ', { force }).catch(() => null),
    loadMinuteVolume('SPY', { force }).catch(() => null),
    loadDaily('QQQ', { force: false }).catch(() => null),
    loadDaily('SPY', { force: false }).catch(() => null),
  ]);
  const minuteMap = { QQQ: minQ, SPY: minS };
  const dailyMap = { QQQ: dailyQ, SPY: dailyS };

  for (const sym of ['QQQ', 'SPY']) {
    const e = snapshot.equity[sym];
    if (!e) continue;
    const bars = minuteMap[sym];
    if (bars && bars.length) {
      e.volume = bars.reduce((a, b) => a + (b.volume || 0), 0);
      e.volumeRatio = volumeRatio(bars);
      e.series = bars.map((b) => ({ t: b.t * 1000, v: round(b.price, 2) }));
      e.volumeSeries = bars.map((b) => ({ t: b.t * 1000, v: b.volume || 0 }));
      e.lastBarTime = bars[bars.length - 1].t * 1000;
    }
    const daily = dailyMap[sym];
    try {
      e.rv20 = daily ? round(realizedVolDaily(daily.closes, 20) || 0, 2) : null;
    } catch {
      e.rv20 = null;
    }
    const rv = realizedVolIntraday((bars || []).map((b) => ({ t: b.t, v: b.price })));
    e.rvIntraday = rv ? { annual: round(rv.annual, 2), daily: round(rv.daily, 2) } : null;
  }

  const times = [
    ...Object.values(snapshot.spot).map((s) => s.lastBarTime),
    ...Object.values(snapshot.equity).map((s) => s.lastBarTime),
  ].filter(Boolean);
  snapshot.asOf = times.length ? new Date(Math.max(...times)).toISOString() : null;
  snapshot.alerts = evalAlerts(snapshot);
  snapshot.verdict = buildVolVerdict(snapshot);
  // 美股休市/盘后通过 CBOE 官方收盘日线完整产出快照时，不误报 DEGRADED 告警
  const liveDegraded = degraded && snapshot.marketOpen;
  snapshot.source = degraded ? (snapshot.marketOpen ? 'fallback-daily' : 'cboe-close') : 'yahoo';
  if (liveDegraded) {
    snapshot.degraded = true;
    snapshot.errors = [`Yahoo spark 不可用（${sparkError}），已降级使用 CBOE / 多源日线`];
  } else {
    snapshot.degraded = false;
  }
  snapshot.version = 1;

  // 落库：首屏与重启后都从这里读，不再回源
  db.kvSet('vol-snapshot', snapshot);
  return snapshot;
}

module.exports = {
  DATA_DIR, collect, buildSnapshot, evalAlerts, buildVolVerdict, termStructure,
  isMarketOpen, round, loadDaily, loadMinuteVolume, DAILY_TTL_MS,
  rowsToSparkRow, buildFallbackRaw, SPOT_SYMBOLS, EQUITY_SYMBOLS,
};
