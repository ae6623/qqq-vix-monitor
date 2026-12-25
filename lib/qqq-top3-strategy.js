'use strict';

/**
 * QQQ 三大稳健策略（超级趋势 / 50-20 均线 / 海龟突破）近期走势、策略点位与仓位计划。
 *
 * 数据：腾讯美股日 K（QQQ，单次取近 900 根）主源；失败时退回新浪 / Yahoo / 东财 / SQLite daily_closes。
 * 计算：全部纯函数、严格因果（收盘确认、收盘成交），默认单边手续费 0.05%。
 * 缓存：SQLite kv('qqq-top3-strategy-v3') + MemCache，TTL 60 分钟；失败返回旧快照 stale:true。
 */

const db = require('./db');
const { MemCache } = require('./mem-cache');
const { curlGet, PROXY } = require('./liquidity');
const { fetchTencentUsHistory } = require('./tencent-kline');

const KV_KEY = 'qqq-top3-strategy-v4';
const TTL_MS = 60 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';
const START_DATE = '2006-01-03';
const FEE_RATE = 0.0005;
const TAKE_PROFIT_MUL = 1.2;
const COVER_MUL = 0.95;
const MA_FILTER = 200;
const ST_ATR_PERIOD = 7;
const ST_MULTIPLIER = 2;
const ST_CONFIRM_DAYS = 2;
const MA_LONG = 50;
const MA_SHORT = 20;
const OVERSOLD_MUL = 0.95;
const OVERHEATED_MUL = 1.08;
const TAKE_PROFIT_COOLDOWN_DAYS = 5;
const TAKE_PROFIT_REENTRY_DISCOUNT = 0.98;
const TURTLE_ENTRY_HIGH = 10;
const TURTLE_EXIT_LOW = 5;
const TURTLE_ATR_STOP_MULT = 2;
const CHART_BARS = 504;
const STRATEGY_SHORT = { supertrend: '超趋', ma50_20: '均线', turtle: '海龟' };

const r2 = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
const r4 = (n) => (Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null);
const r5 = (n) => (Number.isFinite(n) ? Math.round(n * 100000) / 100000 : null);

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

function shiftDateStr(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + deltaDays);
  return t.toISOString().slice(0, 10);
}

function utcWeekday(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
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

// ---------- 指标 ----------

function calcSma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcAtrWilder(bars, period = 7) {
  const n = bars.length;
  const tr = new Array(n).fill(null);
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    if (i === 0) tr[i] = b.high - b.low;
    else {
      const pc = bars[i - 1].close;
      tr[i] = Math.max(b.high - b.low, Math.abs(b.high - pc), Math.abs(b.low - pc));
    }
  }
  const atr = new Array(n).fill(null);
  if (n < period) return atr;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += tr[i];
  atr[period - 1] = sum / period;
  for (let i = period; i < n; i++) {
    atr[i] = (atr[i - 1] * (period - 1) + tr[i]) / period;
  }
  return atr;
}

function confirmSupertrend(rawDir, confirmDays = ST_CONFIRM_DAYS) {
  const n = rawDir.length;
  const dir = new Array(n).fill(null);
  const streak = new Array(n).fill(0);
  let last = null;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const raw = rawDir[i];
    if (raw == null) { dir[i] = last; continue; }
    if (last == null) { last = raw; s = 1; dir[i] = last; streak[i] = s; continue; }
    if (raw === last) {
      s += 1;
      dir[i] = last;
      streak[i] = s;
      continue;
    }
    let run = 1;
    for (let k = i - 1; k >= 0 && rawDir[k] === raw; k--) run += 1;
    if (run >= confirmDays) {
      last = raw;
      s = run;
      dir[i] = last;
      streak[i] = s;
    } else {
      s += 1;
      dir[i] = last;
      streak[i] = s;
    }
  }
  return { dir, streak };
}

function runSupertrend(bars, opts = {}) {
  const period = opts.period || ST_ATR_PERIOD;
  const multiplier = opts.multiplier || ST_MULTIPLIER;
  const confirmDays = opts.confirmDays || ST_CONFIRM_DAYS;
  const n = bars.length;
  const atr = calcAtrWilder(bars, period);
  const finalUpper = new Array(n).fill(null);
  const finalLower = new Array(n).fill(null);
  const line = new Array(n).fill(null);
  const rawDir = new Array(n).fill(null);

  let prevUpper = null;
  let prevLower = null;
  let prevClose = null;
  let prevDir = null;
  let prevLine = null;
  for (let i = 0; i < n; i++) {
    if (atr[i] == null) {
      rawDir[i] = prevDir;
      continue;
    }
    const b = bars[i];
    const hl2 = (b.high + b.low) / 2;
    const basicU = hl2 + multiplier * atr[i];
    const basicL = hl2 - multiplier * atr[i];
    let fu;
    let fl;
    if (prevUpper == null || prevLower == null || prevClose == null) {
      fu = basicU;
      fl = basicL;
    } else {
      fu = (basicU < prevUpper || prevClose > prevUpper) ? basicU : prevUpper;
      fl = (basicL > prevLower || prevClose < prevLower) ? basicL : prevLower;
    }
    let dir;
    let ln;
    if (prevDir == null || prevLine == null) {
      dir = 1;
      ln = fl;
    } else if (prevDir === 1) {
      dir = b.close < prevLine ? -1 : 1;
      ln = dir === 1 ? fl : fu;
    } else {
      dir = b.close > prevLine ? 1 : -1;
      ln = dir === 1 ? fl : fu;
    }
    finalUpper[i] = fu;
    finalLower[i] = fl;
    line[i] = ln;
    rawDir[i] = dir;
    prevUpper = fu;
    prevLower = fl;
    prevClose = b.close;
    prevDir = dir;
    prevLine = ln;
  }
  const conf = confirmSupertrend(rawDir, confirmDays);
  return { atr, finalUpper, finalLower, line, rawDir, dir: conf.dir, streak: conf.streak };
}

