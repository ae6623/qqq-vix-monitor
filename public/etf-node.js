// 全站统一编号折叠节点组件（纳指 ETF 旧页 / 主题页 / 其他页面 Tab 共用）。
// 样式复用 etf-peers.css 的 .etp-fold / .etp-node-fold / .etp-node-idx 等类，配色只走 --etp-* token。
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const CIRCLED = {
    1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦',
    8: '⑧', 9: '⑨', 10: '⑩', 11: '⑪', 12: '⑫', 13: '⑬',
    14: '⑭', 15: '⑮', 16: '⑯', 17: '⑰', 18: '⑱', 19: '⑲', 20: '⑳',
  };

  // key 用数字层级表达（如 '3-1'），prefix 存在时生成 ④-3-1，否则生成 ③-1。
  function formatIdx(key, prefix) {
    const k = String(key == null ? '' : key);
    if (prefix) return `${prefix}-${k}`;
    const parts = k.split('-');
    parts[0] = CIRCLED[parts[0]] || parts[0];
    return parts.join('-');
  }

  function headContent(idx, title, opts) {
    const o = opts || {};
    const titleCls = o.titleClass ? `etp-node-title ${o.titleClass}` : 'etp-node-title';
    const subHtml = o.subHtml || (o.sub ? `<span class="etp-node-sub">${esc(o.sub)}</span>` : '');
    return `<span class="etp-node-idx" aria-hidden="true">${esc(idx)}</span>`
      + `<span class="${titleCls}">${esc(title)}</span>`
      + (o.pillHtml || '')
      + (o.kpiHtml || '')
      + subHtml;
  }

  function summaryHtml(idx, title, opts) {
    const o = opts || {};
    const titleCls = o.titleClass ? `etp-node-title ${o.titleClass}` : 'etp-node-title';
    const subHtml = o.subHtml || (o.sub ? `<span class="etp-node-sub">${esc(o.sub)}</span>` : '');
    return `<span class="etp-node-idx" aria-hidden="true">${esc(idx)}</span>`
      + `<span class="${titleCls}">${esc(title)}</span>`
      + (o.pillHtml || '')
      + (o.kpiHtml || '')
      + `<span class="etp-fold-hint" aria-hidden="true"><span class="etp-fold-when-closed">${esc(o.closedHint || '已收起 · 点击展开')}</span><span class="etp-fold-when-open">${esc(o.openHint || '已展开 · 点击收起')}</span></span>`
      + `<span class="etp-fold-caret" aria-hidden="true">▾</span>`
      + subHtml;
  }

  function headHtml(idx, title, opts) {
    return headContent(idx, title, opts);
  }

  function parentPrefix(el) {
    const outer = el && el.closest ? el.closest('details.site-fold-node') : null;
    const badge = outer ? outer.querySelector(':scope > summary .etp-node-idx') : null;
    return badge ? String(badge.textContent || '').trim() : '';
  }

  function deriveIdx(el, key) {
    return formatIdx(key, parentPrefix(el));
  }

  // 静态 HTML 节点：<details data-etf-node data-node-idx="⑤" data-node-title="…" data-node-sub="…">
  function mountSummaries(scope) {
    const root = scope || document;
    root.querySelectorAll('details[data-etf-node]').forEach((d) => {
      const sum = d.querySelector(':scope > summary');
      if (!sum || sum.dataset.etfNodeReady === '1') return;
      const sub = d.getAttribute('data-node-sub');
      sum.innerHTML = summaryHtml(d.getAttribute('data-node-idx') || '', d.getAttribute('data-node-title') || '', {
        titleClass: d.getAttribute('data-node-title-class') || '',
        closedHint: d.getAttribute('data-node-closed-hint') || undefined,
        openHint: d.getAttribute('data-node-open-hint') || undefined,
        sub: sub || '',
      });
      sum.dataset.etfNodeReady = '1';
    });
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function notifyFoldOpen(det) {
    try { det.dispatchEvent(new Event('toggle', { bubbles: true })); } catch (_) { /* 兼容旧浏览器 */ }
    document.dispatchEvent(new CustomEvent('site:foldopen', { detail: { details: det } }));
  }

  // 折叠节点的兄弟/父子层级关系：同层容器内按 DOM 顺序找下个兄弟，父节点 body 内找首个子节点。
  function foldLane(det) {
    const host = det.parentElement ? det.parentElement.closest('details.etp-fold') : null;
    if (!host) return det.closest('main') || document.body || document.documentElement;
    let cur = det;
    while (cur && cur !== host && cur.parentElement) {
      const parent = cur.parentElement;
      if (parent.querySelectorAll('details.etp-fold').length > 1) return parent;
      cur = parent;
    }
    return host || det.parentElement;
  }

  function nextSiblingFold(det) {
    const lane = foldLane(det);
    if (!lane) return null;
    const list = Array.from(lane.querySelectorAll('details.etp-fold'));
    const idx = list.indexOf(det);
    if (idx < 0) return null;
    for (let i = idx + 1; i < list.length; i++) {
      const cand = list[i];
      if (det.contains(cand)) continue;
      return cand;
    }
    return null;
  }

  function firstChildFold(det) {
    const body = det.querySelector(':scope > .etp-fold-body');
    return body ? body.querySelector('details.etp-fold') : null;
  }

  function autoOpenFold(target) {
    if (!target || target.open || target._foldAnimRunning) return;
    target._foldAnimRunning = true;
    animateFold(target, true, 620, () => {
      target._foldAnimRunning = false;
      autoOpenFirstChild(target);
    });
  }

  // 激活模块时同步激活其首个子模块；动态渲染稍后才出现的子节点也通过观察器接力展开。
  function autoOpenFirstChild(target) {
    if (!target || !target.open) return;
    if (target.hasAttribute('data-fold-managed-children')) return;
    const child = firstChildFold(target);
    if (child) {
      if (target._foldChildObserver) {
        target._foldChildObserver.disconnect();
        target._foldChildObserver = null;
      }
      autoOpenFold(child);
      return;
    }
    if (target._foldChildObserver || typeof MutationObserver === 'undefined') return;
    const body = target.querySelector(':scope > .etp-fold-body');
    if (!body) return;
    const obs = new MutationObserver(() => {
      if (!target.open) {
        obs.disconnect();
        target._foldChildObserver = null;
        return;
      }
      const c = firstChildFold(target);
      if (c) {
        obs.disconnect();
        target._foldChildObserver = null;
        autoOpenFold(c);
      }
    });
    target._foldChildObserver = obs;
    obs.observe(body, { childList: true, subtree: true });
  }

  // 用户展开一个模块后：自动展开同层下个兄弟模块，父模块同时自动展开其第一个子模块（自动展开不继续级联）。
  function autoExpandRelated(det) {
    const child = firstChildFold(det);
    const sibling = nextSiblingFold(det);
    if (child && !det.hasAttribute('data-fold-managed-children')) autoOpenFold(child);
    if (sibling && sibling !== child) autoOpenFold(sibling);
  }

  // 用户收起一个模块后：自动展开同层下个兄弟模块（不级联）。
  function autoExpandNext(det) {
    const sibling = nextSiblingFold(det);
    if (sibling) autoOpenFold(sibling);
  }

  // 所有 .etp-fold 节点的统一折叠/展开动效：基于实时高度动画 body，结束后清理内联样式恢复自适应。
  function animateFold(det, opening, duration, done, userInitiated) {
    if (!det) { if (done) done(); return; }
    if (!opening && det._foldChildObserver) {
      det._foldChildObserver.disconnect();
      det._foldChildObserver = null;
    }
    const body = det.querySelector(':scope > .etp-fold-body');
    if (!body || prefersReducedMotion() || typeof body.animate !== 'function') {
      det.open = opening;
      if (userInitiated) {
        if (opening) {
          notifyFoldOpen(det);
          autoExpandRelated(det);
          autoOpenFirstChild(det);
        } else {
          autoExpandNext(det);
        }
      } else if (opening) {
        notifyFoldOpen(det);
      }
      if (done) done();
      return;
    }
    const ms = duration == null ? 620 : duration;
    const cs = getComputedStyle(body);
    const padT = cs.paddingTop;
    const padB = cs.paddingBottom;
    let anim;
    const finish = () => {
      det.open = opening;
      body.style.overflow = '';
      body.style.height = '';
      body.style.paddingTop = '';
      body.style.paddingBottom = '';
      body.style.opacity = '';
      if (anim) anim.cancel();
      if (done) done();
      if (userInitiated) {
        if (opening) {
          autoExpandRelated(det);
          autoOpenFirstChild(det);
        } else autoExpandNext(det);
      }
    };
    if (!opening) {
      const h = body.getBoundingClientRect().height;
      body.style.overflow = 'hidden';
      anim = body.animate([
        { height: h + 'px', paddingTop: padT, paddingBottom: padB, opacity: 1 },
        { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 },
      ], { duration: ms, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
    } else {
      det.open = true;
      notifyFoldOpen(det);
      body.style.overflow = 'hidden';
      body.style.height = 'auto';
      const target = body.getBoundingClientRect().height;
      body.style.height = '0px';
      body.style.paddingTop = '0px';
      body.style.paddingBottom = '0px';
      body.style.opacity = '0';
      anim = body.animate([
        { height: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 },
        { height: target + 'px', paddingTop: padT, paddingBottom: padB, opacity: 1 },
      ], { duration: ms, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' });
    }
    anim.onfinish = finish;
    anim.oncancel = () => { if (body.style.overflow === 'hidden') finish(); };
  }

  // 文档级点击委托：所有 .etp-fold > summary 点击都走统一动效（键盘触发同样产生 click）。
  document.addEventListener('click', (e) => {
    const target = e.target;
    const summary = target && target.closest ? target.closest('summary') : null;
    if (!summary || summary.parentElement == null) return;
    const det = summary.parentElement;
    if (!det || det.tagName !== 'DETAILS' || !det.classList.contains('etp-fold')) return;
    if (e.defaultPrevented) return;
    const interactive = target.closest ? target.closest('a, button, input, select, textarea, label, [role="button"]') : null;
    if (interactive && interactive !== summary) return;
    e.preventDefault();
    if (det._foldAnimRunning) return;
    det._foldAnimRunning = true;
    animateFold(det, !det.open, 620, () => { det._foldAnimRunning = false; }, true);
  }, true);

  window.EtfNode = { formatIdx, summaryHtml, headHtml, mountSummaries, animateFold, expandRelated: autoExpandRelated, parentPrefix, deriveIdx };

  const markSiteReady = () => document.documentElement.classList.add('site-ready');
  const initNodeLayer = () => {
    mountSummaries();
    markSiteReady();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initNodeLayer, { once: true });
  else initNodeLayer();
})();
