'use strict';

/**
 * 公共导航行为：
 *   1. 顶部 tab 跳转时保留当前查询参数（如 ?sharecode=），避免切换页面后丢失
 *   2. 移动端 7-Tab 横向滚动：自动将当前 .active tab 居中滚动至可视区，并维护左右渐隐提示
 */
(() => {
  const qs = location.search;
  if (qs) {
    document.querySelectorAll('.top-nav a[href^="/"]').forEach((a) => {
      const url = new URL(a.getAttribute('href'), location.origin);
      url.search = qs;
      a.setAttribute('href', url.pathname + url.search);
    });
  }

  const nav = document.querySelector('.top-nav.ticker-nav');
  if (!nav) return;

  const syncFade = () => {
    const maxScroll = nav.scrollWidth - nav.clientWidth;
    if (maxScroll <= 2) {
      nav.classList.remove('can-scroll-left', 'can-scroll-right');
      return;
    }
    nav.classList.toggle('can-scroll-left', nav.scrollLeft > 4);
    nav.classList.toggle('can-scroll-right', nav.scrollLeft < maxScroll - 4);
  };

  // 自动将当前激活的 Tab 滚进视野中央，解决手机端最右侧 Tab 不可见问题
  const active = nav.querySelector('a.active');
  if (active) {
    requestAnimationFrame(() => {
      try {
        active.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' });
      } catch {
        const targetLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
        nav.scrollLeft = Math.max(0, targetLeft);
      }
      syncFade();
    });
  } else {
    syncFade();
  }

  nav.addEventListener('scroll', syncFade, { passive: true });
  window.addEventListener('resize', syncFade, { passive: true });
})();
