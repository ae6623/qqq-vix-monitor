(function () {
  'use strict';

  const LEVELS = [1, 1.5, 2, 3, 4, 6, 8];
  const MAX_ZOOM = LEVELS[LEVELS.length - 1];
  const DEFAULT_MIN_POINTS = 6;
  const WHEEL_LOCK_MS = 650;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function maxZoomOf(source) {
    const v = Number(source);
    if (Number.isFinite(v) && v > 1) return Math.min(64, Math.max(1, v));
    return MAX_ZOOM;
  }

  function levelsFor(maxZoom) {
    const mz = maxZoomOf(maxZoom);
    if (mz <= MAX_ZOOM) return LEVELS.filter((v) => v < mz - 0.04).concat(mz);
    const out = LEVELS.filter((v) => v < mz - 0.04);
    [12, 16, 24, 32, 48].forEach((v) => {
      if (v < mz - 0.04) out.push(v);
    });
    out.push(mz);
    return out.filter((v, i) => out.indexOf(v) === i).sort((a, b) => a - b);
  }

  function state(host) {
    if (!host) return { xZoom: 1, xCenter: 0.5, yZoom: 1, baseKey: null };
    if (!host._czState) {
      host._czState = { xZoom: 1, xCenter: 0.5, yZoom: 1, baseKey: null };
    }
    return host._czState;
  }

  function ensureBase(host, key) {
    if (!host || key == null) return false;
    const st = state(host);
    if (st.baseKey === key) return false;
    st.baseKey = key;
    st.xZoom = 1;
    st.xCenter = 0.5;
    return true;
  }

  function fmt(z) {
    const num = Number(z) || 1;
    return `×${Math.abs(num - Math.round(num)) < 0.05 ? String(Math.round(num)) : num.toFixed(1)}`;
  }

  function minPointsOf(minPoints, total) {
    const mp = Number(minPoints) > 1 ? Math.round(Number(minPoints)) : DEFAULT_MIN_POINTS;
    return Math.max(2, Math.min(Math.max(2, total || 2), mp));
  }

  function view(total, st, minPoints, maxZoom) {
    const n = Math.max(0, Math.round(Number(total) || 0));
    if (!(n > 1)) return { vs: 0, ve: Math.max(0, n - 1), span: Math.max(1, n), zoom: 1 };
    const sObj = st || { xZoom: 1, xCenter: 0.5 };
    const mp = minPointsOf(minPoints, n);
    const z = clamp(Number(sObj.xZoom) || 1, 1, maxZoomOf(maxZoom));
    const span = Math.max(mp, Math.min(n, Math.round(n / z)));
    const centerIdx = clamp((sObj.xCenter == null ? 0.5 : Number(sObj.xCenter)) * (n - 1), 0, n - 1);
    let s = Math.round(centerIdx - (span - 1) / 2);
    s = Math.max(0, Math.min(n - span, s));
    return { vs: s, ve: s + span - 1, span, zoom: n / span };
  }

  function applyX(st, nextZoom, anchorFrac, total, minPoints, maxZoom) {
    const n = Math.max(0, Math.round(Number(total) || 0));
    if (!st || !(n > 1)) return;
    const cur = view(n, st, minPoints, maxZoom);
    const f = clamp(anchorFrac == null ? 0.5 : Number(anchorFrac) || 0, 0, 1);
    const ci = cur.vs + f * (cur.ve - cur.vs);
    const z = clamp(Number(nextZoom) || 1, 1, maxZoomOf(maxZoom));
    const mp = minPointsOf(minPoints, n);
    const span = Math.max(mp, Math.min(n, Math.round(n / z)));
    let s = Math.round(ci - f * (span - 1));
    s = Math.max(0, Math.min(n - span, s));
    st.xZoom = n / span;
    st.xCenter = (s + (span - 1) / 2) / (n - 1);
  }

  function resetX(st) {
    if (!st) return;
    st.xZoom = 1;
    st.xCenter = 0.5;
  }

  function resetY(st) {
    if (!st) return;
    st.yZoom = 1;
  }

  function resetAll(st) {
    resetX(st);
    resetY(st);
  }

  function stepX(st, dir, total, minPoints, maxZoom) {
    if (!st) return;
    const n = Math.max(0, Math.round(Number(total) || 0));
    if (!(n > 1)) return;
    const mz = maxZoomOf(maxZoom);
    const levels = levelsFor(mz);
    const cur = view(n, st, minPoints, mz);
    let next;
    if (dir === 'out') {
      next = 1;
      for (let i = 0; i < levels.length; i++) {
        if (levels[i] < cur.zoom - 0.04) next = levels[i];
      }
    } else {
      next = mz;
      for (let i = 0; i < levels.length; i++) {
        if (levels[i] > cur.zoom + 0.04) { next = levels[i]; break; }
      }
    }
    applyX(st, next, 0.5, n, minPoints, mz);
  }

  function stepY(st, dir) {
    if (!st) return;
    const cur = clamp(Number(st.yZoom) || 1, 1, MAX_ZOOM);
    let idx = LEVELS.findIndex((v) => v >= cur - 1e-6);
    if (idx < 0) idx = LEVELS.length - 1;
    if (dir === 'in') idx = Math.min(LEVELS.length - 1, idx + 1);
    else if (dir === 'out') idx = Math.max(0, idx - 1);
    else idx = 0;
    st.yZoom = LEVELS[idx];
  }

  function applyYFactor(st, factor) {
    if (!st) return;
    const cur = clamp(Number(st.yZoom) || 1, 1, MAX_ZOOM);
    const next = clamp(cur * (Number(factor) || 1), 1, MAX_ZOOM);
    st.yZoom = next < 1.02 ? 1 : next;
  }

  function toolbar(opts) {
    opts = opts || {};
    const toolsClass = opts.toolsClass || 'ui-chart-tools';
    const hintClass = opts.hintClass || 'ui-chart-hint';
    const labelClass = opts.labelClass || 'ui-chart-zoom-label';
    const groupClass = opts.groupClass || 'ui-zoom';
    const btnClass = opts.btnClass || 'ui-zoom-btn';
    const resetClass = opts.resetClass || 'ui-zoom-btn ui-zoom-reset';
    const xValClass = opts.xValClass || 'cz-zoom-val';
    const yValClass = opts.yValClass || 'ui-zoom-val cz-zoom-val';
    const showX = opts.showX !== false;
    const showY = opts.showY !== false;
    const hint = opts.hint != null ? opts.hint : '滚轮/双指捏合缩放横轴 · 拖动平移 · 双击重置';
    const ariaLabel = opts.ariaLabel || '折线图横轴缩放';
    const xExtraAttr = opts.xExtraAttr ? ` ${opts.xExtraAttr}="in"` : '';
    const xExtraAttrOut = opts.xExtraAttr ? ` ${opts.xExtraAttr}="out"` : '';
    const xExtraAttrReset = opts.xExtraAttr ? ` ${opts.xExtraAttr}="reset"` : '';
    const yExtraAttr = opts.yExtraAttr ? ` ${opts.yExtraAttr}="in"` : '';
    const yExtraAttrOut = opts.yExtraAttr ? ` ${opts.yExtraAttr}="out"` : '';
    const yExtraAttrReset = opts.yExtraAttr ? ` ${opts.yExtraAttr}="reset"` : '';
    const yLegacyIn = opts.yLegacy === false ? '' : ' data-ui-zoom="in"';
    const yLegacyOut = opts.yLegacy === false ? '' : ' data-ui-zoom="out"';
    const yLegacyReset = opts.yLegacy === false ? '' : ' data-ui-zoom="reset"';
    const parts = [];
    if (hint) parts.push(`<span class="${hintClass}" title="滚轮或双指捏合缩放横轴，按住拖动平移，双击恢复">${hint}</span>`);
    if (showX) {
      parts.push(`<span class="${labelClass}">横轴缩放</span><div class="${groupClass}" role="group" aria-label="${ariaLabel}"><button type="button" class="${btnClass}" data-cz-x="in"${xExtraAttr} title="放大横轴（聚焦更短时间窗口）">+</button><button type="button" class="${btnClass}" data-cz-x="out"${xExtraAttrOut} title="缩小横轴（查看更长日期范围）">−</button><button type="button" class="${resetClass}" data-cz-x="reset"${xExtraAttrReset} title="恢复默认横轴">重置</button><span class="${xValClass}" data-cz-val="x" aria-live="polite">×1</span></div>`);
    }
    if (showY) {
      parts.push(`<span class="${labelClass}">纵轴缩放</span><div class="${groupClass}" role="group" aria-label="折线图纵轴缩放"><button type="button" class="${btnClass}" data-cz-y="in"${yExtraAttr}${yLegacyIn} title="放大纵轴（自适应加高画布，拉开密集折线）">+</button><button type="button" class="${btnClass}" data-cz-y="out"${yExtraAttrOut}${yLegacyOut} title="缩小纵轴（自适应降低画布）">−</button><button type="button" class="${resetClass}" data-cz-y="reset"${yExtraAttrReset}${yLegacyReset} title="恢复默认纵轴">重置</button><span class="${yValClass}" data-cz-val="y" aria-live="polite">×1</span></div>`);
    }
    if (opts.extra) parts.push(opts.extra);
    return `<div class="${toolsClass}" data-cz-tools>${parts.join('')}</div>`;
  }

  function mountBar(host, opts) {
    if (!host) return null;
    opts = opts || {};
    if (host._czBar && host._czBar.isConnected) return host._czBar;
    const html = toolbar(Object.assign({ toolsClass: 'ui-chart-tools chart-zoom-bar' }, opts));
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const bar = tmp.firstElementChild;
    if (host.parentNode) host.parentNode.insertBefore(bar, host);
    host._czBar = bar;
    return bar;
  }

  function getTotalOf(host) {
    const o = host._czOpts || {};
    if (typeof o.getTotal === 'function') return Math.max(0, Math.round(Number(o.getTotal()) || 0));
    if (o.total != null) return Math.max(0, Math.round(Number(o.total) || 0));
    return 0;
  }

  function getMinPointsOf(host) {
    const o = host._czOpts || {};
    return o.minPoints;
  }

  function getControlsOf(host) {
    const o = host._czOpts || {};
    if (o.controls) return o.controls;
    if (host.querySelector) {
      const bar = host.querySelector('[data-cz-tools]');
      if (bar) return bar;
    }
    return host;
  }

  function getSurfaceOfHost(host, opts) {
    const o = opts || host._czOpts || {};
    if (typeof o.getSurface === 'function') return o.getSurface();
    if (typeof o.getSvg === 'function') return o.getSvg();
    if (host.tagName && host.tagName.toLowerCase() === 'svg') return host;
    if (typeof o.canvas === 'function') {
      const cv = o.canvas();
      if (cv) return cv;
    }
    if (o.surfaceSelector && host.querySelector) return host.querySelector(o.surfaceSelector);
    if (o.svgSelector && host.querySelector) return host.querySelector(o.svgSelector);
    if (host.querySelector) return host.querySelector('svg');
    return null;
  }

  function inChart(host, target, o) {
    o = o || host._czOpts || {};
    if (!target || !target.closest) return false;
    if (o.controls && o.controls.contains && o.controls.contains(target)) return false;
    if (target.closest('[data-cz-tools], .ui-chart-tools, .etp-proj-tools, .chart-zoom-bar, .sfc-zoom-tools')) return false;
    const surface = getSurfaceOfHost(host, o);
    if (!surface) return false;
    return surface === target || surface.contains(target);
  }

  function fracAt(host, clientX) {
    const o = host._czOpts || {};
    if (typeof o.getFrac === 'function') {
      const f = o.getFrac(clientX);
      if (f != null && Number.isFinite(Number(f))) return clamp(Number(f), 0, 1);
    }
    const hit = o.hitSelector && host.querySelector ? host.querySelector(o.hitSelector) : null;
    const el = hit && hit.getBoundingClientRect().width > 0 ? hit : getSurfaceOfHost(host, o);
    if (!el) return 0.5;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return 0.5;
    return clamp((clientX - r.left) / r.width, 0, 1);
  }

  function plotPxOf(host) {
    const o = host._czOpts || {};
    if (typeof o.getPlotPx === 'function') return Math.max(1, Number(o.getPlotPx()) || 1);
    const hit = o.hitSelector && host.querySelector ? host.querySelector(o.hitSelector) : null;
    const el = hit && hit.getBoundingClientRect().width > 0 ? hit : getSurfaceOfHost(host, o);
    const r = el ? el.getBoundingClientRect() : null;
    return Math.max(1, r ? r.width : 1);
  }

  function sync(host) {
    if (!host) return;
    const o = host._czOpts || {};
    const st = state(host);
    const total = getTotalOf(host);
    const minPoints = getMinPointsOf(host);
    const maxZoom = maxZoomOf(o.maxZoom);
    const scope = getControlsOf(host);
    const vr = view(total, st, minPoints, maxZoom);
    const hasData = total > 1;
    const minPts = minPointsOf(minPoints, total);
    const xAtBase = st.xZoom <= 1.001 || vr.zoom <= 1.001;
    const xAtMax = hasData && (st.xZoom >= maxZoom - 0.01 || vr.span <= minPts);
    const yAtMax = st.yZoom >= MAX_ZOOM - 0.01;
    const yAtBase = st.yZoom <= 1.001;
    const setDis = (sel, dis) => {
      if (!scope || !scope.querySelectorAll) return;
      scope.querySelectorAll(sel).forEach((el) => { el.disabled = !!dis; });
    };
    setDis('[data-cz-x="in"]', !hasData || xAtMax);
    setDis('[data-cz-x="out"]', !hasData || xAtBase);
    setDis('[data-cz-x="reset"]', !hasData || xAtBase);
    setDis('[data-cz-y="in"]', !hasData || yAtMax);
    setDis('[data-cz-y="out"]', !hasData || yAtBase);
    setDis('[data-cz-y="reset"]', !hasData || yAtBase);
    if (scope && scope.querySelector) {
      const xv = scope.querySelector('[data-cz-val="x"]');
      if (xv) xv.textContent = fmt(vr.zoom);
      const yv = scope.querySelector('[data-cz-val="y"]');
      if (yv) yv.textContent = fmt(st.yZoom);
    }
    const surface = getSurfaceOfHost(host, o);
    if (surface && surface.classList) {
      surface.classList.add('cz-bound');
      surface.classList.toggle('cz-can-pan', vr.zoom > 1.001);
    }
    host.classList.add('cz-bound');
    host.classList.toggle('cz-can-pan', vr.zoom > 1.001);
  }

  function schedule(host, axis) {
    if (!host) return;
    if (!host._czPending) host._czPending = {};
    host._czPending[axis] = true;
    if (host._czRaf) return;
    host._czRaf = requestAnimationFrame(() => {
      host._czRaf = 0;
      const p = host._czPending || {};
      host._czPending = null;
      const o = host._czOpts || {};
      const kind = p.x && p.y ? 'all' : (p.y ? 'y' : 'x');
      if (typeof o.onChange === 'function') o.onChange(kind, 'gesture');
      sync(host);
    });
  }

  function applyButton(host, axis, act) {
    if (!host) return;
    const o = host._czOpts || {};
    const st = state(host);
    const total = getTotalOf(host);
    const minPoints = getMinPointsOf(host);
    if (axis === 'x') {
      if (act === 'reset') resetX(st);
      else if (total > 1) stepX(st, act, total, minPoints, maxZoomOf(o.maxZoom));
    } else if (axis === 'y') {
      if (act === 'reset') resetY(st);
      else stepY(st, act);
    }
    if (typeof o.onChange === 'function') o.onChange(axis, act);
    sync(host);
  }

  function destroy(host) {
    if (!host) return;
    if (host._czAbort) {
      try { host._czAbort.abort(); } catch (e) {}
      host._czAbort = null;
    }
    host._czBound = false;
    if (host._czRaf) {
      cancelAnimationFrame(host._czRaf);
      host._czRaf = 0;
    }
  }

  const controlsOwners = new WeakMap();

  function bind(host, opts) {
    if (!host) return null;
    opts = opts || {};
    host._czOpts = opts;
    if (opts.baseKey != null) ensureBase(host, opts.baseKey);
    const st = state(host);
    if (host._czBound) {
      sync(host);
      return host;
    }
    host._czBound = true;
    const ac = new AbortController();
    host._czAbort = ac;
    const sig = ac.signal;
    const alive = () => host.isConnected || host === document.body;
    const current = () => host._czOpts || {};
    const clickRoot = opts.controls || host;
    controlsOwners.set(clickRoot, host);

    clickRoot.addEventListener('click', (ev) => {
      if (!alive()) return;
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-cz-x], [data-cz-y]') : null;
      if (!btn || !clickRoot.contains(btn)) return;
      // 容器内嵌套了独立图表时，内层缩放按钮只归内层控件所有，避免冒泡触发外层容器重绘
      let nestedRoot = btn.parentElement;
      while (nestedRoot && nestedRoot !== clickRoot) {
        const owner = controlsOwners.get(nestedRoot);
        if (owner && owner !== host) return;
        nestedRoot = nestedRoot.parentElement;
      }
      if (btn.disabled) return;
      ev.preventDefault();
      const ax = btn.getAttribute('data-cz-x');
      const ay = btn.getAttribute('data-cz-y');
      if (ax) applyButton(host, 'x', ax);
      else if (ay) applyButton(host, 'y', ay);
    }, { signal: sig });

    let lastWheelZoomAt = 0;
    host.addEventListener('wheel', (ev) => {
      if (!alive()) return;
      const o = current();
      if (!inChart(host, ev.target, o)) return;
      const total = getTotalOf(host);
      if (!(total > 1)) return;
      const currentSt = state(host);
      const now = Date.now();
      const lockMs = o.wheelLockMs != null ? Number(o.wheelLockMs) : WHEEL_LOCK_MS;
      if (ev.shiftKey) {
        const d = Math.abs(ev.deltaY) >= Math.abs(ev.deltaX) ? ev.deltaY : ev.deltaX;
        if (!d) return;
        ev.preventDefault();
        lastWheelZoomAt = now;
        applyYFactor(currentSt, Math.exp(-clamp(d, -240, 240) * 0.0018));
        schedule(host, 'y');
        return;
      }
      const vr = view(total, currentSt, getMinPointsOf(host), maxZoomOf(o.maxZoom));
      if (!ev.ctrlKey && ev.deltaY > 0 && vr.zoom <= 1.001) {
        // 刚刚在图内缩放回 ×1 后的惯性冷却期内继续拦截默认滚动，防止滚轮/触控板惯性把页面甩到下面
        if (lockMs > 0 && (now - lastWheelZoomAt) < lockMs) {
          ev.preventDefault();
          lastWheelZoomAt = now;
        }
        return;
      }
      ev.preventDefault();
      lastWheelZoomAt = now;
      const f = fracAt(host, ev.clientX);
      const factor = Math.exp(-clamp(ev.deltaY, -240, 240) * (ev.ctrlKey ? 0.008 : 0.0018));
      applyX(currentSt, currentSt.xZoom * factor, f, total, getMinPointsOf(host), maxZoomOf(o.maxZoom));
      schedule(host, 'x');
    }, { signal: sig, passive: false });

    host.addEventListener('dblclick', (ev) => {
      if (!alive()) return;
      if (!inChart(host, ev.target, current())) return;
      const stNow = state(host);
      if (stNow.xZoom <= 1.001) return;
      resetX(stNow);
      schedule(host, 'x');
    }, { signal: sig });

    let drag = null;
    host.addEventListener('pointerdown', (ev) => {
      if (!alive()) return;
      if (ev.pointerType === 'touch') return;
      if (ev.button !== 0) return;
      if (!inChart(host, ev.target, current())) return;
      const total = getTotalOf(host);
      if (!(total > 1)) return;
      const vr = view(total, state(host), getMinPointsOf(host), maxZoomOf(current().maxZoom));
      if (vr.zoom <= 1.001) return;
      drag = {
        id: ev.pointerId,
        startX: ev.clientX,
        vs: vr.vs,
        span: Math.max(1, vr.span || (vr.ve - vr.vs + 1)),
        total,
        plotPx: plotPxOf(host),
        moved: false,
      };
      ev.preventDefault();
    }, { signal: sig });

    const endDrag = (ev) => {
      if (drag && ev && ev.pointerId != null && ev.pointerId !== drag.id) return;
      if (drag) {
        const surface = getSurfaceOfHost(host, current());
        if (surface && surface.classList) surface.classList.remove('is-panning');
        host.classList.remove('is-cz-panning');
        drag = null;
      }
    };
    window.addEventListener('pointermove', (ev) => {
      if (!alive()) { destroy(host); return; }
      if (!drag || ev.pointerId !== drag.id) return;
      const dx = ev.clientX - drag.startX;
      if (!drag.moved && Math.abs(dx) < 5) return;
      drag.moved = true;
      const total = drag.total;
      if (!(total > 1)) return;
      const span = drag.span;
      const maxStart = Math.max(0, total - span);
      let s = Math.round(drag.vs - (dx / drag.plotPx) * (span - 1));
      s = Math.max(0, Math.min(maxStart, s));
      const stNow = state(host);
      stNow.xZoom = total / span;
      stNow.xCenter = (s + (span - 1) / 2) / (total - 1);
      const surface = getSurfaceOfHost(host, current());
      if (surface && surface.classList) surface.classList.add('is-panning');
      host.classList.add('is-cz-panning');
      schedule(host, 'x');
    }, { signal: sig, passive: false });
    window.addEventListener('pointerup', endDrag, { signal: sig });
    window.addEventListener('pointercancel', endDrag, { signal: sig });

    let pinch = null;
    let touchStart = null;
    const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const touchMidX = (t) => (t[0].clientX + t[1].clientX) / 2;
    const anyTouchInChart = (ev) => {
      const o = current();
      if (ev.target && inChart(host, ev.target, o)) return true;
      if (ev.touches) {
        for (let i = 0; i < ev.touches.length; i++) {
          const tt = ev.touches[i];
          if (tt && tt.target && inChart(host, tt.target, o)) return true;
        }
      }
      return false;
    };
    host.addEventListener('touchstart', (ev) => {
      if (!alive()) return;
      const total = getTotalOf(host);
      if (!(total > 1)) return;
      if (ev.touches.length === 2) {
        if (!anyTouchInChart(ev)) return;
        pinch = { dist: Math.max(1, touchDist(ev.touches)), f: fracAt(host, touchMidX(ev.touches)), zoom: state(host).xZoom, total };
        touchStart = null;
        ev.preventDefault();
      } else if (ev.touches.length === 1) {
        if (!inChart(host, ev.target, current())) return;
        const stNow = state(host);
        const vr = view(total, stNow, getMinPointsOf(host), maxZoomOf(current().maxZoom));
        if (vr.zoom <= 1.001) return;
        const t = ev.touches[0];
        touchStart = {
          x: t.clientX,
          y: t.clientY,
          decided: false,
          pan: false,
          vs: vr.vs,
          span: Math.max(1, vr.span || (vr.ve - vr.vs + 1)),
          total,
          plotPx: plotPxOf(host),
        };
      }
    }, { signal: sig, passive: false });

    host.addEventListener('touchmove', (ev) => {
      if (!alive()) return;
      if (ev.touches.length === 2 && pinch) {
        ev.preventDefault();
        const total = pinch.total;
        if (!(total > 1)) return;
        const mz = maxZoomOf(current().maxZoom);
        const dist = Math.max(1, touchDist(ev.touches));
        applyX(state(host), pinch.zoom * (dist / pinch.dist), pinch.f, total, getMinPointsOf(host), mz);
        schedule(host, 'x');
        return;
      }
      if (ev.touches.length === 1 && touchStart) {
        const t = ev.touches[0];
        const dx = t.clientX - touchStart.x;
        const dy = t.clientY - touchStart.y;
        if (!touchStart.decided && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          touchStart.decided = true;
          touchStart.pan = Math.abs(dx) > Math.abs(dy);
        }
        if (touchStart.pan) {
          ev.preventDefault();
          const total = touchStart.total;
          const span = touchStart.span;
          if (!(total > 1) || span >= total) return;
          const maxStart = Math.max(0, total - span);
          const s = Math.max(0, Math.min(maxStart, Math.round(touchStart.vs - (dx / touchStart.plotPx) * (span - 1))));
          const stNow = state(host);
          stNow.xZoom = total / span;
          stNow.xCenter = (s + (span - 1) / 2) / (total - 1);
          schedule(host, 'x');
        }
      }
    }, { signal: sig, passive: false });

    const endTouch = (ev) => {
      if (ev.touches && ev.touches.length < 2) pinch = null;
      if (!ev.touches || !ev.touches.length) touchStart = null;
    };
    host.addEventListener('touchend', endTouch, { signal: sig, passive: true });
    host.addEventListener('touchcancel', endTouch, { signal: sig, passive: true });

    sync(host);
    return host;
  }

  window.ChartZoom = {
    LEVELS,
    MAX_ZOOM,
    maxZoomOf,
    state,
    ensureBase,
    view,
    applyX,
    resetX,
    resetY,
    resetAll,
    stepX,
    stepY,
    applyYFactor,
    fmt,
    toolbar,
    mountBar,
    bind,
    sync,
    destroy,
  };
})();
