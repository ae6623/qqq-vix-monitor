'use strict';

/**
 * QQQ 三大稳健策略（超级趋势 / 50-20 均线 / 海龟突破）近期走势、策略点位与仓位计划。
 *
 * 核心算法已抽至 lib/strategies/qqq-top3-core.js；本文件只保留数据源、缓存与快照组装。
 * 数据：腾讯美股日 K（QQQ，单次取近 900 根）主源；失败时退回新浪 / Yahoo / 东财 / SQLite daily_closes。
 * 缓存：SQLite kv('qqq-top3-strategy-v7') + MemCache，TTL 60 分钟；失败返回旧快照 stale:true。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { curlGet, PROXY } = require('./liquidity');
const { fetchTencentUsHistory } = require('./tencent-kline');
const core = require('./strategies/qqq-top3-core');

const {
  START_DATE, FEE_RATE, COVER_MUL, MA_FILTER,
  ST_ATR_PERIOD, ST_MULTIPLIER, ST_LOWER_MULTIPLIER, MA_LONG, MA_SHORT,
  MA_OVERHEAT_SHORT, MA_OVERHEAT_LONG, MA_OVERSOLD_SHORT, MA_OVERSOLD_LONG,
  TURTLE_ENTRY_HIGH, TURTLE_EXIT_LOW, TURTLE_OVERHEAT_MA20, TURTLE_OVERSOLD_MA20,
  PROFIT_MIN_PCT, PROFIT_MA200_GUARD, TAKE_PROFIT_REENTRY_DISCOUNT, DEEP_OVERSOLD_MUL,
  r2, shiftDateStr, utcWeekday, calcIndicators, simulateStrategy, computeNextTriggers,
  buildChartData, buildRegime, normalizeSnapshotPayload, buildBacktestOutput, buildRules,
} = core;

const KV_KEY = 'qqq-top3-strategy-v7';
const TTL_MS = 60 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

function etDate(sec) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date(sec * 1000));
    const get = (t) => (parts.find((p) => p.type === t) || {}).value;
    return `${get('year')}-${get('month')}-${get('day')}`;
  } catch {
    return new Date(sec * 1000).toISOString().slice(0, 10);
  }
}

function latestCompletedUsTradingDate(now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
      weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(now);
  } catch {
    return new Date(now).toISOString().slice(0, 10);
  }
  const get = (t) => (parts.find((p) => p.type === t) || {}).value;
  const today = `${get('year')}-${get('month')}-${get('day')}`;
  const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const wd = wdMap[get('weekday')];
  const mins = Number(get('hour')) * 60 + Number(get('minute'));
  let d = today;
  if (wd >= 1 && wd <= 5 && mins < 16 * 60) d = shiftDateStr(d, -1);
  else if (wd === 0) d = shiftDateStr(d, -2);
  else if (wd === 6) d = shiftDateStr(d, -1);
  while ([0, 6].includes(utcWeekday(d))) d = shiftDateStr(d, -1);
  return d;
}

function sanitizeRows(rows, maxDate) {
  const map = new Map();
  for (const row of rows || []) {
    const date = String(row && row.date || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (maxDate && date > maxDate) continue;
    const close = Number(row.close);
    if (!Number.isFinite(close) || close <= 0) continue;
    let high = Number(row.high);
    let low = Number(row.low);
    let open = Number(row.open);
    if (!Number.isFinite(open) || open <= 0) open = close;
    if (!Number.isFinite(high) || high <= 0) high = Math.max(open, close);
    if (!Number.isFinite(low) || low <= 0) low = Math.min(open, close);
    high = Math.max(high, open, close);
    low = Math.min(low, open, close);
    map.set(date, { date, open, high, low, close });
  }
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function fetchTencentFull() {
  const bars = await fetchTencentUsHistory('QQQ', { pageSize: 900, maxPages: 1 });
  return bars.map((b) => ({ date: b.t, open: b.o, high: b.h, low: b.l, close: b.c }));
}

async function fetchYahooFull() {
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = null;
  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/QQQ?range=max&interval=1d`;
    let text;
    try {
      text = await curlGet(url, {
        timeout: 15,
        proxy: PROXY || undefined,
        headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' },
      });
    } catch (e) {
      lastErr = e;
      continue;
    }
    let json;
    try { json = JSON.parse(text); } catch {
      lastErr = new Error(/^\s*</.test(text) ? 'Yahoo 返回 HTML（疑似被网络拦截）' : 'Yahoo 返回非 JSON');
      continue;
    }
    const r = json && json.chart && json.chart.result && json.chart.result[0];
    if (!r) { lastErr = new Error('Yahoo 无返回结果'); continue; }
    const ts = r.timestamp || [];
    const q = (r.indicators && r.indicators.quote && r.indicators.quote[0]) || {};
    const rows = [];
    for (let i = 0; i < ts.length; i++) {
      const c = q.close ? q.close[i] : null;
      if (c == null || !Number.isFinite(c)) continue;
      rows.push({
        date: etDate(ts[i]),
        open: q.open ? q.open[i] : c,
        high: q.high ? q.high[i] : c,
        low: q.low ? q.low[i] : c,
        close: c,
      });
    }
    if (rows.length >= 1000) return rows;
    lastErr = new Error(`Yahoo QQQ 数据不足（${rows.length} 条）`);
  }
  throw lastErr || new Error('Yahoo QQQ 请求失败');
}

async function fetchSinaFull() {
  const url = 'https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=QQQ&___qn=3';
  const text = await curlGet(url, {
    timeout: 25,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://finance.sina.com.cn' },
  });
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('新浪 QQQ 日线非 JSON');
  let arr;
  try { arr = JSON.parse(text.slice(start, end + 1)); } catch { throw new Error('新浪 QQQ 日线解析失败'); }
  if (!Array.isArray(arr) || arr.length < 100) throw new Error('新浪 QQQ 日线无数据');
  return arr.map((x) => ({
    date: String(x.d || '').slice(0, 10),
    open: Number(x.o),
    high: Number(x.h),
    low: Number(x.l),
    close: Number(x.c),
  }));
}

async function fetchEastmoneyFull() {
  const url = 'https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=105.QQQ'
    + '&fields1=f1,f2,f3,f4,f5,f6&fields2=f51,f52,f53,f54,f55,f56,f57'
    + '&klt=101&fqt=1&beg=20060101&end=20500101&lmt=1000000';
  const text = await curlGet(url, {
    timeout: 25,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: 'https://quote.eastmoney.com/' },
  });
  let j;
  try { j = JSON.parse(text); } catch { throw new Error('东财 QQQ 日线非 JSON'); }
  const lines = j && j.data && j.data.klines;
  if (!Array.isArray(lines) || lines.length < 100) throw new Error('东财 QQQ 日线无数据');
  return lines.map((line) => {
    const [d, o, c, h, l] = String(line).split(',');
    return { date: String(d || '').slice(0, 10), open: Number(o), high: Number(h), low: Number(l), close: Number(c) };
  });
}

function fetchSqliteFull() {
  const row = db.dailyGet('QQQ');
  const closes = row && row.closes;
  if (!closes || typeof closes !== 'object') throw new Error('SQLite 无 QQQ 日线缓存');
  const rows = Object.keys(closes).sort().map((date) => {
    const c = Number(closes[date]);
    return { date, open: c, high: c, low: c, close: c };
  });
  if (rows.length < 120) throw new Error(`SQLite QQQ 日线不足（${rows.length} 条）`);
  return rows;
}

function mergeRows(primaryRows, fillRows) {
  const map = new Map();
  for (const row of fillRows || []) map.set(row.date, row);
  for (const row of primaryRows || []) map.set(row.date, row);
  return Array.from(map.values()).sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function loadQqqBars() {
  const maxDate = latestCompletedUsTradingDate();
  const errors = [];
  let tencentRows = [];
  try {
    tencentRows = sanitizeRows(await fetchTencentFull(), maxDate);
    if (tencentRows.length < 300) throw new Error(`仅 ${tencentRows.length} 条`);
  } catch (e) {
    errors.push(`tencent: ${e.message}`);
    tencentRows = [];
  }
  const recentOk = (rows) => rows.length >= 300 && rows[rows.length - 1].date >= '2020-01-01';
  if (recentOk(tencentRows)) {
    return { rows: tencentRows, source: 'tencent', errors };
  }
  const providers = [
    { source: 'sina', fn: fetchSinaFull },
    { source: 'yahoo', fn: fetchYahooFull },
    { source: 'eastmoney', fn: fetchEastmoneyFull },
  ];
  for (const at of providers) {
    try {
      const fill = sanitizeRows(await at.fn(), maxDate);
      if (!recentOk(fill)) throw new Error(`仅 ${fill.length} 条或最新日期过旧`);
      const merged = mergeRows(tencentRows, fill);
      if (!recentOk(merged)) throw new Error(`合并后仅 ${merged.length} 条`);
      const source = tencentRows.length ? `tencent+${at.source}` : at.source;
      return { rows: merged, source, errors };
    } catch (e) {
      errors.push(`${at.source}: ${e.message}`);
    }
  }
  try {
    const fill = sanitizeRows(fetchSqliteFull(), maxDate);
    if (!recentOk(fill)) throw new Error(`仅 ${fill.length} 条`);
    const merged = mergeRows(tencentRows, fill);
    return { rows: merged, source: tencentRows.length ? 'tencent+sqlite' : 'sqlite', errors };
  } catch (e) {
    errors.push(`sqlite: ${e.message}`);
  }
  throw new Error(`QQQ 近期日线获取失败（${errors.join('；')}）`);
}

function buildSnapshot({ bars, source, errors = [] }) {
  if (!bars || bars.length < 20) throw new Error('QQQ 日线数据不足');
  const ind = calcIndicators(bars);
  const sims = {
    supertrend: simulateStrategy('supertrend', bars, ind),
    ma50_20: simulateStrategy('ma50_20', bars, ind),
    turtle: simulateStrategy('turtle', bars, ind),
  };
  const trigSupertrend = computeNextTriggers('supertrend', bars, ind, sims.supertrend);
  const trigMa = computeNextTriggers('ma50_20', bars, ind, sims.ma50_20);
  const trigTurtle = computeNextTriggers('turtle', bars, ind, sims.turtle);
  const n = bars.length;
  const last = bars[n - 1];
  const prev = bars[n - 2];
  const ma200 = ind.ma.ma200[n - 1];
  const strategies = {
    supertrend: {
      key: 'supertrend', name: '超级趋势',
      ...sims.supertrend.latest,
      nextTrigger: trigSupertrend,
    },
    ma50_20: {
      key: 'ma50_20', name: '50-20 均线',
      ...sims.ma50_20.latest,
      nextTrigger: trigMa,
    },
    turtle: {
      key: 'turtle', name: '海龟突破',
      ...sims.turtle.latest,
      nextTrigger: trigTurtle,
    },
  };
  const rules = buildRules(bars, ind, sims, ma200);
  for (const k of ['supertrend', 'ma50_20', 'turtle']) strategies[k].rules = rules[k];
  const longCount = ['supertrend', 'ma50_20', 'turtle']
    .filter((k) => sims[k].signalArr[last] === 1).length;
  const regime = buildRegime({
    close: last.close,
    ma20: ind.ma.ma20[last],
    ma50: ind.ma.ma50[last],
    ma200,
    supertrend: ind.st.line[last],
    longCount,
  });
  const levels = {
    supertrendFlip: trigSupertrend ? trigSupertrend.flipPrice : null,
    ma50: r2(ind.ma.ma50[n - 1]),
    ma20: r2(ind.ma.ma20[n - 1]),
    turtle10H: trigTurtle ? trigTurtle.breakoutPrice : null,
    turtle5L: trigTurtle ? trigTurtle.exitPrice : null,
    ma200: r2(ma200),
  };
  const costs = ['supertrend', 'ma50_20', 'turtle']
    .map((k) => strategies[k].cost)
    .filter((v) => Number.isFinite(v));
  const defaultCost = costs.length ? r2(costs.reduce((a, b) => a + b, 0) / costs.length) : r2(last.close);
  const startSim = sims.supertrend;
  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    asOf: last.date,
    startDate: bars[startSim.startIndex] ? bars[startSim.startIndex].date : START_DATE,
    firstBarDate: bars[0].date,
    barsCount: n,
    source,
    errors,
    params: {
      feeRate: FEE_RATE,
      maFilter: MA_FILTER,
      supertrend: { atrPeriod: ST_ATR_PERIOD, multiplier: ST_MULTIPLIER, lowerMultiplier: ST_LOWER_MULTIPLIER },
      ma: {
        long: MA_LONG, short: MA_SHORT,
        overheatShort: MA_OVERHEAT_SHORT, overheatLong: MA_OVERHEAT_LONG,
        oversoldShort: MA_OVERSOLD_SHORT, oversoldLong: MA_OVERSOLD_LONG,
      },
      turtle: { entryHigh: TURTLE_ENTRY_HIGH, exitLow: TURTLE_EXIT_LOW, overheatMa20: TURTLE_OVERHEAT_MA20, oversoldMa20: TURTLE_OVERSOLD_MA20 },
      profitGate: {
        minProfitPct: PROFIT_MIN_PCT,
        ma200Guard: PROFIT_MA200_GUARD,
        reentryDiscount: TAKE_PROFIT_REENTRY_DISCOUNT,
        deepOversoldMul: DEEP_OVERSOLD_MUL,
      },
      coverMul: COVER_MUL,
      reduceExposure: 0.5,
      fullExposure: 1,
    },
    latest: {
      date: last.date,
      close: r2(last.close),
      prevClose: r2(prev.close),
      chgPct: r2((last.close / prev.close - 1) * 100),
      ma20: r2(ind.ma.ma20[n - 1]),
      ma50: r2(ind.ma.ma50[n - 1]),
      ma200: r2(ma200),
      ma200DistancePct: ma200 != null ? r2((last.close / ma200 - 1) * 100) : null,
      strategies,
    },
    chart: {
      window2y: buildChartData(bars, ind, sims, levels),
      levels,
    },
    regime,
    backtest: buildBacktestOutput(sims),
    positionPlan: {
      defaultCost,
      costByStrategy: {
        supertrend: strategies.supertrend.cost,
        ma50_20: strategies.ma50_20.cost,
        turtle: strategies.turtle.cost,
      },
      feeRate: FEE_RATE,
      coverMul: COVER_MUL,
      profitGate: {
        minProfitPct: PROFIT_MIN_PCT,
        ma200Guard: PROFIT_MA200_GUARD,
        reentryDiscount: TAKE_PROFIT_REENTRY_DISCOUNT,
        deepOversoldMul: DEEP_OVERSOLD_MUL,
      },
      sharedFormula: `三策略共用低买高卖波段规则：初始满仓 100%，永不清仓（50%–100% 滚动做 T）；波段高位过热（冲破波动率上轨 / 均线正乖离过热 / 创 10 日新高过热）仅在 MA20 ≥ MA50、盈利 ≥ +${Math.round(PROFIT_MIN_PCT * 100)}% 且收盘站稳 MA200×${PROFIT_MA200_GUARD} 时止盈减至半仓 50%；波段低位超卖回踩（回踩波动率下轨 / 均线负乖离超卖 / 创 5 日新低超卖）须低于前次止盈价 ${Math.round((1 - TAKE_PROFIT_REENTRY_DISCOUNT) * 100)}% 或收盘 ≤ MA20×${DEEP_OVERSOLD_MUL}，或较持仓成本 ≤ -${Math.round((1 - COVER_MUL) * 100)}%，低吸补至满仓 100%。`,
    },
  };
}

async function collect() {
  const { rows, source, errors } = await loadQqqBars();
  const snapshot = buildSnapshot({ bars: rows, source, errors });
  return snapshot;
}

function readDisk() {
  try {
    const row = db.kvGet(KV_KEY);
    if (!row || !row.value || !row.value.latest || !row.value.backtest) return null;
    const at = Number(row.updatedAt) || Date.parse(row.value.updatedAt) || 0;
    return { data: row.value, at: Number.isFinite(at) ? at : 0 };
  } catch {
    return null;
  }
}

function writeDisk(data) {
  try { db.kvSet(KV_KEY, data); } catch { /* ignore */ }
}

