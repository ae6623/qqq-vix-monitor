'use strict';

/**
 * 资金流与仓位 · CFTC 全球资产投机资金持仓（TFF Futures Only · Leveraged Funds）。
 *
 * 近 5 年 CFTC 官方年度 ZIP，按年缓存（历史已封账年份 30 天、当年 6 小时），
 * 聚合快照 6 小时；Socrata 仅在年度数据不足时兜底；上游失败沿用旧快照并标 stale。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { fetchZipYearStrict, fetchSocrata } = require('./cftc');

const KV_KEY = 'cftc-speculative-v1';
const YEAR_KEY_PREFIX = 'cftc-tff-year-';
const TTL_MS = 6 * 60 * 60 * 1000;
const HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const YEARS_BACK = 5;
const HIST_SHORT = 52;
const HIST_LONG = 260;
const FALLBACK_MIN_ROWS = 220;
const SCOPE = 'Leveraged Funds · TFF Futures Only';

const ASSETS = [
  { id: 'ndx', name: '纳斯达克100', subName: 'NASDAQ-100 CONSOLIDATED · CME', codes: ['20974+', '209742'], hasFiveYearPct: false },
  { id: 'spx', name: '标普500', subName: 'S&P 500 CONSOLIDATED · CME', codes: ['13874+', '13874A'], hasFiveYearPct: false },
  { id: 'btc', name: 'BTC', subName: 'BITCOIN · CME', codes: ['133741'], hasFiveYearPct: true },
  { id: 'ust10y', name: '10年期美债', subName: 'UST 10Y NOTE · CBOT', codes: ['043602'], hasFiveYearPct: true },
];
const RAW_CODES = new Set(ASSETS.reduce((acc, a) => acc.concat(a.codes), []));

const round1 = (n) => {
  const r = Math.round(n * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};
const round2 = (n) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
};
const byDate = (a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0);

function shortErr(e) {
  const msg = String((e && e.message) || e || '未知错误').replace(/\s+/g, ' ').trim();
  return msg.length > 140 ? `${msg.slice(0, 137)}...` : msg;
}

function fmtInt(n) {
  if (n == null || !Number.isFinite(Number(n))) return '--';
  return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function fmtSigned(n) {
  if (n == null || !Number.isFinite(Number(n))) return '--';
  const v = Math.round(Number(n));
  return `${v > 0 ? '+' : ''}${fmtInt(v)}`;
}

function pct5y(val, arr) {
  if (!Array.isArray(arr) || !arr.length || val == null || !Number.isFinite(Number(val))) return null;
  const v = Number(val);
  return round1((arr.filter((x) => x <= val).length / arr.length) * 100);
}

function verdictOf(curLong, curShort, curNet, prevLong, prevShort, prevNet, dLong, dShort, dNet) {
  const action = `多头${dLong >= 0 ? '增仓' : '减仓'}、空头${dShort >= 0 ? '增仓' : '减仓'}；`;
  let state;
  if (prevNet >= 0 && curNet < 0) state = '净多转净空';
  else if (prevNet < 0 && curNet >= 0) state = '净空转净多';
  else if (curNet >= 0) state = dNet >= 0 ? '净多扩大' : '净多收窄';
  else state = dNet <= 0 ? '净空扩大' : '净空收窄';
  return action + state;
}

/** 纯函数：由按日期升序的周度行计算单个标的结果 */
function computeAsset(asset, contractCode, rows) {
  if (!Array.isArray(rows) || rows.length < 2) throw new Error(`${asset.name}: 周度样本不足`);
  const cur = rows[rows.length - 1];
  const prev = rows[rows.length - 2];
  const long = Number(cur.long) || 0;
  const short = Number(cur.short) || 0;
  const prevLong = Number(prev.long) || 0;
  const prevShort = Number(prev.short) || 0;
  const net = long - short;
  const prevNet = prevLong - prevShort;
  const dLong = long - prevLong;
  const dShort = short - prevShort;
  const dNet = net - prevNet;
  const oiChgPct = Number(prev.oi) > 0 ? round2(((Number(cur.oi) / Number(prev.oi)) - 1) * 100) : null;

  const hist5y = rows.slice(-HIST_LONG);
  const hist52 = rows.slice(-HIST_SHORT);
  const longs = hist5y.map((r) => Number(r.long) || 0);
  const shorts = hist5y.map((r) => Number(r.short) || 0);
  const nets = hist5y.map((r) => (Number(r.long) || 0) - (Number(r.short) || 0));

  let pct = { long: null, short: null, net: null };
  if (asset.hasFiveYearPct) {
    pct = {
      long: pct5y(long, longs),
      short: pct5y(short, shorts),
      net: pct5y(net, nets),
    };
  }

  const lowRank = 1 + nets.filter((v) => v < net).length;
  const highRank = 1 + nets.filter((v) => v > net).length;
  let subNote;
  if (asset.hasFiveYearPct && lowRank <= 5) subNote = `净头寸近5年第${lowRank}低`;
  else if (asset.hasFiveYearPct && highRank <= 5) subNote = `净头寸近5年第${highRank}高`;
  else if (oiChgPct != null && Math.abs(oiChgPct) >= 15) {
    subNote = `未平仓量${oiChgPct > 0 ? '上升' : '下降'}${Math.abs(oiChgPct).toFixed(2)}%`;
  } else subNote = `上期净头寸 ${fmtSigned(prevNet)} 手`;

  return {
    item: {
      id: asset.id,
      name: asset.name,
      subName: asset.subName,
      contractCode,
      verdict: verdictOf(long, short, net, prevLong, prevShort, prevNet, dLong, dShort, dNet),
      subNote,
      long,
      short,
      net,
      dLong,
      dShort,
      dNet,
      hasFiveYearPct: !!asset.hasFiveYearPct,
      pct5y: pct,
      hist52: hist52.map((r) => {
        const l = Number(r.long) || 0;
        const s = Number(r.short) || 0;
        return { d: r.d, net: l - s, long: l, short: s, oi: Number(r.oi) || 0 };
      }),
    },
    curDate: cur.d,
    prevDate: prev.d,
  };
}