function runMa5020(bars) {
  const closes = bars.map((b) => b.close);
  const ma20 = calcSma(closes, MA_SHORT);
  const ma50 = calcSma(closes, MA_LONG);
  const ma200 = calcSma(closes, MA_FILTER);
  const n = bars.length;
  const sig = new Array(n).fill(null);
  let prev = 1;
  for (let i = 0; i < n; i++) {
    const c = closes[i];
    const m20 = ma20[i];
    const m50 = ma50[i];
    if (m20 != null && m50 != null) {
      if (c > m20 && (m20 >= m50 || c > m50)) prev = 1;
      else if (c < m20 && c < m50) prev = -1;
    } else if (m50 != null && c > m50) {
      prev = 1;
    } else if (m20 != null && c < m20) {
      prev = -1;
    }
    sig[i] = prev;
  }
  return { ma20, ma50, ma200, sig };
}

function runTurtle(bars, ind, s0) {
  const n = bars.length;
  const weekFlags = weekCheckFlags(bars);
  const sig = new Array(n).fill(null);
  const newBullish = new Array(n).fill(false);
  const entryArr = new Array(n).fill(null);
  const stopArr = new Array(n).fill(null);

  let turtleSignal = 1;
  let turtleEntry = bars[s0].close;
  let initAtr = null;
  for (let k = s0; k >= 0; k--) {
    if (ind.atr[k] != null) { initAtr = ind.atr[k]; break; }
  }
  if (initAtr == null) {
    for (let k = s0; k < n; k++) {
      if (ind.atr[k] != null) { initAtr = ind.atr[k]; break; }
    }
  }
  let turtleStop = initAtr != null ? turtleEntry - TURTLE_ATR_STOP_MULT * initAtr : null;

  for (let i = s0; i < n; i++) {
    const close = bars[i].close;
    const stopHit = turtleStop != null && close < turtleStop;
    if (weekFlags[i]) {
      const prior10H = i >= TURTLE_ENTRY_HIGH ? Math.max(...bars.slice(i - TURTLE_ENTRY_HIGH, i).map((b) => b.high)) : null;
      const prior5L = i >= TURTLE_EXIT_LOW ? Math.min(...bars.slice(i - TURTLE_EXIT_LOW, i).map((b) => b.low)) : null;
      const longBreak = prior10H != null && close > prior10H;
      const shortBreak = prior5L != null && close < prior5L;
      if (longBreak && !shortBreak) {
        if (turtleSignal !== 1) {
          turtleSignal = 1;
          newBullish[i] = true;
          turtleEntry = close;
          turtleStop = ind.atr[i] != null ? close - TURTLE_ATR_STOP_MULT * ind.atr[i] : null;
        }
      } else if (shortBreak || stopHit) {
        turtleSignal = -1;
      }
    } else if (turtleSignal === 1 && stopHit) {
      // 日频 2×ATR 硬止损即时生效，避免死等周五收盘导致滞后
      turtleSignal = -1;
    }
    sig[i] = turtleSignal;
    entryArr[i] = turtleEntry;
    stopArr[i] = turtleStop;
  }
  return { sig, newBullish, entryArr, stopArr };
}

function calcIndicators(bars) {
  const st = runSupertrend(bars);
  const ma = runMa5020(bars);
  return { closes: bars.map((b) => b.close), st, ma, atr: st.atr };
}

// 每周最后一个交易日（历史上按下一交易日所在周判断，最后一个当日若为周五则视为周检查点）
function weekCheckFlags(bars) {
  const n = bars.length;
  const flags = new Array(n).fill(false);
  const mondayOf = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - dow);
    return dt.toISOString().slice(0, 10);
  };
  for (let i = 0; i < n; i++) {
    if (i < n - 1) {
      if (mondayOf(bars[i].date) !== mondayOf(bars[i + 1].date)) flags[i] = true;
    } else {
      flags[i] = utcWeekday(bars[i].date) === 5;
    }
  }
  return flags;
}

function nextWeeklyCheckDate(asOf) {
  let d = shiftDateStr(asOf, 1);
  while (utcWeekday(d) !== 5) d = shiftDateStr(d, 1);
  return d;
}

