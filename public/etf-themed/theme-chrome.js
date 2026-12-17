// 五风格主题页公共壳层：全站顶部导航 + 右上角主题切换 + 页内锚点子导航 + 公共页脚。
// 交付包自带的重复头部/侧栏/底部导航/浮动切换条由 theme-chrome.css 隐藏，DOM 保留供其脚本使用。
(function () {
  'use strict';

  if (document.getElementById('tcTopbar')) return;

  const THEME_KEY = '__dashboard_theme';
  const THEMES = [
    { id: 'default', name: '默认暗色' },
    { id: 'editorial', name: 'V1 研究年鉴' },
    { id: 'terminal', name: 'V2 精密终端' },
    { id: 'briefing', name: 'V3 私财简报' },
    { id: 'tqqq', name: 'V4 TQQQ 十年' },
    { id: 'cyberhud', name: 'V5 赛博 HUD' },
  ];
  const PACKS = {
    v1: {
      theme: 'editorial',
      name: 'V1 研究年鉴',
      subs: [
        ['综合判定', '#sec-verdict'],
        ['三标的溢价', '#sec-watchlist'],
        ['今日预判', '#etfForecastModule'],
        ['全市场对比', '#etfPeersModule'],
        ['5 日杀溢价', '#sec-kill5d'],
        ['公允价值', '#sec-fairvalue'],
        ['历史走势', '#sec-charts'],
        ['因子与切换', '#sec-research'],
      ],
    },
    v2: {
      theme: 'terminal',
      name: 'V2 精密终端',
      subs: [
        ['今日预判', '#etfForecastModule'],
        ['全市场对比', '#etfPeersModule'],
        ['行情总览', '#watchlistBlock'],
        ['单标的诊断', '#inspectorSection'],
        ['曲线与回测', '#dockSection'],
      ],
    },
    v3: {
      theme: 'briefing',
      name: 'V3 私财简报',
      subs: [
        ['今日预判', '#etfForecastModule'],
        ['全市场对比', '#etfPeersModule'],
        ['晨会结论', '#lead'],
        ['决策矩阵', '#matrix'],
        ['深度拆解', '#deep'],
        ['历史曲线', '#charts'],
        ['因子附录', '#appendix'],
      ],
    },
    v4: {
      theme: 'tqqq',
      name: 'V4 TQQQ 十年',
      subs: [
        ['现在', '#sec-now'],
        ['今日预判', '#etfForecastModule'],
        ['全市场对比', '#etfPeersModule'],
        ['杀溢价评估', '#sec-deep'],
        ['历史曲线', '#sec-charts'],
        ['规则与因子', '#sec-rules'],
      ],
    },
    v5: {
      theme: 'cyberhud',
      name: 'V5 赛博 HUD',
      subs: [
        ['策略总览', '#sec-hud'],
        ['今日预判', '#etfForecastModule'],
        ['全市场对比', '#etfPeersModule'],
        ['综合判定', '#sec-verdict'],
        ['杀溢价', '#sec-kill5d'],
        ['公允价值', '#sec-fairvalue'],
        ['历史曲线', '#sec-charts'],
        ['因子切换', '#sec-research'],
      ],
    },
  };
  const TABS = [
    ['/etf', '纳指ETF'],
    ['/leading', '纳指监控'],
    ['/institutional', '机构'],
    ['/', '波动率'],
    ['/m5', 'M5+ 策略'],
    ['/liquidity', '全球流动性'],
    ['/cta', 'CTA 动量'],
    ['/commodities', '大宗'],
    ['/fed', '美联储'],
    ['/buybacks', '美债回购'],
    ['/lihuo', '九紫离火'],
  ];
  const APP_VERSION = 'v1.2.0 · 2026-12-15 · Release 1.2.0（全站 11 模块）';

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

  try { localStorage.setItem(THEME_KEY, pack.theme); } catch (e) {}

  const token = (() => {
    try { return new URLSearchParams(location.search).get('token') || ''; } catch (e) { return ''; }
  })();
  const withToken = (href) => {
    if (!token || href.startsWith('#')) return href;
    const [base, hash] = href.split('#');
    return base + (base.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token) + (hash ? '#' + hash : '');
  };

  // ===== 顶部公共栏 =====
  const header = document.createElement('header');
  header.className = 'tc-topbar';
  header.id = 'tcTopbar';
  header.innerHTML = `
    <div class="tc-inner">
      <a class="tc-brand" href="${withToken('/')}" title="落雨看板首页">
        <img src="/logo.png" alt="落雨" width="24" height="24">
        <span>落雨</span>
        <em class="tc-brand-em">纳指 ETF · ${esc(pack.name)}</em>
      </a>
      <nav class="tc-nav" aria-label="全站导航">
        ${TABS.map(([href, label]) => {
          const active = href === '/etf' ? ' tc-active' : '';
          return `<a class="${active.trim()}" href="${withToken(href)}"${href === '/etf' ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
        }).join('')}
      </nav>
      <div class="tc-actions">
        <button type="button" class="tc-btn" id="tcRefreshBtn" title="刷新当前主题页实时数据">刷新</button>
        <label class="tc-theme-wrap" title="切换全站主题风格">
          <span>主题</span>
          <select class="tc-theme-select" id="tcThemeSelect" aria-label="切换全站主题风格">
            ${THEMES.map((t) => `<option value="${t.id}"${t.id === pack.theme ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
        </label>
      </div>
    </div>
    <nav class="tc-subnav" aria-label="页面内导航">
      ${pack.subs.map(([label, href], i) => `<a href="${href}"${i === 0 ? ' class="tc-active"' : ''}>${esc(label)}</a>`).join('')}
    </nav>
  `;
  document.body.insertBefore(header, document.body.firstChild);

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
      const val = sel.value || 'default';
      try { localStorage.setItem(THEME_KEY, val); } catch (e) {}
      if (val === 'default') location.href = withToken('/etf?theme=default');
      else location.href = withToken('/etf/' + val);
    });
  }

  // ===== 页内锚点导航高亮 =====
  const subnav = header.querySelector('.tc-subnav');
  if (subnav) {
    subnav.addEventListener('click', (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
      if (!a) return;
      subnav.querySelectorAll('a').forEach((x) => x.classList.toggle('tc-active', x === a));
    });
  }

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
        await window.refreshEtfPeers(true);
      }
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
})();