/* ---------------- 年度分片缓存 ---------------- */

const yearKey = (year) => `${YEAR_KEY_PREFIX}${year}`;

function readYearCache(year) {
  try {
    const row = db.kvGet(yearKey(year));
    if (!row || !Array.isArray(row.value)) return null;
    return { rows: row.value, at: Number(row.updatedAt) || 0 };
  } catch {
    return null;
  }
}

function writeYearCache(year, rows) {
  try { db.kvSet(yearKey(year), rows); } catch { /* ignore */ }
}

function sanitizeRawRows(raw, onlyCodes = RAW_CODES) {
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const code = String((r && r.code) || '').trim();
    const d = String((r && r.d) || '').slice(0, 10);
    if (!onlyCodes.has(code) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const lfLong = Number(r.lfLong);
    const lfShort = Number(r.lfShort);
    const oi = Number(r.oi);
    out.push({
      code,
      d,
      lfLong: Number.isFinite(lfLong) ? lfLong : 0,
      lfShort: Number.isFinite(lfShort) ? lfShort : 0,
      oi: Number.isFinite(oi) ? oi : 0,
    });
  }
  return out;
}

async function loadYear(year, { currentYear, force, persist, fetchYearFn, now }) {
  const cached = persist ? readYearCache(year) : null;
  const isCurrent = year === currentYear;
  const ttl = isCurrent ? TTL_MS : HISTORY_TTL_MS;
  const age = cached && cached.at ? now - cached.at : Infinity;
  const bypass = force && isCurrent;
  if (cached && cached.rows.length && !bypass && age < ttl) {
    return { year, rows: cached.rows, stale: false };
  }
  try {
    const raw = await fetchYearFn(year);
    const rows = sanitizeRawRows(raw);
    if (!rows.length) throw new Error('无相关合约数据');
    if (persist) writeYearCache(year, rows);
    return { year, rows, stale: false };
  } catch (e) {
    if (cached && cached.rows.length) {
      return { year, rows: cached.rows, stale: true, error: `${year} 年 ZIP: ${shortErr(e)}（沿用旧缓存）` };
    }
    return { year, rows: [], stale: true, error: `${year} 年 ZIP: ${shortErr(e)}` };
  }
}

