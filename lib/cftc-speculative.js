'use strict';

/**
 * 资金流与仓位 · CFTC 全球资产投机资金持仓。
 *
 * 配置化两组：
 * - 金融资产：TFF Futures Only · Leveraged Funds（年度 ZIP fut_fin_txt_<year>.zip）
 * - 大宗商品：Disaggregated Futures Only · Managed Money（年度 ZIP fut_disagg_txt_<year>.zip）
 *
 * 近 5 年 CFTC 官方年度 ZIP，按年缓存（历史已封账年份 30 天、当年 6 小时），
 * 聚合快照 6 小时；Socrata 仅在年度数据不足时兜底；两组并行采集且失败隔离；
 * 上游失败沿用旧快照并标 stale，绝不抛 500。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { fetchZipYearStrict, fetchSocrata } = require('./cftc');

const KV_KEY = 'cftc-speculative-v1';
const TTL_MS = 6 * 60 * 60 * 1000;
const HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const YEARS_BACK = 5;
const HIST_SHORT = 52;
const HIST_LONG = 260;
const FALLBACK_MIN_ROWS = 220;

const TFF_SCOPE = 'Leveraged Funds · TFF Futures Only';
const DISAGG_SCOPE = 'Managed Money · Disaggregated Futures Only';
const SCOPE = `${TFF_SCOPE} + ${DISAGG_SCOPE}`;

const CFTC_GROUPS = [
  {
    id: 'financial',
    label: '金融资产',
    reportType: 'tff',
    yearKeyPrefix: 'cftc-tff-year-',
    scopeNote: '口径：Leveraged Funds；股指跨 2023 口径调整不报五年分位；来源：U.S. CFTC · TFF Futures Only',
  },
  {
    id: 'commodity',
    label: '大宗商品',
    reportType: 'disagg',
    yearKeyPrefix: 'cftc-disagg-year-',
    scopeNote: '口径：WTI原油、天然气、钯金、玉米均采用 Managed Money；来源：U.S. CFTC · Disaggregated Futures Only',
  },
];

const CFTC_ASSETS = [
  { id: 'ndx', group: 'financial', name: '纳斯达克100', subName: 'NASDAQ-100 CONSOLIDATED · CME', codes: ['20974+', '209742'], hasFiveYearPct: false },
  { id: 'spx', group: 'financial', name: '标普500', subName: 'S&P 500 CONSOLIDATED · CME', codes: ['13874+', '13874A'], hasFiveYearPct: false },
  { id: 'btc', group: 'financial', name: 'BTC', subName: 'BITCOIN · CME', codes: ['133741'], hasFiveYearPct: true },
  { id: 'ust10y', group: 'financial', name: '10年期美债', subName: 'UST 10Y NOTE · CBOT', codes: ['043602'], hasFiveYearPct: true },
  { id: 'wti', group: 'commodity', name: 'WTI原油', subName: 'WTI-PHYSICAL · NYMEX', codes: ['067651'], hasFiveYearPct: true },
  { id: 'natgas', group: 'commodity', name: '天然气', subName: 'NAT GAS · NYMEX', codes: ['023651'], hasFiveYearPct: true },
  { id: 'palladium', group: 'commodity', name: '钯金', subName: 'PALLADIUM · NYMEX', codes: ['075651'], hasFiveYearPct: true },
  { id: 'corn', group: 'commodity', name: '玉米', subName: 'CORN · CBOT', codes: ['002602'], hasFiveYearPct: true },
];

const assetsOfGroup = (groupId) => CFTC_ASSETS.filter((a) => a.group === groupId);
const defaultFetchYear = (year, reportType = 'tff') => fetchZipYearStrict(year, 30, reportType);
const defaultFetchSocrata = (code, limit = HIST_LONG, reportType = 'tff') => fetchSocrata(code, limit, reportType);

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
  const oi = Number(cur.oi) || 0;
  const oiChgPct = Number(prev.oi) > 0 ? round2(((oi / Number(prev.oi)) - 1) * 100) : null;
  const netPctOi = oi > 0 ? round2((net / oi) * 100) : null;

  const hist5y = rows.slice(-HIST_LONG);
  const hist52 = rows.slice(-HIST_SHORT);
  const longs = hist5y.map((r) => Number(r.long) || 0);
  const shorts = hist5y.map((r) => Number(r.short) || 0);
  const nets = hist5y.map((r) => (Number(r.long) || 0) - (Number(r.short) || 0));
  const netPctOis = hist5y
    .map((r) => (Number(r.oi) > 0 ? (((Number(r.long) || 0) - (Number(r.short) || 0)) / Number(r.oi)) * 100 : null))
    .filter((v) => v != null);

  let pct = { long: null, short: null, net: null };
  let pct5yNetPctOi = null;
  let post2023Pct = null;
  if (asset.hasFiveYearPct) {
    pct = {
      long: pct5y(long, longs),
      short: pct5y(short, shorts),
      net: pct5y(net, nets),
    };
    pct5yNetPctOi = netPctOi != null && netPctOis.length >= 20 ? pct5y(netPctOi, netPctOis) : null;
  } else {
    // 股指跨 2023 口径切换不报 5 年分位，但提供 2023-01 至今的同口径滚动分位（含净头寸占比 OI）
    const post23 = rows.filter((r) => r.d >= '2023-01-01');
    if (post23.length >= 20) {
      const pNets = post23.map((r) => (Number(r.long) || 0) - (Number(r.short) || 0));
      const pNetOis = post23
        .map((r) => (Number(r.oi) > 0 ? (((Number(r.long) || 0) - (Number(r.short) || 0)) / Number(r.oi)) * 100 : null))
        .filter((v) => v != null);
      post2023Pct = {
        since: post23[0].d,
        weeks: post23.length,
        net: pct5y(net, pNets),
        netPctOi: netPctOi != null && pNetOis.length >= 20 ? pct5y(netPctOi, pNetOis) : null,
      };
    }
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
      oi,
      netPctOi,
      dLong,
      dShort,
      dNet,
      hasFiveYearPct: !!asset.hasFiveYearPct,
      pct5y: pct,
      pct5yNetPctOi,
      post2023Pct,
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

const yearKey = (group, year) => `${group.yearKeyPrefix}${year}`;

function readYearCache(group, year, onlyCodes) {
  try {
    const row = db.kvGet(yearKey(group, year));
    if (!row || !Array.isArray(row.value)) return null;
    const rows = sanitizeRawRows(row.value, onlyCodes);
    if (!rows.length) return null;
    return { rows, at: Number(row.updatedAt) || 0 };
  } catch {
    return null;
  }
}

function writeYearCache(group, year, rows) {
  try { db.kvSet(yearKey(group, year), rows); } catch { /* ignore */ }
}

