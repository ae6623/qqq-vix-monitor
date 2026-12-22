'use strict';

const db = require('./db');
const { fetchYahooOhlc } = require('./cta');
const { curlGet, fetchFred } = require('./liquidity');
const { collectNasdaqEtfs, attachPeersProjection } = require('./etf-peers');
const { tencentCode, fetchTencentKline } = require('./tencent-kline');
const { nextCnTradingDates } = require('./cn-calendar');

const KV_KEY = 'etf';
const TTL_MS = 15 * 60 * 1000; // 15 分钟，服务端按整点刻度刷新
const SNAP_DAILY_KEY = 'etf-daily-snapshots-v1';
const SNAP_FC_KEY = 'etf-forecast-snapshots-v1';
const SNAP_LIVE_HOURLY_KEY = 'etf-live-hourly-v1';
const SNAP_FC_V2_KEY = 'etf-forecast-snapshots-v2';
const SNAP_LIVE_HOURLY_V2_KEY = 'etf-live-hourly-v2';
const SNAP_INTRADAY_TICKS_V2_KEY = 'etf-intraday-ticks-v2';
const SNAP_NQ00Y_ANCHOR_V1_KEY = 'etf-nq00y-usclose-anchor-v1';
const NQ00Y_ANCHOR_KEEP_DAYS = 15;
const INTRADAY_TICK_KEEP_DAYS = 3;
const LIVE_HISTORY_SLOTS = ['10', '10:30', '11', '11:30', '12', '12:30', '13', '13:30', '14', '14:30', '15'];
const LIVE_HISTORY_PRE_CLOSE_SLOTS = LIVE_HISTORY_SLOTS.filter((s) => s !== '15').reverse();
const liveHistorySlot = (hour, minute) => {
  const hh = String(hour).padStart(2, '0');
  return Number(minute) >= 30 ? `${hh}:30` : hh;
};
const liveHistorySlotLabel = (slot) => {
  const s = String(slot);
  return s.includes(':') ? s : `${s}:00`;
};
const DERIVED_GOOD_KEY = 'etf-derived-last-good-v1';
const PREMIUM_ARCHIVE_KEY = 'etf-premium-forecast-archive-v1';
const PREMIUM_ARCHIVE_MAX_ENTRIES = 6;
const PREMIUM_ARCHIVE_KEEP_DAYS = 60;
const DAILY_SNAP_KEEP_DAYS = 365;
const FC_SNAP_KEEP_DAYS = 90;
const FLOW_ALERT_SHARES_YI = 0.01; // 100 万份：暂停申购日出现正净申购即视为估算异常

// V2 状态感知校准参数（单一来源，12-21/12-22 线上备份离线回放验证）
const V2_CALIB = Object.freeze({
  counterNoiseRegMin: 1.0,
  counterNoiseDeltaMax: 0.45,
  counterNoiseMult: 0.55,
  trendFadeDriverMin: 1.0,
  trendFadeZMax: 0.8,
  trendFadePausedMult: 0.55,
  trendFadeNormalMult: 0.75,
  ouFadeMin: 0.12,
  ouFadeMax: 1.25,
  openHalfSigmaCoef: 0.26,
  openHalfMin: 0.35,
  openHalfMax: 0.60,
  closeHalfSigmaCoef: 0.32,
  closeHalfMin: 0.42,
  closeHalfMax: 0.72,
  sigmaFallbackPct: 1.5,
  sigmaFallbackTechPct: 2.0,
});

function v2Sigma20(hist, isTech) {
  const rows = Array.isArray(hist) ? hist : [];
  const rets = [];
  for (let i = Math.max(1, rows.length - 20); i < rows.length; i++) {
    const p = Number(rows[i - 1]?.v);
    const c = Number(rows[i]?.v);
    if (p > 0 && c > 0) rets.push(((c / p) - 1) * 100);
  }
  const fallback = isTech ? V2_CALIB.sigmaFallbackTechPct : V2_CALIB.sigmaFallbackPct;
  if (rets.length < 8) return fallback;
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  const sd = Math.sqrt(rets.reduce((s, x) => s + (x - mean) * (x - mean), 0) / rets.length);
  return sd > 0 ? sd : fallback;
}

function weekdayGapCount(fromDate, toDate) {
  if (!fromDate || !toDate || fromDate >= toDate) return 0;
  const from = new Date(fromDate + 'T00:00:00Z');
  const to = new Date(toDate + 'T00:00:00Z');
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return 0;
  let n = 0;
  for (const d = new Date(from.getTime() + 86400000); d <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) n += 1;
  }
  return n;
}

function latestCompletedUsTradingDate(nowMs = Date.now()) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(nowMs));
    const get = (t) => Number((parts.find((p) => p.type === t) || {}).value);
    const dt = new Date(Date.UTC(get('year'), get('month') - 1, get('day')));
    if (get('hour') * 60 + get('minute') < 960) dt.setUTCDate(dt.getUTCDate() - 1);
    while (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) dt.setUTCDate(dt.getUTCDate() - 1);
    return dt.toISOString().slice(0, 10);
  } catch { return null; }
}

const ETFS = [
  { code: '513100', secid: '1.513100', name: '国泰纳指ETF', shortName: '国泰纳指', benchmark: '纳斯达克100', color: '#38bdf8' },
  { code: '513300', secid: '1.513300', name: '华夏纳指ETF', shortName: '华夏纳指', benchmark: '纳斯达克100', color: '#a78bfa' },
  { code: '159509', secid: '0.159509', name: '景顺纳指科技ETF', shortName: '纳指科技', benchmark: '纳指科技市值加权', color: '#f5b942' },
];

let mem = null;
let memAt = 0;
let inflight = null;

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function r4(n) {
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

function readSnapMap(key) {
  try {
    const row = db.kvGet(key);
    const v = row && row.value;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

function writeSnapMap(key, map, keepDays) {
  try {
    const cutoff = new Date(Date.now() - keepDays * 86400000).toISOString().slice(0, 10);
    const kept = {};
    for (const d of Object.keys(map).sort()) {
      if (d >= cutoff) kept[d] = map[d];
    }
    db.kvSet(key, kept);
    return kept;
  } catch { return map; }
}

function normSubState(text) {
  const s = String(text || '');
  if (!s) return { code: 'unknown', score: null, label: '未知' };
  if (/暂停|封闭/.test(s)) return { code: 'paused', score: 0, label: '暂停' };
  if (/限制|限购|限大额/.test(s)) return { code: 'limited', score: 1, label: '限制大额' };
  if (/场内买入|场内卖出|场内交易/.test(s)) return { code: 'secondary_only', score: 0, label: '仅场内交易' };
  if (/开放/.test(s)) return { code: 'open', score: 2, label: '开放' };
  return { code: 'unknown', score: null, label: s };
}

function isTradingPhase(bjtMin) {
  return (bjtMin >= 570 && bjtMin < 690) || (bjtMin >= 780 && bjtMin < 900);
}

function readCache() {
  try {
    const row = db.kvGet(KV_KEY);
    if (!row || !row.value || !Array.isArray(row.value.etfs)) return null;
    const at = Number(row.updatedAt) || (row.value.updatedAt ? Date.parse(row.value.updatedAt) : 0);
    return { data: row.value, at: Number.isFinite(at) ? at : 0 };
  } catch { /* ignore */ }
  return null;
}

function writeCache(snap) {
  try { db.kvSet(KV_KEY, snap); } catch { /* ignore */ }
}

function readDerivedGood() {
  try {
    const row = db.kvGet(DERIVED_GOOD_KEY);
    return row && row.value && typeof row.value === 'object' ? row.value : null;
  } catch { /* ignore */ }
  return null;
}

function writeDerivedGood(value) {
  try { db.kvSet(DERIVED_GOOD_KEY, value); } catch { /* ignore */ }
}

function kill5dUsable(k) {
  if (!k || k.dataUnavailable) return false;
  const pathLen = Array.isArray(k.recent5dPremiumPath) ? k.recent5dPremiumPath.length : 0;
  const simN = Number(k.similarHistoryStats?.sampleCount || 0);
  return pathLen >= 5 && simN >= 5;
}

/** K 线数据源异常时，沿用上次成功派生结果并标注日期；不改任何模型算法 */
function restoreDerived({ analytics, research, perEtf, bjtDate }) {
  if (!analytics || !Array.isArray(analytics.items) || !Array.isArray(perEtf)) return;
  const emptyCodes = new Set(perEtf.filter((x) => !(x.kline || []).length).map((x) => x.meta.code));
  if (!emptyCodes.size) return;

  const good = readDerivedGood() || {};
  const memItems = (mem && mem.analytics?.items) || [];
  const diskItems = (readCache()?.data?.analytics?.items) || [];
  const warnings = [];

  for (const item of analytics.items) {
    if (!emptyCodes.has(item.code) || kill5dUsable(item.kill5d)) continue;
    const prev = [
      good.kill5d?.[item.code],
      memItems.find((x) => x.code === item.code)?.kill5d,
      diskItems.find((x) => x.code === item.code)?.kill5d,
    ].find(kill5dUsable);
    if (!prev) continue;
    const asOf = prev.asOfDate || prev.staleFrom || null;
    item.kill5d = {
      ...prev,
      asOfDate: asOf,
      staleFrom: asOf,
      staleReason: 'K线数据源异常，沿用上次成功分析',
      dataUnavailable: false,
      warnings: [...(prev.warnings || []), `K线数据源异常，沿用 ${asOf || '上次'} 成功分析`],
    };
    warnings.push(`${item.code} 分析沿用 ${String(asOf || '上次').slice(0, 10)} 结果（K线数据源异常）`);
  }
  if (warnings.length) analytics.warnings = [...(analytics.warnings || []), ...warnings];

  if (emptyCodes.size === perEtf.length && research) {
    const prevR = good.research || mem?.research || readCache()?.data?.research;
    const hasStats = prevR && ((prevR.conditional?.items || []).length || Number(prevR.backtest?.snapshotSampleDays || 0) > 0);
    if (hasStats) {
      const prevDate = String(prevR.generatedAt || prevR.staleFrom || '').slice(0, 10) || null;
      const { generatedAt: _ignored, ...prevRest } = prevR;
      Object.assign(research, prevRest, {
        generatedAt: prevR.generatedAt || research.generatedAt,
        staleFrom: prevDate,
        staleReason: 'K线数据源异常，沿用上次成功研究统计',
      });
    }
  }

  const nextGood = {
    date: good.date || bjtDate,
    kill5d: { ...(good.kill5d || {}) },
    research: good.research || null,
  };
  let changed = false;
  for (const item of analytics.items) {
    if (kill5dUsable(item.kill5d) && !item.kill5d.staleFrom) {
      nextGood.kill5d[item.code] = item.kill5d;
      nextGood.date = bjtDate;
      changed = true;
    }
  }
  if (research && !research.staleFrom
    && ((research.conditional?.items || []).length || Number(research.backtest?.snapshotSampleDays || 0) > 0)) {
    nextGood.research = research;
    nextGood.date = bjtDate;
    changed = true;
  }
  if (changed || !good.date) writeDerivedGood(nextGood);
}

function warmupEtf() {
  if (mem) return true;
  const disk = readCache();
  if (disk) {
    mem = disk.data;
    if (mem && mem.nasdaqEtfs && !mem.nasdaqEtfs.projection) {
      attachPeersProjection(mem.nasdaqEtfs, { analytics: mem.analytics, forecastV2: mem.forecastV2 });
    }
    memAt = disk.at;
    return true;
  }
  return false;
}

async function fetchJson(url, headers = {}, timeoutMs = 15000) {
  // 东财 push2his 对 Node/OpenSSL 握手会直接断连，统一走 curlGet（Windows 下是 schannel）；
  // 且该集群在并发突发时偶发 curl 56（连接被对端关闭），做 3 次退避重试。
  const hdr = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
    Accept: '*/*',
    Referer: 'https://quote.eastmoney.com/',
    ...headers,
  };
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const text = await curlGet(url, { timeout: Math.max(5, Math.round(timeoutMs / 1000)), headers: hdr });
      try {
        return JSON.parse(text);
      } catch {
        throw new Error('东财返回空响应或非 JSON');
      }
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  throw lastErr;
}

// push2his 的 K 线接口并发即断连，全部串行排队
let emChain = Promise.resolve();
function push2hisSerial(fn) {
  const run = emChain.then(fn, fn);
  emChain = run.catch(() => {});
  return run;
}

async function fetchText(url, referer) {
  const text = await curlGet(url, {
    timeout: 12,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
      Accept: '*/*',
      Referer: referer,
    },
  });
  // 腾讯偶发返回 HTML 拦截/验证页，报错里不能带整页 HTML
  if (/^\s*</.test(text)) throw new Error('返回 HTML 拦截页');
  return text;
}

/** 腾讯实时行情兜底：东财 ulist 502 时用；无 IOPV，溢价回退官方净值 */
async function fetchTencentSpot() {
  const list = ETFS.map((e) => tencentCode(e.secid)).join(',');
  const text = await fetchText(`https://qt.gtimg.cn/q=${list}`, 'https://gu.qq.com/');
  const map = new Map();
  for (const m of text.matchAll(/v_(\w+)="([^"]*)"/g)) {
    const f = m[2].split('~');
    if (!f[2]) continue;
    const num = (i) => (Number.isFinite(Number(f[i])) ? Number(f[i]) : null);
    map.set(String(f[2]), {
      price: num(3),
      chgPct: num(32),
      volLots: num(6),
      turnoverYi: num(37) != null ? num(37) / 1e4 : null, // 腾讯为万元
      turnoverRate: num(38),
      volRatio: num(49),
      high: num(33),
      low: num(34),
      open: num(5),
      prevClose: num(4),
      iopv: null,
      quoteAt: null,
    });
  }
  if (!map.size) throw new Error('腾讯实时行情无数据');
  return map;
}

/** 新浪日 K 兜底：东财/腾讯均失败时使用；新浪 volume 为股，换算为手 */
async function fetchSinaKline(secid) {
  const sym = tencentCode(secid);
  const text = await fetchText(
    `https://quotes.sina.cn/cn/api/json_v2.php/CN_MarketDataService.getKLineData?symbol=${sym}&scale=240&ma=no&datalen=320`,
    'https://finance.sina.com.cn/',
  );
  const arr = JSON.parse(text);
  if (!Array.isArray(arr) || !arr.length) throw new Error(`新浪K线无数据(${sym})`);
  return arr.map((r) => {
    const vol = Number(r.volume) / 100;
    return {
      d: r.day,
      open: Number(r.open),
      v: Number(r.close),
      high: Number(r.high),
      low: Number(r.low),
      volLots: Number.isFinite(vol) ? vol : null,
      amtYi: null,
      turnoverRate: null,
      sharesYi: null,
    };
  }).filter((x) => x.d && Number.isFinite(x.v));
}

async function fetchEastmoneySpot() {
  const secids = ETFS.map((e) => e.secid).join(',');
  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=f12,f14,f2,f3,f5,f6,f8,f10,f15,f16,f17,f18,f441,f124,f292&secids=${secids}`;
  const j = await fetchJson(url);
  const diff = j?.data?.diff;
  if (!Array.isArray(diff) || !diff.length) throw new Error('东财实时行情无数据');
  const map = new Map();
  for (const d of diff) {
    const qAt = Number(d.f124);
    const stCode = d.f292 != null && d.f292 !== '-' && Number.isFinite(Number(d.f292)) ? Number(d.f292) : null;
    const rawPriceValid = d.f2 != null && d.f2 !== '-' && Number.isFinite(Number(d.f2)) && Number(d.f2) > 0;
    map.set(String(d.f12), {
      price: Number(d.f2),
      chgPct: Number(d.f3),
      volLots: Number(d.f5),
      turnoverYi: Number.isFinite(Number(d.f6)) ? Number(d.f6) / 1e8 : null,
      turnoverRate: Number.isFinite(Number(d.f8)) ? Number(d.f8) : null,
      volRatio: Number.isFinite(Number(d.f10)) ? Number(d.f10) : null,
      high: Number(d.f15),
      low: Number(d.f16),
      open: Number(d.f17),
      prevClose: Number(d.f18),
      iopv: Number.isFinite(Number(d.f441)) && Number(d.f441) > 0 ? Number(d.f441) : null,
      quoteAt: Number.isFinite(qAt) && qAt > 0 ? qAt * 1000 : null,
      tradeStatus: stCode,
      rawPriceValid,
    });
  }
  return map;
}

/** 东财日 K → Yahoo 行结构（Yahoo 被拦截时的兜底） */
function emToYahooRows(rows) {
  return rows.map((r) => ({ date: r.d, open: r.open, high: r.high, low: r.low, close: r.v }));
}

async function fetchEastmoneyKline(secid) {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f57,f61&klt=101&fqt=1&beg=20240101&end=20500101&lmt=260`;
  const j = await push2hisSerial(() => fetchJson(url));
  const lines = j?.data?.klines;
  if (!Array.isArray(lines) || !lines.length) throw new Error(`东财K线无数据(${secid})`);
  return lines.map((line) => {
    const [d, open, close, high, low, vol, amt, tr] = String(line).split(',');
    const volLots = Number(vol);
    const turnoverRate = Number(tr);
    const sharesYi = (volLots > 0 && turnoverRate > 0)
      ? (volLots * 100) / (turnoverRate / 100) / 1e8
      : null;
    return {
      d,
      open: Number(open),
      v: Number(close),
      high: Number(high),
      low: Number(low),
      volLots,
      amtYi: Number(amt) / 1e8,
      turnoverRate,
      sharesYi,
    };
  }).filter((x) => x.d && Number.isFinite(x.v));
}

async function fetchEastmoneyNav(code) {
  // 东财 f10/lsjz 单页 pageSize 上限为 20，并发拉取 6 页（约 120 个交易日 ≈ 半年）
  const pages = [1, 2, 3, 4, 5, 6];
  const results = await Promise.all(pages.map(async (p) => {
    const url = `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=${p}&pageSize=20`;
    const j = await fetchJson(url, { Referer: 'https://fundf10.eastmoney.com/' }).catch(() => null);
    return Array.isArray(j?.Data?.LSJZList) ? j.Data.LSJZList : [];
  }));
  const list = results.flat();
  if (!list.length) throw new Error(`东财净值无数据(${code})`);
  const seen = new Set();
  return list
    .filter((x) => x.FSRQ && !seen.has(x.FSRQ) && (seen.add(x.FSRQ), true))
    .map((x) => ({
      d: String(x.FSRQ || ''),
      nav: Number(x.DWJZ),
      navChgPct: Number.isFinite(Number(x.JZZZL)) ? Number(x.JZZZL) : null,
      sgzt: String(x.SGZT || ''),
      shzt: String(x.SHZT || ''),
    }))
    .filter((x) => x.d && Number.isFinite(x.nav))
    .sort((a, b) => (a.d < b.d ? -1 : 1));
}

function buildEtfVerdict(etfs, qqq20dPct) {
  const dims = [];
  let score = 0;

  // 1. 场内溢价风险
  const prems = etfs.map((e) => e.premiumPct).filter((x) => x != null);
  const avgPrem = prems.length ? prems.reduce((a, b) => a + b, 0) / prems.length : null;
  const maxPrem = prems.length ? Math.max(...prems) : null;
  let premTone = 'warn', premStatus = '温和溢价';
  if (avgPrem != null) {
    if (avgPrem >= 10 || (maxPrem != null && maxPrem >= 15)) {
      premTone = 'down'; premStatus = '高溢价警戒 · 防杀溢价'; score -= 1;
    } else if (avgPrem <= 3) {
      premTone = 'up'; premStatus = '溢价温和 · 性价比佳'; score += 1;
    }
  } else {
    premStatus = '实时溢价不可用';
  }
  const premDetail = maxPrem != null
    ? `最高溢价 ${r2(maxPrem)}%（溢价 >10% 需防套利/情绪回落杀溢价）${prems.length < etfs.length ? `；仅 ${prems.length}/${etfs.length} 只有真实 IOPV` : ''}`
    : 'IOPV 缺失，仅展示官方净值溢价（事后口径），不用于溢价风险判定';
  dims.push({
    name: '场内溢价风险',
    value: avgPrem != null ? `均值 ${r2(avgPrem)}%` : '—',
    tone: premTone,
    conclusion: premStatus,
    detail: premDetail,
  });

  // 2. 申赎额度与套利机制：场内买入/仅场内交易不算一级申购通道；无 PCF 清单，额度明细标注未获取
  const pausedCnt = etfs.filter((e) => e.sgState === 'paused').length;
  const limitedCnt = etfs.filter((e) => e.sgState === 'limited').length;
  const secondaryCnt = etfs.filter((e) => e.sgState === 'secondary_only').length;
  const primaryClosedCnt = pausedCnt + secondaryCnt;
  let arbTone = 'warn', arbStatus = '部分限购';
  if (primaryClosedCnt >= 2) {
    arbTone = 'down'; arbStatus = '套利通道受阻';
    score -= 1;
  } else if (primaryClosedCnt === 0 && limitedCnt === 0 && etfs.some((e) => e.sgState === 'open')) {
    arbTone = 'up'; arbStatus = '申赎畅通';
    score += 1;
  } else if (limitedCnt > 0) {
    arbStatus = '部分限购';
  }
  dims.push({
    name: '申赎额度与套利',
    value: `${pausedCnt} 暂停 / ${secondaryCnt} 仅场内 / ${limitedCnt} 限购`,
    tone: arbTone,
    conclusion: arbStatus,
    detail: `${primaryClosedCnt >= 2 ? '多数标的不可一级申购，场内筹码稀缺易放大溢价波动' : '部分标的可一级申购，但开放申购 ≠ 套利额度充足'}；当日净申购上限以官方 PCF 清单为准（未获取）`,
  });

  // 3. 场内资金拥挤度
  const totalAmtYi = etfs.reduce((s, e) => s + (e.turnoverYi || 0), 0);
  const avgVolRatio = etfs.reduce((s, e) => s + (e.volRatio || 1), 0) / Math.max(1, etfs.length);
  let volTone = 'warn', volStatus = '交投平稳';
  if (avgVolRatio >= 1.5) {
    volTone = 'down'; volStatus = '放量拥挤 · 情绪偏热'; score -= 1;
  } else if (avgVolRatio <= 0.85) {
    volTone = 'up'; volStatus = '缩量冷静'; score += 1;
  }
  dims.push({
    name: '场内资金拥挤度',
    value: `${r2(totalAmtYi)} 亿`,
    tone: volTone,
    conclusion: volStatus,
    detail: `三只合计成交额，均量比 ${r2(avgVolRatio)}×`,
  });

  // 4. 相对 QQQ 偏离
  const avgEtf20d = etfs.reduce((s, e) => s + (e.chg20dPct || 0), 0) / Math.max(1, etfs.length);
  const spread20d = qqq20dPct != null ? r2(avgEtf20d - qqq20dPct) : null;
  let relTone = 'warn', relStatus = '基本同步';
  if (spread20d != null) {
    if (spread20d >= 4) { relTone = 'down'; relStatus = '溢价扩张 · 追高谨慎'; score -= 1; }
    else if (spread20d <= -3) { relTone = 'up'; relStatus = '溢价收敛 · 相对低吸'; score += 1; }
  }
  dims.push({
    name: '相对 QQQ 20日偏离',
    value: spread20d != null ? `${spread20d >= 0 ? '+' : ''}${spread20d}%` : '—',
    tone: relTone,
    conclusion: relStatus,
    detail: `ETF 均20日 ${r2(avgEtf20d)}% vs QQQ ${qqq20dPct != null ? r2(qqq20dPct) + '%' : '—'}`,
  });

  let label = '中性观察 · 警惕高溢价';
  let tone = 'warn';
  if (score <= -2) { label = '高溢价拥挤 · 严防杀溢价'; tone = 'down'; }
  else if (score >= 2) { label = '溢价合理 · 可逢低配置'; tone = 'up'; }

  let premSummary;
  if (prems.length === 0) premSummary = '实时 IOPV 溢价不可用（0/' + etfs.length + ' 只有效）';
  else if (prems.length < etfs.length) premSummary = `实时 IOPV 溢价仅 ${prems.length}/${etfs.length} 只有效，均值 ${r2(avgPrem)}%（最高 ${r2(maxPrem)}%）`;
  else premSummary = `场内平均溢价率 ${r2(avgPrem)}%（最高 ${r2(maxPrem)}%）`;

  return {
    label,
    tone,
    score,
    summary: `三只核心纳指 ETF ${premSummary}，${pausedCnt} 只暂停申购、${secondaryCnt} 只仅场内交易，合计成交 ${r2(totalAmtYi)} 亿元。`,
    dims,
  };
}

/** QQQ 日线：Yahoo 优先，回退东财 105.QQQ，再回退本地 SQLite daily_closes（服务端已落库的历史） */
async function fetchQqqDaily() {
  try {
    return await fetchYahooOhlc('QQQ', '1y');
  } catch (yhErr) {
    try {
      const rows = emToYahooRows(await fetchEastmoneyKline('105.QQQ'));
      if (rows.length < 130) throw new Error(`东财 QQQ 日线不足（${rows.length} 点）`);
      return rows;
    } catch (emErr) {
      try {
        const local = db.dailyGet('QQQ');
        const rows = Object.keys(local.closes || {}).sort()
          .map((d) => ({ date: d, open: local.closes[d], high: local.closes[d], low: local.closes[d], close: local.closes[d] }));
        if (rows.length < 130) throw new Error(`DB QQQ 日线不足（${rows.length} 点）`);
        return rows;
      } catch (dbErr) {
        throw new Error(`${yhErr.message}；东财兜底失败：${emErr.message}；DB 兜底失败：${dbErr.message}`);
      }
    }
  }
}

/** 小型纳指期货日线：Yahoo NQ=F 优先，回退东财 103.NQ00Y */
async function fetchNqDaily() {
  try {
    return await fetchYahooOhlc('NQ=F', '1y');
  } catch {
    return emToYahooRows(await fetchEastmoneyKline('103.NQ00Y'));
  }
}

async function fetchNqFutures() {
  const rows = await fetchNqDaily();
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const last = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const chgPct = prev.close > 0 ? r2(((last.close - prev.close) / prev.close) * 100) : null;
  return { price: r2(last.close), prevClose: r2(prev.close), chgPct, date: last.date };
}