function decidePosition(kind, st, m) {
  const oversold = m.ma20 != null && m.close < m.ma20 * OVERSOLD_MUL;
  const overheated = m.ma20 != null && m.close >= m.ma20 * OVERHEATED_MUL;
  const riskBear = m.signal === -1 && m.ma200 != null && m.close < m.ma200;
  // 成本止盈仅在趋势转弱或显著过热乖离时触发，主升浪健康上涨时不半山腰卖飞
  const profitHit = st.cost > 0
    && m.close >= st.cost * TAKE_PROFIT_MUL
    && st.exposure > 0.5
    && (m.signal === -1 || overheated);
  const coverHit = st.cost > 0 && m.close <= st.cost * COVER_MUL && st.exposure < 1;
  if (riskBear) {
    if (st.exposure > 0.5) {
      if (oversold) {
        return {
          target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
          reason: '跌破 MA200 但短线乖离超卖，暂缓割肉防低位洗盘',
        };
      }
      return {
        target: 0.5, action: 'reduce', profitTaken: st.profitTaken,
        reason: '看空且收盘跌破 MA200，减至半仓 50%',
      };
    }
    return {
      target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
      reason: '看空且收盘低于 MA200，维持半仓 50%',
    };
  }
  if (profitHit) {
    return {
      target: 0.5, action: 'reduce', profitTaken: true,
      reason: overheated
        ? '过热止盈：较持仓成本 ≥ +20% 且乖离过热，减至半仓 50%'
        : '成本止盈：较持仓成本 ≥ +20% 且趋势转弱，减至半仓 50%',
    };
  }
  if (m.newBullish) {
    const inCooldown = st.profitTaken && (st.profitCooldown || 0) > 0;
    const chasingHigh = st.profitPrice == null || m.close > st.profitPrice * TAKE_PROFIT_REENTRY_DISCOUNT;
    if (inCooldown && chasingHigh) {
      return {
        target: st.exposure, action: 'hold', profitTaken: true,
        reason: `止盈冷却期内（${TAKE_PROFIT_COOLDOWN_DAYS} 个交易日）且未回撤 ≥ 2%，暂不追高买回`,
      };
    }
    return {
      target: 1, action: st.exposure < 1 ? 'add' : 'hold', profitTaken: false,
      reason: kind === 'turtle' ? '周频突破前 10 日高，看多补至满仓 100%' : '新看多信号，补至满仓 100%',
    };
  }
  if (coverHit && !(kind === 'ma50_20' && st.profitTaken)) {
    return {
      target: 1, action: st.exposure < 1 ? 'add' : 'hold', profitTaken: false,
      reason: '成本回撤：收盘较持仓成本 ≤ -5%，补至满仓 100%',
    };
  }
  if (st.profitTaken) {
    return {
      target: st.exposure, action: 'hold', profitTaken: true,
      reason: kind === 'ma50_20' ? '止盈减仓后等待下一次新看多信号才买回' : '止盈后等待新看多信号或成本回撤补仓',
    };
  }
  if (m.signal === 1 && st.exposure < 1) {
    return {
      target: 1, action: 'add', profitTaken: false,
      reason: '看多补至满仓 100%',
    };
  }
  if (m.signal === -1) {
    if (m.ma200 == null) {
      return {
        target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
        reason: 'MA200 数据不足，暂不因看空减仓',
      };
    }
    if (m.close >= m.ma200) {
      return {
        target: st.exposure, action: 'hold', profitTaken: st.profitTaken,
        reason: '看空但收盘仍在 MA200 上方，坚决不卖',
      };
    }
  }
  return { target: st.exposure, action: 'hold', profitTaken: st.profitTaken, reason: '维持当前仓位' };
}

function badgeFor(signal, exposure, close, ma200) {
  if (signal === 1) return exposure >= 0.75 ? '看多·满仓100%' : '看多·止盈半仓50%';
  if (ma200 != null && close >= ma200) {
    return exposure >= 0.75 ? '看空·200日线上不卖' : '看空·200日线上半仓50%';
  }
  return '看空·减半仓50%';
}

