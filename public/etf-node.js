// 纳指 ETF 页面统一编号节点组件（旧页 /etf 与 A 股全市场对比模块共用）。
// 样式复用 etf-peers.css 的 .etp-fold / .etp-node-fold / .etp-node-idx 等类，配色只走 --etp-* token。
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const CIRCLED = {
    1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦',
    8: '⑧', 9: '⑨', 10: '⑩', 11: '⑪', 12: '⑫', 13: '⑬',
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
    return `<span class="etp-node-idx" aria-hidden="true">${esc(idx)}</span>`
      + `<span class="${titleCls}">${esc(title)}</span>`
      + (o.pillHtml || '')
      + (o.kpiHtml || '')
      + (o.subHtml || '');
  }

  function summaryHtml(idx, title, opts) {
    const o = opts || {};
    const titleCls = o.titleClass ? `etp-node-title ${o.titleClass}` : 'etp-node-title';
    return `<span class="etp-node-idx" aria-hidden="true">${esc(idx)}</span>`
      + `<span class="${titleCls}">${esc(title)}</span>`
      + (o.pillHtml || '')
      + (o.kpiHtml || '')
      + `<span class="etp-fold-hint" aria-hidden="true"><span class="etp-fold-when-closed">${esc(o.closedHint || '已收起 · 点击展开')}</span><span class="etp-fold-when-open">${esc(o.openHint || '已展开 · 点击收起')}</span></span>`
      + `<span class="etp-fold-caret" aria-hidden="true">▾</span>`
      + (o.subHtml || '');
  }

  function headHtml(idx, title, opts) {
    return headContent(idx, title, opts);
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
        subHtml: sub ? `<span class="etp-node-sub">${esc(sub)}</span>` : '',
      });
      sum.dataset.etfNodeReady = '1';
    });
  }

  window.EtfNode = { formatIdx, summaryHtml, headHtml, mountSummaries };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountSummaries());
  else mountSummaries();
})();
