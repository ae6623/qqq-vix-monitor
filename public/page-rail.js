// 页内锚点导航共享组件：宽屏渲染左侧悬浮图标栏；窄屏隐藏图标栏，主题页沿用顶部 .tc-subnav，
// 旧页没有 .tc-subnav 时自动在正文顶部生成可换行的 .page-rail-mobile 横向锚点条。
// 用法：window.SitePageRail.mount([['今日预判', '#etfForecastModule'], ...], { label: '页面内导航' })
(function () {
  'use strict';
  if (window.SitePageRail) return;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const ICON_PATHS = [
    [/总览|综合判定|今日判定|现在|晨会|结论|策略|当前|市场脉搏/, '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M10 20v-6h4v6"/>'],
    [/预判/, '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>'],
    [/半导体|芯片|Mag7|七巨头|科技/, '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 2v3M14 2v3M10 19v3M14 19v3M2 10h3M2 14h3M19 10h3M19 14h3"/><rect x="10" y="10" width="4" height="4" rx="1"/>'],
    [/对比|全市场|品种|价差|监控/, '<path d="M4 6h16M4 12h16M4 18h16"/><rect x="4" y="4" width="6" height="4" rx="1"/><rect x="14" y="10" width="6" height="4" rx="1"/><rect x="8" y="16" width="6" height="4" rx="1"/>'],
    [/公允/, '<path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0L7 7zM17 7l-3 7a3 3 0 0 0 6 0l-3-7z"/>'],
    [/杀溢价|溢价/, '<path d="M12 3l8 3v6c0 4.5-3.2 7.8-8 9-4.8-1.2-8-4.5-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>'],
    [/走势|曲线|历史|回测|趋势|叠加|波动|宏观变化/, '<path d="M3 17l5-5 4 3 5-7 4 4"/><path d="M3 21h18"/>'],
    [/情绪|风险|状态|告警|触发|广度|诊断|拆解/, '<path d="M3 12h4l2-6 4 12 2-6h6"/>'],
    [/持仓|机构|新闻/, '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h7"/>'],
    [/流动性|美元|汇率|日元|跨境|放水|收水/, '<path d="M3 8c3-2 5 2 9 0s5 2 9 0M3 13c3-2 5 2 9 0s5 2 9 0M3 18c3-2 5 2 9 0s5 2 9 0"/>'],
    [/收益率|信贷|利差|套利|基差|降息|定价/, '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/><path d="M4 21h16"/>'],
    [/财政|买回|期限|累计|使命/, '<path d="M3 9l9-5 9 5"/><path d="M5 10v8M9 10v8M15 10v8M19 10v8"/><path d="M3 21h18"/><path d="M5 18h14"/>'],
    [/因子|规则|切换|附录/, '<path d="M4 7h10M18 7h2M4 12h2M10 12h10M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>'],
    [/仓位|映射|回补|路径|配置|资产|信号|传导|标的/, '<path d="M12 3l8 4-8 4-8-4 8-4z"/><path d="M4 12l8 4 8-4M4 17l8 4 8-4"/>'],
    [/五行|黄历|吉时|离火/, '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>'],
    [/行情|决策矩阵|矩阵/, '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'],
  ];
  const FALLBACK_ICON = '<circle cx="12" cy="12" r="4"/>';

  function iconFor(label, href) {
    const key = `${label || ''} ${href || ''}`;
    for (const [re, svg] of ICON_PATHS) {
      if (re.test(key)) return svg;
    }
    return FALLBACK_ICON;
  }

  function mount(items, opts) {
    const list = (Array.isArray(items) ? items : [])
      .map((it) => (Array.isArray(it) ? { label: it[0], href: it[1] } : it))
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
        const icon = iconFor(it.label, it.href);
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
      if (main) main.insertBefore(subNav, main.firstChild);
      else document.body.appendChild(subNav);
    }

    const railLinks = Array.from(nav.querySelectorAll('a'));
    const subLinks = Array.from(subNav.querySelectorAll('a'));
    const targets = list.map((it) => ({
      href: it.href,
      el: it.href.startsWith('#') ? document.getElementById(it.href.slice(1)) : null,
    }));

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
      let current = list[0].href;
      for (const t of targets) {
        if (!t.el) continue;
        if (t.el.getBoundingClientRect().top <= off) current = t.href;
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