const cache = new MemCache('qqq-top3-strategy', {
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
          errors: [...(disk.data.errors || []), `QQQ 三策略: ${e.message}（沿用上次缓存）`],
        };
      }
      throw e;
    }
  },
});

function warmupQqqTop3Strategy() {
  if (cache.has()) return true;
  const disk = readDisk();
  if (!disk) return false;
  cache.value = disk.data;
  cache.at = disk.at;
  return true;
}

async function getQqqTop3Strategy({ force = false } = {}) {
  if (!force) {
    if (!cache.has()) warmupQqqTop3Strategy();
    if (cache.has()) {
      const expired = Date.now() - cache.at >= TTL_MS;
      if (expired) cache.get({ force: false }).catch(() => {});
      const value = normalizeSnapshotPayload(cache.value);
      return { ...value, cached: true, stale: expired || !!value.stale };
    }
  }
  const value = await cache.get({ force });
  return { ...normalizeSnapshotPayload(value), cached: false, stale: !!value.stale };
}

module.exports = {
  ...core,
  getQqqTop3Strategy,
  warmupQqqTop3Strategy,
  collect,
  KV_KEY,
  TTL_MS,
  buildSnapshot,
  latestCompletedUsTradingDate,
  loadQqqBars,
  _internal: { fetchTencentFull, fetchYahooFull, fetchSinaFull, fetchEastmoneyFull, fetchSqliteFull, sanitizeRows, mergeRows },
};
