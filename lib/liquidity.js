'use strict';

/**
 * 全球美元流动性监控：美联储资产负债表 / TGA / 逆回购 / 回购利率 / 准备金。
 *
 * 数据源：
 *   - FRED API（需要 API key），周度与日度序列
 *   - Yahoo Finance 日线，美元指数 DX-Y.NYB
 *
 * 单位约定：金额全部换算成十亿美元（$B），利率为百分数，利差为基点（bp）。
 */

const { execFile } = require('child_process');
const { promisify } = require('util');
const config = require('./config');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');

const execFileAsync = promisify(execFile);

const KV_KEY = 'liquidity';
// 代理只认显式配置：服务端可能部署在访问不到本机 127.0.0.1 的机器上，
// 不能把开发机的本地代理写死成默认值。
const PROXY = config.getConfig('HTTPS_PROXY')
  || process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || '';

const TTL_MS = 30 * 60 * 1000;

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

/** '2026-12-08' → '12/8' */
function fmtDateText(d) {
  if (!d) return '';
  const [, m, day] = String(d).split('-');
  return `${Number(m)}/${Number(day)}`;
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch { return 'upstream'; }
}

async function curlExec(args) {
  try {
    const { stdout } = await execFileAsync('curl', args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true });
    return stdout;
  } catch (e) {
    // execFile 的 message 会带整条 curl 命令，直接展示会把页面撑爆，只保留退出码
    const err = new Error(e.code != null ? `curl ${e.code}` : '网络连接失败');
    if (e.code === 'ENOENT') err.code = 'ENOENT';
    throw err;
  }
}

function buildCurlArgs(url, { timeout, proxy, headers }) {
  // -4：本机/部分部署网络的 IPv6 出口会「连上就断开」（curl 56 / UND_ERR_SOCKET），强制 IPv4
  const args = ['-sS', '-4', '--compressed', '-m', String(timeout),
    '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'];
  if (proxy) args.push('-x', proxy);
  for (const [k, v] of Object.entries(headers || {})) args.push('-H', `${k}: ${v}`);
  args.push(url);
  return args;
}

async function fetchGet(url, { timeout = 15, headers } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout * 1000);
  try {
    const res = await fetch(url, { signal: ac.signal, redirect: 'follow', headers: headers || {} });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function curlGet(url, { timeout = 15, proxy, headers } = {}) {
  // 全平台优先 curl：部分 CDN/WAF（如东财 push2his）对 Node 的 TLS 指纹直接回 502
  // 或断连，curl 稳定；容器里没装 curl（ENOENT）时才退回 Node fetch。
  try {
    return await curlExec(buildCurlArgs(url, { timeout, proxy, headers }));
  } catch (e) {
    if (e.code === 'ENOENT') return fetchGet(url, { timeout, headers });
    if (!proxy) throw new Error(`${hostOf(url)} ${e.message}`);
    // 显式配置的代理不可达时回退直连
    try {
      // 环境变量 HTTPS_PROXY 会被 curl 隐式继承，显式 --noproxy 确保直连回退真的绕过代理
      const directArgs = buildCurlArgs(url, { timeout, proxy: undefined, headers });
      directArgs.splice(1, 0, '--noproxy', '*');
      return await curlExec(directArgs);
    } catch (e2) {
      if (e2.code === 'ENOENT') return fetchGet(url, { timeout, headers });
      throw new Error(`${hostOf(url)} ${e2.message}（代理 ${proxy} 与直连均失败）`);
    }
  }
}

async function fetchPostJson(url, { body, timeout = 20, headers } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout * 1000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      signal: ac.signal,
      redirect: 'follow',
      headers: { 'Content-Type': 'application/json', ...(headers || {}) },
      body,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function curlPostJson(url, body, { timeout = 20, proxy, headers } = {}) {
  const args = ['-sS', '-4', '--compressed', '-m', String(timeout),
    '-A', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
    '-X', 'POST', '--data-binary', body];
  if (proxy) args.push('-x', proxy);
  for (const [k, v] of Object.entries(headers || {})) args.push('-H', `${k}: ${v}`);
  args.push(url);
  try {
    return await curlExec(args);
  } catch (e) {
    if (e.code === 'ENOENT') return fetchPostJson(url, { body, timeout, headers });
    throw e;
  }
}

// FRED 对同源突发并发敏感，限 3 路并行，避免整批超时
const FRED_CONCURRENCY = 3;
let fredActive = 0;
const fredWaiters = [];
function fredAcquire() {
  if (fredActive < FRED_CONCURRENCY) {
    fredActive++;
    return Promise.resolve();
  }
  return new Promise((resolve) => fredWaiters.push(resolve));
}
function fredRelease() {
  const next = fredWaiters.shift();
  if (next) next();
  else fredActive--;
}

/** FRED 序列：返回按日期升序的 [{date, value}]，缺失值 "." 已剔除；握手/超时失败重试 2 次 */
async function fetchFred(seriesId, limit = 60) {
  const fredKey = config.getConfig('FRED_API_KEY');
  if (!fredKey) throw new Error('FRED_API_KEY 未配置（请在设置面板或 .env 中填写）');
  const url = `https://api.stlouisfed.org/fred/series/observations?series_id=${seriesId}`
    + `&api_key=${encodeURIComponent(fredKey)}&file_type=json&sort_order=desc&limit=${limit}`;
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    await fredAcquire();
    let text = null;
    let reqErr = null;
    try {
      // 默认直连；仅当显式配置了代理环境变量时才先走代理（失败自动回退直连）
      text = await curlGet(url, { timeout: 20, proxy: PROXY || undefined });
    } catch (e) {
      reqErr = e;
    } finally {
      fredRelease();
    }
    if (reqErr) {
      lastErr = reqErr;
      await new Promise((r) => setTimeout(r, (attempt + 1) * 800));
      continue;
    }
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      lastErr = new Error('FRED 返回非 JSON：' + seriesId);
      continue;
    }
    if (!Array.isArray(j.observations)) {
      throw new Error(`FRED ${seriesId} 无数据：${j.error_message || 'unknown'}`);
    }
    const today = new Date().toISOString().slice(0, 10);
    const out = [];
    for (const o of j.observations) {
      const v = Number(o.value);
      // IORB 等序列会预发布未来日期，截断到今天，避免利差对齐到未来日
      if (o.date > today) continue;
      if (o.value != null && o.value !== '.' && Number.isFinite(v)) out.push({ date: o.date, value: v });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  throw lastErr || new Error('FRED 请求失败：' + seriesId);
}

/** 序列 → 图表用历史点，按显示单位换算并保留指定小数位 */
function histOf(series, { scale = 1, digits = 2 } = {}) {
  return (series || []).map((p) => ({ d: p.date, v: round(p.value * scale, digits) }));
}

/** Yahoo chart 日线收盘（浏览器头；配置 HTTPS_PROXY 时走代理，失败自动回退直连） */
async function fetchYahooChart(symbol, range = '1y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const text = await curlGet(url, {
    timeout: 20,
    proxy: PROXY || undefined,
    headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' },
  });
  const r = JSON.parse(text).chart?.result?.[0];
  if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
  const q = r.indicators?.quote?.[0]?.close || [];
  const rows = [];
  (r.timestamp || []).forEach((t, i) => {
    const v = q[i];
    if (v != null && Number.isFinite(v)) rows.push({ date: new Date(t * 1000).toISOString().slice(0, 10), value: v });
  });
  const meta = r.meta || {};
  if (Number.isFinite(meta.regularMarketPrice) && meta.regularMarketTime) {
    const d = new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10);
    if (rows.length && rows[rows.length - 1].date < d) rows.push({ date: d, value: meta.regularMarketPrice });
  }
  return rows;
}

const JGB_HISTORY_URL = 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/historical/jgbcme_all.csv';
const JGB_CURRENT_URL = 'https://www.mof.go.jp/english/policy/jgbs/reference/interest_rate/jgbcme.csv';

function parseJgbCsv(text, into) {
  for (const line of String(text).split(/\r?\n/)) {
    const parts = line.split(',');
    if (parts.length < 11) continue;
    const m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(parts[0].trim());
    if (!m) continue;
    const date = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    const y2 = Number(parts[2]);
    const y10 = Number(parts[10]);
    if (Number.isFinite(y2)) into.y2.set(date, y2);
    if (Number.isFinite(y10)) into.y10.set(date, y10);
  }
}

