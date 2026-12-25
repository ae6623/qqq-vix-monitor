'use strict';

/* 资金流与仓位 · CFTC 全球资产投机资金持仓共享组件（--cs-* 语义 token，单一来源）。
 * 数据契约：GET /api/cftc-speculative；全主题适配、手写 SVG、rAF hover 与缓存 rect。 */
(function initSiteCftcSpeculative(global) {
  if (global.SiteCftcSpeculative) return;

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function fmtInt(n) {
    if (n == null || !Number.isFinite(Number(n))) return '--';
    return String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function fmtSigned(n) {
    if (n == null || !Number.isFinite(Number(n))) return '--';
    const v = Math.round(Number(n));
    return `${v > 0 ? '+' : ''}${fmtInt(v)}`;
  }

  function fmtAsOf(d) {
    const s = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.replace(/-/g, '.') : '--';
  }

  function fmtShortDate(d) {
    const s = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(5, 7)}.${s.slice(8, 10)}` : '--';
  }

  function fmtAxisDate(d) {
    const s = String(d || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(2, 4)}.${s.slice(5, 7)}.${s.slice(8, 10)}` : '';
  }

  function pctCell(v, hasFiveYearPct) {
    if (!hasFiveYearPct || v == null || !Number.isFinite(Number(v))) return { text: '—', na: true };
    return { text: `${Number(v).toFixed(1)}%`, na: false };
  }

  const GROUP_EYEBROWS = {
    financial: 'TFF FUTURES ONLY · LEVERAGED FUNDS',
    commodity: 'DISAGGREGATED FUTURES ONLY · MANAGED MONEY',
  };

  function normalizeGroups(snap) {
    const raw = Array.isArray(snap && snap.groups) ? snap.groups : [];
    const groups = raw
      .filter((g) => g && typeof g === 'object')
      .map((g, idx) => ({
        id: String(g.id || `group-${idx}`),
        label: String(g.label || g.id || ''),
        scopeNote: String(g.scopeNote || ''),
        items: Array.isArray(g.items) ? g.items.filter((it) => it && typeof it === 'object') : [],
      }));
    if (groups.length) return groups;
    const items = Array.isArray(snap && snap.items) ? snap.items.filter((it) => it && typeof it === 'object') : [];
    if (!items.length) return [];
    return [{
      id: 'financial',
      label: '金融资产',
      scopeNote: snap && snap.scope ? `口径与来源：${snap.scope}` : '',
      items,
    }];
  }

  function eyebrowFor(groups, active) {
    const visible = active === 'all' ? groups : groups.filter((g) => g.id === active);
    const tags = visible.map((g) => GROUP_EYEBROWS[g.id]).filter(Boolean);
    return tags.length ? `CFTC · ${tags.join(' + ')}` : 'CFTC · FUTURES ONLY';
  }

  function filtersHtml(groups, active) {
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    const btn = (id, label, count) => `<button type="button" class="cs-filter-btn${active === id ? ' is-active' : ''}" data-cs-filter="${esc(id)}" role="tab" aria-selected="${active === id ? 'true' : 'false'}">${esc(label)} <span class="cs-filter-count">(${count})</span></button>`;
    const parts = [btn('all', '全部', total)];
    for (const g of groups) parts.push(btn(g.id, g.label || g.id, g.items.length));
    return `<div class="cs-filters" role="tablist" aria-label="CFTC 分组筛选">${parts.join('')}</div>`;
  }

  function cardHtml(it, idx) {
    const has5 = it.hasFiveYearPct === true;
    const pct = it.pct5y || {};
    const long = Number(it.long) || 0;
    const short = Number(it.short) || 0;
    const net = Number(it.net) || 0;
    const dLong = Number(it.dLong) || 0;
    const dShort = Number(it.dShort) || 0;
    const dNet = Number(it.dNet) || 0;
    const maxAbs = Math.max(Math.abs(dLong), Math.abs(dShort), 1);
    const barWidth = (v) => Math.min(50, (Math.abs(v) / maxAbs) * 50);
    const lw = barWidth(dLong);
    const sw = barWidth(dShort);
    const longStyle = `left:${dLong >= 0 ? 50 : 50 - lw}%;width:${lw}%`;
    const shortStyle = `left:${dShort >= 0 ? 50 : 50 - sw}%;width:${sw}%`;
    const pLong = pctCell(pct.long, has5);
    const pShort = pctCell(pct.short, has5);
    const pNet = pctCell(pct.net, has5);
    const chartBadge = has5 && pct.net != null
      ? `<span class="cs-chart-badge">净头寸5年分位 ${Number(pct.net).toFixed(1)}%</span>`
      : '<span class="cs-chart-badge is-muted">口径调整，分位暂缺</span>';

    return `<article class="cs-card" data-cs-asset="${esc(it.id || '')}">
      <div class="cs-card-head">
        <div class="cs-asset-info">
          <div class="cs-asset-name">${esc(it.name || '')}</div>
          <div class="cs-asset-sub">${esc(it.subName || '')}<span class="cs-code">${esc(it.contractCode || '')}</span></div>
          <div class="cs-verdict">${esc(it.verdict || '--')}</div>
          <div class="cs-subnote">${esc(it.subNote || '')}</div>
        </div>
        <div class="cs-net-kpi">
          <div class="cs-kpi-label">本期净头寸 <span>手</span></div>
          <div class="cs-kpi-val">${esc(fmtInt(net))}</div>
        </div>
      </div>

      <div class="cs-sec cs-sec-delta">
        <div class="cs-sec-head">
          <div class="cs-sec-title"><span class="cs-sec-num">01</span> 净头寸变化拆解</div>
          <div class="cs-sec-unit">单位：手</div>
        </div>
        <div class="cs-delta-axis">
          <span></span>
          <div class="cs-axis-pair"><span>← 减仓 (−)</span><span>增仓 (+) →</span></div>
          <span></span>
        </div>
        <div class="cs-delta-row">
          <div class="cs-delta-name"><span class="cs-dot cs-dot-long"></span>多头 <span class="cs-delta-code">Δ多</span></div>
          <div class="cs-delta-track">
            <span class="cs-zero-axis"></span>
            <span class="cs-delta-bar cs-bar-long${dLong < 0 ? ' is-neg' : ''}${dLong === 0 ? ' is-zero' : ''}" style="${longStyle}"></span>
          </div>
          <div class="cs-delta-val cs-val-long">${esc(fmtSigned(dLong))}</div>
        </div>
        <div class="cs-delta-row">
          <div class="cs-delta-name"><span class="cs-dot cs-dot-short"></span>空头 <span class="cs-delta-code">Δ空</span></div>
          <div class="cs-delta-track">
            <span class="cs-zero-axis"></span>
            <span class="cs-delta-bar cs-bar-short${dShort < 0 ? ' is-neg' : ''}${dShort === 0 ? ' is-zero' : ''}" style="${shortStyle}"></span>
          </div>
          <div class="cs-delta-val cs-val-short">${esc(fmtSigned(dShort))}</div>
        </div>
        <div class="cs-delta-check">Δ净 = Δ多 − Δ空 = <strong class="cs-check-val">${esc(fmtSigned(dNet))}</strong></div>
      </div>

      <div class="cs-sec cs-sec-detail">
        <div class="cs-sec-head">
          <div class="cs-sec-title"><span class="cs-sec-num">02</span> 持仓明细</div>
          <div class="cs-sec-unit">单位：手</div>
        </div>
        <div class="cs-table-wrap">
          <table class="cs-table">
            <thead>
              <tr><th>项目</th><th>本期持仓</th><th>较上期</th><th>5年分位</th></tr>
            </thead>
            <tbody>
              <tr class="cs-row-long">
                <td class="cs-row-label"><span class="cs-dot cs-dot-long"></span>多头</td>
                <td>${esc(fmtInt(long))}</td>
                <td>${esc(fmtSigned(dLong))}</td>
                <td${pLong.na ? ' class="cs-na"' : ''}>${esc(pLong.text)}</td>
              </tr>
              <tr class="cs-row-short">
                <td class="cs-row-label"><span class="cs-dot cs-dot-short"></span>空头</td>
                <td>${esc(fmtInt(short))}</td>
                <td>${esc(fmtSigned(dShort))}</td>
                <td${pShort.na ? ' class="cs-na"' : ''}>${esc(pShort.text)}</td>
              </tr>
              <tr class="cs-row-net">
                <td class="cs-row-label"><span class="cs-dot cs-dot-net"></span>净头寸</td>
                <td>${esc(fmtInt(net))}</td>
                <td>${esc(fmtSigned(dNet))}</td>
                <td${pNet.na ? ' class="cs-na"' : ''}>${esc(pNet.text)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="cs-sec cs-sec-chart">
        <div class="cs-sec-head">
          <div class="cs-sec-title"><span class="cs-sec-num">03</span> 最近 52 周净头寸</div>
          ${chartBadge}
        </div>
        <div class="cs-chart-host" data-cs-chart="${esc(idx)}">
          <div class="cs-chart-empty">图表加载中…</div>
        </div>
        <div class="cs-sec-unit cs-chart-unit">纵轴单位：万手</div>
      </div>
    </article>`;
  }

  function notesHtml() {
    return `<div class="cs-notes">
      <div class="cs-note-row"><span class="cs-note-k">读图：</span><span>红=多头，青=空头，蓝=净头寸。变化 + 为增仓，− 为减仓。分位按近 5 年各期报告计算。</span></div>
      <div class="cs-note-row"><span class="cs-note-k">说明：</span><span>各分组投机口径与数据来源见组内注脚；净头寸 = 多头 − 空头，仅期货 (Futures Only)。</span></div>
      <div class="cs-note-brand">Palm Data Note</div>
    </div>`;
  }

  function buildChart(host, item) {
    const rawPts = Array.isArray(item.hist52) ? item.hist52.filter((p) => p && /^\d{4}-\d{2}-\d{2}$/.test(String(p.d || '')) && Number.isFinite(Number(p.net))) : [];
    if (!rawPts.length) {
      host.innerHTML = '<div class="cs-chart-empty">暂无 52 周历史数据</div>';
      host._csState = null;
      return;
    }
    const width = Math.max(210, Math.round(host.clientWidth || 300));
    const H = 164;
    const pad = { l: 40, r: 12, t: 16, b: 24 };
    const innerW = width - pad.l - pad.r;
    const innerH = H - pad.t - pad.b;
    const vals = rawPts.map((p) => Number(p.net) / 10000);
    let min = Math.min(...vals, 0);
    let max = Math.max(...vals, 0);
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;
    const lo = min - span * 0.08;
    const hi = max + span * 0.08;
    const yOf = (v) => pad.t + ((hi - v) / (hi - lo)) * innerH;
    const xOf = (i) => (rawPts.length === 1 ? pad.l + innerW / 2 : pad.l + (i / (rawPts.length - 1)) * innerW);
    const points = rawPts.map((p, i) => {
      const v = Number(p.net) / 10000;
      return { x: xOf(i), y: yOf(v), raw: p };
    });
    const linePath = points.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const baseY = (pad.t + innerH).toFixed(1);
    const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)},${baseY} L ${points[0].x.toFixed(1)},${baseY} Z`;
    const y0 = yOf(0);
    const ticks = [hi, (hi + lo) / 2, lo].map((v) => ({ v, y: yOf(v), label: v.toFixed(1) }));
    const first = rawPts[0];
    const last = rawPts[rawPts.length - 1];
    const mid = rawPts[Math.floor((rawPts.length - 1) / 2)];
    const midX = points[Math.floor((points.length - 1) / 2)].x;
    const lastP = points[points.length - 1];
    const gridSvg = ticks.map((t) => (
      `<line x1="${pad.l}" y1="${t.y.toFixed(1)}" x2="${width - pad.r}" y2="${t.y.toFixed(1)}" class="cs-grid-line"></line>` +
      `<text x="${pad.l - 6}" y="${(t.y + 3).toFixed(1)}" text-anchor="end" class="cs-axis-label">${esc(t.label)}</text>`
    )).join('');
    const svg = `<svg class="cs-chart-svg" viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" role="img" aria-label="${esc(item.name || '')} 最近52周净头寸折线图，单位万手">
      ${gridSvg}
      <text x="${pad.l}" y="10" class="cs-unit-label">万手</text>
      <line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${pad.t + innerH}" class="cs-axis-line"></line>
      <line x1="${pad.l}" y1="${y0.toFixed(1)}" x2="${width - pad.r}" y2="${y0.toFixed(1)}" class="cs-zero-line"></line>
      <path d="${areaPath}" class="cs-area"></path>
      <path d="${linePath}" class="cs-line"></path>
      <circle cx="${lastP.x.toFixed(1)}" cy="${lastP.y.toFixed(1)}" r="3" class="cs-last-dot"></circle>
      <line x1="0" y1="${pad.t}" x2="0" y2="${pad.t + innerH}" class="cs-cross-line" style="display:none"></line>
      <circle cx="0" cy="0" r="4" class="cs-cross-dot" style="display:none"></circle>
      <text x="${pad.l}" y="${H - 6}" text-anchor="start" class="cs-x-label">${esc(fmtAxisDate(first.d))}</text>
      <text x="${midX.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="cs-x-label">${esc(fmtAxisDate(mid.d))}</text>
      <text x="${width - pad.r}" y="${H - 6}" text-anchor="end" class="cs-x-label">${esc(fmtAxisDate(last.d))}</text>
    </svg><div class="cs-tip" role="status" aria-live="polite"></div>`;
    host.innerHTML = svg;

    const state = {
      width,
      height: H,
      points,
      rect: null,
      raf: 0,
      pendingX: null,
      active: -1,
    };
    host._csState = state;

    const crossLine = host.querySelector('.cs-cross-line');
    const crossDot = host.querySelector('.cs-cross-dot');
    const tip = host.querySelector('.cs-tip');

    const hide = () => {
      if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
      state.pendingX = null;
      state.active = -1;
      if (crossLine) crossLine.style.display = 'none';
      if (crossDot) crossDot.style.display = 'none';
      if (tip) tip.style.display = 'none';
    };

    const updateAt = (clientX) => {
      if (!state.rect) state.rect = host.getBoundingClientRect();
      const rect = state.rect;
      if (!rect.width) return;
      const vbX = ((clientX - rect.left) / rect.width) * width;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < points.length; i++) {
        const d = Math.abs(points[i].x - vbX);
        if (d < bestDist) { bestDist = d; best = i; }
      }
      if (best === state.active) return;
      state.active = best;
      const p = points[best];
      const raw = p.raw;
      if (crossLine) {
        crossLine.setAttribute('x1', p.x.toFixed(1));
        crossLine.setAttribute('x2', p.x.toFixed(1));
        crossLine.style.display = '';
      }
      if (crossDot) {
        crossDot.setAttribute('cx', p.x.toFixed(1));
        crossDot.setAttribute('cy', p.y.toFixed(1));
        crossDot.style.display = '';
      }
      if (!tip) return;
      tip.innerHTML = `<div class="cs-tip-date">${esc(String(raw.d || ''))}</div>
        <div class="cs-tip-row cs-tip-long"><span class="cs-tip-k">多头</span><span class="cs-tip-v">${esc(fmtInt(raw.long))}</span></div>
        <div class="cs-tip-row cs-tip-short"><span class="cs-tip-k">空头</span><span class="cs-tip-v">${esc(fmtInt(raw.short))}</span></div>
        <div class="cs-tip-row cs-tip-net"><span class="cs-tip-k">净头寸</span><span class="cs-tip-v">${esc(fmtSigned(raw.net))}</span></div>
        <div class="cs-tip-row cs-tip-oi"><span class="cs-tip-k">未平仓量</span><span class="cs-tip-v">${esc(fmtInt(raw.oi))}</span></div>`;
      tip.style.display = 'block';
      const hostW = host.clientWidth || rect.width || width;
      const tipW = tip.offsetWidth || 150;
      let left = p.x / width > 0.56 ? (p.x / width) * hostW - tipW - 10 : (p.x / width) * hostW + 10;
      left = Math.max(4, Math.min(left, Math.max(4, hostW - tipW - 4)));
      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = '4px';
    };

    const schedule = (clientX) => {
      state.pendingX = clientX;
      if (state.raf) return;
      state.raf = requestAnimationFrame(() => {
        state.raf = 0;
        const x = state.pendingX;
        state.pendingX = null;
        if (x != null) updateAt(x);
      });
    };

    host.onpointerenter = () => { state.rect = null; };
    host.onpointerdown = (e) => {
      state.rect = host.getBoundingClientRect();
      schedule(e.clientX);
    };
    host.onpointermove = (e) => {
      if (e.pointerType === 'touch' && e.buttons === 0) return;
      schedule(e.clientX);
    };
    host.onpointerleave = (e) => {
      if (e.pointerType === 'touch') return;
      hide();
    };
    host.onpointerup = (e) => {
      if (e.pointerType === 'touch') setTimeout(hide, 1800);
    };
    host.onpointercancel = hide;
  }

  function invalidateRects() {
    document.querySelectorAll('.cs-chart-host').forEach((h) => {
      if (h._csState) h._csState.rect = null;
    });
  }
  if (global.addEventListener) {
    global.addEventListener('scroll', invalidateRects, { passive: true, capture: true });
    global.addEventListener('resize', invalidateRects);
  }

  const roMap = new WeakMap();

  function render(containerEl, data, opts) {
    if (!containerEl) return;
    const snap = data || {};
    containerEl._csData = snap;
    const groups = normalizeGroups(snap);
    const totalItems = groups.reduce((n, g) => n + g.items.length, 0);
    const available = new Set(['all', ...groups.map((g) => g.id)]);
    const active = available.has(containerEl._csGroupFilter) ? containerEl._csGroupFilter : 'all';
    containerEl._csGroupFilter = active;

    const prevRo = roMap.get(containerEl);
    if (prevRo) { try { prevRo.disconnect(); } catch { /* ignore */ } }

    const head = `<div class="cs-head">
      <div class="cs-title-wrap">
        <div class="cs-eyebrow">${esc(eyebrowFor(groups, active))}</div>
        <h3 class="cs-title">CFTC | 全球资产投机资金持仓</h3>
        <div class="cs-subtitle">
          <span>持仓截至 ${esc(fmtAsOf(snap.asOf))}</span>
          <span class="cs-dot-sep">·</span>
          <span>较上期 ${esc(fmtShortDate(snap.prevDate))}</span>
          <span class="cs-dot-sep">·</span>
          <span>仅期货 (Futures Only)</span>
          ${snap.stale ? '<span class="cs-stale-chip">缓存数据</span>' : ''}
        </div>
      </div>
      <div class="cs-legend" aria-label="图例">
        <span class="cs-legend-item"><span class="cs-swatch cs-swatch-long"></span>红色 多头</span>
        <span class="cs-legend-item"><span class="cs-swatch cs-swatch-short"></span>青色 空头</span>
        <span class="cs-legend-item"><span class="cs-swatch cs-swatch-net"></span>蓝色 净头寸</span>
      </div>
    </div>`;

    const chartItems = [];
    let body;
    if (!totalItems) {
      const err = Array.isArray(snap.errors) && snap.errors.length ? snap.errors[0] : '数据源暂不可用，请稍后刷新重试。';
      body = `<div class="cs-empty"><div class="cs-empty-title">暂无 CFTC 投机持仓数据</div><div class="cs-empty-sub">${esc(err)}</div></div>`;
    } else {
      const visibleGroups = active === 'all' ? groups : groups.filter((g) => g.id === active);
      const sections = visibleGroups.map((g) => {
        const cards = g.items.map((it) => {
          const idx = chartItems.length;
          chartItems.push(it);
          return cardHtml(it, idx);
        }).join('');
        const content = g.items.length
          ? `<div class="cs-grid">${cards}</div>`
          : '<div class="cs-group-empty">该分组暂无可用数据</div>';
        const scope = g.scopeNote ? `<div class="cs-group-scope">${esc(g.scopeNote)}</div>` : '';
        return `<section class="cs-group-section" data-cs-group="${esc(g.id)}" aria-label="${esc(g.label || g.id)}">
          <div class="cs-group-head">
            <div class="cs-group-title">${esc(g.label || g.id)}</div>
            <div class="cs-group-count">${g.items.length} 项</div>
          </div>
          ${content}
          ${scope}
        </section>`;
      }).join('');
      const filters = groups.length > 1 ? filtersHtml(groups, active) : '';
      body = `${filters}<div class="cs-groups">${sections}</div>`;
    }
    containerEl.innerHTML = `<div class="cs-root" data-cs-root="1">${head}${body}${notesHtml()}</div>`;

    containerEl.querySelectorAll('.cs-filter-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.csFilter || 'all';
        if (next === containerEl._csGroupFilter) return;
        containerEl._csGroupFilter = next;
        render(containerEl, containerEl._csData, { focusFilter: true });
      });
    });
    if (opts && opts.focusFilter) {
      const activeBtn = containerEl.querySelector('.cs-filter-btn.is-active');
      if (activeBtn) activeBtn.focus();
    }

    const hosts = Array.from(containerEl.querySelectorAll('.cs-chart-host'));
    if (!hosts.length) return;

    const drawHost = (host, item) => {
      buildChart(host, item);
    };
    hosts.forEach((host) => {
      const idx = Number(host.dataset.csChart);
      const item = chartItems[idx];
      if (!item) return;
      drawHost(host, item);
    });

    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const host = entry.target;
          const idx = Number(host.dataset.csChart);
          const item = chartItems[idx];
          if (!item) continue;
          const w = Math.round(host.clientWidth || 0);
          const cur = host._csState && host._csState.width;
          if (w >= 210 && cur && Math.abs(w - cur) > 1) drawHost(host, item);
        }
      });
      hosts.forEach((host) => ro.observe(host));
      roMap.set(containerEl, ro);
    }
  }

  global.SiteCftcSpeculative = { render };
})(window);
