/* 组件库与文档页（/api）：消费 GET /api/components 同源注册表，渲染组件清单、规范、调用说明与截图示例。
 * 数据唯一来源 lib/component-library.js；本页只做展示与筛选，不复制组件元数据。 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const withQuery = (href) => {
    if (window.SiteQuery && typeof window.SiteQuery.append === 'function') return window.SiteQuery.append(href);
    return href;
  };

  const state = { q: '', cat: 'all' };
  let catalog = null;
  let index = new Map();
  let catMap = {};

  async function fetchCatalog() {
    if (window.AppApi && typeof window.AppApi.getJson === 'function') {
      return window.AppApi.getJson('/api/components');
    }
    const res = await fetch('/api/components', { cache: 'no-store' });
    if (!res.ok) throw new Error('接口返回 HTTP ' + res.status);
    return res.json();
  }

  function renderTicker() {
    const ticker = $('apiTicker');
    if (!ticker || !catalog) return;
    const items = [
      `组件 ${catalog.components.length}`,
      `分类 ${catalog.categories.length}`,
      `覆盖 ${catalog.pageCount} 页`,
      `GET ${catalog.api}`,
      catalog.version,
    ];
    ticker.innerHTML = items.map((t) => `<span class="cl-tick">${esc(t)}</span>`).join('');
  }

  function renderHero() {
    const el = $('clHero');
    if (!el || !catalog) return;
    const p = catalog.page || {};
    const home = withQuery(p.homeHref || '/etf');
    const api = catalog.api || '/api/components';
    const stats = [
      { label: '组件总数', value: catalog.components.length, sub: '个共享组件 / 模块' },
      { label: '组件分类', value: catalog.categories.length, sub: '壳层 / 基础 / 导航 / 业务 / 策略' },
      { label: '覆盖页面', value: catalog.pageCount, sub: catalog.pageBreakdown || '' },
      { label: '数据接口', value: 'JSON', sub: api },
    ];
    el.innerHTML = `<div class="cl-hero-head">
      <div class="cl-hero-copy">
        <div class="eyebrow">${esc(p.eyebrow || 'COMPONENT LIBRARY & DOCS')}</div>
        <h1 class="cl-title">${esc(p.title || '组件库与文档')}</h1>
        <p class="cl-sub">${esc(p.sub || '')}</p>
      </div>
      <div class="cl-hero-actions">
        <a class="cl-btn cl-btn-primary" id="clHomeTop" href="${esc(home)}">← ${esc(p.homeLabel || '返回首页')}</a>
        <button type="button" class="cl-btn" data-strategy-guide-open aria-haspopup="dialog" aria-controls="strategyGuideModal">策略说明</button>
        <a class="cl-btn" href="${esc(api)}" target="_blank" rel="noopener">JSON 接口</a>
      </div>
    </div>
    <div class="cl-stats">
      ${stats.map((s) => `<div class="cl-stat"><div class="cl-stat-label">${esc(s.label)}</div><div class="cl-stat-value">${esc(s.value)}</div><div class="cl-stat-sub">${esc(s.sub)}</div></div>`).join('')}
    </div>
    <div class="cl-hero-meta">
      <span>规范源文件 <code>${esc(catalog.docsSource)}</code></span>
      <span>JSON 接口 <code>${esc(api)}</code></span>
      <span>注册表版本 <code>${esc(catalog.version)}</code></span>
    </div>
    <div class="cl-hero-note">${esc(catalog.updateHint || '')}</div>`;
  }

  function cardHtml(c) {
    const cat = catMap[c.category] || {};
    const imageHtml = c.image
      ? `<a class="cl-shot" href="${esc(c.image)}" target="_blank" rel="noopener" title="查看「${esc(c.name)}」截图原图"><img src="${esc(c.image)}" alt="${esc(c.imageAlt || c.name + ' 页面截图')}" loading="lazy" decoding="async"><span class="cl-shot-badge">真实截图 · 点击放大</span></a>`
      : `<div class="cl-code-tile" aria-label="${esc(c.name)} 代码入口"><div class="cl-code-tile-head"><span class="cl-code-dot"></span><span>${esc(c.global || '共享模块')}</span></div><pre class="cl-code-tile-body">${esc((c.files || []).join('\n'))}</pre><div class="cl-code-tile-foot">配置 / 基础设施组件，无独立页面截图</div></div>`;
    const specHtml = (c.spec && c.spec.length)
      ? `<div class="cl-block"><h4>组件规范</h4><ul class="cl-list cl-spec-list">${c.spec.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>`
      : '';
    const usageHtml = (c.usage && c.usage.length)
      ? `<div class="cl-block"><h4>调用说明</h4><ul class="cl-list cl-usage-list">${c.usage.map((s) => `<li>${esc(s)}</li>`).join('')}</ul></div>`
      : '';
    const exampleHtml = c.example
      ? `<div class="cl-block"><h4>调用示例</h4><pre class="cl-example"><code>${esc(c.example)}</code></pre></div>`
      : '';
    const filesHtml = (c.files && c.files.length)
      ? `<div class="cl-meta-group"><span class="cl-meta-label">文件</span><span class="cl-file-chips">${c.files.map((f) => `<code class="cl-file-chip">${esc(f)}</code>`).join('')}</span></div>`
      : '';
    const globalHtml = c.global
      ? `<div class="cl-meta-group"><span class="cl-meta-label">全局入口</span><code class="cl-file-chip cl-global-chip">${esc(c.global)}</code></div>`
      : '';
    const pagesHtml = (c.pages && c.pages.length)
      ? `<div class="cl-pages"><span class="cl-meta-label">所在页面</span>${c.pages.map((p) => `<a class="cl-page-link" href="${esc(withQuery(p.href))}" title="跳转到 ${esc(p.label)}">${esc(p.label)}</a>`).join('')}</div>`
      : '';
    const tagsHtml = (c.tags && c.tags.length)
      ? `<span class="cl-tags">${c.tags.map((t) => `<span class="cl-tag">${esc(t)}</span>`).join('')}</span>`
      : '';
    return `<article class="cl-card" id="cl-card-${esc(c.id)}" data-cl-id="${esc(c.id)}" data-cl-cat="${esc(c.category)}">
      <div class="cl-card-top">
        <span class="cl-badge">${esc(cat.label || c.category)}</span>
        <span class="cl-card-scope">${esc(c.scope || '')}</span>
        <a class="cl-anchor" href="#cl-card-${esc(c.id)}" title="定位到该组件锚点" aria-label="定位到 ${esc(c.name)}">#</a>
      </div>
      <h3 class="cl-card-title">${esc(c.name)} <code class="cl-card-en">${esc(c.en || c.id)}</code></h3>
      ${imageHtml}
      <p class="cl-card-summary">${esc(c.summary || '')}</p>
      ${specHtml}
      ${usageHtml}
      ${exampleHtml}
      ${(filesHtml || globalHtml) ? `<div class="cl-meta">${filesHtml}${globalHtml}</div>` : ''}
      ${pagesHtml}
      <div class="cl-card-foot">
        <span class="cl-spec-ref">规范：<code>${esc(c.specRef || '')}</code></span>
        ${tagsHtml}
      </div>
    </article>`;
  }

  function renderCatalog() {
    const el = $('clCatalog');
    if (!el || !catalog) return;
    const home = withQuery((catalog.page && catalog.page.homeHref) || '/etf');
    const chips = [{ id: 'all', label: '全部', count: catalog.components.length }].concat(
      catalog.categories.map((c) => ({ id: c.id, label: c.label, count: c.count })),
    );
    el.innerHTML = `<div class="cl-cat-head">
      <div>
        <div class="eyebrow">CATALOG · 组件目录</div>
        <h2>共享组件清单 <span class="cl-count" id="clCount"></span></h2>
      </div>
      <div class="cl-search-wrap">
        <input id="clSearch" class="cl-search" type="search" placeholder="搜索组件名、标签、文件、页面、规范…" aria-label="搜索组件" autocomplete="off" spellcheck="false">
      </div>
    </div>
    <div class="cl-chips" id="clChips" role="group" aria-label="按分类筛选">${chips.map((c) => `<button type="button" class="cl-chip${c.id === state.cat ? ' active' : ''}" data-cl-cat="${esc(c.id)}" aria-pressed="${c.id === state.cat ? 'true' : 'false'}">${esc(c.label)}<span class="cl-chip-n">${esc(c.count)}</span></button>`).join('')}</div>
    <div class="cl-grid" id="clGrid">${catalog.components.map(cardHtml).join('')}</div>
    <div class="cl-empty" id="clEmpty" hidden><div class="cl-empty-title">没有匹配的组件</div><div class="cl-empty-sub">试试更换关键词，或切换到「全部」分类。</div><button type="button" class="cl-btn" data-cl-reset>清空筛选</button></div>
    <div class="cl-catalog-foot">
      <a class="cl-btn cl-btn-primary" id="clHomeBottom" href="${esc(home)}">← 返回首页</a>
      <span class="cl-foot-note">点击截图可查看原图；页面链接会自动保留当前 sharecode / token 参数。</span>
    </div>`;

    index = new Map();
    for (const c of catalog.components) {
      const cat = catMap[c.category] || {};
      const hay = [
        c.id, c.name, c.en, c.category, cat.label, c.summary, c.scope, c.global, c.specRef,
        ...(c.files || []), ...(c.tags || []), ...(c.spec || []), ...(c.usage || []), c.example || '',
        ...(c.pages || []).flatMap((p) => [p.label, p.href]),
      ].filter(Boolean).join(' ').toLowerCase();
      index.set(c.id, { card: c, hay });
    }
  }

  function renderDocs() {
    const el = $('clDocs');
    if (!el || !catalog) return;
    const home = withQuery((catalog.page && catalog.page.homeHref) || '/etf');
    const orderHtml = (catalog.loadingOrder || []).map((s) => `<li><span class="cl-step-no">${esc(s.step)}</span><div><div class="cl-step-title">${esc(s.title)}</div><div class="cl-step-detail">${esc(s.detail)}</div></div></li>`).join('');
    const rulesHtml = (catalog.rules || []).map((r) => `<li>${esc(r)}</li>`).join('');
    const maintHtml = (catalog.maintenance || []).map((s) => `<li><span class="cl-step-no">${esc(s.step)}</span><div><div class="cl-step-title">${esc(s.title)}</div><div class="cl-step-detail">${esc(s.detail)}</div></div></li>`).join('');
    el.innerHTML = `<div class="card-head">
      <div>
        <div class="eyebrow">CONVENTIONS &amp; MAINTENANCE · 组件规范与维护</div>
        <h2>资源加载顺序、架构铁律与维护流程</h2>
      </div>
    </div>
    <div class="cl-docs-grid">
      <div class="cl-docs-block">
        <h3>资源加载顺序</h3>
        <ol class="cl-steps">${orderHtml}</ol>
      </div>
      <div class="cl-docs-block">
        <h3>架构铁律</h3>
        <ol class="cl-rules">${rulesHtml}</ol>
      </div>
      <div class="cl-docs-block">
        <h3>新增 / 修改组件流程</h3>
        <ol class="cl-steps">${maintHtml}</ol>
      </div>
    </div>
    <div class="cl-docs-foot">
      <div>规范正文：<code>${esc(catalog.docsSource)}</code> · 注册表：<code>lib/component-library.js</code> · 同源接口：<code>GET ${esc(catalog.api)}</code></div>
      <a class="cl-btn cl-btn-primary" id="clHomeDocs" href="${esc(home)}">← ${esc((catalog.page && catalog.page.homeLabel) || '返回首页')}</a>
    </div>`;
  }

  function applyFilter() {
    if (!catalog) return;
    const grid = $('clGrid');
    const countEl = $('clCount');
    const emptyEl = $('clEmpty');
    if (!grid) return;
    const q = state.q.trim().toLowerCase();
    let shown = 0;
    for (const el of grid.children) {
      const item = index.get(el.getAttribute('data-cl-id'));
      if (!item) continue;
      const okCat = state.cat === 'all' || item.card.category === state.cat;
      const okQ = !q || item.hay.includes(q);
      const show = okCat && okQ;
      el.hidden = !show;
      if (show) shown++;
    }
    if (countEl) countEl.textContent = `显示 ${shown} / ${catalog.components.length} 个组件`;
    if (emptyEl) emptyEl.hidden = shown > 0;
    const chips = $('clChips');
    if (chips) {
      for (const btn of chips.querySelectorAll('.cl-chip')) {
        const active = btn.getAttribute('data-cl-cat') === state.cat;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      }
    }
  }

  function focusHash() {
    const m = /^#cl-card-(.+)$/.exec(location.hash || '');
    if (!m || !catalog) return;
    const wanted = decodeURIComponent(m[1]);
    const grid = $('clGrid');
    if (!grid) return;
    let target = null;
    for (const el of grid.children) {
      if (el.getAttribute('data-cl-id') === wanted) { target = el; break; }
    }
    if (!target) return;
    const search = $('clSearch');
    if (target.hidden || state.q || state.cat !== 'all') {
      state.q = '';
      state.cat = 'all';
      if (search) search.value = '';
      applyFilter();
    }
    target.classList.add('is-target');
    setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  function renderAll() {
    catMap = {};
    for (const c of catalog.categories || []) catMap[c.id] = c;
    const hero = $('clHero');
    const cat = $('clCatalog');
    const docs = $('clDocs');
    if (hero) hero.hidden = false;
    if (cat) cat.hidden = false;
    if (docs) docs.hidden = false;
    renderTicker();
    renderHero();
    renderCatalog();
    renderDocs();
    applyFilter();
    focusHash();
  }

  function renderError(err) {
    const msg = esc(err && err.message ? err.message : String(err || '未知错误'));
    const home = withQuery('/etf');
    const hero = $('clHero');
    if (hero) {
      hero.hidden = false;
      hero.innerHTML = `<div class="cl-error">
        <div class="cl-error-title">组件库加载失败</div>
        <div class="cl-error-sub">无法读取组件注册表接口：${msg}</div>
        <div class="cl-error-actions"><button type="button" class="cl-btn cl-btn-primary" data-cl-retry>重试</button><a class="cl-btn" href="${esc(home)}">← 返回首页</a></div>
      </div>`;
    }
    const cat = $('clCatalog');
    if (cat) { cat.hidden = true; cat.innerHTML = ''; }
    const docs = $('clDocs');
    if (docs) { docs.hidden = true; docs.innerHTML = ''; }
    const ticker = $('apiTicker');
    if (ticker) ticker.innerHTML = '<span class="cl-tick cl-tick-err">组件库加载失败</span>';
  }

  function renderLoading() {
    const hero = $('clHero');
    const cat = $('clCatalog');
    const docs = $('clDocs');
    if (hero) { hero.hidden = false; hero.innerHTML = '<div class="cl-loading">正在加载组件库…</div>'; }
    if (cat) { cat.hidden = false; cat.innerHTML = '<div class="cl-loading">正在加载组件清单…</div>'; }
    if (docs) { docs.hidden = false; docs.innerHTML = '<div class="cl-loading">正在加载组件规范…</div>'; }
  }

  async function load() {
    renderLoading();
    try {
      const data = await fetchCatalog();
      if (!data || !data.ok || !Array.isArray(data.components)) throw new Error('返回数据格式异常');
      catalog = data;
      renderAll();
    } catch (err) {
      catalog = null;
      renderError(err);
    }
  }

  function bindEvents() {
    const app = $('componentLibraryApp');
    if (!app) return;
    app.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-cl-cat]');
      if (chip) {
        state.cat = chip.getAttribute('data-cl-cat') || 'all';
        applyFilter();
        return;
      }
      if (e.target.closest('[data-cl-reset]')) {
        state.q = '';
        state.cat = 'all';
        const search = $('clSearch');
        if (search) search.value = '';
        applyFilter();
        return;
      }
      if (e.target.closest('[data-cl-retry]')) {
        load();
      }
    });
    app.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'clSearch') {
        state.q = e.target.value || '';
        applyFilter();
      }
    });
    window.addEventListener('hashchange', focusHash);
  }

  function init() {
    bindEvents();
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
