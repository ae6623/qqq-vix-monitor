// 页内锚点导航共享组件：宽屏渲染左侧悬浮图标栏；窄屏隐藏图标栏，主题页沿用顶部 .tc-subnav，
// 旧页没有 .tc-subnav 时自动在正文顶部生成可换行的 .page-rail-mobile 横向锚点条。
// 用法：window.SitePageRail.mount([['今日预判', '#etfForecastModule', 'target'], ...], { label: '页面内导航' })
(function () {
  'use strict';
  if (window.SitePageRail) return;

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const ICONS = {
    bank: '<path d="M3 9l9-5 9 5"/><path d="M5 10v8M9 10v8M15 10v8M19 10v8"/><path d="M3 21h18"/>',
    bars: '<path d="M3 20h18"/><path d="M6 20v-7M12 20V4M18 20v-9"/>',
    bell: '<path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 6H4s2-1 2-6"/><path d="M10 19a2 2 0 0 0 4 0"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4M16 3v4M3 10h18"/>',
    chart: '<path d="M3 17l5-5 4 3 5-7 4 4"/><path d="M3 21h18"/>',
    check: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.5 2.5 5.5-6"/>',
    chip: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 2v3M14 2v3M10 19v3M14 19v3M2 10h3M2 14h3M19 10h3M19 14h3"/><rect x="10" y="10" width="4" height="4" rx="1"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    cycle: '<path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    dollar: '<path d="M12 3v18"/><path d="M16 7.5c0-1.8-1.8-3-4-3s-4 1-4 3 1.8 2.6 4 3.1 4 1.2 4 3.4-1.8 3.2-4 3.2-4-1.2-4-3"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    flask: '<path d="M9 3h6M10 3v6l-5.5 9.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/><path d="M8.5 15h7"/>',
    gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-5"/><circle cx="12" cy="18" r="1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.7 3 2.7 15 0 18M12 3c-2.7 3-2.7 15 0 18"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>',
    layers: '<path d="M12 3l8 4-8 4-8-4 8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>',
    magnifier: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h7"/>',
    percent: '<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>',
    pie: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l7.8 4.5"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    route: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H14a3 3 0 0 1 0 6h-4a3 3 0 0 0 0 6h5.5"/>',
    scales: '<path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0L7 7zM17 7l-3 7a3 3 0 0 0 6 0l-3-7z"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    sliders: '<path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
    split: '<path d="M4 12h6M10 12l6-6h4M10 12l6 6h4"/><path d="M17 3l3 3-3 3M17 15l3 3-3 3"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
    table: '<path d="M4 6h16M4 12h16M4 18h16"/><rect x="4" y="4" width="6" height="4" rx="1"/><rect x="14" y="10" width="6" height="4" rx="1"/><rect x="8" y="16" width="6" height="4" rx="1"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
    thermometer: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9v7"/>',
    trend: '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/><path d="M4 21h16"/>',
    waves: '<path d="M3 8c3-2 5 2 9 0s5 2 9 0M3 13c3-2 5 2 9 0s5 2 9 0M3 18c3-2 5 2 9 0s5 2 9 0"/>',
  };
  const FALLBACK_ICON = '<circle cx="12" cy="12" r="4"/>';

  function iconFor(it) {
    return ICONS[it.icon] || FALLBACK_ICON;
  }

  function mount(items, opts) {
    const list = (Array.isArray(items) ? items : [])
      .map((it) => (Array.isArray(it) ? { label: it[0], href: it[1], icon: it[2] } : it))
      .filter((it) => it && it.href);
    if (!list.length) return null;

    const navId = (opts && opts.id) || 'pageRail';
    const labelText = (opts && opts.label) || '页面内导航';
    let nav = document.getElementById(navId);
    if (!nav) {
      nav = document.createElement('nav');
      nav.id = navId;
      nav.className = 'page-rail';
      nav.setAttribute('aria-label', labelText);
      nav.innerHTML = list.map((it, i) => {
        const icon = iconFor(it);
        return `<a href="${esc(it.href)}"${i === 0 ? ' class="is-active" aria-current="location"' : ''} title="${esc(it.label)}" aria-label="${esc(it.label)}">` +
          `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon}</svg>` +
          `</a>`;
      }).join('');
      document.body.appendChild(nav);
    }
    document.documentElement.classList.add('has-page-rail');

    // 窄屏锚点：主题页已有 .tc-subnav；旧页没有时补一条可换行的顶部横向锚点条
    let subNav = document.querySelector('.tc-subnav');
    if (!subNav) {
      subNav = document.createElement('nav');
      subNav.className = 'page-rail-mobile';
      subNav.setAttribute('aria-label', labelText);
      subNav.innerHTML = list.map((it, i) =>
        `<a href="${esc(it.href)}"${i === 0 ? ' class="is-active"' : ''}>${esc(it.label)}</a>`
      ).join('');
      const main = document.querySelector('main.wrap') || document.querySelector('main');
      const heroBs = main && main.querySelector(':scope > .site-hero-bs, :scope > #siteHeroBS, :scope > #etfHeroBS');
      if (heroBs) heroBs.insertAdjacentElement('afterend', subNav);
      else if (main) main.insertBefore(subNav, main.firstChild);
      else document.body.appendChild(subNav);
    }

    const railLinks = Array.from(nav.querySelectorAll('a'));
    const subLinks = Array.from(subNav.querySelectorAll('a'));

    const setActive = (href) => {
      railLinks.forEach((a) => {
        const on = a.getAttribute('href') === href;
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
      subLinks.forEach((a) => {
        const on = a.getAttribute('href') === href;
        a.classList.toggle('tc-active', on);
        a.classList.toggle('is-active', on);
        if (on) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
    };

    const onNavClick = (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
      if (!a) return;
      const href = a.getAttribute('href');
      if (href) setActive(href);
    };
    nav.addEventListener('click', onNavClick);
    subNav.addEventListener('click', onNavClick);

    const headerH = () => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--tc-h');
      const n = parseFloat(raw);
      return Number.isFinite(n) ? n : 0;
    };
    const scrollSpy = () => {
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        setActive(list[list.length - 1].href);
        return;
      }
      const off = headerH() + 120;
      // 目标节点每次实时解析：今日预判/全市场对比等模块在页面脚本后段才插入 DOM
      let current = list[0].href;
      let bestTop = -Infinity;
      let found = false;
      for (const it of list) {
        const el = it.href.startsWith('#') ? document.getElementById(it.href.slice(1)) : null;
        if (!el) continue;
        const top = el.getBoundingClientRect().top;
        if (top <= off && top >= bestTop) {
          bestTop = top;
          current = it.href;
          found = true;
        }
      }
      if (!found) {
        const first = list.find((it) => !it.href.startsWith('#') || document.getElementById(it.href.slice(1)));
        if (first) current = first.href;
      }
      setActive(current);
    };
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        scrollSpy();
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    scrollSpy();
    return nav;
  }

  window.SitePageRail = { mount };
})();
