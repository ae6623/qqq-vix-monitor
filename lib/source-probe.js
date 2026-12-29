'use strict';

/**
 * 外部核心行情数据源连通性轻探针（零依赖、并发、5 分钟缓存 + single-flight）。
 * 供全站页脚公共区域（SiteFooter）展示红绿点状态，直观反映当前服务器网络可达性。
 */

const { fetchGet, curlGet } = require('./http-client');

const TTL_MS = 5 * 60 * 1000;
const REFRESH_COOLDOWN_MS = 15 * 1000;
const PROBE_TIMEOUT_SEC = 5;

const SOURCES = [
  {
    id: 'sina_qqq',
    label: '新浪美股',
    role: 'QQQ 夜盘主源',
    url: 'https://hq.sinajs.cn/list=usr_qqq',
    headers: { Referer: 'https://finance.sina.com.cn/' },
    validate: (txt) => txt.includes('hq_str_usr_qqq="') && txt.split(',').length > 25,
  },
  {
    id: 'webull_qqq',
    label: 'Webull',
    role: 'QQQ 扩展备源',
    url: 'https://quotes-gw.webullfintech.com/api/bgw/quote/realtime?ids=913243249&includeSecu=1&delay=0&more=1',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    validate: (txt) => {
      const j = JSON.parse(txt);
      return Array.isArray(j) && j[0] && j[0].symbol === 'QQQ';
    },
  },
  {
    id: 'cnbc_qqq',
    label: 'CNBC',
    role: 'QQQ 扩展备源',
    url: 'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=QQQ&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    validate: (txt) => {
      const j = JSON.parse(txt);
      const q = j && j.FormattedQuoteResult && j.FormattedQuoteResult.FormattedQuote && j.FormattedQuoteResult.FormattedQuote[0];
      return !!(q && q.ExtendedMktQuote && Number.isFinite(Number(q.ExtendedMktQuote.last)));
    },
  },
  {
    id: 'tencent_quote',
    label: '腾讯行情',
    role: 'ETF / 美股行情',
    url: 'https://qt.gtimg.cn/q=sh513100,usQQQ',
    headers: { Referer: 'https://gu.qq.com/' },
    validate: (txt) => txt.includes('v_sh513100="') && txt.includes('v_usQQQ="'),
  },
  {
    id: 'eastmoney_nq',
    label: '东财期货',
    role: 'NQ00Y / IOPV',
    url: 'https://push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid=103.NQ00Y&fields=f43,f57',
    headers: { Referer: 'https://quote.eastmoney.com/' },
    validate: (txt) => {
      const j = JSON.parse(txt);
      return !!(j && j.data && j.data.f43 != null);
    },
  },
];

let cached = null;
let inflight = null;

async function probeOne(src) {
  const t0 = Date.now();
  try {
    let txt;
    try {
      txt = await curlGet(src.url, { timeout: PROBE_TIMEOUT_SEC, headers: src.headers });
    } catch {
      txt = await fetchGet(src.url, { timeout: PROBE_TIMEOUT_SEC, headers: src.headers });
    }
    const ok = !!src.validate(String(txt || ''));
    const latencyMs = Date.now() - t0;
    return {
      id: src.id,
      label: src.label,
      role: src.role,
      ok,
      latencyMs,
      detail: ok ? `正常 (${latencyMs}ms)` : '响应校验失败',
      error: ok ? '' : 'invalid_payload',
    };
  } catch (e) {
    const latencyMs = Date.now() - t0;
    const msg = String(e && e.message ? e.message : e).slice(0, 80);
    return {
      id: src.id,
      label: src.label,
      role: src.role,
      ok: false,
      latencyMs,
      detail: `连接失败 (${msg})`,
      error: msg,
    };
  }
}

async function getSourcesStatus({ refresh = false } = {}) {
  const now = Date.now();
  if (cached && !refresh && now - cached.checkedAtMs < TTL_MS) {
    return { ...cached.payload, cached: true };
  }
  if (cached && refresh && now - cached.checkedAtMs < REFRESH_COOLDOWN_MS) {
    return { ...cached.payload, cached: true, cooldown: true };
  }
  if (inflight) return inflight;
  inflight = Promise.all(SOURCES.map(probeOne))
    .then((sources) => {
      const checkedAtMs = Date.now();
      const okCount = sources.filter((s) => s.ok).length;
      const payload = {
        ok: true,
        checkedAt: new Date(checkedAtMs).toISOString(),
        ttlMs: TTL_MS,
        okCount,
        total: sources.length,
        sources,
      };
      cached = { checkedAtMs, payload };
      return { ...payload, cached: false };
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

module.exports = { getSourcesStatus, SOURCES, TTL_MS };
