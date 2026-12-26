/* AI 指标大脑前端共享工具（public/modules/brain/brain-shared.js）
 * 供 brain-{chains,cio,report,alerts}.js 与 indicator-brain.js 统一复用。
 */
(function () {
  'use strict';

  const escHtml = (s) => (window.App && window.App.dom ? window.App.dom.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;'));

  function withShare(href) {
    if (!href) return '#';
    if (window.SiteQuery && typeof window.SiteQuery.append === 'function') {
      return window.SiteQuery.append(href);
    }
    return href;
  }

  function statusLabel(st) {
    if (st === 'hit') return '警戒/触发';
    if (st === 'warn') return '临界观察';
    if (st === 'missing') return '数据欠缺';
    return '正常安全';
  }

  function fmtSignedPct(v) {
    if (v === null || v === undefined || !Number.isFinite(Number(v))) return '--';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
  }

  function jumpToLineageAsset(assetId) {
    if (!assetId) return;
    const sec = document.getElementById('facLineageSection');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      const node = document.querySelector(`#facLineageBody [data-dlg-node="${assetId}"]`);
      if (node) node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    }, 350);
  }

  window.BrainShared = {
    escHtml,
    withShare,
    statusLabel,
    fmtSignedPct,
    jumpToLineageAsset,
  };
})();