function optNum(v) {
  if (v == null || v === '' || v === '-' || v === '--') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function classifyUsExtSession(label) {
  const m = String(label || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return { session: 'overnight', sessionLabel: '夜盘' };
  let h = Number(m[1]) % 12;
  if (/pm/i.test(m[3])) h += 12;
  const min = h * 60 + Number(m[2]);
  if (min >= 570 && min < 960) return { session: 'regular', sessionLabel: '美股盘中' };
  if (min >= 960 && min < 1200) return { session: 'post', sessionLabel: '夜盘(盘后)' };
  if (min >= 240 && min < 570) return { session: 'pre', sessionLabel: '夜盘(盘前)' };
  return { session: 'overnight', sessionLabel: '夜盘' };
}

function parseEmSessionEndBjt(f80Str) {
  try {
    const arr = typeof f80Str === 'string' ? JSON.parse(f80Str) : f80Str;
    const e = Array.isArray(arr) && arr[0] && arr[0].e != null ? String(arr[0].e) : '';
    if (/^\d{12}$/.test(e)) {
      return `${e.slice(0, 4)}-${e.slice(4, 6)}-${e.slice(6, 8)} ${e.slice(8, 10)}:${e.slice(10, 12)}`;
    }
  } catch { /* ignore */ }
  return null;
}

/** 东财 105.QQQ 正股元数据（提取常规收盘北京时刻 f80 及真实美股交易日，自动兼容美股夏/冬令时） */
function normalizePseudoUtcSec(ts, hintOffsetHours = 0) {
  const n = optNum(ts);
  if (n == null || n <= 0) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  // 东财期货/美股 f86 常把北京时间(UTC+8)直接编码为伪 UTC 秒（导致比真实当前 UTC 还大）
  if (n > nowSec + 1800) return n - 8 * 3600;
  return n + hintOffsetHours * 3600;
}

function usTradeDateFromCloseBjt(usCloseBjtStr) {
  if (!usCloseBjtStr || usCloseBjtStr.length < 10) return null;
  // 美股常规收盘为北京次日凌晨 04:00/05:00，对应美股交易日为前一天自然日
  const ms = Date.parse(usCloseBjtStr.slice(0, 10) + 'T00:00:00Z');
  if (!Number.isFinite(ms)) return null;
  return new Date(ms - 86400000).toISOString().slice(0, 10);
}

async function fetchEmQqqMeta() {
  try {
    const url = 'https://push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid=105.QQQ&fields=f43,f60,f80,f86,f170,f292';
    const j = await fetchJson(url, {}, 10000);
    const d = j?.data || {};
    const usCloseBjtStr = parseEmSessionEndBjt(d.f80);
    return {
      regPrice: optNum(d.f43),
      prevClose: optNum(d.f60),
      regChgPct: optNum(d.f170),
      quoteTs: normalizePseudoUtcSec(d.f86, 0),
      tradeStatus: optNum(d.f292),
      usCloseBjtStr,
      usTradeDate: usTradeDateFromCloseBjt(usCloseBjtStr),
    };
  } catch {
    return null;
  }
}

/** V2 QQQ 夜盘 / 盘后 / 盘前扩展时段价格采集（新浪 usr_qqq 主源 → 腾讯 usQQQ 盘口中间价兜底） */
async function fetchQqqExtendedQuote(emQqqMeta = null) {
  // 1. 主源：新浪 usr_qqq（国内无代理直连，含扩展时段成交价 f[21]、增量 f[22]、成交量 f[27]、秒级时间戳 f[37]）
  try {
    const txt = await fetchText('https://hq.sinajs.cn/list=usr_qqq', 'https://finance.sina.com.cn/');
    const eq = txt.indexOf('="');
    const end = txt.lastIndexOf('"');
    if (eq > 0 && end > eq + 2) {
      const f = txt.slice(eq + 2, end).split(',');
      const regPrice = optNum(f[1]);
      const regChgPct = optNum(f[2]);
      const prevClose = optNum(f[26]);
      const hasExt = String(f[28] || '').trim() === '1';
      const extPrice = optNum(f[21]);
      const extTimeLabel = String(f[24] || '').trim();
      const regTimeLabel = String(f[25] || '').trim();
      const extVolume = optNum(f[27]);
      const rawExtTs = optNum(f[37]);
      // 新浪 usr_qqq 的 f[37] 本身已是真实 UTC 秒；统一走 normalizePseudoUtcSec 兼容防伪 UTC 偏移
      const extTs = normalizePseudoUtcSec(rawExtTs, 0);
      if (hasExt && extPrice != null && extPrice > 0 && regPrice != null && regPrice > 0 && Math.abs(extPrice / regPrice - 1) <= 0.15) {
        const cls = classifyUsExtSession(extTimeLabel);
        const extDeltaPct = cls.session === 'regular' ? 0 : r2(((extPrice / regPrice) - 1) * 100);
        const totalChgPct = prevClose != null && prevClose > 0 ? r2(((extPrice / prevClose) - 1) * 100) : null;
        return {
          available: true,
          source: 'sina_usr_qqq',
          session: cls.session,
          sessionLabel: cls.sessionLabel,
          usTradeDate: emQqqMeta?.usTradeDate || null,
          regPrice: r2(regPrice),
          regChgPct: regChgPct != null ? r2(regChgPct) : (prevClose > 0 ? r2(((regPrice / prevClose) - 1) * 100) : null),
          prevClose: prevClose != null ? r2(prevClose) : null,
          extPrice: r2(extPrice),
          extDeltaPct,
          totalChgPct,
          extVolume: extVolume != null ? Math.round(extVolume) : null,
          extTimeLabel: extTimeLabel || null,
          regTimeLabel: regTimeLabel || null,
          extTs,
        };
      }
    }
  } catch { /* fallback to Tencent */ }

  // 2. 备源：腾讯 usQQQ 非正股时段买卖一中间价
  try {
    const txt = await fetchText('https://qt.gtimg.cn/q=usQQQ', 'https://gu.qq.com/');
    const m = txt.match(/v_usQQQ="([^"]*)"/);
    if (m) {
      const f = m[1].split('~');
      const regPrice = optNum(f[3]);
      const prevClose = optNum(f[4]);
      const bid1 = optNum(f[9]);
      const bidVol = optNum(f[10]);
      const ask1 = optNum(f[19]);
      const askVol = optNum(f[20]);
      const regTime = String(f[30] || '').trim();
      const isClosedReg = /16:00:\d{2}$/.test(regTime) || (emQqqMeta && emQqqMeta.tradeStatus === 5);
      if (isClosedReg && regPrice != null && regPrice > 0 && bid1 != null && bid1 > 0 && ask1 != null && ask1 > 0) {
        const spread = (ask1 - bid1) / bid1;
        if (spread >= 0 && spread <= 0.005) {
          const extPrice = (bid1 + ask1) / 2;
          const extDeltaPct = r2(((extPrice / regPrice) - 1) * 100);
          const totalChgPct = prevClose != null && prevClose > 0 ? r2(((extPrice / prevClose) - 1) * 100) : null;
          return {
            available: true,
            source: 'tencent_usQQQ_mid',
            session: 'overnight',
            sessionLabel: '夜盘',
            usTradeDate: emQqqMeta?.usTradeDate || null,
            regPrice: r2(regPrice),
            regChgPct: optNum(f[32]),
            prevClose: prevClose != null ? r2(prevClose) : null,
            extPrice: r2(extPrice),
            extDeltaPct,
            totalChgPct,
            extVolume: (bidVol || 0) + (askVol || 0) || null,
            extTimeLabel: regTime || null,
            regTimeLabel: regTime || null,
            extTs: emQqqMeta?.quoteTs || null,
          };
        }
      }
    }
  } catch { /* fallback unavailable */ }

  return {
    available: false,
    source: null,
    session: 'closed',
    sessionLabel: '夜盘暂缺',
    usTradeDate: emQqqMeta?.usTradeDate || null,
    regPrice: emQqqMeta?.regPrice != null ? r2(emQqqMeta.regPrice) : null,
    regChgPct: emQqqMeta?.regChgPct != null ? r2(emQqqMeta.regChgPct) : null,
    prevClose: emQqqMeta?.prevClose != null ? r2(emQqqMeta.prevClose) : null,
    extPrice: null,
    extDeltaPct: null,
    totalChgPct: null,
    extVolume: null,
    extTimeLabel: null,
    regTimeLabel: null,
    extTs: null,
  };
}

/**
 * NQ00Y 跨 CME 交易日三层锚点状态机（纯函数，无 DB 副作用，支持跨时段离线单测）：
 * 1. 美股常规盘中（tradeStatus===2 或处于开盘~收盘窗口内）：rReg 已实时计入正股涨跌，postUsCloseDeltaPct 严格置 0；
 * 2. CME 尚未切入新交易日（05:00-06:59 BJT / 周末）：从 trends2 提取 <= usCloseBjtStr 的 16:00 ET 收盘分钟锚点并持久化；
 * 3. CME 已于 07:00 BJT（夏令时 06:00）切入新期货交易日：此时昨结 prevSettle 已包含昨晚美股 rReg，
 *    优先采用已持久化的同美股交易日 16:00 ET 锚点；冷启动尚无持久化锚点时直接采用新交易日相对昨结的 chgPct，严禁再次扣减 rReg。
 */
function resolveNq00yPostCloseAnchor({
  price,
  prevSettle = null,
  chgPct = null,
  quoteAt = null,
  hfNqTradeDate = null,
  trends = [],
  usCloseBjtStr = null,
  usTradeDate = null,
  usTradeStatus = null,
  qqqRegChgPct = null,
  persistedAnchor = null,
  nowMs = Date.now(),
}) {
  if (!(Number.isFinite(price) && price > 0)) {
    return {
      usCloseAnchorPrice: null,
      usCloseAnchorTime: null,
      anchorMode: 'unavailable',
      postUsCloseDeltaPct: null,
      isRolledCmeSession: false,
      toPersist: null,
    };
  }

  const targetMs = usCloseBjtStr
    ? Date.parse(String(usCloseBjtStr).replace(' ', 'T') + ':00+08:00')
    : NaN;
  const usOpenMs = Number.isFinite(targetMs) ? targetMs - 6.5 * 3600 * 1000 : NaN;

  // 1. 美股常规交易时段盘中：105.QQQ / usr_qqq 的 rReg 已实时反映盘中涨跌，盘后增量置 0 防双重计入
  const isUsRegularLive = usTradeStatus === 2
    || (Number.isFinite(targetMs) && Number.isFinite(usOpenMs) && nowMs >= usOpenMs && nowMs < targetMs - 60 * 1000);
  if (isUsRegularLive) {
    return {
      usCloseAnchorPrice: r2(price),
      usCloseAnchorTime: null,
      anchorMode: 'us_regular_live',
      postUsCloseDeltaPct: 0,
      isRolledCmeSession: false,
      toPersist: null,
    };
  }

  // 解析 trends2 首末分时及 <= usCloseBjtStr 的最佳 16:00 ET 收盘分钟柱
  let firstBarTime = null;
  let lastBarTime = null;
  let bestBar = null;
  if (Array.isArray(trends) && trends.length) {
    for (const line of trends) {
      const parts = String(line).split(',');
      const tStr = (parts[0] || '').trim();
      const closePx = optNum(parts[2]);
      if (!tStr || closePx == null || closePx <= 0) continue;
      if (!firstBarTime) firstBarTime = tStr;
      lastBarTime = tStr;
      if (usCloseBjtStr && tStr <= usCloseBjtStr) bestBar = { tStr, closePx };
    }
  }

  // 2. CME 切日前：trends2 仍包含美股 16:00 ET 收盘时刻分钟柱
  if (usCloseBjtStr && bestBar) {
    const barMs = Date.parse(bestBar.tStr.replace(' ', 'T') + ':00+08:00');
    if (!Number.isFinite(targetMs) || !Number.isFinite(barMs) || Math.abs(targetMs - barMs) <= 6 * 3600 * 1000) {
      const anchorPx = r2(bestBar.closePx);
      return {
        usCloseAnchorPrice: anchorPx,
        usCloseAnchorTime: bestBar.tStr,
        anchorMode: 'us_close_bar',
        postUsCloseDeltaPct: r2(((price / anchorPx) - 1) * 100),
        isRolledCmeSession: false,
        toPersist: usTradeDate ? {
          usTradeDate,
          usCloseBjtStr,
          usCloseAnchorPrice: anchorPx,
          usCloseAnchorTime: bestBar.tStr,
          prevSettleAtCapture: prevSettle != null ? r2(prevSettle) : null,
          capturedAt: new Date(nowMs).toISOString(),
        } : null,
      };
    }
  }

  // 3. 判定 CME 是否已于 07:00 BJT（夏令时 06:00）切入新期货交易日（切日后 prevSettle 已包含昨晚 rReg）
  const byTrendsStart = !!(firstBarTime && usCloseBjtStr && firstBarTime > usCloseBjtStr);
  const bySinaDate = !!(hfNqTradeDate && usTradeDate && hfNqTradeDate > usTradeDate);
  const byQuoteClock = !!(Number.isFinite(targetMs) && quoteAt != null && (quoteAt * 1000) >= targetMs + 110 * 60 * 1000);
  // 105.QQQ 偶发不可达时的同日早盘保险：当前 CME 分时于今日 06:00/07:00 新开盘且仍在同日白天，昨结必已含前晚美股
  const bySameDayMorningFailsafe = !usCloseBjtStr && !!(
    firstBarTime && lastBarTime
    && firstBarTime.slice(0, 10) === lastBarTime.slice(0, 10)
    && /^0[67]:/.test(firstBarTime.slice(11, 16))
  );
  // 105.QQQ 与 trends2 同时瞬时断连的工作日白天保险：周一至周五北京 07:05-21:24 CME 必已完成当日结算切入新盘，昨结已含前晚美股
  const bjtClock = new Date(nowMs + 8 * 3600 * 1000);
  const bjtDowNow = bjtClock.getUTCDay();
  const bjtMinNow = bjtClock.getUTCHours() * 60 + bjtClock.getUTCMinutes();
  const byBjtDaytimeCmeWindow = bjtDowNow >= 1 && bjtDowNow <= 5 && bjtMinNow >= 425 && bjtMinNow < 1285;
  const isRolledCmeSession = byTrendsStart || bySinaDate || byQuoteClock || bySameDayMorningFailsafe || byBjtDaytimeCmeWindow;

  if (isRolledCmeSession) {
    // 3a. 优先采用切日前已落库的同美股交易日 16:00 ET 精确分钟锚点（校验无季度换月大幅跳空）
    const pAnc = persistedAnchor && optNum(persistedAnchor.usCloseAnchorPrice);
    if (pAnc != null && pAnc > 0 && (!prevSettle || Math.abs(prevSettle / pAnc - 1) < 0.035)) {
      return {
        usCloseAnchorPrice: r2(pAnc),
        usCloseAnchorTime: persistedAnchor.usCloseAnchorTime || usCloseBjtStr || null,
        anchorMode: 'persisted_us_close_bar',
        postUsCloseDeltaPct: r2(((price / pAnc) - 1) * 100),
        isRolledCmeSession: true,
        toPersist: null,
      };
    }
    // 3b. 冷启动尚无落库锚点：采用新期货交易日相对昨结 prevSettle（17:00 ET 结算价）的真实增量，严禁再扣 rReg
    const effChg = chgPct != null
      ? r2(chgPct)
      : (prevSettle != null && prevSettle > 0 ? r2(((price / prevSettle) - 1) * 100) : 0);
    return {
      usCloseAnchorPrice: prevSettle != null && prevSettle > 0 ? r2(prevSettle) : null,
      usCloseAnchorTime: firstBarTime || null,
      anchorMode: 'cme_settled_new_session',
      postUsCloseDeltaPct: effChg,
      isRolledCmeSession: true,
      toPersist: null,
    };
  }

  // 4. 仅在确认未切日（05:00-06:59 BJT）且 trends2 瞬时失败时，才用同交易日 chgPct - qqqRegChgPct 兜底
  let postUsCloseDeltaPct = null;
  let anchorMode = 'unavailable';
  if (chgPct != null && qqqRegChgPct != null && Math.abs(chgPct - qqqRegChgPct) <= 3.0) {
    postUsCloseDeltaPct = r2(chgPct - qqqRegChgPct);
    anchorMode = 'same_session_diff_fallback';
  }
  return {
    usCloseAnchorPrice: null,
    usCloseAnchorTime: null,
    anchorMode,
    postUsCloseDeltaPct,
    isRolledCmeSession: false,
    toPersist: null,
  };
}

/** V2 NQ00Y（小型纳指当月连续）实时盘口 + 跨 CME 交易日三层锚点采集 */
async function fetchNq00yQuote(usCloseBjtStr = null, qqqRegChgPct = null, emQqqMeta = null, qqqDateFallback = null) {
  let price = null;
  let prevSettle = null;
  let chgPct = null;
  let quoteAt = null;
  let source = null;
  let hfNqTradeDate = null;

  // 并行拉取东财 103.NQ00Y 实时盘口与新浪 hf_NQ（既作盘口备源，也提供 CME 权威归属交易日 f[12] 交叉校验）
  const [emRes, sinaRes] = await Promise.allSettled([
    fetchJson('https://push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid=103.NQ00Y&fields=f43,f44,f45,f46,f57,f58,f60,f86,f169,f170,f292', {}, 10000),
    fetchText('https://hq.sinajs.cn/list=hf_NQ', 'https://finance.sina.com.cn/'),
  ]);

  if (emRes.status === 'fulfilled') {
    const d = emRes.value?.data || {};
    const px = optNum(d.f43);
    if (px != null && px > 0) {
      price = px;
      prevSettle = optNum(d.f60);
      chgPct = optNum(d.f170);
      if (chgPct == null && prevSettle != null && prevSettle > 0) chgPct = r2(((price / prevSettle) - 1) * 100);
      const rawF86 = optNum(d.f86);
      quoteAt = normalizePseudoUtcSec(rawF86, 0);
      source = 'eastmoney_103_NQ00Y';
    }
  }

  if (sinaRes.status === 'fulfilled') {
    const txt = sinaRes.value || '';
    const eq = txt.indexOf('="');
    const end = txt.lastIndexOf('"');
    if (eq > 0 && end > eq + 2) {
      const f = txt.slice(eq + 2, end).split(',');
      const px = optNum(f[0]);
      const ps = optNum(f[7]);
      const td = String(f[12] || '').trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(td)) hfNqTradeDate = td;
      if (price == null && px != null && px > 0) {
        price = px;
        prevSettle = ps;
        chgPct = ps != null && ps > 0 ? r2(((px / ps) - 1) * 100) : null;
        if (td && f[6]) {
          const parsed = Date.parse(`${td}T${f[6]}+08:00`);
          if (Number.isFinite(parsed)) quoteAt = Math.round(parsed / 1000);
        }
        source = 'sina_hf_NQ';
      }
    }
  }

  if (price == null) {
    return {
      available: false,
      source: null,
      symbol: 'NQ00Y',
      name: '小型纳指当月连续',
      price: null,
      prevSettle: null,
      chgPct: null,
      cmeTradeDate: hfNqTradeDate,
      isRolledCmeSession: false,
      usCloseAnchorPrice: null,
      usCloseAnchorTime: null,
      anchorMode: 'unavailable',
      postUsCloseDeltaPct: null,
      quoteAt: null,
    };
  }

  let trends = [];
  try {
    const trUrl = 'https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=103.NQ00Y&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&ndays=2';
    const trJ = await fetchJson(trUrl, {}, 10000);
    if (Array.isArray(trJ?.data?.trends)) trends = trJ.data.trends;
  } catch { /* ignore */ }

  const usTradeDate = emQqqMeta?.usTradeDate || usTradeDateFromCloseBjt(usCloseBjtStr) || qqqDateFallback || null;
  const anchorMap = readSnapMap(SNAP_NQ00Y_ANCHOR_V1_KEY);
  const persistedAnchor = usTradeDate ? (anchorMap[usTradeDate] || null) : null;

  const resolved = resolveNq00yPostCloseAnchor({
    price,
    prevSettle,
    chgPct,
    quoteAt,
    hfNqTradeDate,
    trends,
    usCloseBjtStr,
    usTradeDate,
    usTradeStatus: emQqqMeta?.tradeStatus ?? null,
    qqqRegChgPct,
    persistedAnchor,
  });

  if (resolved.toPersist && resolved.toPersist.usTradeDate) {
    const td = resolved.toPersist.usTradeDate;
    if (!anchorMap[td] || anchorMap[td].usCloseAnchorPrice !== resolved.toPersist.usCloseAnchorPrice) {
      anchorMap[td] = resolved.toPersist;
      writeSnapMap(SNAP_NQ00Y_ANCHOR_V1_KEY, anchorMap, NQ00Y_ANCHOR_KEEP_DAYS);
    }
  }

  return {
    available: true,
    source,
    symbol: 'NQ00Y',
    name: '小型纳指当月连续',
    price: r2(price),
    prevSettle: prevSettle != null ? r2(prevSettle) : null,
    chgPct: chgPct != null ? r2(chgPct) : null,
    cmeTradeDate: hfNqTradeDate,
    isRolledCmeSession: resolved.isRolledCmeSession,
    usCloseAnchorPrice: resolved.usCloseAnchorPrice,
    usCloseAnchorTime: resolved.usCloseAnchorTime,
    anchorMode: resolved.anchorMode,
    postUsCloseDeltaPct: resolved.postUsCloseDeltaPct,
    quoteAt: quoteAt != null ? Math.round(quoteAt) : null,
  };
}

/** 东财 A 股 ETF 当日 1 分钟分时（用于识别早盘临停/盘中临停/全天停牌零成交横线） */
async function fetchEastmoneyIntradayTrends(secid) {
  const url = `https://push2.eastmoney.com/api/qt/stock/trends2/get?secid=${secid}&fields1=f1,f2,f3,f4,f5,f6,f7,f8&fields2=f51,f52,f53,f54,f55,f56,f57,f58&iscr=0&ndays=1`;
  const j = await fetchJson(url, {}, 10000);
  const preClose = optNum(j?.data?.preClose);
  const lines = j?.data?.trends;
  if (!Array.isArray(lines) || !lines.length) return { preClose, date: null, bars: [] };
  const bars = [];
  let date = null;
  for (const line of lines) {
    const [dt, o, c, h, l, v, amt] = String(line).split(',');
    if (!dt || dt.length < 16) continue;
    if (!date) date = dt.slice(0, 10);
    const hh = Number(dt.slice(11, 13));
    const mm = Number(dt.slice(14, 16));
    const bjtMin = hh * 60 + mm;
    const close = optNum(c);
    if (close == null || !Number.isFinite(bjtMin)) continue;
    bars.push({
      time: dt,
      bjtMin,
      open: optNum(o) ?? close,
      close,
      high: optNum(h) ?? close,
      low: optNum(l) ?? close,
      vol: optNum(v) ?? 0,
      amt: optNum(amt) ?? 0,
    });
  }
  return { preClose, date, bars };
}

/**
 * 四级停牌识别状态机：
 * H1 交易所显式停牌位 / 盘中无有效现价且零成交
 * H2 跨日连续停牌（最新有成交日 K 日期滞后于同伴核心 ETF 且当日零成交）
 * H3 当日分时连续零成交且价格纹丝不动（区分真停牌 vs 活跃横盘换手）
 * H4 本地盘中快照差分兜底（trends2 不可用时，连续两次 ≥10 分钟盘中采样价格恒定且累计成交手数零增长）
 */
function detectEtfHalt({ sp = {}, kline = [], trends = null, tickHist = [], peerLatestTradedDate = null, bjtDate, bjtMin, isWeekday }) {
  const lastK = Array.isArray(kline) && kline.length ? kline[kline.length - 1] : null;
  const prevClose = (optNum(sp.prevClose) != null && optNum(sp.prevClose) > 0)
    ? optNum(sp.prevClose)
    : (trends && trends.preClose > 0 ? trends.preClose : (lastK && lastK.v > 0 ? lastK.v : null));
  const spVol = optNum(sp.volLots);
  const spPrice = optNum(sp.price);
  const inSessionOrPost = isWeekday && bjtMin >= 571 && bjtMin <= 915;

  // H2（最高优先级）：跨日连续停牌（最新有成交日 K 滞后于同伴核心 ETF 且当日零成交，盘前 09:30 前亦可识别为真全天停牌）
  let selfLastTradedDate = null;
  for (let i = (kline || []).length - 1; i >= 0; i--) {
    const k = kline[i];
    if (k && k.d && (k.volLots == null || k.volLots > 0) && (k.amtYi == null || k.amtYi > 0)) {
      selfLastTradedDate = k.d;
      break;
    }
  }
  if (peerLatestTradedDate && selfLastTradedDate && selfLastTradedDate < peerLatestTradedDate && (spVol == null || spVol === 0)) {
    const basePx = prevClose ?? (lastK ? lastK.v : null);
    if (basePx != null && basePx > 0) {
      return {
        halted: true,
        pendingResume: false,
        haltType: 'multi_day_halt',
        haltLabel: '停牌锁定',
        haltPrice: r4(basePx),
        haltChgPct: 0,
        resumedFromHalt: false,
        haltMinutesToday: null,
      };
    }
  }

  // 预解析当日 1 分钟分时（供早盘 09:30-10:34 例行临停待复牌与 10:35+ 全天/盘中停牌共用）
  const hasTodayTrends = !!(isWeekday && bjtMin >= 575 && trends && trends.date === bjtDate && Array.isArray(trends.bars) && trends.bars.length);
  const capMin = Math.min(900, bjtMin);
  const activeBars = hasTodayTrends ? trends.bars.filter((b) => b.bjtMin >= 570 && b.bjtMin <= capMin) : [];
  let zeroPrefix = 0;
  for (const b of activeBars) {
    if ((b.vol || 0) === 0 && (b.amt || 0) === 0) zeroPrefix += 1;
    else break;
  }
  const trendsTotalVol = activeBars.length ? activeBars.reduce((s, b) => s + (b.vol || 0), 0) : null;
  const hasTradedToday = (spVol != null && spVol > 0) || (trendsTotalVol != null && trendsTotalVol > 0);

  // 早盘 09:30–10:34（bjtMin < 635）例行 1 小时高溢价风险提示临停（每天 10:30 解除停牌复牌）：
  // 此时标的尚未开盘、10:30 将正常交易至 15:00，严禁将预判锁为 0.00%！标记 pendingResume=true, halted=false，保留双擎预判并隔离未复牌 0% 伪现价
  if (isWeekday && bjtMin >= 570 && bjtMin < 635 && !hasTradedToday) {
    const isMorningHaltSig = sp.tradeStatus === 6
      || sp.tradeStatus === 4
      || (bjtMin >= 575 && sp.rawPriceValid === false && prevClose > 0)
      || (activeBars.length >= 5 && trendsTotalVol === 0)
      || (bjtMin >= 575 && spVol === 0 && prevClose > 0 && (spPrice == null || Math.abs(spPrice - prevClose) < 1e-6));
    if (isMorningHaltSig) {
      const refPx = prevClose ?? (activeBars.length ? activeBars[activeBars.length - 1].close : null);
      return {
        halted: false,
        pendingResume: true,
        haltType: 'morning_halt',
        haltLabel: '10:30复牌',
        haltPrice: r4(refPx),
        haltChgPct: 0,
        resumedFromHalt: false,
        haltMinutesToday: activeBars.length || Math.max(0, bjtMin - 570),
      };
    }
  }

  // H1（10:35 后仍处于显式停牌或无有效报价且零成交 → 真全天停牌锁定）
  if (sp.tradeStatus === 4 && (!isWeekday || bjtMin < 570 || bjtMin >= 635)) {
    return {
      halted: true,
      pendingResume: false,
      haltType: 'exchange_suspended',
      haltLabel: '停牌锁定',
      haltPrice: r4(prevClose),
      haltChgPct: 0,
      resumedFromHalt: false,
      haltMinutesToday: null,
    };
  }
  if (isWeekday && bjtMin >= 635 && bjtMin <= 900 && !hasTradedToday && (sp.tradeStatus === 6 || sp.rawPriceValid === false) && prevClose > 0) {
    return {
      halted: true,
      pendingResume: false,
      haltType: 'full_day_halt',
      haltLabel: '停牌锁定',
      haltPrice: r4(prevClose),
      haltChgPct: 0,
      resumedFromHalt: false,
      haltMinutesToday: activeBars.length || (capMin - 570),
    };
  }

  // H3：当日 1 分钟分时零成交横线识别
  if (hasTodayTrends && activeBars.length >= 10) {
    // 3a. 10:35 后仍全时段零成交未复牌 → 真全天停牌锁定
    if (bjtMin >= 635 && trendsTotalVol === 0 && (spVol == null || spVol === 0)) {
      const lockPx = prevClose ?? activeBars[activeBars.length - 1].close;
      return {
        halted: true,
        pendingResume: false,
        haltType: 'full_day_halt',
        haltLabel: '停牌锁定',
        haltPrice: r4(lockPx),
        haltChgPct: 0,
        resumedFromHalt: false,
        haltMinutesToday: activeBars.length,
      };
    }
    // 3b. 早盘已有成交，盘中中途起连续 >=20 分钟零成交且价格纹丝不动
    const winLen = 20;
    if (trendsTotalVol > 0 && activeBars.length >= winLen) {
      const tail = activeBars.slice(-winLen);
      const tailVol = tail.reduce((s, b) => s + (b.vol || 0), 0);
      const tailAmt = tail.reduce((s, b) => s + (b.amt || 0), 0);
      const hi = Math.max(...tail.map((b) => b.high));
      const lo = Math.min(...tail.map((b) => b.low));
      const spotStillFrozen = spVol == null || spVol <= trendsTotalVol * 1.005;
      if (tailVol === 0 && tailAmt === 0 && (hi - lo) < 1e-6 && spotStillFrozen) {
        const lockPx = tail[tail.length - 1].close;
        const lockChg = prevClose > 0 ? r2(((lockPx / prevClose) - 1) * 100) : (optNum(sp.chgPct) ?? 0);
        return {
          halted: true,
          pendingResume: false,
          haltType: 'intraday_halt',
          haltLabel: '临停锁定',
          haltPrice: r4(lockPx),
          haltChgPct: lockChg,
          resumedFromHalt: false,
          haltMinutesToday: winLen,
        };
      }
    }
    // 3c. 早盘曾发生 >=25 分钟零成交临停、现已放量复牌（如 10:30 解除停牌复牌）
    if (zeroPrefix >= 25 && trendsTotalVol > 0) {
      return {
        halted: false,
        pendingResume: false,
        haltType: null,
        haltLabel: null,
        haltPrice: null,
        haltChgPct: null,
        resumedFromHalt: true,
        haltMinutesToday: zeroPrefix,
      };
    }
  }

  // H4：trends2 缺失时的本地盘中采样差分兜底
  if (inSessionOrPost && bjtMin >= 585 && (!trends || trends.date !== bjtDate || !(trends.bars || []).length)) {
    const pts = Array.isArray(tickHist) ? tickHist.filter((p) => p && Number.isFinite(p.price) && Number.isFinite(p.bjtMin)) : [];
    if (pts.length >= 2) {
      const p2 = pts[pts.length - 1];
      let p1 = null;
      for (let i = pts.length - 2; i >= 0; i--) {
        if (p2.bjtMin - pts[i].bjtMin >= 10) { p1 = pts[i]; break; }
      }
      if (p1 && Math.abs(p2.price - p1.price) < 1e-6 && p2.volLots != null && p1.volLots != null && p2.volLots === p1.volLots) {
        if (p2.volLots === 0 && bjtMin < 635) {
          return {
            halted: false,
            pendingResume: true,
            haltType: 'morning_halt',
            haltLabel: '10:30复牌',
            haltPrice: r4(prevClose ?? p2.price),
            haltChgPct: 0,
            resumedFromHalt: false,
            haltMinutesToday: p2.bjtMin - 570,
          };
        }
        const lockPx = p2.price;
        const lockChg = p2.volLots === 0 ? 0 : (prevClose > 0 ? r2(((lockPx / prevClose) - 1) * 100) : (optNum(sp.chgPct) ?? 0));
        return {
          halted: true,
          pendingResume: false,
          haltType: p2.volLots === 0 ? 'full_day_halt' : 'intraday_halt',
          haltLabel: p2.volLots === 0 ? '停牌锁定' : '临停锁定',
          haltPrice: r4(lockPx),
          haltChgPct: lockChg,
          resumedFromHalt: false,
          haltMinutesToday: p2.bjtMin - p1.bjtMin,
        };
      }
    }
    // 盘中 10:35 后实时累计成交手数仍为 0 → 真全天停牌锁定
    if (bjtMin >= 635 && bjtMin <= 900 && spVol === 0 && prevClose > 0 && (spPrice == null || Math.abs(spPrice - prevClose) < 1e-6)) {
      return {
        halted: true,
        pendingResume: false,
        haltType: 'full_day_halt',
        haltLabel: '停牌锁定',
        haltPrice: r4(prevClose),
        haltChgPct: 0,
        resumedFromHalt: false,
        haltMinutesToday: null,
      };
    }
  }

  return {
    halted: false,
    pendingResume: false,
    haltType: null,
    haltLabel: null,
    haltPrice: null,
    haltChgPct: null,
    resumedFromHalt: false,
    haltMinutesToday: null,
  };
}

const BENCH_DEFS = {
  '513100': { label: '纳斯达克100', yahoo: '^NDX', em: '100.NDX', sina: '.NDX' },
  '513300': { label: '纳斯达克100', yahoo: '^NDX', em: '100.NDX', sina: '.NDX' },
  '159509': {
    label: '纳斯达克科技市值加权(NDXTMC)', yahoo: '^NDXTMC', em: '251.NDXTMC',
    sina: '.NDXT', sinaProxy: true, sinaLabel: '纳斯达克100科技行业指数(NDXT)代理',
  },
};

