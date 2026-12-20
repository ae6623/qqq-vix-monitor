// 其他页面 Tab 顶层模块统一编号折叠节点（10 个非 ETF 旧页共用）。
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
    const eb = sec.querySelector('.eyebrow');
    if (eb && clean(eb.textContent)) return clean(eb.textContent).split('·')[0].trim();
    return sec.id || `模块 ${index}`;
  }

  // 单卡 section 的 eyebrow+h2 已提升到节点标题，body 内隐藏重复标题块，但保留右侧控件/徽标。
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

  function enhance() {
    if (document.documentElement.dataset.siteFoldReady === '1') return;
    const main = document.querySelector('main.wrap');
    if (!main) return;
    const sections = Array.from(main.children).filter((el) => el.tagName === 'SECTION'
      && !el.closest('.site-fold-body')
      && el.id !== 'globalGlossary'
      && !el.classList.contains('global-glossary'));
    if (!sections.length) return;
    document.documentElement.dataset.siteFoldReady = '1';
    let firstDet = null;
    sections.forEach((sec, idx) => {
      if (sec.hasAttribute('data-no-fold')) return;
      const n = idx + 1;
      const title = titleOf(sec, n);
      const sub = clean(sec.getAttribute('data-fold-sub'));
      tidyHeader(sec);
      const det = document.createElement('details');
      det.className = 'etp-fold etp-node-fold site-fold-node';
      if (sec.id) det.dataset.siteFold = sec.id;
      const sum = document.createElement('summary');
      sum.className = 'etp-fold-summary';
      sum.innerHTML = EN.summaryHtml(EN.formatIdx(String(n)), title, { sub });
      const body = document.createElement('div');
      body.className = 'etp-fold-body site-fold-body';
      sec.classList.add('site-fold-inner');
      sec.parentNode.insertBefore(det, sec);
      body.appendChild(sec);
      det.appendChild(sum);
      det.appendChild(body);
      if (!firstDet) {
        firstDet = det;
        det.open = true;
      }
    });
    // Tab 首次打开：首个模块默认展开，并按展开联动规则自动展开第二个模块。
    if (firstDet) {
      const kick = () => {
        if (firstDet.open && EN.expandRelated) EN.expandRelated(firstDet);
      };
      const schedule = () => window.setTimeout(kick, 80);
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', schedule);
      else schedule();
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
    const det = el && el.closest ? el.closest('details.site-fold-node') : null;
    if (!det || det.open) return;
    det.open = true;
    document.dispatchEvent(new CustomEvent('site:foldopen', { detail: { details: det } }));
    window.requestAnimationFrame(() => {
      try { el.scrollIntoView({ block: 'start' }); } catch (_) { /* 忽略 */ }
    });
  }

  window.addEventListener('hashchange', openHash);
  enhance();
  openHash();
})();