function simulateStrategy(kind, bars, ind, opts = {}) {
  const feeRate = opts.feeRate != null ? opts.feeRate : FEE_RATE;
  const startDate = opts.startDate || START_DATE;
  const n = bars.length;
  let s0 = bars.findIndex((b) => b.date >= startDate);
  if (s0 < 0) s0 = Math.max(0, n - 1);
  if (n - s0 < 2) throw new Error('QQQ 日线数据不足以回测');

  const signalArr = new Array(n).fill(null);
  const exposureArr = new Array(n).fill(null);
  const costArr = new Array(n).fill(null);
  const nav = [];
  const dates = [];
  const actions = [];

  let units = (1 - feeRate) / bars[s0].close;
  let cash = 0;
  let exposure = 1;
  let cost = bars[s0].close;
  let profitTaken = false;
  let profitCooldown = 0;
  let profitPrice = null;
  let lastDecision = { target: 1, action: 'hold', reason: '初始满仓 100%', profitTaken: false };
  let lastSignal = null;

  const turtleRun = kind === 'turtle' ? runTurtle(bars, ind, s0) : null;
  let turtleEntry = turtleRun ? turtleRun.entryArr[s0] : bars[s0].close;
  let turtleStop = turtleRun ? turtleRun.stopArr[s0] : null;

  for (let i = s0; i < n; i++) {
    const bar = bars[i];
    const close = bar.close;
    const ma20 = ind.ma.ma20[i];
    const ma200 = ind.ma.ma200[i];
    let sig;
    let newBullish = false;

    if (kind === 'supertrend') {
      const raw = ind.st.dir[i];
      sig = raw == null ? 1 : raw;
      const prevSig = i > 0 ? ind.st.dir[i - 1] : null;
      newBullish = i > 0 && prevSig != null && sig === 1 && prevSig !== 1;
      if (lastSignal == null) lastSignal = sig;
    } else if (kind === 'ma50_20') {
      const raw = ind.ma.sig[i];
      sig = raw == null ? 1 : raw;
      const prevSig = i > 0 ? ind.ma.sig[i - 1] : null;
      newBullish = i > 0 && prevSig != null && sig === 1 && prevSig !== 1;
      if (lastSignal == null) lastSignal = sig;
    } else {
      sig = turtleRun.sig[i];
      newBullish = turtleRun.newBullish[i];
      turtleEntry = turtleRun.entryArr[i];
      turtleStop = turtleRun.stopArr[i];
    }

    const decision = decidePosition(kind, { exposure, cost, profitTaken, profitCooldown, profitPrice }, {
      signal: sig, newBullish, close, ma20, ma200,
    });
    const target = decision.target;
    const triggeredTakeProfit = target < exposure && decision.profitTaken && !profitTaken;
    if (target !== exposure) {
      const price = close;
      let fee;
      let sellValue = 0;
      let buyValue = 0;
      if (target < exposure) {
        sellValue = units * price * ((exposure - target) / exposure);
        fee = sellValue * feeRate;
        units -= sellValue / price;
        cash += sellValue - fee;
      } else {
        buyValue = cash / (1 + feeRate);
        fee = buyValue * feeRate;
        const oldUnits = units;
        const oldCost = cost;
        units += buyValue / price;
        cash -= buyValue + fee;
        cost = units > 1e-12 ? (oldUnits * oldCost + buyValue) / units : price;
      }
      if (target < exposure) {
        actions.push({
          i, date: bar.date, action: 'reduce', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      } else {
        actions.push({
          i, date: bar.date, action: 'add', price: r2(price),
          reason: decision.reason, exposureAfter: target,
          positionPct: Math.round(target * 100), costAfter: r2(cost),
        });
      }
      exposure = target;
    }
    if (triggeredTakeProfit) {
      profitCooldown = TAKE_PROFIT_COOLDOWN_DAYS;
      profitPrice = close;
    } else if (!decision.profitTaken) {
      profitCooldown = 0;
      profitPrice = null;
    } else if (profitCooldown > 0) {
      profitCooldown -= 1;
    }
    profitTaken = decision.profitTaken;
    lastDecision = decision;
    lastSignal = sig;

    signalArr[i] = sig;
    exposureArr[i] = exposure;
    costArr[i] = cost;
    const equity = units * bar.close + cash;
    nav.push(equity);
    dates.push(bar.date);
  }

  const lastIdx = n - 1;
  const last = bars[lastIdx];
  const bhUnits = (1 - feeRate) / bars[s0].close;
  const buyHoldNav = bars.slice(s0).map((b) => bhUnits * b.close);
  const signal = signalArr[lastIdx] === 1 ? 'long' : 'short';
  const latest = {
    signal,
    exposure: exposureArr[lastIdx],
    positionPct: Math.round(exposureArr[lastIdx] * 100),
    cost: r2(costArr[lastIdx]),
    badge: badgeFor(signalArr[lastIdx], exposureArr[lastIdx], last.close, ind.ma.ma200[lastIdx]),
    reason: lastDecision.reason,
    turtle: kind === 'turtle' ? {
      entryPrice: r2(turtleEntry),
      stopPrice: r2(turtleStop),
    } : null,
  };
  if (kind === 'supertrend') {
    latest.streakDays = ind.st.streak[lastIdx] || 0;
    latest.rawSignal = ind.st.rawDir[lastIdx] === 1 ? 'long' : 'short';
  }
  return {
    kind, feeRate, startIndex: s0, dates, nav, buyHoldNav, actions,
    signalArr, exposureArr, costArr, latest,
  };
}

// ---------- 下一交易日预测点位 ----------

function computeNextTriggers(kind, bars, ind, sim) {
  const n = bars.length;
  const last = n - 1;
  if (last < 0) return null;
  const close = bars[last].close;
  const dist = (level) => (level != null && Number.isFinite(level) ? r2((level / close - 1) * 100) : null);
  if (kind === 'supertrend') {
    const line = ind.st.line[last];
    return {
      flipPrice: r2(line),
      flipDistancePct: dist(line),
      rawDir: ind.st.rawDir[last] === 1 ? 'long' : 'short',
      confirmedDir: ind.st.dir[last] === 1 ? 'long' : 'short',
      streakDays: ind.st.streak[last] || 0,
    };
  }
  if (kind === 'ma50_20') {
    const closes = ind.closes;
    let longPrice = null;
    let shortPrice = null;
    if (n >= MA_LONG) {
      let s20 = 0;
      for (let k = n - (MA_SHORT - 1); k < n; k++) s20 += closes[k];
      let s50 = 0;
      for (let k = n - (MA_LONG - 1); k < n; k++) s50 += closes[k];
      const t20 = s20 / (MA_SHORT - 1);
      const t50 = s50 / (MA_LONG - 1);
      const tAlign = (MA_SHORT * s50 - MA_LONG * s20) / (MA_LONG - MA_SHORT);
      shortPrice = Math.min(t20, t50);
      longPrice = Math.max(t20, Math.min(tAlign, t50));
    }
    return {
      longPrice: r2(longPrice),
      longDistancePct: dist(longPrice),
      shortPrice: r2(shortPrice),
      shortDistancePct: dist(shortPrice),
      ma50: r2(ind.ma.ma50[last]),
      ma20: r2(ind.ma.ma20[last]),
    };
  }
  let breakoutPrice = null;
  let exitPrice = null;
  if (n >= TURTLE_ENTRY_HIGH) {
    let hi = -Infinity;
    for (let k = n - TURTLE_ENTRY_HIGH; k < n; k++) if (bars[k].high > hi) hi = bars[k].high;
    breakoutPrice = hi;
  }
  if (n >= TURTLE_EXIT_LOW) {
    let lo = Infinity;
    for (let k = n - TURTLE_EXIT_LOW; k < n; k++) if (bars[k].low < lo) lo = bars[k].low;
    exitPrice = lo;
  }
  let stopPrice = sim.latest.turtle ? sim.latest.turtle.stopPrice : null;
  if (stopPrice == null && sim.latest.turtle && sim.latest.turtle.entryPrice != null && ind.atr[last] != null) {
    stopPrice = sim.latest.turtle.entryPrice - TURTLE_ATR_STOP_MULT * ind.atr[last];
  }
  return {
    breakoutPrice: r2(breakoutPrice),
    breakoutDistancePct: dist(breakoutPrice),
    exitPrice: r2(exitPrice),
    exitDistancePct: dist(exitPrice),
    stopPrice: r2(stopPrice),
    stopDistancePct: dist(stopPrice),
    nextCheckDate: nextWeeklyCheckDate(bars[last].date),
  };
}

function checkNextTrigger(kind, trig, nextClose) {
  if (!trig || !Number.isFinite(nextClose)) return null;
  if (kind === 'supertrend') {
    if (trig.flipPrice == null) return null;
    if (trig.rawDir === 'long') return { rawDir: nextClose < trig.flipPrice ? -1 : 1 };
    return { rawDir: nextClose > trig.flipPrice ? 1 : -1 };
  }
  if (kind === 'ma50_20') {
    return {
      newBullish: trig.longPrice != null && nextClose > trig.longPrice,
      bearish: trig.shortPrice != null && nextClose < trig.shortPrice,
    };
  }
  return {
    longBreak: trig.breakoutPrice != null && nextClose > trig.breakoutPrice,
    shortBreak: (trig.exitPrice != null && nextClose < trig.exitPrice)
      || (trig.stopPrice != null && nextClose < trig.stopPrice),
  };
}

// ---------- 统计与图表 ----------

function maxDrawdown(nav) {
  let peak = nav[0] || 0;
  let mdd = 0;
  for (const v of nav) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = v / peak - 1;
      if (dd < mdd) mdd = dd;
    }
  }
  return mdd;
}

