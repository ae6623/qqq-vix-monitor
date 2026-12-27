// 全站顶层模块统一编号折叠节点（10 个旧页 main.wrap + 五风格主题页配置宿主共用）。
// 动态同步：监听宿主直接子变化，统一重排 ①…，兼容已存在的顶层 details 与运行后插入的 section。
// 依赖 etf-node.js（EtfNode）与 etf-peers.css（.etp-fold/.etp-node-fold/.site-fold-node）。
(function () {
  'use strict';
  if (window.__siteModuleFoldReady) return;
  window.__siteModuleFoldReady = true;
  const EN = window.EtfNode;
  if (!EN) return;

  const clean = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  const hasCustomTitle = (sec) => !!(sec.getAttribute('data-fold-title') || '').trim();

  function titleOf(sec, index) {
    const attr = clean(sec.getAttribute('data-fold-title'));
    if (attr) return attr;
    const h2 = sec.querySelector('h2');
    if (h2 && clean(h2.textContent)) return clean(h2.textContent);
    const aria = clean(sec.getAttribute('aria-label'));
    if (aria) return aria;
    const eb = sec.querySelector('.eyebrow');
    if (eb && clean(eb.textContent)) return clean(eb.textContent).split('·')[0].trim();
    return sec.id || `模块 ${index}`;
  }

  // 单卡旧页 section 的 eyebrow+h2 已提升到节点标题，body 内隐藏重复标题块，但保留右侧控件/徽标。
  function tidyHeader(sec) {
    if (hasCustomTitle(sec)) return;
    const h2 = sec.querySelector('h2');
    if (!h2) return;
    const card = h2.closest('.card');
    if (!card || card !== sec) return;
    let header = h2;
    while (header.parentElement && header.parentElement !== sec) header = header.parentElement;
    if (!header || header === sec) return;
    if (header === h2) {
      h2.classList.add('site-fold-dup');
      return;
    }
    let titleBlock = h2;
    while (titleBlock.parentElement && titleBlock.parentElement !== header) titleBlock = titleBlock.parentElement;
    if (!titleBlock || titleBlock === header) {
      header.classList.add('site-fold-head-empty');
      return;
    }
    titleBlock.classList.add('site-fold-dup');
    const others = Array.from(header.children).filter((el) => el !== titleBlock);
    const meaningful = others.some((el) => clean(el.textContent) !== '' || !!el.querySelector('button, input, select, a, svg, canvas'));
    header.classList.add(meaningful ? 'site-fold-head-keep' : 'site-fold-head-empty');
  }

  // 主题页各风格的标题容器各异且与右侧控件同排：只隐藏重复 h2 与其装饰 kicker/序号，保留副标题与控件。
  function tidyThemeHeader(sec) {
    const h2s = sec.querySelectorAll('h2');
    if (h2s.length !== 1) return;
    const h2 = h2s[0];
    h2.classList.add('site-fold-dup');
    let prev = h2.previousElementSibling;
    while (prev && prev.matches('.eyebrow, .hc-kicker, .section-index, .kicker')) {
      prev.classList.add('site-fold-dup');
      prev = prev.previousElementSibling;
    }
  }

  function resolveHost() {
    const pack = document.documentElement.dataset.pack;
    const cfg = window.SITE_CONFIG || {};
    const packFold = pack && cfg.PACKS && cfg.PACKS[pack] && cfg.PACKS[pack].fold;
    if (packFold && packFold.host) {
      const host = document.querySelector(packFold.host);
      return host ? { host, themed: true, skip: packFold.skip || [] } : null;
    }
    const main = document.querySelector('main.wrap');
    return main ? { host: main, themed: false, skip: [] } : null;
  }

  // 宿主直接子模块：尚未包装的 section + 已有顶层模块 details（旧页静态节点或跨同步保留的包装）。
  function collectModules(host, themed, skip) {
    const out = [];
    Array.from(host.children).forEach((el) => {
      if (el.closest('.site-fold-body')) return;
      if (el.tagName === 'SECTION') {
        if (themed && skip.includes(el.id)) return;
        if (el.id === 'globalGlossary' || el.classList.contains('global-glossary')) return;
        if (el.hasAttribute('data-no-fold')) return;
        out.push(el);
      } else if (el.tagName === 'DETAILS' && el.classList.contains('etp-fold') && el.classList.contains('etp-node-fold')) {
        if (el.hasAttribute('data-no-fold')) return;
        out.push(el);
      }
    });
    return out;
  }

  function applySummary(det, badge, title, sub, opts) {
    const o = opts || {};
    const sig = [badge, title, sub, o.titleClass || '', o.closedHint || '', o.openHint || ''].join('\u0001');
    if (det.dataset.siteSummarySig === sig) return;
    let sum = det.querySelector(':scope > summary');
    if (!sum) {
      sum = document.createElement('summary');
      sum.className = 'etp-fold-summary';
      det.insertBefore(sum, det.firstChild);
    }
    sum.innerHTML = EN.summaryHtml(badge, title, {
      titleClass: o.titleClass || '',
      closedHint: o.closedHint || undefined,
      openHint: o.openHint || undefined,
      sub: sub || '',
      pillHtml: o.pillHtml || '',
    });
    sum.dataset.etfNodeReady = '1';
    det.dataset.siteSummarySig = sig;
  }

  function syncPeersPrefix(rootEl, badge) {
    const peers = rootEl && rootEl.id === 'etfPeersModule'
      ? rootEl
      : (rootEl && rootEl.querySelector ? rootEl.querySelector('#etfPeersModule') : null);
    if (!peers) return;
    const cur = (peers.dataset && peers.dataset.nodePrefix) || '';
    if (cur === badge) return;
    if (typeof window.setEtfPeersPrefix === 'function') {
      try {
        window.setEtfPeersPrefix(badge);
        if (((peers.dataset && peers.dataset.nodePrefix) || '') === badge) return;
      } catch (_) { /* 回退直接写 dataset */ }
    }
    peers.dataset.nodePrefix = badge;
  }

  function wrapSection(sec, badge, index, themed) {
    const title = titleOf(sec, index);
    const sub = clean(sec.getAttribute('data-fold-sub'));
    if (themed) tidyThemeHeader(sec);
    else tidyHeader(sec);
    const det = document.createElement('details');
    det.className = 'etp-fold etp-node-fold site-fold-node';
    if (sec.id) det.dataset.siteFold = sec.id;
    if (sec.hasAttribute('data-fold-managed-children')) det.setAttribute('data-fold-managed-children', '');
    det.dataset.siteIndex = badge;
    const sum = document.createElement('summary');
    sum.className = 'etp-fold-summary';
    sum.innerHTML = EN.summaryHtml(badge, title, { sub });
    sum.dataset.etfNodeReady = '1';
    const body = document.createElement('div');
    body.className = 'etp-fold-body site-fold-body';
    sec.classList.add('site-fold-inner');
    sec.parentNode.insertBefore(det, sec);
    body.appendChild(sec);
    det.appendChild(sum);
    det.appendChild(body);
    det.dataset.siteSummarySig = [badge, title, sub, '', '', ''].join('\u0001');
    return det;
  }

  let observer = null;
  let queued = false;
  let syncing = false;

  function queueSync() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(() => {
      queued = false;
      sync();
    });
  }

  function moduleIdOf(el) {
    if (!el) return '';
    if (el.dataset && el.dataset.siteFold) return el.dataset.siteFold;
    if (el.tagName === 'DETAILS' && el.classList.contains('site-fold-node')) {
      const sec = el.querySelector(':scope > .site-fold-body > section.site-fold-inner');
      if (sec && sec.id) return sec.id;
    }
    return el.id || '';
  }

  /** 按服务端 DB 缓存的模块定义顺序重排宿主内顶层模块（兼容折叠模块与 data-no-fold 模块） */
  function applyModuleOrder(host) {
    const cfg = window.SITE_CONFIG;
    if (!cfg || typeof cfg.getTabLayout !== 'function') return new Map();
    const tabLayout = cfg.getTabLayout(location.pathname);
    const defs = (tabLayout && Array.isArray(tabLayout.modules)) ? tabLayout.modules : [];
    const metaById = new Map();
    if (!defs.length) return metaById;

    defs.forEach((m, i) => {
      const order = Number.isFinite(Number(m.index)) ? Number(m.index) : (i + 1);
      const entry = { order, moduleName: m.moduleName || '', customized: !!(window.__SITE_LAYOUT__ && window.__SITE_LAYOUT__.customized) };
      if (m.moduleId) metaById.set(m.moduleId, entry);
      if (Array.isArray(m.aliases)) {
        m.aliases.forEach((a) => { if (a) metaById.set(a, entry); });
      }
    });

    const directChildren = Array.from(host.children);
    const sortable = [];
    directChildren.forEach((el, domIdx) => {
      const id = moduleIdOf(el);
      if (!id || !metaById.has(id)) return;
      sortable.push({ el, domIdx, order: metaById.get(id).order });
    });
    if (sortable.length < 2) return metaById;

    const sorted = sortable.slice().sort((a, b) => (a.order - b.order) || (a.domIdx - b.domIdx));
    const changed = sorted.some((item, i) => item.el !== sortable[i].el);
    if (!changed) return metaById;

    // 锚定到首个可排序元素之前，按新顺序逐一重插，不打乱非模块固定头部/页脚元素
    const anchor = sortable[0].el.nextSibling;
    const refParent = host;
    const firstNonSortAfter = (() => {
      const lastDomIdx = sortable[sortable.length - 1].domIdx;
      return directChildren[lastDomIdx + 1] || null;
    })();
    sorted.forEach((item) => {
      refParent.insertBefore(item.el, firstNonSortAfter);
    });
    void anchor;
    return metaById;
  }

  function sync() {
    if (syncing) return;
    const resolved = resolveHost();
    if (!resolved) return;
    const { host, themed, skip } = resolved;
    syncing = true;
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    try {
      const layoutMeta = applyModuleOrder(host);
      const modules = collectModules(host, themed, skip);
      if (!modules.length) return;
      let firstDet = null;
      let firstEver = document.documentElement.dataset.siteFoldReady !== '1';
      modules.forEach((el, idx) => {
        const n = idx + 1;
        const badge = EN.formatIdx(String(n));
        const mid = moduleIdOf(el);
        const customMeta = mid ? layoutMeta.get(mid) : null;
        const customTitle = (customMeta && customMeta.customized && customMeta.moduleName) ? customMeta.moduleName : '';
        if (el.tagName === 'DETAILS') {
          if (el.classList.contains('site-fold-node')) {
            const sec = el.querySelector(':scope > .site-fold-body > section.site-fold-inner');
            const title = customTitle || (sec ? titleOf(sec, n) : clean(el.getAttribute('data-fold-title')) || clean(el.getAttribute('data-node-title')) || `模块 ${n}`);
            const sub = clean((sec && sec.getAttribute('data-fold-sub')) || el.getAttribute('data-node-sub') || '');
            applySummary(el, badge, title, sub, {
              titleClass: el.getAttribute('data-node-title-class') || '',
              closedHint: el.getAttribute('data-node-closed-hint') || undefined,
              openHint: el.getAttribute('data-node-open-hint') || undefined,
            });
            el.dataset.siteIndex = badge;
            if (sec && sec.id) el.dataset.siteFold = sec.id;
            if (sec && sec.hasAttribute('data-fold-managed-children')) el.setAttribute('data-fold-managed-children', '');
          } else {
            const title = customTitle || clean(el.getAttribute('data-node-title')) || clean(el.getAttribute('data-fold-title')) || clean(el.id) || `模块 ${n}`;
            const sub = clean(el.getAttribute('data-node-sub')) || clean(el.getAttribute('data-fold-sub'));
            el.dataset.nodeIdx = badge;
            applySummary(el, badge, title, sub, {
              titleClass: el.getAttribute('data-node-title-class') || '',
              closedHint: el.getAttribute('data-node-closed-hint') || undefined,
              openHint: el.getAttribute('data-node-open-hint') || undefined,
            });
          }
          syncPeersPrefix(el, badge);
          if (!firstDet) firstDet = el;
          return;
        }
        const det = wrapSection(el, badge, n, themed);
        if (customTitle) {
          const sub = clean(el.getAttribute('data-fold-sub'));
          applySummary(det, badge, customTitle, sub);
        }
        syncPeersPrefix(el, badge);
        if (!firstDet) firstDet = det;
      });
      if (firstEver) {
        document.documentElement.dataset.siteFoldReady = '1';
        if (firstDet) firstDet.open = true;
      }
      // Tab 首次打开：首个模块默认展开，并按展开联动规则自动展开第二个模块。
      if (firstEver && firstDet) {
        const kick = () => {
          if (firstDet.open && EN.expandRelated) EN.expandRelated(firstDet);
        };
        const schedule = () => window.setTimeout(kick, 80);
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
        else schedule();
      }
    } finally {
      syncing = false;
      if (typeof MutationObserver !== 'undefined' && host.isConnected) {
        observer = new MutationObserver(queueSync);
        observer.observe(host, { childList: true });
      }
    }
  }

  // 展开前同步触发页面重绘，保证动画目标高度按展开后的真实图表/布局测量。
  document.addEventListener('site:foldopen', (e) => {
    const det = e.detail && e.detail.details;
    if (!det || !det.classList || !det.classList.contains('site-fold-node')) return;
    window.dispatchEvent(new Event('resize'));
    document.dispatchEvent(new CustomEvent('site:moduleexpand', {
      detail: { id: det.dataset.siteFold || '', details: det },
    }));
  });

  function openHash() {
    const raw = (location.hash || '').replace(/^#/, '');
    if (!raw) return;
    let id = raw;
    try { id = decodeURIComponent(raw); } catch (_) { /* 保留原串 */ }
    const el = document.getElementById(id);
    const det = el && el.closest ? el.closest('details.etp-fold') : null;
    if (!det || det.open) return;
    det.open = true;
    if (det.classList.contains('site-fold-node')) {
      document.dispatchEvent(new CustomEvent('site:foldopen', { detail: { details: det } }));
    }
    window.requestAnimationFrame(() => {
      try { el.scrollIntoView({ block: 'start' }); } catch (_) { /* 忽略 */ }
    });
  }

  window.addEventListener('hashchange', openHash);
  window.addEventListener('site:layoutchange', () => { sync(); });
  window.SiteModuleFold = { sync, refresh: sync };
  sync();
  openHash();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { sync(); openHash(); }, { once: true });
  }
})();
