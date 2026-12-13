'use strict';

/**
 * 全站统一顶部 Tab 导航组件（单一事实来源）
 * 新增/调整 Tab 只需修改下方 TABS 数组，全站 9 个页面自动同步：
 *   1. 自动渲染所有 Tab 并根据当前 pathname 高亮 .active
 *   2. 内置 ?sharecode= 等查询参数保留 + sessionStorage 持久化 + 点击兜底
 *   3. 移动端自动将当前激活 Tab 居中滚入可视区，并维护左右渐隐滚动提示
 */
(() => {
  const APP_VERSION = 'v1.9.0 · 2026-12-14 01:27 · 81293d7';
  const actions = document.querySelector('.top-actions');
  if (actions && !document.getElementById('appVer')) {
    const ver = document.createElement('span');
    ver.id = 'appVer';
    ver.className = 'ver-pill';
    ver.title = '当前部署版本';
    ver.textContent = APP_VERSION;
    actions.insertBefore(ver, actions.firstChild);
  }

  const TABS = [
    { href: '/leading',       label: '纳指监控',   aliases: ['/leading.html'] },
    { href: '/institutional', label: '机构',       aliases: ['/institutional.html'] },
    { href: '/',              label: '波动率',     aliases: ['/vol', '/vol.html'] },
    { href: '/m5',            label: 'M5+ 策略',   aliases: ['/index.html'] },
    { href: '/liquidity',     label: '全球流动性', aliases: ['/liquidity.html'] },
    { href: '/cta',           label: 'CTA 动量',   aliases: ['/cta.html'] },
    { href: '/commodities',   label: '大宗',       aliases: ['/commodities.html'] },
    { href: '/fed',           label: '美联储',     aliases: ['/fed.html'] },
    { href: '/buybacks',      label: '美债回购',   aliases: ['/buybacks.html'] },
  ];

  const SS_KEY = '__dashboard_share_qs';
  let qs = location.search || '';
  try {
    if (qs && /[?&]sharecode=/i.test(qs)) {
      sessionStorage.setItem(SS_KEY, qs);
    } else if (!qs) {
      const saved = sessionStorage.getItem(SS_KEY);
      if (saved && /[?&]sharecode=/i.test(saved)) {
        qs = saved;
        try {
          history.replaceState(null, '', location.pathname + qs + location.hash);
        } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }

  const normPath = (p) => {
    const s = String(p || '/').replace(/\/+$/, '');
    return s || '/';
  };
  const curPath = normPath(location.pathname);

  const isActiveTab = (tab) => {
    if (normPath(tab.href) === curPath) return true;
    return Array.isArray(tab.aliases) && tab.aliases.some((a) => normPath(a) === curPath);
  };

  const nav = document.querySelector('.top-nav.ticker-nav') || document.querySelector('.top-nav');
  if (!nav) return;

  // 统一渲染全部 Tab（自带当前查询参数与 active 状态）
  nav.innerHTML = TABS.map((tab) => {
    const href = tab.href + (qs || '');
    const cls = isActiveTab(tab) ? ' class="active"' : '';
    return `<a href="${href}"${cls}>${tab.label}</a>`;
  }).join('');

  // 点击捕获阶段兜底：确保任何时候切 Tab 都带上最新查询参数
  nav.addEventListener('click', (e) => {
    const a = e.target && e.target.closest ? e.target.closest('a[href^="/"]') : null;
    if (!a) return;
    const activeQs = location.search || qs;
    if (!activeQs) return;
    const url = new URL(a.getAttribute('href'), location.origin);
    if (url.search !== activeQs) {
      url.search = activeQs;
      a.setAttribute('href', url.pathname + url.search);
    }
  }, true);

  const syncFade = () => {
    const maxScroll = nav.scrollWidth - nav.clientWidth;
    if (maxScroll <= 2) {
      nav.classList.remove('can-scroll-left', 'can-scroll-right');
      return;
    }
    nav.classList.toggle('can-scroll-left', nav.scrollLeft > 4);
    nav.classList.toggle('can-scroll-right', nav.scrollLeft < maxScroll - 4);
  };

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
