'use strict';

/**
 * 全站公共前端组件库（window.UIKit）
 * 统一提供：格式化工具、四维判定卡、可滑动历史走势/QQQ叠加图、多序列归一化对比图。
 */
(function initUIKit(global) {
  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtNum(n, d = 2) {
    if (n == null || Number.isNaN(n)) return '--';
    return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function pctStr(v, d = 2) {
    if (v == null || Number.isNaN(v)) return '--';
    return `${v > 0 ? '+' : ''}${fmtNum(v, d)}%`;
  }

  function signedStr(v, d = 2) {
    if (v == null || Number.isNaN(v)) return '--';
    const p = Math.pow(10, d);
    const r = Math.round(v * p) / p;
    if (r === 0) return fmtNum(0, d);
    return `${r > 0 ? '+' : ''}${fmtNum(r, d)}`;
  }

  function toneCls(v) {
    if (v == null || v === 0) return '';
    return v > 0 ? 'up' : 'down';
  }

  /* -------- 公共四维判定卡渲染 -------- */
  function renderVerdictCard({
    badgeId, scoreId, gridId, summaryId,
    prefix = 'ui-verdict',
    data,
    scoreText,
    emptyText = '暂无判定数据',
  }) {
    const badge = $(badgeId);
    const scoreEl = scoreId ? $(scoreId) : null;
    const grid = $(gridId);
    const summaryEl = $(summaryId);
    if (!badge || !grid || !summaryEl) return;

    if (!data) {
      badge.className = `${prefix}-badge`;
      badge.textContent = '数据不足';
      if (scoreEl) scoreEl.textContent = '--';
      grid.innerHTML = `<div class="liq-loading">${esc(emptyText)}</div>`;
      summaryEl.textContent = '';
      return;
    }

    const label = data.verdict || data.answer || '--';
    badge.className = `${prefix}-badge` + (data.tone ? ' ' + data.tone : '');
    badge.textContent = label;
    if (scoreEl && scoreText != null) scoreEl.textContent = scoreText;

    const items = Array.isArray(data.indicators) ? data.indicators : [];
    grid.innerHTML = items.map((it) => {
      const t = it.tone || 'flat';
      return `<div class="${prefix}-item ${t}">
        <div class="${prefix}-item-head">
          <span class="${prefix}-item-title">${esc(it.title)}</span>
          <span class="${prefix}-pill ${t}">${esc(it.status || '--')}</span>
        </div>
        <div class="${prefix}-metric">${esc(it.metric || '--')}</div>
        <div class="${prefix}-rule">${esc(it.rule || '')}</div>
      </div>`;
    }).join('');

    summaryEl.className = `${prefix}-summary` + (data.tone ? ' ' + data.tone : '');
    summaryEl.textContent = data.conclusion || '';
  }

  /* -------- 通用 rAF 悬停 + 手机触摸滑动绑定 -------- */
  function bindCrosshair(box, { W, xs, onIndex, onHoverIndex, onLeave }) {
    const svg = box?.querySelector('svg');
    const hit = box?.querySelector('.liq-hit');
    const guide = box?.querySelector('.liq-chart-guide');
    const tip = box?.querySelector('.chart-tip');
    if (!svg || !hit || !guide || !tip || !xs.length) return;

    let rect = null;
    const refreshRect = () => { rect = svg.getBoundingClientRect(); };
    refreshRect();
    window.addEventListener('scroll', refreshRect, { passive: true });
    window.addEventListener('resize', refreshRect);
    svg.addEventListener('mouseenter', refreshRect);

    let rafId = 0, px = 0, py = 0, lastIdx = -1, tipW = 165;
    const renderTip = () => {
      rafId = 0;
      if (!rect || !rect.width) return;
      const mx = (px - rect.left) * (W / rect.width);
      let lo = 0, hi = xs.length - 1;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (xs[mid] < mx) lo = mid + 1;
        else hi = mid;
      }
      let i = lo;
      if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;
      const sx = xs[i];
      guide.setAttribute('x1', sx.toFixed(1));
      guide.setAttribute('x2', sx.toFixed(1));
      guide.setAttribute('opacity', '0.5');

      if (i !== lastIdx) {
        lastIdx = i;
        tip.innerHTML = onIndex(i);
        tipW = tip.offsetWidth || 165;
      }
      if (typeof onHoverIndex === 'function') onHoverIndex(i);
      tip.classList.add('show');
      const leftPx = (sx / W) * rect.width;
      tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
      tip.style.top = Math.max(34, Math.min(rect.height - 8, py - rect.top - 8)) + 'px';
    };

    const schedule = (x, y) => {
      px = x; py = y;
      if (!rafId) rafId = requestAnimationFrame(renderTip);
    };
    const hideTip = () => {
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      guide.setAttribute('opacity', '0');
      tip.classList.remove('show');
      if (typeof onLeave === 'function') onLeave();
    };

    hit.addEventListener('mousemove', (e) => schedule(e.clientX, e.clientY), { passive: true });
    hit.addEventListener('mouseleave', hideTip);

    let touchStart = null;
    hit.addEventListener('touchstart', (ev) => {
      const t = ev.touches[0];
      if (!t) return;
      touchStart = { x: t.clientX, y: t.clientY };
      refreshRect();
      schedule(t.clientX, t.clientY);
    }, { passive: true });
    hit.addEventListener('touchmove', (ev) => {
      const t = ev.touches[0];
      if (!t || !touchStart) return;
      if (Math.abs(t.clientX - touchStart.x) > Math.abs(t.clientY - touchStart.y) && Math.abs(t.clientX - touchStart.x) > 6) {
        ev.preventDefault();
      }
      schedule(t.clientX, t.clientY);
    }, { passive: false });
    hit.addEventListener('touchend', () => { touchStart = null; hideTip(); }, { passive: true });
    hit.addEventListener('touchcancel', () => { touchStart = null; hideTip(); }, { passive: true });
  }

  /* -------- 通用图表底部时间轴缩放带（Time Brush，支持左右拖拽缩放与平移） -------- */
  function mountTimeBrush(container, { dates, startIdx, endIdx, minSpan = 2, onChange }) {
    if (!container || !Array.isArray(dates) || dates.length <= minSpan) return;
    const total = dates.length;
    let s = Math.max(0, Math.min(total - minSpan, startIdx));
    let e = Math.max(s + minSpan - 1, Math.min(total - 1, endIdx));

    const el = document.createElement('div');
    el.className = 'ui-brush';
    el.innerHTML = `
      <div class="ui-brush-track">
        <div class="ui-brush-sel"></div>
        <div class="ui-brush-handle left" title="向左/右拖动调整起始时间"></div>
        <div class="ui-brush-handle right" title="向左/右拖动调整结束时间"></div>
      </div>
      <div class="ui-brush-meta">
        <span class="ui-brush-start"></span>
        <span class="ui-brush-hint">拖动滑块或两端手柄缩放时间区间</span>
        <span class="ui-brush-end"></span>
      </div>
    `;
    container.appendChild(el);

    const track = el.querySelector('.ui-brush-track');
    const sel = el.querySelector('.ui-brush-sel');
    const hL = el.querySelector('.ui-brush-handle.left');
    const hR = el.querySelector('.ui-brush-handle.right');
    const lblS = el.querySelector('.ui-brush-start');
    const lblE = el.querySelector('.ui-brush-end');

    const syncUI = () => {
      const denom = Math.max(1, total - 1);
      const pL = (s / denom) * 100;
      const pR = (e / denom) * 100;
      sel.style.left = pL.toFixed(2) + '%';
      sel.style.width = Math.max(2, pR - pL).toFixed(2) + '%';
      hL.style.left = pL.toFixed(2) + '%';
      hR.style.left = pR.toFixed(2) + '%';
      lblS.textContent = dates[s] || '';
      lblE.textContent = dates[e] || '';
    };
    syncUI();

    let dragMode = null, startX = 0, origS = 0, origE = 0, trackW = 1, rafId = 0;
    const emit = () => {
      rafId = 0;
      if (typeof onChange === 'function') onChange(s, e);
    };

    const onDown = (mode) => (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      dragMode = mode;
      startX = ev.clientX;
      origS = s;
      origE = e;
      trackW = Math.max(1, track.getBoundingClientRect().width);
      try { ev.target.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
    };

    const onMove = (ev) => {
      if (!dragMode) return;
      const dx = ev.clientX - startX;
      const dIdx = Math.round((dx / trackW) * (total - 1));
      let ns = origS, ne = origE;
      if (dragMode === 'left') {
        ns = Math.max(0, Math.min(origE - minSpan + 1, origS + dIdx));
      } else if (dragMode === 'right') {
        ne = Math.min(total - 1, Math.max(origS + minSpan - 1, origE + dIdx));
      } else if (dragMode === 'pan') {
        const span = origE - origS;
        ns = Math.max(0, Math.min(total - 1 - span, origS + dIdx));
        ne = ns + span;
      }
      if (ns !== s || ne !== e) {
        s = ns;
        e = ne;
        syncUI();
        if (!rafId) rafId = requestAnimationFrame(emit);
      }
    };

    const onUp = () => { dragMode = null; };

    hL.addEventListener('pointerdown', onDown('left'));
    hR.addEventListener('pointerdown', onDown('right'));
    sel.addEventListener('pointerdown', onDown('pan'));
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);

    return {
      el,
      isDragging: () => !!dragMode,
      getRange: () => ({ startIdx: s, endIdx: e }),
      setRange(ns, ne) {
        const nextS = Math.max(0, Math.min(total - minSpan, Math.round(Number(ns))));
        const nextE = Math.max(nextS + minSpan - 1, Math.min(total - 1, Math.round(Number(ne))));
        if (nextS === s && nextE === e) return false;
        s = nextS;
        e = nextE;
        syncUI();
        return true;
      },
      destroy() {
        if (rafId) cancelAnimationFrame(rafId);
        if (el.parentNode) el.parentNode.removeChild(el);
      },
    };
  }

  /* -------- 公共单序列历史 K 线 + 均线 + 可选右轴 QQQ 叠加 -------- */
  function renderDetailChart(container, item, opts = {}) {
    if (!container) return;
    const CZ = global.ChartZoom;
    const {
      rangeMonths = 12,
      overlayQQQ = true,
      qqq = null,
      digits = 2,
      unit = '',
      showMa120 = false,
      maLines = null,
      showDailyChg = false,
      width = null,
      height = 220,
      startIdx: initStartIdx = null,
      endIdx: initEndIdx = null,
      showBrush = true,
    } = opts;

    const hist = (item?.hist || []).filter((p) => p && p.d != null && Number.isFinite(p.v));
    if (hist.length < 2) {
      container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return;
    }

    let sIdx = 0;
    let eIdx = hist.length - 1;
    if (initStartIdx != null && initEndIdx != null) {
      sIdx = Math.max(0, Math.min(hist.length - 2, initStartIdx));
      eIdx = Math.max(sIdx + 1, Math.min(hist.length - 1, initEndIdx));
    } else if (rangeMonths) {
      const lastMs = Date.parse(hist[hist.length - 1].d + 'T00:00:00Z');
      const fromMs = lastMs - rangeMonths * 30.44 * 86400000;
      const found = hist.findIndex((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
      sIdx = found >= 0 ? Math.min(found, hist.length - 2) : 0;
    }
    let basePts = hist.slice(sIdx, eIdx + 1);
    if (basePts.length < 2) {
      sIdx = Math.max(0, hist.length - 2);
      eIdx = hist.length - 1;
      basePts = hist.slice(sIdx, eIdx + 1);
    }

    const czState = CZ ? CZ.state(container) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const baseKey = `detail:${hist.length}:${basePts[0].d}:${basePts[basePts.length - 1].d}:${sIdx}:${eIdx}`;
    if (CZ) CZ.ensureBase(container, baseKey);
    const baseCount = basePts.length;
    const xView = CZ ? CZ.view(baseCount, czState, 6) : { vs: 0, ve: baseCount - 1, span: baseCount, zoom: 1 };
    const pts = basePts.slice(xView.vs, xView.ve + 1);
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;

    const W = Math.max(640, Math.round(width || container.clientWidth || 640));
    const baseH = Math.max(160, Math.round(height));
    const L = 60, T = 14, B = 28;
    const plotBaseH = Math.max(40, baseH - T - B);
    const H = Math.round(T + B + plotBaseH * yZoom);
    const t0 = Date.parse(basePts[0].d + 'T00:00:00Z');
    const t1 = Date.parse(basePts[basePts.length - 1].d + 'T00:00:00Z');
    const tv0 = Date.parse(pts[0].d + 'T00:00:00Z');
    const tv1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');

    const qIn = overlayQQQ && Array.isArray(qqq)
      ? qqq.filter((p) => {
          const t = Date.parse(p.d + 'T00:00:00Z');
          return Number.isFinite(p.v) && t >= t0 && t <= t1;
        })
      : null;
    const hasQ = !!(qIn && qIn.length >= 2);
    const R = hasQ ? 58 : 18;

    const maDefs = Array.isArray(maLines) && maLines.length
      ? maLines.map((d) => ({ width: 1.2, opacity: 0.85, tipColor: d.color, ...d }))
      : (showMa120
        ? [
            { key: 'm20', label: 'MA20', color: '#f5b942', strokeColor: '#f5b942' },
            { key: 'm60', label: 'MA60', color: '#a78bfa', strokeColor: '#a78bfa' },
            { key: 'm120', label: 'MA120', color: '#64748b', width: 1.1, opacity: 0.8, tipColor: '#94a3b8' },
          ]
        : [
            { key: 'm20', label: 'MA20', color: '#f5b942', strokeColor: '#f5b942' },
            { key: 'm60', label: 'MA60', color: '#a78bfa', strokeColor: '#a78bfa' },
          ]);
    const maKeys = ['v', ...maDefs.map((d) => d.key)];
    const vals = [];
    for (const p of pts) for (const k of maKeys) if (Number.isFinite(p[k])) vals.push(p[k]);
    if (!vals.length) {
      container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return;
    }
    let min = Math.min(...vals), max = Math.max(...vals);
    if (max === min) { max += 0.5; min -= 0.5; }
    const pad = (max - min) * 0.08;
    min -= pad; max += pad;

    const X = (t) => L + (tv1 === tv0 ? 0 : (t - tv0) / (tv1 - tv0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const lineOf = (key) => {
      let d = '', pen = false;
      for (const p of pts) {
        const v = p[key];
        if (!Number.isFinite(v)) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(v).toFixed(1)}`;
        pen = true;
      }
      return d;
    };

    let qp = null, qLine = '', qTicks = '';
    if (hasQ) {
      const base = qIn[0].v;
      qp = qIn.map((p) => ({ d: p.d, close: p.v, cum: base ? (p.v / base - 1) * 100 : 0 }));
      const vStart = pts[0].d, vEnd = pts[pts.length - 1].d;
      const vq = qp.filter((p) => p.d >= vStart && p.d <= vEnd);
      if (vq.length >= 2) {
        let cmin = Math.min(...vq.map((x) => x.cum)), cmax = Math.max(...vq.map((x) => x.cum));
        if (cmax === cmin) { cmax += 1; cmin -= 1; }
        const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
        const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
        const qFrom = Math.max(0, qp.findIndex((p) => p.d >= vStart) - 1);
        const qEndIdx = qp.findIndex((p) => p.d > vEnd);
        const qTo = qEndIdx < 0 ? qp.length - 1 : Math.min(qp.length - 1, qEndIdx);
        qLine = qp.slice(qFrom, qTo + 1).map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
        qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
      }
    }

    let stage = container.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      container.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = container.querySelector(':scope > .ui-chart-stage');
    }
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';

    stage.innerHTML = `${toolbarHtml}<div class="liq-chart-box">
      <div class="liq-chart-legend">
        <span><i></i>${esc(item.label || item.name)}</span>
        ${maDefs.map((d) => `<span><i style="background:${d.color}"></i>${esc(d.label)}</span>`).join('')}
        ${hasQ ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
      </div>
      <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.label || item.name)} 历史曲线">
        ${[max, (max + min) / 2, min].map((v) => {
          const y = Y(v).toFixed(1);
          return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
            <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${fmtNum(v, digits)}</text>`;
        }).join('')}
        ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
        ${maDefs.slice().reverse().map((d) => `<path d="${lineOf(d.key)}" fill="none" stroke="${d.strokeColor || d.color}" stroke-width="${d.width}" opacity="${d.opacity}"/>`).join('')}
        <path d="${lineOf('v')}" class="liq-chart-line"/>
        <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${pts[0].d.slice(0, 7)}</text>
        <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${pts[pts.length - 1].d.slice(0, 7)}</text>
        ${qTicks}
        <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
        <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    const box = stage.querySelector('.liq-chart-box');
    const xs = pts.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
    const qMap = qp ? new Map(qp.map((p) => [p.d, p])) : null;
    const maList = maDefs.map((d) => [d.key, d.label, d.tipColor || d.color]);

    bindCrosshair(box, {
      W,
      xs,
      onIndex: (i) => {
        const p = pts[i];
        let chgHtml = '';
        const gi = sIdx + xView.vs + i;
        if (showDailyChg && gi > 0 && hist[gi - 1] && hist[gi - 1].v) {
          const chg = (p.v / hist[gi - 1].v - 1) * 100;
          const col = chg >= 0 ? '#f87171' : '#34d399';
          chgHtml = ` <span style="color:${col};margin-left:4px">${pctStr(chg, 2)}</span>`;
        }
        const qpt = qMap ? qMap.get(p.d) : null;
        const qHtml = qpt
          ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qpt.close, 2)}（${pctStr(qpt.cum, 1)} 累计）</div>`
          : '';
        const maHtml = maList
          .map(([k, lbl, col]) => Number.isFinite(p[k]) ? `<span style="color:${col};margin-right:8px">${lbl} ${fmtNum(p[k], digits)}${esc(unit)}</span>` : '')
          .join('');
        return `<div class="tt-date">${p.d}</div>
          <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${esc(item.label || item.name)}：${fmtNum(p.v, digits)}${esc(unit)}${chgHtml}</div>
          <div class="tt-row" style="font-size:10.5px">${maHtml}</div>${qHtml}${p.extra ? `<div class="tt-row">${p.extra}</div>` : ''}`;
      },
      onHoverIndex: typeof opts.onHoverDate === 'function' ? (i) => opts.onHoverDate(pts[i]?.d) : undefined,
      onLeave: opts.onLeave,
    });

    if (CZ) {
      CZ.bind(container, {
        svgSelector: 'svg.liq-chart',
        hitSelector: '.liq-hit',
        getTotal: () => baseCount,
        minPoints: 6,
        onChange: () => {
          renderDetailChart(container, item, { ...opts, startIdx: sIdx, endIdx: eIdx, showBrush: false });
        },
      });
    }

    if (showBrush && hist.length > 4) {
      const oldBrush = container.querySelector(':scope > .ui-brush');
      if (oldBrush) oldBrush.remove();
      mountTimeBrush(container, {
        dates: hist.map((p) => p.d),
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: (ns, ne) => {
          renderDetailChart(container, item, { ...opts, startIdx: ns, endIdx: ne, showBrush: false });
          if (typeof opts.onBrushChange === 'function') {
            opts.onBrushChange(hist[ns]?.d, hist[ne]?.d);
          }
        },
      });
    }
  }

  /* -------- 公共多序列累计涨跌（%）/原始值对比图（可选底部时间轴缩放带与纵轴缩放） -------- */
  function resolveCompareWindow(dates, { rangeMonths = null, startIdx = null, endIdx = null } = {}) {
    const total = dates.length;
    let sIdx = 0;
    let eIdx = total - 1;
    if (startIdx != null && endIdx != null) {
      sIdx = Math.max(0, Math.min(total - 2, Number(startIdx) || 0));
      eIdx = Math.max(sIdx + 1, Math.min(total - 1, Number(endIdx)));
    } else if (rangeMonths) {
      const lastMs = Date.parse(dates[total - 1] + 'T00:00:00Z');
      const fromMs = lastMs - rangeMonths * 30.44 * 86400000;
      const found = dates.findIndex((d) => Date.parse(d + 'T00:00:00Z') >= fromMs);
      sIdx = found >= 0 ? Math.min(found, total - 2) : 0;
    }
    return { sIdx, eIdx };
  }

  function renderCompareChart(container, rawSeries, opts = {}) {
    if (!container) return null;
    const CZ = global.ChartZoom;
    const {
      rangeMonths = 6,
      W: optW = null,
      minWidth = 640,
      H: baseH = 250,
      showLegend = false,
      ariaLabel = '归一化累计涨跌对比图',
      startIdx: initStartIdx = null,
      endIdx: initEndIdx = null,
      showBrush = true,
      dates: alignedDates = null,
      normalize = true,
      includeZero = normalize,
      yFormat = null,
      valueFormat = null,
      tooltipTitle = null,
      tooltipRow = null,
      zoomable = true,
      endLabels = false,
      endLabelOf = null,
      labelFontSize = null,
      markers = null,
      forecastFrom = null,
      forecastLabel = '',
      yZoom: initYZoom = null,
      onZoomChange = null,
    } = opts;

    const aligned = Array.isArray(alignedDates) && alignedDates.length >= 2;
    const isValidSeries = (s) => {
      if (!s) return false;
      if (aligned) return Array.isArray(s.values) && s.values.length >= 2;
      return Array.isArray(s.hist) && s.hist.length >= 2;
    };
    const valid = (rawSeries || []).filter(isValidSeries);
    if (!valid.length) {
      container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return null;
    }

    let refDates;
    let seriesRaw;
    if (aligned) {
      refDates = alignedDates.map((d) => String(d));
      seriesRaw = valid.map((s) => ({
        ...s,
        rawPts: refDates.map((d, i) => {
          const raw = s.values[i];
          const v = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : null;
          return { d, v };
        }),
      }));
    } else {
      const refHist = valid[0].hist.filter((p) => p && p.d != null && Number.isFinite(p.v));
      if (refHist.length < 2) {
        container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
        return null;
      }
      refDates = refHist.map((p) => String(p.d));
      seriesRaw = valid.map((s) => ({
        ...s,
        rawPts: s.hist
          .filter((p) => p && p.d != null && Number.isFinite(p.v))
          .map((p) => ({ d: String(p.d), v: Number(p.v) })),
      }));
    }

    let state = CZ ? CZ.state(container) : container._uiCompareState;
    if (!state) {
      state = { xZoom: 1, xCenter: 0.5, yZoom: initYZoom != null ? Math.max(1, Number(initYZoom) || 1) : 1, baseKey: null };
      if (CZ) container._czState = state;
      container._uiCompareState = state;
    } else {
      container._uiCompareState = state;
    }
    const total = refDates.length;
    const { sIdx, eIdx } = resolveCompareWindow(refDates, {
      rangeMonths,
      startIdx: initStartIdx,
      endIdx: initEndIdx,
    });
    const startDate = refDates[sIdx] || '';
    const endDate = refDates[eIdx] || '9999-12-31';
    const winDates = refDates.slice(sIdx, eIdx + 1);
    const baseKey = `compare:${total}:${refDates[0] || ''}:${refDates[total - 1] || ''}:${sIdx}:${eIdx}`;
    if (CZ) CZ.ensureBase(container, baseKey);
    const baseCount = winDates.length;
    const xView = CZ ? CZ.view(baseCount, state, 6) : { vs: 0, ve: baseCount - 1, span: baseCount, zoom: 1 };
    const viewDates = winDates.slice(xView.vs, xView.ve + 1);
    const viewStartDate = viewDates[0] || '';
    const viewEndDate = viewDates[viewDates.length - 1] || '9999-12-31';

    const seriesList = seriesRaw.map((sr) => {
      const win = sr.rawPts.filter((p) => p.d >= startDate && p.d <= endDate);
      const finite = win.filter((p) => p.v != null && Number.isFinite(p.v));
      if (finite.length < 2) return null;
      const base = normalize ? finite[0].v : 1;
      const byDate = new Map();
      const pts = win.map((p) => {
        const ok = p.v != null && Number.isFinite(p.v);
        const val = ok ? (normalize ? (base ? (p.v / base - 1) * 100 : 0) : p.v) : null;
        const pt = { d: p.d, close: p.v, val };
        if (val != null) byDate.set(p.d, pt);
        return pt;
      });
      return { ...sr, pts, byDate };
    }).filter(Boolean);
    if (!seriesList.length) {
      container.innerHTML = '<div class="liq-chart-empty">当前窗口数据不足</div>';
      return null;
    }

    const W = Math.max(minWidth, Math.round(optW || container.clientWidth || 740));
    const L = 54;
    const T = 16;
    const B = 28;

    const allVals = [];
    seriesList.forEach((sr) => sr.pts.forEach((p) => {
      if (p.d < viewStartDate || p.d > viewEndDate) return;
      if (p.val != null && Number.isFinite(p.val)) allVals.push(p.val);
    }));
    if (!allVals.length) {
      container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return null;
    }
    let min = Math.min(...allVals);
    let max = Math.max(...allVals);
    if (includeZero) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    if (max === min) {
      const d = normalize ? 5 : (Math.abs(max) || 1) * 0.02;
      max += d;
      min -= d;
    }
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;

    const gap = (labelFontSize != null ? labelFontSize : (W < 560 ? 8.5 : 10.5)) + 8;
    const atBaseEnd = xView.ve >= baseCount - 1;
    const lastPts = endLabels ? seriesList.filter((sr) => !sr.noEndLabel).map((sr) => {
      for (let i = sr.pts.length - 1; i >= 0; i--) {
        const p = sr.pts[i];
        if (p.val != null && Number.isFinite(p.val)) return { sr, pt: p };
      }
      return null;
    }).filter(Boolean) : [];
    let R = 18;
    if (endLabels && lastPts.length) {
      let maxW = 0;
      lastPts.forEach(({ sr, pt }) => {
        const txt = endLabelOf ? endLabelOf(sr, pt) : (sr.endLabel || sr.shortLabel || sr.label || sr.key || '');
        let w = 0;
        for (const ch of String(txt)) w += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? gap - 8 : (gap - 8) * 0.58;
        if (w > maxW) maxW = w;
      });
      R = Math.min(Math.round(W * 0.52), Math.max(60, Math.ceil(maxW) + 24));
      if (W - L - R < 120) R = Math.max(18, W - L - 120);
    }

    const yZoom = zoomable ? Math.max(1, Math.min(CZ ? CZ.MAX_ZOOM : 8, Number(state.yZoom) || 1)) : 1;
    const plotH = Math.max(60, baseH - T - B);
    const H = Math.round(T + B + plotH * yZoom);
    const yMin = min;
    const yMax = max;

    const t0 = Date.parse(viewDates[0] + 'T00:00:00Z');
    const t1 = Date.parse(viewDates[viewDates.length - 1] + 'T00:00:00Z');
    const X = (d) => L + (t1 === t0 ? 0 : (Date.parse(d + 'T00:00:00Z') - t0) / (t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - yMin) / (yMax - yMin)) * (H - T - B);
    const fmtY = yFormat || ((v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}%`);
    const fmtV = valueFormat || ((v) => fmtNum(v, 2));

    let grids = '';
    const addGrid = (v, isZero) => {
      const y = Y(v).toFixed(1);
      grids += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="ui-chart-grid-line${isZero ? ' is-zero' : ''}"/>`;
      grids += `<text x="${L - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" class="ui-chart-ytick">${esc(fmtY(v))}</text>`;
    };
    if (normalize) {
      addGrid(max, false);
      addGrid(0, true);
      addGrid(min, false);
    } else {
      for (let k = 0; k <= 4; k++) {
        const v = yMin + ((yMax - yMin) * k) / 4;
        addGrid(v, Math.abs(v) < 1e-9);
      }
      if (yMin < 0 && yMax > 0) {
        const zy = Y(0).toFixed(1);
        grids += `<line x1="${L}" y1="${zy}" x2="${W - R}" y2="${zy}" class="ui-chart-grid-line is-zero"/>`;
      }
    }

    let forecastBandHtml = '';
    let forecastLabelHtml = '';
    if (forecastFrom != null) {
      const fx = Math.max(L, Math.min(W - R, X(String(forecastFrom))));
      const bw = Math.max(0, W - R - fx);
      if (bw > 1) {
        forecastBandHtml = `<rect class="ui-chart-forecast-band" x="${fx.toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${Math.max(0, H - T - B)}"/>`;
        if (forecastLabel) {
          forecastLabelHtml = `<text class="ui-chart-forecast-label" x="${(fx + bw - 4).toFixed(1)}" y="${(T + 11).toFixed(1)}" text-anchor="end">${esc(String(forecastLabel))}</text>`;
        }
      }
    }

    renderCompareChart._seq = (renderCompareChart._seq || 0) + 1;
    const clipId = 'uiChartClip' + renderCompareChart._seq;
    const paths = seriesList.map((sr) => {
      let d = '';
      let pen = false;
      let i0 = sr.pts.findIndex((p) => p.d >= viewStartDate);
      if (i0 < 0) i0 = 0; else if (i0 > 0) i0 -= 1;
      let i1 = sr.pts.length - 1;
      for (let k = sr.pts.length - 1; k >= 0; k--) {
        if (sr.pts[k].d <= viewEndDate) { i1 = k; break; }
      }
      if (i1 < sr.pts.length - 1) i1 += 1;
      for (let pi = i0; pi <= i1; pi++) {
        const p = sr.pts[pi];
        if (p.val == null || !Number.isFinite(p.val)) {
          pen = false;
          continue;
        }
        const sx = X(p.d).toFixed(1);
        const sy = Y(p.val).toFixed(1);
        d += `${pen ? 'L' : 'M'}${sx},${sy}`;
        pen = true;
      }
      if (!d) return '';
      const dash = sr.dash ? ` stroke-dasharray="${esc(sr.dash)}"` : '';
      const key = sr.key != null ? sr.key : (sr.label || '');
      return `<path class="ui-chart-line${sr.core ? ' is-core' : ''}" data-key="${esc(String(key))}" d="${d}" fill="none" stroke="${esc(sr.color || '#38bdf8')}" stroke-width="${sr.width || 1.8}"${dash} opacity="${sr.opacity != null ? sr.opacity : 0.95}"/>`;
    }).join('');

    let markersHtml = '';
    if (Array.isArray(markers) && markers.length) {
      const markerFont = W < 560 ? 9 : 10;
      const items = [];
      markers.forEach((m) => {
        if (!m || m.date == null) return;
        const md = String(m.date);
        if (md < startDate || md > endDate || md < viewStartDate || md > viewEndDate) return;
        let val = m.value != null && Number.isFinite(Number(m.value)) ? Number(m.value) : null;
        if (val == null && m.seriesKey != null) {
          const sr = seriesList.find((s) => String(s.key) === String(m.seriesKey));
          const pt = sr && sr.byDate.get(md);
          if (pt && pt.val != null && Number.isFinite(Number(pt.val))) val = pt.val;
        }
        if (val == null) return;
        const text = String(m.text != null ? m.text : m.label != null ? m.label : m.icon || '');
        if (!text) return;
        const cx = X(md);
        const cy = Math.max(T, Math.min(H - B, Y(val)));
        const color = m.color || '#38bdf8';
        items.push({ m, md, cx, cy, text, color });
      });
      const placed = [];
      const textWidthOf = (txt) => {
        let tw = 0;
        for (const ch of txt) {
          tw += /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch) ? markerFont : markerFont * 0.62;
        }
        return tw;
      };
      markersHtml = items.map((it) => {
        const tw = textWidthOf(it.text);
        let tx = it.cx;
        let anchor = 'middle';
        if (tx - tw / 2 < L) { tx = L + 2; anchor = 'start'; }
        else if (tx + tw / 2 > W - R - 2) { tx = W - R - 2; anchor = 'end'; }
        const left = anchor === 'middle' ? tx - tw / 2 : anchor === 'start' ? tx : tx - tw;
        const right = left + tw;
        const th = markerFont + 2;
        const step = th + 3;
        const candidates = [];
        for (let m = 0; m <= 5; m++) {
          candidates.push(it.cy - 5 - th - m * step);
          candidates.push(it.cy + 5 + m * step);
        }
        const minTop = T + 1;
        const maxTop = H - B - th - 1;
        let bestTop = null;
        let bestScore = Infinity;
        for (const topRaw of candidates) {
          const top = Math.max(minTop, Math.min(maxTop, topRaw));
          const rect = { x1: left - 1, x2: right + 1, y1: top, y2: top + th };
          let score = 0;
          for (const p of placed) {
            const ox = Math.min(rect.x2, p.x2) - Math.max(rect.x1, p.x1);
            const oy = Math.min(rect.y2, p.y2) - Math.max(rect.y1, p.y1);
            if (ox > 0 && oy > 0) score += ox * oy;
          }
          if (score === 0) { bestTop = top; bestScore = 0; break; }
          if (score < bestScore) { bestScore = score; bestTop = top; }
        }
        if (bestTop == null) bestTop = Math.max(minTop, Math.min(maxTop, it.cy - 5 - th));
        placed.push({ x1: left - 1, x2: right + 1, y1: bestTop, y2: bestTop + th });
        const ty = bestTop + markerFont;
        const kind = it.m.kind ? String(it.m.kind).replace(/[^a-z0-9_-]/gi, '') : '';
        const tip = it.m.tip || `${it.md} ${it.text}`;
        const colorStyle = it.m.color ? ` style="--ui-chart-marker-color:${esc(String(it.m.color))}"` : '';
        let spanHtml = '';
        if (it.m.spanTo != null && Number.isFinite(Number(it.m.spanTo))) {
          const spanY = Math.max(T, Math.min(H - B, Y(Number(it.m.spanTo))));
          spanHtml = `<line class="ui-chart-marker-span" x1="${it.cx.toFixed(1)}" y1="${Math.min(it.cy, spanY).toFixed(1)}" x2="${it.cx.toFixed(1)}" y2="${Math.max(it.cy, spanY).toFixed(1)}"/>`;
        }
        return `<g class="ui-chart-marker${kind ? ` ui-chart-marker-${kind}` : ''}" data-date="${esc(it.md)}"${colorStyle}><title>${esc(String(tip))}</title><line class="ui-chart-marker-line" x1="${it.cx.toFixed(1)}" y1="${T}" x2="${it.cx.toFixed(1)}" y2="${(H - B).toFixed(1)}"/>${spanHtml}<circle class="ui-chart-marker-dot" cx="${it.cx.toFixed(1)}" cy="${it.cy.toFixed(1)}" r="3"/><text class="ui-chart-marker-text" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="${markerFont}">${esc(it.text)}</text></g>`;
      }).join('');
    }

    let endLabelsHtml = '';
    if (endLabels && lastPts.length && atBaseEnd) {
      const labels = lastPts.map(({ sr, pt }) => {
        const txt = endLabelOf ? endLabelOf(sr, pt) : (sr.endLabel || sr.shortLabel || sr.label || sr.key || '');
        const px = X(pt.d);
        const py = Math.max(T, Math.min(H - B, Y(pt.val)));
        return { sr, px, py, y: py, text: txt };
      });
      labels.sort((a, b) => a.y - b.y || String(a.sr.key || '').localeCompare(String(b.sr.key || '')));
      const topLimit = T + (gap - 8) * 0.4;
      const botLimit = H - B;
      const ly = labels.map((l) => l.y);
      for (let i = 0; i < labels.length; i++) {
        ly[i] = Math.max(ly[i], i ? ly[i - 1] + gap : topLimit);
      }
      if (labels.length && ly[labels.length - 1] > botLimit) {
        ly[labels.length - 1] = botLimit;
        for (let i = labels.length - 2; i >= 0; i--) ly[i] = Math.min(ly[i], ly[i + 1] - gap);
      }
      const labelX = W - R + 7;
      const lfs = gap - 8;
      endLabelsHtml = labels.map((l, i) => {
        const yAdj = ly[i];
        const color = l.sr.color || '#38bdf8';
        const key = l.sr.key != null ? l.sr.key : (l.sr.label || '');
        return `<g class="ui-chart-line-label" data-key="${esc(String(key))}"><line x1="${l.px.toFixed(1)}" y1="${l.py.toFixed(1)}" x2="${(labelX - 4).toFixed(1)}" y2="${yAdj.toFixed(1)}" stroke="${esc(color)}" stroke-width="0.8" opacity="0.55"/><circle cx="${(labelX + 1.5).toFixed(1)}" cy="${yAdj.toFixed(1)}" r="2.3" fill="${esc(color)}"/><text class="ui-chart-end-label" x="${(labelX + 6).toFixed(1)}" y="${(yAdj + lfs * 0.35).toFixed(1)}" font-size="${lfs}">${esc(l.text)}</text></g>`;
      }).join('');
    }

    const legendHtml = showLegend
      ? `<div class="liq-chart-legend">${seriesList.map((sr) => `<span><i style="background:${esc(sr.color)}"></i>${esc(sr.label || sr.key || '')}</span>`).join('')}</div>`
      : '';
    const toolbarHtml = zoomable && CZ ? CZ.toolbar({ showX: true, showY: true }) : '';

    const startMonth = viewDates[0] ? String(viewDates[0]).slice(0, 7) : '';
    const endMonth = viewDates[viewDates.length - 1] ? String(viewDates[viewDates.length - 1]).slice(0, 7) : '';

    let stage = container.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      container.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = container.querySelector(':scope > .ui-chart-stage');
    }
    stage.innerHTML = `${toolbarHtml}<div class="ui-chart-box">
      ${legendHtml}
      <svg class="ui-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
        <defs><clipPath id="${clipId}"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>
        ${forecastBandHtml}
        ${grids}
        <g clip-path="url(#${clipId})">${paths}</g>
        ${endLabelsHtml}
        ${forecastLabelHtml}
        <text x="${L}" y="${H - 8}" class="ui-chart-xtick">${esc(startMonth)}</text>
        <text x="${W - R}" y="${H - 8}" text-anchor="end" class="ui-chart-xtick">${esc(endMonth)}</text>
        <line class="liq-chart-guide ui-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
        <rect class="liq-hit ui-chart-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
        ${markersHtml}
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    const box = stage.querySelector('.ui-chart-box');
    const xs = viewDates.map((d) => X(d));
    const maps = seriesList.map((sr) => ({ sr, byDate: sr.byDate }));

    bindCrosshair(box, {
      W,
      xs,
      onIndex: (i) => {
        const d = viewDates[i];
        const head = tooltipTitle ? tooltipTitle(d, xView.vs + i) : `<div class="tt-date">${esc(d)}</div>`;
        const rowsHtml = maps.map(({ sr, byDate }) => {
          const pt = byDate.get(d);
          if (!pt) return '';
          if (tooltipRow) return tooltipRow(sr, pt, d);
          if (normalize) {
            return `<div class="tt-row"><span class="tt-dot" style="background:${esc(sr.color)}"></span>${esc(sr.tipLabel || sr.label || sr.key || '')}：${esc(sr.prefix || '')}${fmtNum(pt.close, 2)}（${pctStr(pt.val, 1)}）</div>`;
          }
          return `<div class="tt-row"><span class="tt-dot" style="background:${esc(sr.color)}"></span>${esc(sr.tipLabel || sr.label || sr.key || '')}：${esc(fmtV(pt.val))}</div>`;
        }).filter(Boolean).join('');
        return head + rowsHtml;
      },
    });

    if (zoomable && CZ) {
      CZ.bind(container, {
        svgSelector: 'svg.ui-chart-svg',
        hitSelector: '.ui-chart-hit',
        getTotal: () => baseCount,
        minPoints: 6,
        onChange: (axis) => {
          if (typeof onZoomChange === 'function' && (axis === 'y' || axis === 'all')) onZoomChange(state.yZoom);
          renderCompareChart(container, rawSeries, {
            ...opts,
            startIdx: sIdx,
            endIdx: eIdx,
            showBrush: false,
          });
        },
      });
    }

    if (showBrush && total > 4) {
      const oldBrush = container.querySelector(':scope > .ui-brush');
      if (oldBrush) oldBrush.remove();
      mountTimeBrush(container, {
        dates: refDates,
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: (ns, ne) => {
          renderCompareChart(container, rawSeries, {
            ...opts,
            startIdx: ns,
            endIdx: ne,
            showBrush: false,
          });
          if (typeof opts.onBrushChange === 'function') {
            opts.onBrushChange(refDates[ns] || '', refDates[ne] || '', ns, ne, total);
          }
        },
      });
    }

    return {
      startIdx: sIdx,
      endIdx: eIdx,
      startDate,
      endDate,
      count: eIdx - sIdx + 1,
      total,
      zoom: yZoom,
      xZoom: xView.zoom,
      viewStartIdx: sIdx + xView.vs,
      viewEndIdx: sIdx + xView.ve,
      height: H,
    };
  }

  // 置顶条跑马灯已抽到 /pin-banner.js（window.SitePinBanner），此处仅保留兼容委托
  function mountPinMarquee(el, html) {
    if (global.SitePinBanner && global.SitePinBanner.mountMarquee) {
      return global.SitePinBanner.mountMarquee(el, html);
    }
  }

  global.UIKit = {
    $, esc, fmtNum, pctStr, signedStr, toneCls,
    mountPinMarquee,
    resolveCompareWindow,
    renderVerdictCard, renderDetailChart, renderCompareChart, bindCrosshair, mountTimeBrush,
  };
})(window);
