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
  }

  /* -------- 公共单序列历史 K 线 + 均线 + 可选右轴 QQQ 叠加 -------- */
  function renderDetailChart(container, item, opts = {}) {
    if (!container) return;
    const {
      rangeMonths = 12,
      overlayQQQ = true,
      qqq = null,
      digits = 2,
      unit = '',
      showMa120 = false,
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
    let pts = hist.slice(sIdx, eIdx + 1);
    if (pts.length < 2) pts = hist.slice(-2);

    const W = Math.max(640, Math.round(width || container.clientWidth || 640)), H = Math.max(160, Math.round(height)), L = 60, T = 14, B = 28;
    const t0 = Date.parse(pts[0].d + 'T00:00:00Z');
    const t1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');

    const qIn = overlayQQQ && Array.isArray(qqq)
      ? qqq.filter((p) => {
          const t = Date.parse(p.d + 'T00:00:00Z');
          return Number.isFinite(p.v) && t >= t0 && t <= t1;
        })
      : null;
    const hasQ = !!(qIn && qIn.length >= 2);
    const R = hasQ ? 58 : 18;

    const maKeys = showMa120 ? ['v', 'm20', 'm60', 'm120'] : ['v', 'm20', 'm60'];
    const vals = [];
    for (const p of pts) for (const k of maKeys) if (Number.isFinite(p[k])) vals.push(p[k]);
    let min = Math.min(...vals), max = Math.max(...vals);
    if (max === min) { max += 0.5; min -= 0.5; }
    const pad = (max - min) * 0.08;
    min -= pad; max += pad;

    const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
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
      let cmin = Math.min(...qp.map((x) => x.cum)), cmax = Math.max(...qp.map((x) => x.cum));
      if (cmax === cmin) { cmax += 1; cmin -= 1; }
      const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
      const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
      qLine = qp.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
      qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
    }

    let stage = container.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      container.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = container.querySelector(':scope > .ui-chart-stage');
    }

    stage.innerHTML = `<div class="liq-chart-box">
      <div class="liq-chart-legend">
        <span><i></i>${esc(item.label || item.name)}</span>
        <span><i style="background:#f5b942"></i>MA20</span>
        <span><i style="background:#a78bfa"></i>MA60</span>
        ${showMa120 ? '<span><i style="background:#64748b"></i>MA120</span>' : ''}
        ${hasQ ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
      </div>
      <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(item.label || item.name)} 历史曲线">
        ${[max, (max + min) / 2, min].map((v) => {
          const y = Y(v).toFixed(1);
          return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
            <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${fmtNum(v, digits)}</text>`;
        }).join('')}
        ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
        ${showMa120 ? `<path d="${lineOf('m120')}" fill="none" stroke="#64748b" stroke-width="1.1" opacity="0.8"/>` : ''}
        <path d="${lineOf('m60')}" fill="none" stroke="#a78bfa" stroke-width="1.2" opacity="0.85"/>
        <path d="${lineOf('m20')}" fill="none" stroke="#f5b942" stroke-width="1.2" opacity="0.85"/>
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
    const maList = showMa120
      ? [['m20', 'MA20', '#f5b942'], ['m60', 'MA60', '#a78bfa'], ['m120', 'MA120', '#94a3b8']]
      : [['m20', 'MA20', '#f5b942'], ['m60', 'MA60', '#a78bfa']];

    bindCrosshair(box, {
      W,
      xs,
      onIndex: (i) => {
        const p = pts[i];
        let chgHtml = '';
        if (showDailyChg && i > 0 && pts[i - 1].v) {
          const chg = (p.v / pts[i - 1].v - 1) * 100;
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

  /* -------- 公共多序列归一化累计涨跌（%）对比图 -------- */
  function renderCompareChart(container, rawSeries, opts = {}) {
    if (!container) return;
    const {
      rangeMonths = 6,
      W: optW = null,
      H = 250,
      showLegend = false,
      ariaLabel = '归一化累计涨跌对比图',
      startIdx: initStartIdx = null,
      endIdx: initEndIdx = null,
      showBrush = true,
    } = opts;
    const W = Math.max(640, Math.round(optW || container.clientWidth || 740));

    const valid = (rawSeries || []).filter((s) => Array.isArray(s.hist) && s.hist.length >= 2);
    if (!valid.length) {
      container.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return;
    }

    const refHist = valid[0].hist.filter((p) => p && p.d != null && Number.isFinite(p.v));
    let sIdx = 0;
    let eIdx = refHist.length - 1;
    if (initStartIdx != null && initEndIdx != null) {
      sIdx = Math.max(0, Math.min(refHist.length - 2, initStartIdx));
      eIdx = Math.max(sIdx + 1, Math.min(refHist.length - 1, initEndIdx));
    } else if (rangeMonths) {
      const lastMs = Date.parse(refHist[refHist.length - 1].d + 'T00:00:00Z');
      const fromMs = lastMs - rangeMonths * 30.44 * 86400000;
      const found = refHist.findIndex((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
      sIdx = found >= 0 ? Math.min(found, refHist.length - 2) : 0;
    }
    const startDate = refHist[sIdx]?.d || '';
    const endDate = refHist[eIdx]?.d || '9999-12-31';

    const seriesList = valid.map((s) => {
      const win = s.hist.filter((p) => p && p.d >= startDate && p.d <= endDate && Number.isFinite(p.v));
      if (win.length < 2) return null;
      const base = win[0].v;
      const pts = win.map((p) => ({ d: p.d, close: p.v, pct: base ? (p.v / base - 1) * 100 : 0 }));
      return { ...s, pts };
    }).filter(Boolean);

    if (!seriesList.length) {
      container.innerHTML = '<div class="liq-chart-empty">当前窗口数据不足</div>';
      return;
    }

    const L = 54, R = 18, T = 16, B = 28;
    const refPts = seriesList[0].pts;
    const t0 = Date.parse(refPts[0].d + 'T00:00:00Z');
    const t1 = Date.parse(refPts[refPts.length - 1].d + 'T00:00:00Z');
    const allPcts = seriesList.flatMap((sr) => sr.pts.map((p) => p.pct));
    let min = Math.min(...allPcts, 0), max = Math.max(...allPcts, 0);
    if (max === min) { max += 5; min -= 5; }
    const pad = (max - min) * 0.08;
    min -= pad; max += pad;

    const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.pct).toFixed(1)}`).join(' ');

    const grids = [max, 0, min].map((v) => {
      const y = Y(v).toFixed(1);
      return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid${v === 0 ? ' is-zero' : ''}"/>
        <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`;
    }).join('');

    const legendHtml = showLegend
      ? `<div class="liq-chart-legend">${seriesList.map((sr) => `<span><i style="background:${sr.color}"></i>${esc(sr.label)}</span>`).join('')}</div>`
      : '';

    const paths = seriesList.map((sr) => {
      const dash = sr.dash ? ` stroke-dasharray="${sr.dash}"` : '';
      return `<path d="${pathOf(sr.pts)}" fill="none" stroke="${sr.color}" stroke-width="${sr.width || 1.8}"${dash} opacity="0.95"/>`;
    }).join('');

    let stage = container.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      container.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = container.querySelector(':scope > .ui-chart-stage');
    }

    stage.innerHTML = `<div class="liq-chart-box">
      ${legendHtml}
      <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
        ${grids}
        ${paths}
        <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${refPts[0].d.slice(0, 7)}</text>
        <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${refPts[refPts.length - 1].d.slice(0, 7)}</text>
        <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
        <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    const box = stage.querySelector('.liq-chart-box');
    const xs = refPts.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
    const maps = seriesList.map((sr) => ({
      label: sr.shortLabel || sr.label,
      color: sr.color,
      prefix: sr.prefix || '',
      byDate: new Map(sr.pts.map((p) => [p.d, p])),
    }));

    bindCrosshair(box, {
      W,
      xs,
      onIndex: (i) => {
        const d = refPts[i].d;
        const rowsHtml = maps.map((m) => {
          const pt = m.byDate.get(d);
          if (!pt) return '';
          return `<div class="tt-row"><span class="tt-dot" style="background:${m.color}"></span>${esc(m.label)}：${m.prefix}${fmtNum(pt.close, 2)}（${pctStr(pt.pct, 1)}）</div>`;
        }).filter(Boolean).join('');
        return `<div class="tt-date">${d}</div>${rowsHtml}`;
      },
    });

    if (showBrush && refHist.length > 4) {
      const oldBrush = container.querySelector(':scope > .ui-brush');
      if (oldBrush) oldBrush.remove();
      mountTimeBrush(container, {
        dates: refHist.map((p) => p.d),
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: (ns, ne) => {
          renderCompareChart(container, rawSeries, { ...opts, startIdx: ns, endIdx: ne, showBrush: false });
        },
      });
    }
  }

  // —— 单行置顶条：不换行，内容超出容器时复制一份做无缝横向滚动 ——
  const PIN_GAP = 32;
  const PIN_SPEED = 45; // px/s

  function applyPinMarquee(el) {
    if (el.dataset.pinRaw == null) el.dataset.pinRaw = el.innerHTML;
    const raw = el.dataset.pinRaw;
    const box = el.clientWidth;
    if (!box) return;
    const copy = el.querySelector(':scope > .pin-track > .pin-copy');
    const w = copy ? copy.offsetWidth - PIN_GAP : el.scrollWidth;
    if (w > box + 1 && !copy) {
      el.innerHTML = `<span class="pin-track"><span class="pin-copy">${raw}</span><span class="pin-copy" aria-hidden="true">${raw}</span></span>`;
      el.style.setProperty('--pin-dur', `${Math.max(14, Math.round((w + PIN_GAP) / PIN_SPEED))}s`);
    } else if (w <= box + 1 && copy) {
      el.innerHTML = raw;
      el.style.removeProperty('--pin-dur');
    }
  }

  function mountPinMarquee(el, html) {
    if (!el) return;
    el.classList.add('pin-marquee-host');
    if (html != null) {
      el.dataset.pinRaw = html;
      el.innerHTML = html;
      el.style.removeProperty('--pin-dur');
    }
    if (!el.__pinRO && typeof ResizeObserver === 'function') {
      el.__pinRO = new ResizeObserver(() => applyPinMarquee(el));
      el.__pinRO.observe(el);
    }
    applyPinMarquee(el);
  }

  global.UIKit = {
    $, esc, fmtNum, pctStr, signedStr, toneCls,
    mountPinMarquee,
    renderVerdictCard, renderDetailChart, renderCompareChart, bindCrosshair, mountTimeBrush,
  };
})(window);
