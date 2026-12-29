'use strict';

/* 全站瀑布流分组控制器（复用 m5-masonry.css 样式）
 * - /etf：保留模块 0（极简信号大屏）与模块 1（今日预判）在顶部原样显示，其余模块归组为瀑布流卡片
 * - 其他非 /m5 Tab（/liquidity、/ashare、/lihuo、/factory）：将 main.wrap 下的模块按页面归组为瀑布流卡片
 * - 自动清理 site-module-fold.js 留下的空折叠壳，避免出现空的「模块 1..N」
 */
(function () {
  if (typeof window === 'undefined') return;

  const PAGE_GROUPS = {
    '/etf': {
      skipIds: ['siteHeroBS', 'etfHeroBS', 'etfForecastModule', 'etfForecast'],
      groups: [
        { id: 'etfGrpCore', eyebrow: '01 · VERDICT', title: '综合判定与三标的溢价', sub: '评级 · 溢价率 · 申赎 · 核心标的', ids: ['etfVerdictCard', 'etfCardsGrid'], defaultOpen: true },
        { id: 'etfGrpStrat', eyebrow: '02 · STRATEGY', title: 'QQQ 三策略与全市场对比', sub: '三策略归因 · 全市场纳指 ETF 对比', ids: ['qqqTop3StrategyBox', 'etfPeersModule'], defaultOpen: false },
        { id: 'etfGrpRisk', eyebrow: '03 · RISK', title: '杀溢价与公允价值', sub: '5 日杀溢价 · 公允价值 · 研究回测', ids: ['etfKillCard', 'etfAnalyticsCard', 'etfResearchCard'], defaultOpen: false },
        { id: 'etfGrpCharts', eyebrow: '04 · CHARTS', title: '历史曲线与对比走势', sub: '溢价与净值 · QQQ 叠加', ids: ['etfCompareSection'], defaultOpen: false },
      ],
    },
    '/liquidity': {
      groups: [
        { id: 'liqGrpCore', eyebrow: '01 · LIQUIDITY', title: '放水收水与美元流动性', sub: '净流动性 · SOFR · TGA · RRP', ids: ['liqLens', 'liqGlobal'], defaultOpen: true },
        { id: 'liqGrpRates', eyebrow: '02 · RATES & CREDIT', title: '收益率曲线与信贷周期', sub: '曲线倒挂 · 利差 · 财政期限', ids: ['liqCurve', 'liqCredit', 'liqFiscal'], defaultOpen: false },
        { id: 'liqGrpFx', eyebrow: '03 · FX & CROSS', title: '日元套利与跨境流动性', sub: '套息平仓 · 跨境资金', ids: ['liqJpy', 'liqCross'], defaultOpen: false },
        { id: 'liqGrpFed', eyebrow: '04 · FED & BUYBACK', title: '美联储路径与美债回购', sub: '降息预期 · 回购规模', ids: ['fed', 'buybacks'], defaultOpen: false },
        { id: 'liqGrpFlows', eyebrow: '05 · FLOWS', title: 'CTA 动量与 CFTC 持仓', sub: '趋势判断 · 投机持仓', ids: ['ctaVerdict', 'ctaRegime', 'ctaSignals', 'cftc', 'cftcSpeculative'], defaultOpen: false },
        { id: 'liqGrpComm', eyebrow: '06 · COMMODITIES', title: '宏观大宗定价', sub: '金铜油 · 价差裂解 · 品种监控', ids: ['commVerdict', 'commOverlay', 'commSpread', 'commTable'], defaultOpen: false },
      ],
    },
  };

  function createChevron() {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '16');
    svg.setAttribute('height', '16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.innerHTML = '<polyline points="6 9 12 15 18 9"></polyline>';
    return svg;
  }

  function setTileOpen(tile, open) {
    tile.classList.toggle('is-open', open);
    const btn = tile.querySelector('.m5-tile-head');
    if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) window.setTimeout(() => window.dispatchEvent(new Event('resize')), 220);
  }

  function cleanFoldClasses(node) {
    node.querySelectorAll('.site-fold-dup').forEach((el) => el.classList.remove('site-fold-dup'));
    node.querySelectorAll('.site-fold-head-empty').forEach((el) => el.classList.remove('site-fold-head-empty'));
    node.querySelectorAll('.site-fold-head-keep').forEach((el) => el.classList.remove('site-fold-head-keep'));
  }

  function removeEmptyFoldShells(main) {
    Array.from(main.querySelectorAll(':scope > details.etp-fold.etp-node-fold')).forEach((det) => {
      const body = det.querySelector(':scope > .site-fold-body');
      if (!body || !body.querySelector('section, .card, table, svg, canvas')) {
        det.remove();
      }
    });
  }

  function init() {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/m5' || path === '/index.html') return; // /m5 由 m5-masonry.js 负责

    const main = document.querySelector('main.wrap');
    if (!main || main.querySelector('.m5-masonry')) return;

    const cfg = PAGE_GROUPS[path];
    const skip = new Set((cfg && cfg.skipIds) || []);
    const foot = main.querySelector('footer.foot');
    const masonry = document.createElement('div');
    masonry.className = 'm5-masonry';
    masonry.setAttribute('data-no-fold', '1');

    const idToTile = new Map();
    const targetHash = (location.hash || '').replace(/^#/, '');
    const used = new Set();

    function makeTile(g, nodes) {
      if (!nodes.length) return;
      const tile = document.createElement('section');
      tile.className = 'm5-tile';
      tile.id = g.id;
      tile.setAttribute('data-no-fold', '1');

      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'm5-tile-head';
      head.setAttribute('aria-expanded', 'false');
      head.innerHTML =
        `<div class="m5-tile-meta">` +
        `<span class="m5-tile-eyebrow">${g.eyebrow}</span>` +
        `<h2 class="m5-tile-title">${g.title}</h2>` +
        `<span class="m5-tile-sub">${g.sub || ''}</span>` +
        `</div>`;

      const right = document.createElement('div');
      right.className = 'm5-tile-right';
      const count = document.createElement('span');
      count.className = 'm5-tile-count';
      count.textContent = `${nodes.length} 模块`;
      const chev = document.createElement('span');
      chev.className = 'm5-tile-chevron';
      chev.appendChild(createChevron());
      right.appendChild(count);
      right.appendChild(chev);
      head.appendChild(right);

      const panel = document.createElement('div');
      panel.className = 'm5-tile-panel';
      const inner = document.createElement('div');
      inner.className = 'm5-tile-inner';

      nodes.forEach((node) => {
        used.add(node);
        cleanFoldClasses(node);
        inner.appendChild(node);
        if (node.id) idToTile.set(node.id, tile);
      });
      idToTile.set(g.id, tile);

      panel.appendChild(inner);
      tile.appendChild(head);
      tile.appendChild(panel);
      masonry.appendChild(tile);

      const openInitially = g.defaultOpen || (targetHash && (targetHash === g.id || nodes.some((n) => n.id === targetHash)));
      if (openInitially) setTileOpen(tile, true);
      head.addEventListener('click', () => setTileOpen(tile, !tile.classList.contains('is-open')));
    }

    if (cfg && cfg.groups) {
      cfg.groups.forEach((g) => {
        const nodes = g.ids.map((id) => document.getElementById(id)).filter((el) => el && !skip.has(el.id));
        makeTile(g, nodes);
      });
    } else {
      // 通用页面（/ashare、/lihuo、/factory 等）：按顶层 section 生成瀑布流卡片
      const sections = Array.from(main.querySelectorAll('section[id]')).filter((el) => {
        if (skip.has(el.id) || el.hasAttribute('data-no-fold')) return false;
        return !el.closest('.m5-masonry');
      });
      sections.forEach((sec, i) => {
        const h2 = sec.querySelector('h2');
        const title = sec.getAttribute('data-fold-title') || (h2 ? h2.textContent.trim() : sec.id);
        const sub = sec.getAttribute('data-fold-sub') || '';
        makeTile({
          id: `siteTile_${sec.id}`,
          eyebrow: String(i + 1).padStart(2, '0'),
          title,
          sub,
          defaultOpen: i === 0,
        }, [sec]);
      });
    }

    if (!masonry.children.length) return;
    removeEmptyFoldShells(main);
    if (foot) main.insertBefore(masonry, foot);
    else main.appendChild(masonry);

    if (targetHash && idToTile.has(targetHash)) {
      const el = document.getElementById(targetHash);
      if (el) {
        setTileOpen(idToTile.get(targetHash), true);
        window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 260);
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
