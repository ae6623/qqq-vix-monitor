/* 全站埋点组件（全部 16 页唯一实现）：PV / UV / 点击埋点，批量上报到 /api/analytics/collect。
 * 访客标识持久化在 localStorage；点击通过捕获阶段监听可交互元素，页面隐藏/离开时用 sendBeacon 兜底。
 */
(function () {
  'use strict';

  if (window.__siteAnalyticsLoaded) return;
  window.__siteAnalyticsLoaded = true;
  if (typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) return;

  const ENDPOINT = '/api/analytics/collect';
  const VISITOR_KEY = '__site_vid_v1';
  const SESSION_KEY = '__site_sid_v1';
  const PREV_KEY = '__site_prev_path_v1';
  const FLUSH_INTERVAL_MS = 4000;
  const MAX_BATCH = 30;
  const INTERACTIVE_SEL = [
    'a', 'button', 'summary', 'select', 'input', 'textarea', 'label',
    '[role="button"]', '[role="tab"]', '[role="link"]', '[onclick]',
    '[data-tab]', '[data-pane]', '[data-sort]', '[data-metric]', '[data-m]',
    '[data-track]', '[data-chart]', '.mag7-card', '.etf-row', '.level-row',
  ].join(',');
  const EXPOSURE_SEL = '[data-exposure], main section[id], main > section, [id$="Module"], .mag7-card';
  const COPY_SRC_SEL = 'section[id], [id$="Module"], [data-track], .card, .mag7-card, table, pre, code, p, li, td, th, h1, h2, h3, h4';

  function uid() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    } catch { /* ignore */ }
    return 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }

  function readId(storage, key) {
    try {
      const v = storage.getItem(key);
      if (v && /^[A-Za-z0-9_.:-]{6,64}$/.test(v)) return v;
      const id = uid();
      storage.setItem(key, id);
      return id;
    } catch {
      return uid();
    }
  }

  const visitorId = readId(window.localStorage, VISITOR_KEY);
  const sessionId = readId(window.sessionStorage, SESSION_KEY);
  const queue = [];
  let timer = null;

  function currentPath() {
    return location.pathname || '/';
  }

  function currentTheme() {
    const CFG = window.SITE_CONFIG || {};
    const valid = new Set((CFG.THEMES || []).map((t) => t.id));
    const pick = (v) => {
      const s = clean(v, 32).toLowerCase();
      return valid.size && !valid.has(s) ? '' : s;
    };
    const root = document.documentElement;
    const fromAttr = pick(root.dataset.theme);
    if (fromAttr) return fromAttr;
    const packThemes = { v1: 'editorial', v2: 'terminal', v3: 'briefing', v4: 'tqqq', v5: 'cyberhud' };
    if (root.dataset.pack && packThemes[root.dataset.pack]) return packThemes[root.dataset.pack];
    try {
      const m = /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)/.exec(location.pathname);
      if (m) return m[1];
    } catch { /* ignore */ }
    try {
      const q = pick(new URLSearchParams(location.search).get('theme'));
      if (q) return q;
    } catch { /* ignore */ }
    try {
      const saved = pick(window.localStorage.getItem(CFG.THEME_KEY || '__dashboard_theme'));
      if (saved) return saved;
    } catch { /* ignore */ }
    return pick(CFG.DEFAULT_THEME) || 'default';
  }

  function clean(v, max) {
    return String(v == null ? '' : v)
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max);
  }

  function readPrevPath() {
    try { return clean(window.sessionStorage.getItem(PREV_KEY), 200); } catch { return ''; }
  }

  function writePrevPath(path) {
    try { window.sessionStorage.setItem(PREV_KEY, path); } catch { /* ignore */ }
  }

  function describeTarget(el) {
    const track = el.getAttribute && el.getAttribute('data-track');
    if (track) return 'track:' + clean(track, 80);
    const tag = (el.tagName || 'unknown').toLowerCase();
    let sel = tag;
    if (el.id) {
      sel += '#' + el.id;
    } else {
      const cls = clean(el.getAttribute && el.getAttribute('class'), 120).split(' ').filter(Boolean).slice(0, 2);
      if (cls.length) sel += '.' + cls.join('.');
    }
    const attrs = ['data-tab', 'data-pane', 'data-sort', 'data-metric', 'data-m', 'data-theme'];
    for (const k of attrs) {
      const v = el.getAttribute && el.getAttribute(k);
      if (v) {
        sel += '[' + k + '="' + clean(v, 30) + '"]';
        break;
      }
    }
    return sel.slice(0, 120);
  }

  function labelOf(el) {
    const explicit = el.getAttribute && (el.getAttribute('data-track-label') || el.getAttribute('aria-label') || el.getAttribute('title'));
    const text = explicit || el.innerText || el.value || el.getAttribute('alt') || '';
    return clean(text, 90);
  }

  function enqueue(event) {
    if (queue.length >= 200) return;
    queue.push(event);
    if (queue.length >= MAX_BATCH) {
      flush(false);
      return;
    }
    schedule();
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      flush(false);
    }, FLUSH_INTERVAL_MS);
  }

  function flush(beaconOnly) {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!queue.length) return;
    const batch = queue.splice(0, MAX_BATCH);
    const payload = JSON.stringify({ visitorId, sessionId, events: batch });
    let sent = false;
    if (navigator.sendBeacon) {
      try {
        sent = navigator.sendBeacon(ENDPOINT, new Blob([payload], { type: 'application/json' }));
      } catch {
        sent = false;
      }
    }
    if (!sent && !beaconOnly && typeof fetch === 'function') {
      try {
        fetch(ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: payload,
          keepalive: true,
          credentials: 'same-origin',
        }).catch(() => {});
      } catch { /* ignore */ }
    }
    if (queue.length) schedule();
  }

  function trackPageView() {
    const path = currentPath();
    const prev = readPrevPath();
    writePrevPath(path);
    enqueue({
      t: 'pv',
      path,
      prev: prev && prev !== path ? prev : '',
      title: clean(document.title, 160),
      referer: clean(document.referrer, 300),
      theme: currentTheme(),
      ts: Date.now(),
    });
  }

  const seenExposure = new Set();
  let exposureIO = null;
  let exposureObserved = null;
  let mutationTimer = null;

  function pageKey() {
    const p = currentPath();
    if (p === '/' || p === '/index.html' || p === '/m5') return 'm5';
    const m = /^\/([a-z0-9-]+)/.exec(p);
    return m ? m[1] : 'site';
  }

  function fallbackLabel(el) {
    const box = el.querySelector && el.querySelector('h1, h2, h3, h4, .card-title, .title');
    const text = box ? box.textContent : (el.getAttribute && (el.getAttribute('data-exposure-label') || el.getAttribute('aria-label')));
    return clean(text || el.id || el.getAttribute('data-exposure') || '', 90);
  }

  function moduleInfo(el) {
    if (!el || el.nodeType !== 1) return null;
    const theme = currentTheme();
    const map = (window.SITE_CONFIG || {}).ANALYTICS_MODULES || {};
    if (el.classList && el.classList.contains('mag7-card')) {
      const key = clean(el.getAttribute('data-key') || '', 16).toLowerCase().replace(/[^a-z0-9]+/g, '') || 'card';
      return { key: theme + '.leading.mag7.' + key, label: key.toUpperCase() };
    }
    const def = el.id && map[el.id];
    if (def) return { key: theme + '.' + def.code, label: def.name || fallbackLabel(el) };
    const raw = clean(el.id || (el.getAttribute && el.getAttribute('data-exposure')) || '', 40);
    const slug = raw.toLowerCase().replace(/[^a-z0-9]+/g, '') || 'section';
    return { key: theme + '.' + pageKey() + '.unknown.' + slug, label: fallbackLabel(el) };
  }

  function exposureTarget(el) {
    const mod = moduleInfo(el);
    if (mod) return mod.key;
    const de = el.getAttribute && el.getAttribute('data-exposure');
    if (de) return 'exp:' + clean(de, 100);
    return describeTarget(el);
  }

  function exposureLabel(el) {
    const mod = moduleInfo(el);
    if (mod && mod.label) return mod.label;
    return fallbackLabel(el);
  }

  function observeExposure(el) {
    if (!exposureIO || !el || el.nodeType !== 1) return;
    if (exposureObserved.has(el)) return;
    exposureObserved.add(el);
    exposureIO.observe(el);
  }

  function scanExposures(root) {
    if (!exposureIO) return;
    const scope = root || document;
    if (scope.nodeType === 1 && scope.matches && scope.matches(EXPOSURE_SEL)) observeExposure(scope);
    if (scope.querySelectorAll) {
      const nodes = scope.querySelectorAll(EXPOSURE_SEL);
      for (let i = 0; i < nodes.length; i += 1) observeExposure(nodes[i]);
    }
  }

  function initExposure() {
    if (typeof window.IntersectionObserver !== 'function') return;
    exposureObserved = new WeakSet();
    exposureIO = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting || en.intersectionRatio < 0.35) continue;
        const el = en.target;
        const target = exposureTarget(el);
        exposureIO.unobserve(el);
        if (seenExposure.has(target)) continue;
        seenExposure.add(target);
        enqueue({
          t: 'exposure',
          path: currentPath(),
          target,
          label: exposureLabel(el),
          ts: Date.now(),
        });
      }
    }, { threshold: [0.35, 0.5] });
    scanExposures(document);
    if (document.body && typeof window.MutationObserver === 'function') {
      const mo = new MutationObserver(() => {
        if (mutationTimer) return;
        mutationTimer = setTimeout(() => {
          mutationTimer = null;
          scanExposures(document);
        }, 500);
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  function onClick(e) {
    const raw = e.target;
    if (!raw || raw.nodeType !== 1) return;
    const el = raw.closest ? raw.closest(INTERACTIVE_SEL) : null;
    if (!el) return;
    if (el === document.documentElement || el === document.body) return;
    const modEl = el.closest ? el.closest(EXPOSURE_SEL) : null;
    const event = {
      t: 'click',
      path: currentPath(),
      target: describeTarget(el),
      label: labelOf(el),
      ts: Date.now(),
    };
    if (modEl) {
      event.module = exposureTarget(modEl);
      event.moduleLabel = exposureLabel(modEl);
    }
    enqueue(event);
  }

  function onCopy(e) {
    let text = '';
    try {
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel) text = sel.toString();
    } catch { /* ignore */ }
    if (!text && e && e.clipboardData) {
      try { text = e.clipboardData.getData('text/plain') || ''; } catch { /* ignore */ }
    }
    const content = text.replace(/\r\n?/g, '\n').trim().slice(0, 2000);
    if (!content) return;
    let node = null;
    try {
      const sel = window.getSelection ? window.getSelection() : null;
      node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement) : null;
    } catch { /* ignore */ }
    if (!node && e && e.target && e.target.nodeType === 1) node = e.target;
    const box = (node && node.closest ? node.closest(COPY_SRC_SEL) : null) || node;
    const target = box ? describeTarget(box) : 'copy';
    const heading = box && box.querySelector ? box.querySelector('h1, h2, h3, .card-title') : null;
    const label = clean(
      (box && box.getAttribute && (box.getAttribute('data-track-label') || box.getAttribute('aria-label'))) ||
      (heading && heading.textContent) || (box && box.id) || '',
      90
    );
    enqueue({
      t: 'copy',
      path: currentPath(),
      target,
      label,
      content,
      ts: Date.now(),
    });
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('copy', onCopy, true);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush(true);
  });
  window.addEventListener('pagehide', () => flush(true));
  window.addEventListener('beforeunload', () => flush(true));

  window.SiteAnalytics = {
    visitorId,
    track(name, label) {
      enqueue({
        t: 'click',
        path: currentPath(),
        target: 'custom:' + clean(name, 80),
        label: clean(label, 90),
        ts: Date.now(),
      });
    },
    trackExposure(name, label) {
      enqueue({
        t: 'exposure',
        path: currentPath(),
        target: 'exp:' + clean(name, 100),
        label: clean(label, 90),
        ts: Date.now(),
      });
    },
    flush() { flush(false); },
  };

  initExposure();
  trackPageView();
  flush(false);
})();
