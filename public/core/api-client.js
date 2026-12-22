'use strict';

/**
 * 统一数据访问层（window.AppApi）：fetch JSON、in-flight 去重、可选 sessionStorage 缓存与强制刷新。
 * 各页面既有 load() 逻辑保持不变；新代码与迁移中的模块统一走 AppApi，禁止各自重复写 fetch 样板。
 */
(function initAppApi(global) {
  if (global.AppApi) return;

  const inflight = new Map();

  function buildUrl(url, { refresh } = {}) {
    if (!refresh) return url;
    const sep = url.includes('?') ? '&' : '?';
    return url + sep + 'refresh=1';
  }

  async function getJson(url, opts = {}) {
    const { refresh = false, timeoutMs = 30000, signal } = opts;
    const finalUrl = buildUrl(url, { refresh });
    if (inflight.has(finalUrl)) return inflight.get(finalUrl);
    const task = (async () => {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      if (signal) {
        if (signal.aborted) ac.abort();
        else signal.addEventListener('abort', () => ac.abort(), { once: true });
      }
      try {
        const res = await fetch(finalUrl, { signal: ac.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    })();
    inflight.set(finalUrl, task);
    try {
      return await task;
    } finally {
      inflight.delete(finalUrl);
    }
  }

  function createCachedClient({ keyPrefix = 'app-api:', ttlMs = 5 * 60 * 1000 } = {}) {
    function storageKey(url) { return keyPrefix + url; }
    return {
      peek(url) {
        try {
          const raw = sessionStorage.getItem(storageKey(url));
          if (!raw) return null;
          const obj = JSON.parse(raw);
          if (!obj || Date.now() - obj.at > ttlMs) return null;
          return obj.data;
        } catch { return null; }
      },
      save(url, data) {
        try { sessionStorage.setItem(storageKey(url), JSON.stringify({ at: Date.now(), data })); } catch { /* ignore */ }
      },
      async fetch(url, opts = {}) {
        const { refresh = false } = opts;
        if (!refresh) {
          const hit = this.peek(url);
          if (hit != null) return hit;
        }
        const data = await getJson(url, opts);
        this.save(url, data);
        return data;
      },
    };
  }

  global.AppApi = { getJson, createCachedClient };
  if (global.App) {
    global.App.api = { getJson, createCachedClient };
  }
})(window);