function sanitizeRawRows(raw, onlyCodes) {
  const out = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const code = String((r && r.code) || '').trim();
    const d = String((r && r.d) || '').slice(0, 10);
    if (!onlyCodes.has(code) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
    const rawLong = r.long != null ? r.long : r.lfLong;
    const rawShort = r.short != null ? r.short : r.lfShort;
    const long = Number(rawLong);
    const short = Number(rawShort);
    const oi = Number(r.oi);
    out.push({
      code,
      d,
      long: Number.isFinite(long) ? long : 0,
      short: Number.isFinite(short) ? short : 0,
      oi: Number.isFinite(oi) ? oi : 0,
    });
  }
  return out;
}

async function loadYear(group, year, { currentYear, force, persist, fetchYearFn, now, onlyCodes }) {
  const cached = persist ? readYearCache(group, year, onlyCodes) : null;
  const isCurrent = year === currentYear;
  const ttl = isCurrent ? TTL_MS : HISTORY_TTL_MS;
  const age = cached && cached.at ? now - cached.at : Infinity;
  const bypass = force && isCurrent;
  if (cached && cached.rows.length && !bypass && age < ttl) {
    return { year, rows: cached.rows, stale: false };
  }
  try {
    const raw = await fetchYearFn(year, group.reportType);
    const rows = sanitizeRawRows(raw, onlyCodes);
    if (!rows.length) throw new Error('无相关合约数据');
    if (persist) writeYearCache(group, year, rows);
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
      long: Number(r.long) || 0,
      short: Number(r.short) || 0,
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

function prevItemsMap(prevSnapshot) {
  const map = new Map();
  const add = (it) => { if (it && it.id && !map.has(it.id)) map.set(it.id, it); };
  if (prevSnapshot && Array.isArray(prevSnapshot.groups)) {
    for (const g of prevSnapshot.groups) {
      if (g && Array.isArray(g.items)) g.items.forEach(add);
    }
  }
  if (prevSnapshot && Array.isArray(prevSnapshot.items)) prevSnapshot.items.forEach(add);
  return map;
}

function prevItemsOfGroup(prevSnapshot, groupId) {
  const wanted = assetsOfGroup(groupId);
  const ids = new Set(wanted.map((a) => a.id));
  const map = prevItemsMap(prevSnapshot);
  const out = [];
  for (const a of wanted) {
    const old = map.get(a.id);
    if (old) out.push(old);
  }
  return out.filter((it) => ids.has(it.id));
}

/* ---------------- 分组采集 ---------------- */

async function collectGroup(group, {
  prevSnapshot = null,
  fetchYearFn = defaultFetchYear,
  fetchSocrataFn = defaultFetchSocrata,
  force = false,
  persist = true,
  now = Date.now(),
} = {}) {
  const groupAssets = assetsOfGroup(group.id);
  const onlyCodes = new Set(groupAssets.reduce((acc, a) => acc.concat(a.codes), []));
  const currentYear = new Date(now).getFullYear();
  const years = [];
  for (let i = YEARS_BACK - 1; i >= 0; i--) years.push(currentYear - i);

  const results = await mapLimit(years, 2, (year) => loadYear(group, year, {
    currentYear, force, persist, fetchYearFn, now, onlyCodes,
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
  for (const asset of groupAssets) {
    const pick = pickFor(asset);
    if (!pick || pick.rows.length < minRowsFor(asset)) needFallback.push(asset);
  }

  for (const asset of needFallback) {
    const minRows = minRowsFor(asset);
    for (const code of asset.codes) {
      const existing = rowsOf(codeMap, code);
      if (existing.length >= minRows) continue;
      try {
        const raw = await fetchSocrataFn(code, HIST_LONG, group.reportType);
        const rows = sanitizeRawRows(raw, new Set([code]));
        if (rows.length < 2) continue;
        if (!codeMap.has(code)) codeMap.set(code, new Map());
        const m = codeMap.get(code);
        for (const r of rows) {
          if (!m.has(r.d)) m.set(r.d, { d: r.d, long: r.long, short: r.short, oi: r.oi });
        }
        const got = pickFor(asset);
        if (got && got.code === code && got.rows.length >= minRows) break;
      } catch (e) {
        errors.push(`${code} Socrata: ${shortErr(e)}`);
      }
    }
  }

  const prevItems = prevItemsMap(prevSnapshot);
  const items = [];
  const metas = [];
  for (const asset of groupAssets) {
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

  if (!items.length && !errors.length) errors.push(`${group.label}: 上游数据不足`);

  return {
    group: {
      id: group.id,
      label: group.label,
      scopeNote: group.scopeNote,
      items,
    },
    items,
    metas,
    stale,
    errors,
  };
}

/* ---------------- 采集与快照 ---------------- */

async function collect({
  prevSnapshot = null,
  fetchYearFn = defaultFetchYear,
  fetchSocrataFn = defaultFetchSocrata,
  force = false,
  persist = true,
  now = Date.now(),
} = {}) {
  const opts = { prevSnapshot, fetchYearFn, fetchSocrataFn, force, persist, now };
  const settled = await Promise.allSettled(CFTC_GROUPS.map((group) => collectGroup(group, opts)));
  const errors = [];
  let stale = false;
  const groups = [];
  const items = [];
  const metas = [];

  for (let i = 0; i < CFTC_GROUPS.length; i++) {
    const group = CFTC_GROUPS[i];
    const res = settled[i];
    if (res.status === 'fulfilled') {
      const val = res.value;
      groups.push(val.group);
      items.push(...val.items);
      metas.push(...val.metas);
      if (val.stale) stale = true;
      if (val.errors.length) errors.push(...val.errors);
      continue;
    }
    const old = prevItemsOfGroup(prevSnapshot, group.id);
    groups.push({
      id: group.id,
      label: group.label,
      scopeNote: group.scopeNote,
      items: old,
    });
    items.push(...old);
    stale = true;
    if (old.length) errors.push(`${group.label}: ${shortErr(res.reason)}（沿用上次缓存）`);
    else errors.push(`${group.label}: ${shortErr(res.reason)}`);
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
    groups,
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
    groups: [],
    items: [],
    errors: [`CFTC 投机持仓: ${shortErr(error)}`],
  };
}

function staleWithPrev(prevSnapshot, error) {
  const hasItems = prevSnapshot && (
    (Array.isArray(prevSnapshot.items) && prevSnapshot.items.length)
    || (Array.isArray(prevSnapshot.groups) && prevSnapshot.groups.some((g) => g && Array.isArray(g.items) && g.items.length))
  );
  if (hasItems) {
    const errors = [...(prevSnapshot.errors || []), `CFTC 投机持仓: ${shortErr(error)}（沿用上次缓存）`];
    return { ...prevSnapshot, stale: true, errors: [...new Set(errors)] };
  }
  return emptySnapshot(error);
}

/* ---------------- 内存 + SQLite 快照缓存 ---------------- */

function snapshotHasGroups(snap) {
  return !!(snap && Array.isArray(snap.groups) && snap.groups.length);
}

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
    if (!force && disk && snapshotHasGroups(disk.snapshot) && Date.now() - disk.at < TTL_MS) {
      return disk.snapshot;
    }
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
  if (!disk || !disk.snapshot || !snapshotHasGroups(disk.snapshot)) return false;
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
  CFTC_GROUPS,
  CFTC_ASSETS,
  ASSETS: CFTC_ASSETS,
  KV_KEY,
  TTL_MS,
  HISTORY_TTL_MS,
  SCOPE,
  TFF_SCOPE,
  DISAGG_SCOPE,
};
