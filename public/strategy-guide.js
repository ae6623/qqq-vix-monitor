/* 全站共享策略说明弹窗（StrategyGuide，唯一实现）：读取 /api/strategies 目录，展示定义/标准/公式/示例与所在 Tab 锚点。
 * 入口由 SiteFooter 的 [data-strategy-guide-open] 按钮触发，旧页与五风格主题页共用。 */
(function () {
  'use strict';
  if (window.__strategyGuideReady) return;
  window.__strategyGuideReady = true;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  let modal = null;
  let bodyEl = null;
  let chipsEl = null;
  let searchEl = null;
  let countEl = null;
  let footInfoEl = null;
  let emptyEl = null;
  let lastFocus = null;
  let closeTimer = null;
  let catalog = null;
  let loadingPromise = null;
  const haystacks = new Map();
  const state = { group: 'all', q: '' };

  function normalizePath(p) {
    const s = String(p || '/').replace(/\/+$/, '');
    return s || '/';
  }

  function isThemePage() {
    if (document.documentElement.hasAttribute('data-pack')) return true;
    return /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)\/?$/.test(location.pathname || '');
  }

  function findStrategy(id) {
    if (!catalog || !Array.isArray(catalog.strategies)) return null;
    return catalog.strategies.find((s) => s.id === id) || null;
  }

  function themeAnchorOf(s) {
    if (!s || !s.tab) return '';
    if (s.tab.themeAnchor) return s.tab.themeAnchor;
    const tabs = catalog && Array.isArray(catalog.tabs) ? catalog.tabs : [];
    const tab = tabs.find((t) => t.href === s.tab.href);
    return tab && tab.themeAnchors ? (tab.themeAnchors[s.tab.anchor] || '') : '';
  }

  function effectiveAnchor(s) {
    if (isThemePage() && s.tab.href === '/etf') {
      const ta = themeAnchorOf(s);
      if (ta) return ta;
    }
    return s.tab.anchor;
  }

  function targetBase(s) {
    if (isThemePage() && s.tab.href === '/etf') return normalizePath(location.pathname);
    return s.tab.href;
  }

  function buildHaystack(s) {
    const parts = [
      s.id, s.group, s.groupLabel, s.name, s.summary, s.definition,
      (s.standards || []).join(' '),
      (s.formulas || []).map((f) => `${f.name || ''} ${f.expr || ''}`).join(' '),
      s.example ? [s.example.scenario, s.example.result, s.example.inputHint].filter(Boolean).join(' ') : '',
      (s.params || []).map((p) => `${p.name || ''} ${p.desc || ''}`).join(' '),
      s.tab ? [s.tab.label, s.tab.module, s.tab.anchor, s.tab.themeAnchor].filter(Boolean).join(' ') : '',
      s.codeRef ? [s.codeRef.file, s.codeRef.core, s.codeRef.config, s.codeRef.ui, (s.codeRef.functions || []).join(' ')].filter(Boolean).join(' ') : '',
      (s.variants || []).map((v) => `${v.id || ''} ${v.name || ''} ${v.groupLabel || ''} ${(v.rules || []).join(' ')} ${v.paramsSummary || ''}`).join(' '),
    ];
    return parts.join('\n').toLowerCase();
  }

  function contractHtml(contract) {
    const c = contract || {};
    const field = (v) => `<span class="sg-field">${esc(v)}</span>`;
    const inputs = Array.isArray(c.inputFields) ? c.inputFields.map(field).join('') : '';
    const outputs = Array.isArray(c.outputFields) ? c.outputFields.map(field).join('') : '';
    const signals = Array.isArray(c.signals) ? c.signals.map(field).join('') : '';
    const note = c.note ? `<div>${esc(c.note)}</div>` : '';
    return `<details class="sg-contract">
      <summary>统一输入 / 输出契约 · ${esc(c.version || '')} · 共 ${Number(catalog && catalog.count) || 0} 个策略（点击展开字段清单）</summary>
      <div class="sg-contract-body">
        ${note}
        <div class="sg-contract-row"><b>统一输入</b>${inputs}</div>
        <div class="sg-contract-row"><b>统一输出</b>${outputs}</div>
        <div class="sg-contract-row"><b>信号枚举</b>${signals}</div>
      </div>
    </details>`;
  }

  function formulaHtml(formulas) {
    if (!Array.isArray(formulas) || !formulas.length) return '';
    const rows = formulas.map((f) => `<div class="sg-formula">
      <div class="sg-formula-name">${esc(f.name || '')}</div>
      <pre class="sg-formula-expr">${esc(f.expr || '')}</pre>
    </div>`).join('');
    return `<div class="sg-sec"><h4 class="sg-sec-title">公式</h4><div class="sg-formulas">${rows}</div></div>`;
  }

  function paramsHtml(params) {
    if (!Array.isArray(params) || !params.length) return '';
    const rows = params.map((p) => `<div class="sg-param"><span class="sg-param-name">${esc(p.name || '')}</span><span class="sg-param-desc">${esc(p.desc || '')}</span></div>`).join('');
    return `<div class="sg-sec"><h4 class="sg-sec-title">参数与输入</h4><div class="sg-params">${rows}</div></div>`;
  }

  function variantsHtml(variants) {
    if (!Array.isArray(variants) || !variants.length) return '';
    const cards = variants.map((v) => {
      const rules = Array.isArray(v.rules) && v.rules.length
        ? `<ul class="sg-variant-rules">${v.rules.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
      const meta = [v.id, v.groupLabel, v.paramsSummary].filter(Boolean).join(' · ');
      return `<div class="sg-variant">
        <div class="sg-variant-name">${esc(v.name || v.id || '')}</div>
        <div class="sg-variant-meta">${esc(meta)}</div>
        ${rules}
      </div>`;
    }).join('');
    return `<details class="sg-variants">
      <summary>策略库变体（${variants.length} 套，点击展开查看参数与规则）</summary>
      <div class="sg-variants-grid">${cards}</div>
    </details>`;
  }

  function codeHtml(ref) {
    if (!ref) return '';
    const parts = [];
    if (ref.file) parts.push(`<span><b>契约适配</b> <code>${esc(ref.file)}</code></span>`);
    if (Array.isArray(ref.functions) && ref.functions.length) parts.push(`<span><b>求值入口</b> <code>${esc(ref.functions.join(', '))}</code></span>`);
    if (ref.core) parts.push(`<span><b>核心算法</b> <code>${esc(ref.core)}</code></span>`);
    if (ref.config) parts.push(`<span><b>配置</b> <code>${esc(ref.config)}</code></span>`);
    if (ref.ui) parts.push(`<span><b>页面渲染</b> <code>${esc(ref.ui)}</code></span>`);
    if (!parts.length) return '';
    return `<div class="sg-code">${parts.join('')}</div>`;
  }

  function cardHtml(s, groupLabel) {
    const tab = s.tab || {};
    const active = effectiveAnchor(s);
    const defaultAnchor = tab.anchor || '';
    const meta = themeAnchorOf(s);
    const anchorLabel = active === defaultAnchor ? active : `${defaultAnchor}（主题页 ${active}）`;
    const example = s.example || {};
    const exRows = [];
    if (example.scenario) exRows.push(`<div class="sg-example-row"><span class="sg-example-k">场景</span><span class="sg-example-v">${esc(example.scenario)}</span></div>`);
    if (example.result) exRows.push(`<div class="sg-example-row"><span class="sg-example-k">结果</span><span class="sg-example-v">${esc(example.result)}</span></div>`);
    if (example.inputHint) exRows.push(`<div class="sg-example-row"><span class="sg-example-k">输入示例</span><span class="sg-example-v">${esc(example.inputHint)}</span></div>`);
    const standards = Array.isArray(s.standards) && s.standards.length
      ? `<ul class="sg-list">${s.standards.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    return `<article class="sg-card" id="sg-card-${esc(s.id)}" data-group="${esc(s.group || '')}" data-sg-id="${esc(s.id || '')}">
      <div class="sg-card-top">
        <span class="sg-badge">${esc(groupLabel || s.groupLabel || '')}</span>
        <code class="sg-id">${esc(s.id || '')}</code>
      </div>
      <h3>${esc(s.name || '')}</h3>
      <p class="sg-summary">${esc(s.summary || '')}</p>
      <div class="sg-tabrow">
        <span class="sg-tabrow-label">所在 Tab</span>
        <span>${esc(tab.label || '')} · ${esc(tab.module || '')}</span>
        <code class="sg-anchor-code" title="${meta ? `默认页 ${defaultAnchor}；主题页 ${meta}` : defaultAnchor}">${esc(anchorLabel)}</code>
        <button type="button" class="sg-anchor-btn" data-sg-anchor="${esc(s.id || '')}" title="打开 ${esc(targetBase(s))}${esc(active)} 并自动展开对应模块">前往该模块</button>
      </div>
      <div class="sg-sec"><h4 class="sg-sec-title">定义</h4><p class="sg-text">${esc(s.definition || '')}</p></div>
      <div class="sg-sec"><h4 class="sg-sec-title">标准</h4>${standards}</div>
      ${formulaHtml(s.formulas)}
      <div class="sg-sec"><h4 class="sg-sec-title">示例</h4><div class="sg-example">${exRows.join('')}</div></div>
      ${paramsHtml(s.params)}
      ${variantsHtml(s.variants)}
      ${codeHtml(s.codeRef)}
    </article>`;
  }

  function ensureModal() {
    if (modal) return modal;
    modal = document.createElement('div');
    modal.className = 'sg-modal';
    modal.id = 'strategyGuideModal';
    modal.hidden = true;
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'sgTitle');
    modal.innerHTML = `
      <div class="sg-mask" data-sg-close="1"></div>
      <div class="sg-dialog" role="document">
        <div class="sg-head">
          <div>
            <div class="sg-eyebrow">STRATEGY GUIDE · 统一策略契约</div>
            <h2 id="sgTitle">策略说明<span id="sgCount"></span></h2>
            <p class="sg-sub">汇总全站策略的唯一定义、判定标准、核心公式、算例与所在 Tab 模块锚点；页面读取 <code>/api/strategies</code>，审阅可直接核对 <code>codeRef</code> 或调用 <code>POST /api/strategies/evaluate</code>。</p>
          </div>
          <button class="sg-x" type="button" data-sg-close="1" aria-label="关闭策略说明">✕</button>
        </div>
        <div class="sg-toolbar">
          <div class="sg-chips" id="sgChips" role="group" aria-label="策略分组筛选"></div>
          <input class="sg-search" id="sgSearch" type="search" autocomplete="off" placeholder="搜索策略名称 / 公式 / 阈值 / Tab 锚点…" aria-label="搜索策略" />
        </div>
        <div class="sg-body" id="sgBody" aria-live="polite"><div class="sg-loading">正在读取策略说明…</div></div>
        <div class="sg-foot">
          <span id="sgFootInfo">策略说明加载中…</span>
          <button class="sg-foot-close" type="button" data-sg-close="1">关闭</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    bodyEl = modal.querySelector('#sgBody');
    chipsEl = modal.querySelector('#sgChips');
    searchEl = modal.querySelector('#sgSearch');
    countEl = modal.querySelector('#sgCount');
    footInfoEl = modal.querySelector('#sgFootInfo');

    modal.addEventListener('click', (e) => {
      if (e.target.closest('[data-sg-close]')) { close(); return; }
      const chip = e.target.closest('.sg-chip');
      if (chip) {
        state.group = chip.getAttribute('data-sg-group') || 'all';
        applyFilter();
        return;
      }
      const anchorBtn = e.target.closest('[data-sg-anchor]');
      if (anchorBtn) {
        goAnchor(anchorBtn.getAttribute('data-sg-anchor'));
        return;
      }
      const retry = e.target.closest('[data-sg-retry]');
      if (retry) {
        loadingPromise = null;
        loadCatalog();
      }
    });
    searchEl.addEventListener('input', () => {
      state.q = searchEl.value || '';
      applyFilter();
    });
    return modal;
  }

  function focusables() {
    if (!modal) return [];
    const sel = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
    return Array.from(modal.querySelectorAll(sel)).filter((el) => {
      if (el.hidden || el.closest('[hidden]')) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden';
    });
  }

  function trapTab(e) {
    const list = focusables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function open() {
    ensureModal();
    clearTimeout(closeTimer);
    lastFocus = document.activeElement && document.activeElement.focus ? document.activeElement : null;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('sg-open');
    void modal.offsetWidth;
    requestAnimationFrame(() => {
      if (!modal.hidden) modal.classList.add('is-open');
    });
    loadCatalog();
    window.setTimeout(() => {
      const x = modal && modal.querySelector('.sg-x');
      if (x && !modal.hidden) x.focus();
    }, 40);
  }

  function close(immediate) {
    if (!modal || modal.hidden) return;
    clearTimeout(closeTimer);
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('sg-open');
    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finish = () => { if (modal) modal.hidden = true; };
    if (immediate || reduced) finish();
    else closeTimer = window.setTimeout(finish, 240);
    if (lastFocus && lastFocus.isConnected && typeof lastFocus.focus === 'function') {
      try { lastFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    }
  }

  function fetchCatalog() {
    if (window.AppApi && typeof window.AppApi.getJson === 'function') {
      return window.AppApi.getJson('/api/strategies');
    }
    return fetch('/api/strategies', { cache: 'no-store' }).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    });
  }

  function renderLoading() {
    if (!bodyEl || catalog) return;
    bodyEl.innerHTML = '<div class="sg-loading">正在读取策略说明…</div>';
    if (footInfoEl) footInfoEl.textContent = '策略说明加载中…';
  }

  function renderError(err) {
    if (!bodyEl) return;
    const msg = err && err.message ? err.message : String(err || '未知错误');
    bodyEl.innerHTML = `<div class="sg-loading err">策略说明加载失败：${esc(msg)}<button class="sg-retry" type="button" data-sg-retry="1">重试</button></div>`;
    if (footInfoEl) footInfoEl.textContent = '加载失败，可点击重试';
  }

  function loadCatalog() {
    ensureModal();
    if (catalog) return Promise.resolve(catalog);
    if (loadingPromise) return loadingPromise;
    renderLoading();
    loadingPromise = fetchCatalog().then((data) => {
      if (!data || !data.ok || !Array.isArray(data.strategies)) throw new Error(data && data.error ? data.error : '接口返回格式异常');
      catalog = data;
      renderCatalog();
      return catalog;
    }).catch((err) => {
      loadingPromise = null;
      renderError(err);
      return null;
    });
    return loadingPromise;
  }

  function renderCatalog() {
    const strategies = Array.isArray(catalog.strategies) ? catalog.strategies : [];
    const groups = Array.isArray(catalog.groups) ? catalog.groups : [];
    const groupLabel = new Map(groups.map((g) => [g.id, g.label]));
    if (countEl) countEl.textContent = `${strategies.length} 个策略`;
    const chipData = [{ id: 'all', label: '全部', count: strategies.length }].concat(
      groups.map((g) => ({ id: g.id, label: g.label || g.id, count: (g.strategies || []).length }))
    );
    if (chipsEl) {
      chipsEl.innerHTML = chipData.map((c) => `<button type="button" class="sg-chip${c.id === state.group ? ' is-active' : ''}" data-sg-group="${esc(c.id)}" aria-pressed="${c.id === state.group ? 'true' : 'false'}">${esc(c.label)}<span class="sg-chip-n">${c.count}</span></button>`).join('');
    }
    if (bodyEl) {
      haystacks.clear();
      strategies.forEach((s) => haystacks.set(s.id, buildHaystack(s)));
      bodyEl.innerHTML = `${contractHtml(catalog.contract)}<div id="sgCards">${strategies.map((s) => cardHtml(s, groupLabel.get(s.group) || s.groupLabel)).join('')}</div><div class="sg-empty" id="sgEmpty" hidden>没有匹配的策略，试试换一个关键词或分组。</div>`;
      emptyEl = bodyEl.querySelector('#sgEmpty');
    }
    applyFilter();
  }

  function applyFilter() {
    if (!bodyEl) return;
    const cards = Array.from(bodyEl.querySelectorAll('.sg-card'));
    const q = state.q.trim().toLowerCase();
    let shown = 0;
    cards.forEach((card) => {
      const id = card.getAttribute('data-sg-id');
      const s = findStrategy(id);
      const groupOk = state.group === 'all' || (s && s.group === state.group);
      const hay = haystacks.get(id) || '';
      const qOk = !q || hay.includes(q);
      const show = groupOk && qOk;
      card.hidden = !show;
      if (show) {
        shown += 1;
        const vd = card.querySelector('.sg-variants');
        if (vd && q) vd.open = true;
      }
    });
    if (chipsEl) {
      chipsEl.querySelectorAll('.sg-chip').forEach((chip) => {
        const active = (chip.getAttribute('data-sg-group') || 'all') === state.group;
        chip.classList.toggle('is-active', active);
        chip.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
    }
    if (emptyEl) emptyEl.hidden = shown !== 0;
    if (footInfoEl) {
      const total = Array.isArray(catalog && catalog.strategies) ? catalog.strategies.length : 0;
      const ver = catalog && catalog.contract ? catalog.contract.version : '';
      footInfoEl.textContent = `当前显示 ${shown} / ${total} 个策略 · 契约 ${ver}`;
    }
  }

  function revealAnchor(anchor) {
    const id = String(anchor || '').replace(/^#/, '');
    if (!id) return;
    const el = document.getElementById(id);
    if (!el) return;
    const det = el.closest ? el.closest('details.etp-fold') : null;
    if (det && !det.open) {
      det.open = true;
      if (det.classList.contains('site-fold-node')) {
        document.dispatchEvent(new CustomEvent('site:foldopen', { detail: { details: det } }));
      }
    }
    try { el.scrollIntoView({ block: 'start' }); } catch (_) { /* ignore */ }
  }

  function goAnchor(strategyId) {
    const s = findStrategy(strategyId);
    if (!s || !s.tab) return;
    const anchor = effectiveAnchor(s);
    const base = targetBase(s);
    close();
    if (normalizePath(base) === normalizePath(location.pathname)) {
      if (location.hash !== anchor) location.hash = anchor;
      window.setTimeout(() => revealAnchor(anchor), 90);
      return;
    }
    const href = base + anchor;
    const next = window.SiteQuery && typeof window.SiteQuery.append === 'function'
      ? window.SiteQuery.append(href)
      : href;
    location.href = next;
  }

  document.addEventListener('click', (e) => {
    const trigger = e.target && e.target.closest ? e.target.closest('[data-strategy-guide-open]') : null;
    if (!trigger) return;
    e.preventDefault();
    open();
  });

  document.addEventListener('keydown', (e) => {
    if (!modal || modal.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key === 'Tab') trapTab(e);
  });

  window.StrategyGuide = {
    open,
    close,
    refresh() {
      catalog = null;
      loadingPromise = null;
      if (modal && !modal.hidden) loadCatalog();
    },
    getCatalog() { return catalog; },
  };
})();
