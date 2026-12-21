'use strict';

/**
 * 中期选举后走势对比数据：标普 500 / QQQ 2018 与 2026 选举日归一化曲线。
 * 主源新浪美股日 K（.INX / QQQ，2001 年起），兜底东方财富 push2his；
 * 只返回选举日之后的约 120 个交易日点，12 小时缓存 + SQLite kv，失败返回旧快照。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { curlGet } = require('./liquidity');

const KV_KEY = 'etf-midterm-v1';
const TTL_MS = 12 * 3600 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

const INSTRUMENTS = [
  { key: 'qqq', name: 'QQQ · 纳指 100 ETF', short: 'QQQ', sina: 'QQQ', em: '105.QQQ' },
  { key: 'spx', name: '标普 500 指数', short: '标普 500', sina: '.INX', em: '100.SPX' },
];

const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const r3 = (n) => (Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null);

function electionDate(year) {
  const first = new Date(Date.UTC(year, 10, 1));
  const offset = (8 - first.getUTCDay()) % 7;
  const monday = new Date(Date.UTC(year, 10, 1 + offset));
  const tuesday = new Date(monday);
  tuesday.setUTCDate(tuesday.getUTCDate() + 1);
  return tuesday.toISOString().slice(0, 10);
}

async function fetchSinaRows(sym) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(sym)}&___qn=3`;
  const text = await curlGet(url, {
    timeout: 20,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://finance.sina.com.cn' },
  });
  let arr;
  try {
    arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  } catch {
    throw new Error(`新浪日线非 JSON(${sym})`);
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error(`新浪日线无数据(${sym})`);
  return arr.map((x) => ({ d: String(x.d || ''), c: Number(x.c) }))
    .filter((x) => x.d && Number.isFinite(x.c) && x.c > 0)
    .sort((a, b) => (a.d < b.d ? -1 : 1));
}

async function fetchEastmoneyRows(secid) {
  const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}`
    + '&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f57&klt=101&fqt=1&beg=20180101&end=20500101';
  const text = await curlGet(url, {
    timeout: 20,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://quote.eastmoney.com/' },
  });
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(`东财日线非 JSON(${secid})`); }
  const lines = j && j.data && j.data.klines;
  if (!Array.isArray(lines) || !lines.length) throw new Error(`东财日线无数据(${secid})`);
  return lines.map((line) => {
    const [d, , close] = String(line).split(',');
    return { d: String(d || ''), c: Number(close) };
  }).filter((x) => x.d && Number.isFinite(x.c) && x.c > 0)
    .sort((a, b) => (a.d < b.d ? -1 : 1));
}

async function fetchRows(ins) {
  let firstErr = null;
  try {
    return await fetchSinaRows(ins.sina);
  } catch (e) { firstErr = e; }
  try {
    return await fetchEastmoneyRows(ins.em);
  } catch (e2) {
    throw new Error(`${firstErr.message}；东财兜底失败：${e2.message}`);
  }
}

function latestElectionYear(rows) {
  const last = rows[rows.length - 1];
  const latestYear = Number(String(last.d).slice(0, 4));
  let year = latestYear % 2 === 0 ? latestYear : latestYear - 1;
  if (year === latestYear && last.d < electionDate(year)) year -= 2;
  return year;
}

function buildWindow(rows, year, currentElectionYear) {
  const election = electionDate(year);
  const start = rows.findIndex((r) => r.d >= election);
  if (start < 0) return null;
  const isCurrent = year === currentElectionYear;
  const base = rows[start].c;
  if (!(base > 0)) return null;

  const scanEnd = isCurrent ? rows.length : Math.min(rows.length, start + 160);
  let lowIdx = start;
  for (let k = start; k < scanEnd; k++) {
    if (rows[k].c < rows[lowIdx].c) lowIdx = k;
  }
  let highIdx = start;
  for (let k = start; k <= lowIdx; k++) {
    if (rows[k].c > rows[highIdx].c) highIdx = k;
  }
  let recoveryIdx = -1;
  for (let k = lowIdx + 1; k < scanEnd; k++) {
    if (rows[k].c >= rows[highIdx].c) { recoveryIdx = k; break; }
  }
  const endIdx = isCurrent
    ? rows.length - 1
    : (recoveryIdx >= 0 ? recoveryIdx : Math.min(rows.length - 1, start + 160));

  const points = [];
  for (let k = start; k <= endIdx; k++) {
    points.push({
      i: k - start,
      d: rows[k].d,
      close: r3(rows[k].c),
      norm: r3((rows[k].c / base) * 100),
    });
  }
  const high = rows[highIdx];
  const low = rows[lowIdx];
  const recovery = recoveryIdx >= 0 ? rows[recoveryIdx] : null;
  const last = rows[endIdx];
  return {
    year,
    electionDate: election,
    baseDate: rows[start].d,
    base: r3(base),
    isCurrent,
    points,
    maxIdx: points.length - 1,
    high: { d: high.d, close: r3(high.c), norm: r3((high.c / base) * 100) },
    low: {
      d: low.d,
      close: r3(low.c),
      norm: r3((low.c / base) * 100),
      drawdownPct: r2((low.c / high.c - 1) * 100),
    },
    recovery: recovery ? {
      d: recovery.d,
      close: r3(recovery.c),
      norm: r3((recovery.c / base) * 100),
      naturalDays: Math.max(0, Math.round((Date.parse(recovery.d) - Date.parse(low.d)) / 86400000)),
    } : null,
    last: {
      d: last.d,
      close: r3(last.c),
      norm: r3((last.c / base) * 100),
      vsBasePct: r2((last.c / base - 1) * 100),
      vsHighPct: r2((last.c / high.c - 1) * 100),
    },
  };
}

function buildSeries(rows, currentYear) {
  const historyYear = currentYear - 8;
  return {
    currentYear,
    historyYear,
    current: buildWindow(rows, currentYear, currentYear),
    history: buildWindow(rows, historyYear, currentYear),
  };
}

async function collect() {
  const errors = [];
  const series = {};
  let asOf = null;
  for (const ins of INSTRUMENTS) {
    const rows = await fetchRows(ins);
    const currentYear = latestElectionYear(rows);
    series[ins.key] = buildSeries(rows, currentYear);
    const last = rows[rows.length - 1].d;
    if (!asOf || last > asOf) asOf = last;
    if (!series[ins.key].current || !series[ins.key].history) {
      errors.push(`${ins.short}: 选举日窗口数据不足`);
    }
  }
  return {
    updatedAt: new Date().toISOString(),
    asOf,
    source: 'sina',
    instruments: INSTRUMENTS.map(({ key, name, short }) => ({ key, name, short })),
    series,
    errors,
  };
}

function readDisk() {
  try {
    const row = db.kvGet(KV_KEY);
    if (!row || !row.value || !row.value.series) return null;
    const at = Number(row.updatedAt) || Date.parse(row.value.updatedAt) || 0;
    return { data: row.value, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeDisk(data) {
  try { db.kvSet(KV_KEY, data); } catch { /* ignore */ }
}

