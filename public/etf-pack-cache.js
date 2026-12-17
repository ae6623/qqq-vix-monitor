// 主题页共享前端缓存：sessionStorage 存 feeds 原文与 /api/etf 响应，TTL 5 分钟。
// 首页/旧页空闲时 warmAll() 预取，主题页导航后同步 hydrate，避免每次切换重传数据。
(function () {
  'use strict';

  const TTL_MS = 5 * 60 * 1000;
  const KEY_FEEDS = '__etf_pack_feeds_v1';
  const KEY_API = '__etf_api_v1';
  let memFeeds = null;
  let memApi = null;
  let inflightFeeds = null;
  let inflightApi = null;
  const apiListeners = [];

  const readStore = (key) => {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      const rec = JSON.parse(raw);
      if (!rec || typeof rec.ts !== 'number' || !rec.value) return null;
      return rec;
    } catch (e) {
      return null;
    }
  };

  const writeStore = (key, value) => {
    const rec = { ts: Date.now(), value };
    try {
      sessionStorage.setItem(key, JSON.stringify(rec));
    } catch (e) {
      try { sessionStorage.removeItem(key); } catch (e2) {}
    }
    return rec;
  };

  const fresh = (rec, maxAge) => !!rec && typeof rec.ts === 'number' && Date.now() - rec.ts <= (maxAge == null ? TTL_MS : maxAge);

  const authHeaders = () => {
    const token = new URLSearchParams(location.search).get('token');
    return token ? { 'X-TQQQ-Dashboard-Token': token } : {};
  };

  const fetchJson = async (url) => {
    const res = await fetch(url, { headers: authHeaders(), cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  };

  const getFeeds = (maxAge) => {
    const rec = fresh(memFeeds, maxAge) ? memFeeds : readStore(KEY_FEEDS);
    if (rec && fresh(rec, maxAge)) {
      memFeeds = rec;
      return rec;
    }
    return null;
  };

  const setFeeds = (etf, vol, m5) => {
    if (!etf || !etf.etfs) return null;
    memFeeds = writeStore(KEY_FEEDS, { etf, vol: vol || null, m5: m5 || null });
    return memFeeds;
  };

  const fetchFeeds = async (opts) => {
    const force = !!(opts && opts.force);
    if (!force) {
      const cached = getFeeds();
      if (cached) return { ...cached.value, ts: cached.ts, cached: true };
    }
    if (inflightFeeds) return inflightFeeds;
    inflightFeeds = (async () => {
      const [rEtf, rVol, rM5] = await Promise.allSettled([
        fetchJson('/data/public_etf.json'),
        fetchJson('/data/public_vol.json'),
        fetchJson('/data/public_m5.json'),
      ]);
      if (rEtf.status !== 'fulfilled' || !rEtf.value || !rEtf.value.etfs) {
        throw new Error(rEtf.reason ? rEtf.reason.message : 'public_etf.json unavailable');
      }
      const vol = rVol.status === 'fulfilled' ? rVol.value : null;
      const m5 = rM5.status === 'fulfilled' ? rM5.value : null;
      const rec = setFeeds(rEtf.value, vol, m5);
      return { etf: rEtf.value, vol, m5, ts: rec ? rec.ts : Date.now(), cached: false };
    })();
    try {
      return await inflightFeeds;
    } finally {
      inflightFeeds = null;
    }
  };

  const getApi = (maxAge) => {
    const rec = fresh(memApi, maxAge) ? memApi : readStore(KEY_API);
    if (rec && fresh(rec, maxAge)) {
      memApi = rec;
      return rec;
    }
    return null;
  };

  const peekApi = () => {
    const rec = memApi || readStore(KEY_API);
    return rec ? rec.value : null;
  };

  const setApi = (data) => {
    if (!data || typeof data !== 'object') return null;
    memApi = writeStore(KEY_API, data);
    for (const fn of apiListeners) {
      try { fn(data); } catch (e) {}
    }
    return memApi;
  };

  const onApi = (fn) => {
    if (typeof fn === 'function') apiListeners.push(fn);
  };

  const fetchApi = async (opts) => {
    const force = !!(opts && opts.force);
    if (!force) {
      const cached = getApi();
      if (cached) return cached.value;
    }
    if (inflightApi) return inflightApi;
    inflightApi = (async () => {
      const data = await fetchJson('/api/etf');
      setApi(data);
      return data;
    })();
    try {
      return await inflightApi;
    } finally {
      inflightApi = null;
    }
  };

  const warmAll = async () => {
    const jobs = [];
    if (!getFeeds()) jobs.push(fetchFeeds().catch(() => null));
    if (!getApi()) jobs.push(fetchApi().catch(() => null));
    if (!jobs.length) return false;
    await Promise.all(jobs);
    return true;
  };

  window.EtfPackCache = {
    TTL_MS,
    getFeeds,
    setFeeds,
    fetchFeeds,
    getApi,
    peekApi,
    setApi,
    fetchApi,
    onApi,
    warmAll,
  };

  // 旧页/首页已在 nav.js 中触发预取；主题页若缓存已空则直接预热
  if (document.documentElement.dataset.pack) {
    const run = () => { warmAll().catch(() => {}); };
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 1500 });
    else window.setTimeout(run, 600);
  }
})();