function drawdownSeries(nav) {
  let peak = nav[0] || 0;
  const out = new Array(nav.length);
  for (let i = 0; i < nav.length; i++) {
    const v = nav[i];
    if (v > peak) peak = v;
    out[i] = peak > 0 ? v / peak - 1 : 0;
  }
  return out;
}

function annualizedOf(nav, startIdx, endIdx) {
  if (endIdx == null || startIdx == null || endIdx <= startIdx) return null;
  const a = nav[startIdx];
  const b = nav[endIdx];
  if (!(a > 0) || !(b > 0)) return null;
  const periods = endIdx - startIdx;
  return Math.pow(b / a, 252 / periods) - 1;
}

function yearlyReturns(dates, nav) {
  const out = {};
  let prevEnd = 1;
  let i = 0;
  while (i < dates.length) {
    const year = dates[i].slice(0, 4);
    let j = i;
    while (j + 1 < dates.length && dates[j + 1].slice(0, 4) === year) j += 1;
    const end = nav[j];
    out[year] = prevEnd > 0 ? end / prevEnd - 1 : null;
    prevEnd = end;
    i = j + 1;
  }
  return out;
}

function computeStats(dates, nav, bhNav) {
  const n = nav.length;
  const mdd = maxDrawdown(nav);
  const ann = annualizedOf(nav, 0, n - 1);
  let beatYears = null;
  if (Array.isArray(bhNav) && bhNav.length === nav.length) {
    const ys = yearlyReturns(dates, nav);
    const by = yearlyReturns(dates, bhNav);
    let beat = 0;
    for (const y of Object.keys(ys)) {
      if (ys[y] == null || by[y] == null) continue;
      if (ys[y] > by[y] + 1e-12) beat += 1;
    }
    beatYears = beat;
  }
  return {
    annualized: r5(ann),
    maxDrawdown: r5(mdd),
    calmar: mdd < 0 && ann != null ? r4(ann / Math.abs(mdd)) : null,
    beatYears,
  };
}

function sampleWeekly(dates, seriesList) {
  const n = dates.length;
  const mondayOf = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    const dow = (dt.getUTCDay() + 6) % 7;
    dt.setUTCDate(dt.getUTCDate() - dow);
    return dt.toISOString().slice(0, 10);
  };
  const idx = [];
  for (let i = 0; i < n; i++) {
    if (i === n - 1 || mondayOf(dates[i]) !== mondayOf(dates[i + 1])) idx.push(i);
  }
  if (!idx.length || idx[0] !== 0) idx.unshift(0);
  return {
    dates: idx.map((i) => dates[i]),
    lists: seriesList.map((arr) => idx.map((i) => arr[i])),
  };
}

