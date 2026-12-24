// 全站查询参数透传单一来源：旧页、五风格主题页、模块下拉与静态内容链接统一走 SiteQuery。
// 线上网关要求任意页面携带 ?sharecode=；同时保留 token 等既有查询参数，并用 sessionStorage 兜底。
(function () {
  'use strict';

  const KEY = '__dashboard_share_qs';
  const TRANSIENT = new Set(['theme', 'cfg_after', 'cfg_rollback', 'cfg_msg']);

  const hasSharecode = (qs) => /(?:^|[?&])sharecode=/i.test(String(qs || ''));

  const sanitize = (qs) => {
    const sp = new URLSearchParams(String(qs || '').replace(/^\?/, ''));
    for (const k of Array.from(sp.keys())) {
      if (TRANSIENT.has(k)) sp.delete(k);
    }
    return sp;
  };

  const toQuery = (sp) => {
    const s = sp.toString();
    return s ? '?' + s : '';
  };

  const readSaved = () => {
    try {
      const saved = sessionStorage.getItem(KEY);
      if (!saved || !hasSharecode(saved)) return null;
      return sanitize(saved);
    } catch (e) {
      return null;
    }
  };

  const saveCurrent = () => {
    if (!hasSharecode(location.search)) return;
    try { sessionStorage.setItem(KEY, toQuery(sanitize(location.search))); } catch (e) { /* ignore */ }
  };

  const activeParams = () => {
    const cur = sanitize(location.search);
    if (hasSharecode(location.search)) return cur;
    const saved = readSaved();
    if (!saved) return cur;
    for (const [k, v] of saved) {
      if (!cur.has(k)) cur.set(k, v);
    }
    return cur;
  };

  const restoreUrl = () => {
    if (hasSharecode(location.search)) {
      saveCurrent();
      return;
    }
    const saved = readSaved();
    if (!saved) return;
    const cur = new URLSearchParams(String(location.search || '').replace(/^\?/, ''));
    let changed = false;
    for (const [k, v] of saved) {
      if (!cur.has(k)) { cur.set(k, v); changed = true; }
    }
    if (!changed) return;
    const qs = toQuery(cur);
    try { history.replaceState(null, '', location.pathname + qs + location.hash); } catch (e) { /* ignore */ }
  };

  const search = () => toQuery(activeParams());

  const append = (href) => {
    if (href == null) return href;
    const raw = String(href);
    if (!raw || raw.charAt(0) === '#') return raw;
    if (/^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/.test(raw)) return raw;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return raw;
    const active = activeParams();
    if (!Array.from(active.keys()).length) return raw;
    let url;
    try { url = new URL(raw, location.href); } catch (e) { return raw; }
    if (url.origin !== location.origin) return raw;
    for (const [k, v] of active) url.searchParams.set(k, v);
    return url.pathname + url.search + url.hash;
  };

  const apply = (root) => {
    const scope = root && typeof root.querySelectorAll === 'function' ? root : document;
    if (!scope) return;
    scope.querySelectorAll('a[href]').forEach((a) => {
      const raw = a.getAttribute('href');
      const next = append(raw);
      if (next !== raw) a.setAttribute('href', next);
    });
  };

  restoreUrl();

  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    const raw = a.getAttribute('href');
    const next = append(raw);
    if (next !== raw) a.setAttribute('href', next);
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => apply(document));
  } else {
    apply(document);
  }
  window.addEventListener('load', () => apply(document));

  window.SiteQuery = { KEY, search, append, apply };
})();
