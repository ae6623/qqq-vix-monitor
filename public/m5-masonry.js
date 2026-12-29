'use strict';

/* 策略风控 (/m5) 瀑布流分组折叠与平滑展开控制器
 * - 不改动任何子模块 DOM id，仅在页面初始化时按分析师视角归组到 6 张瀑布流卡片中。
 * - 支持 hash 锚点（如 /m5#volVerdictCard、/m5#leadVerdict）自动展开并滚动定位。
 */
(function () {
  if (typeof window === 'undefined' || !document.querySelector('main.wrap')) return;

  const GROUPS = [
    {
      id: 'm5GroupChandong',
      eyebrow: '01 · BUY / SELL',
      title: '量化 · 美股买卖点分析系统',
      sub: '周/日/30F 三周期共振 · 相似 K 线形态推演 · 主力红线',
      ids: ['m5ChandongSignal'],
      defaultOpen: true,
    },
    {
      id: 'm5GroupStrategyLab',
      eyebrow: '02 · STRATEGY LAB',
      title: '多策略回测与实盘加减仓引擎',
      sub: '26 套量化策略 · 精准触发价 · 实盘加减仓',
      ids: ['m5StrategyLab'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupStructure',
      eyebrow: '03 · INTERNALS',
      title: '市场结构与领先板块',
      sub: 'SOXX/SOXL · Mag7+MU · 广度 · 风格因子',
      ids: ['leadSemi', 'leadMag7', 'leadBreadth', 'leadStyle'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupVerdict',
      eyebrow: '04 · VERDICT & EXEC',
      title: '总控结论 · 信号灯与仓位执行',
      sub: '结论 · 五维灯 · 触发价与安全池 · 回补路径 · 五档仓位 · 盘前告警',
      ids: ['m5Hero', 'm5Levels', 'm5Paths', 'm5Tiers', 'm5VolAlerts'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupVol',
      eyebrow: '05 · VOLATILITY',
      title: '波动率与情绪全景',
      sub: 'CNN 恐惧贪婪 · 实时波动率 · 风控状态 · VIX 叠加 · 期限结构 · 告警规则',
      ids: ['fngHero', 'pulse', 'volVerdictCard', 'volOverlay', 'volCards', 'volTerm', 'volIntraday', 'volAlerts', 'volRules'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupLeading',
      eyebrow: '06 · LEADING & MACRO',
      title: '纳指先行 · 撤退雷达与宏观动态',
      sub: '四维先行 · 撤退雷达 · 驱动力拆解 · MA200 · 宏观三灯 · 金融 AI 动态',
      ids: ['leadVerdict', 'm5RetreatRadar', 'm5RallyDriver', 'm5Charts', 'm5Macro', 'volNews', 'globalGlossary'],
      defaultOpen: false,
    },
  ];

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
      window.setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 220);
    }
  }

  function init() {
    const main = document.querySelector('main.wrap');
    if (!main || main.querySelector('.m5-masonry')) return;

    const foot = main.querySelector('footer.foot');
    const masonry = document.createElement('div');
    masonry.className = 'm5-masonry';
    masonry.id = 'm5Masonry';
    masonry.setAttribute('data-no-fold', '1');

    const idToTile = new Map();
    const targetHash = (location.hash || '').replace(/^#/, '');

    GROUPS.forEach((g) => {
      const nodes = g.ids.map((id) => document.getElementById(id)).filter(Boolean);
      if (!nodes.length) return;

      const tile = document.createElement('section');
      tile.className = 'm5-tile';
      tile.id = g.id;
      tile.setAttribute('data-no-fold', '1');

      const head = document.createElement('button');
      head.type = 'button';
      head.className = 'm5-tile-head';
      head.setAttribute('aria-expanded', 'false');

      const meta = document.createElement('div');
      meta.className = 'm5-tile-meta';
      meta.innerHTML =
        `<span class="m5-tile-eyebrow">${g.eyebrow}</span>` +
        `<h2 class="m5-tile-title">${g.title}</h2>` +
        `<span class="m5-tile-sub">${g.sub}</span>`;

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

      head.appendChild(meta);
      head.appendChild(right);

      const panel = document.createElement('div');
      panel.className = 'm5-tile-panel';
      const inner = document.createElement('div');
      inner.className = 'm5-tile-inner';

      nodes.forEach((node, idx) => {
        node.querySelectorAll('.site-fold-dup').forEach((el) => el.classList.remove('site-fold-dup'));
        node.querySelectorAll('.site-fold-head-empty').forEach((el) => el.classList.remove('site-fold-head-empty'));
        node.querySelectorAll('.site-fold-head-keep').forEach((el) => el.classList.remove('site-fold-head-keep'));

        const h = node.querySelector('h2, h3');
        const modTitle = node.getAttribute('data-fold-title') || (h ? h.textContent.trim() : (node.id || `子模块 ${idx + 1}`));
        if (nodes.length === 1) {
          // 单模块直接提升至一级瀑布流卡，零多余子嵌套
          if (h && (h.textContent.trim() === g.title || h.textContent.trim() === modTitle)) h.classList.add('m5-dup-h2');
          inner.appendChild(node);
          idToTile.set(node.id, tile);
          return;
        }
        const subNum = `${String(masonry.children.length + 1).padStart(2, '0')}-${idx + 1}`;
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
        idToTile.set(node.id, tile);
      });
      idToTile.set(g.id, tile);

      panel.appendChild(inner);
      tile.appendChild(head);
      tile.appendChild(panel);
      masonry.appendChild(tile);

      const openInitially = g.defaultOpen || (targetHash && (targetHash === g.id || g.ids.includes(targetHash)));
      if (openInitially) setTileOpen(tile, true);

      head.addEventListener('click', () => {
        const next = !tile.classList.contains('is-open');
        setTileOpen(tile, next);
      });
    });

    // 严格只清理 site-module-fold.js 生成的空折叠壳（避免出现空的「模块 1..N」）
    Array.from(main.querySelectorAll(':scope > details.site-fold-node')).forEach((det) => {
      const body = det.querySelector(':scope > .site-fold-body');
      if (body && body.children.length === 0) {
        det.remove();
      }
    });

    if (foot) {
      main.insertBefore(masonry, foot);
    } else {
      main.appendChild(masonry);
    }

    if (targetHash && idToTile.has(targetHash)) {
      const targetEl = document.getElementById(targetHash);
      if (targetEl) {
        setTileOpen(idToTile.get(targetHash), true);
        window.setTimeout(() => targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' }), 260);
      }
    }

    window.addEventListener('hashchange', () => {
      const h = (location.hash || '').replace(/^#/, '');
      if (h && idToTile.has(h)) {
        setTileOpen(idToTile.get(h), true);
        const el = document.getElementById(h);
        if (el) window.setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'start' }), 260);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
