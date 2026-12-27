// 五风格主题页公共壳层：全站顶部导航 + 右上角主题切换 + 页内锚点子导航 + 公共页脚。
// 交付包自带的重复头部/侧栏/底部导航/浮动切换条由 theme-chrome.css 隐藏，DOM 保留供其脚本使用。
(function () {
  'use strict';

  if (document.getElementById('tcTopbar')) return;

  const CFG = window.SITE_CONFIG || {};
  const THEME_KEY = CFG.THEME_KEY || '__dashboard_theme';
  const PACKS = CFG.PACKS || {};
  const PACK_THEME_PATHS = CFG.PACK_THEME_PATHS || {};
  const TABS = (CFG.TABS || []).map((t) => [t.href, t.label]);
  const ETF_TAB = (CFG.TABS || []).find((t) => t.href === '/etf') || {};

  const { esc } = window.AppDom;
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
  const withQuery = (href) => {
    if (window.SiteQuery && typeof window.SiteQuery.append === 'function') return window.SiteQuery.append(href);
    if (!token || href.startsWith('#')) return href;
    const [base, hash] = href.split('#');
    return base + (base.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token) + (hash ? '#' + hash : '');
  };

  // ===== 顶部公共栏：复用共享 SiteHeader 组件（同 DOM / 同 site-header.css） =====
  const header = document.createElement('div');
  header.className = 'tc-shell-head';
  header.id = 'tcTopbar';
  const topbarInner = window.SiteHeader
    ? window.SiteHeader.topbarHtml({
      title: ETF_TAB.title || '纳指 ETF',
      titleSub: ETF_TAB.titleSub || '',
      sub: ETF_TAB.sub || '',
      themeSelected: pack.theme,
      showLive: true,
      hasQqq: true,
      showSettings: true,
      livePillId: 'tcLivePill',
      liveTextId: 'tcLiveText',
      asofId: 'tcAsof',
      qqqId: 'tcQqqToggle',
      settingsId: 'tcCfgBtn',
      refreshId: 'tcRefreshBtn',
      refreshTitle: '刷新当前主题页实时数据',
      themeSelectId: 'tcThemeSelect',
      themeTitle: '切换全站主题风格',
    })
    : '';
  header.innerHTML = `
    <header class="topbar site-header">
      ${topbarInner}
    </header>
    <div class="ticker site-header">
      <nav class="top-nav ticker-nav" aria-label="全站导航">
        ${TABS.map(([href, label]) => {
          const active = href === '/etf' ? ' class="active"' : '';
          const target = href === '/etf' ? (PACK_THEME_PATHS[pack.theme] || href) : href;
          return `<a${active} href="${withQuery(target)}"${href === '/etf' ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
        }).join('')}
      </nav>
      <div class="tc-ticker" id="tcTicker" aria-label="纳指ETF实时行情"><span class="tc-ticker-sk">行情加载中…</span></div>
    </div>
    <nav class="tc-subnav" aria-label="页面内导航">
      ${pack.subs.map(([label, href], i) => `<a href="${href}"${i === 0 ? ' class="tc-active"' : ''}>${esc(label)}</a>`).join('')}
    </nav>
  `;
  document.body.insertBefore(header, document.body.firstChild);
  if (window.SiteQuery && typeof window.SiteQuery.apply === 'function') window.SiteQuery.apply(header);
  const renderThemeNavTabs = () => {
    const navEl = header.querySelector('.top-nav.ticker-nav');
    if (!navEl) return;
    const tabs = (window.SITE_CONFIG && window.SITE_CONFIG.TABS) || [];
    navEl.innerHTML = tabs.map((t) => {
      const active = t.href === '/etf' ? ' class="active"' : '';
      const target = t.href === '/etf' ? (PACK_THEME_PATHS[pack.theme] || t.href) : t.href;
      return `<a${active} href="${withQuery(target)}"${t.href === '/etf' ? ' aria-current="page"' : ''}>${esc(t.label)}</a>`;
    }).join('');
  };
  window.addEventListener('site:layoutchange', renderThemeNavTabs);

  // ===== 共享设置面板（SiteSettings：与旧页同一 #cfgModal 实现） =====
  if (window.SiteSettings) {
    window.SiteSettings.mount(header.querySelector('#tcCfgBtn'));
    window.SiteSettings.runAfterConfigLoad({ refreshId: 'tcRefreshBtn', cfgId: 'tcCfgBtn' });
  }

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

  // ===== 公共页脚（共享组件 SiteFooter，与旧页同一实现） =====
  if (window.SiteFooter) window.SiteFooter.mount();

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
      if (val === 'default') location.href = withQuery('/etf?theme=default');
      else location.href = withQuery('/etf/' + val);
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
  const setLiveState = (data) => {
    const pill = header.querySelector('#tcLivePill');
    const txt = header.querySelector('#tcLiveText');
    const asof = header.querySelector('#tcAsof');
    if (!pill || !txt) return;
    const stale = !!(data && data.stale);
    pill.classList.toggle('stale', stale);
    txt.textContent = stale ? '缓存回退' : 'LIVE · 15 分钟更新';
    if (asof && data && data.updatedAt) {
      const d = new Date(data.updatedAt);
      if (!isNaN(d.getTime())) asof.textContent = (window.SiteHeader && window.SiteHeader.formatAsof) ? window.SiteHeader.formatAsof(d) : asof.textContent;
    }
  };
  const renderTicker = (data) => {
    setLiveState(data);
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
      const pill = header.querySelector('#tcLivePill');
      const txt = header.querySelector('#tcLiveText');
      if (pill && txt && txt.textContent === '连接中') {
        pill.classList.add('stale');
        txt.textContent = '连接失败';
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

  if (window.App && window.App.bus) {
    window.App.bus.on('theme:changed', () => {
      try { if (typeof window.repaintEtfPeers === 'function') window.repaintEtfPeers(); } catch { /* ignore */ }
    });
  }

  // ===== 公共刷新：驱动交付包刷新 + 实时预判模块刷新 =====
  const refreshBtn = header.querySelector('#tcRefreshBtn');
  const refreshLabel = refreshBtn ? refreshBtn.querySelector('.refresh-label') : null;
  const setRefreshLabel = (txt) => {
    if (refreshLabel) refreshLabel.textContent = txt;
    else if (refreshBtn) refreshBtn.textContent = txt;
  };
  let refreshing = false;
  const refreshAll = async () => {
    if (refreshing) return;
    refreshing = true;
    if (window.App && window.App.bus) window.App.bus.emit('app:refresh', { force: true, source: 'theme-chrome' });
    if (refreshBtn) {
      refreshBtn.disabled = true;
      refreshBtn.classList.add('tc-refreshing');
      setRefreshLabel('刷新中…');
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
      if (window.SiteQqqTop3Strategy && typeof window.SiteQqqTop3Strategy.refresh === 'function') {
        await window.SiteQqqTop3Strategy.refresh(true);
      }
      if (typeof window.refreshEtfPeers === 'function') {
        const shared = window.EtfPackCache && typeof window.EtfPackCache.peekApi === 'function'
          ? window.EtfPackCache.peekApi()
          : null;
        await window.refreshEtfPeers(true, shared);
      }
      await loadTicker(false);
      if (window.App && window.App.bus) window.App.bus.emit('data:updated', { source: 'theme-chrome' });
    } catch (e) {}
    window.setTimeout(() => {
      refreshing = false;
      if (refreshBtn) {
        refreshBtn.disabled = false;
        refreshBtn.classList.remove('tc-refreshing');
        setRefreshLabel('刷新');
      }
    }, 500);
  };
  if (refreshBtn) refreshBtn.addEventListener('click', refreshAll);
  window.tcRefreshAll = refreshAll;

  // ===== QQQ 叠加开关：统一顶部开关驱动各主题图表 =====
  const qqqBtn = header.querySelector('#tcQqqToggle');
  const syncQqqBtn = (on) => { if (qqqBtn) qqqBtn.setAttribute('aria-pressed', on ? 'true' : 'false'); };
  let legacyQqqVisible = true;
  if (packKey === 'v3' || packKey === 'v4') {
    const sc = window.SiteChart;
    if (sc && typeof sc.line === 'function' && !sc.__tcQqqPatched) {
      const origLine = sc.line;
      sc.line = function (box, opts) {
        if (!legacyQqqVisible && opts && Array.isArray(opts.seriesList)) {
          const seriesList = opts.seriesList.filter((it) => !it || it.key !== 'QQQ');
          opts = Object.assign({}, opts, { seriesList });
        }
        return origLine.call(this, box, opts);
      };
      sc.__tcQqqPatched = true;
    }
    const legendIds = packKey === 'v3' ? ['chartLegend'] : ['v4ChartLegend'];
    const hideLegendQqq = () => {
      legendIds.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.querySelectorAll('span').forEach((sp) => {
          if (/QQQ/.test(sp.textContent || '')) sp.style.display = legacyQqqVisible ? '' : 'none';
        });
      });
    };
    legendIds.forEach((id) => {
      const el = document.getElementById(id);
      if (el && typeof MutationObserver === 'function') {
        new MutationObserver(hideLegendQqq).observe(el, { childList: true, subtree: true });
      }
    });
    window.__tcToggleLegacyQqq = () => {
      legacyQqqVisible = !legacyQqqVisible;
      syncQqqBtn(legacyQqqVisible);
      const activeBtn = document.querySelector(packKey === 'v3' ? '#cType button.active' : '#v4ChartType button.active');
      if (activeBtn) activeBtn.click();
      hideLegendQqq();
      return legacyQqqVisible;
    };
  }
  const togglePackQqq = () => {
    if (packKey === 'v2') {
      const el = document.getElementById('qqqToggleBtn');
      if (el) { el.click(); syncQqqBtn(/开/.test(el.textContent || '')); }
      return;
    }
    if (packKey === 'v5') {
      const el = document.getElementById('qqqBtn');
      if (el) { el.click(); syncQqqBtn(/开/.test(el.textContent || '')); }
      return;
    }
    if (packKey === 'v1') {
      const existing = document.getElementById('toggleQqqBtn');
      if (existing) {
        existing.click();
        const now = document.getElementById('toggleQqqBtn');
        syncQqqBtn(now ? /^隐藏/.test(now.textContent || '') : qqqBtn && qqqBtn.getAttribute('aria-pressed') !== 'true');
        return;
      }
      const tabsHost = document.getElementById('chartTypeTabs');
      const ret = tabsHost ? tabsHost.querySelector('button[data-chart="return"]') : null;
      if (!tabsHost || !ret) return;
      const active = tabsHost.querySelector('button.active');
      const wasChart = active ? active.dataset.chart : '';
      ret.click();
      const t = document.getElementById('toggleQqqBtn');
      if (t) t.click();
      const now = document.getElementById('toggleQqqBtn');
      syncQqqBtn(now ? /^隐藏/.test(now.textContent || '') : false);
      if (wasChart && wasChart !== 'return') {
        const back = tabsHost.querySelector('button[data-chart="' + wasChart + '"]');
        if (back) back.click();
      }
    }
  };
  if (qqqBtn) {
    qqqBtn.addEventListener('click', () => {
      if (packKey === 'v3' || packKey === 'v4') {
        if (typeof window.__tcToggleLegacyQqq === 'function') window.__tcToggleLegacyQqq();
        return;
      }
      togglePackQqq();
    });
  }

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
