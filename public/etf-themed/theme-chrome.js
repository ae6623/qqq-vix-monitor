// 五风格主题页公共壳层：全站顶部导航 + 右上角主题切换 + 页内锚点子导航 + 公共页脚。
// 交付包自带的重复头部/侧栏/底部导航/浮动切换条由 theme-chrome.css 隐藏，DOM 保留供其脚本使用。
(function () {
  'use strict';

  if (document.getElementById('tcTopbar')) return;

  const CFG = window.SITE_CONFIG || {};
  const THEME_KEY = CFG.THEME_KEY || '__dashboard_theme';
  const THEMES = CFG.THEMES || [];
  const PACKS = CFG.PACKS || {};
  const PACK_THEME_PATHS = CFG.PACK_THEME_PATHS || {};
  const TABS = (CFG.TABS || []).map((t) => [t.href, t.label]);
  const ETF_TAB = (CFG.TABS || []).find((t) => t.href === '/etf') || {};
  const APP_VERSION = CFG.APP_VERSION || '';

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const packKey = (() => {
    const dp = document.documentElement.dataset.pack;
    if (dp && PACKS[dp]) return dp;
    const m = /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)/.exec(location.pathname);
    if (!m) return 'v1';
    const hit = Object.keys(PACKS).find((k) => PACKS[k].theme === m[1]);
    return hit || 'v1';
  })();
  const pack = PACKS[packKey];
  if (!document.documentElement.dataset.pack) document.documentElement.dataset.pack = packKey;
  document.documentElement.dataset.theme = pack.theme;

  try { localStorage.setItem(THEME_KEY, pack.theme); } catch (e) {}

  const token = (() => {
    try { return new URLSearchParams(location.search).get('token') || ''; } catch (e) { return ''; }
  })();
  const withToken = (href) => {
    if (!token || href.startsWith('#')) return href;
    const [base, hash] = href.split('#');
    return base + (base.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token) + (hash ? '#' + hash : '');
  };

  // ===== 顶部公共栏：复用旧页 SiteHeader 组件（同 DOM / 同 site-header.css） =====
  const header = document.createElement('div');
  header.className = 'tc-shell-head';
  header.id = 'tcTopbar';
  header.innerHTML = `
    <header class="topbar site-header">
      <div class="brand">
        <img class="brand-mark brand-logo" src="/logo.png" alt="落雨" width="46" height="46">
        <div>
          <h1><span class="brand-site">落雨</span><span class="brand-dot"></span>${esc(ETF_TAB.title || '纳指 ETF')} <span>${esc(ETF_TAB.titleSub || '')}</span></h1>
          <p class="brand-sub">${esc(ETF_TAB.sub || '')}</p>
        </div>
      </div>
      <div class="top-actions">
        <button class="refresh-btn" id="tcRefreshBtn" type="button" title="刷新当前主题页实时数据">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          刷新
        </button>
        <label class="theme-select-wrap" title="切换全站主题风格">
          <span class="theme-select-label" aria-hidden="true">主题</span>
          <select class="theme-select" id="tcThemeSelect" aria-label="切换全站主题风格">
            ${THEMES.map((t) => `<option value="${t.id}"${t.id === pack.theme ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
        </label>
      </div>
    </header>
    <div class="ticker site-header">
      <nav class="top-nav ticker-nav" aria-label="全站导航">
        ${TABS.map(([href, label]) => {
          const active = href === '/etf' ? ' class="active"' : '';
          const target = href === '/etf' ? (PACK_THEME_PATHS[pack.theme] || href) : href;
          return `<a${active} href="${withToken(target)}"${href === '/etf' ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
        }).join('')}
      </nav>
      <div class="tc-ticker" id="tcTicker" aria-label="纳指ETF实时行情"><span class="tc-ticker-sk">行情加载中…</span></div>
    </div>
    <nav class="tc-subnav" aria-label="页面内导航">
      ${pack.subs.map(([label, href], i) => `<a href="${href}"${i === 0 ? ' class="tc-active"' : ''}>${esc(label)}</a>`).join('')}
    </nav>
  `;
  document.body.insertBefore(header, document.body.firstChild);

  // ===== 页内锚点导航（共享组件：宽屏左侧悬浮栏，窄屏沿用顶部横向锚点） =====
  if (window.SitePageRail && pack && Array.isArray(pack.subs)) {
    window.SitePageRail.mount(pack.subs, { id: 'pageRail', label: '页面内导航' });
  }

  // ===== 全站统一「策略置顶」条（共享组件 /pin-banner.js，与旧页同口径） =====
  const pin = document.createElement('section');
  pin.id = 'globalPinBanner';
  pin.className = 'tc-pin';
  header.insertAdjacentElement('afterend', pin);
  if (window.SitePinBanner) {
    window.SitePinBanner.mount(pin, { variant: 'theme' });
  } else {
    pin.innerHTML = '<span class="pin-tag">策略置顶</span><div class="pin-text">策略数据暂不可用</div>';
  }

  // ===== 公共页脚 =====
  const footer = document.createElement('footer');
  footer.className = 'tc-footer';
  footer.id = 'tcFooter';
  footer.innerHTML = `
    <div class="tc-foot-inner">
      <span class="tc-ver">${esc(APP_VERSION)}</span>
      <span class="tc-foot-note">落雨 · 纳指 ETF 研究看板 · 当前风格：${esc(pack.name)} · 实时数据由本站缓存桥接，仅供研究，不构成投资建议</span>
    </div>
  `;
  document.body.appendChild(footer);

  // 顶栏实际高度回写 --tc-h，锚点滚动留出空间（含移动端换行）
  const syncHeaderHeight = () => {
    const h = Math.max(0, Math.round(header.getBoundingClientRect().height || 0));
    if (h > 0) document.documentElement.style.setProperty('--tc-h', h + 'px');
  };
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(syncHeaderHeight).observe(header);
  }
  window.addEventListener('resize', syncHeaderHeight, { passive: true });
  syncHeaderHeight();

  // ===== 右上角主题下拉 =====
  const sel = header.querySelector('#tcThemeSelect');
  if (sel) {
    sel.addEventListener('change', () => {
      const val = sel.value || pack.theme;
      try { localStorage.setItem(THEME_KEY, val); } catch (e) {}
      if (val === 'default') location.href = withToken('/etf?theme=default');
      else location.href = withToken('/etf/' + val);
    });
  }

  // ===== 右上角实时行情轮播（与默认主题同口径） =====
  const tickerEl = header.querySelector('#tcTicker');
  const tkFmtP = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(3));
  const tkPct = (v, d) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d == null ? 2 : d)}%`);
  const tkTone = (v) => (v == null || !Number.isFinite(Number(v)) ? '' : Number(v) > 0 ? 'up' : Number(v) < 0 ? 'down' : 'flat');
  const tkPremTxt = (e) => {
    if (e.premiumPct != null) return `溢价 ${tkPct(e.premiumPct)}`;
    if (e.navPremiumPct != null) return `净值溢价 ${tkPct(e.navPremiumPct)}（IOPV 缺失）`;
    return '溢价 —';
  };
  const renderTicker = (data) => {
    if (!tickerEl) return;
    const etfs = data && Array.isArray(data.etfs) ? data.etfs : [];
    const live = data && data.forecast && data.forecast.live;
    const parts = [];
    if (live && live.nqPrice != null) {
      parts.push(`<span><b>纳指期货</b> $${Number(live.nqPrice).toLocaleString('en-US')} <em class="${tkTone(live.nqChgPct)}">${esc(tkPct(live.nqChgPct))}</em></span>`);
    }
    for (const e of etfs) {
      parts.push(`<span><b>${esc(e.shortName || e.name || e.code)}</b> ${esc(tkFmtP(e.price))} <em class="${tkTone(e.chgPct)}">${esc(tkPct(e.chgPct))}</em> · ${esc(tkPremTxt(e))}</span>`);
    }
    if (!parts.length) {
      tickerEl.innerHTML = '<span class="tc-ticker-sk">行情暂不可用</span>';
      return;
    }
    const html = parts.join('');
    tickerEl.innerHTML = `<div class="tc-ticker-track"><div class="tc-ticker-group">${html}</div><div class="tc-ticker-group" aria-hidden="true">${html}</div></div>`;
  };
  const loadTicker = async (force) => {
    const cache = window.EtfPackCache;
    try {
      const data = cache && typeof cache.fetchApi === 'function'
        ? await cache.fetchApi({ force: !!force })
        : await fetch('/api/etf', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      renderTicker(data);
      return data;
    } catch (e) {
      if (tickerEl && !tickerEl.querySelector('.tc-ticker-track')) {
        tickerEl.innerHTML = '<span class="tc-ticker-sk">行情暂不可用</span>';
      }
      return null;
    }
  };
  window.tcRefreshTicker = loadTicker;
  if (window.EtfPackCache && typeof window.EtfPackCache.onApi === 'function') {
    window.EtfPackCache.onApi(renderTicker);
  }
  loadTicker(false);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') loadTicker(false);
  }, 60000);

  // ===== 公共刷新：驱动交付包刷新 + 实时预判模块刷新 =====
  const refreshBtn = header.querySelector('#tcRefreshBtn');
  let refreshing = false;
  const refreshAll = async () => {
    if (refreshing) return;
    refreshing = true;
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.classList.add('tc-refreshing');
      refreshBtn.textContent = '刷新中…';
    }
    try {
      const packBtn = document.getElementById('refreshBtn') || document.getElementById('btnRefresh');
      if (packBtn) {
        packBtn.click();
      } else if (typeof window.loadLiveEtfData === 'function') {
        await window.loadLiveEtfData('live');
        if (typeof window.renderAll === 'function') window.renderAll();
      }
      if (typeof window.refreshEtfForecast === 'function') {
        await window.refreshEtfForecast(true);
      }
      if (typeof window.refreshEtfPeers === 'function') {
        const shared = window.EtfPackCache && typeof window.EtfPackCache.peekApi === 'function'
          ? window.EtfPackCache.peekApi()
          : null;
        await window.refreshEtfPeers(true, shared);
      }
      await loadTicker(false);
    } catch (e) {}
    window.setTimeout(() => {
      refreshing = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('tc-refreshing');
        refreshBtn.textContent = '刷新';
      }
    }, 500);
  };
  if (refreshBtn) refreshBtn.addEventListener('click', refreshAll);
  window.tcRefreshAll = refreshAll;

  // ===== 隐藏交付包旧静态「昨日复盘 (12-16)」入口 =====
  // 每日复盘统一由公共模块 #etfForecastModule 的实时复盘卡呈现（数据来自 /api/etf.review）
  const hideLegacyReview = () => {
    const selectors = [
      '#forecastViewTabs button[data-tab="review"]',
      '#dockTabs .tab-btn[data-pane="review"]',
      '#matMode button[data-m="review"]',
      '#v4ForecastSeg button[data-m="review"]',
    ];
    selectors.forEach((sel) => {
      document.querySelectorAll(sel).forEach((el) => { el.style.display = 'none'; });
    });
    const wrap = document.getElementById('forecastReviewWrap');
    if (wrap) wrap.style.display = 'none';
  };
  hideLegacyReview();
  window.addEventListener('load', hideLegacyReview);
})();
