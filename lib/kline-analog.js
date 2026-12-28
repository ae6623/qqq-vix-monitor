'use strict';

/**
 * 相似 K 线形态匹配与 15m 预测 K 图数据服务层（IO / 缓存 / 降级）。
 * - QQQ 日线：直读 SQLite market_bars('QQQ', '1d')（4,271+ 根）
 * - 三 ETF 日线：腾讯前复权 qfq 分页回补 + 增量拉取写入 market_bars(code, '1d')，新浪兜底
 * - 三 ETF 15m：新浪(主 1023 根 / 增量 48 根) + 腾讯(备 O-C-H-L, 手×100) 写入 market_bars(code, '15m')
 * - V2 锚定与溢价走廊：只读 kv('etf').value.forecastV2，零重复计算
 */

const db = require('./db');
const marketHub = require('./data/market-hub');
const { fetchGet, curlGet } = require('./http-client');
const core = require('./strategies/kline-analog-core');
const premCore = require('./strategies/premium-analog-core');
const premiumAnalog = require('./premium-analog');
const { isCnTradingDay, prevCnTradingDate } = require('./cn-calendar');
const { CFG } = core;

const ETF_META = {
  '513100': { code: '513100', name: '国泰纳指ETF', market: 'sh', minBackfill: 900 },
  '513300': { code: '513300', name: '华夏纳指ETF', market: 'sh', minBackfill: 900 },
  '159509': { code: '159509', name: '纳指科技ETF', market: 'sz', minBackfill: 480 },
};

const DAILY_TTL_MS = 30 * 60 * 1000;
const INTRADAY_LIVE_TTL_MS = 3 * 60 * 1000;
const INTRADAY_IDLE_TTL_MS = 30 * 60 * 1000;
const STALE_RETRY_TTL_MS = 60 * 1000;
const CN_DAILY_CLOSE_MIN = 15 * 60 + 5;

const memCache = new Map();
const inflight = new Map();

function getBjtNow() {
  const now = new Date();
  const bjt = new Date(now.getTime() + 8 * 3600 * 1000);
  const date = bjt.toISOString().slice(0, 10);
  const min = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
  const dow = bjt.getUTCDay();
  const isTrading = dow >= 1 && dow <= 5 && min >= 555 && min <= 910;
  return { date, min, dow, isTrading };
}

async function fetchText(url, headers = {}) {
  const isBad = (txt) => !txt || /^\s*</.test(String(txt));
  let e1;
  try {
    const txt = await curlGet(url, { timeout: 12, headers });
    if (!isBad(txt)) return txt;
    e1 = new Error('返回 HTML/空响应');
  } catch (e) {
    e1 = e;
  }
  try {
    const txt = await fetchGet(url, { timeout: 12, headers });
    if (!isBad(txt)) return txt;
    throw new Error('返回 HTML/空响应');
  } catch (e2) {
    throw new Error(`${e1.message} / ${e2.message}`);
  }
}

function expectedLatestCnDailyDate(nowMs = Date.now()) {
  const bjt = new Date(nowMs + 8 * 3600 * 1000);
  const today = bjt.toISOString().slice(0, 10);
  const min = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
  if (isCnTradingDay(today) && min >= CN_DAILY_CLOSE_MIN) return today;
  return prevCnTradingDate(today) || today;
}

function deriveEtfAdjust(bars) {
  let qfq = 0;
  let raw = 0;
  for (const b of (Array.isArray(bars) ? bars : [])) {
    if (b && b.source === 'tencent-qfq') qfq += 1;
    else if (b && b.source === 'sina-raw') raw += 1;
  }
  return raw > 0 && raw >= qfq ? 'raw' : 'qfq';
}

