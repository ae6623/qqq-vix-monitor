'use strict';

/**
 * 全站共享图表底部时间框桥接组件（window.ChartTimeBrush / window.App.timeBrush）：
 * 统一封装 UIKit.mountTimeBrush 与 ChartZoom 的双向联动（时间框滑块/手柄 ↔ 横轴缩放按钮 ↔ 滚轮缩放 ↔ 拖动平移），
 * 消除各图表模块各自手写 syncTimeBrush 胶水代码。支持浏览器与 Node CommonJS 离线单测。
 */
(function initChartTimeBrush(root) {
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function rangeToZoomState(total, startIdx, endIdx, minSpan) {
    const n = Math.max(0, Math.round(Number(total) || 0));
    if (!(n > 1)) return { xZoom: 1, xCenter: 0.5, startIdx: 0, endIdx: Math.max(0, n - 1) };
    const ms = Math.max(2, Math.min(n, Math.round(Number(minSpan) || 2)));
    let s = clamp(Math.round(Number(startIdx) || 0), 0, n - ms);
    let e = clamp(Math.round(Number(endIdx) || (n - 1)), s + ms - 1, n - 1);
    const span = Math.max(ms, Math.min(n, e - s + 1));
    s = Math.max(0, Math.min(n - span, s));
    e = s + span - 1;
    const xZoom = span >= n ? 1 : Math.max(1, n / span);
    const xCenter = clamp(((s + e) / 2) / (n - 1), 0, 1);
    return { xZoom, xCenter, startIdx: s, endIdx: e };
  }

  function clear(zoomHost) {
    if (!zoomHost || !zoomHost._ctbState) return;
    const st = zoomHost._ctbState;
    if (st.ctrl && typeof st.ctrl.destroy === 'function') {
      try { st.ctrl.destroy(); } catch { /* ignore */ }
    }
    zoomHost._ctbState = null;
  }

  function sync(zoomHost, brushEl, opts) {
    if (!zoomHost || !brushEl) return null;
    const o = opts || {};
    const dates = Array.isArray(o.dates) ? o.dates : [];
    const nAll = dates.length;
    const CZ = root.ChartZoom;
    const UI = root.UIKit;
    const maxZoom = o.maxZoom != null ? Number(o.maxZoom) : (CZ ? CZ.MAX_ZOOM : 8);
    const minPts = Math.max(2, Math.min(Number(o.minPoints) || 6, Math.max(2, nAll - 1)));
    const minSpan = Math.max(minPts, Math.ceil(nAll / Math.max(1, maxZoom)));

    if (!UI || typeof UI.mountTimeBrush !== 'function' || nAll <= minSpan) {
      clear(zoomHost);
      brushEl.innerHTML = '';
      return null;
    }

    const czState = CZ ? CZ.state(zoomHost) : { xZoom: 1, xCenter: 0.5 };
    const xv = CZ ? CZ.view(nAll, czState, minPts, maxZoom) : { vs: 0, ve: nAll - 1 };
    const baseKey = o.baseKey != null ? String(o.baseKey) : `${nAll}|${dates[0]}|${dates[nAll - 1]}`;
    const cur = zoomHost._ctbState;

    if (!cur || cur.brushEl !== brushEl || cur.baseKey !== baseKey) {
      clear(zoomHost);
      brushEl.innerHTML = '';
      const ctrl = UI.mountTimeBrush(brushEl, {
        dates,
        startIdx: xv.vs,
        endIdx: xv.ve,
        minSpan,
        onChange: (s, e) => {
          if (CZ) {
            const zst = CZ.state(zoomHost);
            const next = rangeToZoomState(nAll, s, e, minSpan);
            zst.xZoom = next.xZoom;
            zst.xCenter = next.xCenter;
            CZ.sync(zoomHost);
          }
          if (typeof o.onChange === 'function') o.onChange(s, e);
        },
      });
      if (ctrl) {
        zoomHost._ctbState = { ctrl, brushEl, baseKey };
      }
      return ctrl || null;
    }

    if (cur.ctrl && typeof cur.ctrl.isDragging === 'function' && !cur.ctrl.isDragging()) {
      cur.ctrl.setRange(xv.vs, xv.ve);
    }
    return cur.ctrl || null;
  }

  const api = { rangeToZoomState, sync, clear };
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.ChartTimeBrush = api;
    if (root.App) root.App.timeBrush = api;
    if (root.ChartZoom) root.ChartZoom.syncBrush = sync;
  }
})(typeof window !== 'undefined' ? window : globalThis);
