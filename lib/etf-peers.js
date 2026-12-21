'use strict';

// A 股全市场纳指/纳斯达克 ETF 对比采集分支：
// 名单由东财搜索建议动态发现（12h 缓存在 kv，失败回退上次/内置种子）；
// 行情主源东财 ulist（含 IOPV），实测 push2 集群对本机高频 curl 56 时用腾讯 qt.gtimg.cn 兜底
//（腾讯字段 72 份额 / 77 溢价 / 78 IOPV / 37|57 成交额万元 与东财口径一致）。
// 仅在 lib/etf.js collect() 中调用，随主 ETF 快照 15 分钟刷新，不参与 3 只核心标的预判。

const db = require('./db');
const { curlGet } = require('./liquidity');
const { fetchTencentKline } = require('./tencent-kline');
const { isCnTradingDay } = require('./cn-calendar');
const { buildPeersProjection } = require('./etf-projection');

const UNIVERSE_KEY = 'etf-nasdaq-universe-v2';
const UNIVERSE_TTL_MS = 12 * 3600 * 1000;
const PERIOD_KEY = 'etf-nasdaq-period-v3';
const EXT_HIST_DAYS = 640;
const HIST_DAYS = 250;
const HIST_TTL_MS = 12 * 3600 * 1000;
const IOPV_CLOSE_KEY = 'etf-peers-iopv-close-v1';
const IOPV_CLOSE_KEEP_DAYS = 750;
const WEEK_ARCHIVE_KEY = 'etf-week-forecast-archive-v1';
const WEEK_ARCHIVE_MAX_ENTRIES = 6;
const WEEK_ARCHIVE_KEEP_DAYS = 60;
const WEEK_ARCHIVE_CODES = ['513100', '513300', '159509'];
const CORE_CODES = new Set(['513100', '513300', '159509']);
const EXCLUDED_CODES = new Set(['513290']);
const SEARCH_TOKEN = 'D43BF722C8E33BDC906FB84D85E326E8';
const SUGGEST_QUERIES = ['纳指', '纳斯达克'];

const SEED_ITEMS = [
  { code: '513100', secid: '1.513100', name: '纳指ETF国泰' },
  { code: '513300', secid: '1.513300', name: '纳斯达克ETF华夏' },
  { code: '159509', secid: '0.159509', name: '纳指科技ETF景顺' },
  { code: '159941', secid: '0.159941', name: '纳指ETF广发' },
  { code: '159632', secid: '0.159632', name: '纳斯达克ETF华安' },
  { code: '159513', secid: '0.159513', name: '纳斯达克100ETF大成' },
  { code: '513110', secid: '1.513110', name: '纳指ETF华泰柏瑞' },
  { code: '513390', secid: '1.513390', name: '纳指100ETF博时' },
  { code: '159660', secid: '0.159660', name: '纳指ETF汇添富' },
  { code: '159696', secid: '0.159696', name: '纳指ETF易方达' },
  { code: '159659', secid: '0.159659', name: '纳斯达克100ETF招商' },
  { code: '159501', secid: '0.159501', name: '纳指ETF嘉实' },
  { code: '513870', secid: '1.513870', name: '纳指ETF富国' },
  { code: '161130', secid: '0.161130', name: '纳斯达克100LOF', lof: true },
];

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function r4(n) {
  return Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
}

function num(v) {
  if (v == null || v === '' || v === '-') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function shortErr(e) {
  return String((e && e.message) || e || 'unknown').replace(/\s+/g, ' ').slice(0, 120);
}

function secidOfCode(code) {
  const c = String(code || '');
  return (c.startsWith('5') ? '1.' : '0.') + c;
}

function marketOfCode(code) {
  return String(code || '').startsWith('5') ? 'SH' : 'SZ';
}

function classifyBenchmark(name) {
  const s = String(name || '');
  if (/生物/.test(s)) return '纳斯达克生物科技';
  if (/科技/.test(s)) return '纳指科技市值加权';
  return '纳斯达克100';
}

function fetchJson(url, timeoutMs = 15000) {
  const hdr = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
    Accept: '*/*',
    Referer: 'https://quote.eastmoney.com/',
  };
  return (async () => {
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
  })();
}

function filterExcluded(items) {
  return (items || []).filter((x) => x && !EXCLUDED_CODES.has(String(x.code || '')));
}

