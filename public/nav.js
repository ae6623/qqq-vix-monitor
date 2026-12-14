'use strict';

/**
 * 全站统一顶部 + 底部组件（Header + Nav + 页脚版本号 + 页面指标插槽，单一事实来源）
 * 新增/调整 Tab 或修改公共结构只需改本文件：
 *   1. 统一渲染 <header class="topbar">（品牌、标题/副标题、状态灯、更新时间、可选 QQQ 叠加开关、刷新按钮）
 *   2. 统一渲染 <nav class="top-nav ticker-nav"> 并保留右侧页面指标插槽（各页面 JS 自行注入）
 *   3. 统一渲染页面底部 <footer class="site-foot">（部署版本号），所有页面自动显示
 *   4. 内置 ?sharecode= 持久化 + 点击兜底 + 移动端激活 Tab 自动居中滚动
 */
(() => {
  const APP_VERSION = 'v1.12.0 · 2026-12-14 12:21 · 93ef04c';

  const TABS = [
    {
      href: '/leading', label: '纳指监控', aliases: ['/leading.html'],
      title: '纳指', titleSub: '先行监控',
      sub: '半导体先行 · 市场广度 · 信用利差 · 美元/实际利率',
      hasQqq: true, tickerId: 'leadingTicker',
    },
    {
      href: '/etf', label: '纳指ETF', aliases: ['/etf.html'],
      title: '纳指 ETF', titleSub: '溢价与申赎监控',
      sub: '国泰 513100 · 华夏 513300 · 景顺纳指科技 159509 · 实时溢价 / 申赎限购 / 成交拥挤度 / QQQ 叠加',
      hasQqq: true, tickerId: 'etfTicker',
    },
    {
      href: '/institutional', label: '机构', aliases: ['/institutional.html'],
      title: '机构持仓', titleSub: 'Smart Money',
      sub: 'CFTC 官方周度 TFF 持仓 · 7 大机构风格因子 · 20 条金融/AI 动态',
      hasQqq: true, tickerId: 'instTicker',
    },
    {
      href: '/', label: '波动率', aliases: ['/vol', '/vol.html'],
      title: '波动率', titleSub: '实时监控',
      sub: 'CNN 市场情绪 · VIX / VVIX / VXN · 期限结构 · QQQ 日内',
      hasQqq: false, tickerId: 'volTicker',
    },
    {
      href: '/m5', label: 'M5+ 策略', aliases: ['/index.html'],
      title: 'M5+ 策略', titleSub: '风控看板',
      sub: '2 技术灯 + 3 宏观灯 + 左侧试仓 · 五档仓位 · 利润安全池',
      hasQqq: false, tickerId: 'ticker', tickerClass: 'ticker-items',
    },
    {
      href: '/liquidity', label: '全球流动性', aliases: ['/liquidity.html'],
      title: '全球流动性', titleSub: '宏观监控',
      sub: '美联储净流动性 · SOFR / TGA / ON RRP · 美债收益率曲线 · 信用利差',
      hasQqq: true, tickerId: 'liqTicker',
    },
    {
      href: '/cta', label: 'CTA 动量', aliases: ['/cta.html'],
      title: 'CTA 动量', titleSub: '监控',
      sub: '趋势分 · 突破通道 · 波动目标仓位 · 跨资产',
      hasQqq: true, tickerId: 'ctaTicker',
    },
    {
      href: '/commodities', label: '大宗', aliases: ['/commodities.html'],
      title: '大宗商品', titleSub: '贵金属监控',
      sub: '原油 · 黄金 · 白银 · 铜 · 裂解价差与 QQQ 相关性',
      hasQqq: true, tickerId: 'commTicker',
    },
    {
      href: '/fed', label: '美联储', aliases: ['/fed.html'],
      title: '美联储', titleSub: '利率监控',
      sub: '降息/加息期货定价 · 2Y−EFFR 利差 · 短端预期曲线 · 双重使命（PCE & 就业）',
      hasQqq: true, tickerId: 'fedTicker',
    },
    {
      href: '/buybacks', label: '美债回购', aliases: ['/buybacks.html'],
      title: '美债回购', titleSub: '长端监控',
      sub: '美国财政部 Buybacks · 流动性支持 vs 现金管理 · 10Y–30Y 长端托底 · 一级交易商抛压',
      hasQqq: true, tickerId: 'bbTicker',
    },
    {
      href: '/lihuo', label: '九紫离火', aliases: ['/lihuo.html'],
      title: '九紫离火', titleSub: '水命专属监控',
      sub: '下元九运离卦 ☲ · 坎水命格水火既济择日 · 今日农历干支与黄道吉时 · 六大离火资产强弱',
      hasQqq: true, tickerId: 'lihuoTicker',
    },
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

  const curTab = TABS.find(isActiveTab) || TABS[0];

  // 1. 统一渲染顶部 <header class="topbar">
  const header = document.querySelector('header.topbar');
  if (header) {
    const qqqBtn = curTab.hasQqq
      ? `<button class="qqq-toggle" id="qqqToggle" type="button" aria-pressed="true" title="在展开图中叠加 QQQ 累计涨跌（右轴）">
          <span class="qqq-toggle-track"><span class="qqq-toggle-knob"></span></span>
          <span>QQQ 叠加</span>
        </button>`
      : '';
    header.innerHTML = `
      <div class="brand">
        <img class="brand-mark brand-logo" src="/logo.png" alt="落雨" width="46" height="46">
        <div>
          <h1><span class="brand-site">落雨</span><span class="brand-dot"></span>${curTab.title} <span>${curTab.titleSub}</span></h1>
          <p class="brand-sub">${curTab.sub}</p>
        </div>
      </div>
      <div class="top-actions">
        <div class="live-pill" id="livePill"><span class="dot"></span><span id="liveText">连接中</span></div>
        <div class="asof" id="asof">--</div>
        ${qqqBtn}
        <button class="refresh-btn" id="refreshBtn" type="button">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          刷新
        </button>
      </div>
    `;
  }

  // 2. 页面底部统一页脚：部署版本号（所有页面自动显示，禁止各页手写）
  const siteFoot = document.createElement('footer');
  siteFoot.className = 'site-foot';
  siteFoot.innerHTML = `<span class="ver-pill" id="appVer" title="当前部署版本">${APP_VERSION}</span>`;
  document.body.appendChild(siteFoot);

  // 3. 统一渲染 <nav class="top-nav ticker-nav">，并确保右侧页面指标插槽存在
  const ticker = document.querySelector('.ticker');
  const nav = document.querySelector('.top-nav.ticker-nav') || document.querySelector('.top-nav');
  if (!nav) return;

  nav.innerHTML = TABS.map((tab) => {
    const href = tab.href + (qs || '');
    const cls = tab === curTab ? ' class="active"' : '';
    return `<a href="${href}"${cls}>${tab.label}</a>`;
  }).join('');

  if (ticker && curTab.tickerId && !document.getElementById(curTab.tickerId)) {
    const slot = document.createElement('div');
    slot.className = curTab.tickerClass || 'vol-ticker';
    slot.id = curTab.tickerId;
    ticker.appendChild(slot);
  }

  // 右侧实时行情条：自动包裹为无缝交易所跑马灯（悬停暂停）
  const tickerEl = curTab.tickerId ? document.getElementById(curTab.tickerId) : null;
  if (tickerEl && tickerEl.classList.contains('vol-ticker')) {
    let wrapping = false;
    const wrapMarquee = () => {
      if (wrapping) return;
      if (!tickerEl.children.length || tickerEl.querySelector('.ui-marquee-track') || tickerEl.querySelector('.sk')) return;
      wrapping = true;
      const html = tickerEl.innerHTML;
      tickerEl.innerHTML = `<div class="ui-marquee-track">${html}${html}</div>`;
      wrapping = false;
    };
    wrapMarquee();
    new MutationObserver(wrapMarquee).observe(tickerEl, { childList: true });
  }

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

  // 4. 全站统一置顶策略消息组件（位于 .ticker / nav 正下方）
  if (ticker && !document.getElementById('globalPinBanner')) {
    const pin = document.createElement('section');
    pin.id = 'globalPinBanner';
    pin.className = 'card global-pin-banner';
    pin.innerHTML = '<span class="pin-tag">策略置顶</span><div class="pin-text">正在同步最新 M5+ 策略共振公式…</div>';
    ticker.insertAdjacentElement('afterend', pin);

    fetch('/api/state')
      .then((r) => (r.ok ? r.json() : null))
      .then((s) => {
        if (!s || !s.signal) return;
        const sig = s.signal;
        const tier = (s.tiers && s.tiers[sig.tier]) || { name: sig.tierName || '--', alloc: sig.target || '--', color: '#a78bfa' };
        const color = tier.color || '#a78bfa';
        const m = sig.momentum;
        const asOfDate = (s.asOf && s.asOf.qqq) || '--';
        const d1 = m ? `${m.chg1dPct >= 0 ? '+' : ''}${m.chg1dPct.toFixed(2)}%` : '--';
        const d1Cls = m && m.chg1dPct >= 0 ? 'up' : 'down';
        const fngTxt = m && m.fngScore != null ? Math.round(m.fngScore) : '--';
        const vixTxt = m && m.vixRatio3m != null ? m.vixRatio3m.toFixed(3) : '--';
        let formulaHtml = '';
        if (sig.tier === 4 && m) {
          formulaHtml = `<b>${asOfDate}</b> QQQ 反弹 <span class="pin-num ${d1Cls}">${d1}</span> + CNN 极度恐慌 <span class="pin-num warn">${fngTxt}</span> + VIX 期限正价差 <span class="pin-num sky">${vixTxt}</span>，<b>${m.tacticalHits} 项共振</b>（<span class="pin-num accent">${m.tacticalHits}/3</span>）→ 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 4 · ${tier.name}（${tier.alloc}）</span>`;
        } else {
          formulaHtml = `<b>${asOfDate}</b> 技术灯 <span class="pin-num sky">${sig.techCount}/2</span> + 宏观灯 <span class="pin-num warn">${sig.macroCount}/3</span> + QQQ 1日 <span class="pin-num ${d1Cls}">${d1}</span> → 输出 <span class="pin-tier" style="color:${color};border-color:${color}66;background:${color}1f">档位 ${sig.tier} · ${tier.name}（${tier.alloc}）</span>`;
        }
        pin.innerHTML = `<span class="pin-tag">策略置顶</span><div class="pin-text">${formulaHtml}</div>`;
        if (window.UIKit && window.UIKit.mountPinMarquee) {
          window.UIKit.mountPinMarquee(pin.querySelector('.pin-text'), formulaHtml);
        }
      })
      .catch(() => {});
  }

  // 4. 全站统一底部：名词词典与分析说明模块（自动注入到 main 末尾）
  const mainEl = document.querySelector('main');
  if (mainEl && !document.getElementById('globalGlossary')) {
    const GLOSSARY = [
      { k: '九紫离火与水命（离火分）', v: '离火分 0–100 衡量 AI/芯片/算力等离火资产强弱。水命（坎水）水克火为财：离火分高代表财气旺、行情强，并非对水不好；只有在「火极旺 + 当日火燥无金水护身」时才需防「财多身弱」追高被套，金生水/水助水日反而是借势取财良机。' },
      { k: '水火既济 vs 火水未济', v: '「水火既济」指水（仓位/现金/风控）能驾驭火（离火行情），进退有度；「火水未济」指火势过燥或脱离均线，此时应留足 SGOV 现金（金生水）等待回调。' },
      { k: '场内溢价率 & Offer/Max', v: 'QDII ETF 溢价率 = (场内价/IOPV − 1)，超过 10% 需防套利或情绪退潮「杀溢价」；美债回购 Offer/Max（报价/上限倍数）≥4× 代表一级交易商抛压偏重。' },
      { k: 'VIX 期限结构（正价差/倒挂）', v: 'VIX/VIX3M < 1.0 为正价差（远期高于近期），代表市场恐慌未失控、利于美股反弹；≥1.0 为倒挂，代表短期突发风险。' },
      { k: 'M5+ 五档风控 & 左侧试仓', v: 'MA200 下方或 TQQQ 波动率 >90% 时严禁碰 3x 杠杆；但当 QQQ 反弹 + 极度恐慌 + VIX 正价差共振时，触发档位 4「左侧试仓」（30% QQQ + 70% SGOV）。' },
      { k: '红涨绿跌与 CTA 趋势分', v: '全站统一采用 A 股配色习惯（涨/多头/利好=红，跌/空头/偏弱=绿）；CTA 趋势分综合多周期均线，正分偏多、负分偏空。' },
    ];
    const sec = document.createElement('section');
    sec.id = 'globalGlossary';
    sec.className = 'global-glossary';
    sec.innerHTML = `
      <div class="global-glossary-head">
        <h3>指标说明与核心名词词典（全站通用）</h3>
        <span>当前页：${curTab.label}</span>
      </div>
      <div class="global-glossary-grid">
        ${GLOSSARY.map((g) => `<div class="gg-item"><b>${g.k}</b><p>${g.v}</p></div>`).join('')}
      </div>
    `;
    mainEl.appendChild(sec);
  }
})();