function buildChartData(bars, ind, sims, levels) {
  const n = bars.length;
  const start = Math.max(0, n - CHART_BARS);
  const dates = [];
  const close = [];
  const ma20 = [];
  const ma50 = [];
  const ma200 = [];
  const supertrend = [];
  const donchian10H = [];
  const donchian5L = [];
  for (let i = start; i < n; i++) {
    dates.push(bars[i].date);
    close.push(r2(bars[i].close));
    ma20.push(r2(ind.ma.ma20[i]));
    ma50.push(r2(ind.ma.ma50[i]));
    ma200.push(r2(ind.ma.ma200[i]));
    supertrend.push(r2(ind.st.line[i]));
    let hi = null;
    if (i >= 9) {
      hi = -Infinity;
      for (let k = i - 9; k <= i; k++) if (bars[k].high > hi) hi = bars[k].high;
    }
    let lo = null;
    if (i >= 4) {
      lo = Infinity;
      for (let k = i - 4; k <= i; k++) if (bars[k].low < lo) lo = bars[k].low;
    }
    donchian10H.push(r2(hi));
    donchian5L.push(r2(lo));
  }
  const states = {};
  const signals = {};
  for (const kind of ['supertrend', 'ma50_20', 'turtle']) {
    const sim = sims[kind];
    const sigArr = [];
    const expArr = [];
    for (let i = start; i < n; i++) {
      sigArr.push(sim.signalArr[i] === 1 ? 'long' : 'short');
      expArr.push(Math.round((sim.exposureArr[i] || 0) * 100));
    }
    states[kind] = { signal: sigArr, exposure: expArr };
    signals[kind] = (sim.actions || [])
      .filter((a) => a.date >= dates[0])
      .map((a) => {
        const i = a.i - start;
        const bar = bars[a.i];
        const m200 = ind.ma.ma200[a.i];
        return {
          ...a,
          i,
          action: a.action === 'add' ? 'buy' : 'sell',
          strategyKey: kind,
          strategyShort: STRATEGY_SHORT[kind] || kind,
          targetPos: a.positionPct != null ? a.positionPct : null,
          belowMa200: !!(bar && m200 != null && bar.close < m200),
        };
      });
  }
  return { dates, close, ma20, ma50, ma200, supertrend, donchian10H, donchian5L, states, signals, levels };
}

function buildRegime({ close, ma20, ma50, ma200, supertrend, longCount }) {
  const numOrNull = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const c = numOrNull(close);
  const m20 = numOrNull(ma20);
  const m50 = numOrNull(ma50);
  const m200 = numOrNull(ma200);
  const st = numOrNull(supertrend);
  const lc = Number.isFinite(Number(longCount)) ? Number(longCount) : 0;
  const fmt = (v) => (v != null ? `$${r2(v)}` : '—');
  const aboveMa200 = c != null && m200 != null && c >= m200;
  const reboundCond = (m50 != null && c >= m50) || (st != null && c >= st) || lc >= 1;
  const base = {
    close: r2(c),
    ma200: r2(m200),
    ma50: r2(m50),
    ma20: r2(m20),
    supertrend: r2(st),
    ma200DistancePct: c != null && m200 != null && m200 > 0 ? r2((c / m200 - 1) * 100) : null,
    longCount: lc,
    aboveMa200,
  };
  if (aboveMa200) {
    return {
      ...base,
      key: 'bull',
      tone: 'up',
      label: 'MA200 上方 · 多头趋势',
      summary: `处于牛市趋势区间；MA200（${fmt(m200)}）下方才触发减半防守`,
      confirmLevel: r2(m200),
      defenseLevel: r2(m20),
    };
  }
  if (c != null && m200 != null && c < m200 && reboundCond) {
    return {
      ...base,
      key: 'rebound',
      tone: 'warn',
      label: 'MA200 下方 · 右侧反弹修复',
      summary: `当前属反弹修复而非趋势反转；站稳 MA200（${fmt(m200)}）确认反转，跌破 MA20 ${fmt(m20)} / 超趋 ${fmt(st)} 警惕二次探底`,
      confirmLevel: r2(m200),
      defenseLevel: r2(m20 != null ? m20 : st),
    };
  }
  return {
    ...base,
    key: 'defense',
    tone: 'down',
    label: 'MA200 下方 · 弱势防守区',
    summary: `处于空头防守区间，三策略按纪律保留 50% 底仓防大回撤；关注 MA20（${fmt(m20)}）企稳与左侧超卖信号`,
    confirmLevel: r2(m200),
    defenseLevel: r2(m20),
  };
}

function normalizeSnapshotPayload(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  const w = data.chart && data.chart.window2y;
  if (w && w.signals) {
    const closeArr = Array.isArray(w.close) ? w.close : [];
    const ma200Arr = Array.isArray(w.ma200) ? w.ma200 : [];
    const signals = {};
    for (const kind of ['supertrend', 'ma50_20', 'turtle']) {
      const list = Array.isArray(w.signals[kind]) ? w.signals[kind] : [];
      signals[kind] = list.map((s) => {
        const i = s.i;
        const below = s.belowMa200 != null
          ? !!s.belowMa200
          : (Number.isFinite(Number(closeArr[i])) && Number.isFinite(Number(ma200Arr[i]))
            ? Number(closeArr[i]) < Number(ma200Arr[i])
            : false);
        return {
          ...s,
          action: s.action === 'add' || s.action === 'buy' ? 'buy' : (s.action === 'reduce' || s.action === 'sell' ? 'sell' : s.action),
          strategyKey: s.strategyKey || kind,
          strategyShort: s.strategyShort || STRATEGY_SHORT[kind] || kind,
          targetPos: s.targetPos != null ? s.targetPos : (s.positionPct != null ? s.positionPct : null),
          belowMa200: below,
        };
      });
    }
    out.chart = { ...data.chart, window2y: { ...w, signals } };
  }
  if (!out.regime && out.latest) {
    const latest = out.latest;
    const strategies = latest.strategies || {};
    const longCount = ['supertrend', 'ma50_20', 'turtle']
      .filter((k) => strategies[k] && strategies[k].signal === 'long').length;
    const w2 = out.chart && out.chart.window2y;
    const stArr = w2 && w2.supertrend;
    const stLast = Array.isArray(stArr) && stArr.length
      ? stArr[stArr.length - 1]
      : (w2 && w2.levels && w2.levels.supertrendFlip);
    out.regime = buildRegime({
      close: latest.close,
      ma20: latest.ma20,
      ma50: latest.ma50,
      ma200: latest.ma200,
      supertrend: stLast,
      longCount,
    });
  }
  return out;
}