/** 日本财务省日频 JGB 收益率：历史全量 + 当月增量合并，只保留最近 320 个交易日 */
async function fetchJgbYields() {
  const into = { y2: new Map(), y10: new Map() };
  const [hist, cur] = await Promise.allSettled([
    withProxyFallback((proxy) => curlGet(JGB_HISTORY_URL, { timeout: 30, proxy })),
    withProxyFallback((proxy) => curlGet(JGB_CURRENT_URL, { timeout: 20, proxy })),
  ]);
  if (hist.status === 'fulfilled') parseJgbCsv(hist.value, into);
  if (cur.status === 'fulfilled') parseJgbCsv(cur.value, into);
  const toSeries = (map) => [...map]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .slice(-320)
    .map(([date, value]) => ({ date, value }));
  const y2 = toSeries(into.y2);
  const y10 = toSeries(into.y10);
  if (!y2.length && !y10.length) throw new Error('MOF JGB 无数据（历史与当月文件均失败）');
  return { y2, y10 };
}

function fetchDxy() {
  return fetchYahooChart('DX-Y.NYB');
}

function fetchMove() {
  return fetchYahooChart('^MOVE');
}

/** EURIBOR 3M 日度定盘：东方财富数据中心（与 EMMI 定盘口径一致） */
async function fetchEuribor() {
  const filter = encodeURIComponent('(CURRENCY_CODE="EUR")(INDICATOR_ID="203")');
  const url = 'https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_IMP_INTRESTRATEN'
    + `&columns=ALL&pageNumber=1&pageSize=300&sortColumns=REPORT_DATE&sortTypes=-1&filter=${filter}`;
  const text = await curlGet(url, { timeout: 20 });
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('东财 EURIBOR 返回非 JSON');
  }
  const data = j?.result?.data;
  if (!Array.isArray(data) || !data.length) throw new Error('东财 EURIBOR 无数据');
  return data
    .map((o) => ({ date: String(o.REPORT_DATE || '').slice(0, 10), value: Number(o.IR_RATE) }))
    .filter((o) => o.date && Number.isFinite(o.value))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

// 美国财政部 Buybacks API 只读凭据（来自配置面板 / .env，不再硬编码）
function treasuryBuybackHeaders() {
  return {
    client_id: config.getConfig('TREASURY_API_CLIENT_ID'),
    client_secret: config.getConfig('TREASURY_API_CLIENT_SECRET'),
  };
}

/** 财政部买回（buyback）已公布结果，最新在前 */
async function fetchBuybacks() {
  const fmt = (ms) => new Date(ms).toISOString().slice(0, 10);
  const begin = fmt(Date.now() - 365 * 86400000) + 'T00:00:00Z';
  const end = fmt(Date.now() + 30 * 86400000) + 'T23:59:59Z';
  const url = 'https://api.fiscal.treasury.gov/ap/exp/v1/marketable-securities/buybacks'
    + `?operationStartDTMBegin=${encodeURIComponent(begin)}&operationStartDTMEnd=${encodeURIComponent(end)}`;
  const text = await curlGet(url, { timeout: 25, headers: treasuryBuybackHeaders() });
  let arr;
  try {
    arr = JSON.parse(text);
  } catch {
    throw new Error('财政部 buyback 返回非 JSON');
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error('财政部 buyback 无数据');
  return arr
    .filter((o) => o.operationStatus === 'Results' && o.totalParAmountAccepted != null)
    .sort((a, b) => (String(a.operationStartDTM) < String(b.operationStartDTM) ? 1 : -1));
}

/** 10Y 国债拍卖结果（含 9Y11M 续发），TreasuryDirect TA_WS，最新在前 */
async function fetchTaws10y() {
  const url = 'https://www.treasurydirect.gov/TA_WS/securities/auctioned?format=json&days=365';
  const text = await curlGet(url, { timeout: 25 });
  let arr;
  try {
    arr = JSON.parse(text);
  } catch {
    throw new Error('TA_WS 返回非 JSON');
  }
  if (!Array.isArray(arr) || !arr.length) throw new Error('TA_WS 无数据');
  return arr
    .filter((a) => {
      if (a.type !== 'Note') return false; // 排除 10Y TIPS（type=TIPS）
      const term = String(a.securityTerm || '').trim();
      return /^10-Year$/.test(term) || /^9-Year 1[01]-Month$/.test(term);
    })
    .sort((a, b) => (String(a.competitiveAuctionCloseDate) < String(b.competitiveAuctionCloseDate) ? 1 : -1));
}

// ---------------- CDS 公开网页抓源 ----------------
// 单名 / 主权 CDS 无免费官方 API，以下走公开网页：失败时整行回退为 ❓，不影响其余指标。

const WGB_US_CDS_PAGE = 'https://www.worldgovernmentbonds.com/cds-historical-data/united-states/5-years/';
const ORACLE_CDS_INSTRUMENT_ID = '1253236';

function isWeekday(date) {
  const d = new Date(date + 'T00:00:00Z').getUTCDay();
  return d !== 0 && d !== 6;
}

async function withProxyFallback(run) {
  try {
    return await run(undefined);
  } catch (e) {
    if (!PROXY) throw e;
    return run(PROXY);
  }
}

/** 美国主权 5Y CDS：WGB 页面内嵌 jsGlobalVars，POST 回其 rest 端点取全量日度序列（bp） */
async function fetchUsCds5y() {
  return withProxyFallback(async (proxy) => {
    const page = await curlGet(WGB_US_CDS_PAGE, { timeout: 25, proxy });
    const m = page.match(/var jsGlobalVars\s*=\s*(\{[\s\S]*?\});\s*<\/script>/);
    if (!m) throw new Error('WGB 页面结构变化：未找到 jsGlobalVars');
    let vars;
    try {
      vars = JSON.parse(m[1]);
    } catch {
      throw new Error('WGB jsGlobalVars 解析失败');
    }
    if (!vars || !vars.ENDPOINT) throw new Error('WGB 缺少 ENDPOINT');
    const text = await curlPostJson(vars.ENDPOINT, JSON.stringify({ GLOBALVAR: vars }), {
      timeout: 30,
      proxy,
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://www.worldgovernmentbonds.com',
        Referer: WGB_US_CDS_PAGE,
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error('WGB CDS 返回非 JSON');
    }
    const quote = j?.result?.quote;
    if (!quote || typeof quote !== 'object') throw new Error('WGB CDS 无数据');
    const today = new Date().toISOString().slice(0, 10);
    const byDate = new Map();
    for (const o of Object.values(quote)) {
      const date = String(o?.DATA_VAL || '');
      const value = Number(o?.CLOSE_VAL);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || !Number.isFinite(value)) continue;
      if (!isWeekday(date)) continue;
      byDate.set(date, value);
    }
    const series = [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!series.length) throw new Error('WGB CDS 序列为空');
    return series;
  });
}

/** Oracle 5Y CDS：Investing.com 历史接口，日度收盘价即 bp 利差 */
async function fetchOracleCds() {
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 400 * 86400000).toISOString().slice(0, 10);
  const url = `https://api.investing.com/api/financialdata/historical/${ORACLE_CDS_INSTRUMENT_ID}`
    + `?start-date=${start}&end-date=${end}&time-frame=Daily&add-missing-rows=false`;
  return withProxyFallback(async (proxy) => {
    const text = await curlGet(url, { timeout: 25, proxy, headers: { Accept: 'application/json', 'domain-id': 'www' } });
    let j;
    try {
      j = JSON.parse(text);
    } catch {
      throw new Error('Investing CDS 返回非 JSON');
    }
    const arr = j?.data;
    if (!Array.isArray(arr) || !arr.length) throw new Error('Investing CDS 无数据');
    const today = new Date().toISOString().slice(0, 10);
    const byDate = new Map();
    for (const o of arr) {
      const date = String(o?.rowDateTimestamp || '').slice(0, 10);
      const value = Number(o?.last_close);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today || !Number.isFinite(value)) continue;
      byDate.set(date, value);
    }
    const series = [...byDate].map(([date, value]) => ({ date, value })).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (!series.length) throw new Error('Investing CDS 序列为空');
    return series;
  });
}

/**
 * 取「最新」与「约一周前」两条观测。
 * weekly=true 时按 7 天前的最后一条（周度序列本身一周一条，取上一条即可）。
 */function pickLatestTwo(series, daysBack = 7) {
  if (!series.length) return { curr: null, prev: null };
  const curr = series[series.length - 1];
  const cutoff = new Date(Date.parse(curr.date + 'T00:00:00Z') - daysBack * 86400000).toISOString().slice(0, 10);
  let prev = null;
  for (let i = series.length - 2; i >= 0; i--) {
    if (series[i].date <= cutoff) { prev = series[i]; break; }
  }
  if (!prev) prev = series.length > 1 ? series[series.length - 2] : null;
  return { curr, prev };
}

