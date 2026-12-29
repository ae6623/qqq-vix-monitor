'use strict';

/* 全站瀑布流分组控制器（复用 m5-masonry.css 样式）
 * - /etf：保留模块 0（极简信号大屏）与模块 1（今日预判）在顶部原样显示，其余全部模块 100% 无损归组为瀑布流卡片
 * - /liquidity、/ashare、/lihuo、/factory：全部模块 100% 无损归组为瀑布流卡片
 * - 零丢失保障：只移除 site-module-fold.js 生成的空壳（.site-fold-node 且 .site-fold-body 为空），绝不删除任何原生内容或未列出的模块
 */
(function () {
  if (typeof window === 'undefined') return;

  const PAGE_GROUPS = {
    '/etf': {
      skipIds: ['siteHeroBS', 'etfHeroBS', 'etfForecastModule', 'etfForecast', 'errBanner', 'etfQualityBanner'],
      groups: [
        { id: 'etfGrpCore', eyebrow: '01 · VERDICT', title: '综合判定与三标的实时行情', sub: '综合评级 · 实时行情 · K 线', ids: ['etfVerdictCard', 'etfCardsCard'], defaultOpen: true },
        { id: 'etfGrpTop3', eyebrow: '02 · QQQ TOP3', title: 'QQQ 三大稳健策略', sub: '超级趋势 · 50-20 均线 · 海龟策略', ids: ['qqqTop3StrategyBox'], defaultOpen: false },
        { id: 'etfGrpPeers', eyebrow: '03 · PEERS', title: 'A 股纳指 ETF 全市场对比', sub: '全市场 QDII 溢价 · 成交额 · 限购', ids: ['etfPeersModule'], defaultOpen: false },
        { id: 'etfGrpMidterm', eyebrow: '04 · CYCLE', title: '中期选举走势对比 2026 vs 2018', sub: '历史周期叠加 · 阶段对比', ids: ['etfMidtermBox'], defaultOpen: false },
        { id: 'etfGrpRisk', eyebrow: '05 · RISK & VALUE', title: '杀溢价 · 公允价值 · 研究回测', sub: '5 日杀溢价 · 动态公允价值 · 历史条件统计', ids: ['etfKillCard', 'etfAnalyticsCard', 'etfResearchCard'], defaultOpen: false },
        { id: 'etfGrpCharts', eyebrow: '06 · CHARTS & FLOW', title: '历史走势 · 溢价 · 资金流与拥挤度', sub: '归一化走势 · 净值溢价 · 净申赎 · 成交拥挤度', ids: ['etfCompareSection', 'etfPremCard', 'etfFlowCard', 'etfVolumeCard'], defaultOpen: false },
        { id: 'etfGrpDocs', eyebrow: '07 · DOCS', title: '算法说明与指标口径', sub: 'V1 / V2 实时预判算法 · 指标口径与分析说明', ids: ['etfAlgoDoc', 'globalGlossary'], defaultOpen: false },
      ],
    },
    '/liquidity': {
      skipIds: ['errBanner'],
      groups: [
        { id: 'liqGrpCore', eyebrow: '01 · LIQUIDITY', title: '放水收水与美元流动性', sub: '净流动性 · SOFR · TGA · RRP', ids: ['liqLens', 'liqGlobal'], defaultOpen: true },
        { id: 'liqGrpRates', eyebrow: '02 · RATES & CREDIT', title: '收益率曲线与信贷周期', sub: '曲线倒挂 · 利差 · 财政期限', ids: ['liqCurve', 'liqCredit', 'liqFiscal'], defaultOpen: false },
        { id: 'liqGrpFx', eyebrow: '03 · FX & CROSS', title: '日元套利与跨境流动性', sub: '套息平仓 · 跨境资金', ids: ['liqJpy', 'liqCross'], defaultOpen: false },
        { id: 'liqGrpFed', eyebrow: '04 · FED', title: '美联储路径与双重使命', sub: '降息预期 · 通胀与就业双轨', ids: ['fed', 'fedVerdict', 'fedPricing', 'fedMission'], defaultOpen: false },
        { id: 'liqGrpBuyback', eyebrow: '05 · BUYBACK', title: '美债回购与长端托底', sub: '回购规模 · 基差 · 期限分布与明细', ids: ['buybacks', 'bbBrief', 'bbVerdict', 'bbBasisSection', 'bbCum', 'bbBuckets', 'bbRecent'], defaultOpen: false },
        { id: 'liqGrpFlows', eyebrow: '06 · FLOWS', title: 'CTA 动量与 CFTC 持仓', sub: '趋势判断 · 跨资产温度 · 投机持仓', ids: ['ctaVerdict', 'ctaRegime', 'ctaSignals', 'cftc', 'cftcSpeculative'], defaultOpen: false },
        { id: 'liqGrpComm', eyebrow: '07 · COMMODITIES', title: '宏观大宗定价', sub: '金铜油 · 走势对比 · 价差裂解 · 品种监控', ids: ['commVerdict', 'commOverlay', 'commSpread', 'commTable'], defaultOpen: false },
      ],
    },
    '/lihuo': {
      skipIds: ['errBanner'],
      groups: [
        { id: 'lhGrpDaily', eyebrow: '01 · DAILY', title: '今日五行运势与择日', sub: '五行能量 · 综合判定 · 黄道吉时', ids: ['lhWuxing', 'lhVerdict', 'lhAlmanac'], defaultOpen: true },
        { id: 'lhGrpAssets', eyebrow: '02 · ASSETS', title: '离火核心资产监控与对比', sub: '强弱排行 · 归一化走势', ids: ['lhMonitor', 'lhCompare'], defaultOpen: false },
      ],
    },
    '/factory': {
      skipIds: ['errBanner'],
      groups: [
        { id: 'facGrp3d', eyebrow: '01 · 3D FACTORY', title: '3D 生产工厂全景链路', sub: 'Three.js 实时链路拓扑与节点健康度', ids: ['fac3dSection'], defaultOpen: true },
        { id: 'facGrpBrain', eyebrow: '02 · CIO BRAIN', title: '华尔街 CIO 跨市场联动地图', sub: '四象限政体 · 暗线 · 微结构雷达', ids: ['facBrainMapSection'], defaultOpen: false },
        { id: 'facGrpOps', eyebrow: '03 · ALERTS & OPS', title: '预警归因与运维自愈', sub: '大盘指标预警 · 技术链路全自动拉新', ids: ['facAlertsSection', 'facOpsSection'], defaultOpen: false },
        { id: 'facGrpLineage', eyebrow: '04 · LINEAGE', title: '数据血缘与工作流', sub: '数据底仓流转 · 加工链路', ids: ['facLineageSection', 'facWorkflowSection'], defaultOpen: false },
        { id: 'facGrpTools', eyebrow: '05 · SIM & LOGS', title: '检查器 · 推演模拟与时间轴', sub: '节点检查 · 模拟推演 · 决策日志', ids: ['facInspectorSection', 'facSimSection', 'facTimelineSection'], defaultOpen: false },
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
    if (open) {
      // 确保内部原生 details 处于展开态，避免二次点击
      tile.querySelectorAll('details.etf-page-node').forEach((d) => { d.open = true; });
      window.setTimeout(() => window.dispatchEvent(new Event('resize')), 220);
    }
  }

  function cleanFoldClasses(node) {
    node.querySelectorAll('.site-fold-dup').forEach((el) => el.classList.remove('site-fold-dup'));
    node.querySelectorAll('.site-fold-head-empty').forEach((el) => el.classList.remove('site-fold-head-empty'));
    node.querySelectorAll('.site-fold-head-keep').forEach((el) => el.classList.remove('site-fold-head-keep'));
  }

  function resolveModuleNode(id) {
    const el = document.getElementById(id);
    if (!el) return null;
    if (el.tagName === 'SECTION' || el.tagName === 'DETAILS') return el;
    // 如果 id 在表格/子元素上（例如 #commTable），取其所在顶层 section
    const sec = el.closest('section');
    return sec || el;
  }

  function removeOnlyEmptySiteFoldShells(main) {
    // 严格只清理 site-module-fold.js 动态包裹且内容已被全部移走的空壳，绝不碰原生 details
    Array.from(main.querySelectorAll(':scope > details.site-fold-node')).forEach((det) => {
      const body = det.querySelector(':scope > .site-fold-body');
      if (body && body.children.length === 0) {
        det.remove();
      }
    });
  }

  function collectDirectModules(main, skip) {
    const out = [];
    Array.from(main.children).forEach((el) => {
      if (el.tagName === 'FOOTER' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
      if (el.classList.contains('m5-masonry') || el.classList.contains('err-banner')) return;
      if (el.id && skip.has(el.id)) return;
      if (el.tagName === 'DETAILS' && el.classList.contains('site-fold-node')) {
        const body = el.querySelector(':scope > .site-fold-body');
        if (body) {
          Array.from(body.children).forEach((child) => {
            if (child.id && skip.has(child.id)) return;
            out.push(child);
          });
        }
        return;
      }
      if (el.tagName === 'SECTION' || (el.tagName === 'DETAILS' && el.classList.contains('etp-fold'))) {
        if (el.hasAttribute('data-no-fold') && !el.classList.contains('etf-page-node') && el.id !== 'etfAlgoDoc' && el.id !== 'globalGlossary') return;
        out.push(el);
      }
    });
    return out;
  }

  function init() {
    const path = location.pathname.replace(/\/+$/, '') || '/';
    if (path === '/m5' || path === '/index.html') return;

    const main = document.querySelector('main.wrap');
    if (!main || main.querySelector('.m5-masonry')) return;

    const cfg = PAGE_GROUPS[path];
    const skip = new Set((cfg && cfg.skipIds) || ['errBanner']);
    const foot = main.querySelector('footer.foot');
    const masonry = document.createElement('div');
    masonry.className = 'm5-masonry';
    masonry.setAttribute('data-no-fold', '1');

    const idToTile = new Map();
    const targetHash = (location.hash || '').replace(/^#/, '');
    const placed = new Set();

    function makeTile(g, nodes) {
      const unique = [];
      nodes.forEach((n) => {
        if (!n || placed.has(n)) return;
        if (n.id && skip.has(n.id)) return;
        placed.add(n);
        unique.push(n);
      });
      if (!unique.length) return;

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
        (g.sub ? `<span class="m5-tile-sub">${g.sub}</span>` : '') +
        `</div>`;

      const right = document.createElement('div');
      right.className = 'm5-tile-right';
      const visibleCount = unique.filter((n) => n.children.length > 0 || n.textContent.trim().length > 0).length || unique.length;
      const count = document.createElement('span');
      count.className = 'm5-tile-count';
      count.textContent = `${visibleCount} 模块`;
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

      unique.forEach((node, idx) => {
        cleanFoldClasses(node);
        const subNum = `${String(masonry.children.length + 1).padStart(2, '0')}-${idx + 1}`;
        const h = node.querySelector('h2, h3');
        const modTitle = node.getAttribute('data-fold-title') || node.getAttribute('data-node-title') || (h ? h.textContent.trim() : (node.id || `子模块 ${idx + 1}`));

        if (unique.length === 1 && !(node.tagName === 'DETAILS' && node.classList.contains('etf-page-node'))) {
          // 单模块瀑布流卡不再套一层子折叠栏，同时隐藏重复的内层 h2 标题
          if (h && (h.textContent.trim() === g.title || h.textContent.trim() === modTitle)) {
            h.classList.add('m5-dup-h2');
          }
          inner.appendChild(node);
        } else if (node.tagName === 'DETAILS' && node.classList.contains('etf-page-node')) {
          node.open = true;
          const sum = node.querySelector(':scope > summary');
          if (sum && !sum.querySelector('.m5-submod-num')) {
            const badge = document.createElement('span');
            badge.className = 'm5-submod-num';
            badge.textContent = subNum;
            sum.insertBefore(badge, sum.firstChild);
          }
          inner.appendChild(node);
        } else if (node.children.length === 0 && !node.textContent.trim()) {
          // 空锚点（如 #fed / #buybacks）直接保留在内部，不生成多余折叠栏
          inner.appendChild(node);
        } else {
          if (h && h.textContent.trim() === modTitle) h.classList.add('m5-dup-h2');
          const det = document.createElement('details');
          det.className = 'm5-submod';
          det.open = true;
          det.setAttribute('data-no-fold', '1');
          const sum = document.createElement('summary');
          sum.className = 'm5-submod-head';
          sum.innerHTML =
            `<span class="m5-submod-left"><span class="m5-submod-num">${subNum}</span><span class="m5-submod-title">${modTitle}</span></span>` +
            `<span class="m5-submod-toggle"></span>`;
          const body = document.createElement('div');
          body.className = 'm5-submod-body';
          body.appendChild(node);
          det.appendChild(sum);
          det.appendChild(body);
          det.addEventListener('toggle', () => {
            if (det.open) window.setTimeout(() => window.dispatchEvent(new Event('resize')), 120);
          });
          inner.appendChild(det);
        }

        if (node.id) idToTile.set(node.id, tile);
        node.querySelectorAll('[id]').forEach((child) => {
          if (!idToTile.has(child.id)) idToTile.set(child.id, tile);
        });
      });
      idToTile.set(g.id, tile);

      panel.appendChild(inner);
      tile.appendChild(head);
      tile.appendChild(panel);
      masonry.appendChild(tile);

      const openInitially = g.defaultOpen || (targetHash && idToTile.get(targetHash) === tile);
      if (openInitially) setTileOpen(tile, true);
      head.addEventListener('click', () => setTileOpen(tile, !tile.classList.contains('is-open')));
    }

    // 先快照当前页面全部内容模块，确保 100% 无损；单模块页面（如 /ashare）保持原宽屏展示不套瀑布流
    const allModules = collectDirectModules(main, skip);
    if (!cfg && allModules.length <= 1) return;

    if (cfg && cfg.groups) {
      cfg.groups.forEach((g) => {
        const nodes = g.ids.map(resolveModuleNode).filter(Boolean);
        makeTile(g, nodes);
      });
      // 兜底：把任何未在配置里列出的剩余模块也归入瀑布流，保证 0 丢失
      const leftovers = allModules.filter((n) => !placed.has(n));
      leftovers.forEach((sec, idx) => {
        const h2 = sec.querySelector('h2, h3');
        const title = sec.getAttribute('data-fold-title') || sec.getAttribute('data-node-title') || (h2 ? h2.textContent.trim() : (sec.id || `更多模块 ${idx + 1}`));
        makeTile({
          id: `siteExtra_${sec.id || idx}`,
          eyebrow: String(cfg.groups.length + idx + 1).padStart(2, '0'),
          title,
          sub: sec.getAttribute('data-fold-sub') || '',
          defaultOpen: false,
        }, [sec]);
      });
    } else {
      allModules.forEach((sec, i) => {
        const h2 = sec.querySelector('h2');
        const title = sec.getAttribute('data-fold-title') || sec.getAttribute('data-node-title') || (h2 ? h2.textContent.trim() : (sec.id || `模块 ${i + 1}`));
        const sub = sec.getAttribute('data-fold-sub') || '';
        makeTile({
          id: `siteTile_${sec.id || i}`,
          eyebrow: String(i + 1).padStart(2, '0'),
          title,
          sub,
          defaultOpen: i === 0,
        }, [sec]);
      });
    }

    if (!masonry.children.length) return;
    removeOnlyEmptySiteFoldShells(main);
    if (foot) main.insertBefore(masonry, foot);
    else main.appendChild(masonry);

    // 捕获 nav.js 异步追加的 #globalGlossary（指标口径与分析说明），统一收入瀑布流折叠卡
    function absorbLateGlossary() {
      const gl = main.querySelector(':scope > #globalGlossary, :scope > .global-glossary');
      if (!gl || placed.has(gl)) return;
      const docsTile = document.getElementById('etfGrpDocs');
      if (docsTile) {
        const inner = docsTile.querySelector('.m5-tile-inner');
        if (inner) {
          placed.add(gl);
          inner.appendChild(gl);
          const cnt = docsTile.querySelector('.m5-tile-count');
          if (cnt) cnt.textContent = `${inner.children.length} 模块`;
          return;
        }
      }
      const h3 = gl.querySelector('h3, h2');
      makeTile({
        id: 'siteGrpGlossary',
        eyebrow: 'DOCS',
        title: (h3 && h3.textContent.trim()) || '指标口径与分析说明',
        sub: '指标释义与口径',
        defaultOpen: false,
      }, [gl]);
    }
    absorbLateGlossary();
    const mo = new MutationObserver(() => absorbLateGlossary());
    mo.observe(main, { childList: true });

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
