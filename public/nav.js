'use strict';

/* 顶部 tab 跳转时保留当前查询参数（如 ?sharecode=），避免切换页面后丢失 */
(() => {
  const qs = location.search;
  if (!qs) return;
  document.querySelectorAll('.top-nav a[href^="/"]').forEach((a) => {
    const url = new URL(a.getAttribute('href'), location.origin);
    url.search = qs;
    a.setAttribute('href', url.pathname + url.search);
  });
})();