function readUniverseCache() {
  try {
    const row = db.kvGet(UNIVERSE_KEY);
    const v = row && row.value;
    if (v && Array.isArray(v.items) && v.items.length) {
      const items = filterExcluded(v.items);
      if (items.length) return { ...v, items };
    }
  } catch { /* ignore */ }
  return null;
}

function writeUniverseCache(items) {
  try {
    db.kvSet(UNIVERSE_KEY, { fetchedAt: Date.now(), items });
  } catch { /* ignore */ }
}

async function discoverUniverse() {
  const map = new Map();
  for (const kw of SUGGEST_QUERIES) {
    const url = `https://searchapi.eastmoney.com/api/suggest/get?input=${encodeURIComponent(kw)}&type=14&token=${SEARCH_TOKEN}&count=100`;
    const j = await fetchJson(url, 12000);
    const rows = (j && j.QuotationCodeTable && j.QuotationCodeTable.Data)
      || (j && j.data && j.data.QuotationCodeTable && j.data.QuotationCodeTable.Data)
      || [];
    for (const x of rows) {
      const code = String((x && x.Code) || '').trim();
      const name = String((x && x.Name) || '').trim();
      const classify = String((x && x.Classify) || '');
      const jys = String((x && x.JYS) || '');
      if (!/^\d{6}$/.test(code)) continue;
      if (EXCLUDED_CODES.has(code)) continue;
      if (classify !== 'Fund') continue;
      if (jys !== '9' && jys !== '10') continue;
      const isLof = /LOF/i.test(name);
      if (!(isLof || /ETF/i.test(name)) || !/(纳指|纳斯达克)/.test(name)) continue;
      const quoteId = String((x && x.QuoteID) || '');
      const secid = /^[01]\.\d{6}$/.test(quoteId) ? quoteId : secidOfCode(code);
      if (!map.has(code)) map.set(code, isLof ? { code, secid, name, lof: true } : { code, secid, name });
    }
  }
  if (map.size < 3) throw new Error('东财名单发现无足够标的');
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

async function getUniverse() {
  const cached = readUniverseCache();
  if (cached && Date.now() - Number(cached.fetchedAt || 0) < UNIVERSE_TTL_MS) {
    return { items: cached.items, source: 'cache', error: null };
  }
  try {
    const items = await discoverUniverse();
    writeUniverseCache(items);
    return { items, source: 'suggest', error: null };
  } catch (e) {
    const msg = shortErr(e);
    if (cached && cached.items.length) return { items: cached.items, source: 'cache-fallback', error: msg };
    return { items: SEED_ITEMS, source: 'seed', error: msg };
  }
}

function normalizeRow({ code, name, source, price, chgPct, iopv, premiumPct, sharesRaw, volLots, turnoverYi, turnoverRate, quoteAtMs, lof }) {
  return {
    code,
    name,
    market: marketOfCode(code),
    benchmark: classifyBenchmark(name),
    lof: !!lof,
    price: r4(price),
    chgPct: r2(chgPct),
    chg1wPct: null,
    chg1mPct: null,
    chgYtdPct: null,
    periodBase: { week: null, month: null, year: null },
    iopv: iopv != null ? r4(iopv) : null,
    premiumPct: premiumPct != null ? r2(premiumPct) : null,
    sharesYi: sharesRaw != null && sharesRaw > 0 ? r2(sharesRaw / 1e8) : null,
    volumeLots: volLots != null ? Math.round(volLots) : null,
    volumeWanLots: volLots != null ? r2(volLots / 1e4) : null,
    turnoverYi: turnoverYi != null ? r2(turnoverYi) : null,
    turnoverRate: turnoverRate != null ? r2(turnoverRate) : null,
    quoteAtMs: quoteAtMs != null && Number.isFinite(quoteAtMs) ? quoteAtMs : null,
    quoteAt: quoteAtMs != null && Number.isFinite(quoteAtMs) ? new Date(quoteAtMs).toISOString() : null,
    core: CORE_CODES.has(code),
    source,
  };
}

function periodSpec(ms = Date.now()) {
  const d = new Date(ms + 8 * 3600 * 1000);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const day = d.getUTCDate();
  const mondayOffset = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(y, m, day - mondayOffset));
  const weekStart = monday.toISOString().slice(0, 10);
  const monthStart = `${y}-${String(m + 1).padStart(2, '0')}-01`;
  const yearStart = `${y}-01-01`;
  return { weekStart, monthStart, yearStart, periodKey: `${weekStart}|${monthStart}|${yearStart}` };
}