function buildBacktestOutput(sims) {
  const base = sims.supertrend;
  const dates = base.dates;
  const kinds = ['supertrend', 'ma50_20', 'turtle'];
  const bhNav = base.buyHoldNav;
  const bhDd = drawdownSeries(bhNav);
  const navArrays = [bhNav];
  const ddArrays = [bhDd];
  for (const kind of kinds) {
    navArrays.push(sims[kind].nav);
    ddArrays.push(drawdownSeries(sims[kind].nav));
  }
  const sampledNav = sampleWeekly(dates, navArrays);
  const sampledDd = sampleWeekly(dates, ddArrays);
  const out = {
    sample: 'weekly',
    dates: sampledNav.dates,
    buyHold: {
      name: '一直拿着 QQQ',
      nav: sampledNav.lists[0].map((v) => r4(v)),
      drawdown: sampledDd.lists[0].map((v) => r5(v)),
      stats: computeStats(dates, bhNav, null),
    },
    strategies: {},
  };
  kinds.forEach((kind, idx) => {
    out.strategies[kind] = {
      name: kind === 'supertrend' ? '超级趋势' : kind === 'ma50_20' ? '50-20 均线' : '海龟突破',
      nav: sampledNav.lists[idx + 1].map((v) => r4(v)),
      drawdown: sampledDd.lists[idx + 1].map((v) => r5(v)),
      stats: computeStats(dates, sims[kind].nav, bhNav),
    };
  });
  return out;
}

