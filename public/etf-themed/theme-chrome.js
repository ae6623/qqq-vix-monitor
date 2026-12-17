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
    <div class="tc-pagebar">
      <div class="tc-page-title">纳指 ETF</div>
      <div class="tc-ticker" id="tcTicker" aria-label="纳指ETF实时行情"><span class="tc-ticker-sk">行情加载中…</span></div>
    </div>
    <nav class="tc-subnav" aria-label="页面内导航">
      ${pack.subs.map(([label, href], i) => `<a href="${href}"${i === 0 ? ' class="tc-active"' : ''}>${esc(label)}</a>`).join('')}
    </nav>
  `;
  document.body.insertBefore(header, document.body.firstChild);

  // ===== 全站统一「策略置顶」条（与旧页 nav.js 同口径，五主题都显示） =====
  const pin = document.createElement('section');
  pin.id = 'globalPinBanner';
  pin.className = 'tc-pin';
  pin.innerHTML = '<span class="tc-pin-tag">策略置顶</span><div class="tc-pin-text">正在同步最新 M5+ 策略共振公式…</div>';
  header.insertAdjacentElement('afterend', pin);
  const pinText = pin.querySelector('.tc-pin-text');
  const pinGap = 32;
  const applyPinMarquee = () => {
    if (pinText.dataset.pinRaw == null) pinText.dataset.pinRaw = pinText.innerHTML;
    const raw = pinText.dataset.pinRaw;
    const box = pinText.clientWidth;
    if (!box) return;
    const copy = pinText.querySelector(':scope > .tc-pin-track > .tc-pin-copy');
    const w = copy ? copy.offsetWidth - pinGap : pinText.scrollWidth;
    if (w > box + 1 && !copy) {
      pinText.innerHTML = `<span class="tc-pin-track"><span class="tc-pin-copy">${raw}</span><span class="tc-pin-copy" aria-hidden="true">${raw}</span></span>`;
      pinText.style.setProperty('--tc-pin-dur', `${Math.max(14, Math.round((w + pinGap) / 45))}s`);
    } else if (w <= box + 1 && copy) {
      pinText.innerHTML = raw;
      pinText.style.removeProperty('--tc-pin-dur');
    }
  };
  const mountPin = (html) => {
    pinText.dataset.pinRaw = html;
    pinText.innerHTML = html;
    pinText.style.removeProperty('--tc-pin-dur');
    applyPinMarquee();
  };
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(applyPinMarquee).observe(pinText);
  }
  window.addEventListener('resize', applyPinMarquee, { passive: true });
  const fmtPin = (v) => (v == null || !Number.isFinite(Number(v)) ? '--' : Number(v).toFixed(2));
  fetch('/api/state')
    .then((r) => (r.ok ? r.json() : null))
    .then((s) => {
      if (!s || !s.signal) { mountPin('策略数据暂不可用'); return; }
      const sig = s.signal;
      const tier = (s.tiers && s.tiers[sig.tier]) || { name: sig.tierName || '--', alloc: sig.target || '--' };
      const m = sig.momentum;
      const asOfDate = (s.asOf && s.asOf.qqq) || '--';
      const d1 = m ? `${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%` : '--';
      const d1Cls = m && m.chg1dPct >= 0 ? 'up' : 'down';
      const fngTxt = m && m.fngScore != null ? Math.round(m.fngScore) : '--';
      const vixTxt = m && m.vixRatio3m != null ? m.vixRatio3m.toFixed(3) : '--';
      const qqq = (s.market && s.market.qqq) || {};
      const qPri = qqq.adjClose != null && Number.isFinite(Number(qqq.adjClose)) ? Number(qqq.adjClose) : null;
      const maGapTxt = (v) => {
        if (qPri == null || v == null || !Number.isFinite(Number(v))) return '--';
        const diff = Number(v) - qPri;
        const pct = (diff / qPri) * 100;
        if (Math.abs(diff) < 0.005) return '持平';
        if (diff > 0) return `还差 ${diff.toFixed(2)} 点（+${pct.toFixed(1)}%）`;
        return `高出 ${Math.abs(diff).toFixed(2)} 点（${pct.toFixed(1)}%）`;
      };
      const prefix = `QQQ 现价 <span class="tc-pin-num">${fmtPin(qPri)}</span> · 200日线 <span class="tc-pin-num">${fmtPin(qqq.ma200)}</span>（${maGapTxt(qqq.ma200)}） · 250日线 <span class="tc-pin-num">${fmtPin(qqq.ma250)}</span>（${maGapTxt(qqq.ma250)}） · `;
      let formulaHtml = '';
      if (sig.tier === 4 && m) {
        formulaHtml = `<b>${asOfDate}</b> ${prefix}QQQ 反弹 <span class="tc-pin-num ${d1Cls}">${d1}</span> + CNN 极度恐慌 <span class="tc-pin-num">${fngTxt}</span> + VIX 期限正价差 <span class="tc-pin-num">${vixTxt}</span>，<b>${m.tacticalHits} 项共振</b>（<span class="tc-pin-num">${m.tacticalHits}/3</span>）→ 输出 <span class="tc-pin-tier">档位 4 · ${tier.name}（${tier.alloc}）</span>`;
      } else {
        formulaHtml = `<b>${asOfDate}</b> ${prefix}技术灯 <span class="tc-pin-num">${sig.techCount}/2</span> + 宏观灯 <span class="tc-pin-num">${sig.macroCount}/3</span> + QQQ 1日 <span class="tc-pin-num ${d1Cls}">${d1}</span> → 输出 <span class="tc-pin-tier">档位 ${sig.tier} · ${tier.name}（${tier.alloc}）</span>`;
      }
      mountPin(formulaHtml);
    })
    .catch(() => { mountPin('策略数据暂不可用'); });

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

  // ===== 页内锚点导航高亮 =====
  const subnav = header.querySelector('.tc-subnav');
  if (subnav) {
    subnav.addEventListener('click', (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest('a') : null;
      if (!a) return;
      subnav.querySelectorAll('a').forEach((x) => x.classList.toggle('tc-active', x === a));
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
