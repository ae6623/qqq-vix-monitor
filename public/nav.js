'use strict';

/**
 * 公共导航行为：
 *   1. 顶部 tab 跳转时保留当前查询参数（如 ?sharecode=），并持久化到 sessionStorage 防止意外丢失
 *   2. 移动端 9-Tab 横向滚动：自动将当前 .active tab 居中滚动至可视区，并维护左右渐隐提示
 */
(() => {
  const SS_KEY = '__dashboard_share_qs';
  let qs = location.search || '';
  try {
    if (qs && /[?&]sharecode=/i.test(qs)) {
      sessionStorage.setItem(SS_KEY, qs);
    } else if (!qs) {
      const saved = sessionStorage.getItem(SS_KEY);
      if (saved && /[?&]sharecode=/i.test(saved)) {
        qs = saved;
        // 补回地址栏，保证刷新或复制链接不丢 sharecode
        try {
          history.replaceState(null, '', location.pathname + qs + location.hash);
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }

  const applyQsToLinks = () => {
    if (!qs) return;
    document.querySelectorAll('.top-nav a[href^="/"]').forEach((a) => {
      const url = new URL(a.getAttribute('href'), location.origin);
      url.search = qs;
      a.setAttribute('href', url.pathname + url.search);
    });
  };

  applyQsToLinks();

  // 点击时兜底校验一次，防止任何动态修改或提前点击丢失查询参数
  document.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('.top-nav a[href^="/"]') : null;
    if (!a) return;
    const activeQs = location.search || qs;
    if (!activeQs) return;
    const url = new URL(a.getAttribute('href'), location.origin);
    if (url.search !== activeQs) {
      url.search = activeQs;
      a.setAttribute('href', url.pathname + url.search);
    }
  }, true);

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