function buildRules(bars, ind, sims, ma200) {
  const n = bars.length;
  const last = n - 1;
  const close = bars[last].close;
  const ma20 = ind.ma.ma20[last];
  const ma50 = ind.ma.ma50[last];
  const lv = (v) => (v != null && Number.isFinite(Number(v)) ? `$${r2(Number(v))}` : '—');
  const oversold = ma20 != null && close < ma20 * OVERSOLD_MUL;
  const ma200Checks = (signal) => [
    { label: `看空且收盘 ${lv(close)} 低于 MA200 ${lv(ma200)} 且未超卖（≥ MA20×${OVERSOLD_MUL}）→ 减至半仓`, pass: signal === -1 && ma200 != null && close < ma200 && !oversold },
    { label: `看空且收盘 ${lv(close)} 低于 MA20×${OVERSOLD_MUL}（${lv(ma20 != null ? ma20 * OVERSOLD_MUL : null)}）→ 暂缓割肉防低位洗盘`, pass: signal === -1 && ma200 != null && close < ma200 && oversold },
    { label: `看空但收盘 ${lv(close)} ≥ MA200 ${lv(ma200)} → 坚决不卖`, pass: signal === -1 && ma200 != null && close >= ma200 },
  ];

  const stRaw = ind.st.rawDir[last];
  const stDir = ind.st.dir[last];
  const stLine = ind.st.line[last];
  let rawStreak = 0;
  for (let i = last; i >= 0 && ind.st.rawDir[i] === stRaw; i--) rawStreak += 1;
  const stSignal = sims.supertrend.signalArr[last];
  const maSignal = sims.ma50_20.signalArr[last];
  const tuSignal = sims.turtle.signalArr[last];

  const prior10H = n >= TURTLE_ENTRY_HIGH + 1 ? Math.max(...bars.slice(n - 1 - TURTLE_ENTRY_HIGH, n - 1).map((b) => b.high)) : null;
  const prior5L = n >= TURTLE_EXIT_LOW + 1 ? Math.min(...bars.slice(n - 1 - TURTLE_EXIT_LOW, n - 1).map((b) => b.low)) : null;
  const turtleStop = sims.turtle.latest.turtle ? sims.turtle.latest.turtle.stopPrice : null;
  const isWeekCheck = utcWeekday(bars[last].date) === 5;

  return {
    supertrend: {
      formula: `ATR(${ST_ATR_PERIOD}) Wilder；上轨=(最高+最低)/2+${ST_MULTIPLIER}×ATR，下轨=(最高+最低)/2-${ST_MULTIPLIER}×ATR。收盘穿越翻转线改变原始方向；原始方向须连续 ${ST_CONFIRM_DAYS} 个交易日保持不变才确认翻转（过滤单日假突破），确认后按收盘价执行。`,
      checks: [
        { label: `原始方向为向上（收盘 ${lv(close)} > 翻转线 ${lv(stLine)}）`, pass: stRaw === 1 },
        { label: `原始方向已连续 ${rawStreak} 天（≥ ${ST_CONFIRM_DAYS} 天才确认翻转）`, pass: rawStreak >= ST_CONFIRM_DAYS && stDir != null && stDir === stRaw },
        { label: `确认方向为看多（当前${stDir === 1 ? '看多' : '看空'}）`, pass: stDir === 1 },
        { label: `当前信号为看多（${stSignal === 1 ? '看多' : '看空'}）`, pass: stSignal === 1 },
        ...ma200Checks(stSignal),
      ],
    },
    ma50_20: {
      formula: `收盘同时高于 MA20（近 ${MA_SHORT} 日简单均线）与 MA50（近 ${MA_LONG} 日简单均线；MA20 已在 MA50 上方时仅需站上 MA20）记为看多；收盘同时低于 MA20 与 MA50 记为看空；其余情况维持上一状态。`,
      checks: [
        { label: `收盘 ${lv(close)} > MA20 ${lv(ma20)} 且（MA20 ≥ MA50 ${lv(ma50)} 或 收盘 > MA50）`, pass: ma20 != null && ma50 != null && close > ma20 && (ma20 >= ma50 || close > ma50) },
        { label: `收盘 ${lv(close)} < MA20 ${lv(ma20)} 且 收盘 < MA50 ${lv(ma50)}`, pass: ma20 != null && ma50 != null && close < ma20 && close < ma50 },
        { label: `当前有效状态为看多（${maSignal === 1 ? '看多' : '看空'}）`, pass: maSignal === 1 },
        ...ma200Checks(maSignal),
      ],
    },
    turtle: {
      formula: `周度检查日（每周最后交易日，通常周五收盘）：收盘突破前 ${TURTLE_ENTRY_HIGH} 个交易日最高价 → 做多；收盘跌破前 ${TURTLE_EXIT_LOW} 个交易日最低价，或自入场价回撤 ${TURTLE_ATR_STOP_MULT}×ATR → 离场。非周检查日仅保留日频 ${TURTLE_ATR_STOP_MULT}×ATR 硬止损（收盘跌破止损价立即离场），其余时间维持原信号。`,
      checks: [
        { label: `今日 ${bars[last].date} ${isWeekCheck ? '是' : '不是'}周度检查日（通常周五收盘确认；下次 ${nextWeeklyCheckDate(bars[last].date)}）`, pass: isWeekCheck },
        { label: `收盘 ${lv(close)} > 前 ${TURTLE_ENTRY_HIGH} 日高 ${lv(prior10H)}（突破做多）`, pass: prior10H != null && close > prior10H },
        { label: `收盘 ${lv(close)} < 前 ${TURTLE_EXIT_LOW} 日低 ${lv(prior5L)}（跌破离场）`, pass: prior5L != null && close < prior5L },
        { label: `收盘 ${lv(close)} < ${TURTLE_ATR_STOP_MULT}ATR 止损 ${lv(turtleStop)}（周检查日或非周检查日即时离场）`, pass: turtleStop != null && close < turtleStop },
        { label: `当前周度信号为看多（${tuSignal === 1 ? '看多' : '看空'}）`, pass: tuSignal === 1 },
        ...ma200Checks(tuSignal),
      ],
    },
  };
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
      entryPrice: sims.turtle.latest.turtle ? sims.turtle.latest.turtle.entryPrice : null,
      stopPrice: trigTurtle ? trigTurtle.stopPrice : null,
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
    ma50: trigMa ? trigMa.longPrice : null,
    ma20: trigMa ? trigMa.shortPrice : null,
    turtle10H: trigTurtle ? trigTurtle.breakoutPrice : null,
    turtle5L: trigTurtle ? trigTurtle.exitPrice : null,
    turtleStop: trigTurtle ? trigTurtle.stopPrice : null,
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
      supertrend: { atrPeriod: ST_ATR_PERIOD, multiplier: ST_MULTIPLIER, confirmDays: ST_CONFIRM_DAYS },
      ma: { long: MA_LONG, short: MA_SHORT },
      turtle: { entryHigh: TURTLE_ENTRY_HIGH, exitLow: TURTLE_EXIT_LOW, atrStopMult: TURTLE_ATR_STOP_MULT, weekly: true },
      takeProfitMul: TAKE_PROFIT_MUL,
      coverMul: COVER_MUL,
      oversoldMul: OVERSOLD_MUL,
      overheatedMul: OVERHEATED_MUL,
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
      takeProfitMul: TAKE_PROFIT_MUL,
      coverMul: COVER_MUL,
      sharedFormula: `三策略共用仓位规则：初始满仓 100%；看空且收盘低于 MA200（200 日均线）→ 减至半仓 50%，但收盘低于 MA20×${OVERSOLD_MUL}（短线超卖）时暂缓割肉；看空但收盘仍在 MA200 上方 → 坚决不卖；较成本 +20% 且趋势转弱或收盘 ≥ MA20×${OVERHEATED_MUL}（过热）→ 止盈减至 50%；较成本 -5% 补回满仓 100%（50-20 均线止盈后须等下一次新看多信号才补仓）。`,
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
  getQqqTop3Strategy,
  warmupQqqTop3Strategy,
  collect,
  KV_KEY,
  TTL_MS,
  FEE_RATE,
  START_DATE,
  calcSma,
  calcAtrWilder,
  confirmSupertrend,
  runSupertrend,
  runMa5020,
  calcIndicators,
  weekCheckFlags,
  nextWeeklyCheckDate,
  decidePosition,
  simulateStrategy,
  computeNextTriggers,
  checkNextTrigger,
  buildSnapshot,
  buildChartData,
  buildRegime,
  normalizeSnapshotPayload,
  computeStats,
  maxDrawdown,
  latestCompletedUsTradingDate,
  loadQqqBars,
  _internal: { fetchTencentFull, fetchYahooFull, fetchSinaFull, fetchEastmoneyFull, fetchSqliteFull, sanitizeRows, mergeRows },
};
