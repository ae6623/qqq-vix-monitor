'use strict';

/** Yahoo Finance 日线 OHLC 抓取（共享上游适配器；业务模块统一经 lib/data/market-hub 调用多源降级） */

const { curlGet, PROXY } = require('../http-client');

/** Yahoo chart 日线 OHLC（需浏览器头；配置 HTTPS_PROXY 时走代理，失败自动回退直连） */
async function fetchYahooOhlc(symbol, range = '2y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let text;
    try {
      text = await curlGet(url, { timeout: 20, proxy: PROXY || undefined, headers });
    } catch (e) {
      lastErr = e;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      // 被网络拦截时常返回 HTML 验证页，不要把 HTML 片段塞进页面
      lastErr = new Error(/^\s*</.test(text)
        ? `Yahoo ${symbol} 返回 HTML（疑似被网络拦截）`
        : `Yahoo ${symbol} 返回非 JSON`);
      if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      continue;
    }
    const r = json.chart?.result?.[0];
    if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
    const q = r.indicators?.quote?.[0] || {};
    const rows = [];
    (r.timestamp || []).forEach((t, i) => {
      const c = q.close?.[i];
      if (c == null || !Number.isFinite(c)) return;
      const h = Number.isFinite(q.high?.[i]) ? q.high[i] : c;
      const l = Number.isFinite(q.low?.[i]) ? q.low[i] : c;
      const o = Number.isFinite(q.open?.[i]) ? q.open[i] : c;
      rows.push({ date: new Date(t * 1000).toISOString().slice(0, 10), open: o, high: h, low: l, close: c });
    });
    const meta = r.meta || {};
    if (Number.isFinite(meta.regularMarketPrice) && meta.regularMarketTime) {
      const d = new Date(meta.regularMarketTime * 1000).toISOString().slice(0, 10);
      if (rows.length && rows[rows.length - 1].date < d) {
        const p = meta.regularMarketPrice;
        rows.push({ date: d, open: p, high: p, low: p, close: p });
      }
    }
    if (rows.length < 130) throw new Error(`Yahoo ${symbol} 数据不足（${rows.length} 点）`);
    return rows;
  }
  throw lastErr || new Error(`Yahoo ${symbol} 请求失败`);
}

module.exports = { fetchYahooOhlc };