function pickAnchor(rows, beforeDate) {
  let hit = null;
  for (const r of rows) {
    if (r.d < beforeDate && Number.isFinite(Number(r.v)) && Number(r.v) > 0) hit = r;
  }
  return hit ? { d: hit.d, c: r4(Number(hit.v)) } : null;
}

function readPeriodCache() {
  try {
    const row = db.kvGet(PERIOD_KEY);
    const v = row && row.value;
    if (v && typeof v === 'object' && v.byCode && typeof v.byCode === 'object') return v;
  } catch { /* ignore */ }
  return null;
}

function writePeriodCache(cache) {
  try {
    db.kvSet(PERIOD_KEY, cache);
  } catch { /* ignore */ }
}

const HIST_KEYS = ['o', 'h', 'l', 'c', 'chg', 'wk', 'mo', 'ytd', 'vol', 'amt', 'tr', 'sh'];

function weekMondayOf(dateStr) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = (dt.getUTCDay() + 6) % 7;
  dt.setUTCDate(dt.getUTCDate() - dow);
  return dt.toISOString().slice(0, 10);
}

function extWindow(rows) {
  const tail = rows.slice(-EXT_HIST_DAYS);
  const out = { d: [], o: [], h: [], l: [], c: [], vol: [] };
  for (const r of tail) {
    const ci = Number(r.v);
    if (!r.d || !Number.isFinite(ci) || ci <= 0) continue;
    const oi = Number(r.open);
    const hi = Number(r.high);
    const li = Number(r.low);
    out.d.push(r.d);
    out.o.push(Number.isFinite(oi) && oi > 0 ? r4(oi) : r4(ci));
    out.h.push(Number.isFinite(hi) && hi > 0 ? r4(hi) : r4(ci));
    out.l.push(Number.isFinite(li) && li > 0 ? r4(li) : r4(ci));
    out.c.push(r4(ci));
    out.vol.push(Number.isFinite(r.volLots) ? r2(r.volLots / 1e4) : null);
  }
  return out;
}

function histWindow(rows) {
  const tail = rows.slice(-HIST_DAYS);
  const startIdx = rows.length - tail.length;
  const closes = rows.map((r) => {
    const v = Number(r.v);
    return Number.isFinite(v) && v > 0 ? v : null;
  });
  const baseBefore = (dateStr) => {
    for (let j = rows.length - 1; j >= 0; j--) {
      if (rows[j].d < dateStr && closes[j] != null) return closes[j];
    }
    return null;
  };
  const pct = (c, base) => (c != null && base != null && base > 0 ? r2((c / base - 1) * 100) : null);
  const out = { d: [], o: [], h: [], l: [], c: [], chg: [], wk: [], mo: [], ytd: [], vol: [], amt: [], tr: [], sh: [] };
  for (let k = 0; k < tail.length; k++) {
    const i = startIdx + k;
    const r = rows[i];
    const ci = closes[i];
    const prevC = i > 0 ? closes[i - 1] : null;
    const oi = Number(r.open);
    const hi = Number(r.high);
    const li = Number(r.low);
    out.d.push(r.d);
    out.o.push(Number.isFinite(oi) && oi > 0 ? r4(oi) : (ci != null ? r4(ci) : null));
    out.h.push(Number.isFinite(hi) && hi > 0 ? r4(hi) : (ci != null ? r4(ci) : null));
    out.l.push(Number.isFinite(li) && li > 0 ? r4(li) : (ci != null ? r4(ci) : null));
    out.c.push(ci != null ? r4(ci) : null);
    out.chg.push(pct(ci, prevC));
    out.wk.push(pct(ci, baseBefore(weekMondayOf(r.d))));
    out.mo.push(pct(ci, baseBefore(`${String(r.d).slice(0, 8)}01`)));
    out.ytd.push(pct(ci, baseBefore(`${String(r.d).slice(0, 4)}-01-01`)));
    out.vol.push(Number.isFinite(r.volLots) ? r2(r.volLots / 1e4) : null);
    out.amt.push(r2(r.amtYi));
    out.tr.push(r2(r.turnoverRate));
    out.sh.push(r2(r.sharesYi));
  }
  return out;
}