function addRawToMap(codeMap, rawRows) {
  for (const r of rawRows) {
    if (!codeMap.has(r.code)) codeMap.set(r.code, new Map());
    codeMap.get(r.code).set(r.d, {
      d: r.d,
      long: Number(r.lfLong) || 0,
      short: Number(r.lfShort) || 0,
      oi: Number(r.oi) || 0,
    });
  }
}

function rowsOf(codeMap, code) {
  const m = codeMap.get(code);
  if (!m) return [];
  return [...m.values()].sort(byDate);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i], i);
    }
  }
  const n = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: n }, () => worker()));
  return out;
}

/* ---------------- 采集与快照 ---------------- */

async function collect({
  prevSnapshot = null,
  fetchYearFn = fetchZipYearStrict,
  fetchSocrataFn = fetchSocrata,
  force = false,
  persist = true,
  now = Date.now(),
} = {}) {
  const currentYear = new Date(now).getFullYear();
  const years = [];
  for (let i = YEARS_BACK - 1; i >= 0; i--) years.push(currentYear - i);

  const results = await mapLimit(years, 2, (year) => loadYear(year, {
    currentYear, force, persist, fetchYearFn, now,
  }));
  const errors = [];
  let stale = false;
  const codeMap = new Map();
  for (const r of results) {
    if (r.error) errors.push(r.error);
    if (r.stale) stale = true;
    addRawToMap(codeMap, r.rows);
  }

  const pickFor = (asset) => {
    for (const code of asset.codes) {
      const rows = rowsOf(codeMap, code);
      if (rows.length >= 2) return { code, rows };
    }
    return null;
  };

  const minRowsFor = (asset) => (asset.hasFiveYearPct ? FALLBACK_MIN_ROWS : HIST_SHORT);
  const needFallback = [];
  for (const asset of ASSETS) {
    const pick = pickFor(asset);
    if (!pick || pick.rows.length < minRowsFor(asset)) needFallback.push(asset);
  }

  for (const asset of needFallback) {
    const minRows = minRowsFor(asset);
    for (const code of asset.codes) {
      const existing = rowsOf(codeMap, code);
      if (existing.length >= minRows) continue;
      try {
        const raw = await fetchSocrataFn(code, HIST_LONG);
        const rows = sanitizeRawRows(raw, new Set([code]));
        if (rows.length < 2) continue;
        if (!codeMap.has(code)) codeMap.set(code, new Map());
        const m = codeMap.get(code);
        for (const r of rows) {
          if (!m.has(r.d)) m.set(r.d, { d: r.d, long: r.lfLong, short: r.lfShort, oi: r.oi });
        }
        const got = pickFor(asset);
        if (got && got.code === code && got.rows.length >= minRows) break;
      } catch (e) {
        errors.push(`${code} Socrata: ${shortErr(e)}`);
      }
    }
  }

  const prevItems = new Map(
    (prevSnapshot && Array.isArray(prevSnapshot.items) ? prevSnapshot.items : []).map((it) => [it && it.id, it])
  );
  const items = [];
  const metas = [];
  for (const asset of ASSETS) {
    const pick = pickFor(asset);
    if (!pick) {
      const old = prevItems.get(asset.id);
      if (old) {
        items.push(old);
        stale = true;
        errors.push(`${asset.name}: 上游数据不足，沿用上次缓存`);
      } else {
        errors.push(`${asset.name}: 数据不足`);
      }
      continue;
    }
    try {
      const { item, curDate, prevDate } = computeAsset(asset, pick.code, pick.rows);
      items.push(item);
      metas.push({ curDate, prevDate });
    } catch (e) {
      const old = prevItems.get(asset.id);
      if (old) {
        items.push(old);
        stale = true;
        errors.push(`${asset.name}: ${shortErr(e)}，沿用上次缓存`);
      } else {
        errors.push(`${asset.name}: ${shortErr(e)}`);
      }
    }
  }

  if (!items.length) {
    const err = new Error(errors.join('；') || 'CFTC 投机持仓无有效数据');
    err.errors = errors;
    throw err;
  }

  let asOf = (prevSnapshot && prevSnapshot.asOf) || null;
  let prevDate = (prevSnapshot && prevSnapshot.prevDate) || null;
  if (metas.length) {
    metas.sort((a, b) => (a.curDate < b.curDate ? 1 : a.curDate > b.curDate ? -1 : 0));
    asOf = metas[0].curDate;
    prevDate = metas[0].prevDate;
  }

  const snapshot = {
    asOf,
    prevDate,
    scope: SCOPE,
    stale,
    updatedAt: new Date(now).toISOString(),
    items,
  };
  if (errors.length) snapshot.errors = [...new Set(errors)];
  return snapshot;
}