const cache = new MemCache('etf-midterm', {
  ttl: TTL_MS,
  loader: async ({ force }) => {
    const disk = readDisk();
    if (!force && disk && Date.now() - disk.at < TTL_MS) {
      return { ...disk.data, fromDb: true };
    }
    try {
      const data = await collect();
      writeDisk(data);
      return data;
    } catch (e) {
      if (disk) {
        return {
          ...disk.data,
          stale: true,
          errors: [...(disk.data.errors || []), `中期选举日线: ${e.message}（沿用上次缓存）`],
        };
      }
      throw e;
    }
  },
});

function warmupEtfMidterm() {
  if (cache.has()) return true;
  const disk = readDisk();
  if (!disk) return false;
  cache.value = disk.data;
  cache.at = disk.at;
  return true;
}

async function getEtfMidterm({ force = false } = {}) {
  if (!force) {
    if (!cache.has()) warmupEtfMidterm();
    if (cache.has()) {
      const expired = Date.now() - cache.at >= TTL_MS;
      if (expired) cache.get({ force: false }).catch(() => {});
      return { ...cache.value, cached: true, stale: expired || !!cache.value.stale };
    }
  }
  const value = await cache.get({ force });
  return { ...value, cached: false, stale: !!value.stale };
}

module.exports = {
  getEtfMidterm,
  warmupEtfMidterm,
  collect,
  KV_KEY,
  TTL_MS,
  electionDate,
  buildWindow,
};