function buildHistOutput(byCode, codes) {
  const dateSet = new Set();
  for (const code of codes) {
    const rec = byCode[code];
    if (rec && Array.isArray(rec.d)) for (const d of rec.d) dateSet.add(d);
  }
  if (!dateSet.size) return null;
  const dates = [...dateSet].sort();
  const idx = new Map(dates.map((d, i) => [d, i]));
  const n = dates.length;
  const series = {};
  for (const code of codes) {
    const rec = byCode[code];
    if (!rec || !Array.isArray(rec.d) || !rec.d.length) continue;
    const aligned = {};
    for (const key of HIST_KEYS) {
      aligned[key] = new Array(n).fill(null);
      if (!Array.isArray(rec[key])) continue;
      for (let i = 0; i < rec.d.length; i++) {
        const j = idx.get(rec.d[i]);
        if (j != null && rec[key][i] != null) aligned[key][j] = rec[key][i];
      }
    }
    series[code] = aligned;
  }
  return { days: n, dates, byCode: series };
}

async function getPeriodAnchors(codes) {
  const spec = periodSpec();
  let cache = readPeriodCache();
  if (!cache || cache.periodKey !== spec.periodKey) {
    cache = { fetchedAt: Date.now(), periodKey: spec.periodKey, byCode: {} };
  }
  // 旧格式只有 {week,month,year} 或缺 OHLC / 640 日扩展序列视为需要补拉历史
  const missing = codes.filter((c) => {
    const rec = cache.byCode[c];
    if (!rec) return true;
    if (!Array.isArray(rec.d) || !rec.d.length) return true;
    if (!Array.isArray(rec.o) || !Array.isArray(rec.h) || !Array.isArray(rec.l)) return true;
    if (!Array.isArray(rec.chg) || !Array.isArray(rec.vol)) return true;
    if (!rec.ext || !Array.isArray(rec.ext.d) || !rec.ext.d.length) return true;
    return Date.now() - Number(rec.histAt || 0) > HIST_TTL_MS;
  });
  const notes = [];
  let changed = false;
  for (const code of missing) {
    try {
      const rows = await fetchTencentKline(secidOfCode(code), EXT_HIST_DAYS);
      rows.sort((a, b) => String(a.d).localeCompare(String(b.d)));
      const prev = cache.byCode[code] || {};
      cache.byCode[code] = {
        week: prev.week || pickAnchor(rows, spec.weekStart),
        month: prev.month || pickAnchor(rows, spec.monthStart),
        year: prev.year || pickAnchor(rows, spec.yearStart),
        histAt: Date.now(),
        ext: extWindow(rows),
        ...histWindow(rows),
      };
      changed = true;
    } catch (e) {
      notes.push(`${code}:${shortErr(e)}`);
    }
  }
  if (changed || missing.length) {
    cache.fetchedAt = Date.now();
    writePeriodCache(cache);
  }
  return {
    byCode: cache.byCode,
    hist: buildHistOutput(cache.byCode, codes),
    error: notes.length ? notes.join('；').slice(0, 200) : null,
  };
}

function applyPeriodReturns(items, byCode) {
  for (const it of items) {
    const a = (byCode && byCode[it.code]) || {};
    const price = Number(it.price);
    const pct = (base) => {
      const c = base && Number(base.c);
      if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(c) || c <= 0) return null;
      return r2((price / c - 1) * 100);
    };
    it.chg1wPct = pct(a.week);
    it.chg1mPct = pct(a.month);
    it.chgYtdPct = pct(a.year);
    it.periodBase = {
      week: a.week ? a.week.d : null,
      month: a.month ? a.month.d : null,
      year: a.year ? a.year.d : null,
    };
  }
}