function emptySnapshot(error) {
  return {
    asOf: null,
    prevDate: null,
    scope: SCOPE,
    stale: true,
    updatedAt: new Date().toISOString(),
    items: [],
    errors: [`CFTC 投机持仓: ${shortErr(error)}`],
  };
}

function staleWithPrev(prevSnapshot, error) {
  if (prevSnapshot && Array.isArray(prevSnapshot.items) && prevSnapshot.items.length) {
    const errors = [...(prevSnapshot.errors || []), `CFTC 投机持仓: ${shortErr(error)}（沿用上次缓存）`];
    return { ...prevSnapshot, stale: true, errors: [...new Set(errors)] };
  }
  return emptySnapshot(error);
}

/* ---------------- 内存 + SQLite 快照缓存 ---------------- */

function readDisk() {
  try {
    const row = db.kvGet(KV_KEY);
    const snap = row && row.value;
    if (!snap || typeof snap !== 'object' || !Array.isArray(snap.items) || !snap.scope) return null;
    const at = Number(row.updatedAt) || Date.parse(snap.updatedAt) || 0;
    return { snapshot: snap, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeDisk(snapshot) {
  try { db.kvSet(KV_KEY, snapshot); } catch { /* ignore */ }
}

const cache = new MemCache('cftc-speculative', {
  ttl: TTL_MS,
  loader: async ({ force }) => {
    const disk = readDisk();
    if (!force && disk && Date.now() - disk.at < TTL_MS) return disk.snapshot;
    try {
      const snapshot = await collect({ prevSnapshot: disk && disk.snapshot, force });
      if (snapshot.items.length) writeDisk(snapshot);
      return snapshot;
    } catch (e) {
      return staleWithPrev(disk && disk.snapshot, e);
    }
  },
});

function warmupCftcSpeculative() {
  if (cache.has()) return true;
  const disk = readDisk();
  if (!disk || !disk.snapshot) return false;
  cache.value = disk.snapshot;
  cache.at = disk.at || Date.parse(disk.snapshot.updatedAt) || 0;
  return true;
}

async function getCftcSpeculative({ force = false } = {}) {
  if (!force) {
    if (!cache.has()) warmupCftcSpeculative();
    if (cache.has()) {
      const expired = Date.now() - cache.at >= TTL_MS;
      if (expired) cache.get({ force: false }).catch(() => {});
      return { ...cache.value, cached: true, stale: expired || !!cache.value.stale };
    }
  }
  try {
    const value = await cache.get({ force });
    return { ...value, cached: false, stale: !!value.stale };
  } catch (e) {
    const disk = readDisk();
    return { ...staleWithPrev(disk && disk.snapshot, e), cached: false, stale: true };
  }
}

module.exports = {
  getCftcSpeculative,
  warmupCftcSpeculative,
  collect,
  computeAsset,
  pct5y,
  verdictOf,
  fmtSigned,
  emptySnapshot,
  staleWithPrev,
  ASSETS,
  KV_KEY,
  TTL_MS,
  HISTORY_TTL_MS,
  SCOPE,
};