function selectEtfFallbackRows(existing, fallback) {
  const arr = Array.isArray(fallback) ? fallback : [];
  const hasQfqHistory = (Array.isArray(existing) ? existing : []).some((b) => b && b.source === 'tencent-qfq');
  if (hasQfqHistory && existing.length) {
    const lastDate = String(existing[existing.length - 1].date || '');
    return arr.filter((b) => b && b.date > lastDate);
  }
  return arr;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 1. ETF 前复权日线（腾讯 qfq 分页回补 + 新浪兜底） ---------- */

async function fetchTencentQfqDailyPage(marketCode, startDate, endDate, limit = 640) {
  const param = startDate && endDate
    ? `${marketCode},day,${startDate},${endDate},${limit},qfq`
    : `${marketCode},day,,,${limit},qfq`;
  const url = `https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=${encodeURIComponent(param)}`;
  const txt = await fetchText(url, { Referer: 'https://gu.qq.com' });
  const j = JSON.parse(txt);
  const node = j && j.data && j.data[marketCode];
  const raw = (node && (node.qfqday || node.day)) || [];
  const out = [];
  for (const r of raw) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const date = String(r[0] || '').slice(0, 10);
    const open = Number(r[1]);
    const close = Number(r[2]);
    const high = Number(r[3]);
    const low = Number(r[4]);
    const volLots = Number(r[5]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(close) || close <= 0) continue;
    out.push({
      date,
      open: Number.isFinite(open) && open > 0 ? open : close,
      high: Number.isFinite(high) && high > 0 ? Math.max(high, open, close) : Math.max(open, close),
      low: Number.isFinite(low) && low > 0 ? Math.min(low, open, close) : Math.min(open, close),
      close,
      volume: Number.isFinite(volLots) && volLots >= 0 ? Math.round(volLots * 100) : null,
    });
  }
  return out;
}

async function fetchSinaDailyFallback(marketCode, datalen = 1023) {
  const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${marketCode}&scale=240&ma=no&datalen=${datalen}`;
  const txt = await fetchText(url, { Referer: 'https://finance.sina.com.cn' });
  const arr = JSON.parse(txt);
  if (!Array.isArray(arr)) return [];
  return arr.map((r) => ({
    date: String(r.day || '').slice(0, 10),
    open: Number(r.open),
    high: Number(r.high),
    low: Number(r.low),
    close: Number(r.close),
    volume: Number(r.volume),
  })).filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date) && Number.isFinite(b.close) && b.close > 0);
}

async function ensureEtfDailyBars(code, { force = false } = {}) {
  const meta = ETF_META[code];
  if (!meta) throw new Error(`不支持的 ETF 代码: ${code}`);
  const marketCode = `${meta.market}${code}`;
  let existing = db.barsGet(code, { freq: '1d', limit: 3500 });
  const latestFetched = existing.length ? Number(existing[existing.length - 1].fetchedAt || 0) : 0;
  const lastBarDate = existing.length ? String(existing[existing.length - 1].date || '') : '';
  const expectedDate = expectedLatestCnDailyDate();
  const laggingExpectedDay = existing.length >= meta.minBackfill && lastBarDate < expectedDate;
  const retryCooldownOk = !laggingExpectedDay || (Date.now() - latestFetched) < 60 * 1000;
  const fresh = !force && existing.length >= meta.minBackfill
    && (Date.now() - latestFetched) < 6 * 3600 * 1000
    && retryCooldownOk;
  if (fresh) {
    return { bars: existing, adjust: deriveEtfAdjust(existing), stale: !!lastBarDate && lastBarDate < expectedDate };
  }

  let adjust = 'qfq';
  try {
    if (existing.length < meta.minBackfill) {
      // 分页回补历史前复权（最多 4 页，每页间隔 150ms）
      let all = [];
      let endDate = '';
      for (let page = 0; page < 4; page++) {
        const startDate = page === 0 ? '' : '2016-01-01';
        const rows = await fetchTencentQfqDailyPage(marketCode, startDate, endDate, 640);
        if (!rows.length) break;
        all = rows.concat(all);
        const firstD = rows[0].date;
        if (rows.length < 600 || firstD <= '2017-01-01') break;
        const prevD = new Date(Date.parse(firstD + 'T00:00:00Z') - 86400 * 1000).toISOString().slice(0, 10);
        endDate = prevD;
        await sleep(150);
      }
      if (!all.length) throw new Error('腾讯 qfq 历史为空');
      db.barsPut(code, all, { freq: '1d', source: 'tencent-qfq' });
    } else {
      // 日常只增量拉近 60 日
      const rows = await fetchTencentQfqDailyPage(marketCode, '', '', 60);
      if (!rows.length) throw new Error('腾讯 qfq 日线为空');
      db.barsPut(code, rows, { freq: '1d', source: 'tencent-qfq' });
    }
    existing = db.barsGet(code, { freq: '1d', limit: 3500 });
    if (!existing.length) throw new Error('日线为空');
    adjust = deriveEtfAdjust(existing);
    const lastDate = String(existing[existing.length - 1].date || '');
    return { bars: existing, adjust, stale: lastDate < expectedDate };
  } catch (e) {
    // 腾讯失败：已有本地库时也必须尝试新浪兜底，避免永久停在旧交易日
    try {
      const fb = await fetchSinaDailyFallback(marketCode, 1023);
      if (fb.length) {
        const rowsToPut = selectEtfFallbackRows(existing, fb);
        if (rowsToPut.length) db.barsPut(code, rowsToPut, { freq: '1d', source: 'sina-raw' });
        existing = db.barsGet(code, { freq: '1d', limit: 3500 });
        adjust = deriveEtfAdjust(existing);
        const lastDate = existing.length ? String(existing[existing.length - 1].date || '') : '';
        return { bars: existing, adjust, stale: !lastDate || lastDate < expectedDate };
      }
    } catch {}
    adjust = deriveEtfAdjust(existing);
    return { bars: existing, adjust, stale: true };
  }
}

/* ---------- 2. ETF 多周期分钟 K 线（15m/30m/60m：新浪主 + 腾讯备）与美股分钟 K 线（新浪美股） ---------- */

const VALID_FREQS = new Set(['1d', '15m', '30m', '60m']);
const FREQ_SCALE = { '15m': 15, '30m': 30, '60m': 60 };

async function fetchSinaAshareMin(marketCode, scale = 15, datalen = 1023) {
  const url = `https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=${marketCode}&scale=${scale}&ma=no&datalen=${datalen}`;
  const txt = await fetchText(url, { Referer: 'https://finance.sina.com.cn' });
  const arr = JSON.parse(txt);
  if (!Array.isArray(arr)) return [];
  return arr.map(core.parseSina15mRow).filter(Boolean);
}

async function fetchTencentAshareMin(marketCode, scale = 15, datalen = 320) {
  const mKey = `m${scale}`;
  const url = `https://ifzq.gtimg.cn/appstock/app/kline/mkline?param=${encodeURIComponent(`${marketCode},${mKey},,${datalen}`)}`;
  const txt = await fetchText(url, { Referer: 'https://gu.qq.com' });
  const j = JSON.parse(txt);
  const rows = j && j.data && j.data[marketCode] && j.data[marketCode][mKey];
  if (!Array.isArray(rows)) return [];
  return rows.map(core.parseTencent15mRow).filter(Boolean);
}