async function fetchEastmoneyQuotes(items) {
  const secids = items.map((x) => x.secid).join(',');
  const fields = 'f12,f14,f2,f3,f5,f6,f8,f10,f15,f16,f17,f18,f20,f21,f26,f441,f402,f124';
  const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&invt=2&fields=${fields}&secids=${secids}`;
  const j = await fetchJson(url);
  const diff = j && j.data && j.data.diff;
  const rows = Array.isArray(diff) ? diff : (diff && typeof diff === 'object' ? Object.values(diff) : []);
  if (!rows.length) throw new Error('东财全市场行情无数据');
  const metaByCode = new Map(items.map((x) => [x.code, x]));
  const out = [];
  for (const d of rows) {
    const code = String((d && d.f12) || '');
    const meta = metaByCode.get(code);
    if (!meta) continue;
    const price = num(d.f2);
    const iopvRaw = num(d.f441);
    const iopv = iopvRaw != null && iopvRaw > 0 ? iopvRaw : null;
    const f402 = num(d.f402);
    const premiumPct = price != null && price > 0 && iopv != null
      ? ((price / iopv) - 1) * 100
      : (f402 != null ? -f402 : null);
    const mcap = num(d.f21) != null ? num(d.f21) : num(d.f20);
    const sharesRaw = price != null && price > 0 && mcap != null && mcap > 0 ? mcap / price : null;
    const volLots = num(d.f5);
    const turnoverYuan = num(d.f6);
    const qAtSec = num(d.f124);
    out.push(normalizeRow({
      code,
      name: String(d.f14 || '').trim() || meta.name || code,
      source: 'eastmoney',
      price,
      chgPct: num(d.f3),
      iopv,
      premiumPct,
      sharesRaw,
      volLots,
      turnoverYi: turnoverYuan != null ? turnoverYuan / 1e8 : null,
      turnoverRate: num(d.f8),
      quoteAtMs: qAtSec != null && qAtSec > 0 ? qAtSec * 1000 : null,
      lof: !!meta.lof,
    }));
  }
  if (out.length < 3) throw new Error('东财全市场行情返回标的不完整');
  return out;
}

function tencentSecid(secid) {
  const [market, code] = String(secid || '').split('.');
  return (market === '1' ? 'sh' : 'sz') + code;
}

function parseTencentTime(s) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(String(s || '').trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5]), Number(m[6]));
}

async function fetchTencentQuotes(items) {
  const list = items.map((x) => tencentSecid(x.secid)).join(',');
  const text = await curlGet(`https://qt.gtimg.cn/q=${list}`, {
    timeout: 15,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
      Accept: '*/*',
      Referer: 'https://gu.qq.com/',
    },
  });
  if (/^\s*</.test(text)) throw new Error('腾讯行情返回 HTML 拦截页');
  const metaByCode = new Map(items.map((x) => [x.code, x]));
  const out = [];
  for (const m of text.matchAll(/v_(\w+)="([^"]*)"/g)) {
    const f = m[2].split('~');
    const code = String(f[2] || '').trim();
    const meta = metaByCode.get(code);
    if (!meta) continue;
    const price = num(f[3]);
    const iopvRaw = num(f[78]);
    const iopv = iopvRaw != null && iopvRaw > 0 ? iopvRaw : null;
    const premField = num(f[77]);
    const premiumPct = price != null && price > 0 && iopv != null
      ? ((price / iopv) - 1) * 100
      : (premField != null ? premField : null);
    const sharesRaw = num(f[72]) != null ? num(f[72]) : (num(f[76]) != null ? num(f[76]) : num(f[73]));
    const volLots = num(f[6]);
    const turnoverWan = num(f[57]) != null ? num(f[57]) : num(f[37]);
    out.push(normalizeRow({
      code,
      name: meta.name || code,
      source: 'tencent',
      price,
      chgPct: num(f[32]),
      iopv,
      premiumPct,
      sharesRaw,
      volLots,
      turnoverYi: turnoverWan != null ? turnoverWan / 1e4 : null,
      turnoverRate: num(f[38]),
      quoteAtMs: parseTencentTime(f[30]),
      lof: !!meta.lof,
    }));
  }
  if (out.length < 3) throw new Error('腾讯全市场行情返回标的不完整');
  return out;
}

function sortItems(items) {
  return items.slice().sort((a, b) => {
    const av = a.turnoverYi == null ? -1 : a.turnoverYi;
    const bv = b.turnoverYi == null ? -1 : b.turnoverYi;
    if (bv !== av) return bv - av;
    return (b.sharesYi == null ? -1 : b.sharesYi) - (a.sharesYi == null ? -1 : a.sharesYi);
  });
}

function summarize(items) {
  const etfs = items.filter((x) => !x.lof);
  const shares = etfs.map((x) => x.sharesYi).filter(Number.isFinite);
  const turns = etfs.map((x) => x.turnoverYi).filter(Number.isFinite);
  const prems = etfs.map((x) => x.premiumPct).filter(Number.isFinite);
  let maxPremium = null;
  for (const x of etfs) {
    if (!Number.isFinite(x.premiumPct)) continue;
    if (!maxPremium || x.premiumPct > maxPremium.premiumPct) {
      maxPremium = { code: x.code, name: x.name, premiumPct: x.premiumPct };
    }
  }
  const sum = (arr) => arr.reduce((s, x) => s + x, 0);
  return {
    count: items.length,
    etfCount: etfs.length,
    lofCount: items.length - etfs.length,
    totalSharesYi: shares.length ? r2(sum(shares)) : null,
    totalTurnoverYi: turns.length ? r2(sum(turns)) : null,
    avgPremiumPct: prems.length ? r2(sum(prems) / prems.length) : null,
    maxPremium,
  };
}

