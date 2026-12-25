'use strict';

// 腾讯日 K 共享采集：核心 ETF、全市场对比与量化美股日线共用同一条串行队列，
// 避免并发触发腾讯 HTML 拦截页（串行 300ms 间隔 + 单只失败退避重试一次）。
// 美股需先经 smartbox 解析交易所后缀（usQQQ.OQ / usSPY.AM），无后缀只返回稀疏记录。

const { curlGet } = require('./liquidity');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

/** 东财 secid → 腾讯代码：1.513100 → sh513100，0.159509 → sz159509 */
function tencentCode(secid) {
  const [market, code] = String(secid).split('.');
  return (market === '1' ? 'sh' : 'sz') + code;
}

async function fetchText(url, referer, timeout = 12) {
  const text = await curlGet(url, {
    timeout,
    headers: { 'User-Agent': UA, Accept: '*/*', Referer: referer },
  });
  // 腾讯偶发返回 HTML 拦截/验证页，报错里不能带整页 HTML
  if (/^\s*</.test(text)) throw new Error('返回 HTML 拦截页');
  return text;
}

let tcChain = Promise.resolve();
function tencentSerial(fn) {
  const run = tcChain
    .then(() => new Promise((r) => setTimeout(r, 300)))
    .then(fn);
  tcChain = run.catch(() => {});
  return run;
}

function parseTencentKline(text, sym) {
  const j = JSON.parse(text);
  const arr = j?.data?.[sym]?.qfqday || j?.data?.[sym]?.day || [];
  if (!Array.isArray(arr) || !arr.length) throw new Error(`腾讯K线无数据(${sym})`);
  // newfqkline 行格式：[date, open, close, high, low, volLots, {}, turnoverRate(%), amount(万元), ...]
  // 旧格式只有前 6 列，缺失列降级为 null，由上游派生逻辑做空值保护
  return arr.map((r) => {
    const volLots = Number(r[5]);
    const trRaw = Number(r[7]);
    const amtRaw = Number(r[8]);
    const turnoverRate = Number.isFinite(trRaw) && trRaw > 0 ? trRaw : null;
    const amtYi = Number.isFinite(amtRaw) && amtRaw > 0 ? amtRaw / 1e4 : null;
    const sharesYi = turnoverRate != null && volLots > 0
      ? (volLots * 100) / (turnoverRate / 100) / 1e8
      : null;
    return {
      d: r[0],
      open: Number(r[1]),
      v: Number(r[2]),
      high: Number(r[3]),
      low: Number(r[4]),
      volLots,
      amtYi,
      turnoverRate,
      sharesYi,
    };
  }).filter((x) => x.d && Number.isFinite(x.v));
}

async function fetchTencentKline(secid, limit = 320) {
  const sym = tencentCode(secid);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await tencentSerial(async () => {
        const text = await fetchText(
          `https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=${sym},day,,,${limit},qfq`,
          'https://gu.qq.com/',
        );
        return parseTencentKline(text, sym);
      });
    } catch (e) {
      lastErr = e;
      if (attempt < 1) await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw lastErr;
}

const usCodeCache = new Map();
const usCodeInflight = new Map();

function parseTencentUsHint(text, symbol) {
  const target = String(symbol || '').trim().toUpperCase();
  if (!target) return null;
  const m = String(text || '').match(/v_hint="([^"]*)"/);
  if (!m) return null;
  for (const part of m[1].split('^')) {
    const seg = part.split('~');
    if (seg[0] !== 'us' || !seg[1]) continue;
    const bits = seg[1].split('.');
    const ticker = String(bits[0] || '').toUpperCase();
    const exch = String(bits[1] || '').toUpperCase();
    if (ticker === target && exch) return 'us' + ticker + '.' + exch;
  }
  return null;
}