async function fetchSinaIndexDaily(sym) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(sym)}&___qn=3`;
  const text = await curlGet(url, {
    timeout: 15,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      Referer: 'https://finance.sina.com.cn',
    },
  });
  const i = text.indexOf('=(');
  const j = text.lastIndexOf(');');
  if (i < 0 || j <= i) throw new Error(`新浪日线无数据(${sym})`);
  let arr;
  try { arr = JSON.parse(text.slice(i + 2, j)); } catch { throw new Error(`新浪日线非 JSON(${sym})`); }
  if (!Array.isArray(arr) || !arr.length) throw new Error(`新浪日线无数据(${sym})`);
  return arr.map((x) => ({ d: x.d, v: Number(x.c) })).filter((x) => x.d && Number.isFinite(x.v) && x.v > 0);
}

function normRows(rows) {
  return (Array.isArray(rows) ? rows : [])
    .map((x) => ({ d: x.date || x.d, v: Number(x.close != null ? x.close : x.v) }))
    .filter((x) => x.d && Number.isFinite(x.v) && x.v > 0)
    .sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
}

async function fetchFxDaily() {
  let yhErr = null;
  try {
    const rows = normRows(await fetchYahooOhlc('CNY=X', '1y'));
    if (rows.length >= 5) return { rows, source: 'yahoo_cny_x' };
    yhErr = new Error(`Yahoo CNY=X 数据不足(${rows.length})`);
  } catch (e) { yhErr = e; }
  try {
    const arr = await fetchFred('DEXCHUS', 260);
    const rows = arr.map((x) => ({ d: x.date, v: x.value })).filter((x) => x.d && x.v > 0);
    if (rows.length >= 5) return { rows, source: 'fred_dexchus' };
    throw new Error(`FRED DEXCHUS 数据不足(${rows.length})`);
  } catch (e) {
    throw new Error(`${yhErr.message}；FRED 兜底失败：${e.message}`);
  }
}

async function fetchBenchmarkDaily(code) {
  const b = BENCH_DEFS[code];
  if (!b) throw new Error('未知基准');
  const errs = [];
  try {
    const rows = normRows(await fetchYahooOhlc(b.yahoo, '1y'));
    if (rows.length >= 60) return { rows, source: 'yahoo', symbol: b.yahoo, proxy: false, label: b.label };
    errs.push(`Yahoo ${b.yahoo} 数据不足(${rows.length})`);
  } catch (e) { errs.push(e.message); }
  try {
    const rows = emToYahooRows(await fetchEastmoneyKline(b.em)).map((x) => ({ d: x.date, v: x.close }));
    if (rows.length >= 60) return { rows, source: 'eastmoney', symbol: b.em, proxy: false, label: b.label };
    errs.push(`东财 ${b.em} 数据不足(${rows.length})`);
  } catch (e) { errs.push(`东财兜底失败：${e.message}`); }
  try {
    const rows = await fetchSinaIndexDaily(b.sina);
    if (rows.length >= 60) {
      return {
        rows, source: 'sina', symbol: b.sina, proxy: !!b.sinaProxy,
        label: b.sinaProxy ? b.sinaLabel : b.label,
      };
    }
    errs.push(`新浪 ${b.sina} 数据不足(${rows.length})`);
  } catch (e) { errs.push(`新浪兜底失败：${e.message}`); }
  throw new Error(errs.join('；'));
}

function idxLE(rows, date) {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].d <= date) return i;
  return -1;
}

function idxLT(rows, date) {
  for (let i = rows.length - 1; i >= 0; i--) if (rows[i].d < date) return i;
  return -1;
}

function medianNum(arr) {
  const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : Math.round(((a[mid - 1] + a[mid]) / 2) * 100) / 100;
}

function computeBeta(kline, refRows) {
  const qMap = new Map();
  for (let i = 1; i < refRows.length; i++) {
    const a = refRows[i - 1].v, b = refRows[i].v;
    if (a > 0 && b > 0) qMap.set(refRows[i].d, ((b / a) - 1) * 100);
  }
  const dates = refRows.map((x) => x.d);
  const xs = [], ys = [];
  const start = Math.max(1, kline.length - 61);
  for (let i = start; i < kline.length; i++) {
    const k0 = kline[i - 1], k1 = kline[i];
    if (!(k0.v > 0) || !(k1.v > 0)) continue;
    let usDate = null;
    for (let j = dates.length - 1; j >= 0; j--) {
      if (dates[j] < k1.d) { usDate = dates[j]; break; }
    }
    if (!usDate || !qMap.has(usDate)) continue;
    xs.push(qMap.get(usDate));
    ys.push(((k1.v / k0.v) - 1) * 100);
  }
  if (xs.length < 20) return { beta: null, rawBeta: null, sampleCount: xs.length };
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let cov = 0, variance = 0;
  for (let i = 0; i < xs.length; i++) {
    cov += (xs[i] - mx) * (ys[i] - my);
    variance += (xs[i] - mx) ** 2;
  }
  if (variance <= 1e-8) return { beta: null, rawBeta: null, sampleCount: xs.length };
  const rawBeta = cov / variance;
  const beta = Math.round(Math.min(1.6, Math.max(0.5, rawBeta)) * 100) / 100;
  return { beta, rawBeta: Math.round(rawBeta * 100) / 100, sampleCount: xs.length };
}

function percentileRank(arr, v) {
  if (!Array.isArray(arr) || !arr.length || v == null || !Number.isFinite(v)) return null;
  let le = 0;
  for (const x of arr) if (Number.isFinite(x) && x <= v) le += 1;
  return (le / arr.length) * 100;
}

function meanStd(arr) {
  const xs = (arr || []).filter((x) => x != null && Number.isFinite(x));
  if (!xs.length) return { mean: null, std: null, n: 0 };
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
  const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / xs.length;
  return { mean, std: Math.sqrt(Math.max(0, variance)), n: xs.length };
}

function wilsonInterval80(p, n) {
  if (p == null || !Number.isFinite(p) || !(n > 0)) return { low: null, high: null };
  const z = 1.2816;
  const denom = 1 + (z * z) / n;
  const center = (p + (z * z) / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
}

function pctDiff(a, b) {
  return a != null && b != null && b > 0 ? r2(((a / b) - 1) * 100) : null;
}

/**
 * 5 日杀溢价评估：动态溢价历史 + 规则化条件统计 + L2 逻辑回归（净化滚动样本外门控）
 * 预测定义：t 日动态溢价 P_t > 1.0%，且未来 5 个交易日内 max(P_t - P_{t+k}) >= 2.0pp。
 */
function buildKill5dForEtf({
  etf, kline, navs, benchRows, fxRows, benchLabel, benchProxy,
  stateMap, stateDates, dynCompleted, currentPrem, bjtDate, valuationSource: valuationSourceIn,
}) {
  const eventThresholdPp = 2.0;
  const strongThresholdPp = 3.5;
  const horizonDays = 5;
  const valuationSource = currentPrem != null ? (valuationSourceIn || 'dynamic_fv') : 'unavailable';
  const warnings = [];
  if (benchProxy) warnings.push(`基准指数使用代理口径（${benchLabel}），动态溢价历史仅作代理估算参考`);
  if (!dynCompleted.length) warnings.push('动态溢价历史不足，无法评估 5 日杀溢价');

  const stateAt = (d) => {
    if (stateMap.has(d)) return stateMap.get(d);
    for (let i = stateDates.length - 1; i >= 0; i--) {
      if (stateDates[i] <= d) return stateMap.get(stateDates[i]);
    }
    return 'unknown';
  };
  const stateCodeOf = (st) => (st === 'paused' ? 2 : st === 'limited' ? 1.5 : st === 'secondary_only' ? 1 : st === 'open' ? 0 : null);
  const stateGroupOf = (st) => (st === 'open' ? 'open' : (st === 'paused' || st === 'limited' || st === 'secondary_only') ? 'restricted' : 'unknown');
  const stateLabelOf = (st) => (st === 'paused' ? '暂停申购' : st === 'limited' ? '限制大额' : st === 'secondary_only' ? '仅场内交易' : st === 'open' ? '开放申购' : '未知');

  const kByDate = new Map((kline || []).map((k, i) => [k.d, { k, i }]));
  const series = dynCompleted.map((p) => ({ d: p.d, v: p.v }));
  if (currentPrem == null || !Number.isFinite(currentPrem)) {
    return {
      asOfDate: bjtDate,
      eventThresholdPp,
      strongThresholdPp,
      horizonDays,
      valuationSource,
      currentPremiumPct: null,
      premiumPercentile120d: null,
      premiumZ60: null,
      recent5dPremiumPath: series.slice(-5).map((p) => ({ date: p.d, val: p.v, source: 'dynamic_fv' })),
      killProb5d: {
        available: false, passedValidation: false, pointEst: null, low80: null, high80: null,
        confidence: null, reason: '当前动态溢价缺失，无法评估', thresholdPp: eventThresholdPp,
        sampleCount: 0, oosSamples: 0, brierModel: null, brierBaseline: null, ece: null, features: [],
      },
      similarHistoryStats: { sampleCount: 0, hitCount2pp: 0, hitRate2pp: null, note: '缺少当前动态溢价' },
      allHistoryStats: { sampleCount: 0, hitCount2pp: 0, hitRate2pp: null, note: '缺少当前动态溢价' },
      pathSimilarStats: { sampleCount: 0, hitCount2pp: 0, hitRate2pp: null, note: '缺少当前动态溢价' },
      backtestProb5d: {
        available: false, method: 'historical_analog_backtest_v1', pointEst: null, low80: null, high80: null,
        confidence: null, reason: '当前动态溢价缺失，无法评估', sampleCount: 0, hitCount: 0,
        rollingBacktest: { samples: 0, passedValidation: false, reason: '当前动态溢价缺失' },
      },
      pricePressureEst: { assumedDropPp: 2.5, strongDropPp: 3.5, impliedPriceChangePct: null, strongImpliedPriceChangePct: null, note: '当前动态溢价缺失' },
      drivers: [],
      lastReview5d: { available: false, reason: '当前动态溢价缺失' },
      premiumForecast5d: {
        available: false, baseDate: bjtDate, anchorPremiumPct: null, dates: [], points: [],
        sampleCount: 0, windowPp: null, stateFilter: null, method: 'analog_dynamic_premium_path_v1',
        generatedAt: new Date().toISOString(),
        note: '当前动态溢价缺失，无法生成未来 5 日溢价路径预测',
        history: { updatedAt: 0, entries: [] },
      },
      warnings,
    };
  }

  const currentSeries = series.slice();
  const last = currentSeries[currentSeries.length - 1];
  if (last && last.d === bjtDate) last.v = r2(currentPrem);
  else currentSeries.push({ d: bjtDate, v: r2(currentPrem) });
  const curIdx = currentSeries.length - 1;
  const curState = etf.sgState || stateAt(bjtDate);

  const featureAt = (arr, j) => {
    const pts = arr || currentSeries;
    if (j < 0 || j >= pts.length) return null;
    const prem = pts[j].v;
    if (prem == null || !Number.isFinite(prem)) return null;
    const d = pts[j].d;
    const w120 = pts.slice(Math.max(0, j - 119), j + 1).map((p) => p.v);
    const pct120 = percentileRank(w120, prem);
    const w60 = pts.slice(Math.max(0, j - 59), j + 1).map((p) => p.v);
    const ms60 = meanStd(w60);
    const z60 = ms60.std != null && ms60.std > 1e-6 ? r2((prem - ms60.mean) / ms60.std) : null;
    const chg5 = j >= 5 ? r2(prem - pts[j - 5].v) : null;
    let accel = null;
    if (j >= 4) {
      const d1 = prem - pts[j - 1].v;
      const prevAvg = ((pts[j - 1].v - pts[j - 2].v) + (pts[j - 2].v - pts[j - 3].v) + (pts[j - 3].v - pts[j - 4].v)) / 3;
      accel = r2(d1 - prevAvg);
    }
    const st = stateAt(d);
    const statusCode = stateCodeOf(st);
    let idxRet5 = null;
    const bi = idxLE(benchRows, d);
    if (bi >= 5 && benchRows[bi - 5].v > 0) idxRet5 = pctDiff(benchRows[bi].v, benchRows[bi - 5].v);
    let fxChg5 = null;
    const fi = idxLE(fxRows, d);
    if (fi >= 5 && fxRows[fi - 5].v > 0) fxChg5 = pctDiff(fxRows[fi].v, fxRows[fi - 5].v);
    let volRatio5 = null;
    const km = kByDate.get(d);
    if (km && km.i >= 20 && Number.isFinite(km.k.amtYi) && km.k.amtYi > 0) {
      const last5 = (kline || []).slice(km.i - 4, km.i + 1).map((k) => k.amtYi);
      const prev20 = (kline || []).slice(km.i - 20, km.i).map((k) => k.amtYi);
      if (last5.length === 5 && prev20.length === 20 && last5.every((v) => Number.isFinite(v) && v > 0) && prev20.every((v) => Number.isFinite(v) && v > 0)) {
        const a5 = last5.reduce((s, v) => s + v, 0) / 5;
        const a20 = prev20.reduce((s, v) => s + v, 0) / 20;
        volRatio5 = a20 > 0 ? r2(a5 / a20) : null;
      }
    }
    return {
      d, prem: r2(prem), pct120, z60, chg5, accel, statusCode, state: st,
      idxRet5, fxChg5, volRatio5,
    };
  };

  const rawFeatureDefs = [
    ['premiumPct', (f) => f.prem],
    ['premiumPct120d', (f) => f.pct120],
    ['premiumZ60', (f) => f.z60],
    ['premiumChg5d', (f) => f.chg5],
    ['premiumAccel', (f) => f.accel],
    ['statusCode', (f) => f.statusCode],
    ['idxRet5d', (f) => f.idxRet5],
    ['fxChg5d', (f) => f.fxChg5],
    ['volRatio5d', (f) => f.volRatio5],
  ];

  // 历史已收盘样本：特征仅用 <= t，标签用 t+1..t+5
  const history = [];
  for (let j = 0; j <= series.length - 1 - horizonDays; j++) {
    const f = featureAt(series, j);
    if (!f) continue;
    let maxDrop = null;
    let maxRise = 0;
    let futureMin = Infinity;
    let futureMax = -Infinity;
    for (let k = 1; k <= horizonDays; k++) {
      const pv = series[j + k].v;
      const drop = series[j].v - pv;
      const rise = pv - series[j].v;
      if (maxDrop == null || drop > maxDrop) maxDrop = drop;
      if (rise > maxRise) maxRise = rise;
      if (pv < futureMin) futureMin = pv;
      if (pv > futureMax) futureMax = pv;
    }
    history.push({
      ...f,
      maxDropPp: r2(Math.max(0, maxDrop)),
      maxRisePp: r2(Math.max(0, maxRise)),
      futureMinPp: r2(futureMin),
      futureMaxPp: r2(futureMax),
      endPremPp: r2(series[j + horizonDays].v),
      futurePathPp: series.slice(j + 1, j + horizonDays + 1).map((p) => r2(p.v)),
    });
  }
  const currentFeat = featureAt(currentSeries, curIdx);

  const labeled = history.filter((r) => r.prem > 1.0).map((r) => ({
    ...r,
    y: r.maxDropPp >= eventThresholdPp ? 1 : 0,
    strongY: r.maxDropPp >= strongThresholdPp ? 1 : 0,
  }));
  const posCount = labeled.filter((r) => r.y === 1).length;
  const strongCount = labeled.filter((r) => r.strongY === 1).length;

  const activeFeatures = rawFeatureDefs.filter(([key, get]) => {
    const ok = labeled.filter((r) => { const v = get(r); return v != null && Number.isFinite(v); }).length;
    return labeled.length >= 5 && ok >= Math.max(15, labeled.length * 0.7);
  });
  const activeKeys = activeFeatures.map(([k]) => k);
  const hasMissingAny = labeled.some((r) => activeFeatures.some(([, get]) => { const v = get(r); return v == null || !Number.isFinite(v); }));
  const featNames = activeKeys.concat(hasMissingAny ? ['missingAny'] : []);

  const fitStats = (rows) => {
    const stats = {};
    for (const [key, get] of activeFeatures) {
      const vals = rows.map(get).filter((v) => v != null && Number.isFinite(v));
      const ms = meanStd(vals);
      stats[key] = { mean: ms.mean == null ? 0 : ms.mean, std: ms.std == null || ms.std < 1e-6 ? 1 : ms.std };
    }
    return stats;
  };
  const vectorize = (row, stats) => {
    if (!row) return null;
    const x = [];
    let anyMissing = 0;
    for (const [key, get] of activeFeatures) {
      const v = get(row);
      const st = stats[key];
      if (v == null || !Number.isFinite(v)) { x.push(0); anyMissing = 1; } else x.push((v - st.mean) / st.std);
    }
    if (hasMissingAny) x.push(anyMissing);
    return x;
  };

  const minTrain = 60;
  const embargo = horizonDays;
  const oos = [];
  for (let i = 0; i < labeled.length; i++) {
    const train = labeled.slice(0, i - embargo);
    if (train.length < minTrain) continue;
    const trPos = train.filter((r) => r.y === 1).length;
    if (trPos < 8 || trPos >= train.length) continue;
    const stats = fitStats(train);
    const samples = train.map((r) => ({ x: vectorize(r, stats), y: r.y }));
    const w = logitFit(samples);
    const xi = vectorize(labeled[i], stats);
    if (!xi) continue;
    const p = logitPredict(w, xi);
    oos.push({
      d: labeled[i].d, p, y: labeled[i].y, baseP: trPos / train.length,
      actualMaxDropPp: labeled[i].maxDropPp,
    });
  }
  const oosN = oos.length;
  const brierModel = oosN ? oos.reduce((s, o) => s + (o.p - o.y) ** 2, 0) / oosN : null;
  const brierBaseline = oosN ? oos.reduce((s, o) => s + (o.baseP - o.y) ** 2, 0) / oosN : null;
  let ece = null;
  if (oosN) {
    const bins = Array.from({ length: 5 }, () => ({ n: 0, ps: 0, ys: 0 }));
    for (const o of oos) {
      const b = Math.min(4, Math.floor(o.p * 5));
      bins[b].n += 1; bins[b].ps += o.p; bins[b].ys += o.y;
    }
    ece = bins.reduce((s, b) => (b.n ? s + (b.n / oosN) * Math.abs(b.ps / b.n - b.ys / b.n) : s), 0);
  }
  const oosHitRate = oosN ? oos.reduce((s, o) => s + ((o.p >= 0.5 ? 1 : 0) === o.y ? 1 : 0), 0) / oosN : null;
  const oosBaseRate = oosN ? oos.reduce((s, o) => s + ((o.baseP >= 0.5 ? 1 : 0) === o.y ? 1 : 0), 0) / oosN : null;
  const passedValidation = oosN >= 20 && posCount >= 12 && brierModel != null && brierBaseline != null
    && brierModel <= brierBaseline && ece != null && ece <= 0.12;

  // 历史相似场景（当前溢价 ±1.5pp 且同类申赎状态）
  const curStateGroup = stateGroupOf(curState);
  let sim = labeled.filter((r) => Math.abs(r.prem - currentPrem) <= 1.5 && (curStateGroup === 'unknown' || stateGroupOf(r.state) === curStateGroup));
  let simUsedStateFilter = curStateGroup !== 'unknown';
  if (sim.length < 5 && curStateGroup !== 'unknown') {
    sim = labeled.filter((r) => Math.abs(r.prem - currentPrem) <= 1.5);
    simUsedStateFilter = false;
  }
  const simHits = sim.filter((r) => r.y === 1).length;
  const quantileOf = (arr, q) => {
    if (!arr.length) return null;
    const sorted = arr.slice().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)))];
  };
  const summarizeAnalogRows = (rows) => {
    const n = rows.length;
    const hits = rows.filter((r) => r.y === 1).length;
    const strongHits = rows.filter((r) => r.strongY === 1).length;
    const drops = rows.map((r) => r.maxDropPp).filter(Number.isFinite);
    const rises = rows.map((r) => r.maxRisePp).filter(Number.isFinite);
    const relDrops = rows.map((r) => (r.prem > 0 ? (r.maxDropPp / r.prem) * 100 : null)).filter(Number.isFinite);
    const relRises = rows.map((r) => (r.prem > 0 ? (r.maxRisePp / r.prem) * 100 : null)).filter(Number.isFinite);
    const ends = rows.map((r) => r.endPremPp).filter(Number.isFinite);
    const mins = rows.map((r) => r.futureMinPp).filter(Number.isFinite);
    const maxs = rows.map((r) => r.futureMaxPp).filter(Number.isFinite);
    const rate = (c) => (n >= 5 ? r2((c / n) * 100) : null);
    const targetDefs = [
      { key: 'down1pp', movePp: -1, kind: 'min', label: `下探至 ≤${r2(currentPrem - 1).toFixed(2)}%（-1pp）` },
      { key: 'down2pp', movePp: -2, kind: 'min', label: `回落至 ≤${r2(currentPrem - 2).toFixed(2)}%（-2pp）` },
      { key: 'down3pp', movePp: -3, kind: 'min', label: `回落至 ≤${r2(currentPrem - 3).toFixed(2)}%（-3pp）` },
      { key: 'up3pp', movePp: 3, kind: 'max', label: `上冲至 ≥${r2(currentPrem + 3).toFixed(2)}%（+3pp）` },
      { key: 'up5pp', movePp: 5, kind: 'max', label: `上冲至 ≥${r2(currentPrem + 5).toFixed(2)}%（+5pp）` },
    ];
    const targetMoves = targetDefs.map((t) => {
      const targetPremiumPct = r2(currentPrem + t.movePp);
      const hitCount = rows.filter((r) => (t.kind === 'min'
        ? (r.futureMinPp != null && r.futureMinPp <= targetPremiumPct + 1e-9)
        : (r.futureMaxPp != null && r.futureMaxPp >= targetPremiumPct - 1e-9))).length;
      return {
        key: t.key, label: t.label, movePp: t.movePp, targetPremiumPct,
        hitCount, hitRatePct: rate(hitCount), sampleCount: n,
      };
    });
    return {
      sampleCount: n,
      hitCount2pp: hits,
      hitRate2pp: rate(hits),
      hitCount35pp: strongHits,
      hitRate35pp: rate(strongHits),
      medianMaxDropPp: drops.length ? r2(medianNum(drops)) : null,
      p90MaxDropPp: drops.length ? r2(quantileOf(drops, 0.9)) : null,
      maxDrawdownPp: drops.length ? r2(Math.max(...drops)) : null,
      maxDrawdownPctOfPremium: relDrops.length ? r2(Math.max(...relDrops)) : null,
      medianMaxRisePp: rises.length ? r2(medianNum(rises)) : null,
      p90MaxRisePp: rises.length ? r2(quantileOf(rises, 0.9)) : null,
      maxRisePp: rises.length ? r2(Math.max(...rises)) : null,
      maxRisePctOfPremium: relRises.length ? r2(Math.max(...relRises)) : null,
      medianFutureEndPct: ends.length ? r2(medianNum(ends)) : null,
      medianFutureMinPct: mins.length ? r2(medianNum(mins)) : null,
      medianFutureMaxPct: maxs.length ? r2(medianNum(maxs)) : null,
      targetMoves,
    };
  };
  const similarHistoryStats = {
    ...summarizeAnalogRows(sim),
    premiumWindowPp: 1.5,
    stateFilter: !simUsedStateFilter ? '未限定' : curStateGroup === 'open' ? '开放申购' : '暂停/限购/仅场内',
    note: sim.length >= 5
      ? `历史动态溢价在 ${r2(currentPrem - 1.5)}%~${r2(currentPrem + 1.5)}% 且同类申赎状态的已收盘样本`
      : `历史相似样本不足（${sim.length} 条），占比不作结论`,
  };
  const allHistoryStats = {
    ...summarizeAnalogRows(labeled),
    note: `全部历史已收盘样本（动态溢价 >1% 且已有未来 5 日完整结果）`,
  };

  // 近期路径相似：当前溢价 ±2.5pp 且近 5 日溢价变动 ±1.5pp；不足 5 条时放宽为 ±3pp + 同方向
  const curChg5 = currentFeat?.chg5 ?? null;
  let pathRows = [];
  let pathFilter = 'unavailable';
  let pathWindowPp = 2.5;
  if (curChg5 != null) {
    pathRows = labeled.filter((r) => r.chg5 != null && Math.abs(r.prem - currentPrem) <= 2.5 && Math.abs(r.chg5 - curChg5) <= 1.5);
    pathFilter = 'premium±2.5pp & chg5±1.5pp';
    if (pathRows.length < 5) {
      pathWindowPp = 3.0;
      pathRows = labeled.filter((r) => r.chg5 != null && Math.abs(r.prem - currentPrem) <= 3.0 && (curChg5 >= 0 ? r.chg5 >= 0 : r.chg5 < 0));
      pathFilter = 'premium±3pp & 同向变动';
    }
  }
  const pathSimilarStats = curChg5 == null
    ? { sampleCount: 0, hitCount2pp: 0, hitRate2pp: null, recentChange5dPp: null, filter: 'unavailable', note: '当前近 5 日溢价变动缺失，无法做路径相似统计' }
    : {
      ...summarizeAnalogRows(pathRows),
      recentChange5dPp: curChg5,
      premiumWindowPp: pathWindowPp,
      filter: pathFilter,
      note: pathRows.length >= 5
        ? `历史上当前溢价在 ${r2(currentPrem - pathWindowPp)}%~${r2(currentPrem + pathWindowPp)}% 且近 5 日变动与当前（${curChg5 >= 0 ? '+' : ''}${curChg5.toFixed(2)}pp）相似的样本`
        : `路径相似样本不足（${pathRows.length} 条），占比不作结论`,
    };

  // 历史类比回测：滚动用 t 之前且已结束的样本，按「溢价±1.5pp + 同申赎状态」估概率；不足 5 条放宽 ±3pp，否则用训练基线
  const analogEmbargo = horizonDays;
  const btPreds = [];
  for (let i = 0; i < labeled.length; i++) {
    const pool = labeled.slice(0, i - analogEmbargo);
    if (pool.length < 20) continue;
    const trPos = pool.filter((r) => r.y === 1).length;
    const baseP = (trPos + 1) / (pool.length + 2);
    const tg = stateGroupOf(labeled[i].state);
    let simPool = pool.filter((r) => Math.abs(r.prem - labeled[i].prem) <= 1.5 && (tg === 'unknown' || stateGroupOf(r.state) === tg));
    let usedWin = 1.5;
    if (simPool.length < 5) {
      simPool = pool.filter((r) => Math.abs(r.prem - labeled[i].prem) <= 3.0);
      usedWin = 3.0;
    }
    let p;
    if (simPool.length >= 5) {
      const hits = simPool.filter((r) => r.y === 1).length;
      p = (hits + 1) / (simPool.length + 2);
    } else p = baseP;
    btPreds.push({
      d: labeled[i].d, p, baseP, y: labeled[i].y,
      actualMaxDropPp: labeled[i].maxDropPp, n: simPool.length, windowPp: usedWin,
    });
  }
  const btN = btPreds.length;
  const btBrier = btN ? btPreds.reduce((s, o) => s + (o.p - o.y) ** 2, 0) / btN : null;
  const btBaseBrier = btN ? btPreds.reduce((s, o) => s + (o.baseP - o.y) ** 2, 0) / btN : null;
  let btEce = null;
  if (btN) {
    const bins = Array.from({ length: 5 }, () => ({ n: 0, ps: 0, ys: 0 }));
    for (const o of btPreds) {
      const b = Math.min(4, Math.floor(o.p * 5));
      bins[b].n += 1; bins[b].ps += o.p; bins[b].ys += o.y;
    }
    btEce = bins.reduce((s, b) => (b.n ? s + (b.n / btN) * Math.abs(b.ps / b.n - b.ys / b.n) : s), 0);
  }
  const btHitRate = btN ? btPreds.reduce((s, o) => s + ((o.p >= 0.5 ? 1 : 0) === o.y ? 1 : 0), 0) / btN : null;
  const btBaseHit = btN ? btPreds.reduce((s, o) => s + ((o.baseP >= 0.5 ? 1 : 0) === o.y ? 1 : 0), 0) / btN : null;
  const btPassed = btN >= 20 && btBrier != null && btBaseBrier != null && btEce != null
    && btBrier <= btBaseBrier && btEce <= 0.12;
  let btReason = null;
  if (!btPassed) {
    if (btN < 20) btReason = `滚动回测样本不足（${btN}/20）`;
    else if (btBrier > btBaseBrier) btReason = `历史类比回测 Brier ${btBrier.toFixed(3)} 未优于基线 ${btBaseBrier.toFixed(3)}`;
    else btReason = `历史类比回测 ECE ${(btEce * 100).toFixed(1)}% 超过 12%`;
  }
  let btSim = labeled.filter((r) => Math.abs(r.prem - currentPrem) <= 1.5 && (curStateGroup === 'unknown' || stateGroupOf(r.state) === curStateGroup));
  let btWindowPp = 1.5;
  let btStateFilter = curStateGroup === 'unknown' ? '未限定' : curStateGroup === 'open' ? '开放申购' : '暂停/限购/仅场内';
  if (btSim.length < 5) {
    btSim = labeled.filter((r) => Math.abs(r.prem - currentPrem) <= 3.0);
    btWindowPp = 3.0;
    btStateFilter = '未限定';
  }
  const btHits = btSim.filter((r) => r.y === 1).length;
  const btAvailable = btSim.length >= 5 && !btStateFilter.includes('未知');
  const btPoint = btAvailable ? (btHits / btSim.length) : null;
  const btCi = btAvailable ? wilsonInterval80(btPoint, btSim.length) : { low: null, high: null };
  const backtestProb5d = {
    available: btAvailable,
    method: 'historical_analog_backtest_v1',
    thresholdPp: eventThresholdPp,
    pointEst: btPoint != null ? r2(btPoint * 100) : null,
    low80: btCi.low != null ? r2(btCi.low * 100) : null,
    high80: btCi.high != null ? r2(btCi.high * 100) : null,
    confidence: btAvailable ? (btSim.length >= 25 ? '高' : btSim.length >= 12 ? '中' : '低') : null,
    sampleCount: btSim.length,
    hitCount: btHits,
    windowPp: btWindowPp,
    stateFilter: btStateFilter,
    reason: btAvailable ? null : `历史相似样本不足（${btSim.length} 条，至少需要 5 条）`,
    note: '每个交易日只用当时之前且已结束的历史样本估计未来 5 日回落≥2pp 的比例；未通过滚动回测时仅作历史频率参考',
    rollingBacktest: {
      samples: btN,
      brier: btBrier != null ? r2(btBrier) : null,
      brierBaseline: btBaseBrier != null ? r2(btBaseBrier) : null,
      ece: btEce != null ? r2(btEce) : null,
      hitRate: btHitRate != null ? r2(btHitRate * 100) : null,
      baselineRate: btBaseHit != null ? r2(btBaseHit * 100) : null,
      passedValidation: btPassed,
      reason: btReason,
    },
  };

  let killProb5d;
  if (currentPrem <= 1.0) {
    killProb5d = {
      available: false, passedValidation, pointEst: null, low80: null, high80: null,
      confidence: null, reason: `当前溢价 ${r2(currentPrem)}% ≤ 1.0%，无溢价可杀`,
      thresholdPp: eventThresholdPp, sampleCount: labeled.length, oosSamples: oosN,
      brierModel: brierModel != null ? r2(brierModel) : null,
      brierBaseline: brierBaseline != null ? r2(brierBaseline) : null,
      ece: ece != null ? r2(ece) : null, hitRate: oosHitRate != null ? r2(oosHitRate * 100) : null,
      baselineRate: oosBaseRate != null ? r2(oosBaseRate * 100) : null, features: featNames,
    };
  } else if (!passedValidation) {
    let reason;
    if (labeled.length < minTrain + embargo) reason = `有效历史样本不足（${labeled.length} 条，至少需 ${minTrain + embargo} 条）`;
    else if (posCount < 12) reason = `历史正例不足（${posCount} 条，至少需 12 条）`;
    else if (oosN < 20) reason = `滚动样本外样本不足（${oosN}/20）`;
    else if (brierModel > brierBaseline) reason = `样本外 Brier ${brierModel.toFixed(3)} 未优于基线 ${brierBaseline.toFixed(3)}`;
    else reason = `样本外校准误差 ECE ${(ece * 100).toFixed(1)}% 超过 12% 容忍阈值`;
    killProb5d = {
      available: false, passedValidation: false, pointEst: null, low80: null, high80: null,
      confidence: null, reason, thresholdPp: eventThresholdPp,
      sampleCount: labeled.length, oosSamples: oosN,
      brierModel: brierModel != null ? r2(brierModel) : null,
      brierBaseline: brierBaseline != null ? r2(brierBaseline) : null,
      ece: ece != null ? r2(ece) : null,
      hitRate: oosHitRate != null ? r2(oosHitRate * 100) : null,
      baselineRate: oosBaseRate != null ? r2(oosBaseRate * 100) : null,
      features: featNames,
    };
  } else {
    const stats = fitStats(labeled);
    let pRaw = null;
    if (currentFeat) {
      const xi = vectorize(currentFeat, stats);
      if (xi) {
        const w = logitFit(labeled.map((r) => ({ x: vectorize(r, stats), y: r.y })));
        pRaw = logitPredict(w, xi);
      }
    }
    if (pRaw == null) {
      killProb5d = {
        available: false, passedValidation, pointEst: null, low80: null, high80: null,
        confidence: null, reason: '当前因子不完整，无法计算概率', thresholdPp: eventThresholdPp,
        sampleCount: labeled.length, oosSamples: oosN,
        brierModel: r2(brierModel), brierBaseline: r2(brierBaseline), ece: r2(ece),
        hitRate: r2(oosHitRate * 100), baselineRate: r2(oosBaseRate * 100), features: featNames,
      };
    } else {
      const pSim = sim.length >= 3 ? simHits / sim.length : null;
      const pEst = pSim != null ? 0.5 * pRaw + 0.5 * pSim : pRaw;
      const pClamped = Math.min(0.95, Math.max(0.05, pEst));
      const nEff = sim.length >= 8 ? sim.length : Math.max(10, oosN);
      const ci = wilsonInterval80(pClamped, nEff);
      const confidence = sim.length >= 25 ? '高' : sim.length >= 12 ? '中' : '低';
      killProb5d = {
        available: true, passedValidation: true,
        pointEst: r2(pClamped * 100),
        low80: ci.low != null ? r2(ci.low * 100) : null,
        high80: ci.high != null ? r2(ci.high * 100) : null,
        confidence, reason: null, thresholdPp: eventThresholdPp,
        sampleCount: labeled.length, oosSamples: oosN,
        positiveCount: posCount, strongPositiveCount: strongCount,
        brierModel: r2(brierModel), brierBaseline: r2(brierBaseline), ece: r2(ece),
        hitRate: r2(oosHitRate * 100), baselineRate: r2(oosBaseRate * 100),
        modelRawPct: r2(pRaw * 100), similarEmpiricalPct: pSim != null ? r2(pSim * 100) : null,
        similarSamples: sim.length, features: featNames,
      };
    }
  }

  const pricePressureAt = (dropPp) => {
    if (currentPrem == null || !Number.isFinite(currentPrem) || dropPp == null) return null;
    const after = currentPrem - dropPp;
    if (after < 0) return null;
    return r2((((1 + after / 100) / (1 + currentPrem / 100)) - 1) * 100);
  };
  const assumedDropPp = 2.5;
  const implied = pricePressureAt(assumedDropPp);
  const strongImplied = pricePressureAt(strongThresholdPp);
  const pricePressureEst = {
    assumedDropPp,
    strongDropPp: strongThresholdPp,
    impliedPriceChangePct: implied,
    strongImpliedPriceChangePct: strongImplied,
    note: implied != null
      ? `纯溢价收敛换算：${currentPrem.toFixed(2)}% → ${(currentPrem - assumedDropPp).toFixed(2)}%，不含底层指数与汇率涨跌`
      : `当前溢价 ${currentPrem.toFixed(2)}% 不足 ${assumedDropPp}pp，无法按该幅度换算`,
  };

  const pct120 = currentFeat?.pct120 ?? null;
  const z60 = currentFeat?.z60 ?? null;
  const chg5 = currentFeat?.chg5 ?? null;
  const idx5 = currentFeat?.idxRet5 ?? null;
  const fx5 = currentFeat?.fxChg5 ?? null;
  const drivers = [];
  if (pct120 != null) {
    if (pct120 >= 80) drivers.push({ type: 'pressure', text: `溢价处于近 120 日 ${pct120.toFixed(0)}% 高分位（当前 ${currentPrem.toFixed(2)}%），高位回吐压力偏大` });
    else if (pct120 <= 20) drivers.push({ type: 'buffer', text: `溢价处于近 120 日 ${pct120.toFixed(0)}% 低分位（当前 ${currentPrem.toFixed(2)}%），继续压缩空间相对有限` });
    else drivers.push({ type: 'info', text: `溢价处于近 120 日 ${pct120.toFixed(0)}% 分位（当前 ${currentPrem.toFixed(2)}%）` });
  }
  if (chg5 != null) {
    if (chg5 >= 1.5) drivers.push({ type: 'pressure', text: `过去 5 日溢价累计抬升 ${chg5 >= 0 ? '+' : ''}${chg5.toFixed(2)}pp，短线乖离偏大` });
    else if (chg5 <= -1.5) drivers.push({ type: 'info', text: `过去 5 日溢价已回落 ${chg5.toFixed(2)}pp，部分压力已释放` });
  }
  if (curState === 'paused' || curState === 'limited' || curState === 'secondary_only') {
    drivers.push({ type: 'buffer', text: `当前申赎状态：${stateLabelOf(curState)}，一级市场套利供给受限，短期支撑溢价但也积累回吐风险` });
  } else if (curState === 'open') {
    drivers.push({ type: 'pressure', text: '当前开放申购，一级市场套利会压制溢价' });
  }
  if (idx5 != null && Math.abs(idx5) >= 1.5) {
    drivers.push({
      type: idx5 > 0 ? 'pressure' : 'info',
      text: `基准 ${benchLabel}近 5 日 ${idx5 >= 0 ? '+' : ''}${idx5.toFixed(2)}%，${idx5 > 0 ? 'ETF 若跟涨不足可能被动压溢价' : '净值锚下修可能同步压低溢价'}`,
    });
  }
  if (fx5 != null && Math.abs(fx5) >= 0.3) {
    drivers.push({
      type: fx5 > 0 ? 'buffer' : 'pressure',
      text: `USD/CNY 近 5 日 ${fx5 >= 0 ? '+' : ''}${fx5.toFixed(2)}%（${fx5 > 0 ? '人民币走弱，公允价值抬升' : '人民币走强，公允价值下修'}）`,
    });
  }

  // 近期 5 日动态溢价路径
  const recent5dPremiumPath = currentSeries.slice(-6).map((p) => ({ date: p.d, val: r2(p.v), source: 'dynamic_fv' }));
  while (recent5dPremiumPath.length > 5) recent5dPremiumPath.shift();

  // 上次（5 个交易日前）判断复盘：优先模型滚动样本外，其次历史类比回测
  let lastReview5d = { available: false, reason: '5 个交易日前不在回测区间内' };
  if (currentSeries.length >= 6) {
    const reviewDate = currentSeries[currentSeries.length - 6].d;
    const hitModel = passedValidation ? oos.find((o) => o.d === reviewDate) : null;
    const hitBt = btPreds.find((o) => o.d === reviewDate);
    const hit = hitModel || hitBt;
    if (hit) {
      const predEvent = hit.p >= 0.5;
      lastReview5d = {
        available: true,
        date: reviewDate,
        source: hitModel ? 'model_logit' : 'backtest_analog',
        predictedProbPct: r2(hit.p * 100),
        predictedEvent: predEvent,
        thresholdPp: eventThresholdPp,
        actualMaxDropPp: hit.actualMaxDropPp,
        actualEvent: hit.y === 1,
        hit: (predEvent ? 1 : 0) === hit.y,
        note: (predEvent ? 1 : 0) === hit.y ? '方向判断命中' : '方向判断未命中',
      };
    }
  }

  const futureDates = nextCnTradingDates(bjtDate, horizonDays);
  const forecastRows = btSim.filter((r) => Array.isArray(r.futurePathPp) && r.futurePathPp.length >= horizonDays
    && r.futurePathPp.slice(0, horizonDays).every((v) => v != null && Number.isFinite(Number(v))));
  let premiumForecast5d;
  if (!forecastRows.length) {
    premiumForecast5d = {
      available: false, baseDate: bjtDate, anchorPremiumPct: r2(currentPrem), dates: futureDates, points: [],
      sampleCount: 0, windowPp: btWindowPp, stateFilter: btStateFilter, method: 'analog_dynamic_premium_path_v1',
      generatedAt: new Date().toISOString(),
      note: '历史相似样本不足，无法生成未来 5 日溢价路径预测',
      history: { updatedAt: 0, entries: [] },
    };
  } else {
    const points = futureDates.map((d, k) => {
      const vals = forecastRows.map((r) => currentPrem + (Number(r.futurePathPp[k]) - Number(r.prem)));
      return {
        date: d,
        q10: r2(quantileOf(vals, 0.1)),
        q50: r2(quantileOf(vals, 0.5)),
        q90: r2(quantileOf(vals, 0.9)),
        chgPp: null,
        cumChgPp: null,
      };
    });
    let prevQ50 = currentPrem;
    for (const p of points) {
      if (p.q50 != null) {
        p.chgPp = r2(p.q50 - prevQ50);
        p.cumChgPp = r2(p.q50 - currentPrem);
        prevQ50 = p.q50;
      }
    }
    premiumForecast5d = {
      available: true, baseDate: bjtDate, anchorPremiumPct: r2(currentPrem), dates: futureDates, points,
      sampleCount: forecastRows.length, windowPp: btWindowPp, stateFilter: btStateFilter,
      method: 'analog_dynamic_premium_path_v1',
      generatedAt: new Date().toISOString(),
      note: `历史相似样本 ${forecastRows.length} 条（当前溢价 ±${btWindowPp}pp · ${btStateFilter}）未来 5 日动态溢价路径分位数（样本路径按锚点差值平移至当前溢价）`,
      history: { updatedAt: 0, entries: [] },
    };
  }

  return {
    asOfDate: bjtDate,
    eventThresholdPp,
    strongThresholdPp,
    horizonDays,
    valuationSource,
    currentPremiumPct: r2(currentPrem),
    premiumPercentile120d: pct120 != null ? r2(pct120) : null,
    premiumZ60: z60,
    recentChange5dPp: curChg5,
    recent5dPremiumPath,
    currentState: { state: curState, label: stateLabelOf(curState) },
    killProb5d,
    backtestProb5d,
    similarHistoryStats,
    allHistoryStats,
    pathSimilarStats,
    pricePressureEst,
    drivers: drivers.slice(0, 4),
    lastReview5d,
    premiumForecast5d,
    warnings,
  };
}

function readPremiumForecastArchive() {
  try {
    const row = db.kvGet(PREMIUM_ARCHIVE_KEY);
    const v = row && row.value;
    if (v && Array.isArray(v.entries)) return v;
  } catch { /* ignore */ }
  return { entries: [], updatedAt: 0 };
}

function buildPremiumArchiveEntry(items) {
  let entry = null;
  for (const it of items) {
    const pf = it && it.kill5d && it.kill5d.premiumForecast5d;
    if (!pf || !pf.baseDate) continue;
    if (!entry) {
      entry = {
        baseDate: String(pf.baseDate),
        generatedAt: pf.generatedAt || new Date().toISOString(),
        dates: Array.isArray(pf.dates) ? pf.dates.slice(0, 5) : [],
        series: {},
      };
    }
    if (!pf.available || !Array.isArray(pf.points) || !pf.points.some((p) => p && p.q50 != null)) continue;
    const anchorPrem = pf.anchorPremiumPct != null && Number.isFinite(Number(pf.anchorPremiumPct))
      ? r2(Number(pf.anchorPremiumPct)) : null;
    const points = (Array.isArray(pf.points) ? pf.points : []).slice(0, 5).map((p, i) => ({
      date: String((p && p.date) || (pf.dates && pf.dates[i]) || ''),
      q10: p && p.q10 != null && Number.isFinite(Number(p.q10)) ? r2(Number(p.q10)) : null,
      q50: p && p.q50 != null && Number.isFinite(Number(p.q50)) ? r2(Number(p.q50)) : null,
      q90: p && p.q90 != null && Number.isFinite(Number(p.q90)) ? r2(Number(p.q90)) : null,
      chgPp: p && p.chgPp != null && Number.isFinite(Number(p.chgPp)) ? r2(Number(p.chgPp)) : null,
      actual: null,
    })).filter((p) => p.date);
    if (!points.some((p) => p.q50 != null)) continue;
    entry.series[it.code] = {
      name: it.shortName || it.code,
      shortName: it.shortName || it.code,
      anchor: { date: entry.baseDate, premium: anchorPrem },
      points,
    };
  }
  return entry && Object.keys(entry.series).length ? entry : null;
}

function mergePremiumForecastArchive(items, write) {
  const now = Date.now();
  const stored = readPremiumForecastArchive();
  const map = new Map();
  for (const e of (Array.isArray(stored.entries) ? stored.entries : [])) {
    if (e && e.baseDate) map.set(String(e.baseDate), e);
  }
  if (write) {
    const cur = buildPremiumArchiveEntry(items);
    if (cur) map.set(cur.baseDate, cur);
  }
  const actualMaps = {};
  for (const it of items) {
    const m = new Map();
    for (const p of (it.dynPremHist || [])) {
      if (p && p.d && Number.isFinite(Number(p.v))) m.set(String(p.d), r2(Number(p.v)));
    }
    const k = it.kill5d || {};
    for (const p of (k.recent5dPremiumPath || [])) {
      if (p && p.date && Number.isFinite(Number(p.val))) m.set(String(p.date), r2(Number(p.val)));
    }
    if (k.asOfDate && k.currentPremiumPct != null && Number.isFinite(Number(k.currentPremiumPct))) {
      m.set(String(k.asOfDate), r2(Number(k.currentPremiumPct)));
    }
    actualMaps[it.code] = m;
  }
  let entries = [...map.values()].map((e) => {
    const seriesOut = {};
    const src = e.series && typeof e.series === 'object' ? e.series : {};
    for (const code of Object.keys(src)) {
      const s = src[code] || {};
      const m = actualMaps[code];
      const points = (Array.isArray(s.points) ? s.points : []).map((p) => {
        const date = String((p && p.date) || '');
        let actual = null;
        if (m && date && m.has(date)) actual = m.get(date);
        else if (p && p.actual != null && Number.isFinite(Number(p.actual))) actual = r2(Number(p.actual));
        return {
          date,
          q10: p && p.q10 != null && Number.isFinite(Number(p.q10)) ? r2(Number(p.q10)) : null,
          q50: p && p.q50 != null && Number.isFinite(Number(p.q50)) ? r2(Number(p.q50)) : null,
          q90: p && p.q90 != null && Number.isFinite(Number(p.q90)) ? r2(Number(p.q90)) : null,
          chgPp: p && p.chgPp != null && Number.isFinite(Number(p.chgPp)) ? r2(Number(p.chgPp)) : null,
          actual,
        };
      }).filter((p) => p.date);
      seriesOut[code] = {
        name: s.name || code,
        shortName: s.shortName || s.name || code,
        anchor: s.anchor || null,
        points,
      };
    }
    return {
      baseDate: String(e.baseDate),
      generatedAt: e.generatedAt || null,
      dates: Array.isArray(e.dates) ? e.dates.slice(0, 5) : [],
      series: seriesOut,
    };
  });
  entries.sort((a, b) => a.baseDate.localeCompare(b.baseDate));
  if (entries.length) {
    const latest = entries[entries.length - 1].baseDate;
    const latestMs = Date.parse(`${latest}T00:00:00Z`);
    if (Number.isFinite(latestMs)) {
      const cutoff = new Date(latestMs - PREMIUM_ARCHIVE_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      entries = entries.filter((e) => e.baseDate >= cutoff);
    }
  }
  if (entries.length > PREMIUM_ARCHIVE_MAX_ENTRIES) entries = entries.slice(entries.length - PREMIUM_ARCHIVE_MAX_ENTRIES);
  if (write) {
    try {
      const prevJson = JSON.stringify(stored.entries || []);
      const nextJson = JSON.stringify(entries);
      if (prevJson !== nextJson || !stored.updatedAt) db.kvSet(PREMIUM_ARCHIVE_KEY, { entries, updatedAt: now });
    } catch { /* ignore */ }
  }
  return { updatedAt: now, entries };
}

function attachPremiumForecastHistory(items) {
  if (!Array.isArray(items) || !items.length) return;
  try {
    const hist = mergePremiumForecastArchive(items, true);
    for (const it of items) {
      if (it && it.kill5d && it.kill5d.premiumForecast5d) it.kill5d.premiumForecast5d.history = hist;
    }
  } catch (e) {
    try {
      const stored = readPremiumForecastArchive();
      const hist = { updatedAt: Number(stored.updatedAt) || 0, entries: stored.entries || [] };
      for (const it of items) {
        if (it && it.kill5d && it.kill5d.premiumForecast5d) it.kill5d.premiumForecast5d.history = hist;
      }
    } catch { /* ignore */ }
  }
}

function buildAnalytics({ etfs, perEtf, qqqHist, nqFut, fxRes, benchRes, bjtDate, bjtMin }) {
  const qqqRows = normRows(qqqHist.map((x) => ({ d: x.d, v: x.v })));
  const fxRows = normRows(fxRes?.rows || []);
  const fxLast = fxRows.length ? fxRows[fxRows.length - 1] : null;
  const fxPrev = fxRows.length >= 2 ? fxRows[fxRows.length - 2] : null;
  const fxChg1d = fxLast && fxPrev ? r2(((fxLast.v / fxPrev.v) - 1) * 100) : null;
  const topWarnings = [];
  if (fxRes?.error) topWarnings.push(`汇率数据未获取：${fxRes.error}`);
  const qqqDate = qqqRows.length ? qqqRows[qqqRows.length - 1].d : null;
  const qqq1d = qqqRows.length >= 2 && qqqRows[qqqRows.length - 2].v > 0
    ? r2(((qqqRows[qqqRows.length - 1].v / qqqRows[qqqRows.length - 2].v) - 1) * 100) : null;

  const items = etfs.map((etf) => {
    const pe = perEtf.find((x) => x.meta.code === etf.code) || { kline: [], navs: [] };
    const kline = pe.kline || [];
    const navs = (pe.navs || []).filter((n) => n && n.d && Number.isFinite(n.nav) && n.nav > 0);
    const bench = benchRes?.[etf.code] || null;
    const benchRows = normRows(bench?.rows || []);
    const benchLabel = bench?.label || BENCH_DEFS[etf.code]?.label || etf.benchmark;
    const benchProxy = !!bench?.proxy;
    const benchLast = benchRows.length ? benchRows[benchRows.length - 1] : null;
    const benchPrev = benchRows.length >= 2 ? benchRows[benchRows.length - 2] : null;
    const benchChg1d = benchLast && benchPrev ? r2(((benchLast.v / benchPrev.v) - 1) * 100) : null;

    const fairWarnings = [];
    let fair = { available: false, reason: '数据不足' };
    const navRec = etf.nav != null && etf.navDate ? { v: etf.nav, d: etf.navDate } : null;
    if (!navRec) {
      fair = { available: false, reason: '官方净值未获取，无法计算动态公允价值' };
    } else if (!benchRows.length) {
      fair = { available: false, reason: `基准指数数据未获取（${benchLabel}${bench?.error ? '：' + bench.error : ''}）` };
    } else if (!fxRows.length) {
      fair = { available: false, reason: 'USD/CNY 汇率数据未获取，无法计算动态公允价值' };
    } else {
      const bIdxA = idxLE(benchRows, navRec.d);
      const bIdxB = idxLT(benchRows, navRec.d);
      const fIdxA = idxLE(fxRows, navRec.d);
      if (bIdxA < 0 || fIdxA < 0 || !benchLast || !fxLast) {
        fair = { available: false, reason: '净值日期前缺少基准指数或汇率收盘，无法对齐' };
      } else {
        const calc = (bIdx) => {
          if (bIdx < 0) return null;
          const factor = (benchLast.v / benchRows[bIdx].v) * (fxLast.v / fxRows[fIdxA].v);
          return navRec.v * factor;
        };
        const fairA = calc(bIdxA);
        const fairB = calc(bIdxB);
        const lowNav = Math.min(fairA, fairB != null ? fairB : fairA);
        const highNav = Math.max(fairA, fairB != null ? fairB : fairA);
        const premOf = (fv) => (etf.price != null && fv > 0 ? r2(((etf.price / fv) - 1) * 100) : null);
        const dynPrem = premOf(fairA);
        const iopvDiffPp = etf.premiumPct != null && dynPrem != null ? r2(etf.premiumPct - dynPrem) : null;
        const divergence = iopvDiffPp != null && Math.abs(iopvDiffPp) > 5;
        fairWarnings.push('动态公允价值为模型估算（官方净值 × 基准指数变化 × 汇率变化），非官方净值');
        if (benchProxy) fairWarnings.push(`基准指数 ${BENCH_DEFS[etf.code].label} 直连数据未获取，当前使用${benchLabel}：结果仅作代理参考`);
        if (divergence) fairWarnings.push(`实时 IOPV 溢价与动态溢价相差 ${Math.abs(iopvDiffPp).toFixed(2)}pp，存在口径分歧`);
        fair = {
          available: dynPrem != null,
          reason: dynPrem != null ? null : 'ETF 现价缺失',
          fairNav: r4(fairA),
          fairNavLow: r4(lowNav),
          fairNavHigh: r4(highNav),
          dynamicPremiumPct: dynPrem,
          dynamicPremiumLowPct: premOf(highNav),
          dynamicPremiumHighPct: premOf(lowNav),
          navDate: navRec.d,
          navValue: r4(navRec.v),
          benchmarkLabel: benchLabel,
          benchmarkSource: bench?.source || null,
          benchmarkProxy: benchProxy,
          benchmarkDate: benchLast.d,
          benchmarkChangePct: benchRows[bIdxA].v > 0 ? r2(((benchLast.v / benchRows[bIdxA].v) - 1) * 100) : null,
          fxSource: fxRes?.source || null,
          fxDate: fxLast.d,
          fxValue: r4(fxLast.v),
          fxChangePct: fxRows[fIdxA].v > 0 ? r2(((fxLast.v / fxRows[fIdxA].v) - 1) * 100) : null,
          iopvDiffPp,
          divergence,
          warnings: fairWarnings,
        };
      }
    }

    // 动态溢价历史回填（仅模型估算，避免前视：使用早于 K 线日的官方净值与数据）
    // 训练/标签只用已收盘 K 线；当日盘中未收盘 K 线不计入历史标签。
    const dynCompleted = [];
    if (benchRows.length && fxRows.length && navs.length) {
      const navSorted = navs.slice().sort((a, b) => (a.d < b.d ? -1 : 1));
      const tail = kline.slice(-250);
      for (const k of tail) {
        if (!k.d || !(k.v > 0)) continue;
        if (k.d === bjtDate && bjtMin < 900) continue;
        let navPick = null;
        for (let i = navSorted.length - 1; i >= 0; i--) {
          if (navSorted[i].d < k.d) { navPick = navSorted[i]; break; }
        }
        if (!navPick) continue;
        const bi = idxLE(benchRows, navPick.d);
        const fi = idxLE(fxRows, navPick.d);
        const bk = idxLE(benchRows, k.d);
        const fx = idxLE(fxRows, k.d);
        if (bi < 0 || fi < 0 || bk < 0 || fx < 0) continue;
        const factor = (benchRows[bk].v / benchRows[bi].v) * (fxRows[fx].v / fxRows[fi].v);
        const fv = navPick.nav * factor;
        if (fv > 0) dynCompleted.push({ d: k.d, v: r2(((k.v / fv) - 1) * 100) });
      }
    }
    const dynPremHist = dynCompleted.slice(-120);

    const curPrem = etf.premiumPct != null ? etf.premiumPct : (fair.available ? fair.dynamicPremiumPct : null);
    const curBasis = etf.premiumPct != null ? 'iopv' : (fair.available && fair.dynamicPremiumPct != null ? 'dynamic_model' : null);
    const stateMap = new Map((etf.navHist || []).map((n) => [n.d, n.sgState]));
    const stateDates = Array.from(stateMap.keys()).sort();
    const killPrem = fair.available && fair.dynamicPremiumPct != null ? fair.dynamicPremiumPct : curPrem;
    const killValuationSource = fair.available && fair.dynamicPremiumPct != null
      ? 'dynamic_fv'
      : (etf.premiumPct != null ? 'iopv_snapshot' : 'unavailable');
    const kill5d = buildKill5dForEtf({
      etf, kline, navs, benchRows, fxRows, benchLabel, benchProxy,
      stateMap, stateDates, dynCompleted, currentPrem: killPrem,
      bjtDate, valuationSource: killValuationSource,
    });
    if (killValuationSource === 'iopv_snapshot') {
      kill5d.warnings.push('动态公允价值不可用，当前溢价改用 IOPV 口径；历史模型样本为动态溢价口径，结论仅作参考');
    }
    kill5d.dataUnavailable = kline.length === 0;

    // P1-3 传导模型时间对齐（独立新模型，不改旧实时预判）
    const useBenchUnderlying = benchChg1d != null;
    const underlyingChgPct = useBenchUnderlying ? benchChg1d : qqq1d;
    const underlyingSource = useBenchUnderlying ? `benchmark:${bench?.source || 'unknown'}` : 'QQQ';
    let underlyingLabel = useBenchUnderlying ? benchLabel : '纳斯达克100(QQQ)';
    const transWarnings = [];
    if (etf.code === '159509' && !useBenchUnderlying) {
      transWarnings.push('纳指科技基准指数缺失，暂用 QQQ 代理，结果不代表 159509 真实基准');
    }
    if (benchProxy) transWarnings.push(`基准指数使用代理（${benchLabel}），传导预期仅作参考`);
    const betaRef = benchRows.length ? benchRows : qqqRows;
    const betaRes = computeBeta(kline, betaRef);
    if (betaRes.beta == null) transWarnings.push(`滚动 beta 样本不足（${betaRes.sampleCount}/20），不计算对齐预期`);
    if (fxChg1d == null) transWarnings.push('USD/CNY 日变动缺失，不计算对齐预期');
    if (underlyingChgPct == null) transWarnings.push('底层基准隔夜涨跌缺失，不计算对齐预期');
    const alignedExpectedPct = betaRes.beta != null && underlyingChgPct != null && fxChg1d != null
      ? r2((((1 + (betaRes.beta * underlyingChgPct) / 100) * (1 + fxChg1d / 100)) - 1) * 100)
      : null;
    const futOverlap = !!(nqFut && qqqDate && nqFut.date && nqFut.date <= qqqDate);
    if (futOverlap) transWarnings.push('NQ 期货与隔夜 QQQ 时间窗可能重叠，两段不得直接相减或相加');
    const transmission = {
      modelVersion: 'transmission-v2',
      overnight: { usDate: qqqDate, qqqChgPct: qqq1d, underlyingLabel, underlyingSource, underlyingChgPct },
      futures: nqFut ? { date: nqFut.date, price: nqFut.price, chgPct: nqFut.chgPct, overlapsOvernight: futOverlap } : null,
      fx: fxLast ? { date: fxLast.d, value: r4(fxLast.v), chg1dPct: fxChg1d, source: fxRes?.source || null } : null,
      beta: betaRes.beta,
      rawBeta: betaRes.rawBeta,
      betaSource: 'rolling_60d_cov',
      betaSampleCount: betaRes.sampleCount,
      betaReference: benchRows.length ? benchLabel : 'QQQ',
      alignedExpectedPct,
      warnings: transWarnings,
    };

    // P1-5 每日收益归因：1+r_price = (1+r_nav) × (1+prem_end)/(1+prem_start)
    let attribution = { available: false, reason: '官方净值与日 K 未对齐，无法归因' };
    const doneK = kline.slice();
    if (doneK.length && doneK[doneK.length - 1].d === bjtDate && bjtMin < 900) doneK.pop();
    const navMapFull = new Map(navs.map((n) => [n.d, n.nav]));
    for (let i = doneK.length - 1; i >= 1; i--) {
      const k2 = doneK[i], k1 = doneK[i - 1];
      const n1 = navMapFull.get(k1.d), n2 = navMapFull.get(k2.d);
      if (!(k1.v > 0) || !(k2.v > 0) || !(n1 > 0) || !(n2 > 0)) continue;
      const priceChgPct = r2(((k2.v / k1.v) - 1) * 100);
      const navChgPct = r2(((n2 / n1) - 1) * 100);
      const premStartPct = r2(((k1.v / n1) - 1) * 100);
      const premEndPct = r2(((k2.v / n2) - 1) * 100);
      const premiumEffectPct = r2((((1 + premEndPct / 100) / (1 + premStartPct / 100)) - 1) * 100);
      const explained = (((1 + navChgPct / 100) * (1 + premiumEffectPct / 100)) - 1) * 100;
      const residualPct = r2(priceChgPct - explained);
      let benchChg = null, fxChg = null, unexplainedNavPct = null;
      if (benchRows.length && fxRows.length) {
        const b1 = idxLE(benchRows, k1.d), b2 = idxLE(benchRows, k2.d);
        const f1 = idxLE(fxRows, k1.d), f2 = idxLE(fxRows, k2.d);
        if (b1 >= 0 && b2 >= 0 && f1 >= 0 && f2 >= 0) {
          benchChg = r2(((benchRows[b2].v / benchRows[b1].v) - 1) * 100);
          fxChg = r2(((fxRows[f2].v / fxRows[f1].v) - 1) * 100);
          const modeledNav = (((1 + benchChg / 100) * (1 + fxChg / 100)) - 1) * 100;
          unexplainedNavPct = r2(navChgPct - modeledNav);
        }
      }
      attribution = {
        available: true,
        date: k2.d,
        priceChgPct,
        navChgPct,
        premStartPct,
        premEndPct,
        premiumEffectPct,
        residualPct,
        benchChgPct: benchChg,
        fxChgPct: fxChg,
        unexplainedNavPct,
        note: '1+r_price = (1+r_nav) × (1+prem_end)/(1+prem_start)；溢价影响按官方净值事后口径',
      };
      break;
    }

    return {
      code: etf.code,
      shortName: etf.shortName,
      fair,
      dynPremHist,
      dynPremHistMeta: {
        mode: 'model_estimate',
        label: '动态溢价（模型估算）',
        note: '使用早于 K 线日的官方净值 × 基准指数与汇率变化估算，仅作参考，非官方净值',
      },
      kill5d,
      transmission,
      attribution,
      pcfQuota: { available: false, note: '官方 PCF 申赎额度无稳定免费结构化源，额度未获取' },
    };
  });

  attachPremiumForecastHistory(items);

  return {
    modelVersion: 'analytics-v2',
    fx: {
      source: fxRes?.source || null,
      date: fxLast?.d || null,
      value: fxLast ? r4(fxLast.v) : null,
      chg1dPct: fxChg1d,
    },
    warnings: topWarnings,
    items,
  };
}

function bucketPremium(p) {
  if (p == null || !Number.isFinite(p)) return '未知';
  if (p >= 30) return '≥30%';
  if (p >= 20) return '20~30%';
  if (p >= 10) return '10~20%';
  if (p >= 0) return '0~10%';
  return '<0%';
}
function bucketMomentum(m) {
  if (m == null || !Number.isFinite(m)) return '未知';
  if (m > 2) return '涨>+2%';
  if (m < -2) return '跌<-2%';
  return '震荡±2%';
}
function bucketAmt(r) {
  if (r == null || !Number.isFinite(r)) return '未知';
  if (r >= 1.2) return '放量≥1.2×';
  if (r <= 0.8) return '缩量≤0.8×';
  return '正常0.8~1.2×';
}
function bucketOvernight(q) {
  if (q == null || !Number.isFinite(q)) return '未知';
  if (q > 0.3) return '涨>+0.3%';
  if (q < -0.3) return '跌<-0.3%';
  return '震荡±0.3%';
}
function bucketFx(f) {
  if (f == null || !Number.isFinite(f)) return '未知';
  if (f > 0.1) return 'USDCNY升>0.1%';
  if (f < -0.1) return 'USDCNY降<-0.1%';
  return '平稳±0.1%';
}

function summarizeDeltas(arr) {
  const a = arr.filter(Number.isFinite).slice().sort((x, y) => x - y);
  if (!a.length) return { n: 0, meanPp: null, medianPp: null, downRate: null };
  const mean = a.reduce((s, v) => s + v, 0) / a.length;
  const mid = a.length >> 1;
  const median = a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
  const down = a.filter((v) => v < 0).length;
  return {
    n: a.length,
    meanPp: Math.round(mean * 100) / 100,
    medianPp: Math.round(median * 100) / 100,
    downRate: Math.round((down / a.length) * 1000) / 1000,
  };
}

function logitFit(samples) {
  // samples: [{x:[...], y:0|1}]，特征已标准化；返回权重（含截距）
  const dim = samples[0].x.length;
  const w = new Array(dim + 1).fill(0);
  const lr = 0.3;
  const l2 = 0.02;
  for (let iter = 0; iter < 300; iter++) {
    const grad = new Array(dim + 1).fill(0);
    for (const s of samples) {
      let z = w[0];
      for (let j = 0; j < dim; j++) z += w[j + 1] * s.x[j];
      const p = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
      const e = p - s.y;
      grad[0] += e;
      for (let j = 0; j < dim; j++) grad[j + 1] += e * s.x[j];
    }
    w[0] -= (lr * grad[0]) / samples.length;
    for (let j = 1; j <= dim; j++) w[j] -= lr * (grad[j] / samples.length + l2 * w[j]);
  }
  return w;
}

function logitPredict(w, x) {
  let z = w[0];
  for (let j = 0; j < x.length; j++) z += w[j + 1] * x[j];
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

function standardizeFit(rows) {
  const dim = rows[0].x.length;
  const mean = new Array(dim).fill(0);
  const std = new Array(dim).fill(0);
  for (const r of rows) for (let j = 0; j < dim; j++) mean[j] += r.x[j];
  for (let j = 0; j < dim; j++) mean[j] /= rows.length;
  for (const r of rows) for (let j = 0; j < dim; j++) std[j] += (r.x[j] - mean[j]) ** 2;
  for (let j = 0; j < dim; j++) std[j] = Math.sqrt(std[j] / rows.length) || 1;
  return { mean, std };
}

function buildResearch({ etfs, perEtf, qqqHist, fxRes, fcSnaps, bjtDate, bjtMin }) {
  const qqqRows = normRows(qqqHist.map((x) => ({ d: x.d, v: x.v })));
  const fxRows = normRows(fxRes?.rows || []);
  const fxChgByDate = new Map();
  for (let i = 1; i < fxRows.length; i++) {
    if (fxRows[i - 1].v > 0) fxChgByDate.set(fxRows[i].d, ((fxRows[i].v / fxRows[i - 1].v) - 1) * 100);
  }
  const qqqChgByDate = new Map();
  for (let i = 1; i < qqqRows.length; i++) {
    if (qqqRows[i - 1].v > 0) qqqChgByDate.set(qqqRows[i].d, ((qqqRows[i].v / qqqRows[i - 1].v) - 1) * 100);
  }
  const qDates = qqqRows.map((x) => x.d);
  const fxDates = fxRows.map((x) => x.d);
  const prevMapVal = (dates, rowsValMap, d) => {
    let hit = null;
    for (let i = dates.length - 1; i >= 0; i--) {
      if (dates[i] < d) { hit = dates[i]; break; }
    }
    return hit != null ? rowsValMap.get(hit) : null;
  };

  const condItems = etfs.map((etf) => {
    const pe = perEtf.find((x) => x.meta.code === etf.code) || { kline: [], navs: [] };
    const kline = pe.kline || [];
    const premHist = etf.premHist || [];
    const kByDate = new Map(kline.map((k) => [k.d, k]));
    const stateByDate = new Map((etf.navHist || []).map((n) => [n.d, n.sgState]));
    const rows = [];
    for (let i = 0; i < premHist.length; i++) {
      const id = premHist[i].d;
      const k = kByDate.get(id) || kline[i];
      if (!k) continue;
      const iKline = kline.findIndex((x) => x.d === id);
      const mom5 = iKline >= 5 && kline[iKline - 5].v > 0 ? ((k.v / kline[iKline - 5].v) - 1) * 100 : null;
      let amtRatio = null;
      if (Number.isFinite(k.amtYi) && k.amtYi > 0 && iKline >= 20) {
        const prev20 = kline.slice(iKline - 20, iKline).map((x) => x.amtYi).filter((v) => Number.isFinite(v) && v > 0);
        if (prev20.length >= 10) {
          const avg = prev20.reduce((s, v) => s + v, 0) / prev20.length;
          amtRatio = avg > 0 ? k.amtYi / avg : null;
        }
      }
      const st = stateByDate.get(premHist[i].navDate) || stateByDate.get(id) || 'unknown';
      const qq = prevMapVal(qDates, qqqChgByDate, id);
      const fx = prevMapVal(fxDates, fxChgByDate, id);
      const fwd = {};
      for (const h of [1, 5, 20]) {
        fwd[h] = i + h < premHist.length ? premHist[i + h].v - premHist[i].v : null;
      }
      rows.push({
        d: id,
        prem: premHist[i].v,
        premBucket: bucketPremium(premHist[i].v),
        state: st,
        stateLabel: st === 'paused' ? '暂停申购' : st === 'secondary_only' ? '仅场内' : st === 'limited' ? '限制大额' : st === 'open' ? '开放申购' : '未知',
        mom5,
        momBucket: bucketMomentum(mom5),
        amtRatio,
        amtBucket: bucketAmt(amtRatio),
        qqqPrev: qq != null ? r2(qq) : null,
        qqqBucket: bucketOvernight(qq),
        fxPrev: fx != null ? r2(fx) : null,
        fxBucket: bucketFx(fx),
        fwd,
      });
    }

    const dims = [
      { key: 'premium', label: '溢价区间', bucketOf: (r) => r.premBucket },
      { key: 'state', label: '申赎状态', bucketOf: (r) => r.stateLabel },
      { key: 'momentum', label: '5日动量', bucketOf: (r) => r.momBucket },
      { key: 'turnover', label: '成交额放大', bucketOf: (r) => r.amtBucket },
      { key: 'overnight', label: '前晚美股(QQQ)', bucketOf: (r) => r.qqqBucket },
      { key: 'fx', label: '汇率(USD/CNY)', bucketOf: (r) => r.fxBucket },
    ];
    const condStats = dims.map((dim) => {
      const groups = new Map();
      for (const r of rows) {
        const key = dim.bucketOf(r);
        if (!groups.has(key)) groups.set(key, { key, count: 0, horizons: { 1: [], 5: [], 20: [] } });
        const g = groups.get(key);
        g.count += 1;
        for (const h of [1, 5, 20]) if (r.fwd[h] != null) g.horizons[h].push(r.fwd[h]);
      }
      return {
        key: dim.key,
        label: dim.label,
        groups: [...groups.values()].map((g) => ({
          key: g.key,
          count: g.count,
          h1: summarizeDeltas(g.horizons[1]),
          h5: summarizeDeltas(g.horizons[5]),
          h20: summarizeDeltas(g.horizons[20]),
        })),
      };
    });

    // 逻辑回归：预测未来 5 日溢价收缩 ≥2pp；只纳入覆盖率 ≥80% 的因子，滚动样本外检验，未通过不输出概率
    const featureDefs = [
      { key: 'premiumPct', label: '溢价率', get: (r) => r.prem },
      { key: 'sgNotOpen', label: '非开放申购', get: (r) => (r.state === 'paused' || r.state === 'secondary_only' || r.state === 'limited' ? 1 : 0) },
      { key: 'mom5Pct', label: '5日动量', get: (r) => r.mom5 },
      { key: 'amtRatio', label: '成交额放大', get: (r) => r.amtRatio },
      { key: 'qqqPrevPct', label: '前晚QQQ', get: (r) => r.qqqPrev },
      { key: 'fxPrevPct', label: '汇率变动', get: (r) => r.fxPrev },
    ];
    const baseRows = rows.filter((r) => r.fwd[5] != null);
    const selectedFeatures = featureDefs.filter((f) => {
      const ok = baseRows.filter((r) => { const v = f.get(r); return v != null && Number.isFinite(v); }).length;
      return baseRows.length > 0 && ok / baseRows.length >= 0.8;
    });
    const labeled = [];
    for (const r of baseRows) {
      const x = selectedFeatures.map((f) => f.get(r));
      if (x.length < 2 || x.some((v) => v == null || !Number.isFinite(v))) continue;
      labeled.push({ d: r.d, x, y: r.fwd[5] <= -2 ? 1 : 0 });
    }
    const minTrain = 60;
    const oosPreds = [];
    if (labeled.length >= minTrain + 5) {
      for (let i = minTrain; i < labeled.length; i++) {
        const train = labeled.slice(0, i);
        const pos = train.filter((t) => t.y === 1).length;
        if (pos === 0 || pos === train.length) continue;
        const { mean, std } = standardizeFit(train);
        const samples = train.map((t) => ({ x: t.x.map((v, j) => (v - mean[j]) / std[j]), y: t.y }));
        const w = logitFit(samples);
        const xt = labeled[i].x.map((v, j) => (v - mean[j]) / std[j]);
        const p = logitPredict(w, xt);
        oosPreds.push({ d: labeled[i].d, p, y: labeled[i].y });
      }
    }
    const oosN = oosPreds.length;
    const oosAcc = oosN ? oosPreds.filter((o) => (o.p >= 0.5 ? 1 : 0) === o.y).length / oosN : null;
    const baseRate = labeled.length ? labeled.reduce((s, t) => s + t.y, 0) / labeled.length : null;
    const baselineAcc = baseRate == null ? null : Math.max(baseRate, 1 - baseRate);
    const passed = oosN >= 20 && oosAcc != null && baselineAcc != null && oosAcc > baselineAcc + 0.05;
    let model;
    if (!passed) {
      let reason;
      if (labeled.length < minTrain + 5) reason = `有效样本不足（${labeled.length} 条，至少需 ${minTrain + 5} 条；因子覆盖率不足会剔除样本）`;
      else if (oosN < 20) reason = `滚动样本外样本不足（${oosN}/20）`;
      else reason = `样本外检验未通过（准确率 ${(oosAcc * 100).toFixed(1)}% 未超过基线 ${(baselineAcc * 100).toFixed(1)}% + 5pp）`;
      model = {
        available: false,
        passed: false,
        reason,
        label: '未来 5 日溢价收缩 ≥2pp 概率',
        features: selectedFeatures.map((f) => f.key),
        sampleCount: labeled.length,
        oosSamples: oosN,
        oosAccuracy: oosAcc != null ? r2(oosAcc * 100) : null,
        baselineAccuracy: baselineAcc != null ? r2(baselineAcc * 100) : null,
        note: '未通过滚动样本外检验前不输出概率数字',
      };
    } else {
      const { mean, std } = standardizeFit(labeled);
      const samples = labeled.map((t) => ({ x: t.x.map((v, j) => (v - mean[j]) / (std[j] || 1)), y: t.y }));
      const w = logitFit(samples);
      const last = rows[rows.length - 1];
      const xNowRaw = last ? selectedFeatures.map((f) => f.get(last)) : null;
      const xNowOk = xNowRaw && xNowRaw.length >= 2 && xNowRaw.every((v) => v != null && Number.isFinite(v));
      model = {
        available: true,
        passed: true,
        label: '未来 5 日溢价收缩 ≥2pp 概率',
        features: selectedFeatures.map((f) => f.key),
        sampleCount: labeled.length,
        oosSamples: oosN,
        oosAccuracy: r2(oosAcc * 100),
        baselineAccuracy: r2(baselineAcc * 100),
        probabilityPct: xNowOk ? r2(logitPredict(w, xNowRaw.map((v, j) => (v - mean[j]) / (std[j] || 1))) * 100) : null,
        note: '逻辑回归，仅纳入覆盖率≥80%的因子，滚动样本外训练（至少 60 条训练 + ≥20 条样本外且超过基线 5pp 才展示概率）',
      };
    }

    return {
      code: etf.code,
      shortName: etf.shortName,
      rowsCount: rows.length,
      latestFactors: rows.length ? {
        d: rows[rows.length - 1].d,
        premiumPct: r2(rows[rows.length - 1].prem),
        stateLabel: rows[rows.length - 1].stateLabel,
        mom5Pct: r2(rows[rows.length - 1].mom5),
        amtRatio: r2(rows[rows.length - 1].amtRatio),
        qqqPrevPct: rows[rows.length - 1].qqqPrev,
        fxPrevPct: rows[rows.length - 1].fxPrev,
      } : null,
      condStats,
      model,
    };
  });

  // P2-2 滚动回测：基于 etf-forecast-snapshots-v1（pre 与盘中最新快照）
  const btDates = Object.keys(fcSnaps || {}).filter((d) => !(d === bjtDate && bjtMin < 900)).sort();
  const bt = {
    snapshotDays: btDates.length,
    threshold: 20,
    open: { samples: 0, dirHits: 0, rangeSamples: 0, rangeHits: 0, maeSum: 0, maeN: 0, baseMaeSum: 0, baseMaeN: 0, baseDirHits: 0, baseDirN: 0 },
    realtime: { samples: 0, dirHits: 0, rangeSamples: 0, rangeHits: 0, maeSum: 0, maeN: 0, baseMaeSum: 0, baseMaeN: 0 },
  };
  for (const date of btDates) {
    const day = fcSnaps[date] || {};
    const preSnap = day.pre;
    let liveSnap = null;
    for (const s of ['late', 'pm', 'mid', 'open', 'pre', 'night']) {
      const sn = day[s];
      if (sn && sn.live && sn.live.phase !== 'post' && Array.isArray(sn.live.items)) { liveSnap = sn; break; }
    }
    const snapQqq = preSnap?.qqq1dPct ?? day.late?.qqq1dPct ?? null;
    for (const etf of etfs) {
      const pe = perEtf.find((x) => x.meta.code === etf.code);
      const hist = pe?.kline || [];
      const idx = hist.findIndex((k) => k.d === date);
      if (idx < 1) continue;
      const cur = hist[idx], prev = hist[idx - 1];
      if (!(prev.v > 0)) continue;
      const actualOpen = r2(((cur.open / prev.v) - 1) * 100);
      const actualClose = r2(((cur.v / prev.v) - 1) * 100);
      const preItem = preSnap?.items?.find((x) => x.code === etf.code && x.adjEstPct != null);
      if (preItem) {
        const o = bt.open;
        o.samples += 1;
        const dirHit = snapDirHitFn(preItem.adjEstPct, actualOpen);
        if (dirHit) o.dirHits += 1;
        if (preItem.estLowPct != null && preItem.estHighPct != null) {
          o.rangeSamples += 1;
          if (actualOpen >= preItem.estLowPct - 0.005 && actualOpen <= preItem.estHighPct + 0.005) o.rangeHits += 1;
        }
        o.maeSum += Math.abs(actualOpen - preItem.adjEstPct); o.maeN += 1;
        if (snapQqq != null) {
          o.baseMaeSum += Math.abs(actualOpen - snapQqq); o.baseMaeN += 1;
          if (snapQqq >= 0.3 ? actualOpen > 0 : snapQqq <= -0.3 ? actualOpen < 0 : Math.abs(actualOpen) <= 1.0) o.baseDirHits += 1;
          o.baseDirN += 1;
        }
      }
      if (liveSnap) {
        const item = liveSnap.live.items.find((x) => x.code === etf.code && x.adjLivePct != null);
        if (item) {
          const r = bt.realtime;
          r.samples += 1;
          if (snapDirHitFn(item.adjLivePct, actualClose)) r.dirHits += 1;
          if (item.liveLowPct != null && item.liveHighPct != null) {
            const lo = Math.min(item.liveLowPct, item.liveHighPct);
            const hi = Math.max(item.liveLowPct, item.liveHighPct);
            r.rangeSamples += 1;
            if (actualClose >= lo - 0.005 && actualClose <= hi + 0.005) r.rangeHits += 1;
          }
          r.maeSum += Math.abs(actualClose - item.adjLivePct); r.maeN += 1;
          const closePred = preItem?.adjClosePct;
          if (closePred != null) {
            r.baseMaeSum += Math.abs(actualClose - closePred); r.baseMaeN += 1;
          }
        }
      }
    }
  }
  const openMae = bt.open.maeN ? bt.open.maeSum / bt.open.maeN : null;
  const openBaseMae = bt.open.baseMaeN ? bt.open.baseMaeSum / bt.open.baseMaeN : null;
  const rtMae = bt.realtime.maeN ? bt.realtime.maeSum / bt.realtime.maeN : null;
  const rtBaseMae = bt.realtime.baseMaeN ? bt.realtime.baseMaeSum / bt.realtime.baseMaeN : null;
  const backtest = {
    snapshotSampleDays: bt.snapshotDays,
    threshold: bt.threshold,
    sufficient: bt.snapshotDays >= bt.threshold,
    note: bt.snapshotDays >= bt.threshold ? '样本满足 ≥20 个交易日' : `样本不足（${bt.snapshotDays}/20 个交易日），仅供参考`,
    open: {
      samples: bt.open.samples,
      dirHitCount: bt.open.dirHits,
      dirAccuracyPct: bt.open.samples ? r2((bt.open.dirHits / bt.open.samples) * 100) : null,
      rangeSamples: bt.open.rangeSamples,
      rangeHitCount: bt.open.rangeHits,
      rangeHitRatePct: bt.open.rangeSamples ? r2((bt.open.rangeHits / bt.open.rangeSamples) * 100) : null,
      maePp: openMae != null ? r2(openMae) : null,
      baselineMaePp: openBaseMae != null ? r2(openBaseMae) : null,
      maeImprovementPp: openMae != null && openBaseMae != null ? r2(openBaseMae - openMae) : null,
      baselineDirAccuracyPct: bt.open.baseDirN ? r2((bt.open.baseDirHits / bt.open.baseDirN) * 100) : null,
    },
    realtime: {
      samples: bt.realtime.samples,
      dirHitCount: bt.realtime.dirHits,
      dirAccuracyPct: bt.realtime.samples ? r2((bt.realtime.dirHits / bt.realtime.samples) * 100) : null,
      rangeSamples: bt.realtime.rangeSamples,
      rangeHitCount: bt.realtime.rangeHits,
      rangeHitRatePct: bt.realtime.rangeSamples ? r2((bt.realtime.rangeHits / bt.realtime.rangeSamples) * 100) : null,
      maePp: rtMae != null ? r2(rtMae) : null,
      baselineMaePp: rtBaseMae != null ? r2(rtBaseMae) : null,
      maeImprovementPp: rtMae != null && rtBaseMae != null ? r2(rtBaseMae - rtMae) : null,
    },
  };

  // 杀溢价信号触发后的历史表现：官方净值事后溢价单日下降 ≥2pp 或 高溢价(≥30%) 样本
  const killSignals = etfs.map((etf) => {
    const ph = etf.premHist || [];
    const pe = perEtf.find((x) => x.meta.code === etf.code);
    const hist = pe?.kline || [];
    const hByDate = new Map(hist.map((k) => [k.d, k]));
    const events = [];
    for (let i = 5; i < ph.length - 5; i++) {
      const delta1 = ph[i].v - ph[i - 1].v;
      const curK = hByDate.get(ph[i].d);
      const fwdK = hByDate.get(ph[i + 5].d);
      if (!curK || !fwdK || !(curK.v > 0)) continue;
      const fwdPrice = ((fwdK.v / curK.v) - 1) * 100;
      const fwdPrem = ph[i + 5].v - ph[i].v;
      if (delta1 <= -2) events.push({ type: 'drop2pp', d: ph[i].d, fwdPricePct: fwdPrice, fwdPremDeltaPp: fwdPrem });
      if (ph[i].v >= 30) events.push({ type: 'high30', d: ph[i].d, fwdPricePct: fwdPrice, fwdPremDeltaPp: fwdPrem });
    }
    const summarizeEvents = (type) => {
      const ev = events.filter((e) => e.type === type);
      const px = ev.map((e) => e.fwdPricePct);
      const pr = ev.map((e) => e.fwdPremDeltaPp);
      return {
        type,
        sampleCount: ev.length,
        avgNext5dPricePct: px.length ? r2(px.reduce((s, v) => s + v, 0) / px.length) : null,
        downRateNext5d: px.length ? r2((px.filter((v) => v < 0).length / px.length) * 100) : null,
        avgNext5dPremDeltaPp: pr.length ? r2(pr.reduce((s, v) => s + v, 0) / pr.length) : null,
      };
    };
    return {
      code: etf.code,
      shortName: etf.shortName,
      note: '基于官方净值事后溢价与历史收盘价，样本不足时仅供参考',
      drop2pp: summarizeEvents('drop2pp'),
      high30: summarizeEvents('high30'),
    };
  });
  backtest.killSignals = killSignals;

  // P2-3 替代 ETF 对比与切换成本
  const compareRows = etfs.map((etf) => {
    const prem = etf.premiumPct != null ? etf.premiumPct : null;
    return {
      code: etf.code,
      shortName: etf.shortName,
      benchmark: etf.benchmark,
      premiumPct: prem,
      navPremiumPct: etf.navPremiumPct ?? null,
      premiumSource: prem != null ? 'iopv' : (etf.navPremiumPct != null ? 'nav_fallback' : 'none'),
      turnoverYi: etf.turnoverYi ?? null,
      turnoverRate: etf.turnoverRate ?? null,
      amtMultiple: etf.amtMultiple ?? null,
      sgState: etf.sgState,
      sgLabel: etf.sgLabel,
      feePct: null,
      feeNote: '费率未获取（无官方结构化源）',
    };
  });
  const SWITCH_ASSUME = { commissionRoundTripPct: 0.04, slippageRoundTripPct: 0.06 };
  const switchCostPct = r2(SWITCH_ASSUME.commissionRoundTripPct + SWITCH_ASSUME.slippageRoundTripPct);
  const samePairs = [['513100', '513300']];
  const switchEstimates = samePairs.map(([a, b]) => {
    const ra = compareRows.find((x) => x.code === a);
    const rb = compareRows.find((x) => x.code === b);
    const pa = ra?.premiumPct != null ? ra.premiumPct : ra?.navPremiumPct;
    const pb = rb?.premiumPct != null ? rb.premiumPct : rb?.navPremiumPct;
    if (pa == null || pb == null) {
      return { from: a, to: b, sameUnderlying: true, estimateAvailable: false, reason: '溢价数据缺失，无法估算' };
    }
    const high = pa >= pb ? a : b;
    const low = high === a ? b : a;
    const gapPp = r2(Math.abs(pa - pb));
    return {
      from: high,
      to: low,
      sameUnderlying: true,
      highPremiumPct: r2(Math.max(pa, pb)),
      lowPremiumPct: r2(Math.min(pa, pb)),
      premiumGapPp: gapPp,
      assumedCostPct: switchCostPct,
      netAdvantagePp: r2(gapPp - switchCostPct),
      breakevenGapPp: switchCostPct,
      estimateAvailable: true,
      assumptions: {
        commissionRoundTripPct: SWITCH_ASSUME.commissionRoundTripPct,
        slippageRoundTripPct: SWITCH_ASSUME.slippageRoundTripPct,
        note: '费率与盘口未获取，佣金/滑点为保守假设；仅溢价差可覆盖成本时切换才有理论优势，不构成交易建议',
      },
    };
  });
  const crossBenchmark = {
    pair: ['513100', '159509'],
    sameUnderlying: false,
    note: '159509 跟踪纳指科技市值加权，与 513100/513300 的纳斯达克100基准不同，不可直接按溢价差切换',
  };

  return {
    modelVersion: 'research-v1',
    generatedAt: new Date().toISOString(),
    conditional: { note: '基于官方净值事后溢价的未来 1/5/20 日变化分布（Δ 溢价，单位 pp）', items: condItems },
    backtest,
    compare: {
      rows: compareRows,
      switchCost: { assumptions: SWITCH_ASSUME, roundTripPct: switchCostPct, estimates: switchEstimates, crossBenchmark },
    },
  };
}

function snapDirHitFn(adjEst, actual) {
  if (adjEst == null || actual == null) return null;
  if (Math.abs(adjEst) < 0.05) return Math.abs(actual) <= 0.5;
  return adjEst >= 0 ? actual > 0 : actual < 0;
}

/**
 * V2 价格预测核心纯函数（无 DB 副作用，便于离线单测与线上复用）：
 * - 叠加 QQQ 夜盘/盘后/盘前价格 + NQ00Y（小型纳指当月连续，美股 16:00 ET 收盘锚点消除结算基差）
 * - 60 日实测收缩 Beta + USD/CNY 汇率联动 + 60 日动态溢价 Z-Score 与日内 OU 均值回归
 * - 盘中 p^0.85 实价锚定 + sqrt(1-p) 波动锥区间收敛
 * - 停牌 ETF（H1-H4）预测结果直接短路锁定为停牌价/停牌涨跌幅，复牌自动解锁
 */
function computeForecastV2Model({
  etfs,
  analytics,
  qqqDate,
  qqqLatest,
  qqq1dPct,
  qqqExtended,
  nq00y,
  haltMap = {},
  preAnchorDeltaPct = null,
  preAnchorDamped = false,
  lockPreAnchor = false,
  windowLabel,
  phase,
  phaseLabel,
  progress,
  spotAnchored,
}) {
  // 当 push2his 日 K 滞后于实时正股收盘（如 SQLite 兜底停在 T-2，而 105.QQQ / usr_qqq 已收出 T-1 正股收盘）时，V2 自动采用最新美股常规收盘基准
  const liveUsDate = qqqExtended?.usTradeDate || null;
  const useLiveRegBase = !!(liveUsDate && (!qqqDate || liveUsDate > qqqDate) && Number.isFinite(qqqExtended?.regChgPct));
  const effQqqDate = useLiveRegBase ? liveUsDate : qqqDate;
  const effQqqLatest = useLiveRegBase && Number.isFinite(qqqExtended?.regPrice) ? qqqExtended.regPrice : qqqLatest;
  const rReg = useLiveRegBase
    ? qqqExtended.regChgPct
    : (Number.isFinite(qqq1dPct) ? qqq1dPct : (Number.isFinite(qqqExtended?.regChgPct) ? qqqExtended.regChgPct : 0));
  const qExtOk = !!(qqqExtended && qqqExtended.available && qqqExtended.session !== 'regular' && Number.isFinite(qqqExtended.extDeltaPct));
  const nqDeltaRaw = (nq00y && nq00y.available)
    ? (Number.isFinite(nq00y.postUsCloseDeltaPct)
      ? nq00y.postUsCloseDeltaPct
      : (nq00y.isRolledCmeSession && Number.isFinite(nq00y.chgPct) ? r2(nq00y.chgPct) : null))
    : null;
  const nqOk = Number.isFinite(nqDeltaRaw);

  // 以双源最新活跃时刻为参考计算相对滞后，既避免周末误杀周五夜盘，又防止周一早盘混用上周五陈旧夜盘
  const refSec = Math.max(nq00y?.quoteAt || 0, qqqExtended?.extTs || 0);
  const lagSec = (qExtOk && qqqExtended.extTs > 0 && refSec > 0) ? Math.max(0, refSec - qqqExtended.extTs) : 0;
  const alphaFresh = !qExtOk ? 0 : (lagSec > 7200 ? 0 : Math.exp(-lagSec / 2700));
  const alphaLiq = !qExtOk ? 0 : (
    qqqExtended.extVolume != null && qqqExtended.extVolume > 0
      ? Math.min(1, Math.sqrt(Math.max(1000, qqqExtended.extVolume) / 50000))
      : 0.65
  );

  let wQqq = 0;
  let wNq = 0;
  let fusedPostDeltaPct = 0;
  let spikeClipped = false;
  if (qExtOk && alphaFresh > 0.02 && nqOk) {
    let qAdj = qqqExtended.extDeltaPct;
    wQqq = r2(0.55 * alphaFresh * alphaLiq);
    const diff = qAdj - nqDeltaRaw;
    if (Math.abs(diff) > 0.8 && (qqqExtended.extVolume == null || qqqExtended.extVolume < 100000)) {
      qAdj = nqDeltaRaw + Math.sign(diff) * 0.8;
      wQqq = Math.min(wQqq, 0.25);
      spikeClipped = true;
    }
    wNq = r2(1 - wQqq);
    fusedPostDeltaPct = r2(wQqq * qAdj + wNq * nqDeltaRaw);
  } else if (nqOk) {
    wQqq = 0;
    wNq = 1;
    fusedPostDeltaPct = r2(nqDeltaRaw);
  } else if (qExtOk) {
    wQqq = 1;
    wNq = 0;
    fusedPostDeltaPct = r2(qqqExtended.extDeltaPct);
  }

  const fusedRawPostDeltaPct = r2(fusedPostDeltaPct);
  const isMinorCounterDelta = (delta) => Number.isFinite(delta)
    && Math.abs(rReg) >= V2_CALIB.counterNoiseRegMin
    && Math.abs(delta) > 0.005
    && Math.abs(delta) <= V2_CALIB.counterNoiseDeltaMax
    && Math.sign(delta) !== Math.sign(rReg)
    && wQqq === 0;
  const fusedEffDeltaPct = isMinorCounterDelta(fusedRawPostDeltaPct)
    ? r2(fusedRawPostDeltaPct * V2_CALIB.counterNoiseMult)
    : fusedRawPostDeltaPct;
  const preLockedDeltaPct = (lockPreAnchor && Number.isFinite(preAnchorDeltaPct))
    ? (preAnchorDamped
      ? r2(preAnchorDeltaPct)
      : (isMinorCounterDelta(preAnchorDeltaPct) ? r2(preAnchorDeltaPct * V2_CALIB.counterNoiseMult) : r2(preAnchorDeltaPct)))
    : fusedEffDeltaPct;
  const driverPrePct = r2(rReg + preLockedDeltaPct);
  const intradayDeltaPct = r2(fusedEffDeltaPct - preLockedDeltaPct);
  const fxChg1dPct = Number.isFinite(analytics?.fx?.chg1dPct) ? analytics.fx.chg1dPct : 0;

  const anByCode = new Map(((analytics && analytics.items) || []).map((x) => [x.code, x]));
  const haltedCodes = [];
  const pendingResumeCodes = [];

  const items = etfs.map((e) => {
    const an = anByCode.get(e.code) || {};
    const halt = haltMap[e.code] || { halted: false, pendingResume: false };
    if (halt.halted) haltedCodes.push(e.code);
    else if (halt.pendingResume) pendingResumeCodes.push(e.code);

    const isTech = e.code === '159509';
    const priorBeta = isTech ? 1.18 : 1.0;
    const hasMeasBeta = (an?.transmission?.betaSampleCount || 0) >= 20 && Number.isFinite(an?.transmission?.rawBeta);
    // 场内日线回归受跨市场节假日/临停影响存在衰减偏差（attenuation bias），以结构性净值 Beta 为主锚做稳健收缩
    const clampedMeas = hasMeasBeta
      ? Math.min(isTech ? 1.42 : 1.16, Math.max(isTech ? 1.05 : 0.90, an.transmission.rawBeta))
      : priorBeta;
    const beta = r2(0.75 * priorBeta + 0.25 * clampedMeas);

    const effPrem = e.premiumPct != null
      ? e.premiumPct
      : (Number.isFinite(an?.fair?.dynamicPremiumPct) ? an.fair.dynamicPremiumPct : e.navPremiumPct);
    const prem = effPrem ?? 0;
    const zRaw = Number.isFinite(an?.kill5d?.premiumZ60) ? an.kill5d.premiumZ60 : ((prem - 5) / 6);
    const zPrem = r2(Math.min(3.0, Math.max(-2.5, zRaw)));
    const zPos = Math.max(0, zPrem);

    const isPaused = e.sgState === 'paused' || /暂停|封闭/.test(e.sgzt || '');
    const isLimited = e.sgState === 'limited';
    const rawEst = r2(beta * driverPrePct + 0.85 * fxChg1dPct);
    const sigma20 = v2Sigma20(e.hist, isTech);

    // 双因子溢价弹性与日内 OU 回吐：结构性绝对溢价底仓（防负 Z60 下把 17%/33% 高溢价误判为零溢价）+ 60 日相对分位周期调节
    const structBoost = prem >= 25 ? 0.72 : prem >= 10 ? 0.50 : prem >= 3 ? 0.22 : 0.15;
    const zAdj = Math.min(0.40, Math.max(-0.22, 0.20 * zPrem));
    const premBoost = r2(Math.min(1.05, Math.max(0.15, structBoost + zAdj)) + (isPaused ? 0.30 : isLimited ? 0.12 : 0));
    const bounceBoost = (e.chgPct != null && e.chgPct <= -2.0 && driverPrePct > 0.2)
      ? Math.min(0.75, Math.abs(e.chgPct) * 0.2)
      : 0;

    let shEstLow;
    let shEstHigh;
    let shCloseLow;
    let shCloseHigh;
    let action = '中性跟踪';
    let note = '溢价温和，叠加夜盘与 NQ00Y 双擎信号后全天贴近公允净值运行。';
    let trendFadeMult = 1;

    if (driverPrePct >= 0.5) {
      const lowPremAdj = (prem >= 10 ? 0.18 : -0.08) + Math.max(-0.08, Math.min(0.18, 0.08 * zPrem));
      shEstLow = r2(rawEst + bounceBoost * 0.5 + lowPremAdj);
      shEstHigh = r2(Math.max(shEstLow + 0.25, rawEst + bounceBoost + premBoost));
      const baseFade = prem >= 25 ? 0.85 : prem >= 10 ? 0.52 : 0.15;
      trendFadeMult = (driverPrePct >= V2_CALIB.trendFadeDriverMin && zPrem < V2_CALIB.trendFadeZMax)
        ? ((isPaused || isLimited) ? V2_CALIB.trendFadePausedMult : V2_CALIB.trendFadeNormalMult)
        : 1;
      const ouFade = r2(Math.min(V2_CALIB.ouFadeMax, Math.max(V2_CALIB.ouFadeMin, (baseFade + 0.18 * zPrem) * trendFadeMult)));
      shCloseLow = r2(Math.max(rawEst * 0.58, shEstLow - ouFade));
      shCloseHigh = r2(Math.max(shCloseLow + 0.38, shEstHigh - ouFade * 0.85));
      if (prem >= 10 || zPos >= 1.0) {
        const zHint = zPrem <= -0.5 ? '近期分位已有所回落，回吐压力较峰值温和' : '盘中受 OU 均值回归约束易较开盘回落';
        action = '双擎高开 · 防溢价回吐';
        note = `全口径海外驱动(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)+β(${beta})推升开盘，当前溢价(${prem.toFixed(1)}%, Z=${zPrem})仍处高位，${zHint}。`;
      } else {
        action = '双擎共振高开 · 顺势持有';
        note = `溢价合理(${prem.toFixed(1)}%)，隔夜 QQQ + 夜盘 + NQ00Y 共振走强将充分传导至收盘。`;
      }
    } else if (driverPrePct <= -0.5) {
      const downPremAmp = Math.min(1.10, Math.max(0.22, structBoost + Math.max(-0.15, 0.22 * zPrem) + (isPaused ? 0.25 : 0)));
      shEstHigh = r2(rawEst + 0.08);
      shEstLow = r2(rawEst - (prem >= 8 || zPos >= 0.8 ? downPremAmp : 0.25));
      const ouSupport = Math.min(0.65, Math.max(0.20, (prem >= 10 ? 0.42 : 0.22) - 0.10 * zPrem));
      shCloseLow = r2(shEstLow + ouSupport * 0.45);
      shCloseHigh = r2(Math.max(shCloseLow + 0.32, shEstHigh + ouSupport * 0.85));
      if (prem >= 10 || zPos >= 1.0) {
        action = '警惕双杀 · 严禁盲接';
        note = `全口径海外驱动(${driverPrePct}%)走弱叠加 ${prem.toFixed(1)}% 高溢价，易触发「净值跌+杀溢价」双杀。`;
      } else {
        action = '低开寻底 · 观察夜盘企稳';
        note = `溢价包袱较轻(${prem.toFixed(1)}%)，关注盘中 NQ00Y 与 QQQ 夜盘止跌后的左侧承接。`;
      }
    } else {
      const ouDrift = r2(prem >= 15 ? Math.min(-0.08, -0.10 - 0.08 * zPrem) : -0.12 * zPos);
      shEstLow = r2(rawEst - 0.3);
      shEstHigh = r2(rawEst + 0.3);
      shCloseLow = r2(rawEst + ouDrift - 0.42);
      shCloseHigh = r2(rawEst + ouDrift + 0.38);
      action = prem >= 10 ? '高溢价震荡 · 防阴跌杀溢价' : '窄幅震荡 · 观望';
      note = `隔夜与夜盘双擎净变动温和(${driverPrePct >= 0 ? '+' : ''}${driverPrePct}%)，预计窄幅震荡。`;
    }

    // 开盘/收盘区间按近 20 日实测波动率设最小对称半宽（不移动中枢，仅校准区间覆盖率）
    const minOpenHalf = Math.min(V2_CALIB.openHalfMax, Math.max(V2_CALIB.openHalfMin, V2_CALIB.openHalfSigmaCoef * sigma20));
    const openHalfNow = Math.max(0, (shEstHigh - shEstLow) / 2);
    if (openHalfNow > 0 && openHalfNow < minOpenHalf) {
      const cOpen = (shEstLow + shEstHigh) / 2;
      shEstLow = r2(cOpen - minOpenHalf);
      shEstHigh = r2(cOpen + minOpenHalf);
    }
    const minCloseHalf = Math.min(V2_CALIB.closeHalfMax, Math.max(V2_CALIB.closeHalfMin, V2_CALIB.closeHalfSigmaCoef * sigma20));
    const closeHalfNow = Math.max(0, (shCloseHigh - shCloseLow) / 2);
    if (closeHalfNow > 0 && closeHalfNow < minCloseHalf) {
      const cClose = (shCloseLow + shCloseHigh) / 2;
      shCloseLow = r2(cClose - minCloseHalf);
      shCloseHigh = r2(cClose + minCloseHalf);
    }

    const shadowEstPct = r2((shEstLow + shEstHigh) / 2);
    const shadowClosePct = r2((shCloseLow + shCloseHigh) / 2);

    let estLow = shEstLow;
    let estHigh = shEstHigh;
    let adjEst = shadowEstPct;
    let closeLow = shCloseLow;
    let closeHigh = shCloseHigh;
    let adjClose = shadowClosePct;

    const isPendingResume = !!(!halt.halted && halt.pendingResume);
    if (halt.halted) {
      const lockPct = Number.isFinite(halt.haltChgPct) ? r2(halt.haltChgPct) : 0;
      const pxTxt = halt.haltPrice != null ? `¥${Number(halt.haltPrice).toFixed(3)}` : '停牌价';
      if (halt.haltType !== 'intraday_halt') {
        estLow = lockPct;
        estHigh = lockPct;
        adjEst = lockPct;
      }
      closeLow = lockPct;
      closeHigh = lockPct;
      adjClose = lockPct;
      action = `${halt.haltLabel || '停牌锁定'} · 暂停交易`;
      note = `检测到标的处于持续停牌状态（价格恒定不变且零成交），V2 预测结果直接锁定为停牌结果 ${pxTxt}（${lockPct >= 0 ? '+' : ''}${lockPct.toFixed(2)}%）；若复牌理论中枢参考 ${shadowClosePct >= 0 ? '+' : ''}${shadowClosePct.toFixed(2)}%。`;
    } else if (isPendingResume) {
      note = `09:30–10:30 例行高溢价临停（待 10:30 复牌开盘），${note}`;
    }

    const estOpenPremPct = r2(prem + (adjEst - rawEst));
    const estClosePremPct = r2(prem + (adjClose - rawEst));

    return {
      code: e.code,
      shortName: e.shortName,
      beta,
      premiumPct: effPrem,
      premiumZ60: zPrem,
      halted: !!halt.halted,
      pendingResume: isPendingResume,
      haltType: halt.haltType || null,
      haltLabel: halt.haltLabel || null,
      haltPrice: halt.haltPrice ?? null,
      haltChgPct: halt.haltChgPct ?? null,
      resumedFromHalt: !!halt.resumedFromHalt,
      haltMinutesToday: halt.haltMinutesToday ?? null,
      rawEstPct: rawEst,
      estLowPct: estLow,
      estHighPct: estHigh,
      adjEstPct: adjEst,
      estOpenPremPct,
      closeLowPct: closeLow,
      closeHighPct: closeHigh,
      adjClosePct: adjClose,
      estClosePremPct,
      shadowEstPct,
      shadowClosePct,
      sigma20Pct: r2(sigma20),
      trendFadeMult,
      action,
      note,
    };
  });

  const liveItems = items.map((it) => {
    const etfObj = etfs.find((x) => x.code === it.code) || {};
    const halt = haltMap[it.code] || { halted: false, pendingResume: false };
    const isPendingResume = !!(!halt.halted && halt.pendingResume);
    const vr = etfObj.volRatio ?? 1.0;
    const prem = it.premiumPct ?? 0;
    const zPrem = it.premiumZ60 ?? 0;

    const phiVol = Math.min(1.1, Math.max(0.65, 0.65 + 0.28 * Math.min(1.6, vr)));
    const etaPrem = (prem >= 12 || zPrem >= 1.0) ? (intradayDeltaPct >= 0 ? 0.72 : 1.22) : 1.0;
    const intradayAdj = r2(intradayDeltaPct * it.beta * phiVol * etaPrem);
    const targetMid = r2(it.shadowClosePct + intradayAdj);
    const halfW0 = Math.max(0.24, (it.closeHighPct - it.closeLowPct) / 2 || Math.abs(it.shadowClosePct - it.rawEstPct) * 0.5 || 0.35);
    const rawSpotChg = Number.isFinite(etfObj.chgPct) ? etfObj.chgPct : null;
    // 早盘 09:30–10:30 例行临停尚未开盘时，深交所 f2=昨收 会给出 chgPct=0.00% 伪现价，严禁当作盘中真实成交价锚定
    const spotChg = isPendingResume ? null : rawSpotChg;
    // 对早盘临停后已复牌的标的（如 10:30 复牌损失 60 分钟），按该标的真实有效剩余交易时长（180 分钟）计算日内波动锥进度
    const rawElapsedMin = Math.max(0, Math.min(240, progress * 240));
    const hMin = (it.resumedFromHalt && Number.isFinite(it.haltMinutesToday) && it.haltMinutesToday >= 25)
      ? Math.min(120, Math.max(0, it.haltMinutesToday))
      : 0;
    const itemProgress = hMin > 0
      ? Math.max(0, Math.min(1, (rawElapsedMin - hMin) / Math.max(60, 240 - hMin)))
      : progress;

    let shLiveLow;
    let shLiveHigh;
    let anchor;
    if (!isPendingResume && spotChg != null && (spotAnchored || phase === 'post')) {
      if (phase === 'post') {
        shLiveLow = r2(spotChg);
        shLiveHigh = r2(spotChg);
        anchor = 'close';
      } else {
        const wSpot = Math.pow(Math.max(0, Math.min(1, itemProgress)), 0.85);
        const mid = wSpot * spotChg + (1 - wSpot) * targetMid;
        const coneHalf = halfW0 * Math.sqrt(Math.max(0.04, 1 - itemProgress));
        shLiveLow = r2(mid - coneHalf);
        shLiveHigh = r2(mid + coneHalf);
        anchor = 'spot';
      }
    } else {
      shLiveLow = r2(targetMid - halfW0);
      shLiveHigh = r2(targetMid + halfW0);
      anchor = isPendingResume ? 'pending_resume' : 'dual_engine';
    }
    const shadowLivePct = r2((shLiveLow + shLiveHigh) / 2);

    if (halt.halted) {
      const lockPct = Number.isFinite(halt.haltChgPct) ? r2(halt.haltChgPct) : 0;
      return {
        code: it.code,
        shortName: it.shortName,
        halted: true,
        pendingResume: false,
        haltType: halt.haltType || null,
        haltLabel: halt.haltLabel || '停牌锁定',
        haltPrice: halt.haltPrice ?? null,
        resumedFromHalt: false,
        liveLowPct: lockPct,
        liveHighPct: lockPct,
        adjLivePct: lockPct,
        shadowLivePct,
        deltaVsClose: 0,
        volRatio: vr,
        etfChgPct: lockPct,
        anchor: 'halted',
      };
    }

    return {
      code: it.code,
      shortName: it.shortName,
      halted: false,
      pendingResume: isPendingResume,
      haltType: isPendingResume ? (halt.haltType || 'morning_halt') : null,
      haltLabel: isPendingResume ? (halt.haltLabel || '10:30复牌') : null,
      haltPrice: isPendingResume ? (halt.haltPrice ?? null) : null,
      resumedFromHalt: !!it.resumedFromHalt,
      liveLowPct: shLiveLow,
      liveHighPct: shLiveHigh,
      adjLivePct: shadowLivePct,
      shadowLivePct,
      deltaVsClose: r2(shadowLivePct - it.adjClosePct),
      volRatio: vr,
      etfChgPct: spotChg,
      anchor,
    };
  });

  const activeSpotVals = etfs
    .filter((e) => !(haltMap[e.code] && (haltMap[e.code].halted || haltMap[e.code].pendingResume)))
    .map((e) => e.chgPct)
    .filter((v) => Number.isFinite(v));
  const spotAvg = activeSpotVals.length ? r2(activeSpotVals.reduce((s, v) => s + v, 0) / activeSpotVals.length) : null;
  const pctTxt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  const allHalted = haltedCodes.length === etfs.length && etfs.length > 0;
  const allPendingResume = !allHalted && pendingResumeCodes.length === etfs.length && etfs.length > 0;
  const haltSuffix = haltedCodes.length > 0 && !allHalted
    ? `（${haltedCodes.length}只停牌锁定）`
    : (pendingResumeCodes.length > 0 && !allPendingResume ? `（${pendingResumeCodes.length}只10:30复牌）` : '');

  const direction = allHalted
    ? '停牌锁定'
    : (driverPrePct >= 0.55 ? '双擎偏强高开' : driverPrePct <= -0.55 ? '双擎偏弱低开' : '双擎平开震荡') + haltSuffix;
  const closeDirection = allHalted
    ? '停牌锁定 · 0.00%'
    : (driverPrePct >= 0.55 ? '高开震荡 · OU防回吐' : driverPrePct <= -0.55 ? '低开承压 · 尾盘弱修复' : '窄幅震荡') + haltSuffix;
  const tone = allHalted ? 'warn' : (driverPrePct >= 0.55 ? 'up' : driverPrePct <= -0.55 ? 'down' : 'warn');

  const dualSigTxt = fusedEffDeltaPct >= 0.25 ? '双擎上修' : fusedEffDeltaPct <= -0.25 ? '双擎下修' : (!qExtOk && !nqOk) ? '海外源暂缺' : '双擎平稳';
  const liveDir = allHalted
    ? '全部标的停牌锁定 · 维持停牌价'
    : allPendingResume
      ? `临停待10:30复牌 · ${dualSigTxt}（${pctTxt(fusedEffDeltaPct)}）`
      : phase === 'post'
        ? `场内已收盘 ${spotAvg != null ? pctTxt(spotAvg) : '--'} · 以实盘为准${haltSuffix}`
        : spotAnchored && spotAvg != null
          ? `实价 ${pctTxt(spotAvg)} · ${dualSigTxt}${haltSuffix}`
          : `${dualSigTxt}（${pctTxt(fusedEffDeltaPct)}）${haltSuffix}`;

  const activeLiveMids = liveItems.filter((x) => !x.halted).map((x) => x.adjLivePct).filter(Number.isFinite);
  const liveMidAvg = activeLiveMids.length ? r2(activeLiveMids.reduce((s, v) => s + v, 0) / activeLiveMids.length) : 0;
  const useSpot = liveItems.some((x) => x.anchor === 'spot' || x.anchor === 'close');
  const liveTone = allHalted
    ? 'warn'
    : useSpot
      ? (liveMidAvg >= 0.15 ? 'up' : liveMidAvg <= -0.15 ? 'down' : 'warn')
      : ((driverPrePct + intradayDeltaPct) >= 0.45 ? 'up' : (driverPrePct + intradayDeltaPct) <= -0.45 ? 'down' : 'warn');

  return {
    version: 'v2',
    schemaVersion: 3,
    modelLabel: 'V2 夜盘双擎版（叠加 QQQ夜盘 + NQ00Y 当月连续 + 停牌锁定）',
    qqqDate: effQqqDate,
    qqqLatest: effQqqLatest,
    qqq1dPct: rReg,
    driverPrePct,
    fxChg1dPct,
    windowLabel,
    direction,
    closeDirection,
    tone,
    haltedCodes,
    pendingResumeCodes,
    sources: {
      qqqExtended: {
        ...(qqqExtended || { available: false }),
        weight: wQqq,
        lagSec,
        spikeClipped,
      },
      nq00y: {
        ...(nq00y || { available: false, symbol: 'NQ00Y', name: '小型纳指当月连续' }),
        postUsCloseDeltaPct: nqOk ? r2(nqDeltaRaw) : null,
        weight: wNq,
      },
      fusedPostDeltaPct: fusedEffDeltaPct,
      fusedRawPostDeltaPct,
      counterNoiseDamped: isMinorCounterDelta(fusedRawPostDeltaPct),
      preLockedDeltaPct,
      intradayDeltaPct,
    },
    items,
    live: {
      nqSymbol: 'NQ00Y',
      nqPrice: nq00y?.price ?? null,
      nqChgPct: nq00y?.chgPct ?? null,
      nqDeltaPct: nqOk ? r2(nqDeltaRaw) : null,
      nqAnchorMode: nq00y?.anchorMode || 'unavailable',
      qqqExtAvailable: qExtOk,
      qqqExtPrice: qExtOk ? qqqExtended.extPrice : null,
      qqqExtDeltaPct: qExtOk ? qqqExtended.extDeltaPct : null,
      qqqExtSessionLabel: qqqExtended?.sessionLabel || '夜盘',
      fusedDeltaPct: fusedEffDeltaPct,
      intradayDeltaPct,
      wQqq,
      wNq,
      direction: liveDir,
      tone: liveTone,
      phase,
      phaseLabel,
      sessionProgress: r2(progress),
      spotAvgChgPct: spotAnchored || phase === 'post' ? spotAvg : null,
      items: liveItems,
    },
  };
}

function buildAndPersistForecastV2({
  etfs,
  analytics,
  qqqDate,
  qqqLatest,
  qqq1dPct,
  qqqExtended,
  nq00y,
  haltMap,
  windowLabel,
  phase,
  phaseLabel,
  progress,
  spotAnchored,
  slot,
  tradedToday,
  isWeekday,
  bjtDate,
  bjtMin,
  bjtHour,
  actualOpenMap,
}) {
  const fcSnapsV2 = readSnapMap(SNAP_FC_V2_KEY);
  const existingDay = fcSnapsV2[bjtDate] || {};
  const validSnap = (s) => (s && s.anchorSchemaVersion >= 2 && Number.isFinite(s.fusedPostDeltaPct) ? s : null);
  const anchorSnap = validSnap(existingDay.open) || validSnap(existingDay.pre) || validSnap(existingDay.night) || null;
  const preAnchorDeltaPct = anchorSnap ? anchorSnap.fusedPostDeltaPct : null;
  const preAnchorDamped = !!(anchorSnap && anchorSnap.counterNoiseDampApplied === true);
  const allPendingResumeNow = etfs.length > 0 && etfs.every((e) => haltMap && haltMap[e.code] && haltMap[e.code].pendingResume && !haltMap[e.code].halted);
  // 若全部核心标的处于 09:30–10:34 早盘例行临停尚未开盘，真实开盘竞价在 10:30，复牌前保持定调随双擎实时对齐
  const lockPreAnchor = bjtMin >= 570 && !allPendingResumeNow && preAnchorDeltaPct != null;

  const fcV2 = computeForecastV2Model({
    etfs,
    analytics,
    qqqDate,
    qqqLatest,
    qqq1dPct,
    qqqExtended,
    nq00y,
    haltMap,
    preAnchorDeltaPct,
    preAnchorDamped,
    lockPreAnchor,
    windowLabel,
    phase,
    phaseLabel,
    progress,
    spotAnchored,
  });

  if (slot && (tradedToday || (isWeekday && bjtMin < 570))) {
    // 09:30 开盘前（及全部标的早盘临停待 10:30 复牌前）允许随采集持续更新最新定调；开盘/复牌后正式冻结，旧版脏快照自动覆盖自愈
    const prevSlot = existingDay[slot];
    const shouldWriteSlot = !prevSlot
      || (prevSlot.anchorSchemaVersion || 0) < 3
      || (bjtMin < 570 && (slot === 'pre' || slot === 'night'))
      || (allPendingResumeNow && slot === 'open');
    if (shouldWriteSlot) {
      const next = { ...fcSnapsV2 };
      next[bjtDate] = {
        ...existingDay,
        [slot]: {
          anchorSchemaVersion: 3,
          capturedAt: new Date().toISOString(),
          slot,
          tradeDate: bjtDate,
          qqqDate,
          qqq1dPct: fcV2.qqq1dPct,
          fusedPostDeltaPct: lockPreAnchor ? fcV2.sources.preLockedDeltaPct : fcV2.sources.fusedPostDeltaPct,
          counterNoiseDampApplied: true,
          driverPrePct: fcV2.driverPrePct,
          direction: fcV2.direction,
          closeDirection: fcV2.closeDirection,
          haltedCodes: fcV2.haltedCodes,
          pendingResumeCodes: fcV2.pendingResumeCodes,
          items: fcV2.items.map((it) => ({ ...it })),
          live: {
            phase,
            spotAvgChgPct: fcV2.live.spotAvgChgPct,
            direction: fcV2.live.direction,
            fusedDeltaPct: fcV2.live.fusedDeltaPct,
            items: fcV2.live.items.map((it) => ({ ...it })),
          },
          actualOpenPct: actualOpenMap,
        },
      };
      writeSnapMap(SNAP_FC_V2_KEY, next, FC_SNAP_KEEP_DAYS);
      fcSnapsV2[bjtDate] = next[bjtDate];
    }
  }

  fcV2.snapshot = {
    tradeDate: bjtDate,
    currentSlot: slot,
    slots: Object.keys(fcSnapsV2[bjtDate] || {}),
    preAvailable: !!(fcSnapsV2[bjtDate] && fcSnapsV2[bjtDate].pre),
  };

  // V2 独立 10:00–15:00 实时预判历史（整点 + 半点，与 V1 完全隔离，不补造历史）
  const hourlyV2 = readSnapMap(SNAP_LIVE_HOURLY_V2_KEY);
  const dayHourlyV2 = { ...(hourlyV2[bjtDate] || {}) };
  let dirtyV2 = false;
  const mkEntryV2 = (liveObj, hour, capturedAt, extra = {}) => ({
    hourlySchemaVersion: 3,
    hour,
    label: liveHistorySlotLabel(hour),
    capturedAt: capturedAt || new Date().toISOString(),
    phase: liveObj.phase || null,
    phaseLabel: liveObj.phaseLabel || '',
    direction: liveObj.direction || '',
    spotAvgChgPct: liveObj.spotAvgChgPct ?? null,
    nqChgPct: liveObj.nqChgPct ?? null,
    nqDeltaPct: liveObj.nqDeltaPct ?? null,
    qqqExtDeltaPct: liveObj.qqqExtDeltaPct ?? null,
    fusedDeltaPct: liveObj.fusedDeltaPct ?? null,
    items: (liveObj.items || []).map((it) => ({
      code: it.code,
      shortName: it.shortName,
      halted: !!it.halted,
      pendingResume: !!it.pendingResume,
      haltPrice: it.haltPrice ?? null,
      liveLowPct: it.liveLowPct ?? null,
      liveHighPct: it.liveHighPct ?? null,
      adjLivePct: it.adjLivePct ?? null,
      etfChgPct: it.etfChgPct ?? null,
      anchor: it.anchor || null,
      deltaVsClose: it.deltaVsClose ?? null,
    })),
    ...extra,
  });

  // 严格因果无前视自愈旧版当日小时快照（仅修复旧 schema 下：① 10:00 早盘例行临停被误锁 0%、② 盘中瞬时断连误重复扣减 qqq1dPct）
  if (isWeekday) {
    const anyMorningHaltOrResumed = fcV2.items.some((x) => x.resumedFromHalt || x.pendingResume);
    const preBaseDelta = Number.isFinite(fcV2.sources?.preLockedDeltaPct) ? fcV2.sources.preLockedDeltaPct : 0;
    const baseItemMap = new Map(fcV2.items.map((x) => [x.code, x]));
    const hourProgressMap = { '10': 30 / 240, '11': 90 / 240, '12': 0.5, '13': 120 / 240, '14': 180 / 240 };
    for (const hh of ['10', '11', '12', '13', '14']) {
      const oldE = dayHourlyV2[hh];
      if (!oldE || (oldE.hourlySchemaVersion || 0) >= 3 || !Array.isArray(oldE.items) || !oldE.items.length) continue;
      const wasFalseHalt10 = hh === '10' && anyMorningHaltOrResumed && oldE.items.every((x) => x.halted || x.anchor === 'halted');
      const wasDoubleDeducted = oldE.nqChgPct != null && oldE.nqDeltaPct != null
        && Number.isFinite(fcV2.qqq1dPct) && Math.abs(fcV2.qqq1dPct) >= 0.3
        && Math.abs((oldE.nqChgPct - fcV2.qqq1dPct) - oldE.nqDeltaPct) <= 0.06;
      if (!wasFalseHalt10 && !wasDoubleDeducted) continue;

      const trueNqDelta = oldE.nqChgPct != null ? r2(oldE.nqChgPct) : oldE.nqDeltaPct;
      const trueFused = (hh === '10' || oldE.qqqExtDeltaPct == null)
        ? (trueNqDelta ?? 0)
        : (trueNqDelta != null ? r2(0.25 * oldE.qqqExtDeltaPct + 0.75 * trueNqDelta) : r2(oldE.qqqExtDeltaPct));
      const intraDelta = r2(trueFused - preBaseDelta);
      const rawProg = hourProgressMap[hh] ?? 0.25;
      const healedItems = oldE.items.map((oit) => {
        const bIt = baseItemMap.get(oit.code);
        if (!bIt) return oit;
        const prem = bIt.premiumPct ?? 0;
        const zPrem = bIt.premiumZ60 ?? 0;
        const etaPrem = (prem >= 12 || zPrem >= 1.0) ? (intraDelta >= 0 ? 0.72 : 1.22) : 1.0;
        const intraAdj = r2(intraDelta * (bIt.beta || 1) * 0.93 * etaPrem);
        const targetMid = r2(bIt.shadowClosePct + intraAdj);
        const halfW0 = Math.max(0.24, (bIt.closeHighPct - bIt.closeLowPct) / 2 || 0.35);
        if (wasFalseHalt10) {
          const lo = r2(targetMid - halfW0);
          const hi = r2(targetMid + halfW0);
          const mid = r2((lo + hi) / 2);
          return {
            code: oit.code,
            shortName: oit.shortName,
            halted: false,
            pendingResume: true,
            haltPrice: oit.haltPrice ?? null,
            liveLowPct: lo,
            liveHighPct: hi,
            adjLivePct: mid,
            etfChgPct: null,
            anchor: 'pending_resume',
            deltaVsClose: r2(mid - bIt.adjClosePct),
          };
        }
        const spot = Number.isFinite(oit.etfChgPct) ? oit.etfChgPct : null;
        const hMin = (bIt.resumedFromHalt && Number.isFinite(bIt.haltMinutesToday) && bIt.haltMinutesToday >= 25)
          ? Math.min(120, Math.max(0, bIt.haltMinutesToday))
          : 0;
        const effProg = hMin > 0 ? Math.max(0, Math.min(1, (rawProg * 240 - hMin) / Math.max(60, 240 - hMin))) : rawProg;
        let lo;
        let hi;
        if (spot != null) {
          const wS = Math.pow(effProg, 0.85);
          const m = wS * spot + (1 - wS) * targetMid;
          const cH = halfW0 * Math.sqrt(Math.max(0.04, 1 - effProg));
          lo = r2(m - cH);
          hi = r2(m + cH);
        } else {
          lo = r2(targetMid - halfW0);
          hi = r2(targetMid + halfW0);
        }
        const mid = r2((lo + hi) / 2);
        return {
          ...oit,
          halted: false,
          pendingResume: false,
          liveLowPct: lo,
          liveHighPct: hi,
          adjLivePct: mid,
          deltaVsClose: r2(mid - bIt.adjClosePct),
        };
      });
      const sigTxt = trueFused >= 0.25 ? '双擎上修' : trueFused <= -0.25 ? '双擎下修' : '双擎平稳';
      const pctFmt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
      dayHourlyV2[hh] = {
        ...oldE,
        hourlySchemaVersion: 3,
        nqDeltaPct: trueNqDelta,
        fusedDeltaPct: trueFused,
        spotAvgChgPct: wasFalseHalt10 ? null : oldE.spotAvgChgPct,
        direction: wasFalseHalt10
          ? `临停待10:30复牌 · ${sigTxt}（${pctFmt(trueFused)}）`
          : (oldE.spotAvgChgPct != null ? `实价 ${pctFmt(oldE.spotAvgChgPct)} · ${sigTxt}` : `${sigTxt}（${pctFmt(trueFused)}）`),
        items: healedItems,
      };
      dirtyV2 = true;
    }
  }

  // 兼容已有预判时段快照：按实际采集时间的北京整点/半点补全 10:00–14:30 缺失槽位，不推算不补造
  if (isWeekday) {
    const daySlots = fcSnapsV2[bjtDate] || {};
    for (const s of ['night', 'pre', 'open', 'mid', 'pm', 'late']) {
      const snap = daySlots[s];
      const lv = snap && snap.live;
      if (!snap || !snap.capturedAt || !lv || lv.phase === 'post' || !Array.isArray(lv.items) || !lv.items.length) continue;
      const t = Date.parse(snap.capturedAt);
      if (!Number.isFinite(t)) continue;
      const capturedBjt = new Date(t + 8 * 3600 * 1000);
      const slotKey = liveHistorySlot(capturedBjt.getUTCHours(), capturedBjt.getUTCMinutes());
      if (LIVE_HISTORY_SLOTS.includes(slotKey) && slotKey !== '15' && !dayHourlyV2[slotKey]) {
        dayHourlyV2[slotKey] = mkEntryV2(lv, slotKey, snap.capturedAt, { source: 'legacy-slot' });
        dirtyV2 = true;
      }
    }
  }
  if (isWeekday && bjtHour >= 10 && bjtHour <= 14) {
    const slotKey = liveHistorySlot(bjtHour, bjtMin % 60);
    if (LIVE_HISTORY_SLOTS.includes(slotKey) && !dayHourlyV2[slotKey] && Array.isArray(fcV2.live.items) && fcV2.live.items.length) {
      dayHourlyV2[slotKey] = mkEntryV2(fcV2.live, slotKey);
      dirtyV2 = true;
    }
  }
  if (isWeekday && bjtHour >= 15 && !dayHourlyV2['15']) {
    let preLiveV2 = null;
    let preCapV2 = null;
    const prevCache = readCache();
    const cachedLiveV2 = prevCache?.data?.forecastV2?.live;
    if (cachedLiveV2 && Array.isArray(cachedLiveV2.items) && cachedLiveV2.items.length && cachedLiveV2.phase !== 'post' && cachedLiveV2.phase !== 'off') {
      preLiveV2 = cachedLiveV2;
      preCapV2 = prevCache.at ? new Date(prevCache.at).toISOString() : null;
    }
    if (!preLiveV2) {
      for (const hh of LIVE_HISTORY_PRE_CLOSE_SLOTS) {
        if (dayHourlyV2[hh] && Array.isArray(dayHourlyV2[hh].items) && dayHourlyV2[hh].items.length) {
          preLiveV2 = dayHourlyV2[hh];
          preCapV2 = dayHourlyV2[hh].capturedAt || null;
          break;
        }
      }
    }
    if (preLiveV2) {
      dayHourlyV2['15'] = mkEntryV2(preLiveV2, '15', preCapV2 || new Date().toISOString(), { finalPreClose: true });
      dirtyV2 = true;
    }
  }
  if (dirtyV2) {
    hourlyV2[bjtDate] = dayHourlyV2;
    writeSnapMap(SNAP_LIVE_HOURLY_V2_KEY, hourlyV2, FC_SNAP_KEEP_DAYS);
  }

  let histDateV2 = bjtDate;
  let histDayV2 = dayHourlyV2;
  let histPrevV2 = false;
  if (!LIVE_HISTORY_SLOTS.some((hh) => histDayV2[hh])) {
    const prevDates = Object.keys(hourlyV2)
      .filter((d) => d && d < bjtDate && hourlyV2[d] && LIVE_HISTORY_SLOTS.some((hh) => hourlyV2[d][hh]))
      .sort();
    if (prevDates.length) {
      histDateV2 = prevDates[prevDates.length - 1];
      histDayV2 = hourlyV2[histDateV2];
      histPrevV2 = true;
    }
  }
  fcV2.liveHistory = {
    tradeDate: histDateV2,
    hours: LIVE_HISTORY_SLOTS,
    items: LIVE_HISTORY_SLOTS.map((hh) => histDayV2[hh]).filter(Boolean),
    isPreviousDay: histPrevV2,
    fallback: histPrevV2,
  };
  return fcV2;
}

/** A 股时段相位与已走交易进度（09:30–11:30 / 13:00–15:00 共 240 分钟，午休固定 0.5） */
function liveSession(bjtMin) {
  if (bjtMin >= 570 && bjtMin < 690) return { phase: 'am', progress: (bjtMin - 570) / 240 };
  if (bjtMin >= 690 && bjtMin < 780) return { phase: 'lunch', progress: 0.5 };
  if (bjtMin >= 780 && bjtMin < 900) return { phase: 'pm', progress: (bjtMin - 780 + 120) / 240 };
  if (bjtMin >= 900) return { phase: 'post', progress: 1 };
  return { phase: 'pre', progress: 0 };
}

async function collect() {
  const errors = [];
  const bjtMs = Date.now() + 8 * 3600 * 1000;
  const bjtNow = new Date(bjtMs);
  const bjtMin = bjtNow.getUTCHours() * 60 + bjtNow.getUTCMinutes();
  const bjtDate = bjtNow.toISOString().slice(0, 10);
  const bjtDow = bjtNow.getUTCDay();
  const isWeekday = bjtDow >= 1 && bjtDow <= 5;
  const tradingNow = isTradingPhase(bjtMin);
  const prevPeers = (mem && mem.nasdaqEtfs) || readCache()?.data?.nasdaqEtfs || null;
  const [spotRes, qqqRes, nqFut, fxRes, benchRes, peersRes, v2Inputs, ...perEtf] = await Promise.all([
    (async () => {
      try {
        return { map: await fetchEastmoneySpot(), source: 'eastmoney' };
      } catch (e) {
        try {
          return { map: await fetchTencentSpot(), source: 'tencent' };
        } catch (e2) {
          errors.push(`Spot: ${e.message}；腾讯兜底失败：${e2.message}`);
          return { map: new Map(), source: 'none' };
        }
      }
    })(),
    fetchQqqDaily().catch((e) => {
      // 上游瞬时失败不清空 QQQ 派生区，沿用上次收盘序列并在 errors 里说明
      const prev = mem && Array.isArray(mem.qqqHist) ? mem.qqqHist : [];
      if (prev.length >= 2) {
        errors.push(`QQQ: ${e.message}（沿用上次缓存）`);
        return prev.map((p) => ({ date: p.d, open: p.v, high: p.v, low: p.v, close: p.v }));
      }
      errors.push(`QQQ: ${e.message}`);
      return null;
    }),
    fetchNqFutures().catch(() => null),
    fetchFxDaily().catch((e) => ({ error: e.message, rows: [], source: null })),
    (async () => {
      const out = {};
      const bySym = new Map();
      await Promise.all(ETFS.map(async (m) => {
        const def = BENCH_DEFS[m.code];
        try {
          if (bySym.has(def.yahoo)) { out[m.code] = await bySym.get(def.yahoo); return; }
          const p = fetchBenchmarkDaily(m.code).catch((e) => ({ error: e.message, rows: [], source: null }));
          bySym.set(def.yahoo, p);
          out[m.code] = await p;
        } catch (e) {
          out[m.code] = { error: e.message, rows: [], source: null };
        }
      }));
      return out;
    })(),
    collectNasdaqEtfs(prevPeers),
    (async () => {
      const emQqqMeta = await fetchEmQqqMeta();
      const cachedQqqDate = (mem && mem.forecast && mem.forecast.qqqDate) || readCache()?.data?.forecast?.qqqDate || null;
      const [qqqExtended, nq00y, intradayTrends] = await Promise.all([
        fetchQqqExtendedQuote(emQqqMeta),
        fetchNq00yQuote(emQqqMeta?.usCloseBjtStr || null, emQqqMeta?.regChgPct ?? null, emQqqMeta, cachedQqqDate),
        (isWeekday && bjtMin >= 575)
          ? Promise.all(ETFS.map(async (m) => [m.code, await fetchEastmoneyIntradayTrends(m.secid).catch(() => null)]))
            .then((entries) => Object.fromEntries(entries))
          : Promise.resolve({}),
      ]);
      return { emQqqMeta, qqqExtended, nq00y, intradayTrends };
    })(),
    ...ETFS.map(async (meta) => {
      const [kline, navs] = await Promise.all([
        (async () => {
          try {
            return await fetchEastmoneyKline(meta.secid);
          } catch (e) {
            try {
              return await fetchTencentKline(meta.secid);
            } catch (e2) {
              try {
                return await fetchSinaKline(meta.secid);
              } catch (e3) {
                // 三源瞬时失败时不打断图表：沿用内存/磁盘上次快照 K 线，静默等下一次刷新自愈
                const memPrev = (mem && Array.isArray(mem.etfs) ? mem.etfs : []).find((x) => x.code === meta.code);
                const diskPrev = (readCache()?.data?.etfs || []).find((x) => x.code === meta.code);
                const prev = (memPrev && Array.isArray(memPrev.hist) && memPrev.hist.length) ? memPrev
                  : (diskPrev && Array.isArray(diskPrev.hist) && diskPrev.hist.length) ? diskPrev : null;
                if (prev) {
                  console.warn(`[etf] ${meta.code} K线三源均失败，沿用上次快照：${e.message} / ${e2.message} / ${e3.message}`);
                  return prev.hist;
                }
                errors.push(`${meta.code} K线: ${e.message}；腾讯兜底失败：${e2.message}；新浪兜底失败：${e3.message}`);
                return [];
              }
            }
          }
        })(),
        fetchEastmoneyNav(meta.code).catch((e) => { errors.push(`${meta.code} 净值: ${e.message}`); return []; }),
      ]);
      return { meta, kline, navs };
    }),
  ]);

  const qqqHist = Array.isArray(qqqRes)
    ? qqqRes.map((b) => ({ d: b.date, v: r2(b.close) })).filter((b) => b.d && b.v != null)
    : [];
  // 仅数据新鲜度兜底（不改 V1 预测公式）：用 emQqqMeta / qqqExtended 的权威美股收盘日校验 qqqHist 末日，
  // 本地 SQLite/Yahoo 日线滞后且美股已收盘时补齐缺失日收盘并回写 daily_closes，避免 V1 继续用陈旧隔夜基准。
  const emQqqMeta = v2Inputs?.emQqqMeta || null;
  const qqqExtForFresh = v2Inputs?.qqqExtended || null;
  const liveUsDate = (qqqExtForFresh && qqqExtForFresh.usTradeDate) || emQqqMeta?.usTradeDate || null;
  const liveRegPriceRaw = Number.isFinite(emQqqMeta?.regPrice) && emQqqMeta.regPrice > 0
    ? emQqqMeta.regPrice
    : (Number.isFinite(qqqExtForFresh?.regPrice) && qqqExtForFresh.regPrice > 0 ? qqqExtForFresh.regPrice : null);
  const usMarketRegular = emQqqMeta?.tradeStatus === 2 || qqqExtForFresh?.session === 'regular';
  let qqqDailyBackfilled = false;
  let qqqStale = false;
  if (qqqHist.length >= 2 && liveUsDate && qqqHist[qqqHist.length - 1].d < liveUsDate && liveRegPriceRaw != null && !usMarketRegular) {
    const backfillDate = liveUsDate;
    const backfillClose = r2(liveRegPriceRaw);
    if (backfillClose != null && backfillClose > 0) {
      qqqHist.push({ d: backfillDate, v: backfillClose });
      qqqDailyBackfilled = true;
      try {
        const prevQqqDaily = db.dailyGet('QQQ') || {};
        const closes = { ...(prevQqqDaily.closes || {}) };
        closes[backfillDate] = backfillClose;
        db.dailyPut('QQQ', closes, Date.now());
      } catch (e) {
        console.warn('[etf] QQQ 日线补齐写回失败:', e.message);
      }
    }
  }
  let qqq20dPct = null;
  let qqq1dPct = null;
  let qqqLatest = null;
  let qqqDate = null;
  if (qqqHist.length >= 2) {
    const last = qqqHist[qqqHist.length - 1];
    const prev1 = qqqHist[qqqHist.length - 2];
    qqqLatest = last.v;
    qqqDate = last.d;
    if (prev1.v > 0) qqq1dPct = r2(((last.v - prev1.v) / prev1.v) * 100);
  }
  if (qqqHist.length >= 21) {
    const last = qqqHist[qqqHist.length - 1].v;
    const prev20 = qqqHist[qqqHist.length - 21].v;
    if (prev20 > 0) qqq20dPct = r2(((last - prev20) / prev20) * 100);
  }
  const qqqRefDate = liveUsDate || latestCompletedUsTradingDate();
  if (!qqqDailyBackfilled && qqqDate && qqqRefDate && weekdayGapCount(qqqDate, qqqRefDate) > 2) {
    qqqStale = true;
  }

  const spotMap = spotRes.map;
  const spotSource = spotRes.source;
  const dailySnaps = readSnapMap(SNAP_DAILY_KEY);
  const dailyAdd = {};

  const etfs = perEtf.map(({ meta, kline, navs }) => {
    const sp = spotMap.get(meta.code) || {};
    const lastK = kline[kline.length - 1] || null;
    const lastNav = navs[navs.length - 1] || null;
    const partialToday = !!(lastK && lastK.d === bjtDate && bjtMin < 900);
    const doneKline = partialToday ? kline.slice(0, -1) : kline;

    const price = Number.isFinite(sp.price) ? sp.price : (lastK ? lastK.v : null);
    const rawIopv = Number.isFinite(sp.iopv) && sp.iopv > 0 ? sp.iopv : null;
    const iopvSource = rawIopv != null ? 'eastmoney' : (lastNav && lastNav.nav > 0 ? 'nav_fallback' : 'none');
    const premiumPct = price != null && rawIopv != null ? r2(((price / rawIopv) - 1) * 100) : null;
    const navPremiumPct = price != null && lastNav && lastNav.nav > 0 ? r2(((price / lastNav.nav) - 1) * 100) : null;

    const warnings = [];
    if (spotSource !== 'eastmoney') warnings.push(`实时行情来自腾讯兜底（无 IOPV），不计算实时溢价`);
    if (iopvSource === 'nav_fallback') warnings.push(`IOPV 缺失，改显官方净值溢价（${lastNav.d}），不参与预判`);
    if (iopvSource === 'none') warnings.push('IOPV 与官方净值均缺失');
    const quoteAt = Number.isFinite(sp.quoteAt) ? sp.quoteAt : null;
    if (tradingNow && quoteAt != null && Date.now() - quoteAt > 20 * 60 * 1000) {
      warnings.push(`行情时间戳距今超过 20 分钟（${new Date(quoteAt + 8 * 3600 * 1000).toISOString().slice(11, 16)} 北京）`);
    }
    const usableForForecast = iopvSource === 'eastmoney' && premiumPct != null && warnings.every((w) => !w.includes('超过 20 分钟'));
    const quality = {
      quoteAt: quoteAt != null ? new Date(quoteAt).toISOString() : null,
      iopvAt: rawIopv != null && quoteAt != null ? new Date(quoteAt).toISOString() : null,
      navDate: lastNav ? lastNav.d : null,
      quoteSource: spotSource,
      iopvSource,
      usableForForecast,
      warnings,
    };

    // 历史曲线仅为官方净值溢价（事后口径）：NAV_T 含 T 日美股，存在前视；无当日净值时沿用更早净值会滞后
    const navMap = new Map(navs.map((n) => [n.d, n.nav]));
    const navStateMap = new Map(navs.map((n) => [n.d, normSubState(n.sgzt)]));
    let lastKnownNav = null;
    let lastKnownNavDate = null;
    const premHist = [];
    for (const k of kline) {
      if (navMap.has(k.d)) { lastKnownNav = navMap.get(k.d); lastKnownNavDate = k.d; }
      if (lastKnownNav && lastKnownNav > 0) {
        premHist.push({ d: k.d, v: r2(((k.v / lastKnownNav) - 1) * 100), navDate: lastKnownNavDate });
      }
    }

    // 20日涨跌、20日均成交额、放量倍数
    let chg20dPct = null;
    if (kline.length >= 21) {
      const p0 = kline[kline.length - 21].v;
      if (p0 > 0 && price != null) chg20dPct = r2(((price - p0) / p0) * 100);
    }
    const recent20 = kline.slice(-20);
    const avg20AmtYi = recent20.length ? r2(recent20.reduce((s, x) => s + (x.amtYi || 0), 0) / recent20.length) : null;
    const turnoverYi = sp.turnoverYi != null ? r2(sp.turnoverYi) : (lastK ? r2(lastK.amtYi) : null);
    const amtMultiple = turnoverYi != null && avg20AmtYi > 0 ? r2(turnoverYi / avg20AmtYi) : null;

    const latestSg = normSubState(lastNav ? lastNav.sgzt : '');
    const latestSh = normSubState(lastNav ? lastNav.shzt : '');
    const nav30 = navs.slice(-30);
    const paused30d = nav30.filter((n) => normSubState(n.sgzt).code === 'paused').length;
    const limited30d = nav30.filter((n) => normSubState(n.sgzt).code === 'limited').length;

    // 估算净申购/净赎回：份额由成交量÷换手率反推，金额按对应日官方净值（缺失则该日金额 null）
    const flowHist = [];
    const flowByDate = new Map();
    for (let i = 1; i < doneKline.length; i++) {
      const cur = doneKline[i], prev = doneKline[i - 1];
      if (cur.sharesYi == null || prev.sharesYi == null) continue;
      const netSharesYi = cur.sharesYi - prev.sharesYi;
      const navCur = navMap.get(cur.d);
      const netAmtYi = Number.isFinite(navCur) && navCur > 0 ? netSharesYi * navCur : null;
      const curState = navStateMap.get(cur.d)?.code;
      const anomaly = (curState === 'paused' || curState === 'secondary_only') && netSharesYi > FLOW_ALERT_SHARES_YI
        ? 'paused_but_positive' : null;
      const row = {
        d: cur.d,
        sharesYiEst: r2(cur.sharesYi),
        netSharesYiEst: r2(netSharesYi),
        netAmtYiEst: r2(netAmtYi),
        anomaly,
      };
      flowHist.push(row);
      flowByDate.set(cur.d, row);
    }
    const sumFlowWindow = (n) => {
      if (!doneKline.length) return { value: null, incomplete: true };
      const win = doneKline.slice(-n);
      if (win.length < n) return { value: null, incomplete: true };
      let sum = 0;
      for (const k of win) {
        const f = flowByDate.get(k.d);
        if (!f || f.netAmtYiEst == null) return { value: null, incomplete: true };
        sum += f.netAmtYiEst;
      }
      return { value: r2(sum), incomplete: false };
    };
    const flow5 = sumFlowWindow(5);
    const flow20 = sumFlowWindow(20);
    const latestSharesYi = flowHist.length
      ? flowHist[flowHist.length - 1].sharesYiEst
      : (doneKline.length && doneKline[doneKline.length - 1].sharesYi != null ? r2(doneKline[doneKline.length - 1].sharesYi) : null);

    // 每日 15:00 后记录一次真实 IOPV 收盘溢价（上线后累积，不反推历史）
    let closeIopvPremHist = [];
    if (bjtMin >= 900 && lastK && lastK.d === bjtDate && premiumPct != null && iopvSource === 'eastmoney') {
      const dayRec = dailyAdd[bjtDate] || dailySnaps[bjtDate] || {};
      dailyAdd[bjtDate] = dayRec;
      if (!dayRec[meta.code]) {
        dayRec[meta.code] = { iopv: r4(rawIopv), price: r4(price), premiumPct, capturedAt: new Date().toISOString() };
      }
    }
    const dailyMerged = { ...dailySnaps };
    for (const d of Object.keys(dailyAdd)) dailyMerged[d] = { ...(dailyMerged[d] || {}), ...dailyAdd[d] };
    for (const d of Object.keys(dailyMerged).sort()) {
      const rec = dailyMerged[d] && dailyMerged[d][meta.code];
      if (rec && rec.premiumPct != null) closeIopvPremHist.push({ d, v: rec.premiumPct });
    }

    return {
      code: meta.code,
      name: meta.name,
      shortName: meta.shortName,
      benchmark: meta.benchmark,
      color: meta.color,
      price: r4(price),
      chgPct: r2(sp.chgPct),
      iopv: r4(rawIopv),
      iopvDisplay: r4(rawIopv != null ? rawIopv : (lastNav ? lastNav.nav : null)),
      iopvSource,
      nav: lastNav ? r4(lastNav.nav) : null,
      navDate: lastNav ? lastNav.d : null,
      premiumPct,
      navPremiumPct,
      quality,
      sgzt: lastNav ? lastNav.sgzt : '—',
      shzt: lastNav ? lastNav.shzt : '—',
      sgState: latestSg.code,
      sgLabel: latestSg.label,
      sgScore: latestSg.score,
      shState: latestSh.code,
      shLabel: latestSh.label,
      paused30d,
      limited30d,
      flowEstimated: true,
      flowMethod: 'vol_over_turnover_x_nav',
      latestSharesYi,
      net5dAmtYiEst: flow5.value,
      net5dIncomplete: flow5.incomplete,
      net20dAmtYiEst: flow20.value,
      net20dIncomplete: flow20.incomplete,
      turnoverYi,
      avg20AmtYi,
      amtMultiple,
      turnoverRate: r2(sp.turnoverRate),
      volRatio: r2(sp.volRatio),
      chg20dPct,
      hist: kline.map((k) => ({ d: k.d, v: r4(k.v), open: r4(k.open), amtYi: r2(k.amtYi) })),
      premHist,
      premHistMeta: {
        mode: 'nav_posthoc',
        label: '官方净值溢价（事后口径）',
        note: '收盘价 ÷ 最近已知官方净值；NAV_T 含 T 日美股，存在前视偏差，缺当日净值时沿用更早净值会滞后，不等同于实时 IOPV 溢价',
      },
      closeIopvPremHist,
      flowHist,
      navHist: navs.map((n) => {
        const s = normSubState(n.sgzt);
        const r = normSubState(n.shzt);
        return { d: n.d, sgzt: n.sgzt, shzt: n.shzt, sgState: s.code, sgScore: s.score, shState: r.code, shScore: r.score };
      }),
    };
  });

  if (Object.keys(dailyAdd).length) {
    const merged = { ...dailySnaps };
    for (const d of Object.keys(dailyAdd)) {
      if (!merged[d]) merged[d] = dailyAdd[d];
      else for (const c of Object.keys(dailyAdd[d])) if (!merged[d][c]) merged[d][c] = dailyAdd[d][c];
    }
    writeSnapMap(SNAP_DAILY_KEY, merged, DAILY_SNAP_KEEP_DAYS);
  }

  if (!etfs.some((e) => e.price != null)) {
    throw new Error('纳指 ETF 数据采集全部失败: ' + errors.join('; '));
  }

  const verdict = buildEtfVerdict(etfs, qqq20dPct);

  // 0点/9点 隔夜 QQQ 传导与次日 A 股开盘预判
  const bjtHour = bjtNow.getUTCHours();
  const windowLabel = (bjtHour >= 5 && bjtHour < 10)
    ? '09:00 盘前定调窗口（美股已收盘，预判最准）'
    : (bjtHour >= 0 && bjtHour < 5)
      ? '00:00 美股盘中实时映射窗口'
      : (bjtHour >= 10 && bjtHour < 15)
        ? 'A 股交易时段（场内实价 + 隔夜 QQQ 联合预判）'
        : '盘后观察窗口（关注今晚 00:00 与明早 09:00 更新）';

  const q1 = qqq1dPct ?? 0;
  const forecastDir = q1 >= 0.6 ? '偏强高开' : q1 <= -0.6 ? '偏弱低开' : '平开震荡';
  const forecastTone = q1 >= 0.6 ? 'up' : q1 <= -0.6 ? 'down' : 'warn';

  const forecastItems = etfs.map((e) => {
    const beta = e.code === '159509' ? 1.2 : 1.0;
    const legacyPrem = e.premiumPct != null ? e.premiumPct : e.navPremiumPct;
    const prem = legacyPrem ?? 0;
    const isPaused = /暂停|封闭/.test(e.sgzt || '');
    const rawEst = r2(q1 * beta);

    // 场内 QDII 开盘预判模型 = 净值传导 (QQQ×Beta) + 隔夜情绪/溢价弹性 + 昨日超跌修复
    // 高溢价 + 暂停申购标的：上涨时开盘竞价受筹码稀缺与情绪推动，往往额外放大 +0.6%~+1.2%；下跌时触发双杀放大跌幅
    const premBoost = prem >= 25 ? 1.0 : prem >= 10 ? 0.7 : 0.2;
    const pauseBoost = isPaused ? 0.35 : 0;
    const oversoldBounce = (e.chgPct != null && e.chgPct <= -2.0 && q1 > 0) ? Math.min(0.8, Math.abs(e.chgPct) * 0.22) : 0;

    let estLow = rawEst;
    let estHigh = rawEst;
    let closeLow = rawEst;
    let closeHigh = rawEst;
    let action = '中性跟踪';
    let note = '溢价温和，全天基本贴近隔夜 QQQ 净值运行。';

    if (q1 >= 0.6) {
      estLow = r2(rawEst + oversoldBounce * 0.6 + (prem >= 10 ? 0.25 : 0));
      estHigh = r2(rawEst + oversoldBounce + premBoost + pauseBoost);
      // 收盘预判：高溢价标的冲高后盘中易遭遇获利盘与溢价回吐（较开盘回撤 0.5%~1.1%）
      const intradayFade = prem >= 25 ? 1.1 : prem >= 10 ? 0.65 : 0.15;
      closeLow = r2(Math.max(rawEst * 0.6, estLow - intradayFade));
      closeHigh = r2(Math.max(closeLow + 0.4, estHigh - intradayFade * 0.85));
      if (prem >= 10) {
        action = '开盘易冲高 · 盘中防回落';
        note = `开盘受净值(+${rawEst}%)+前日急跌修复+高溢价(${prem.toFixed(1)}%)推动易冲高，但全天易受获利盘压制，收盘大概率较开盘小幅回落。`;
      } else {
        action = '顺势高开 · 持股观察';
        note = `溢价合理（${prem.toFixed(1)}%），隔夜 QQQ 走强将充分传导，开盘与收盘走势趋于一致。`;
      }
    } else if (q1 <= -0.6) {
      estHigh = r2(rawEst);
      estLow = r2(rawEst - (prem >= 10 ? premBoost + pauseBoost : 0.2));
      // 下跌日收盘：低开杀溢价后尾盘常有抄底承接，收盘跌幅略收窄 0.3%~0.7%
      const tailSupport = prem >= 10 ? 0.55 : 0.25;
      closeLow = r2(estLow + tailSupport * 0.5);
      closeHigh = r2(estHigh + tailSupport);
      if (prem >= 10) {
        action = '警惕双杀 · 回避接飞刀';
        note = `隔夜 QQQ ${q1}% 叠加 ${prem.toFixed(1)}% 高溢价，开盘易触发「净值跌+杀溢价」双杀；尾盘或有弱反抽但仍偏弱。`;
      } else {
        action = '等待企稳 · 左侧分批';
        note = `溢价较低无杀溢价压力，可观察盘中承接后分批布局。`;
      }
    } else {
      estLow = r2(rawEst - 0.3);
      estHigh = r2(rawEst + 0.3);
      closeLow = r2(rawEst - 0.5);
      closeHigh = r2(rawEst + 0.4);
      action = prem >= 10 ? '高溢价震荡 · 控制仓位' : '平开震荡 · 观望';
      note = `隔夜 QQQ 波动较小，预计全天窄幅震荡为主。`;
    }

    const adjEst = r2((estLow + estHigh) / 2);
    const adjClose = r2((closeLow + closeHigh) / 2);
    // 同步推演开盘瞬间溢价率与收盘溢价率（当前溢价 + 场内超额涨跌相对净值传导的差值）
    const estOpenPremPct = r2(prem + (adjEst - rawEst));
    const estClosePremPct = r2(prem + (adjClose - rawEst));

    return {
      code: e.code,
      shortName: e.shortName,
      premiumPct: legacyPrem,
      rawEstPct: rawEst,
      estLowPct: estLow,
      estHighPct: estHigh,
      adjEstPct: adjEst,
      estOpenPremPct,
      closeLowPct: closeLow,
      closeHighPct: closeHigh,
      adjClosePct: adjClose,
      estClosePremPct,
      action,
      note,
    };
  });

  // 专业操盘手实时预判模型（期货增量 + 场内实价联合）：
  // 1. 期货增量 nqDelta = nqChg - qqq1dPct，只修正「模型目标」，不与已实现部分重复叠加
  // 2. A 股交易时段把 ETF 自身实时涨跌按已走交易进度加权锚定，越接近收盘越以实价为准
  // 3. 收盘后区间收敛为实际收盘；期货缺失时降级为场内实价驱动
  const nqChg = nqFut?.chgPct ?? null;
  const nqDelta = nqChg != null && qqq1dPct != null ? r2(nqChg - qqq1dPct) : 0;

  const session = liveSession(bjtMin);
  // 交易日判断不能依赖当日日K是否落库：盘中日K尚未生成，会导致恒为 false、实时预判被误判为非交易日。
  // 改为「工作日 + 存在有效实时价」：周末/节假日 isWeekday=false 仍判为非交易日。
  const hasLive = etfs.some((e) => Number.isFinite(e.price) && e.price > 0);
  const tradedToday = isWeekday && hasLive;
  const phase = tradedToday ? session.phase : 'off';
  const progress = phase === 'off' ? 0 : session.progress;
  const spotAnchored = phase === 'am' || phase === 'lunch' || phase === 'pm';
  const PHASE_LABEL = { pre: '盘前', am: '盘中', lunch: '午间', pm: '盘中', post: '已收盘', off: '非交易日' };

  const spotVals = etfs.map((e) => e.chgPct).filter((v) => Number.isFinite(v));
  const spotAvg = spotVals.length ? r2(spotVals.reduce((s, v) => s + v, 0) / spotVals.length) : null;

  const liveItems = forecastItems.map((it) => {
    const etfObj = etfs.find((x) => x.code === it.code) || {};
    const beta = it.code === '159509' ? 1.2 : 1.0;
    const vr = etfObj.volRatio ?? 1.0;
    const prem = (etfObj.premiumPct != null ? etfObj.premiumPct : etfObj.navPremiumPct) ?? 0;
    // 量能确认系数：放量(量比≥1.2)充分传导 1.0×，缩量(<0.85)打折 0.65×
    const volWeight = vr >= 1.2 ? 1.0 : vr < 0.85 ? 0.65 : 0.85;
    // 高溢价非对称约束：溢价≥15%时上行追高阻尼 0.75×，下行杀溢价放大 1.2×
    const premWeight = prem >= 15 ? (nqDelta >= 0 ? 0.75 : 1.2) : 1.0;
    const adjDelta = r2(nqDelta * beta * volWeight * premWeight);
    const baseLow = r2(it.closeLowPct + adjDelta);
    const baseHigh = r2(it.closeHighPct + adjDelta);
    const spotChg = Number.isFinite(etfObj.chgPct) ? etfObj.chgPct : null;

    let liveLow, liveHigh, anchor;
    if (spotChg != null && (spotAnchored || phase === 'post')) {
      if (phase === 'post') {
        liveLow = r2(spotChg);
        liveHigh = r2(spotChg);
        anchor = 'close';
      } else {
        liveLow = r2(progress * spotChg + (1 - progress) * baseLow);
        liveHigh = r2(progress * spotChg + (1 - progress) * baseHigh);
        anchor = 'spot';
      }
    } else {
      liveLow = baseLow;
      liveHigh = baseHigh;
      anchor = 'futures';
    }
    const adjLive = r2((liveLow + liveHigh) / 2);
    return {
      code: it.code,
      shortName: it.shortName,
      liveLowPct: liveLow,
      liveHighPct: liveHigh,
      adjLivePct: adjLive,
      deltaVsClose: r2(adjLive - it.adjClosePct),
      volRatio: vr,
      etfChgPct: spotChg,
      anchor,
    };
  });

  const useSpot = liveItems.some((x) => x.anchor !== 'futures');
  const liveMids = liveItems.map((x) => x.adjLivePct).filter((v) => Number.isFinite(v));
  const liveMidAvg = liveMids.length ? r2(liveMids.reduce((s, v) => s + v, 0) / liveMids.length) : 0;
  const pctTxt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
  const futTxt = nqDelta >= 0.35 ? '尾盘上修' : nqDelta <= -0.35 ? '尾盘下修' : nqChg == null ? '期货数据暂缺' : '尾盘看期货增量';
  const liveDir = phase === 'post'
    ? `场内已收盘 ${spotAvg != null ? pctTxt(spotAvg) : '--'} · 以实盘为准`
    : spotAnchored && spotAvg != null
      ? `实价已走 ${pctTxt(spotAvg)} · ${futTxt}`
      : nqDelta >= 0.35 ? '期货增量走强 · 上修预判'
        : nqDelta <= -0.35 ? '期货增量走弱 · 下修预判'
          : nqChg == null ? '期货数据暂缺 · 维持隔夜预判' : '期货与隔夜同步 · 维持原判';
  const liveTone = useSpot
    ? (liveMidAvg >= 0.15 ? 'up' : liveMidAvg <= -0.15 ? 'down' : 'warn')
    : (nqDelta >= 0.35 ? 'up' : nqDelta <= -0.35 ? 'down' : 'warn');

  // 预判时间冻结：按 tradeDate + slot 写入 SQLite kv，已存在不覆盖；盘前快照用于当日展示与复盘
  const fcSnaps = readSnapMap(SNAP_FC_KEY);
  let slot = null;
  if (bjtMin < 300) slot = 'night';
  else if (bjtMin < 570) slot = 'pre';
  else if (bjtMin < 690) slot = 'open';
  else if (bjtMin < 780) slot = 'mid';
  else if (bjtMin < 840) slot = 'pm';
  else if (bjtMin < 900) slot = 'late';
  else slot = 'close';

  const actualOpenMap = {};
  for (const e of etfs) {
    const h = e.hist || [];
    if (h.length >= 2 && h[h.length - 1].d === bjtDate && h[h.length - 2].v > 0 && Number.isFinite(h[h.length - 1].open)) {
      actualOpenMap[e.code] = r2(((h[h.length - 1].open / h[h.length - 2].v) - 1) * 100);
    }
  }
  const pickItem = (it) => ({
    code: it.code, shortName: it.shortName, paused: !!it.paused, pauseReason: it.pauseReason || null,
    premiumPct: it.premiumPct ?? null, rawEstPct: it.rawEstPct ?? null,
    estLowPct: it.estLowPct ?? null, estHighPct: it.estHighPct ?? null, adjEstPct: it.adjEstPct ?? null,
    estOpenPremPct: it.estOpenPremPct ?? null, closeLowPct: it.closeLowPct ?? null, closeHighPct: it.closeHighPct ?? null,
    adjClosePct: it.adjClosePct ?? null, estClosePremPct: it.estClosePremPct ?? null,
    action: it.action || '', note: it.note || '',
  });

  const forecast = {
    qqqDate,
    qqqLatest,
    qqq1dPct,
    qqqDailyBackfilled,
    qqqStale,
    dataQuality: {
      qqqDate,
      usTradeDate: liveUsDate,
      qqqDailyBackfilled,
      qqqStale,
    },
    windowLabel,
    direction: forecastDir,
    closeDirection: q1 >= 0.6 ? '高开震荡 · 谨防回落' : q1 <= -0.6 ? '低开承压 · 尾盘弱修复' : '窄幅震荡',
    tone: forecastTone,
    items: forecastItems,
    live: {
      nqPrice: nqFut?.price ?? null,
      nqChgPct: nqChg,
      nqDeltaPct: nqDelta,
      nqDate: nqFut?.date ?? null,
      direction: liveDir,
      tone: liveTone,
      phase,
      phaseLabel: PHASE_LABEL[phase],
      sessionProgress: r2(progress),
      spotAvgChgPct: spotAnchored || phase === 'post' ? spotAvg : null,
      items: liveItems,
    },
  };

  if (slot && (tradedToday || (isWeekday && bjtMin < 570))) {
    const daySnaps = fcSnaps[bjtDate] || {};
    if (!daySnaps[slot]) {
      const next = { ...fcSnaps };
      next[bjtDate] = {
        ...daySnaps,
        [slot]: {
          capturedAt: new Date().toISOString(),
          slot,
          tradeDate: bjtDate,
          qqqDate,
          qqq1dPct,
          direction: forecast.direction,
          closeDirection: forecast.closeDirection,
          items: forecastItems.map(pickItem),
          live: { phase, spotAvgChgPct: forecast.live.spotAvgChgPct, direction: liveDir, items: liveItems.map((it) => ({ ...it })) },
          actualOpenPct: actualOpenMap,
        },
      };
      writeSnapMap(SNAP_FC_KEY, next, FC_SNAP_KEEP_DAYS);
      fcSnaps[bjtDate] = next[bjtDate];
    }
  }
  const preSnap = fcSnaps[bjtDate]?.pre;
  forecast.snapshot = {
    tradeDate: bjtDate,
    currentSlot: slot,
    slots: Object.keys(fcSnaps[bjtDate] || {}),
    preAvailable: !!preSnap,
  };

  // 实时预判历史：10-14 点每个整点/半点槽位首次采集冻结（09:00 无盘中数据已剔除）；15 点保留收盘前最后一条盘中预判（不把实际收盘当预判）
  const hourlySnaps = readSnapMap(SNAP_LIVE_HOURLY_KEY);
  const dayHourly = { ...(hourlySnaps[bjtDate] || {}) };
  let hourlyDirty = false;
  const liveHistoryEntry = (liveObj, hour, capturedAt, extra = {}) => ({
    hour,
    label: liveHistorySlotLabel(hour),
    capturedAt: capturedAt || new Date().toISOString(),
    phase: liveObj.phase || null,
    phaseLabel: PHASE_LABEL[liveObj.phase] || liveObj.phaseLabel || '',
    direction: liveObj.direction || '',
    spotAvgChgPct: liveObj.spotAvgChgPct ?? null,
    nqChgPct: liveObj.nqChgPct ?? null,
    nqDeltaPct: liveObj.nqDeltaPct ?? null,
    items: (liveObj.items || []).map((it) => ({
      code: it.code,
      shortName: it.shortName,
      liveLowPct: it.liveLowPct ?? null,
      liveHighPct: it.liveHighPct ?? null,
      adjLivePct: it.adjLivePct ?? null,
      etfChgPct: it.etfChgPct ?? null,
      anchor: it.anchor || null,
      deltaVsClose: it.deltaVsClose ?? null,
    })),
    ...extra,
  });
  if (isWeekday && bjtHour >= 10 && bjtHour <= 14) {
    const slotKey = liveHistorySlot(bjtHour, bjtMin % 60);
    if (LIVE_HISTORY_SLOTS.includes(slotKey) && !dayHourly[slotKey] && Array.isArray(forecast.live.items) && forecast.live.items.length) {
      dayHourly[slotKey] = liveHistoryEntry(forecast.live, slotKey);
      hourlyDirty = true;
    }
  }
  if (isWeekday && bjtHour >= 15 && !dayHourly['15']) {
    let preLive = null;
    let preCapturedAt = null;
    const prevCache = readCache();
    const cachedLive = prevCache?.data?.forecast?.live;
    if (cachedLive && Array.isArray(cachedLive.items) && cachedLive.items.length && cachedLive.phase !== 'post' && cachedLive.phase !== 'off') {
      preLive = cachedLive;
      preCapturedAt = prevCache.at ? new Date(prevCache.at).toISOString() : null;
    }
    if (!preLive) {
      for (const hh of LIVE_HISTORY_PRE_CLOSE_SLOTS) {
        if (dayHourly[hh] && Array.isArray(dayHourly[hh].items) && dayHourly[hh].items.length) {
          preLive = dayHourly[hh];
          preCapturedAt = dayHourly[hh].capturedAt || null;
          break;
        }
      }
    }
    if (!preLive) {
      const daySlots = fcSnaps[bjtDate] || {};
      for (const s of ['late', 'pm', 'mid', 'open', 'pre', 'night']) {
        const snap = daySlots[s];
        const lv = snap && snap.live;
        if (lv && lv.phase !== 'post' && Array.isArray(lv.items) && lv.items.length) {
          preLive = lv;
          preCapturedAt = snap.capturedAt || null;
          break;
        }
      }
    }
    if (preLive) {
      dayHourly['15'] = liveHistoryEntry(preLive, '15', preCapturedAt || new Date().toISOString(), { finalPreClose: true });
      hourlyDirty = true;
    }
  }
  // 兼容已有预判时段快照：按实际采集时间的北京整点/半点补全 10-14 缺失槽位，不推算不补造
  if (isWeekday) {
    const daySlots = fcSnaps[bjtDate] || {};
    for (const s of ['night', 'pre', 'open', 'mid', 'pm', 'late']) {
      const snap = daySlots[s];
      const lv = snap && snap.live;
      if (!snap || !snap.capturedAt || !lv || lv.phase === 'post' || !Array.isArray(lv.items) || !lv.items.length) continue;
      const t = Date.parse(snap.capturedAt);
      if (!Number.isFinite(t)) continue;
      const capturedBjt = new Date(t + 8 * 3600 * 1000);
      const slotKey = liveHistorySlot(capturedBjt.getUTCHours(), capturedBjt.getUTCMinutes());
      if (LIVE_HISTORY_SLOTS.includes(slotKey) && slotKey !== '15' && !dayHourly[slotKey]) {
        dayHourly[slotKey] = liveHistoryEntry(lv, slotKey, snap.capturedAt, { source: 'legacy-slot' });
        hourlyDirty = true;
      }
    }
  }
  if (hourlyDirty) {
    hourlySnaps[bjtDate] = dayHourly;
    writeSnapMap(SNAP_LIVE_HOURLY_KEY, hourlySnaps, FC_SNAP_KEEP_DAYS);
  }
  // 9:00 前 / 当日尚无盘中小时记录时，回退到最近一个交易日的历史，保证历史折线始终有数据可看
  let histDate = bjtDate;
  let histDay = dayHourly;
  let histPrevious = false;
  if (!LIVE_HISTORY_SLOTS.some((hh) => histDay[hh])) {
    const prevDates = Object.keys(hourlySnaps)
      .filter((d) => d && d < bjtDate && hourlySnaps[d] && LIVE_HISTORY_SLOTS.some((hh) => hourlySnaps[d][hh]))
      .sort();
    if (prevDates.length) {
      histDate = prevDates[prevDates.length - 1];
      histDay = hourlySnaps[histDate];
      histPrevious = true;
    }
  }
  forecast.liveHistory = {
    tradeDate: histDate,
    hours: LIVE_HISTORY_SLOTS,
    items: LIVE_HISTORY_SLOTS.map((hh) => histDay[hh]).filter(Boolean),
    isPreviousDay: histPrevious,
    fallback: histPrevious,
  };

  // 每日复盘：只评估已收盘交易日；盘中最后一根未完成 K 线不参与；优先用当日 pre 冻结快照，无快照回退旧 QQQ 规则并标注
  const qqqChgMap = new Map();
  for (let i = 1; i < qqqHist.length; i++) {
    const prev = qqqHist[i - 1].v;
    const cur = qqqHist[i].v;
    if (prev > 0) qqqChgMap.set(qqqHist[i].d, r2(((cur - prev) / prev) * 100));
  }
  const qqqDates = qqqHist.map((x) => x.d);
  const findPrevQqqChg = (cnDate) => {
    // 找严格早于 A 股交易日 cnDate 的最近一个美股交易日涨跌幅
    let best = null;
    for (let i = qqqDates.length - 1; i >= 0; i--) {
      if (qqqDates[i] < cnDate) { best = qqqDates[i]; break; }
    }
    return best ? { usDate: best, chgPct: qqqChgMap.get(best) ?? null } : null;
  };
  const legacyDirHit = (usChg, actualOpenPct) => {
    if (usChg == null || actualOpenPct == null) return null;
    return usChg >= 0.3 ? actualOpenPct > 0 : usChg <= -0.3 ? actualOpenPct < 0 : Math.abs(actualOpenPct) <= 1.0;
  };
  const snapDirHit = (adjEst, actualOpenPct) => {
    if (adjEst == null || actualOpenPct == null) return null;
    if (Math.abs(adjEst) < 0.05) return Math.abs(actualOpenPct) <= 0.5;
    return adjEst >= 0 ? actualOpenPct > 0 : actualOpenPct < 0;
  };
  const findPreItem = (date, code) => {
    const items = fcSnaps[date]?.pre?.items;
    if (!Array.isArray(items)) return null;
    const it = items.find((x) => x.code === code && !x.paused && x.adjEstPct != null);
    return it || null;
  };
  const preCloseSlots = ['late', 'pm', 'mid', 'open', 'pre', 'night'];
  const findLiveSnapshot = (date, code) => {
    const daySnaps = fcSnaps[date] || {};
    for (const s of preCloseSlots) {
      const snap = daySnaps[s];
      if (!snap || !snap.live || snap.live.phase === 'post' || !Array.isArray(snap.live.items)) continue;
      const it = snap.live.items.find((x) => x.code === code && x.adjLivePct != null && x.liveLowPct != null && x.liveHighPct != null);
      if (it) return { slot: s, capturedAt: snap.capturedAt || null, phase: snap.live.phase || null, item: it };
    }
    return null;
  };

  const reviewItems = perEtf.map(({ meta, kline, navs }) => {
    const done = kline.slice();
    if (done.length && done[done.length - 1].d === bjtDate && bjtMin < 900) done.pop();
    if (done.length < 2) return null;
    const last = done[done.length - 1];
    const prev = done[done.length - 2];
    const actualOpenPct = prev.v > 0 ? r2(((last.open - prev.v) / prev.v) * 100) : null;
    const actualClosePct = prev.v > 0 ? r2(((last.v - prev.v) / prev.v) * 100) : null;
    const navMap = new Map(navs.map((n) => [n.d, n.nav]));
    const navForDay = navMap.get(last.d);
    const openPremPct = Number.isFinite(navForDay) && navForDay > 0 ? r2(((last.open / navForDay) - 1) * 100) : null;
    const closePremPct = Number.isFinite(navForDay) && navForDay > 0 ? r2(((last.v / navForDay) - 1) * 100) : null;
    const premIntradayChg = openPremPct != null && closePremPct != null ? r2(closePremPct - openPremPct) : null;
    const usPrev = findPrevQqqChg(last.d);
    const usChg = usPrev?.chgPct;
    const snapIt = findPreItem(last.d, meta.code);
    let predDir, dirHit, rangeHit = null, predMidPct = null, predLowPct = null, predHighPct = null, predSource;
    if (snapIt) {
      predSource = 'snapshot';
      predDir = fcSnaps[last.d].direction || '—';
      predMidPct = snapIt.adjEstPct;
      predLowPct = snapIt.estLowPct;
      predHighPct = snapIt.estHighPct;
      dirHit = snapDirHit(snapIt.adjEstPct, actualOpenPct);
      rangeHit = predLowPct != null && predHighPct != null && actualOpenPct != null
        ? actualOpenPct >= predLowPct && actualOpenPct <= predHighPct : null;
    } else {
      predSource = 'legacy_rule';
      predDir = usChg == null ? '—' : usChg >= 0.3 ? '看涨高开' : usChg <= -0.3 ? '看跌低开' : '平开震荡';
      dirHit = legacyDirHit(usChg, actualOpenPct);
    }
    const openAbsErr = predMidPct != null && actualOpenPct != null ? r2(Math.abs(actualOpenPct - predMidPct)) : null;
    const baselineAbsErr = usChg != null && actualOpenPct != null ? r2(Math.abs(actualOpenPct - usChg)) : null;

    // 实时预判复盘：取当日收盘前最后一次盘中快照（15:00 前），与实际收盘对比
    const liveSnap = findLiveSnapshot(last.d, meta.code);
    let realtime = null;
    if (liveSnap) {
      const li = liveSnap.item;
      const lo = Math.min(li.liveLowPct, li.liveHighPct);
      const hi = Math.max(li.liveLowPct, li.liveHighPct);
      realtime = {
        slot: liveSnap.slot,
        capturedAt: liveSnap.capturedAt,
        phase: liveSnap.phase,
        anchor: li.anchor || null,
        predLowPct: r2(lo),
        predHighPct: r2(hi),
        predMidPct: li.adjLivePct,
        dirHit: actualClosePct != null ? snapDirHit(li.adjLivePct, actualClosePct) : null,
        rangeHit: actualClosePct != null ? (actualClosePct >= lo - 0.005 && actualClosePct <= hi + 0.005) : null,
        absErr: actualClosePct != null ? r2(Math.abs(actualClosePct - li.adjLivePct)) : null,
      };
    }

    // 近 5 个已收盘交易日方向命中：有冻结快照用快照，无快照按旧 QQQ 规则
    let win5 = 0, tot5 = 0;
    for (let idx = Math.max(1, done.length - 5); idx < done.length; idx++) {
      const kCur = done[idx], kPrv = done[idx - 1];
      if (kPrv.v <= 0) continue;
      const aOpen = ((kCur.open - kPrv.v) / kPrv.v) * 100;
      const snap = findPreItem(kCur.d, meta.code);
      let ok;
      if (snap) ok = snapDirHit(snap.adjEstPct, aOpen);
      else {
        const u = findPrevQqqChg(kCur.d);
        if (!u || u.chgPct == null) continue;
        ok = legacyDirHit(u.chgPct, aOpen);
      }
      if (ok == null) continue;
      tot5 += 1;
      if (ok) win5 += 1;
    }

    return {
      code: meta.code,
      shortName: meta.shortName,
      cnDate: last.d,
      usDate: usPrev?.usDate || '--',
      usChgPct: usChg,
      predDir,
      predSource,
      predMidPct,
      predLowPct,
      predHighPct,
      actualOpenPct,
      actualClosePct,
      actualOpenPrice: r4(last.open),
      actualClosePrice: r4(last.v),
      openPremPct,
      closePremPct,
      premIntradayChg,
      hit: dirHit,
      dirHit,
      rangeHit,
      openAbsErr,
      baselineAbsErr,
      realtime,
      win5,
      tot5,
    };
  }).filter(Boolean);

  const totalHits = reviewItems.filter((x) => x.dirHit === true).length;
  const rangeItems = reviewItems.filter((x) => x.rangeHit != null);
  const rangeHits = rangeItems.filter((x) => x.rangeHit === true).length;
  const errItems = reviewItems.filter((x) => x.openAbsErr != null);
  const avgAbsErr = errItems.length ? r2(errItems.reduce((s, x) => s + x.openAbsErr, 0) / errItems.length) : null;
  const liveReviewItems = reviewItems.filter((x) => x.realtime);
  const liveDirHits = liveReviewItems.filter((x) => x.realtime.dirHit === true).length;
  const liveRangeItems = liveReviewItems.filter((x) => x.realtime.rangeHit != null);
  const liveRangeHits = liveRangeItems.filter((x) => x.realtime.rangeHit === true).length;
  const liveErrItems = liveReviewItems.filter((x) => x.realtime.absErr != null);
  const liveAvgAbsErr = liveErrItems.length ? r2(liveErrItems.reduce((s, x) => s + x.realtime.absErr, 0) / liveErrItems.length) : null;
  const review = {
    cnDate: reviewItems[0]?.cnDate || '--',
    usDate: reviewItems[0]?.usDate || '--',
    usChgPct: reviewItems[0]?.usChgPct ?? null,
    allHit: reviewItems.length > 0 && totalHits === reviewItems.length,
    hitCount: totalHits,
    totalCount: reviewItems.length,
    rangeHitCount: rangeHits,
    rangeTotalCount: rangeItems.length,
    avgAbsErr,
    realtime: {
      available: liveReviewItems.length > 0,
      slot: liveReviewItems[0]?.realtime.slot || null,
      capturedAt: liveReviewItems[0]?.realtime.capturedAt || null,
      dirHitCount: liveDirHits,
      dirTotalCount: liveReviewItems.length,
      rangeHitCount: liveRangeHits,
      rangeTotalCount: liveRangeItems.length,
      avgAbsErr: liveAvgAbsErr,
    },
    items: reviewItems,
  };

  const analytics = buildAnalytics({ etfs, perEtf, qqqHist, nqFut, fxRes, benchRes, bjtDate, bjtMin });
  const research = buildResearch({ etfs, perEtf, qqqHist, fxRes, fcSnaps, bjtDate, bjtMin });
  restoreDerived({ analytics, research, perEtf, bjtDate });

  // V2 盘中价格/成交量轻量采样缓冲 + 四级停牌判定 + 双擎价格预测
  const tickSnaps = readSnapMap(SNAP_INTRADAY_TICKS_V2_KEY);
  if (isWeekday && tradingNow) {
    const dayTicks = { ...(tickSnaps[bjtDate] || {}) };
    let tickDirty = false;
    for (const meta of ETFS) {
      const sp = spotMap.get(meta.code) || {};
      if (!Number.isFinite(sp.price) || sp.price <= 0) continue;
      const arr = Array.isArray(dayTicks[meta.code]) ? dayTicks[meta.code].slice() : [];
      const lastPt = arr[arr.length - 1];
      if (!lastPt || bjtMin > lastPt.bjtMin) {
        arr.push({
          bjtMin,
          price: r4(sp.price),
          volLots: optNum(sp.volLots),
          turnoverYi: optNum(sp.turnoverYi),
        });
        dayTicks[meta.code] = arr.slice(-48);
        tickDirty = true;
      }
    }
    if (tickDirty) {
      tickSnaps[bjtDate] = dayTicks;
      writeSnapMap(SNAP_INTRADAY_TICKS_V2_KEY, tickSnaps, INTRADAY_TICK_KEEP_DAYS);
    }
  }
  let peerLatestTradedDate = null;
  for (const { kline } of perEtf) {
    for (let i = (kline || []).length - 1; i >= 0; i--) {
      const k = kline[i];
      if (k && k.d && (k.volLots == null || k.volLots > 0) && (k.amtYi == null || k.amtYi > 0)) {
        if (!peerLatestTradedDate || k.d > peerLatestTradedDate) peerLatestTradedDate = k.d;
        break;
      }
    }
  }
  const haltMap = {};
  for (const { meta, kline } of perEtf) {
    haltMap[meta.code] = detectEtfHalt({
      sp: spotMap.get(meta.code) || {},
      kline,
      trends: v2Inputs?.intradayTrends?.[meta.code] || null,
      tickHist: tickSnaps[bjtDate]?.[meta.code] || [],
      peerLatestTradedDate,
      bjtDate,
      bjtMin,
      isWeekday,
    });
  }
  const forecastV2 = buildAndPersistForecastV2({
    etfs,
    analytics,
    qqqDate,
    qqqLatest,
    qqq1dPct,
    qqqExtended: v2Inputs?.qqqExtended || null,
    nq00y: v2Inputs?.nq00y || null,
    haltMap,
    windowLabel: (bjtHour >= 10 && bjtHour < 15)
      ? 'A 股交易时段（场内实价 + QQQ夜盘 + NQ00Y 双擎联合预判）'
      : windowLabel,
    phase,
    phaseLabel: PHASE_LABEL[phase],
    progress,
    spotAnchored,
    slot,
    tradedToday,
    isWeekday,
    bjtDate,
    bjtMin,
    bjtHour,
    actualOpenMap,
  });

  // ===== V2 同口径复盘 + V1/V2 共同交易日对比（只读快照，不改 V1 既有字段与算法） =====
  const fcSnapsV2 = readSnapMap(SNAP_FC_V2_KEY);
  const rangeHitOf = (lo, hi, actual) => {
    if (lo == null || hi == null || actual == null) return null;
    const low = Math.min(lo, hi), high = Math.max(lo, hi);
    return actual >= low - 0.005 && actual <= high + 0.005;
  };
  const findV2PreItem = (date, code) => {
    const day = fcSnapsV2[date] || {};
    for (const s of ['pre', 'open']) {
      const items = day[s]?.items;
      if (!Array.isArray(items)) continue;
      const it = items.find((x) => x.code === code && !x.halted && x.adjEstPct != null);
      if (it) return { slot: s, snap: day[s], item: it };
    }
    return null;
  };
  const findV2LiveSnapshot = (date, code) => {
    const day = fcSnapsV2[date] || {};
    for (const s of preCloseSlots) {
      const snap = day[s];
      if (!snap || !snap.live || snap.live.phase === 'post' || !Array.isArray(snap.live.items)) continue;
      const it = snap.live.items.find((x) => x.code === code && x.adjLivePct != null && x.liveLowPct != null && x.liveHighPct != null);
      if (it) return { slot: s, capturedAt: snap.capturedAt || null, phase: snap.live.phase || null, item: it };
    }
    return null;
  };
  const evalVersionDay = (version, date, code, actual) => {
    const isV2 = version === 'v2';
    let preHit = null;
    if (isV2) preHit = findV2PreItem(date, code);
    else {
      const it = findPreItem(date, code);
      if (it) preHit = { slot: 'pre', snap: fcSnaps[date]?.pre || null, item: it };
    }
    let open = null;
    let close = null;
    if (preHit && actual) {
      const it = preHit.item;
      if (it.adjEstPct != null && actual.openPct != null) {
        open = {
          slot: preHit.slot,
          predLowPct: it.estLowPct ?? null,
          predHighPct: it.estHighPct ?? null,
          predMidPct: it.adjEstPct,
          dirHit: snapDirHit(it.adjEstPct, actual.openPct),
          rangeHit: rangeHitOf(it.estLowPct, it.estHighPct, actual.openPct),
          absErr: r2(Math.abs(actual.openPct - it.adjEstPct)),
        };
      }
      if (it.adjClosePct != null && actual.closePct != null) {
        close = {
          slot: preHit.slot,
          predLowPct: it.closeLowPct ?? null,
          predHighPct: it.closeHighPct ?? null,
          predMidPct: it.adjClosePct,
          dirHit: snapDirHit(it.adjClosePct, actual.closePct),
          rangeHit: rangeHitOf(it.closeLowPct, it.closeHighPct, actual.closePct),
          absErr: r2(Math.abs(actual.closePct - it.adjClosePct)),
        };
      }
    }
    const liveHit = isV2 ? findV2LiveSnapshot(date, code) : findLiveSnapshot(date, code);
    let realtime = null;
    if (liveHit && actual && actual.closePct != null) {
      const li = liveHit.item;
      const lo = Math.min(li.liveLowPct, li.liveHighPct);
      const hi = Math.max(li.liveLowPct, li.liveHighPct);
      realtime = {
        slot: liveHit.slot,
        capturedAt: liveHit.capturedAt,
        phase: liveHit.phase,
        anchor: li.anchor || null,
        predLowPct: r2(lo),
        predHighPct: r2(hi),
        predMidPct: li.adjLivePct,
        dirHit: snapDirHit(li.adjLivePct, actual.closePct),
        rangeHit: rangeHitOf(lo, hi, actual.closePct),
        absErr: r2(Math.abs(actual.closePct - li.adjLivePct)),
      };
    }
    return { open, close, realtime };
  };
  const summarizeMetric = (list, key) => {
    const vals = list.map((x) => x && x[key]).filter(Boolean);
    if (!vals.length) return { available: false, dirHitCount: 0, dirTotalCount: 0, rangeHitCount: 0, rangeTotalCount: 0, avgAbsErr: null };
    const errVals = vals.filter((v) => v.absErr != null);
    const dirVals = vals.filter((v) => v.dirHit != null);
    const rangeVals = vals.filter((v) => v.rangeHit != null);
    return {
      available: true,
      slot: vals[0].slot || null,
      capturedAt: vals[0].capturedAt || null,
      dirHitCount: dirVals.filter((v) => v.dirHit === true).length,
      dirTotalCount: dirVals.length,
      rangeHitCount: rangeVals.filter((v) => v.rangeHit === true).length,
      rangeTotalCount: rangeVals.length,
      avgAbsErr: errVals.length ? r2(errVals.reduce((s, v) => s + v.absErr, 0) / errVals.length) : null,
    };
  };
  const actualByCode = new Map();
  const closedDates = new Set();
  for (const { meta, kline } of perEtf) {
    const done = kline.slice();
    if (done.length && done[done.length - 1].d === bjtDate && bjtMin < 900) done.pop();
    const m = new Map();
    for (let i = 1; i < done.length; i++) {
      const prev = done[i - 1], cur = done[i];
      if (!(prev.v > 0) || !cur || !cur.d) continue;
      m.set(cur.d, {
        openPct: r2(((Number(cur.open) / prev.v) - 1) * 100),
        closePct: r2(((cur.v / prev.v) - 1) * 100),
      });
      closedDates.add(cur.d);
    }
    actualByCode.set(meta.code, m);
  }
  const computeV2Win5 = (code) => {
    const kline = perEtf.find((x) => x.meta.code === code)?.kline || [];
    const done = kline.slice();
    if (done.length && done[done.length - 1].d === bjtDate && bjtMin < 900) done.pop();
    let hits = 0, tot = 0;
    for (let idx = Math.max(1, done.length - 5); idx < done.length; idx++) {
      const cur = done[idx], prv = done[idx - 1];
      if (!(prv.v > 0)) continue;
      const aOpen = r2(((cur.open / prv.v) - 1) * 100);
      const hit = findV2PreItem(cur.d, code);
      if (!hit) continue;
      const ok = snapDirHit(hit.item.adjEstPct, aOpen);
      if (ok == null) continue;
      tot += 1;
      if (ok) hits += 1;
    }
    return { win5: hits, tot5: tot };
  };
  const v2ItemsForReview = review.items.map((it) => {
    const actual = actualByCode.get(it.code)?.get(it.cnDate) || { openPct: it.actualOpenPct, closePct: it.actualClosePct };
    const ev = evalVersionDay('v2', it.cnDate, it.code, actual);
    const w5 = computeV2Win5(it.code);
    const v2 = {
      available: !!(ev.open || ev.close || ev.realtime),
      reason: (ev.open || ev.close || ev.realtime) ? null : 'no_v2_snapshot',
      ...ev,
      ...w5,
      hit: ev.open ? ev.open.dirHit : null,
      dirHit: ev.open ? ev.open.dirHit : null,
      rangeHit: ev.open ? ev.open.rangeHit : null,
      openAbsErr: ev.open ? ev.open.absErr : null,
      closeDirHit: ev.close ? ev.close.dirHit : null,
      closeRangeHit: ev.close ? ev.close.rangeHit : null,
      closeAbsErr: ev.close ? ev.close.absErr : null,
    };
    it.v2 = v2;
    return { code: it.code, shortName: it.shortName, cnDate: it.cnDate, ...v2 };
  });
  const v2Review = {
    available: v2ItemsForReview.some((x) => x.available),
    cnDate: review.cnDate,
    usDate: review.usDate,
    usChgPct: review.usChgPct,
    open: summarizeMetric(v2ItemsForReview, 'open'),
    close: summarizeMetric(v2ItemsForReview, 'close'),
    realtime: summarizeMetric(v2ItemsForReview, 'realtime'),
    win5: {
      hitCount: v2ItemsForReview.reduce((s, x) => s + (x.win5 || 0), 0),
      totalCount: v2ItemsForReview.reduce((s, x) => s + (x.tot5 || 0), 0),
    },
    items: v2ItemsForReview,
  };
  review.v2 = v2Review;

  const commonDates = [];
  const dateHasItems = (day) => day && typeof day === 'object' && Object.keys(day).some((s) => Array.isArray(day[s]?.items) && day[s].items.length > 0);
  for (const d of Array.from(closedDates).sort()) {
    if (!d || !dateHasItems(fcSnaps[d]) || !dateHasItems(fcSnapsV2[d])) continue;
    commonDates.push(d);
  }
  const metricAgg = () => ({
    v1ErrSum: 0, v2ErrSum: 0, errN: 0,
    v1DirHits: 0, v1DirTot: 0, v2DirHits: 0, v2DirTot: 0,
    v1RangeHits: 0, v1RangeTot: 0, v2RangeHits: 0, v2RangeTot: 0,
    winV1: 0, winV2: 0, winTie: 0, days: 0,
  });
  const aggs = { open: metricAgg(), close: metricAgg(), realtime: metricAgg() };
  const qqqChgByDate = new Map();
  for (let i = 1; i < qqqHist.length; i++) {
    const prev = qqqHist[i - 1], cur = qqqHist[i];
    if (prev && prev.v > 0 && cur && cur.d) qqqChgByDate.set(cur.d, r2(((cur.v / prev.v) - 1) * 100));
  }
  const regimeOfDate = (d) => {
    const dayMap = fcSnapsV2[d] || {};
    const sawHalt = Object.keys(dayMap).some((s) => Array.isArray(dayMap[s]?.haltedCodes) && dayMap[s].haltedCodes.length > 0);
    if (sawHalt) return 'halt';
    const q = qqqChgByDate.get(d);
    if (q != null && q >= 1.0) return 'strong_up';
    if (q != null && q <= -1.0) return 'strong_down';
    return 'range';
  };
  const BUCKET_KEYS = ['strong_up', 'strong_down', 'range', 'halt'];
  const bucketAggs = {};
  for (const k of BUCKET_KEYS) {
    bucketAggs[k] = { open: metricAgg(), close: metricAgg(), realtime: metricAgg(), dateSet: new Set() };
  }
  const addDayStats = (agg, st) => {
    agg.v1ErrSum += st.v1ErrSum;
    agg.v2ErrSum += st.v2ErrSum;
    agg.errN += st.pairN;
    agg.v1DirHits += st.v1DirHits; agg.v1DirTot += st.v1DirTot;
    agg.v2DirHits += st.v2DirHits; agg.v2DirTot += st.v2DirTot;
    agg.v1RangeHits += st.v1RangeHits; agg.v1RangeTot += st.v1RangeTot;
    agg.v2RangeHits += st.v2RangeHits; agg.v2RangeTot += st.v2RangeTot;
    agg.winV1 += st.winV1; agg.winV2 += st.winV2; agg.winTie += st.winTie;
    agg.days += 1;
  };
  const dailyRows = [];
  for (const d of commonDates) {
    const dayRow = { date: d, open: null, close: null, realtime: null };
    const regime = regimeOfDate(d);
    const bAgg = bucketAggs[regime];
    for (const key of ['open', 'close', 'realtime']) {
      let v1ErrSum = 0, v2ErrSum = 0, pairN = 0;
      let v1DirHits = 0, v1DirTot = 0, v2DirHits = 0, v2DirTot = 0;
      let v1RangeHits = 0, v1RangeTot = 0, v2RangeHits = 0, v2RangeTot = 0;
      let winV1 = 0, winV2 = 0, winTie = 0;
      for (const { meta } of perEtf) {
        const actual = actualByCode.get(meta.code)?.get(d);
        if (!actual) continue;
        const v1Ev = evalVersionDay('v1', d, meta.code, actual);
        const v2Ev = evalVersionDay('v2', d, meta.code, actual);
        const a = v1Ev[key];
        const b = v2Ev[key];
        if (!a || !b) continue;
        if (a.absErr != null && b.absErr != null) {
          v1ErrSum += a.absErr;
          v2ErrSum += b.absErr;
          pairN += 1;
          const deltaErr = Math.round((a.absErr - b.absErr) * 100) / 100;
          if (deltaErr < 0) winV1 += 1;
          else if (deltaErr > 0) winV2 += 1;
          else winTie += 1;
        }
        if (a.dirHit != null) { v1DirTot += 1; if (a.dirHit) v1DirHits += 1; }
        if (b.dirHit != null) { v2DirTot += 1; if (b.dirHit) v2DirHits += 1; }
        if (a.rangeHit != null) { v1RangeTot += 1; if (a.rangeHit) v1RangeHits += 1; }
        if (b.rangeHit != null) { v2RangeTot += 1; if (b.rangeHit) v2RangeHits += 1; }
      }
      if (pairN > 0) {
        const v1Mae = r2(v1ErrSum / pairN);
        const v2Mae = r2(v2ErrSum / pairN);
        const diffDay = Math.round((v1Mae - v2Mae) * 100) / 100;
        dayRow[key] = { v1Mae, v2Mae, winner: diffDay < 0 ? 'v1' : diffDay > 0 ? 'v2' : 'tie', samples: pairN };
        const dayStats = {
          v1ErrSum, v2ErrSum, pairN,
          v1DirHits, v1DirTot, v2DirHits, v2DirTot,
          v1RangeHits, v1RangeTot, v2RangeHits, v2RangeTot,
          winV1, winV2, winTie,
        };
        addDayStats(aggs[key], dayStats);
        addDayStats(bAgg[key], dayStats);
        bAgg.dateSet.add(d);
      }
    }
    dailyRows.push(dayRow);
  }
  const finalizeMetric = (a) => ({
    v1Mae: a.errN ? r2(a.v1ErrSum / a.errN) : null,
    v2Mae: a.errN ? r2(a.v2ErrSum / a.errN) : null,
    v1DirRate: a.v1DirTot ? r2((a.v1DirHits / a.v1DirTot) * 100) : null,
    v2DirRate: a.v2DirTot ? r2((a.v2DirHits / a.v2DirTot) * 100) : null,
    v1RangeRate: a.v1RangeTot ? r2((a.v1RangeHits / a.v1RangeTot) * 100) : null,
    v2RangeRate: a.v2RangeTot ? r2((a.v2RangeHits / a.v2RangeTot) * 100) : null,
    v1DirHits: a.v1DirHits, v1DirTotal: a.v1DirTot,
    v2DirHits: a.v2DirHits, v2DirTotal: a.v2DirTot,
    v1RangeHits: a.v1RangeHits, v1RangeTotal: a.v1RangeTot,
    v2RangeHits: a.v2RangeHits, v2RangeTotal: a.v2RangeTot,
    wins: { v1: a.winV1, v2: a.winV2, tie: a.winTie },
    days: a.days,
    samples: a.errN,
  });
  const finalizeBuckets = () => {
    const out = {};
    for (const k of BUCKET_KEYS) {
      const b = bucketAggs[k];
      out[k] = {
        days: b.dateSet.size,
        open: finalizeMetric(b.open),
        close: finalizeMetric(b.close),
        realtime: finalizeMetric(b.realtime),
      };
    }
    return out;
  };
  const compareHistory = {
    overlapDays: commonDates.length,
    sufficient: commonDates.length >= 20,
    minRequiredDays: 20,
    open: finalizeMetric(aggs.open),
    close: finalizeMetric(aggs.close),
    realtime: finalizeMetric(aggs.realtime),
    buckets: finalizeBuckets(),
    daily: dailyRows.slice(-15).reverse(),
  };
  review.compareHistory = compareHistory;

  try {
    if (research && typeof research === 'object') {
      if (!research.backtest || typeof research.backtest !== 'object') research.backtest = {};
      research.backtest.v2Compare = {
        sufficient: compareHistory.sufficient,
        overlapDays: compareHistory.overlapDays,
        minRequiredDays: 20,
        note: compareHistory.sufficient
          ? 'V1/V2 共同交易日样本已达 20 日，可做分行情桶显著性评估'
          : `共同样本不足（${compareHistory.overlapDays}/20），仅供参考`,
        open: compareHistory.open,
        close: compareHistory.close,
        realtime: compareHistory.realtime,
        buckets: compareHistory.buckets,
      };
    }
  } catch {}

  if (peersRes) {
    attachPeersProjection(peersRes, { analytics, forecastV2, bjtDate });
  }

  if (peersRes && peersRes.stale && peersRes.error) {
    errors.push(`纳指ETF全市场: ${peersRes.error}${(peersRes.items || []).length ? '（沿用上次缓存）' : ''}`);
  }

  return {
    updatedAt: new Date().toISOString(),
    verdict,
    forecast,
    forecastV2,
    review,
    analytics,
    research,
    etfs,
    nasdaqEtfs: peersRes,
    qqqHist,
    qqq20dPct,
    errors,
  };
}

function triggerRefresh() {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const snap = await collect();
      mem = snap;
      memAt = Date.now();
      writeCache(snap);
      return { ...snap, cached: false, stale: false };
    } catch (e) {
      const old = mem || readCache()?.data;
      if (old) return { ...old, cached: true, stale: true, errors: [String(e.message || e)] };
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function getEtf({ force = false } = {}) {
  if (!force) {
    if (!mem) warmupEtf();
    if (mem) {
      const histMissingOhlc = !mem.nasdaqEtfs?.hist?.byCode?.['513100']?.o;
      const v2SchemaOld = !mem.forecastV2 || mem.forecastV2.schemaVersion !== 3;
      const expired = Date.now() - memAt >= TTL_MS || v2SchemaOld || !mem.nasdaqEtfs?.projection || histMissingOhlc;
      if (expired) triggerRefresh().catch(() => {});
      return { ...mem, cached: true, stale: expired };
    }
  }
  return triggerRefresh();
}

module.exports = {
  getEtf,
  warmupEtf,
  collect,
  KV_KEY,
  TTL_MS,
  detectEtfHalt,
  resolveNq00yPostCloseAnchor,
  computeForecastV2Model,
};
