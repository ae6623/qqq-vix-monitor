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

  // 4. 全站统一底部：页面专属指标说明与口径插槽（组件外壳统一，内容按当前页注入，亦支持 window.setPageGlossary 动态注入）
  const PAGE_GLOSSARY = {
    '/leading': [
      { k: '半导体先行（SOXX / SOXL）', v: 'SOXX（1x）代表费城半导体真实趋势，SOXL（3x）用于观察杠杆资金情绪与波动损耗；半导体往往领先 QQQ 1–5 个交易日拐头。' },
      { k: '内部广度（QQQE / XLY / XLP）', v: 'QQQE/QQQ 走强代表等权中小科技跟涨、上涨健康；XLY/XLP 走强代表可选消费领先必选消费，风险偏好扩张。' },
      { k: '跨市场先行（HYG/LQD · 铜金比）', v: '高收益债相对投资级债（HYG/LQD）与铜金比同步走强，代表信用利差收窄与经济预期改善，利好纳指估值。' },
    ],
    '/etf': [
      { k: '场内溢价率 & 杀溢价风险', v: '溢价率 = (场内现价/IOPV − 1)。当溢价 >10% 且暂停申购时，场内筹码稀缺易放大波动；一旦美股回落或额度放开，易触发「净值跌+杀溢价」双杀。' },
      { k: '00:00 / 09:00 预判与 NQ=F 增量', v: '开盘预判结合隔夜 QQQ×Beta、前日超跌修复与高溢价弹性；实时预判取 NQ=F 相对隔夜 QQQ 的增量预期差（nqDelta），再乘以量比与高溢价阻尼系数。' },
      { k: '每日净申购 / 净赎回资金流', v: '由东财每日成交量与换手率反推流通总份额，相邻两日份额差值×收盘价即为每日净申购（红柱）/ 净赎回（绿柱）亿元。' },
    ],
    '/institutional': [
      { k: 'CFTC TFF 真实持仓', v: '每周五公布周二截面：Asset Managers（养老金/共同基金长线）与 Leveraged Funds（对冲基金/CTA 趋势盘）净多头及 1 年分位。' },
      { k: 'Smart Money 7 大风格因子', v: '涵盖科技/公用事业（XLK/XLU）、高Beta/低波（SPHB/SPLV）、动量、质量、等权、信用利差与 AIQ，识别机构是在进攻还是防御。' },
      { k: '金融与 AI 实时动态', v: '聚合海外主流财经与 AI 源，自动过滤无正文条目并直译中文，点开行即可内联阅读。' },
    ],
    '/': [
      { k: 'VIX / VVIX / VXN', v: 'VIX 为标普 500 隐含波动率，VXN 为纳指 100 波动率，VVIX 为「波动率的波动率」；VVIX 领先飙升常预示剧烈震荡。' },
      { k: 'VIX 期限结构（VIX / VIX3M）', v: '比值 < 1.0 为正价差（远月高于近月），代表市场恐慌可控；≥ 1.0 为倒挂，代表短期突发风险。' },
      { k: 'CNN Fear & Greed 情绪', v: '0–25 为极度恐慌，75–100 为极度贪婪；极端恐慌叠加 VIX 正价差往往对应阶段性左侧买点。' },
    ],
    '/m5': [
      { k: 'M5+ 五档风控阶梯', v: 'MA200 下方或 TQQQ 30 日波动率 >90% 时严禁碰 3x 杠杆；当未达顺势条件但满足 QQQ 反弹+极度恐慌+VIX 正价差共振时，触发档位 4「左侧试仓」（30% QQQ + 70% SGOV）。' },
      { k: '目标仓位与调仓指令', v: '目标仓位条按真实权重比例渲染，对照当前持仓决定次日美股开盘是否调仓及对应股数。' },
      { k: '利润安全池（40% 抽水 / -40% 补仓）', v: '净值达 1.5 倍基准时抽取盈利的 40% 锁入短债池；从峰值回撤 40% 时全额补回，避免低位割肉。' },
    ],
    '/liquidity': [
      { k: '美联储净流动性（WALCL − TGA − RRP）', v: '美联储总资产减去财政部一般账户（TGA）与隔夜逆回购（ON RRP），是美元体系最核心的增量流动性水龙头。' },
      { k: 'SOFR − IORB 与信用利差', v: 'SOFR 相对准备金利率（IORB）利差飙升代表银行间资金趋紧；HY OAS 高收益债利差走阔预示风险资产承压。' },
      { k: '美日利差套利（Carry Trade）', v: '美日 2Y/10Y 利差收窄叠加 USD/JPY 急跌，易引发日元套息平仓潮，短期冲击纳指流动性。' },
    ],
    '/cta': [
      { k: 'CTA 趋势分与突破通道', v: '综合多周期均线与 20 日唐奇安通道突破判断多头（红）/ 空头（绿），正分偏多、负分偏空。' },
      { k: '波动率目标仓位与流向', v: 'CTA 按年化波动率倒数分配仓位，波动率骤升会触发机械式减仓；5 日流向预估资金增减方向。' },
      { k: '跨资产联动', v: '覆盖股指（ES/NQ）、美债（ZB）、原油（CL）、黄金（GC）、美元（DXY）与日元（JPY），识别系统性共振。' },
    ],
    '/commodities': [
      { k: '大宗与纳指（QQQ）传导', v: '原油与裂解价差反映通胀与能源成本压力；铜金比反映全球工业景气度，是美股盈利与利率预期的重要锚。' },
      { k: '关键比值（金银比 / 金油比 / 铜金比）', v: '结合 2 年分位与 Z-Score 判断极端偏离，辅助识别避险情绪与周期切换。' },
      { k: '52 周区间与 RSI(14)', v: '展示各品种当前价格所处 52 周分位及 14 日超买（≥70）/ 超卖（≤30）状态。' },
    ],
    '/fed': [
      { k: 'ZQ=F 期货隐含利率与降息定价', v: '由联邦基金利率期货反推市场对未来议息会议的降息/加息概率与基点预期。' },
      { k: '2Y − EFFR 利差与短端预期曲线', v: '2 年期美债收益率显著低于 EFFR 基准时，代表市场已抢跑定价降息周期。' },
      { k: '美联储双重使命（PCE / CPI / 非农）', v: '追踪核心 PCE、CPI、非农就业与失业率，判断通胀粘性与就业降温是否支撑宽松路径。' },
    ],
    '/buybacks': [
      { k: '流动性支持 vs 现金管理', v: 'Liquidity Support 定向回购老券（尤其 10Y–30Y 长端）以压降期限溢价；Cash Management 用于平滑税季前后国库券供给波动。' },
      { k: 'Offer/Max（一级交易商抛压）', v: '报价总额 / 财政部买回上限倍数。≥4× 说明交易商库存积压、抛压偏重；≤2.5× 说明筹码稳定。' },
      { k: '对纳指（QQQ）的传导逻辑', v: '长端买回放量 + 成交率稳健有助于稳住 10Y/30Y 利率，从而护航长久期科技股估值分母。' },
    ],
    '/lihuo': [
      { k: '九紫离火与水命（离火分 0–100）', v: '水命（坎水）水克火为财：离火分高代表 AI/芯片等离火财气旺，并非对水不好；仅在「火极旺 + 火燥日无金水护身」时防「财多身弱」追高，逢金生水/水助水日反而是借势取财良机。' },
      { k: '水火既济 vs 火水未济', v: '「水火既济」指水（仓位/现金/风控）能驾驭离火行情；「火水未济」指火燥脱离均线，宜留足 SGOV 现金（金生水）润局等待回调。' },
      { k: '五行雷达图与黄道吉时', v: '五角星展示火（NVDA）、木（META）、金（SMH）、土（TSLA）、水（QQQ）实时强弱；申酉金时（15–19点）宜复盘，亥水时（21–23点）恰逢美股开盘最利水命出手。' },
    ],
  };

  const mainEl = document.querySelector('main');
  const renderGlossary = (title, items) => {
    if (!mainEl) return;
    let sec = document.getElementById('globalGlossary');
    if (!sec) {
      sec = document.createElement('section');
      sec.id = 'globalGlossary';
      sec.className = 'global-glossary';
      mainEl.appendChild(sec);
    }
    sec.innerHTML = `
      <div class="global-glossary-head">
        <h3>${title || `${curTab.label} · 指标口径与分析说明`}</h3>
        <span>本页专属口径</span>
      </div>
      <div class="global-glossary-grid">
        ${(items || []).map((g) => `<div class="gg-item"><b>${g.k}</b><p>${g.v}</p></div>`).join('')}
      </div>
    `;
  };
  window.setPageGlossary = (title, items) => renderGlossary(title, items);
  if (mainEl && PAGE_GLOSSARY[curTab.href]) {
    renderGlossary(`${curTab.label} · 指标口径与分析说明`, PAGE_GLOSSARY[curTab.href]);
  }
})();
