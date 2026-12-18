// 全站共享图表组件 SiteChart：line / bars / funnel + 统一尺寸配置与即时 tooltip
(function () {
  'use strict';
  if (window.SiteChart) return;

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function cssVar(name, fallback) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue(name);
    const s = String(raw || '').trim();
    return s || fallback;
  }

  function px(name, fallback) {
    const s = cssVar(name, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : fallback;
  }

  function config() {
    return {
      height: px('--chart-height', 164),
      mainHeight: px('--chart-main-height', 270),
      tickFont: px('--chart-tick-font', 10),
      axisFont: px('--chart-axis-font', 11),
      labelFont: px('--chart-label-font', 11),
      legendFont: px('--chart-legend-font', 10.5),
      ml: px('--chart-ml', 40),
      mr: px('--chart-mr', 10),
      mt: px('--chart-mt', 14),
      mb: px('--chart-mb', 26),
    };
  }

  function theme() {
    return {
      grid: cssVar('--chart-grid', 'rgba(148,163,184,0.14)'),
      axis: cssVar('--chart-axis', '#64748b'),
      tooltipBg: cssVar('--chart-tooltip-bg', '#111827'),
      tooltipBorder: cssVar('--chart-tooltip-border', 'rgba(148,163,184,0.25)'),
      tooltipText: cssVar('--chart-tooltip-text', '#f8fafc'),
      crosshair: cssVar('--chart-crosshair', 'rgba(148,163,184,0.35)'),
    };
  }

  function tip(container, selector, htmlOf) {
    if (!container) return;
    container.style.position = 'relative';
    let box = container.querySelector(':scope > .sc-chart-tip');
    if (!box) {
      box = document.createElement('div');
      box.className = 'sc-chart-tip';
      container.appendChild(box);
    }
    const place = (clientX, clientY, html) => {
      box.innerHTML = html;
      box.style.display = 'block';
      const cr = container.getBoundingClientRect();
      const tw = box.offsetWidth || 160;
      const th = box.offsetHeight || 60;
      let left = clientX - cr.left + 12;
      if (left + tw > cr.width - 4) left = Math.max(4, clientX - cr.left - tw - 12);
      let top = clientY - cr.top - th - 10;
      if (top < 4) top = clientY - cr.top + 14;
      box.style.left = left + 'px';
      box.style.top = top + 'px';
    };
    container.querySelectorAll(selector).forEach((el) => {
      const show = (ev) => {
        const html = htmlOf(el);
        if (!html) return;
        place(ev.clientX, ev.clientY, html);
      };
      el.addEventListener('mousemove', show);
      el.addEventListener('mouseenter', show);
      el.addEventListener('touchstart', (ev) => {
        if (!ev.touches || !ev.touches[0]) return;
        const html = htmlOf(el);
        if (html) place(ev.touches[0].clientX, ev.touches[0].clientY, html);
      }, { passive: true });
      el.addEventListener('mouseleave', () => { box.style.display = 'none'; });
    });
  }

  function fmtPct(v, showPlus, unit) {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    const s = Number(v).toFixed(2) + (unit == null ? '%' : unit);
    return showPlus && v > 0 ? '+' + s : s;
  }

  // 容器宽度变化（首屏布局落定、窗口缩放、主题切换）后按真实宽度重建 viewBox，避免拉伸变形
  function autoRelayout(container, render, width) {
    if (typeof ResizeObserver === 'undefined') return;
    container._scW = width;
    container._scRelayout = render;
    if (container._scRO) return;
    container._scRO = new ResizeObserver(() => {
      const fn = container._scRelayout;
      if (!fn) return;
      const w = container.clientWidth || 0;
      if (w > 0 && Math.abs(w - (container._scW || 0)) > 1) fn();
    });
    container._scRO.observe(container);
  }

  function line(container, opts) {
    if (!container) return;
    const CZ = window.ChartZoom;
    const cfg = config();
    const th = opts.theme || theme();
    const {
      dates,
      fullDates,
      seriesList,
      ySuffix = '%',
      showPlus = true,
      zeroLine = true,
      height = cfg.mainHeight,
    } = opts;

    const n = Array.isArray(dates) ? dates.length : 0;
    if (!(n > 1) || !Array.isArray(seriesList) || !seriesList.length) {
      container.innerHTML = '<div class="chart-empty">暂无足够历史数据</div>';
      return;
    }
    const czState = CZ ? CZ.state(container) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const baseKey = `sitechart:${n}:${dates[0]}:${dates[n - 1]}:${ySuffix}:${showPlus ? 1 : 0}:${zeroLine ? 1 : 0}`;
    if (CZ) CZ.ensureBase(container, baseKey);
    const vr = CZ ? CZ.view(n, czState, 6) : { vs: 0, ve: n - 1, span: n, zoom: 1 };
    const vs = vr.vs;
    const ve = vr.ve;
    const span = Math.max(1, ve - vs);
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;

    const allVals = [];
    seriesList.forEach((s) => {
      for (let i = vs; i <= ve; i++) {
        const v = s.values ? s.values[i] : undefined;
        if (typeof v === 'number' && Number.isFinite(v)) allVals.push(v);
      }
    });
    if (!allVals.length) {
      container.innerHTML = '<div class="chart-empty">暂无足够历史数据</div>';
      return;
    }

    const rawMin = Math.min(...allVals);
    const rawMax = Math.max(...allVals);
    const pad = Math.max((rawMax - rawMin) * 0.12, 1);
    const minY = rawMin - pad;
    const maxY = rawMax + pad;

    const W = Math.max(1, Math.round(container.clientWidth || 680));
    const M = { top: 16, right: 16, bottom: 28, left: 48 };
    const baseH = Math.max(Math.round(height), 160);
    const basePlotH = Math.max(40, baseH - M.top - M.bottom);
    const H = Math.round(M.top + M.bottom + basePlotH * yZoom);
    const iw = W - M.left - M.right;
    const ih = H - M.top - M.bottom;

    const xOf = (i) => M.left + (span <= 0 ? iw / 2 : ((i - vs) / span) * iw);
    const yOf = (v) => M.top + ((maxY - v) / (maxY - minY)) * ih;

    const yTicks = [];
    for (let k = 0; k <= 4; k++) yTicks.push(minY + ((maxY - minY) * k) / 4);

    const xTickCount = W < 440 ? 4 : 6;
    const xTickIndices = [];
    for (let k = 0; k < xTickCount; k++) xTickIndices.push(Math.round(vs + (k / (xTickCount - 1)) * span));

    let svg = `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="折线趋势图">`;
    yTicks.forEach((val) => {
      const y = yOf(val).toFixed(1);
      svg += `<line x1="${M.left}" y1="${y}" x2="${W - M.right}" y2="${y}" stroke="${th.grid}" stroke-width="1" />`;
      const txt = (showPlus && val > 0 ? '+' : '') + val.toFixed(1) + ySuffix;
      svg += `<text x="${M.left - 8}" y="${Number(y) + 4}" text-anchor="end" fill="${th.axis}" font-size="${cfg.axisFont}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${txt}</text>`;
    });
    if (zeroLine && minY < 0 && maxY > 0) {
      const zy = yOf(0).toFixed(1);
      svg += `<line x1="${M.left}" y1="${zy}" x2="${W - M.right}" y2="${zy}" stroke="${th.axis}" stroke-opacity="0.45" stroke-dasharray="3 3" stroke-width="1" />`;
    }
    [...new Set(xTickIndices)].forEach((idx) => {
      const x = xOf(idx).toFixed(1);
      svg += `<text x="${x}" y="${H - 8}" text-anchor="middle" fill="${th.axis}" font-size="${cfg.axisFont}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${dates[idx]}</text>`;
    });
    seriesList.forEach((s) => {
      const pts = [];
      let lastIdx = -1;
      for (let i = vs; i <= ve; i++) {
        const v = s.values ? s.values[i] : undefined;
        if (typeof v !== 'number' || !Number.isFinite(v)) continue;
        pts.push(`${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`);
        lastIdx = i;
      }
      if (!pts.length) return;
      svg += `<polyline fill="none" stroke="${s.color}" stroke-width="${s.dashed ? 1.6 : 2.1}" stroke-linejoin="round" stroke-linecap="round" ${s.dashed ? 'stroke-dasharray="5 4" opacity="0.82"' : ''} points="${pts.join(' ')}" />`;
      if (lastIdx >= 0) {
        svg += `<circle cx="${xOf(lastIdx).toFixed(1)}" cy="${yOf(s.values[lastIdx]).toFixed(1)}" r="3.5" fill="${s.color}" />`;
      }
    });
    svg += `<line class="chart-crosshair" x1="0" y1="${M.top}" x2="0" y2="${H - M.bottom}" stroke="${th.crosshair}" stroke-width="1" stroke-dasharray="3 3" style="display:none" />`;
    svg += `<g class="chart-hover-dots" style="display:none"></g>`;
    svg += `<rect class="chart-hit" x="${M.left}" y="${M.top}" width="${iw}" height="${ih}" fill="transparent" style="cursor:crosshair" />`;
    svg += '</svg>';

    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    container.style.position = 'relative';
    container.innerHTML = toolbarHtml + svg + '<div class="chart-tooltip"></div>';

    const hit = container.querySelector('.chart-hit');
    const crosshair = container.querySelector('.chart-crosshair');
    const dotsG = container.querySelector('.chart-hover-dots');
    const tipEl = container.querySelector('.chart-tooltip');

    function updateHover(clientX) {
      const rect = hit.getBoundingClientRect();
      const rel = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const gi = Math.round(vs + rel * span);
      const cx = xOf(gi);
      crosshair.setAttribute('x1', cx.toFixed(1));
      crosshair.setAttribute('x2', cx.toFixed(1));
      crosshair.style.display = '';

      let dotsHtml = '';
      const dateLabel = (fullDates && fullDates[gi]) ? fullDates[gi] : dates[gi];
      let tipHtml = `<div style="font-weight:600;margin-bottom:4px;opacity:0.78">${esc(dateLabel)}</div>`;
      seriesList.forEach((s) => {
        const val = s.values ? s.values[gi] : null;
        if (typeof val !== 'number' || !Number.isFinite(val)) return;
        const cy = yOf(val);
        dotsHtml += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${s.color}" stroke="${th.tooltipBg}" stroke-width="1.5" />`;
        tipHtml += `<div style="display:flex;justify-content:space-between;gap:12px;align-items:center">
          <span style="display:inline-flex;align-items:center;gap:6px"><i style="width:7px;height:7px;border-radius:50%;background:${s.color};display:inline-block"></i>${esc(s.label)}</span>
          <strong>${fmtPct(val, showPlus, ySuffix)}</strong>
        </div>`;
      });
      dotsG.innerHTML = dotsHtml;
      dotsG.style.display = '';
      tipEl.innerHTML = tipHtml;
      tipEl.style.display = 'block';
      const leftPx = (cx / W) * container.clientWidth;
      const tipW = tipEl.offsetWidth || 156;
      const placeLeft = leftPx + tipW + 18 > container.clientWidth ? Math.max(8, leftPx - tipW - 12) : leftPx + 12;
      tipEl.style.left = placeLeft + 'px';
      tipEl.style.top = '14px';
    }

    hit.addEventListener('mousemove', (e) => updateHover(e.clientX));
    hit.addEventListener('touchstart', (e) => { if (e.touches[0]) updateHover(e.touches[0].clientX); }, { passive: true });
    hit.addEventListener('touchmove', (e) => { if (e.touches[0]) updateHover(e.touches[0].clientX); }, { passive: true });
    hit.addEventListener('mouseleave', () => {
      crosshair.style.display = 'none';
      dotsG.style.display = 'none';
      tipEl.style.display = 'none';
    });
    if (CZ) {
      CZ.bind(container, {
        svgSelector: 'svg.chart-svg',
        hitSelector: '.chart-hit',
        getTotal: () => n,
        minPoints: 6,
        onChange: () => line(container, opts),
      });
    }
    autoRelayout(container, () => line(container, opts), W);
  }

  function bars(container, opts) {
    if (!container) return;
    const cfg = config();
    const series = opts.series || [];
    const groups = (opts.groups || []).map((g) => ({ label: String(g.label || ''), values: g.values || [] }));
    const all = [];
    groups.forEach((g) => g.values.forEach((v) => { if (v != null && Number.isFinite(v)) all.push(v); }));
    if (!groups.length || !all.length || !series.length) {
      container.innerHTML = '';
      return;
    }
    const W = Math.max(240, Math.round(container.clientWidth || 460));
    const H = cfg.height, mL = cfg.ml, mR = cfg.mr, mT = cfg.mt, mB = cfg.mb;
    const pw = W - mL - mR, ph = H - mT - mB;
    let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
    if (hi === lo) hi = lo + 1;
    const pad = (hi - lo) * 0.14; hi += pad; if (lo < 0) lo -= pad;
    const yOf = (v) => mT + ph * (1 - (v - lo) / (hi - lo));
    const zy = yOf(0);
    const slotW = pw / groups.length;
    const barW = Math.max(4, Math.min(18, (Math.min(slotW * 0.74, series.length * 24)) / series.length - 3));
    const groupBarW = barW * series.length + 3 * (series.length - 1);
    const th = theme();
    let svg = `<svg class="sc-bars-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.ariaLabel || '柱状图')}">`;
    [lo, 0, hi].forEach((tv) => {
      const y = yOf(tv).toFixed(1);
      svg += `<line x1="${mL}" x2="${W - mR}" y1="${y}" y2="${y}" stroke="${th.grid}" stroke-dasharray="${tv === 0 ? '' : '3 3'}"/>`;
      svg += `<text x="${mL - 6}" y="${Number(y) + 3}" text-anchor="end" fill="${th.axis}" font-size="${cfg.tickFont}" font-family="ui-monospace,monospace">${tv.toFixed(1)}</text>`;
    });
    const labelFont = slotW < 100 ? Math.min(cfg.labelFont, cfg.tickFont) : cfg.labelFont;
    const textW = (s) => Array.from(s).reduce((w, ch) => {
      if (/[\u4e00-\u9fff]/.test(ch)) return w + labelFont;
      if (ch === ' ') return w + labelFont * 0.3;
      if (/[·.%]/.test(ch)) return w + labelFont * 0.42;
      return w + labelFont * 0.58;
    }, 0);
    groups.forEach((g, gi) => {
      const gx = mL + slotW * gi + (slotW - groupBarW) / 2;
      g.values.forEach((v, si) => {
        if (v == null || !Number.isFinite(v) || !series[si]) return;
        const x = gx + si * (barW + 3);
        const y = v >= 0 ? yOf(v) : zy;
        const h = Math.max(1.5, Math.abs(yOf(v) - zy));
        svg += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${series[si].color}" fill-opacity="0.86"/>`;
      });
      const lx = mL + slotW * (gi + 0.5);
      let lbl = g.label;
      if (textW(lbl) > slotW - 2) {
        const chars = Array.from(lbl);
        while (chars.length > 2 && textW(chars.join('') + '…') > slotW - 2) chars.pop();
        lbl = chars.join('') + '…';
      }
      svg += `<text x="${lx.toFixed(1)}" y="${H - 9}" text-anchor="middle" fill="${cssVar('--chart-label-color', '#cbd5e1')}" font-size="${labelFont}">${esc(lbl)}</text>`;
    });
    groups.forEach((g, gi) => {
      svg += `<rect class="sc-bar-slot" data-gi="${gi}" x="${(mL + slotW * gi).toFixed(1)}" y="${mT}" width="${slotW.toFixed(1)}" height="${ph}" fill="transparent" style="cursor:pointer"/>`;
    });
    svg += '</svg>';
    container.innerHTML = svg;
    if (typeof opts.formatTip === 'function') {
      tip(container, '.sc-bar-slot', (el) => opts.formatTip(Number(el.dataset.gi)));
    }
    autoRelayout(container, () => bars(container, opts), W);
  }

  function funnel(container, opts) {
    if (!container) return;
    const cfg = config();
    const layers = opts.layers || [];
    const vb = opts.viewBox || '0 0 260 182';
    const gradId = 'scFunnelFlow';
    const svg = `<svg class="sc-funnel-svg" viewBox="${vb}" role="img" aria-label="${esc(opts.ariaLabel || '漏斗图')}">
      <defs>
        <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#ef4444" stop-opacity="0.55"/>
          <stop offset="50%" stop-color="#f59e0b" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#22c55e" stop-opacity="0.45"/>
        </linearGradient>
      </defs>
      <line x1="130" y1="44" x2="130" y2="138" stroke="url(#${gradId})" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.6"/>
      ${layers.map((l, li) => `<polygon class="sc-funnel-hit" data-li="${li}" points="${esc(l.pts)}" fill="${l.fill}" stroke="${l.stroke}" stroke-opacity="0.7" stroke-width="1.1" style="cursor:pointer"/>`).join('')}
      ${layers.map((l, i) => {
        const y = l.y != null ? l.y : [21, 65, 109, 153][i];
        return `<text x="130" y="${y}" text-anchor="middle" fill="#e2e8f0" font-size="${cfg.tickFont}" font-weight="600">${esc(l.label)}</text>
          <text x="130" y="${y + 14}" text-anchor="middle" fill="${l.vColor}" font-size="${cfg.labelFont}" font-weight="800">${esc(l.val)}</text>`;
      }).join('')}
    </svg>${opts.note ? `<div class="sc-funnel-note">${esc(opts.note)}</div>` : ''}`;
    container.innerHTML = svg;
    if (typeof opts.formatTip === 'function') {
      tip(container, '.sc-funnel-hit', (el) => opts.formatTip(Number(el.dataset.li)));
    }
  }

  window.SiteChart = { config, theme, tip, line, bars, funnel };
})();
