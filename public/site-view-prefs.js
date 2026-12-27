/* 全站共享 Aa 视图偏好面板（SiteViewPrefs，唯一实现）：页面缩放 / 字体大小 / 模块间隔，localStorage 持久化。 */
(function () {
  'use strict';
  if (window.__siteViewPrefsReady) return;
  window.__siteViewPrefsReady = true;

  const STORAGE_KEY = '__site_view_prefs_v1';
  const DEFAULTS = { page: 0.8, font: 1, gap: 1 };
  const OPTIONS = {
    page: [
      { id: 'sm', label: '小', value: 0.7, display: '70%' },
      { id: 'md', label: '中', value: 0.8, display: '80%' },
      { id: 'lg', label: '大', value: 1, display: '100%' },
    ],
    font: [
      { id: 'sm', label: '小', value: 0.9, display: '90%' },
      { id: 'md', label: '中', value: 1, display: '100%' },
      { id: 'lg', label: '大', value: 1.15, display: '115%' },
    ],
    gap: [
      { id: 'sm', label: '小', value: 0.75, display: '0.75×' },
      { id: 'md', label: '中', value: 1, display: '1×' },
      { id: 'lg', label: '大', value: 1.5, display: '1.5×' },
    ],
  };
  const SCALE_VAR = 'var(--site-font-scale, 1)';

  let state = loadState();
  let modal = null;
  let lastFocus = null;
  let stylesheetsPatched = false;
  let observer = null;

  function optionValue(kind, value) {
    const list = OPTIONS[kind];
    const hit = list.find((o) => Math.abs(o.value - Number(value)) < 0.001);
    return hit ? hit.value : DEFAULTS[kind];
  }

  function loadState() {
    const out = { page: DEFAULTS.page, font: DEFAULTS.font, gap: DEFAULTS.gap };
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return out;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        out.page = optionValue('page', parsed.page);
        out.font = optionValue('font', parsed.font);
        out.gap = optionValue('gap', parsed.gap);
      }
    } catch { /* 隐私模式或损坏数据时使用默认值 */ }
    return out;
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* ignore */ }
  }

  function applyState(opts) {
    const root = document.documentElement;
    root.classList.add('site-view-prefs');
    root.style.setProperty('--site-page-scale', String(state.page));
    root.style.setProperty('--site-page-scale-inv', String(Number((1 / state.page).toFixed(4))));
    root.style.setProperty('--site-font-scale', String(state.font));
    root.style.setProperty('--site-gap-scale', String(state.gap));
    root.dataset.vpPage = String(state.page);
    root.dataset.vpFont = String(state.font);
    root.dataset.vpGap = String(state.gap);
    if (opts && opts.reflow) notifyReflow();
  }

  function notifyReflow() {
    const run = () => {
      try { window.dispatchEvent(new Event('resize')); } catch { /* ignore */ }
      try { document.dispatchEvent(new CustomEvent('site:moduleexpand')); } catch { /* ignore */ }
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(run));
    else setTimeout(run, 30);
  }

  function scaleStylesheets() {
    if (stylesheetsPatched) return;
    stylesheetsPatched = true;
    const walk = (rules) => {
      if (!rules) return;
      for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (rule.style && rule.style.fontSize) {
          const raw = rule.style.fontSize;
          if (raw.indexOf('--site-font-scale') === -1) {
            const m = /^(\d*\.?\d+)px$/.exec(raw.trim());
            if (m) rule.style.fontSize = `calc(${m[1]}px * ${SCALE_VAR})`;
          }
        }
        if (rule.cssRules && rule.cssRules.length) {
          try { walk(rule.cssRules); } catch { /* ignore inaccessible nested rules */ }
        }
      }
    };
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      let rules = null;
      try { rules = sheet.cssRules; } catch { continue; }
      walk(rules);
    }
  }

  function patchFontElement(el) {
    if (!el || el.nodeType !== 1) return;
    if (el === document.documentElement) return;
    const style = el.style;
    if (style && style.fontSize) {
      const cur = style.fontSize;
      if (cur.indexOf('--site-font-scale') !== -1) return;
      const m = /^(\d*\.?\d+)px$/.exec(cur.trim());
      if (m) style.fontSize = `calc(${m[1]}px * ${SCALE_VAR})`;
      return;
    }
    if (el.getAttribute && el.hasAttribute('font-size')) {
      const raw = el.getAttribute('font-size');
      if (!raw || raw.indexOf('var(') !== -1) return;
      const m = /^(\d*\.?\d+)(px)?$/.exec(raw.trim());
      if (m) style.fontSize = `calc(${m[1]}px * ${SCALE_VAR})`;
    }
  }

  function patchTree(node) {
    if (!node || node.nodeType !== 1) return;
    patchFontElement(node);
    const nodes = node.querySelectorAll ? node.querySelectorAll('*') : null;
    if (!nodes) return;
    for (let i = 0; i < nodes.length; i++) patchFontElement(nodes[i]);
  }

  function startFontObserver() {
    if (observer || typeof MutationObserver === 'undefined' || !document.body) return;
    patchTree(document.body);
    observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === 'attributes') {
          const t = m.target;
          if (t && t.style && t.style.fontSize && t.style.fontSize.indexOf('--site-font-scale') === -1) patchFontElement(t);
          continue;
        }
        const added = m.addedNodes;
        if (!added) continue;
        for (let j = 0; j < added.length; j++) {
          const n = added[j];
          if (!n || n.nodeType !== 1) continue;
          if (n.tagName === 'LINK' || n.tagName === 'STYLE') {
            stylesheetsPatched = false;
            setTimeout(scaleStylesheets, 0);
          }
          patchTree(n);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
  }

  function optionsHtml(kind) {
    return OPTIONS[kind].map((o) => (
      `<button type="button" class="vp-opt" data-vp-set="${kind}:${o.value}" aria-pressed="false"><b>${o.label}</b><span>${o.display}</span></button>`
    )).join('');
  }

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'view-prefs-modal';
    modal.id = 'siteViewPrefsPanel';
    modal.hidden = true;
    modal.innerHTML = `
      <div class="vp-mask" data-vp-close="1"></div>
      <div class="vp-dialog" role="dialog" aria-modal="true" aria-labelledby="viewPrefsTitle">
        <div class="vp-head">
          <div class="vp-head-main">
            <div class="vp-eyebrow">VIEW PREFERENCES · 显示偏好</div>
            <h2 class="vp-title" id="viewPrefsTitle"><span class="vp-title-aa" aria-hidden="true">Aa</span> 页面显示</h2>
          </div>
          <button type="button" class="vp-close" data-vp-close="1" aria-label="关闭显示设置">✕</button>
        </div>
        <div class="vp-body">
          <div class="vp-row">
            <div class="vp-row-head"><span class="vp-label">页面缩放</span><span class="vp-val" data-vp-val="page"></span></div>
            <div class="vp-seg" role="group" aria-label="页面缩放">${optionsHtml('page')}</div>
          </div>
          <div class="vp-row">
            <div class="vp-row-head"><span class="vp-label">字体大小</span><span class="vp-val" data-vp-val="font"></span></div>
            <div class="vp-seg" role="group" aria-label="字体大小">${optionsHtml('font')}</div>
          </div>
          <div class="vp-row">
            <div class="vp-row-head"><span class="vp-label">模块间隔</span><span class="vp-val" data-vp-val="gap"></span></div>
            <div class="vp-seg" role="group" aria-label="模块间隔">${optionsHtml('gap')}</div>
          </div>
        </div>
        <div class="vp-foot">
          <span class="vp-hint">默认页面按 80% 缩放；设置仅保存在本机浏览器。</span>
          <button type="button" class="vp-reset" data-vp-reset="1">恢复默认</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
      if (e.target && e.target.closest && e.target.closest('[data-vp-close]')) close();
    });
    return modal;
  }

  function syncUi() {
    if (!modal) return;
    for (const kind of Object.keys(OPTIONS)) {
      const cur = state[kind];
      const active = OPTIONS[kind].find((o) => Math.abs(o.value - cur) < 0.001) || OPTIONS[kind][0];
      const valEl = modal.querySelector(`[data-vp-val="${kind}"]`);
      if (valEl) valEl.textContent = active.display;
      modal.querySelectorAll(`[data-vp-set^="${kind}:"]`).forEach((btn) => {
        const value = Number(btn.getAttribute('data-vp-set').split(':')[1]);
        const on = Math.abs(value - cur) < 0.001;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  function open() {
    ensureModal();
    lastFocus = document.activeElement;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    syncUi();
    document.body.classList.add('site-view-prefs-open');
    requestAnimationFrame(() => {
      const btn = modal.querySelector('.vp-opt.is-active') || modal.querySelector('.vp-close');
      if (btn) btn.focus();
    });
  }

  function close() {
    if (!modal || modal.hidden) return;
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('site-view-prefs-open');
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus(); } catch { /* ignore */ }
    }
    lastFocus = null;
  }

  function setPref(kind, value) {
    if (!OPTIONS[kind]) return;
    state[kind] = optionValue(kind, value);
    saveState();
    applyState({ reflow: true });
    syncUi();
  }

  function reset() {
    state = { page: DEFAULTS.page, font: DEFAULTS.font, gap: DEFAULTS.gap };
    saveState();
    applyState({ reflow: true });
    syncUi();
  }

  applyState();
  scaleStylesheets();

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const opener = t.closest('[data-view-prefs-open]');
    if (opener) {
      e.preventDefault();
      open();
      return;
    }
    if (!modal || modal.hidden) return;
    const setBtn = t.closest('[data-vp-set]');
    if (setBtn) {
      const parts = String(setBtn.getAttribute('data-vp-set') || '').split(':');
      setPref(parts[0], parts[1]);
      return;
    }
    if (t.closest('[data-vp-reset]')) {
      reset();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (!modal || modal.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') {
      const items = modal.querySelectorAll('button:not([disabled])');
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  function boot() {
    scaleStylesheets();
    startFontObserver();
  }

  window.SiteViewPrefs = {
    open,
    close,
    reset,
    getState: () => Object.assign({}, state),
    setPref,
    _test: { OPTIONS, DEFAULTS, STORAGE_KEY },
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
    else boot();
  }
})();