async function fetchSinaUsMin(symbol, scale = 15) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp_v2.php/var%20_x=/US_MinKService.getMinK?symbol=${encodeURIComponent(symbol)}&type=${scale}&___qn=3`;
  const txt = await fetchText(url, { Referer: 'https://finance.sina.com.cn', 'User-Agent': 'Mozilla/5.0' });
  const s = txt.indexOf('[');
  const e = txt.lastIndexOf(']');
  if (s < 0 || e <= s) return [];
  const arr = JSON.parse(txt.slice(s, e + 1));
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const r of arr) {
    if (!r || !r.d) continue;
    const td = String(r.d).trim().slice(0, 16);
    const close = Number(r.c);
    if (td.length < 16 || !Number.isFinite(close) || close <= 0) continue;
    const open = Number(r.o);
    const high = Number(r.h);
    const low = Number(r.l);
    const vol = Number(r.v);
    out.push({
      date: td,
      trade_date: td,
      open: Number.isFinite(open) && open > 0 ? open : close,
      high: Number.isFinite(high) && high > 0 ? Math.max(high, open, close) : Math.max(open, close),
      low: Number.isFinite(low) && low > 0 ? Math.min(low, open, close) : Math.min(open, close),
      close,
      volume: Number.isFinite(vol) && vol >= 0 ? vol : null,
    });
  }
  return out;
}

async function ensureUsIntradayBars(symbol, freq, { force = false } = {}) {
  const scale = FREQ_SCALE[freq] || 15;
  let existing = db.barsGet(symbol, { freq, limit: 2500 });
  const latestFetched = existing.length ? Number(existing[existing.length - 1].fetched_at || 0) : 0;
  if (!force && existing.length >= 200 && (Date.now() - latestFetched) < 15 * 60 * 1000) {
    return { bars: existing, stale: false };
  }
  try {
    const rows = await fetchSinaUsMin(symbol, scale);
    if (rows.length) {
      db.barsPut(symbol, rows, { freq, source: `sina-us-${freq}` });
      existing = db.barsGet(symbol, { freq, limit: 2500 });
      return { bars: existing, stale: false };
    }
  } catch {}
  return { bars: existing, stale: true };
}

async function ensureEtfIntradayBars(code, freq, { force = false } = {}) {
  const meta = ETF_META[code];
  if (!meta) return { bars: [], stale: true };
  const scale = FREQ_SCALE[freq] || 15;
  const marketCode = `${meta.market}${code}`;
  let existing = db.barsGet(code, { freq, limit: 2500 });
  const latestFetched = existing.length ? Number(existing[existing.length - 1].fetched_at || 0) : 0;
  const bjt = getBjtNow();
  const maxAge = bjt.isTrading ? 5 * 60 * 1000 : 30 * 60 * 1000;
  if (!force && existing.length >= 200 && (Date.now() - latestFetched) < maxAge) {
    return { bars: existing, stale: false };
  }
  const datalen = existing.length < 300 ? 1023 : 48;
  try {
    const rows = await fetchSinaAshareMin(marketCode, scale, datalen);
    if (rows.length) {
      db.barsPut(code, rows, { freq, source: `sina-${freq}` });
      existing = db.barsGet(code, { freq, limit: 2500 });
      return { bars: existing, stale: false };
    }
  } catch {}
  try {
    const rows = await fetchTencentAshareMin(marketCode, scale, existing.length < 300 ? 320 : 48);
    if (rows.length) {
      db.barsPut(code, rows, { freq, source: `tencent-${freq}` });
      existing = db.barsGet(code, { freq, limit: 2500 });
      return { bars: existing, stale: false };
    }
  } catch {}
  return { bars: existing, stale: true };
}

async function refreshEtf15mBars(code, { backfill = false } = {}) {
  const meta = ETF_META[code];
  if (!meta) return { count: 0, source: '' };
  const marketCode = `${meta.market}${code}`;
  const existing = db.barsGet(code, { freq: '15m', limit: 2500 });
  const needFull = backfill || existing.length < 300;
  const datalen = needFull ? 1023 : 48;

  try {
    const rows = await fetchSinaAshareMin(marketCode, 15, datalen);
    if (rows.length) {
      db.barsPut(code, rows, { freq: '15m', source: 'sina-15m' });
      return { count: rows.length, source: 'sina' };
    }
  } catch {}

  try {
    const rows = await fetchTencentAshareMin(marketCode, 15, needFull ? 320 : 48);
    if (rows.length) {
      db.barsPut(code, rows, { freq: '15m', source: 'tencent-15m' });
      return { count: rows.length, source: 'tencent' };
    }
  } catch {}
  return { count: 0, source: 'stale' };
}

async function refreshAllEtf15m({ backfill = false } = {}) {
  const out = {};
  for (const code of Object.keys(ETF_META)) {
    out[code] = await refreshEtf15mBars(code, { backfill });
    await sleep(300);
  }
  return out;
}

/* ---------- 3. 读取 V2 缓存与溢价走廊（严格只读，不重算 V2） ---------- */

function readV2Context(code) {
  const row = db.kvGet('etf');
  const val = row && row.value;
  if (!val) return { v2: null, premiumOverlay: null, spotPrice: null, prevClose: null };
  const fcV2 = val.forecastV2 || null;
  const etfItem = Array.isArray(val.etfs) ? val.etfs.find((e) => e && e.code === code) : null;
  const v2Item = fcV2 && Array.isArray(fcV2.items) ? fcV2.items.find((x) => x && x.code === code) : null;
  const v2Live = fcV2 && fcV2.live && Array.isArray(fcV2.live.items)
    ? fcV2.live.items.find((x) => x && x.code === code)
    : null;

  const spotPrice = etfItem && Number.isFinite(Number(etfItem.price)) ? Number(etfItem.price) : null;
  const prevClose = etfItem && Number.isFinite(Number(etfItem.prevClose)) ? Number(etfItem.prevClose) : null;

  let v2 = null;
  if (v2Item) {
    v2 = {
      adjEstPct: v2Item.adjEstPct ?? null,
      estLowPct: v2Item.estLowPct ?? null,
      estHighPct: v2Item.estHighPct ?? null,
      adjClosePct: v2Item.adjClosePct ?? null,
      closeLowPct: v2Item.closeLowPct ?? null,
      closeHighPct: v2Item.closeHighPct ?? null,
      adjLivePct: v2Live ? (v2Live.adjLivePct ?? null) : null,
      liveLowPct: v2Live ? (v2Live.liveLowPct ?? null) : null,
      liveHighPct: v2Live ? (v2Live.liveHighPct ?? null) : null,
      halted: !!v2Item.halted,
      pendingResume: !!v2Item.pendingResume,
      resumedFromHalt: !!v2Item.resumedFromHalt,
      haltMinutesToday: v2Item.haltMinutesToday ?? null,
      usHolidayClosed: !!(fcV2 && fcV2.usHolidayClosed),
    };
  }

  let premiumOverlay = null;
  if (v2Item && v2Item.corridor) {
    const premPct = Number.isFinite(Number(v2Item.premiumPct)) ? Number(v2Item.premiumPct) : null;
    const iopv = etfItem && Number.isFinite(Number(etfItem.iopv)) && Number(etfItem.iopv) > 0
      ? Number(etfItem.iopv)
      : (spotPrice && premPct != null ? spotPrice / (1 + premPct / 100) : null);
    const ceiling = v2Item.corridor.ceiling;
    const warnLine = v2Item.corridor.warnLine;
    const ceilingPrice = iopv && Number.isFinite(ceiling) ? Math.round(iopv * (1 + ceiling / 100) * 1000) / 1000 : null;
    const alert = premPct != null && premPct >= ceiling
      ? 'ceiling'
      : premPct != null && premPct >= warnLine
        ? 'warn'
        : 'normal';
    premiumOverlay = {
      premiumPct: premPct,
      warnLine,
      ceiling,
      ceilingPrice,
      alert,
      iopvAvailable: !!(etfItem && Number.isFinite(Number(etfItem.iopv)) && Number(etfItem.iopv) > 0),
      source: 'forecastV2.items',
    };
  }

  return { v2, premiumOverlay, spotPrice, prevClose };
}

/* ---------- 4. 对外主服务方法 ---------- */

async function getKlineAnalog({ symbol = 'QQQ', freq = '1d', window = 30, horizon = CFG.daily.defaultHorizon, force = false } = {}) {
  const sym = String(symbol || 'QQQ').toUpperCase();
  const fr = VALID_FREQS.has(String(freq)) ? String(freq) : '1d';
  const win = CFG.daily.windows.includes(Number(window)) ? Number(window) : CFG.daily.defaultWindow;
  const hor = CFG.daily.horizons.includes(Number(horizon)) ? Number(horizon) : CFG.daily.defaultHorizon;
  const key = `kline-analog:${sym}:${fr}:${win}:${hor}`;
  const ttl = fr === '1d' ? DAILY_TTL_MS : 10 * 60 * 1000;

  const hit = memCache.get(key);
  const hitTtl = hit && hit.data && hit.data.stale ? STALE_RETRY_TTL_MS : ttl;
  if (!force && hit && (Date.now() - hit.at) < hitTtl) {
    return { ...hit.data, cached: true };
  }
  if (inflight.has(key)) return inflight.get(key);

  const p = (async () => {
    try {
      let bars;
      let stale = false;
      if (fr === '1d') {
        bars = db.barsGet(sym, { freq: '1d', limit: 5500 });
        if (bars.length < 120 || force) {
          try {
            const hubRes = await marketHub.getDailyBars(sym, { minRows: 60, range: '5y', force });
            const freshBars = db.barsGet(sym, { freq: '1d', limit: 5500 });
            const hubRows = (hubRes && Array.isArray(hubRes.rows)) ? hubRes.rows : [];
            if (freshBars.length >= bars.length && freshBars.length >= hubRows.length) {
              bars = freshBars;
            } else if (hubRows.length > bars.length) {
              bars = hubRows;
            }
            stale = !!(hubRes && hubRes.stale);
          } catch {
            stale = bars.length > 0;
          }
        }
      } else {
        const fetched = await ensureUsIntradayBars(sym, fr, { force });
        bars = fetched.bars;
        stale = fetched.stale;
      }
      const res = core.analyzeDailyAnalog(bars, {
        symbol: sym,
        freq: fr,
        window: win,
        horizon: hor,
        currency: ETF_META[sym] ? 'CNY' : 'USD',
        decimals: ETF_META[sym] ? 3 : 2,
      });
      if (!res.ok) throw new Error(res.error || '分析失败');
      const calRow = fr === '1d' ? db.kvGet(`kline-analog-calibration:${sym}:${win}:${hor}`) : null;
      res.calibration = (calRow && calRow.value) || null;
      res.stale = stale;
      res.updatedAt = new Date().toISOString();
      memCache.set(key, { at: Date.now(), data: res });
      db.kvSet(key, res);
      return res;
    } catch (e) {
      const old = hit ? hit.data : (db.kvGet(key)?.value || null);
      if (old) return { ...old, stale: true, error: e.message };
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

async function getEtfAnalog({ code = '513300', mode = 'daily', freq = '1d', window = 30, horizon = CFG.daily.defaultHorizon, withPremium = false, force = false } = {}) {
  const c = ETF_META[String(code)] ? String(code) : '513300';
  const m = mode === '15m' ? '15m' : 'daily';
  const fr = VALID_FREQS.has(String(freq)) ? String(freq) : '1d';
  const win = CFG.daily.windows.includes(Number(window)) ? Number(window) : CFG.daily.defaultWindow;
  const hor = CFG.daily.horizons.includes(Number(horizon)) ? Number(horizon) : CFG.daily.defaultHorizon;
  const wp = !!(withPremium && m === 'daily' && fr === '1d');
  const key = m === '15m' ? `etf-analog:${c}:15m` : `etf-analog:${c}:daily:${fr}:${win}:${hor}${wp ? ':wp' : ''}`;
  const bjt = getBjtNow();
  const ttl = (m === '15m' || fr !== '1d') ? (bjt.isTrading ? INTRADAY_LIVE_TTL_MS : INTRADAY_IDLE_TTL_MS) : DAILY_TTL_MS;

  const hit = memCache.get(key);
  const hitTtl = hit && hit.data && hit.data.stale ? STALE_RETRY_TTL_MS : ttl;
  if (!force && hit && (Date.now() - hit.at) < hitTtl) {
    return { ...hit.data, cached: true };
  }
  if (inflight.has(key)) return inflight.get(key);

  const p = (async () => {
    try {
      const { v2, premiumOverlay, spotPrice, prevClose } = readV2Context(c);

      if (m === 'daily') {
        let bars;
        let adjust = 'qfq';
        let stale = false;
        if (fr === '1d') {
          const got = await ensureEtfDailyBars(c, { force });
          bars = got.bars;
          adjust = got.adjust;
          stale = got.stale;
        } else {
          const got = await ensureEtfIntradayBars(c, fr, { force });
          bars = got.bars;
          adjust = fr;
          stale = got.stale;
        }
        const res = core.analyzeDailyAnalog(bars, {
          symbol: c,
          freq: fr,
          window: win,
          horizon: hor,
          currency: 'CNY',
          decimals: 3,
        });
        if (!res.ok) throw new Error(res.error || 'ETF 相似 K 线分析失败');
        res.code = c;
        res.name = ETF_META[c].name;
        res.adjust = adjust;
        res.premiumOverlay = premiumOverlay;
        if (wp) {
          try {
            const pHor = hor <= 5 ? 5 : 10;
            const [premAn, qqqAn] = await Promise.all([
              premiumAnalog.getPremiumAnalog({ code: c, window: 10, horizon: pHor, force }),
              getKlineAnalog({ symbol: 'QQQ', freq: '1d', window: win, horizon: hor, force: false }).catch(() => null),
            ]);
            const joint = premCore.buildOrthogonalJointForecast({ etfAnalog: res, qqqAnalog: qqqAn, premAnalog: premAn });
            if (joint) {
              res.premiumJoint = joint;
              res.premiumSub = {
                history: premAn.history,
                corridor: premAn.corridor,
                levels: premAn.levels,
                verdict: premAn.verdict,
                ou: premAn.ou,
                paths: premAn.paths,
              };
            }
          } catch { /* 溢价叠加降级为空，不影响主图价格推演 */ }
        }
        if (premiumOverlay && (premiumOverlay.alert === 'warn' || premiumOverlay.alert === 'ceiling') && res.forecast?.stats?.edgePp > 0) {
          res.forecast.notes.unshift(`技术形态偏多，但当前溢价 ${premiumOverlay.premiumPct}% 已进入${premiumOverlay.alert === 'ceiling' ? '天花板' : '警戒'}区，上行空间受杀溢价压制`);
        }
        if (c === '159509' && fr === '1d') {
          res.forecast.notes.push(`159509 上市时间较短（当前样本池 ${res.samplePoolSize} 日），历史匹配深度弱于 513100`);
        }
        const calRow = fr === '1d' ? db.kvGet(`kline-analog-calibration:${c}:${win}:${hor}`) : null;
        res.calibration = (calRow && calRow.value) || null;
        res.stale = !!stale;
        res.updatedAt = new Date().toISOString();
        memCache.set(key, { at: Date.now(), data: res });
        db.kvSet(key, res);
        return res;
      }

      // mode === '15m'：只读本地库；库空或 force=1 时拉取一次
      let ownBars = db.barsGet(c, { freq: '15m', limit: 2500 });
      if (force || ownBars.length < 30) {
        await refreshEtf15mBars(c, { backfill: ownBars.length < 300 });
        ownBars = db.barsGet(c, { freq: '15m', limit: 2500 });
      }
      const peerBarsMap = {};
      for (const peer of (CFG.intraday15m.peerPool[c] || [])) {
        let pb = db.barsGet(peer, { freq: '15m', limit: 2500 });
        if (pb.length < 30) {
          await refreshEtf15mBars(peer, { backfill: true });
          pb = db.barsGet(peer, { freq: '15m', limit: 2500 });
        }
        peerBarsMap[peer] = pb;
      }

      const res = core.analyzeIntraday15m(ownBars, {
        code: c,
        decimals: 3,
        bjtMin: bjt.min,
        v2,
        spotPrice,
        prevClose,
        peerBarsMap,
      });
      if (!res.ok) throw new Error(res.error || '15m 分析失败');
      res.name = ETF_META[c].name;
      res.premiumOverlay = premiumOverlay;
      // 附带 Shadow 统计（只读）
      const shRow = db.kvGet('etf-analog15m-shadow');
      res.shadowSummary = (shRow && shRow.value && shRow.value.summary && shRow.value.summary[c]) || null;
      res.stale = false;
      res.updatedAt = new Date().toISOString();
      memCache.set(key, { at: Date.now(), data: res });
      db.kvSet(key, res);
      return res;
    } catch (e) {
      const old = hit ? hit.data : (db.kvGet(key)?.value || null);
      if (old) return { ...old, stale: true, error: e.message };
      throw e;
    } finally {
      inflight.delete(key);
    }
  })();
  inflight.set(key, p);
  return p;
}

/**
 * 供 lib/etf.js 调 buildAndPersistForecastV2 之前同步调用（严格防自激：只读本地 market_bars，零网络，零读取 V2 输出）。
 */
function computeRawAnalog15mByCode({ bjtDate, bjtMin, spotByCode = {}, prevCloseByCode = {}, haltMap = {} } = {}) {
  const out = {};
  for (const code of Object.keys(ETF_META)) {
    try {
      const ownBars = db.barsGet(code, { freq: '15m', limit: 2500 });
      if (ownBars.length < 30) {
        out[code] = { available: false, status: 'no_15m_history' };
        continue;
      }
      const peerBarsMap = {};
      for (const peer of (CFG.intraday15m.peerPool[code] || [])) {
        peerBarsMap[peer] = db.barsGet(peer, { freq: '15m', limit: 2500 });
      }
      const ht = haltMap[code] || {};
      const res = core.analyzeIntraday15m(ownBars, {
        code,
        tradeDate: bjtDate,
        bjtMin,
        spotPrice: spotByCode[code] ?? null,
        prevClose: prevCloseByCode[code] ?? null,
        v2: null, // ★ 严格传 null，杜绝把 V2 输出喂回 V2 构成自激循环
        peerBarsMap,
      });
      if (!res.ok) {
        out[code] = { available: false, status: 'calc_error' };
        continue;
      }
      out[code] = {
        available: !ht.halted && res.elapsedBars >= CFG.intraday15m.shadowMinElapsedBars && res.forecast.rawEndRetPct != null,
        rawResidualPct: res.forecast.rawEndRetPct,
        elapsedBars: res.elapsedBars,
        matchedDays: res.forecast.hits,
        ess: res.forecast.ess,
        avgScore: res.forecast.avgScore,
        upProbPct: res.forecast.upProbPct,
        template: res.template,
      };
    } catch {
      out[code] = { available: false, status: 'error' };
    }
  }
  return out;
}

/** 记录 Shadow 观测日志并结算昨日反事实 MAE 对比（保留 60 天） */
function recordShadowObservation({ bjtDate, slot, forecastV2, analog15mByCode, etfs }) {
  if (!bjtDate || !slot || !analog15mByCode) return;
  try {
    const row = db.kvGet('etf-analog15m-shadow');
    const store = (row && row.value && typeof row.value === 'object') ? row.value : { entries: [], summary: {} };
    if (!Array.isArray(store.entries)) store.entries = [];
    const liveItems = forecastV2 && forecastV2.live && Array.isArray(forecastV2.live.items) ? forecastV2.live.items : [];
    const etfMap = new Map((Array.isArray(etfs) ? etfs : []).map((e) => [e.code, e]));

    for (const code of Object.keys(ETF_META)) {
      const a = analog15mByCode[code];
      const live = liveItems.find((x) => x.code === code);
      const etf = etfMap.get(code);
      if (!a || !a.available || !live || !Number.isFinite(live.adjLivePct)) continue;
      const key = `${bjtDate}|${slot}|${code}`;
      if (store.entries.some((e) => e.key === key)) continue;
      store.entries.push({
        key,
        date: bjtDate,
        slot,
        code,
        spot: etf ? etf.price : null,
        rawSignalPct: a.rawResidualPct,
        v2AdjLivePct: live.adjLivePct,
        actualClosePct: null,
      });
    }

    // 结算历史未结算条目（从日线/当前收盘回填）
    for (const e of store.entries) {
      if (e.actualClosePct != null || e.date >= bjtDate) continue;
      const bars = db.barsGet(e.code, { freq: '1d', limit: 30 });
      const idx = bars.findIndex((b) => b.date === e.date);
      if (idx > 0) {
        e.actualClosePct = Math.round(((bars[idx].close / bars[idx - 1].close) - 1) * 10000) / 100;
      }
    }

    // 保留近 60 天
    const cutoff = new Date(Date.now() - 60 * 86400 * 1000).toISOString().slice(0, 10);
    store.entries = store.entries.filter((e) => e.date >= cutoff);

    // 汇总反事实 MAE 对比（假设权重 0.12）
    const summary = {};
    for (const code of Object.keys(ETF_META)) {
      const settled = store.entries.filter((e) => e.code === code && e.actualClosePct != null);
      const days = new Set(settled.map((e) => e.date)).size;
      if (settled.length) {
        let baseMae = 0;
        let cfMae = 0;
        let dirHits = 0;
        for (const s of settled) {
          baseMae += Math.abs(s.v2AdjLivePct - s.actualClosePct);
          const cf = s.v2AdjLivePct + 0.12 * s.rawSignalPct;
          cfMae += Math.abs(cf - s.actualClosePct);
          if ((s.rawSignalPct >= 0 && s.actualClosePct >= 0) || (s.rawSignalPct < 0 && s.actualClosePct < 0)) dirHits += 1;
        }
        baseMae /= settled.length;
        cfMae /= settled.length;
        const maeImprovePct = baseMae > 0 ? Math.round(((baseMae - cfMae) / baseMae) * 1000) / 10 : 0;
        summary[code] = {
          days,
          obs: settled.length,
          baseMae: Math.round(baseMae * 100) / 100,
          cfMae: Math.round(cfMae * 100) / 100,
          maeImprovePct,
          dirHitPct: Math.round((dirHits / settled.length) * 1000) / 10,
          readyToPromote: days >= 20 && maeImprovePct >= 5 && (dirHits / settled.length) >= 0.55,
        };
      }
    }
    store.summary = summary;
    store.updatedAt = new Date().toISOString();
    db.kvSet('etf-analog15m-shadow', store);
  } catch {}
}

module.exports = {
  ETF_META,
  expectedLatestCnDailyDate,
  deriveEtfAdjust,
  selectEtfFallbackRows,
  getKlineAnalog,
  getEtfAnalog,
  ensureEtfDailyBars,
  refreshEtf15mBars,
  refreshAllEtf15m,
  computeRawAnalog15mByCode,
  recordShadowObservation,
};