function readIopvCloseSnaps() {
  try {
    const row = db.kvGet(IOPV_CLOSE_KEY);
    const v = row && row.value;
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

function recordPeerIopvCloseSnap(items, nowMs = Date.now()) {
  const snaps = readIopvCloseSnaps();
  try {
    const bjt = new Date(nowMs + 8 * 3600 * 1000);
    const bjtDate = bjt.toISOString().slice(0, 10);
    const bjtMin = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
    if (!isCnTradingDay(bjtDate) || bjtMin < 900) return snaps;
    const dayObj = { ...(snaps[bjtDate] || {}) };
    let dirty = false;
    for (const it of (items || [])) {
      if (!it || it.lof || !it.code) continue;
      if (dayObj[it.code]) continue; // 同日已存在不覆盖
      if (!(Number.isFinite(it.iopv) && it.iopv > 0 && Number.isFinite(it.price) && it.price > 0 && Number.isFinite(it.premiumPct))) {
        continue;
      }
      if (Number.isFinite(it.quoteAtMs)) {
        const qDate = new Date(it.quoteAtMs + 8 * 3600 * 1000).toISOString().slice(0, 10);
        if (qDate !== bjtDate) continue;
      }
      dayObj[it.code] = { p: r4(it.price), iopv: r4(it.iopv), prem: r2(it.premiumPct) };
      dirty = true;
    }
    if (dirty) {
      snaps[bjtDate] = dayObj;
      const cutoff = new Date(nowMs - IOPV_CLOSE_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      const kept = {};
      for (const d of Object.keys(snaps).sort()) {
        if (d >= cutoff) kept[d] = snaps[d];
      }
      db.kvSet(IOPV_CLOSE_KEY, kept);
      return kept;
    }
  } catch { /* ignore */ }
  return snaps;
}

function readWeekForecastArchive() {
  try {
    const row = db.kvGet(WEEK_ARCHIVE_KEY);
    const v = row && row.value;
    if (v && Array.isArray(v.entries)) return v;
  } catch { /* ignore */ }
  return { entries: [], updatedAt: 0 };
}

function buildActualCloseMaps(byCode) {
  const maps = {};
  for (const code of WEEK_ARCHIVE_CODES) {
    const m = new Map();
    const rec = byCode && byCode[code];
    if (rec && Array.isArray(rec.d) && Array.isArray(rec.c)) {
      const n = Math.min(rec.d.length, rec.c.length);
      for (let i = 0; i < n; i++) {
        const d = rec.d[i];
        const c = Number(rec.c[i]);
        if (d && Number.isFinite(c) && c > 0) m.set(String(d), Math.round(c * 1000) / 1000);
      }
    }
    maps[code] = m;
  }
  return maps;
}

function buildWeekArchiveEntry(wf) {
  const dates = Array.isArray(wf.dates) ? wf.dates.slice(0, 5) : [];
  const series = {};
  let hasOk = false;
  for (const s of (Array.isArray(wf.series) ? wf.series : [])) {
    const code = String(s && s.code);
    if (!WEEK_ARCHIVE_CODES.includes(code)) continue;
    const pts = (Array.isArray(s.points) ? s.points : []).slice(0, 5).map((p, i) => {
      const q50 = p && p.q50 != null && Number.isFinite(Number(p.q50)) ? Math.round(Number(p.q50) * 1000) / 1000 : null;
      const chgPct = p && p.chgPct != null && Number.isFinite(Number(p.chgPct)) ? Number(p.chgPct) : null;
      return { date: (p && p.date) || dates[i] || '', q50, chgPct, actual: null };
    }).filter((p) => p.date);
    if (s.status === 'insufficient' || !pts.some((p) => p.q50 != null)) continue;
    hasOk = true;
    const anchorPrice = s.anchor && s.anchor.price != null && Number.isFinite(Number(s.anchor.price))
      ? Math.round(Number(s.anchor.price) * 1000) / 1000 : null;
    series[code] = {
      name: s.name || code,
      anchor: { date: (s.anchor && s.anchor.date) || wf.baseDate || '', price: anchorPrice },
      points: pts,
    };
  }
  if (!hasOk) return null;
  return {
    baseDate: wf.baseDate,
    generatedAt: wf.generatedAt || new Date().toISOString(),
    dates,
    series,
  };
}

function mergeWeekForecastArchive(wf, byCode, write, bjtDate = null) {
  const now = Date.now();
  const stored = readWeekForecastArchive();
  const actualMaps = buildActualCloseMaps(byCode);
  const map = new Map();
  for (const e of (Array.isArray(stored.entries) ? stored.entries : [])) {
    if (e && e.baseDate) map.set(String(e.baseDate), e);
  }
  if (write && wf && wf.baseDate) {
    const baseKey = String(wf.baseDate);
    const prevEntry = map.get(baseKey);
    const firstPredDate = prevEntry && Array.isArray(prevEntry.dates) ? prevEntry.dates[0] : null;
    // 若历史锚点（baseDate < bjtDate）的首个预测日已进入或晚于今日实盘，冻结该历史预测点位，禁止盘中无外生引导重算将其覆盖为 0%
    const lockedPastEntry = !!(prevEntry && bjtDate && baseKey < String(bjtDate) && firstPredDate && String(bjtDate) >= String(firstPredDate));
    if (!lockedPastEntry) {
      const entry = buildWeekArchiveEntry(wf);
      if (entry) map.set(baseKey, entry);
    }
  }
  let entries = [...map.values()].map((e) => {
    const seriesOut = {};
    const srcSeries = e.series && typeof e.series === 'object' ? e.series : {};
    for (const code of Object.keys(srcSeries)) {
      const s = srcSeries[code] || {};
      const m = actualMaps[code];
      const points = (Array.isArray(s.points) ? s.points : []).map((p) => {
        const date = String(p && p.date || '');
        let actual = null;
        if (m && date && m.has(date)) actual = m.get(date);
        else if (p && p.actual != null && Number.isFinite(Number(p.actual))) actual = Number(p.actual);
        return {
          date,
          q50: p && p.q50 != null && Number.isFinite(Number(p.q50)) ? Number(p.q50) : null,
          chgPct: p && p.chgPct != null && Number.isFinite(Number(p.chgPct)) ? Number(p.chgPct) : null,
          actual,
        };
      }).filter((p) => p.date);
      seriesOut[code] = {
        name: s.name || code,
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
      const cutoff = new Date(latestMs - WEEK_ARCHIVE_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
      entries = entries.filter((e) => e.baseDate >= cutoff);
    }
  }
  if (entries.length > WEEK_ARCHIVE_MAX_ENTRIES) {
    entries = entries.slice(entries.length - WEEK_ARCHIVE_MAX_ENTRIES);
  }
  if (write) {
    try {
      const prevJson = JSON.stringify(stored.entries || []);
      const nextJson = JSON.stringify(entries);
      if (prevJson !== nextJson || !stored.updatedAt) {
        db.kvSet(WEEK_ARCHIVE_KEY, { entries, updatedAt: now });
      }
    } catch { /* ignore */ }
  }
  return { updatedAt: now, entries };
}

function attachWeekForecastHistory(projection, byCode, write, bjtDate = null) {
  if (!projection || !projection.weekForecast) return;
  try {
    projection.weekForecast.history = mergeWeekForecastArchive(projection.weekForecast, byCode, !!write, bjtDate);
  } catch (e) {
    try {
      const stored = readWeekForecastArchive();
      projection.weekForecast.history = { updatedAt: Number(stored.updatedAt) || 0, entries: stored.entries || [] };
    } catch { /* ignore */ }
  }
}

function extractCoreExternal({ analytics, forecastV2, bjtDate } = {}) {
  const dynPremByCode = {};
  if (analytics && Array.isArray(analytics.items)) {
    for (const it of analytics.items) {
      if (it && it.code && Array.isArray(it.dynPremHist) && it.dynPremHist.length) {
        dynPremByCode[it.code] = it.dynPremHist;
      }
    }
  }
  const forecastV2ByCode = {};
  if (forecastV2 && Array.isArray(forecastV2.items)) {
    for (const it of forecastV2.items) {
      if (it && it.code) {
        forecastV2ByCode[it.code] = {
          adjClosePct: it.adjClosePct,
          closeLowPct: it.closeLowPct,
          closeHighPct: it.closeHighPct,
          halted: !!it.halted,
          pendingResume: !!it.pendingResume,
        };
      }
    }
  }
  return {
    dynPremByCode: Object.keys(dynPremByCode).length ? dynPremByCode : null,
    forecastV2ByCode: Object.keys(forecastV2ByCode).length ? forecastV2ByCode : null,
    phase: forecastV2 && forecastV2.live ? forecastV2.live.phase : null,
    qqqDate: (forecastV2 && forecastV2.qqqDate) || null,
    bjtDate: bjtDate || null,
  };
}

function attachPeersProjection(peersObj, externalOpts = {}) {
  if (!peersObj || typeof peersObj !== 'object') return peersObj;
  try {
    const periodCache = readPeriodCache();
    const byCode = (periodCache && periodCache.byCode) || {};
    const iopvSnaps = readIopvCloseSnaps();
    const coreExternal = extractCoreExternal(externalOpts);
    const projection = buildPeersProjection({
      items: peersObj.items || [],
      byCode,
      hist: peersObj.hist || null,
      iopvSnaps,
      coreExternal,
    });
    peersObj.projection = projection;
    attachWeekForecastHistory(projection, byCode, true, coreExternal.bjtDate);
  } catch (e) {
    peersObj.projectionError = shortErr(e);
  }
  return peersObj;
}

async function collectNasdaqEtfs(prev) {
  let failNote = '';
  try {
    const uni = await getUniverse();
    let items = null;
    let source = 'eastmoney';
    const notes = [];
    try {
      items = await fetchEastmoneyQuotes(uni.items);
    } catch (e1) {
      notes.push(`东财:${shortErr(e1)}`);
      try {
        items = await fetchTencentQuotes(uni.items);
        source = 'tencent';
      } catch (e2) {
        notes.push(`腾讯:${shortErr(e2)}`);
      }
    }
    if (!items || !items.length) throw new Error(notes.join('；') || '全市场行情无数据');
    items = filterExcluded(items);
    if (!items.length) throw new Error('剔除排除标的后无可比 ETF');
    failNote = notes.join('；');
    let periodError = null;
    let hist = null;
    let byCodeRef = {};
    try {
      const period = await getPeriodAnchors(items.map((x) => x.code));
      applyPeriodReturns(items, period.byCode);
      byCodeRef = period.byCode || {};
      hist = period.hist;
      periodError = period.error;
    } catch (e) {
      periodError = shortErr(e);
      applyPeriodReturns(items, {});
    }
    const sorted = sortItems(items);
    const iopvSnaps = recordPeerIopvCloseSnap(sorted);
    const quoteMs = sorted.map((x) => x.quoteAtMs).filter(Number.isFinite);
    const quoteAtMs = quoteMs.length ? Math.max(...quoteMs) : null;
    const out = {
      updatedAt: new Date().toISOString(),
      quoteAt: quoteAtMs != null ? new Date(quoteAtMs).toISOString() : null,
      source,
      universeSource: uni.source,
      stale: false,
      error: failNote || uni.error || null,
      periodError,
      items: sorted,
      hist,
      summary: summarize(sorted),
      projection: null,
    };
    try {
      out.projection = buildPeersProjection({
        items: sorted,
        byCode: byCodeRef,
        hist,
        iopvSnaps,
      });
      // collectNasdaqEtfs 阶段尚未注入 forecastV2，仅挂载已保存周预测存档（write=false），待 attachPeersProjection 注入 V2 后再写库
      attachWeekForecastHistory(out.projection, byCodeRef, false);
    } catch (projErr) {
      out.projectionError = shortErr(projErr);
    }
    return out;
  } catch (e) {
    const msg = shortErr(e);
    if (prev && Array.isArray(prev.items) && prev.items.length) {
      const kept = filterExcluded(prev.items);
      if (kept.length) {
        const fallback = { ...prev, items: kept, summary: summarize(kept), stale: true, error: msg || prev.error || null };
        if (!fallback.projection) attachPeersProjection(fallback);
        else attachWeekForecastHistory(fallback.projection, {}, false);
        return fallback;
      }
    }
    const emptyProj = buildPeersProjection({ items: [], byCode: {}, hist: null, iopvSnaps: {} });
    attachWeekForecastHistory(emptyProj, {}, false);
    return {
      updatedAt: null,
      quoteAt: null,
      source: 'none',
      universeSource: 'none',
      stale: true,
      error: msg,
      items: [],
      summary: summarize([]),
      projection: emptyProj,
    };
  }
}

module.exports = {
  collectNasdaqEtfs,
  attachPeersProjection,
  SEED_ITEMS,
  UNIVERSE_KEY,
  UNIVERSE_TTL_MS,
  PERIOD_KEY,
  EXT_HIST_DAYS,
  HIST_DAYS,
  IOPV_CLOSE_KEY,
  WEEK_ARCHIVE_KEY,
  periodSpec,
};
