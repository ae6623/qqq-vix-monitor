'use strict';

/**
 * 全站统一顶部 + 底部组件（Header + Nav + 页脚版本号 + 页面指标插槽，单一事实来源）
 * 新增/调整 Tab 或修改公共结构只需改本文件：
 *   1. 统一渲染 <header class="topbar">（品牌、标题/副标题、状态灯、更新时间、可选 QQQ 叠加开关、刷新按钮）
 *   2. 统一渲染 <nav class="top-nav ticker-nav"> 并保留右侧页面指标插槽（各页面 JS 自行注入）
 *   3. 统一渲染页面底部 <footer class="site-foot">（部署版本号），所有页面自动显示
 *   4. 内置 ?sharecode= 持久化 + 点击兜底（导航不滚动页面：始终由 flex-wrap 换行完整展示）
 */
(() => {
  const CFG = window.SITE_CONFIG || {};
  const THEMES = CFG.THEMES || [];
  const THEME_KEY = CFG.THEME_KEY || '__dashboard_theme';
  const DEFAULT_THEME = CFG.DEFAULT_THEME || 'cyberhud';
  const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES.find((t) => t.id === DEFAULT_THEME) || THEMES[0];
  const applyTheme = (id) => {
    const t = themeById(id);
    if (t.id === 'default') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.dataset.theme = t.id;
    return t;
  };
  const PACK_THEME_PATHS = CFG.PACK_THEME_PATHS || {};
  let curTheme = THEMES[0];
  let qTheme = '';
  try {
    const sp = new URLSearchParams(location.search);
    qTheme = sp.get('theme') || '';
    const saved = qTheme || localStorage.getItem(THEME_KEY);
    if (qTheme) {
      localStorage.setItem(THEME_KEY, qTheme);
      sp.delete('theme');
      const rest = sp.toString();
      try { history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash); } catch { /* ignore */ }
    }
    curTheme = applyTheme(saved || DEFAULT_THEME);
  } catch { curTheme = applyTheme(DEFAULT_THEME); }
  const normPathForTheme = (p) => String(p || '/').replace(/\/+$/, '') || '/';
  const onOldEtfPage = normPathForTheme(location.pathname) === '/etf';
  if (onOldEtfPage && PACK_THEME_PATHS[curTheme.id]) {
    const q = new URLSearchParams(location.search);
    q.delete('theme');
    const qsLeft = q.toString();
    location.replace(PACK_THEME_PATHS[curTheme.id] + (qsLeft ? '?' + qsLeft : '') + location.hash);
    return;
  }

  const TABS = CFG.TABS || [];
  const withQuery = (href) => (window.SiteQuery ? window.SiteQuery.append(href) : href);

  const normPath = (p) => {
    const s = String(p || '/').replace(/\/+$/, '');
    return s || '/';
  };
  const curPath = normPath(location.pathname);

  const isActiveTab = (tab) => {
    if (normPath(tab.href) === curPath) return true;
    return Array.isArray(tab.aliases) && tab.aliases.some((a) => normPath(a) === curPath);
  };

  const curTab = TABS.find(isActiveTab) || (CFG.AUX_PAGES || {})[curPath] || TABS[0];
  const showLive = curTab.showLive !== false;
  const refreshId = curTab.showRefresh === false ? undefined : 'refreshBtn';

  // 1. 统一渲染顶部 <header class="topbar">
  const header = document.querySelector('header.topbar');
  if (header && window.SiteHeader) {
    header.classList.add('site-header');
    header.innerHTML = window.SiteHeader.topbarHtml({
      title: curTab.title,
      titleSub: curTab.titleSub,
      sub: curTab.sub,
      themeSelected: curTheme.id,
      showLive,
      hasQqq: !!curTab.hasQqq,
      showSettings: true,
      refreshId,
      themeSelectId: 'themeSelect',
    });
    const themeSelect = header.querySelector('#themeSelect');
    if (themeSelect) {
      themeSelect.addEventListener('change', () => {
        curTheme = applyTheme(themeSelect.value);
        try { localStorage.setItem(THEME_KEY, curTheme.id); } catch { /* ignore */ }
        themeSelect.blur();
        const q = new URLSearchParams(location.search);
        q.delete('theme');
        const qsLeft = q.toString();
        try { history.replaceState(null, '', location.pathname + (qsLeft ? '?' + qsLeft : '') + location.hash); } catch { /* ignore */ }
        const nextEtf = curTheme.id !== 'default' && PACK_THEME_PATHS[curTheme.id] ? PACK_THEME_PATHS[curTheme.id] : '/etf';
        const navEl = document.querySelector('.top-nav.ticker-nav') || document.querySelector('.top-nav');
        if (navEl) {
          const nextHref = withQuery(nextEtf);
          navEl.querySelectorAll('a[href]').forEach((a) => {
            const path = (a.getAttribute('href') || '').split('?')[0].split('#')[0];
            if (path === '/etf' || Object.values(PACK_THEME_PATHS).includes(path)) {
              a.setAttribute('href', nextHref);
            }
          });
        }
        if (onOldEtfPage && PACK_THEME_PATHS[curTheme.id]) {
          location.href = withQuery(PACK_THEME_PATHS[curTheme.id] + location.hash);
        }
      });
    }
  }

  // 2. 页内锚点导航（共享组件：宽屏左侧悬浮图标栏，窄屏顶部横向锚点）
  const RAILS = CFG.RAILS || {};
  const railItems = RAILS[curTab.href] || [];
  if (railItems.length && window.SitePageRail) {
    window.SitePageRail.mount(railItems, { id: 'pageRail', label: '页面内导航' });
  }

  // 2.2 页面底部统一页脚（共享组件 SiteFooter，旧页与主题页同一实现）
  if (window.SiteFooter) window.SiteFooter.mount();

  // 2.5 全站共享设置面板（site-settings.js）：旧页与主题页同一实现
  if (window.SiteSettings) {
    window.SiteSettings.mount(document.getElementById('cfgBtn'));
    window.SiteSettings.runAfterConfigLoad({ refreshId: refreshId || null, cfgId: 'cfgBtn' });
  }

  // 3. 统一渲染 <nav class="top-nav ticker-nav">，并确保右侧页面指标插槽存在
  const ticker = document.querySelector('.ticker');
  if (ticker) ticker.classList.add('site-header');
  const nav = document.querySelector('.top-nav.ticker-nav') || document.querySelector('.top-nav');
  if (!nav) return;

  const renderNavTabs = () => {
    const etfTabBase = curTheme.id !== 'default' && PACK_THEME_PATHS[curTheme.id] ? PACK_THEME_PATHS[curTheme.id] : '/etf';
    nav.innerHTML = TABS.map((tab) => {
      const base = tab.href === '/etf' ? etfTabBase : tab.href;
      const href = withQuery(base);
      const cls = isActiveTab(tab) ? ' class="active"' : '';
      return `<a href="${href}"${cls}>${tab.label}</a>`;
    }).join('');
  };
  renderNavTabs();
  window.addEventListener('site:layoutchange', renderNavTabs);

  if (ticker && curTab.tickerId && !document.getElementById(curTab.tickerId)) {
    const slot = document.createElement('div');
    slot.className = curTab.tickerClass || 'vol-ticker';
    slot.id = curTab.tickerId;
    ticker.appendChild(slot);
  }

  // 右侧实时行情条：自动包裹为无缝交易所跑马灯（悬停暂停）
  const tickerEl = curTab.tickerId ? document.getElementById(curTab.tickerId) : null;
  if (curTab.tickerMarquee !== false && tickerEl && tickerEl.classList.contains('vol-ticker')) {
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

  // 4. 全站统一置顶策略消息组件（共享组件 /pin-banner.js，单一来源）
  if (ticker && !document.getElementById('globalPinBanner') && window.SitePinBanner) {
    const pin = document.createElement('section');
    pin.id = 'globalPinBanner';
    pin.className = 'card global-pin-banner';
    ticker.insertAdjacentElement('afterend', pin);
    window.SitePinBanner.mount(pin, { variant: 'legacy' });
  }

  // 4. 全站统一底部：页面专属指标说明与口径插槽（组件外壳统一，内容按当前页注入，亦支持 window.setPageGlossary 动态注入）
  const PAGE_GLOSSARY = {
    '/leading': [
      { k: '半导体先行（SOXX / SOXL）', v: 'SOXX（1x）代表费城半导体真实趋势，SOXL（3x）用于观察杠杆资金情绪与波动损耗；半导体往往领先 QQQ 1–5 个交易日拐头。' },
      { k: '内部广度（QQQE / XLY / XLP）', v: 'QQQE/QQQ 走强代表等权中小科技跟涨、上涨健康；XLY/XLP 走强代表可选消费领先必选消费，风险偏好扩张。' },
      { k: '跨市场先行（HYG/LQD · 铜金比）', v: '高收益债相对投资级债（HYG/LQD）与铜金比同步走强，代表信用利差收窄与经济预期改善，利好纳指估值。' },
      { k: 'Smart Money 7 大风格因子', v: '涵盖科技/公用事业（XLK/XLU）、高Beta/低波（SPHB/SPLV）、动量、质量、等权、信用利差与 AIQ，识别机构是在进攻还是防御。' },
    ],
    '/etf': [
      { k: '场内溢价率 & 杀溢价风险', v: '溢价率 = (场内现价/IOPV − 1)。当溢价 >10% 且暂停申购时，场内筹码稀缺易放大波动；一旦美股回落或额度放开，易触发「净值跌+杀溢价」双杀。' },
      { k: '00:00 / 09:00 预判与 NQ=F 增量', v: '开盘预判结合隔夜 QQQ×Beta、前日超跌修复与高溢价弹性；实时预判取 NQ=F 相对隔夜 QQQ 的增量预期差（nqDelta），再乘以量比与高溢价阻尼系数。' },
      { k: '每日净申购 / 净赎回资金流', v: '由东财每日成交量与换手率反推流通总份额，相邻两日份额差值×收盘价即为每日净申购（红柱）/ 净赎回（绿柱）亿元。' },
    ],
    '/vol': [
      { k: 'VIX / VVIX / VXN', v: 'VIX 为标普 500 隐含波动率，VXN 为纳指 100 波动率，VVIX 为「波动率的波动率」；VVIX 领先飙升常预示剧烈震荡。' },
      { k: 'VIX 期限结构（VIX / VIX3M）', v: '比值 < 1.0 为正价差（远月高于近月），代表市场恐慌可控；≥ 1.0 为倒挂，代表短期突发风险。' },
      { k: 'CNN Fear & Greed 情绪', v: '0–25 为极度恐慌，75–100 为极度贪婪；极端恐慌叠加 VIX 正价差往往对应阶段性左侧买点。' },
      { k: '金融与 AI 实时动态', v: '聚合海外主流财经与 AI 源，自动过滤无正文条目并直译中文，点开行即可内联阅读。' },
    ],
    '/m5': [
      { k: 'M5+ 五档风控阶梯', v: 'MA200 下方或 TQQQ 30 日波动率 >90% 时严禁碰 3x 杠杆；当未达顺势条件但满足 QQQ 反弹+极度恐慌+VIX 正价差共振时，触发档位 4「左侧试仓」（30% QQQ + 70% SGOV）。' },
      { k: '目标仓位与调仓指令', v: '目标仓位条按真实权重比例渲染，对照当前持仓决定次日美股开盘是否调仓及对应股数。' },
      { k: '利润安全池（40% 抽水 / -40% 补仓）', v: '净值达 1.5 倍基准时抽取盈利的 40% 锁入短债池；从峰值回撤 40% 时全额补回，避免低位割肉。' },
      { k: '量化三周期共振（周 / 日 / 30F）', v: '周线定牛熊大势（权重 25%）、日线看红线与波段（30%）、买卖力道 25%、30F 找精准右侧进出（20%）；0–100 综合分映射系统定调与建议仓位上限，30F 暂缺时其权重置 0 并按剩余权重重归一化。' },
      { k: '主力红线与 8/21 生命线', v: '主力红线 = 0.6 × VWMA20 + 0.4 × EMA34（典型价），代表中期主力成本；EMA8 / EMA21 为短中期生命线，价格站上红线且生命线多头排列视为右侧结构。' },
      { k: '量化三阶买卖点 B1/B2/B3 · S1/S2/S3', v: '买点：B1 红线/生命线回踩企稳，B2 放量突破中枢或通道中轨，B3 强势趋势回抽确认；卖点：S1 跌破生命线，S2 跌破主力红线，S3 冲高回落/顶背离。信号全部使用出现当时及历史 K 线，无未来函数。' },
      { k: '杠杆 ETF 防损耗折扣', v: 'TQQQ / SOXL 等杠杆 ETF 仓位上限在综合分对应区间基础上乘以 0.6 并向下取 5% 倍数，避免高波动损耗与连续回撤放大。' },
      { k: '客观回测口径（5/10/20 根）', v: '以近 2 年历史信号为样本，买点未来 N 根收盘上涨计胜，卖点未来 N 根收盘下跌计胜；平均涨跌幅为原始收盘价变化（%），严格无未来函数，仅作统计参考不构成收益承诺。' },
      { k: '行情数据源与缓存', v: '日线优先 Yahoo Chart，失败按东财 / 新浪 / SQLite 历史日线兜底；周线由日线自然周聚合（不足时回退 Yahoo 5y/1wk）；30F 取 Yahoo 60d/30m，失败时优雅降级。单标的与全池扫描均缓存 15 分钟，全池扫描最多 3 路并发防限流。' },
    ],
    '/liquidity': [
      { k: '美联储净流动性（WALCL − TGA − RRP）', v: '美联储总资产减去财政部一般账户（TGA）与隔夜逆回购（ON RRP），是美元体系最核心的增量流动性水龙头。' },
      { k: 'SOFR − IORB 与信用利差', v: 'SOFR 相对准备金利率（IORB）利差飙升代表银行间资金趋紧；HY OAS 高收益债利差走阔预示风险资产承压。' },
      { k: '美日利差套利（Carry Trade）', v: '美日 2Y/10Y 利差收窄叠加 USD/JPY 急跌，易引发日元套息平仓潮，短期冲击纳指流动性。' },
      { k: 'ZQ=F 期货隐含利率与降息定价', v: '由联邦基金利率期货反推市场对未来议息会议的降息/加息概率与基点预期；2Y 美债显著低于 EFFR 基准时代表市场已抢跑定价降息周期。' },
      { k: '美联储双重使命（PCE / CPI / 非农）', v: '追踪核心 PCE、CPI、非农就业与失业率，判断通胀粘性与就业降温是否支撑宽松路径。' },
      { k: '美债回购与 Offer/Max', v: 'Liquidity Support 定向回购老券（尤其 10Y–30Y 长端）以压降期限溢价；Offer/Max ≥4× 说明交易商库存积压、抛压偏重，≤2.5× 说明筹码稳定。' },
    ],
    '/flows': [
      { k: 'CTA 趋势分与突破通道', v: '综合多周期均线与 20 日唐奇安通道突破判断多头（红）/ 空头（绿），正分偏多、负分偏空。' },
      { k: '波动率目标仓位与流向', v: 'CTA 按年化波动率倒数分配仓位，波动率骤升会触发机械式减仓；5 日流向预估资金增减方向。' },
      { k: '跨资产联动', v: '覆盖股指（ES/NQ）、美债（ZB）、原油（CL）、黄金（GC）、美元（DXY）与日元（JPY），识别系统性共振。' },
      { k: 'CFTC TFF 真实持仓', v: '每周五公布周二截面：Asset Managers（养老金/共同基金长线）与 Leveraged Funds（对冲基金/CTA 趋势盘）净多头及 1 年分位。' },
      { k: 'CFTC 投机持仓（金融 TFF · Leveraged Funds / 大宗商品 Disaggregated · Managed Money）', v: '追踪金融资产（纳斯达克100、标普500、BTC、10 年期美债）的杠杆基金持仓与大宗商品（WTI原油、天然气、钯金、玉米）的管理基金持仓，展示期货多头、空头与净头寸（手），按近 5 年各期报告计算分位；股指因 2023 年合并口径调整不报五年分位，仅展示最近 52 周净头寸趋势。' },
    ],
    '/commodities': [
      { k: '大宗与纳指（QQQ）传导', v: '原油与裂解价差反映通胀与能源成本压力；铜金比反映全球工业景气度，是美股盈利与利率预期的重要锚。' },
      { k: '关键比值（金银比 / 金油比 / 铜金比）', v: '结合 2 年分位与 Z-Score 判断极端偏离，辅助识别避险情绪与周期切换。' },
      { k: '52 周区间与 RSI(14)', v: '展示各品种当前价格所处 52 周分位及 14 日超买（≥70）/ 超卖（≤30）状态。' },
    ],
    '/ashare': [
      { k: 'A队监控（嵌入页）', v: '以核心宽基 ETF 池（34 只重点 ETF）的成交额、内外盘占比与规模加权走势追踪「A队」资金动向；页面由外部 A队监控应用通过 iframe 原样嵌入，数据口径以嵌入页说明为准。' },
      { k: '读取方式', v: '仅展示嵌入页面，本站不代理、不改写其数据；切换本站 Tab 时保留当前 sharecode 查询参数，刷新按钮重载嵌入页。' },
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

  // 首页/旧页加载完成后空闲预取主题页数据（feeds + /api/etf）写入 EtfPackCache
  const scheduleIdle = (fn) => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(fn, { timeout: 2500 });
    else window.setTimeout(fn, 1200);
  };
  const warmPackCache = () => {
    const run = () => {
      try {
        if (window.EtfPackCache && typeof window.EtfPackCache.warmAll === 'function') {
          window.EtfPackCache.warmAll().catch(() => {});
        }
      } catch (e) {}
    };
    if (window.EtfPackCache) { scheduleIdle(run); return; }
    const sc = document.createElement('script');
    sc.src = '/etf-pack-cache.js';
    sc.async = true;
    sc.onload = () => scheduleIdle(run);
    document.head.appendChild(sc);
  };
  if (document.readyState === 'complete') scheduleIdle(warmPackCache);
  else window.addEventListener('load', () => scheduleIdle(warmPackCache), { once: true });
})();