async function resolveTencentUsCode(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) throw new Error('腾讯美股代码为空');
  if (usCodeCache.has(sym)) return usCodeCache.get(sym);
  if (usCodeInflight.has(sym)) return usCodeInflight.get(sym);
  const task = (async () => {
    const text = await fetchText(
      'https://smartbox.gtimg.cn/s3/?q=' + encodeURIComponent(sym) + '&t=us',
      'https://gu.qq.com/',
      10,
    );
    const code = parseTencentUsHint(text, sym);
    if (!code) throw new Error('无 ' + sym + ' 美股代码');
    usCodeCache.set(sym, code);
    return code;
  })().finally(() => { usCodeInflight.delete(sym); });
  usCodeInflight.set(sym, task);
  return task;
}

function parseTencentUsBars(text, code) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('美股K线非 JSON');
  }
  const arr = j && j.data && j.data[code] && (j.data[code].qfqday || j.data[code].day);
  if (!Array.isArray(arr) || !arr.length) throw new Error('腾讯K线无数据(' + code + ')');
  const map = new Map();
  for (const r of arr) {
    if (!Array.isArray(r)) continue;
    const t = String(r[0] || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) continue;
    const o = Number(r[1]);
    const c = Number(r[2]);
    const h = Number(r[3]);
    const l = Number(r[4]);
    if (![o, c, h, l].every((x) => Number.isFinite(x) && x > 0)) continue;
    const v = Number(r[5]);
    map.set(t, { t, o, h, l, c, v: Number.isFinite(v) && v > 0 ? v : 0 });
  }
  const bars = Array.from(map.values()).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  if (!bars.length) throw new Error('腾讯美股日线无有效数据(' + code + ')');
  return bars;
}

function shiftDateYmd(dateStr, deltaDays) {
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  t.setUTCDate(t.getUTCDate() + deltaDays);
  return t.toISOString().slice(0, 10);
}

async function fetchTencentUsDaily(symbol, limit = 640, opts = {}) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,14}$/.test(sym)) throw new Error('腾讯不支持 ' + sym + ' 美股日线');
  const code = await resolveTencentUsCode(sym);
  const end = opts && opts.end ? String(opts.end).slice(0, 10) : '';
  const param = `${code},day,,${end},${limit},qfq`;
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await tencentSerial(async () => {
        const text = await fetchText(
          'https://web.ifzq.gtimg.cn/appstock/app/newfqkline/get?param=' + param,
          'https://gu.qq.com/',
        );
        return parseTencentUsBars(text, code);
      });
    } catch (e) {
      lastErr = e;
      if (attempt < 1) await new Promise((r) => setTimeout(r, 700));
    }
  }
  throw lastErr;
}

/** 腾讯美股日 K 分页回溯（单次上限约 2000 根，按 endDate 向前翻页） */
async function fetchTencentUsHistory(symbol, opts = {}) {
  const startDate = opts.startDate || '2006-01-03';
  const pageSize = Math.max(100, Math.min(2000, opts.pageSize || 2000));
  const maxPages = Math.max(1, opts.maxPages || 4);
  const map = new Map();
  let end = '';
  for (let page = 0; page < maxPages; page++) {
    let rows;
    try {
      rows = await fetchTencentUsDaily(symbol, pageSize, { end });
    } catch (e) {
      if (page === 0) throw e;
      break;
    }
    if (!rows.length) break;
    let added = 0;
    for (const b of rows) {
      if (!map.has(b.t)) { map.set(b.t, b); added += 1; }
    }
    const first = rows[0].t;
    if (first <= startDate || added === 0 || rows.length < 2) break;
    const nextEnd = shiftDateYmd(first, -1);
    if (end && nextEnd >= end) break;
    end = nextEnd;
    if (end < startDate) break;
  }
  const bars = Array.from(map.values()).sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  if (!bars.length) throw new Error('腾讯美股历史为空(' + symbol + ')');
  return bars;
}

module.exports = {
  tencentCode,
  fetchTencentKline,
  fetchTencentUsDaily,
  fetchTencentUsHistory,
  resolveTencentUsCode,
  parseTencentUsBars,
  _internal: { parseTencentUsHint },
};