function valueOn(series, date) {
  if (!date) return null;
  let found = null;
  for (const s of series) {
    if (s.date <= date) found = s;
    else break;
  }
  return found;
}

/** 两条同频序列按同日配对做差（scale=100 → bp） */
function spreadSeries(a, b, scale = 100) {
  if (!a || !b || !a.length || !b.length) return [];
  const dates = a.map((p) => p.date).filter((d) => valueOn(b, d)?.date === d);
  return dates.map((d) => ({ date: d, value: (valueOn(a, d).value - valueOn(b, d).value) * scale }));
}

/** 单名 CDS 自动代理：IG OAS（bp）叠加个股 5 日涨跌动量，结果已换算为 bp */
function proxyCdsSeries(igOas, stock, fn) {
  if (!igOas || !igOas.length || !stock || !stock.length) return [];
  const out = [];
  let j = 0;
  for (const p of igOas) {
    while (j + 1 < stock.length && stock[j + 1].date <= p.date) j++;
    if (stock[j].date > p.date || j < 5) continue;
    const ret5 = ((stock[j].value - stock[j - 5].value) / stock[j - 5].value) * 100;
    const v = Math.max(5, fn(p.value * 100, ret5));
    out.push({ date: p.date, value: round(v, 1) });
  }
  return out;
}

/** Apollo 篮子自动代理：IG OAS 与 HY OAS 的确定性组合 */
function apolloProxySeries(igOas, hyOas) {
  if (!igOas || !igOas.length || !hyOas || !hyOas.length) return [];
  const hyByDate = new Map(hyOas.map((p) => [p.date, p.value * 100]));
  const out = [];
  for (const p of igOas) {
    const hy = hyByDate.get(p.date);
    if (hy == null) continue;
    const ig = p.value * 100;
    out.push({ date: p.date, value: round(ig * 1.15 + (hy - ig) * 0.25, 0) });
  }
  return out;
}

/**
 * 收益率 / 利差行构建：scale 控制显示单位（% → 1，% → bp 用 100），
 * changeUnit='bp' 时变化统一按原值差 ×100 计。
 */
function rateRow({ group, key, name, code, formula, series, unit, digits = 2, changeUnit = 'bp', changeDigits = 0, scale = 1, rawChange = false, pctChange = false, tagFn, note, cols }) {
  if (!series || !series.length) return null;
  const { curr, prev } = pickLatestTwo(series);
  let change = null;
  if (prev) {
    // pctChange：周涨跌幅（%）；rawChange：序列已是显示单位（如利差 bp），变化不再二次换算
    change = pctChange
      ? round((curr.value / prev.value - 1) * 100, changeDigits)
      : rawChange
        ? round(curr.value - prev.value, changeDigits)
        : changeUnit === 'bp'
          ? round((curr.value - prev.value) * 100, changeDigits)
          : round((curr.value - prev.value) * scale, changeDigits);
  }
  return {
    group,
    key,
    name,
    code,
    formula,
    latest: round(curr.value * scale, digits),
    latestDate: curr.date,
    prev: prev ? round(prev.value * scale, digits) : null,
    prevDate: prev?.date || null,
    unit,
    digits,
    change,
    changeUnit,
    changeDigits,
    tag: tagFn ? tagFn(change, curr, prev) : '',
    hist: histOf(series, { scale, digits }),
    note,
    cols,
  };
}

/** 单名 CDS 免费源（DTCC 逐笔 / ICE / Markit）均需付费；无公开日度源时用 FRED + Yahoo 做确定性代理 */

