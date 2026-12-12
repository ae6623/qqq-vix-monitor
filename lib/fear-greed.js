'use strict';

const { curlGet, PROXY } = require('./vol-data');
const db = require('./db');

const FNG_URL = 'https://production.dataviz.cnn.io/index/fearandgreed/graphdata';
const TTL_MS = 10 * 60000;
const KEY = 'fear-greed';

function readCache() {
  const row = db.kvGet(KEY);
  if (!row || !row.value) return null;
  const at = Number(row.value._at) || row.updatedAt || 0;
  return { at, data: row.value };
}

function writeCache(data) {
  db.kvSet('fear-greed', { ...data, _at: Date.now() });
}

async function doFetch() {
  const headers = [
    // CNN 的 CDN 会对缺少浏览器 UA 的请求返回 418 "I'm a teapot. You're a bot."
    // 沙箱走 fetch 时 curlGet 不会自动带 UA，必须显式声明
    'User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
    'Accept: application/json',
    'Referer: https://www.cnn.com/',
    'Origin: https://www.cnn.com',
  ];
  let payload;
  let lastErr;
  for (const proxy of [undefined, PROXY]) {
    try {
      const text = await curlGet(FNG_URL, { timeout: 12, proxy, headers });
      payload = JSON.parse(text);
      break;
    } catch (e) {
      lastErr = e;
    }
  }
  if (!payload) {
    const cached = readCache();
    if (cached) {
      return { ...cached.data, cached: true, stale: true, error: lastErr?.message };
    }
    throw lastErr || new Error('fear & greed fetch failed');
  }
  const fg = payload.fear_and_greed || {};
  const hist = payload.fear_and_greed_historical?.data || [];
  const data = {
    score: Number(fg.score),
    rating: fg.rating || 'neutral',
    timestamp: fg.timestamp,
    previousClose: Number(fg.previous_close),
    previousWeek: Number(fg.previous_1_week),
    previousMonth: Number(fg.previous_1_month),
    previousYear: Number(fg.previous_1_year),
    history: hist.slice(-120).map((p) => ({ t: p.x, v: p.y })),
    fetchedAt: new Date().toISOString(),
  };
  writeCache(data);
  return { ...data, cached: false };
}

// 后台刷新，不阻塞请求
let refreshing = null;
function refreshInBackground() {
  if (refreshing) return refreshing;
  refreshing = doFetch()
    .catch(() => null)
    .finally(() => { refreshing = null; });
  return refreshing;
}

async function fetchFearGreed(force = false) {
  const cache = readCache();
  const fresh = cache && Date.now() - cache.at < TTL_MS;

  if (!force && fresh) return { ...cache.data, cached: true };

  // 有旧数据就先返回（stale-while-revalidate），后台补最新，首屏不等待网络
  if (!force && cache) {
    refreshInBackground();
    return { ...cache.data, cached: true, stale: true, refreshing: true };
  }

  return doFetch();
}

const RATING_CN = {
  'extreme fear': '极度恐惧',
  fear: '恐惧',
  neutral: '中性',
  greed: '贪婪',
  'extreme greed': '极度贪婪',
};

module.exports = { fetchFearGreed, RATING_CN };
