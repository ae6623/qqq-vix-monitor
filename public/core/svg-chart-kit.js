'use strict';

/**
 * 全站共享 SVG 图表原语引擎（window.App.chart / window.SvgChartKit）：
 * 提供漂亮刻度 niceTicks、线性坐标映射、折线路径生成、rAF 节流十字准星与同页多图日期联动总线。
 * 零第三方依赖，支持浏览器与 Node CommonJS 离线单测。
 */
(function initSvgChartKit(root) {
  function niceStep(range, targetTicks) {
    if (!Number.isFinite(range) || range <= 0) return 1;
    const rough = range / Math.max(1, targetTicks || 4);
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const frac = rough / pow;
    const nice = frac <= 1.5 ? 1 : frac <= 3 ? 2 : frac <= 7 ? 5 : 10;
    return nice * pow;
  }

  function niceTicks(minVal, maxVal, count) {
    const n = Math.max(2, count || 5);
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 1];
    if (minVal === maxVal) {
      const pad = minVal === 0 ? 1 : Math.abs(minVal) * 0.05;
      minVal -= pad;
      maxVal += pad;
    }
    const lo = Math.min(minVal, maxVal);
    const hi = Math.max(minVal, maxVal);
    const step = niceStep(hi - lo, n - 1);
    const start = Math.floor(lo / step) * step;
    const end = Math.ceil(hi / step) * step;
    const out = [];
    for (let v = start; v <= end + step * 0.5 && out.length < 24; v += step) {
      out.push(Math.round(v * 1e9) / 1e9);
    }
    return out;
  }

  function scaleLinear(domainMin, domainMax, rangeMin, rangeMax) {
    const span = domainMax - domainMin;
    if (!Number.isFinite(span) || Math.abs(span) < 1e-12) {
      const mid = (rangeMin + rangeMax) / 2;
      return () => mid;
    }
    const k = (rangeMax - rangeMin) / span;
    return (v) => rangeMin + (v - domainMin) * k;
  }

  function polylinePath(values, xAt, yAt) {
    if (!Array.isArray(values) || !values.length) return '';
    let d = '';
    let drawing = false;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (v == null || !Number.isFinite(v)) {
        drawing = false;
        continue;
      }
      const x = xAt(i);
      const y = yAt(v);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        drawing = false;
        continue;
      }
      d += `${drawing ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      drawing = true;
    }
    return d;
  }

  function attachCrosshair(svg, opts) {
    if (!svg || !opts) return () => {};
    const { padLeft = 0, plotWidth = 1, count = 0, dates = null, syncGroup = null, onHover, onLeave } = opts;
    if (count <= 0) return () => {};
    let rect = null;
    let rafId = 0;
    let lastClientX = null;

    const invalidateRect = () => { rect = null; };
    const resolveIndex = (clientX) => {
      if (!rect) rect = svg.getBoundingClientRect();
      if (!rect || rect.width <= 0) return -1;
      const vb = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width
        ? svg.viewBox.baseVal.width : rect.width;
      const svgX = ((clientX - rect.left) / rect.width) * vb;
      const t = (svgX - padLeft) / Math.max(1, plotWidth);
      return Math.max(0, Math.min(count - 1, Math.round(t * Math.max(1, count - 1))));
    };

    const handleMove = (e) => {
      const pt = e.touches && e.touches[0] ? e.touches[0] : e;
      lastClientX = pt.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (lastClientX == null) return;
        const idx = resolveIndex(lastClientX);
        if (idx < 0) return;
        if (typeof onHover === 'function') onHover(idx, dates ? dates[idx] : null);
        if (syncGroup && dates && dates[idx] && root.App && root.App.bus) {
          root.App.bus.emit('chart:hover-date', { group: syncGroup, date: dates[idx], source: svg });
        }
      });
    };

    const handleLeave = () => {
      lastClientX = null;
      if (typeof onLeave === 'function') onLeave();
      if (syncGroup && root.App && root.App.bus) {
        root.App.bus.emit('chart:hover-date', { group: syncGroup, date: null, source: svg });
      }
    };

    svg.addEventListener('mousemove', handleMove);
    svg.addEventListener('mouseleave', handleLeave);
    svg.addEventListener('touchmove', handleMove, { passive: true });
    svg.addEventListener('touchend', handleLeave);
    if (typeof root.addEventListener === 'function') {
      root.addEventListener('resize', invalidateRect);
    }

    let offBus = null;
    if (syncGroup && dates && root.App && root.App.bus) {
      const dateToIdx = new Map();
      for (let i = 0; i < dates.length; i++) dateToIdx.set(dates[i], i);
      offBus = root.App.bus.on('chart:hover-date', (payload) => {
        if (!payload || payload.group !== syncGroup || payload.source === svg) return;
        if (!payload.date) {
          if (typeof onLeave === 'function') onLeave();
          return;
        }
        const idx = dateToIdx.get(payload.date);
        if (idx != null && typeof onHover === 'function') onHover(idx, payload.date);
      });
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      svg.removeEventListener('mousemove', handleMove);
      svg.removeEventListener('mouseleave', handleLeave);
      svg.removeEventListener('touchmove', handleMove);
      svg.removeEventListener('touchend', handleLeave);
      if (typeof root.removeEventListener === 'function') root.removeEventListener('resize', invalidateRect);
      if (offBus) offBus();
    };
  }

  const kit = { niceStep, niceTicks, scaleLinear, polylinePath, attachCrosshair };
  if (typeof module === 'object' && module.exports) {
    module.exports = kit;
  } else {
    root.SvgChartKit = kit;
    if (root.App) root.App.chart = kit;
  }
})(typeof window !== 'undefined' ? window : globalThis);