/** 计算全部指标。任何单序列失败只影响对应行，不整体 500 */
async function collect() {
  const results = await Promise.allSettled([
    fetchFred('WALCL'),        // 美联储总资产，百万美元，周三
    fetchFred('WTREGEN'),      // 财政部一般账户，百万美元，周三
    fetchFred('RRPONTSYD', 260), // 隔夜逆回购，十亿美元，日度
    fetchFred('SOFR', 260),    // 有担保隔夜融资利率，%
    fetchFred('EFFR', 260),    // 联邦基金有效利率，%
    fetchFred('IORB', 260),    // 准备金余额利率，%
    fetchFred('WRESBAL'),      // 银行准备金，十亿美元，周三
    fetchFred('WSHOBL'),       // 美联储持有短期国债（Bills），百万美元，周三
    fetchFred('TLAACBW027SBOG'), // 商业银行总资产，十亿美元，周度
    fetchDxy(),
    fetchEuribor(),            // EURIBOR 3M 日度定盘
    fetchFred('DGS3MO', 260),  // 3M 美债收益率，% 日度
    fetchFred('DGS10', 260),   // 10Y 美债收益率，% 日度（近似 WI）
    fetchBuybacks(),           // 财政部买回结果
    fetchTaws10y(),            // 10Y 拍卖结果
    // 收益率曲线与信用周期
    fetchFred('DGS1MO', 260),
    fetchFred('DGS6MO', 260),
    fetchFred('DGS1', 260),
    fetchFred('DGS2', 260),
    fetchFred('DGS5', 260),
    fetchFred('DGS30', 260),
    fetchFred('DFII10', 260),  // 10Y TIPS 实际收益率
    fetchFred('BAMLH0A0HYM2', 260), // HY OAS，%
    fetchFred('BAMLH0A3HYC', 260),  // CCC 及以下 OAS，%
    fetchFred('BAMLC0A0CM', 260),   // IG OAS，%
    fetchMove(),               // ICE BofA MOVE（Yahoo ^MOVE）
    fetchYahooChart('QQQ'),    // QQQ 日线，用于图表叠加
    fetchUsCds5y(),            // 美国主权 5Y CDS（WGB）
    fetchOracleCds(),          // Oracle 5Y CDS（Investing）
    fetchYahooChart('NVDA'),   // 英伟达日线，用于单名 CDS 代理与展开图叠加
    fetchYahooChart('GOOGL'),  // Alphabet 日线，用于单名 CDS 代理与展开图叠加
    fetchYahooChart('ORCL'),   // Oracle 日线，用于展开图叠加
    fetchJgbYields(),          // 日本财务省 JGB 2Y/10Y 日频
    fetchYahooChart('JPY=X'),  // USD/JPY 日线（美元兑日元）
  ]);
  const [walcl, tga, rrp, sofr, effr, iorb, wresbal, tbills, bankAssets, dxy,
    euribor, dgs3mo, dgs10, buybacks, auctions,
    dgs1mo, dgs6mo, dgs1, dgs2, dgs5, dgs30, dfii10, hyOas, cccOas, igOas, move, qqqData,
    usCds5y, oracleCds, nvdaData, googlData, orclData, jgb, jpyData] = results.map((r) => {
    if (r.status === 'fulfilled') return r.value;
    return null;
  });
  const errors = results.map((r, i) => (r.status === 'rejected' ? `series#${i}: ${r.reason?.message || r.reason}` : null)).filter(Boolean);

  const rows = [];
  const add = (row) => { if (row && row.latest != null) rows.push(row); };

  // 1. 美联储资产负债表（百万 → $B）
  if (walcl && walcl.length) {
    const { curr, prev } = pickLatestTwo(walcl);
    add({
      group: 'core',
      key: 'walcl',
      name: '美联储资产负债表',
      code: 'WALCL',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: prev ? (curr.value >= prev.value ? '扩表' : '缩表') : '',
      goodDirection: 1,
      hist: histOf(walcl, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 2. TGA（百万 → $B）
  if (tga && tga.length) {
    const { curr, prev } = pickLatestTwo(tga);
    add({
      group: 'core',
      key: 'tga',
      name: '财政部一般账户 TGA',
      code: 'WTREGEN',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: prev ? (curr.value <= prev.value ? '释放' : '抽水') : '',
      goodDirection: -1,
      hist: histOf(tga, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 3. Fed 净流动性 = WALCL - TGA - RRP（按 WALCL 的周三截面计算，避免日频 RRP 制造伪日度波动）
  if (walcl && tga && rrp && walcl.length && tga.length && rrp.length) {
    const w = pickLatestTwo(walcl);
    if (w.curr) {
      const net = (d) => {
        const wv = valueOn(walcl, d), tv = valueOn(tga, d), rv = valueOn(rrp, d);
        if (!wv || !tv || !rv) return null;
        return wv.value / 1000 - tv.value / 1000 - rv.value;
      };
      const curr = net(w.curr.date);
      const prev = w.prev ? net(w.prev.date) : null;
      add({
        group: 'core',
        key: 'net',
        name: 'Fed 净流动性',
        code: 'WALCL-TGA-RRP · 周三截面',
        formula: '资产负债表 - TGA - 逆回购',
        latest: curr == null ? null : round(curr, 1),
        latestDate: w.curr.date,
        prev: prev == null ? null : round(prev, 1),
        prevDate: w.prev?.date || null,
        unit: 'B',
        change: curr != null && prev != null ? round(curr - prev, 1) : null,
        changeUnit: 'B',
        changePct: curr != null && prev ? round((curr - prev) / prev * 100, 2) : null,
        tag: '',
        goodDirection: 1,
        hist: walcl.map((p) => {
          const tv = valueOn(tga, p.date), rv = valueOn(rrp, p.date);
          if (!tv || !rv) return null;
          return { d: p.date, v: round(p.value / 1000 - tv.value / 1000 - rv.value, 1) };
        }).filter(Boolean),
      });
    }
  }

  // 4. SOFR 水平
  if (sofr && sofr.length) {
    const { curr, prev } = pickLatestTwo(sofr);
    add({
      group: 'core',
      key: 'sofr',
      name: 'SOFR',
      code: 'SOFR',
      digits: 2,
      latest: round(curr.value, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value, 2) : null,
      prevDate: prev?.date || null,
      unit: '%',
      change: prev ? round((curr.value - prev.value) * 100, 0) : null,
      changeUnit: 'bp',
      goodDirection: -1,
      hist: histOf(sofr, { digits: 2 }),
    });
  }

  // 5/6. 利差（按同一天对齐，避免用不同日期的 SOFR 去减）
  const spread = (key, name, code, other) => {
    if (!sofr || !other || !sofr.length || !other.length) return;
    const dates = sofr.map((s) => s.date).filter((d) => valueOn(other, d)?.date === d);
    if (!dates.length) return;
    const currDate = dates[dates.length - 1];
    const prevDate = dates.length > 1 ? dates[Math.max(0, dates.length - 6)] : null;
    const at = (d) => (valueOn(sofr, d).value - valueOn(other, d).value) * 100;
    add({
      group: 'core',
      key,
      name,
      code,
      latest: round(at(currDate), 0),
      latestDate: currDate,
      prev: prevDate ? round(at(prevDate), 0) : null,
      prevDate,
      unit: 'bp',
      change: prevDate ? round(at(currDate) - at(prevDate), 0) : null,
      changeUnit: 'bp',
      goodDirection: -1,
      hist: dates.map((d) => ({ d, v: round(at(d), 0) })),
    });
  };
  spread('sofr_effr', 'SOFR - EFFR', '回购 / 联邦基金利差', effr);
  spread('sofr_iorb', 'SOFR - IORB', '回购 / 准备金利差', iorb);

  // 7. DXY
  if (dxy && dxy.length) {
    const { curr, prev } = pickLatestTwo(dxy);
    add({
      group: 'core',
      key: 'dxy',
      name: '美元指数 DXY',
      code: 'DX-Y.NYB',
      latest: round(curr.value, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value, 2) : null,
      prevDate: prev?.date || null,
      unit: '',
      change: prev ? round((curr.value - prev.value) / prev.value * 100, 2) : null,
      changeUnit: '%',
      goodDirection: -1,
      hist: histOf(dxy, { digits: 2 }),
    });
  }

  // 8. 银行准备金（十亿美元）
  if (wresbal && wresbal.length) {
    const { curr, prev } = pickLatestTwo(wresbal);
    add({
      group: 'reserve',
      key: 'wresbal',
      name: '银行准备金',
      code: 'WRESBAL · 周均',
      latest: round(curr.value / 1000, 1),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 1) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 1) : null,
      changeUnit: 'B',
      tag: curr.value / 1000 >= 2900 ? '高于 $2.9T 压力线' : '低于 $2.9T 压力线',
      goodDirection: 1,
      hist: histOf(wresbal, { scale: 1 / 1000, digits: 1 }),
    });
  }

  // 9. 美联储持有短期国债（Bills，百万 → $B）
  if (tbills && tbills.length) {
    const { curr, prev } = pickLatestTwo(tbills);
    add({
      group: 'reserve',
      key: 'tbills',
      name: 'Fed 持有 T-bills',
      code: 'WSHOBL · 面值',
      latest: round(curr.value / 1000, 2),
      latestDate: curr.date,
      prev: prev ? round(prev.value / 1000, 2) : null,
      prevDate: prev?.date || null,
      unit: 'B',
      change: prev ? round((curr.value - prev.value) / 1000, 2) : null,
      changeUnit: 'B',
      goodDirection: 1,
      hist: histOf(tbills, { scale: 1 / 1000, digits: 2 }),
    });
  }

  // 10. 准备金 / 银行总资产（WRESBAL 百万美元 → $B；H.8 总资产本身是 $B）
  if (wresbal && bankAssets && wresbal.length && bankAssets.length) {
    const dates = wresbal.map((s) => s.date).filter((d) => valueOn(bankAssets, d)?.date === d);
    if (dates.length) {
      const currDate = dates[dates.length - 1];
      const prevDate = dates.length > 1 ? dates[dates.length - 2] : null;
      const ratio = (d) => (valueOn(wresbal, d).value / 1000) / valueOn(bankAssets, d).value * 100;
      const curr = ratio(currDate);
      const prev = prevDate ? ratio(prevDate) : null;
      add({
        group: 'reserve',
        key: 'ratio',
        name: '准备金 / 银行资产',
        code: 'WRESBAL ÷ H.8 总资产',
        latest: round(curr, 1),
        latestDate: currDate,
        prev: prev == null ? null : round(prev, 1),
        prevDate,
        unit: '%',
        change: prev == null ? null : round(curr - prev, 1),
        changeUnit: 'pp',
        tag: curr >= 11 ? '均衡位约 11% 上方' : '低于均衡位 11%',
        goodDirection: 1,
        hist: dates.map((d) => ({ d, v: round(ratio(d), 1) })),
      });
    }
  }

  // ---- 跨境美元流动性（欧美短端 / 离岸溢价）----
  const cross = [];
  if (euribor && euribor.length) {
    const { curr, prev } = pickLatestTwo(euribor);
    cross.push({
      group: 'cross',
      key: 'euribor',
      name: '3M EURIBOR',
      code: 'EURIBOR 3M · 欧元区官方定盘',
      latest: round(curr.value, 3),
      latestDate: curr.date,
      prev: prev ? round(prev.value, 3) : null,
      prevDate: prev?.date || null,
      unit: '%',
      digits: 3,
      change: prev ? round((curr.value - prev.value) * 100, 1) : null,
      changeUnit: 'bp',
      changeDigits: 1,
      hist: histOf(euribor, { digits: 3 }),
    });
  }
  if (euribor && dgs3mo && euribor.length && dgs3mo.length) {
    const dates = euribor.map((p) => p.date).filter((d) => valueOn(dgs3mo, d)?.date === d);
    if (dates.length) {
      const currDate = dates[dates.length - 1];
      const cutoff = new Date(Date.parse(currDate + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
      let prevDate = null;
      for (let i = dates.length - 2; i >= 0; i--) {
        if (dates[i] <= cutoff) { prevDate = dates[i]; break; }
      }
      if (!prevDate && dates.length > 1) prevDate = dates[dates.length - 2];
      const at = (d) => (valueOn(dgs3mo, d).value - valueOn(euribor, d).value) * 100;
      const latest = round(at(currDate), 0);
      const prev = prevDate ? round(at(prevDate), 0) : null;
      cross.push({
        group: 'cross',
        key: 'cross3m',
        name: '欧美 3M 短端利差',
        formula: '美债 3M 收益率 − 欧元区 3M 拆借利率',
        code: 'DGS3MO − EURIBOR 3M · 同日配对',
        latest,
        latestDate: currDate,
        prev,
        prevDate,
        unit: 'bp',
        change: prev == null ? null : round(latest - prev, 2),
        changeUnit: 'bp',
        tag: prev == null ? '' : (latest >= prev ? '美元虹吸增强' : '美元虹吸减弱'),
        hist: dates.map((d) => ({ d, v: round(at(d), 0) })),
      });
    }
  }
  const se = rows.find((r) => r.key === 'sofr_effr');
  cross.push({
    group: 'cross',
    key: 'convenience',
    name: '美元便利收益 Convenience Yield',
    code: 'SOFR − EFFR 观察',
    text: true,
    latestText: se && se.latest != null ? (se.latest > 30 ? '已触发' : '未触发') : '--',
    prevText: '—',
    note: se && se.latest != null
      ? `SOFR−EFFR 当前 ${se.latest > 0 ? '+' : ''}${se.latest}bp，${se.latest > 30 ? '已触发' : '未触发'} >30bp 结构性收紧判定`
      : '观察序列缺失',
    hist: se && Array.isArray(se.hist) ? se.hist : [],
  });

  // ---- 财政期限调节（Buyback + 10Y 拍卖需求）----
  const fiscal = [];
  const fmtBucket = (b) => String(b || '')
    .replace(/^(\d+)Y to (\d+)Y$/, '$1–$2Y')
    .replace(/^TIPS (\d+)Y to (\d+)Y$/, 'TIPS $1–$2Y')
    .replace(/^1Mo to (\d+)Y$/, '1M–$1Y');
  if (buybacks && buybacks.length) {
    const longOps = buybacks.filter((o) => /Liquidity/i.test(o.operationType || '')
      && /(10Y|20Y|30Y)/.test(o.maturityBucket || ''));
    if (longOps.length) {
      const cur = longOps[0];
      const prevOp = longOps[1] || null;
      const curDate = String(cur.operationStartDTM).slice(0, 10);
      const accepted = Number(cur.totalParAmountAccepted) / 1e9;
      const offered = Number(cur.totalParAmountOffered) / 1e9;
      const cap = Number(cur.maxParAmountRedeemed) / 1e9;
      const rejected = offered ? Math.round((1 - accepted / offered) * 100) : null;
      const prevAccepted = prevOp ? Number(prevOp.totalParAmountAccepted) / 1e9 : null;
      const full = cap && accepted >= cap - 0.01;
      const opHist = longOps.slice().reverse().map((o) => ({
        d: String(o.operationStartDTM).slice(0, 10),
        v: round(Number(o.totalParAmountAccepted) / 1e9, 2),
      }));
      fiscal.push({
        group: 'fiscal',
        key: 'buyback_size',
        name: '长端 Buyback 实际回购规模',
        code: `Treasury Buyback · ${fmtBucket(cur.maturityBucket)}（上次 ${fmtBucket(prevOp?.maturityBucket)}）`,
        latest: round(accepted, 2),
        latestDate: curDate,
        prev: prevAccepted == null ? null : round(prevAccepted, 2),
        prevDate: prevOp ? String(prevOp.operationStartDTM).slice(0, 10) : null,
        unit: 'B',
        digits: 2,
        change: prevAccepted == null ? null : round(accepted - prevAccepted, 2),
        changeUnit: 'B',
        changeDigits: 2,
        note: `${full ? '满额' : '未满额'} · 上限 $${cap.toFixed(1)}B；申报 $${offered.toFixed(3)}B，${rejected == null ? '--' : rejected + '%'} 被退回`,
        hist: opHist,
      });
      const cm = buybacks.find((o) => /Cash Management/i.test(o.operationType || ''));
      fiscal.push({
        group: 'fiscal',
        key: 'buyback_bucket',
        name: 'Buyback 期限分布',
        code: '本轮实际期限桶 · 现金管理另列',
        text: true,
        latestText: `${fmtBucket(cur.maturityBucket)}（${fmtDateText(curDate)} 成交 $${accepted.toFixed(2)}B）`,
        prevText: prevOp
          ? `${fmtBucket(prevOp.maturityBucket)}（${fmtDateText(String(prevOp.operationStartDTM).slice(0, 10))} 成交 $${(Number(prevOp.totalParAmountAccepted) / 1e9).toFixed(2)}B）`
          : '--',
        note: cm
          ? `现管买回：${fmtBucket(cm.maturityBucket)} 成交 $${(Number(cm.totalParAmountAccepted) / 1e9).toFixed(1)}B（上限 $${(Number(cm.maxParAmountRedeemed) / 1e9).toFixed(1)}B）`
          : '本窗口无现金管理买回',
        unit: 'B',
        digits: 2,
        hist: opHist,
      });
    }
  }
  if (auctions && auctions.length) {
    const calcAuction = (a) => {
      const d = String(a.competitiveAuctionCloseDate || '').slice(0, 10);
      const comp = Number(a.subtotalCompetitiveParAwardedInsideOfOfferingAmount || 0)
        + Number(a.subtotalCompetitiveParAwardedOutsideOfOfferingAmount || 0);
      const ind = comp ? Number(a.indirectBiddersCompetitiveParAwarded || 0) / comp * 100 : null;
      const dealer = comp ? Number(a.primaryDealersCompetitiveParAwarded || 0) / comp * 100 : null;
      const high = Number(a.highYield);
      const wi = valueOn(dgs10 || [], d);
      return {
        date: d,
        high: Number.isFinite(high) ? round(high, 3) : null,
        bc: Number.isFinite(Number(a.bidToCoverRatio)) ? Number(a.bidToCoverRatio) : null,
        ind: ind == null ? null : round(ind, 1),
        dealer: dealer == null ? null : round(dealer, 1),
        tail: wi && Number.isFinite(high) ? round((high - wi.value) * 100, 1) : null,
      };
    };
    const c = calcAuction(auctions[0]);
    const p = auctions[1] ? calcAuction(auctions[1]) : null;
    const aucCalc = auctions.map(calcAuction).reverse();
    const tailHist = aucCalc.filter((x) => x.tail != null).map((x) => ({ d: x.date, v: x.tail }));
    const indHist = aucCalc.filter((x) => x.ind != null).map((x) => ({ d: x.date, v: x.ind }));
    const tailNote = [];
    if (c.tail != null) tailNote.push(c.tail <= 0 ? 'stop-through：中标利率低于 WI，需求偏强' : '尾部走阔：中标利率高于 WI，需求偏弱');
    if (c.high != null) tailNote.push(`高收益率 ${c.high.toFixed(3)}%`);
    if (c.dealer != null) tailNote.push(`Dealer ${c.dealer}%`);
    tailNote.push('WI 以 DGS10 收盘近似');
    fiscal.push({
      group: 'fiscal',
      key: 'auction_tail',
      name: '10Y 拍卖 Tail（相对 when-issued）',
      code: 'TreasuryDirect TA_WS',
      latest: c.tail,
      latestDate: c.date,
      prev: p ? p.tail : null,
      prevDate: p ? p.date : null,
      unit: 'bp',
      digits: 1,
      note: tailNote.join('；'),
      hist: tailHist,
    });
    const indChg = p && c.ind != null && p.ind != null ? round(c.ind - p.ind, 1) : null;
    const indNote = [];
    if (indChg != null) indNote.push(`${indChg > 0 ? '+' : ''}${indChg.toFixed(1)}pp，${indChg > 0 ? '海外买盘回归' : '海外买盘走弱'}`);
    if (c.bc != null) indNote.push(`b/c ${c.bc}${p && p.bc != null ? `（前值 ${p.bc}）` : ''}`);
    if (c.dealer != null) indNote.push(`Dealer ${c.dealer}%`);
    fiscal.push({
      group: 'fiscal',
      key: 'auction_indirect',
      name: '10Y 拍卖 Indirect Bids',
      code: '海外 / 被动买盘占比 · 竞争性中标口径',
      latest: c.ind,
      latestDate: c.date,
      prev: p ? p.ind : null,
      prevDate: p ? p.date : null,
      unit: '%',
      digits: 1,
      note: indNote.join('；'),
      hist: indHist,
    });
  }

  // ---- 美债收益率曲线 ----
  const curve = [];
  const tenors = [
    ['y_1m', '1M 国债', 'DGS1MO', dgs1mo],
    ['y_3m', '3M 国债', 'DGS3MO', dgs3mo],
    ['y_6m', '6M 国债', 'DGS6MO', dgs6mo],
    ['y_1y', '1Y 国债', 'DGS1', dgs1],
    ['y_2y', '2Y 国债', 'DGS2', dgs2],
    ['y_5y', '5Y 国债', 'DGS5', dgs5],
    ['y_10y', '10Y 国债', 'DGS10', dgs10],
    ['y_30y', '30Y 国债', 'DGS30', dgs30],
  ];
  for (const [key, name, code, series] of tenors) {
    const row = rateRow({ group: 'curve', key, name, code: `FRED ${code}`, series, unit: '%', digits: 2, changeUnit: 'bp' });
    if (row) curve.push(row);
  }
  const slopeTag = (chg) => (chg == null ? '' : chg < 0 ? '牛平' : chg > 0 ? '熊陡' : '');
  const s2 = rateRow({
    group: 'curve', key: 'y_2s10s', name: '2Y–10Y 利差',
    formula: '10Y 收益率 − 2Y 收益率', code: 'DGS10 − DGS2 · 同日配对 ×100',
    series: spreadSeries(dgs10, dgs2), unit: 'bp', digits: 0,
    changeUnit: 'bp', changeDigits: 0, rawChange: true, tagFn: slopeTag,
    note: '转负即倒挂；本次为牛平（长端下行快于短端）',
  });
  if (s2) curve.push(s2);
  const s5 = rateRow({
    group: 'curve', key: 'y_5s10s', name: '5Y–10Y 利差',
    formula: '10Y 收益率 − 5Y 收益率', code: 'DGS10 − DGS5 · 同日配对 ×100',
    series: spreadSeries(dgs10, dgs5), unit: 'bp', digits: 0,
    changeUnit: 'bp', changeDigits: 0, rawChange: true, tagFn: slopeTag,
    note: '期限溢价与长端供给的边际读数',
  });
  if (s5) curve.push(s5);
  const tips = rateRow({
    group: 'curve', key: 'tips_10y', name: '10Y TIPS 实际收益率',
    code: 'FRED DFII10', series: dfii10, unit: '%', digits: 2, changeUnit: 'bp',
    note: '实际利率是成长股估值的分母端锚',
  });
  if (tips) curve.push(tips);
  const bei = rateRow({
    group: 'curve', key: 'bei_10y', name: '10Y 盈亏平衡通胀 BEI',
    formula: '10Y 名义收益率 − 10Y TIPS 实际收益率',
    code: 'DGS10 − DFII10 · 同日自算', series: spreadSeries(dgs10, dfii10, 1),
    unit: '%', digits: 2, changeUnit: 'bp',
    note: '同日自算，与 FRED T10YIE 口径一致',
  });
  if (bei) curve.push(bei);

  // ---- 美国主权 CDS（WGB 公开日度抓源）----
  const usCdsRow = usCds5y && usCds5y.length ? rateRow({
    group: 'sovereign', key: 'cds_sovereign5y', name: '5Y',
    code: '美国主权 CDS · World Government Bonds',
    formula: '日度收盘利差',
    series: usCds5y, unit: 'bp', digits: 2,
    rawChange: true, changeUnit: 'bp', changeDigits: 2,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : ''),
    note: 'WGB 公开网页日度收盘，周末重复值已剔除；页面结构变化时整行自动回退为 ❓。',
    cols: 5,
  }) : null;
  const sovereign = [usCdsRow ? { ...usCdsRow, cell5: '已接入' } : {
    group: 'sovereign',
    key: 'cds_sovereign5y',
    name: '5Y',
    code: '美国主权 CDS · 本次抓取失败',
    text: true,
    latestText: '❓',
    prevText: '❓',
    unit: 'bp',
    cols: 5,
    cell5: '待接入',
    hist: [],
    note: '本次未取到 WGB 日度序列（页面结构变化或网络异常），暂显示 ❓；其余指标不受影响。',
  }];

  // ---- 信贷周期 ----
  const credit = [];
  const addCredit = (row) => { if (row) credit.push(row); };
  addCredit(rateRow({
    group: 'credit', key: 'hy_oas', name: 'HY OAS（高收益债利差）',
    code: 'FRED BAMLH0A0HYM2', series: hyOas, unit: 'bp', digits: 0,
    scale: 100, changeUnit: 'bp', changeDigits: 0,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : ''),
  }));
  addCredit(rateRow({
    group: 'credit', key: 'ccc_oas', name: 'CCC 及以下 OAS',
    code: 'FRED BAMLH0A3HYC', series: cccOas, unit: '%', digits: 2,
    changeUnit: 'bp', changeDigits: 0,
    note: '尾部信用风险前哨，走阔往往先于风险资产回撤',
  }));
  addCredit(rateRow({
    group: 'credit', key: 'ig_oas', name: 'IG OAS（投资级利差）',
    code: 'FRED BAMLC0A0CM', series: igOas, unit: 'bp', digits: 0,
    scale: 100, changeUnit: 'bp', changeDigits: 0,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : ''),
  }));
  addCredit(rateRow({
    group: 'credit', key: 'move', name: 'MOVE 美债波动率',
    code: 'ICE BofA MOVE · Yahoo ^MOVE', series: move, unit: 'pt', digits: 2,
    changeUnit: 'pt', changeDigits: 2,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '抬升' : chg < 0 ? '回落' : ''),
  }));

  // ---- 科技 / AI 巨头 5Y CDS（Oracle 实时；其余为 AUTO_PROXY）----
  const oracleRow = oracleCds && oracleCds.length ? rateRow({
    group: 'corpCds', key: 'cds_oracle', name: 'Oracle 甲骨文 5Y',
    code: 'ORCL 5Y · Investing.com（ORCL5YUSAX）',
    formula: '日度收盘利差',
    series: oracleCds, unit: 'bp', digits: 2,
    rawChange: true, changeUnit: 'bp', changeDigits: 2,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : ''),
    note: 'Investing.com 公开历史接口日度收盘；页面改版时整行自动回退为 ❓。展开图叠加 ORCL 收盘价累计涨跌（白色实线，右轴）。',
    cols: 5,
  }) : null;

  const proxyRow = ({ key, name, code, formula, series, note, stockKey, status }) => {
    const row = series && series.length ? rateRow({
      group: 'corpCds', key, name, code, formula,
      series, unit: 'bp', digits: 1,
      rawChange: true, changeUnit: 'bp', changeDigits: 1,
      tagFn: (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : ''),
      note, cols: 5,
    }) : null;
    return row ? { ...row, cell5: status || '估算', stockKey } : {
      group: 'corpCds', key, name, code: `${code} · 本次计算失败`,
      text: true, latestText: '❓', prevText: '❓',
      unit: 'bp', cols: 5, cell5: '待接入', hist: [], stockKey,
      note: '本次估算缺少 IG OAS 或个股日线，暂显示 ❓。',
    };
  };

  // 基差锚定 2026-11 公开报价（NVDA 约 147bp、Alphabet 约 85bp），IG OAS 取 97bp 时回推
  const nvdaProxy = proxyCdsSeries(igOas, nvdaData, (ig, ret5) => ig + 48 - ret5 * 0.8);
  const googlProxy = proxyCdsSeries(igOas, googlData, (ig, ret5) => ig - 12 - ret5 * 0.5);
  const cdxIgProxy = (igOas || []).map((p) => ({ date: p.date, value: round(p.value * 100 - 34, 1) }));
  const apolloProxy = apolloProxySeries(igOas, hyOas);

  const corpCds = [
    proxyRow({
      key: 'cds_nvidia', name: '英伟达 NVIDIA 5Y',
      code: 'AUTO_PROXY · FRED IG OAS + Yahoo NVDA',
      formula: 'IG_OAS + 48bp − 0.8×NVDA 5日涨跌',
      series: nvdaProxy,
      stockKey: 'nvda',
      status: '估算 · IG+NVDA',
      note: '无免费单名 CDS 日度源；以 IG OAS 加 48bp 基差、叠加 NVDA 5 日涨跌动量估算，非真实成交价。展开图叠加 NVDA 收盘价累计涨跌（白色实线，右轴）。',
    }),
    proxyRow({
      key: 'cds_google', name: '谷歌 Alphabet 5Y',
      code: 'AUTO_PROXY · FRED IG OAS + Yahoo GOOGL',
      formula: 'IG_OAS − 12bp − 0.5×GOOGL 5日涨跌',
      series: googlProxy,
      stockKey: 'googl',
      status: '估算 · IG+GOOGL',
      note: '无免费单名 CDS 日度源；以 IG OAS 减 12bp 基差、叠加 GOOGL 5 日涨跌动量估算，非真实成交价。展开图叠加 GOOGL 收盘价累计涨跌（白色实线，右轴）。',
    }),
    oracleRow ? { ...oracleRow, cell5: '已接入', stockKey: 'orcl' } : {
      group: 'corpCds', key: 'cds_oracle', name: 'Oracle 甲骨文 5Y',
      code: 'ORCL · 本次抓取失败', text: true, latestText: '❓', prevText: '❓',
      unit: 'bp', cols: 5, cell5: '待接入', hist: [],
      note: '本次未取到 Investing 日度序列（接口变化或网络异常），暂显示 ❓；其余指标不受影响。',
    },
    proxyRow({
      key: 'cds_cdxig', name: 'CDX IG 5Y',
      code: 'AUTO_PROXY · FRED BAMLC0A0CM',
      formula: 'IG OAS − 34bp',
      series: cdxIgProxy,
      status: '估算 · IG−34bp',
      note: 'CDX IG 无免费日度源；以 IG OAS 减 34bp 基差换算，2026-11 实际约 62bp。',
    }),
    proxyRow({
      key: 'cds_apollo', name: 'Apollo Slok 篮子',
      code: 'AUTO_PROXY · FRED BAMLC0A0CM + BAMLH0A0HYM2',
      formula: 'round(IG×1.15 + (HY−IG)×0.25)',
      series: apolloProxy,
      status: '估算 · IG/HY',
      note: '机构定制篮子无公开日度源；以 IG OAS 与 HY OAS 的确定性组合估算，仅观察方向。',
    }),
  ];

  // ---- 美元/日元利差套利（Carry Trade）----
  const carry = [];
  const jgb2 = (jgb && jgb.y2) || [];
  const jgb10 = (jgb && jgb.y10) || [];
  const usJp2 = spreadSeries(dgs2, jgb2);
  const usJp10 = spreadSeries(dgs10, jgb10);
  const widenTag = (chg) => (chg == null ? '' : chg > 0 ? '走阔' : chg < 0 ? '收窄' : '');
  const c2 = rateRow({
    group: 'carry', key: 'carry_2y', name: '美日 2Y 利差',
    formula: 'US 2Y − JP 2Y',
    code: 'FRED DGS2 − 日本财务省 JGB 2Y · 同日配对 ×100',
    series: usJp2, unit: 'bp', digits: 0,
    rawChange: true, changeUnit: 'bp', changeDigits: 0, tagFn: widenTag,
    note: '短端融资与套息的核心利差；快速收窄会压缩 Carry 空间。美债取 FRED DGS2，日债取日本财务省日频 CSV。',
  });
  if (c2) carry.push(c2);
  const c10 = rateRow({
    group: 'carry', key: 'carry_10y', name: '美日 10Y 利差',
    formula: 'US 10Y − JP 10Y',
    code: 'FRED DGS10 − 日本财务省 JGB 10Y · 同日配对 ×100',
    series: usJp10, unit: 'bp', digits: 0,
    rawChange: true, changeUnit: 'bp', changeDigits: 0, tagFn: widenTag,
    note: '中长端名义利差，影响长端资产套息空间；与 2Y 同步观察。',
  });
  if (c10) carry.push(c10);
  const jpyRow = rateRow({
    group: 'carry', key: 'usdjpy', name: 'USD/JPY 汇率',
    code: 'Yahoo JPY=X · 日线收盘',
    series: jpyData, unit: '', digits: 2,
    pctChange: true, changeUnit: '%', changeDigits: 2,
    tagFn: (chg) => (chg == null ? '' : chg > 0 ? '日元贬值' : chg < 0 ? '日元升值' : ''),
    note: 'USD/JPY 上行＝日元贬值、套息顺风；快速下行＝日元升值，套利平仓压力上升。',
  });
  if (jpyRow) carry.push(jpyRow);
  const missingCarry = (key, name, code) => ({
    group: 'carry', key, name, code, text: true, latestText: '❓', prevText: '❓',
    unit: key === 'usdjpy' ? '' : 'bp', cols: 4, hist: [],
    note: '本次未取到对应日频序列，暂显示 ❓；其余指标不受影响。',
  });
  if (!c2) carry.push(missingCarry('carry_2y', '美日 2Y 利差', 'FRED DGS2 − 日本财务省 JGB 2Y'));
  if (!c10) carry.push(missingCarry('carry_10y', '美日 10Y 利差', 'FRED DGS10 − 日本财务省 JGB 10Y'));
  if (!jpyRow) carry.push(missingCarry('usdjpy', 'USD/JPY 汇率', 'Yahoo JPY=X'));

  const carryState = (spreadBp, fxPct) => {
    if (spreadBp == null || fxPct == null) return null;
    if (spreadBp <= -10 && fxPct <= -1) return '警惕拆仓';
    if (spreadBp >= 0 && fxPct >= 0) return '顺风套息';
    return '中性震荡';
  };
  const weekAgo = (d) => new Date(Date.parse(d + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
  const changeEnding = (series, endDate) => {
    const { curr, prev } = pickLatestTwo(series.filter((p) => p.date <= endDate));
    return curr && prev ? { curr, prev } : null;
  };
  const curSignal = c2 && jpyRow ? carryState(c2.change, jpyRow.change) : null;
  let prevSignal = null;
  if (usJp2.length && jpyData && jpyData.length) {
    const sPrev = changeEnding(usJp2, weekAgo(usJp2[usJp2.length - 1].date));
    const fPrev = changeEnding(jpyData, weekAgo(jpyData[jpyData.length - 1].date));
    if (sPrev && fPrev) {
      prevSignal = carryState(
        sPrev.curr.value - sPrev.prev.value,
        (fPrev.curr.value / fPrev.prev.value - 1) * 100,
      );
    }
  }
  if (curSignal) {
    // 合成 Carry 张力分序列：美日 2Y 利差周变(bp) + USD/JPY 周变(%)×10（>0 偏顺风套息，<0 偏拆仓）
    const tension = [];
    if (usJp2.length >= 6 && jpyData && jpyData.length >= 2) {
      const jpyIdxOn = (date) => {
        let found = -1;
        for (let i = 0; i < jpyData.length; i++) {
          if (jpyData[i].date <= date) found = i;
          else break;
        }
        return found;
      };
      for (let i = 5; i < usJp2.length; i++) {
        const p = usJp2[i];
        const j = jpyIdxOn(p.date);
        if (j < 5) continue;
        const spreadChg = p.value - usJp2[i - 5].value;
        const prevFx = jpyData[j - 5].value;
        if (!Number.isFinite(spreadChg) || !prevFx) continue;
        const fxPct = (jpyData[j].value / prevFx - 1) * 100;
        tension.push({ date: p.date, value: round(spreadChg + fxPct * 10, 1) });
      }
    }
    carry.push({
      group: 'carry', key: 'carry_signal', name: 'Carry 息差-汇率张力',
      code: '2Y 利差周变 + USD/JPY 周变 · 三档信号',
      text: true, latestText: curSignal, prevText: prevSignal || '--',
      latestDate: jpyRow?.latestDate || c2.latestDate,
      unit: '', cols: 4,
      hist: histOf(tension, { scale: 1, digits: 1 }),
      note: '2Y 利差周变 ≤ −10bp 且 USD/JPY 周跌 ≥ 1%（日元升值）判「警惕拆仓」；利差与汇率周变均 ≥ 0 判「顺风套息」；其余「中性震荡」。曲线为合成 Carry 张力分 = 美日 2Y 利差周变(bp) + USD/JPY 周变(%)×10，正值偏顺风、负值偏拆仓。仅方向提示，不构成交易建议。',
    });
  }

  const asOfList = rows.map((r) => r.latestDate).filter(Boolean).sort();
  const rrpWeek = pickLatestTwo(rrp || [], 7);
  const rrpChg = rrpWeek.curr && rrpWeek.prev ? round(rrpWeek.curr.value - rrpWeek.prev.value, 1) : null;
  const lens = buildLens({
    net: rows.find((r) => r.key === 'net'),
    walcl: rows.find((r) => r.key === 'walcl'),
    tga: rows.find((r) => r.key === 'tga'),
    tbills: rows.find((r) => r.key === 'tbills'),
    reserves: rows.find((r) => r.key === 'wresbal'),
    sofrIorb: rows.find((r) => r.key === 'sofr_iorb'),
    sofrEffr: rows.find((r) => r.key === 'sofr_effr'),
    hy: rows.concat(credit).find((r) => r.key === 'hy_oas'),
    dxy: rows.find((r) => r.key === 'dxy'),
    rrpChg,
  });
  const snapshot = {
    generatedAt: new Date().toISOString(),
    asOf: asOfList.length ? asOfList[asOfList.length - 1] : null,
    lens,
    rows,
    core: rows.filter((r) => r.group === 'core'),
    reserve: rows.filter((r) => r.group === 'reserve'),
    cross,
    fiscal,
    curve,
    sovereign,
    credit,
    corpCds,
    carry,
    qqq: histOf(qqqData || [], { digits: 2 }),
    stocks: {
      nvda: { label: 'NVDA', hist: histOf(nvdaData || [], { digits: 2 }) },
      googl: { label: 'GOOGL', hist: histOf(googlData || [], { digits: 2 }) },
      orcl: { label: 'ORCL', hist: histOf(orclData || [], { digits: 2 }) },
    },
    errors,
  };
  snapshot.rating = rate(snapshot);
  return snapshot;
}

/** 五档星级：扩表 + 净流动性回升 + 准备金高于压力线 + 利差收敛 + 美元不强 */
function rate(s) {
  const scoreOf = (key) => s.rows.find((r) => r.key === key);
  let score = 0;
  const reasons = [];
  const net = scoreOf('net');
  if (net && net.change != null) {
    if (net.change > 0) { score++; reasons.push('净流动性回升'); }
    else reasons.push('净流动性下降');
  }
  const wal = scoreOf('walcl');
  if (wal && wal.tag === '扩表') { score++; reasons.push('美联储扩表'); }
  const res = scoreOf('wresbal');
  if (res && res.latest != null && res.latest >= 2900) { score++; reasons.push('准备金高于压力线'); }
  const sp = scoreOf('sofr_iorb');
  if (sp && sp.latest != null && sp.latest <= 1) { score++; reasons.push('回购利差回归常态'); }
  const dxy = scoreOf('dxy');
  if (dxy && dxy.change != null && dxy.change <= 0.5) { score++; reasons.push('美元未走强'); }
  const stars = Math.max(1, Math.min(5, score));
  const cn = ['', '流动性紧缩', '流动性偏紧', '流动性中性', '流动性宽松', '流动性充裕'][stars];
  return { stars, cn, reasons };
}

/** 顶部「放水 / 收水」判定：数量方向 → 驱动源 → 资金价格 → 信用传导 */
function buildLens({ net, walcl, tga, tbills, reserves, sofrIorb, sofrEffr, hy, dxy, rrpChg }) {
  const delta4w = (row) => {
    if (!row || !Array.isArray(row.hist) || row.hist.length < 2) return null;
    const last = row.hist[row.hist.length - 1];
    const cut = Date.parse(last.d + 'T00:00:00Z') - 28 * 86400000;
    let base = null;
    for (const p of row.hist) if (Date.parse(p.d + 'T00:00:00Z') <= cut) base = p;
    return base ? round(last.v - base.v, 2) : null;
  };
  const sign = (v) => (v > 0 ? '+' : v < 0 ? '-' : '');
  const fmtB = (v) => (v == null ? '--' : `${sign(v)}$${Math.abs(v).toFixed(1)}B`);
  const fmtBp = (v) => (v == null ? '--' : `${sign(v)}${Math.abs(v).toFixed(0)}bp`);
  const fmtPct = (v) => (v == null ? '--' : `${sign(v)}${Math.abs(v).toFixed(2)}%`);

  const net4 = delta4w(net);
  const l1 = net4 == null
    ? { state: 'unknown', status: '数据不足', tone: '' }
    : net4 > 5 ? { state: 'ease', status: '放水', tone: 'up' }
    : net4 < -5 ? { state: 'drain', status: '收水', tone: 'down' }
    : { state: 'flat', status: '持平', tone: '' };
  const resTxt = reserves && reserves.latest != null
    ? `准备金 $${reserves.latest.toFixed(1)}B（${reserves.latest >= 2900 ? '高于' : '低于'} $2.9T）`
    : '准备金 --';

  const w4 = delta4w(walcl);
  const t4 = delta4w(tga);
  const b4 = delta4w(tbills);
  let l2;
  if (w4 != null && w4 > 0 && b4 != null && b4 > 0) l2 = { status: '美联储扩表', tone: 'up' };
  else if (t4 != null && t4 < 0) l2 = { status: '财政释放', tone: 'up' };
  else if (t4 != null && t4 > 0) l2 = { status: '财政抽水', tone: 'down' };
  else if (rrpChg != null && rrpChg < 0) l2 = { status: '逆回购释放', tone: 'up' };
  else l2 = { status: '无明显驱动', tone: '' };

  const iorb = sofrIorb?.latest ?? null;
  const effr = sofrEffr?.latest ?? null;
  let l3;
  if (iorb == null) l3 = { state: 'unknown', status: '数据不足', tone: '' };
  else if (iorb > 3 || (effr != null && effr > 5)) l3 = { state: 'tight', status: '偏紧', tone: 'down' };
  else if (iorb < -2) l3 = { state: 'loose', status: '偏松', tone: 'up' };
  else l3 = { state: 'neutral', status: '中性', tone: '' };

  const hyChg = hy?.change ?? null;
  const dxyChg = dxy?.change ?? null;
  let l4;
  if (hyChg == null || dxyChg == null) l4 = { state: 'unknown', status: '数据不足', tone: '' };
  else if (hyChg < 0 && dxyChg < 0) l4 = { state: 'ok', status: '传导顺畅', tone: 'up' };
  else if (hyChg > 0 && dxyChg > 0) l4 = { state: 'blocked', status: '传导受阻', tone: 'down' };
  else l4 = { state: 'mixed', status: '传导分化', tone: '' };

  let answer, tone, note;
  if (l1.state === 'unknown') {
    answer = '数据不足'; tone = '';
    note = '关键序列缺失，暂不下放水 / 收水结论。';
  } else if (l1.state === 'ease') {
    if (l4.state === 'blocked' || l3.state === 'tight') {
      answer = '数量放水 · 传导受阻'; tone = 'warn';
      note = '净流动性在扩张，但回购价格偏紧或信用利差走阔，水停在货币市场，未流入风险资产。';
    } else {
      answer = '有效放水'; tone = 'up';
      note = '数量扩张、资金价格不紧、信用与美元配合，流动性利好风险资产。';
    }
  } else if (l1.state === 'drain') {
    if (l3.state === 'tight') {
      answer = '边际收水'; tone = 'down';
      note = '净流动性下降且回购价格偏紧，准备金缓冲变薄，高久期与弱信用承压。';
    } else {
      answer = '数量收水 · 价格仍松'; tone = '';
      note = '账面流动性回落，但回购市场尚未紧张，关注是否向价格面传导。';
    }
  } else {
    answer = '中性 / 混合'; tone = '';
    note = '数量方向不明确，等待连续 2-4 周的确认信号。';
  }

  const dates = [net, hy, dxy, sofrIorb].map((r) => r?.latestDate).filter(Boolean).sort();
  return {
    answer, tone, note,
    asOf: dates.length ? dates[dates.length - 1] : null,
    layers: [
      { key: 'quantity', title: '数量方向', status: l1.status, tone: l1.tone, text: `净流动性 4 周 ${fmtB(net4)} · ${resTxt}` },
      { key: 'driver', title: '驱动源', status: l2.status, tone: l2.tone, text: `TGA 4 周 ${fmtB(t4)} · WALCL ${fmtB(w4)} · Bills ${fmtB(b4)} · RRP 周变 ${fmtB(rrpChg)}` },
      { key: 'price', title: '资金价格', status: l3.status, tone: l3.tone, text: `SOFR−IORB ${fmtBp(iorb)} · SOFR−EFFR ${fmtBp(effr)}` },
      { key: 'flow', title: '信用传导', status: l4.status, tone: l4.tone, text: `HY OAS 周变 ${fmtBp(hyChg)} · DXY 周变 ${fmtPct(dxyChg)}` },
    ],
  };
}

function normalizeLiquiditySnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  let out = snap;
  let changed = false;
  if (!Array.isArray(out.qqq) || out.qqq.length === 0) {
    const qqq = getLocalSeries('QQQ', { limit: 320 });
    if (qqq.length) {
      out = { ...out, qqq };
      changed = true;
    }
  }
  const stocks = out.stocks && typeof out.stocks === 'object' ? { ...out.stocks } : {};
  const stockMap = { nvda: 'NVDA', googl: 'GOOGL', orcl: 'ORCL' };
  let stockChanged = false;
  for (const [key, sym] of Object.entries(stockMap)) {
    const cur = stocks[key] && typeof stocks[key] === 'object' ? stocks[key] : { label: sym, hist: [] };
    if (Array.isArray(cur.hist) && cur.hist.length) continue;
    const hist = getLocalSeries(sym, { limit: 320 });
    if (!hist.length) continue;
    stocks[key] = { ...cur, label: cur.label || sym, hist };
    stockChanged = true;
  }
  if (stockChanged) {
    out = { ...out, stocks };
    changed = true;
  }
  return changed ? out : snap;
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: '全球流动性',
  collect,
  validate: (v) => !!(v && Array.isArray(v.rows)),
  accept: (snap) => !!(snap && Array.isArray(snap.rows) && snap.rows.length >= 5),
  normalize: normalizeLiquiditySnapshot,
});

function warmupLiquidity() {
  return cache.warmup();
}

async function getLiquidity({ force = false } = {}) {
  return cache.get({ force });
}

module.exports = {
  getLiquidity, warmupLiquidity, collect, KV_KEY, TTL_MS,
  curlGet, withProxyFallback, fetchFred, PROXY,
};
