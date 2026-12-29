'use strict';

/* 策略风控 (/m5) 瀑布流分组折叠与平滑展开控制器
 * - 不改动任何子模块 DOM id，仅在页面初始化时按分析师视角归组到 6 张瀑布流卡片中。
 * - 支持 hash 锚点（如 /m5#volVerdictCard、/m5#leadVerdict）自动展开并滚动定位。
 */
(function () {
  if (typeof window === 'undefined' || !document.querySelector('main.wrap')) return;

  const GROUPS = [
    {
      id: 'm5GroupVerdict',
      eyebrow: '01 · VERDICT & LIGHTS',
      title: '总控结论与信号灯',
      sub: '今日结论 · 目标仓位 · 五维信号灯 · 市场脉搏 · 盘前风控告警',
      ids: ['m5Hero', 'pulse', 'm5VolAlerts'],
      defaultOpen: true,
    },
    {
      id: 'm5GroupVol',
      eyebrow: '02 · VOLATILITY & SENTIMENT',
      title: '波动率与情绪全景（已合并）',
      sub: '四维风控状态 · CNN 恐惧贪婪 · VIX×QQQ 叠加 · 期限结构 · 日内波动 · 告警与规则',
      ids: ['volVerdictCard', 'fngHero', 'volOverlay', 'volCards', 'volTerm', 'volIntraday', 'volAlerts', 'volRules'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupLeading',
      eyebrow: '03 · LEADING & REGIME',
      title: '纳指先行与风险环境',
      sub: 'QQQ 四维先行预判 · 反弹撤退雷达 · 上涨驱动力拆解',
      ids: ['leadVerdict', 'm5RetreatRadar', 'm5RallyDriver'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupQuant',
      eyebrow: '04 · QUANT & EXECUTION',
      title: '量化信号与策略执行',
      sub: '三周期共振买卖点 · 24 套策略回测 · 触发价与安全池 · 回补路径与五档仓位',
      ids: ['m5ChandongSignal', 'm5StrategyLab', 'm5Levels', 'm5Paths', 'm5Tiers'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupStructure',
      eyebrow: '05 · INTERNALS & LEADERSHIP',
      title: '市场结构与领先板块',
      sub: '半导体先锋 SOXX/SOXL · Mag7+MU 站位 · 内部广度 · 风格因子轮动',
      ids: ['leadSemi', 'leadMag7', 'leadBreadth', 'leadStyle'],
      defaultOpen: false,
    },
    {
      id: 'm5GroupMacro',
      eyebrow: '06 · CHARTS, MACRO & NEWS',
      title: '均线宏观与动态归因',
      sub: 'QQQ 价格 vs MA200 · TQQQ 波动率 · 宏观三灯 · 最新金融与 AI 动态',
      ids: ['m5Charts', 'm5Macro', 'volNews'],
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

      nodes.forEach((node) => {
        node.querySelectorAll('.site-fold-dup').forEach((el) => el.classList.remove('site-fold-dup'));
        node.querySelectorAll('.site-fold-head-empty').forEach((el) => el.classList.remove('site-fold-head-empty'));
        node.querySelectorAll('.site-fold-head-keep').forEach((el) => el.classList.remove('site-fold-head-keep'));
        inner.appendChild(node);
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

    // 清理 site-module-fold.js 提前生成的空折叠壳（避免出现空的「模块 1..13」）
    Array.from(main.querySelectorAll(':scope > details.etp-fold.etp-node-fold')).forEach((det) => {
      const body = det.querySelector(':scope > .site-fold-body');
      if (!body || !body.querySelector('section, .card, table, svg, canvas')) {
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
