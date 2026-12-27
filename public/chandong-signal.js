'use strict';

/* 策略与风控 · 量化美股买卖点分析系统共享组件（--cd-* 语义 token，单一来源）。
 * 数据契约：GET /api/chandong?symbol=QQQ 与 GET /api/chandong/scan?symbols=...
 * 导出：window.SiteChandongSignal.render(containerEl, data, options)
 * options: { onSymbol(symbol, force), onScan(symbols, force) }，缺省时组件自行 fetch 兜底。 */
(function initSiteChandongSignal(global) {
  if (global.SiteChandongSignal) return;

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const SYMBOL_RE = /^[A-Z][A-Z0-9.-]{0,14}$/;
  const STORAGE_KEY = 'chandong-watchlist-v1';
  const PERIODS = [
    { id: 'daily', label: '日线' },
    { id: '30m', label: '30分钟' },
    { id: 'weekly', label: '周线' },
  ];
  const PERIOD_LABEL = { daily: '日线', '30m': '30分钟', weekly: '周线' };
  const CHART_MAX_ZOOM = 32;
  const CHART_MIN_POINTS = 6;
  const LAYERS = [
    { id: 'ema', label: '8/21生命线' },
    { id: 'redline', label: '主力红线' },
    { id: 'channel', label: '回归通道' },
    { id: 'zhongshu', label: '缠论中枢' },
    { id: 'signals', label: '量化买卖点' },
    { id: 'volumeProfile', label: '筹码峰' },
  ];
  const FILTERS = [
    { id: 'all', label: '全部标的' },
    { id: 'buy_zone', label: '买点/预警B' },
    { id: 'sell_zone', label: '卖点/预警S' },
    { id: 'divergence', label: '力道背离预警' },
    { id: 'aboveRed', label: '站稳红线上方' },
    { id: 'custom', label: '自定义观察池' },
  ];
  const PLAN_KINDS = { entry: true, add: true, profit: true, stop: true };
  const STATES = new WeakMap();

  function num(v) {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  function fmt(v, digits) {
    const n = num(v);
    if (n == null) return '--';
    return n.toFixed(digits == null ? 2 : digits);
  }
  function fmtSigned(v, digits) {
    const n = num(v);
    if (n == null) return '--';
    const d = digits == null ? 2 : digits;
    return `${n > 0 ? '+' : ''}${n.toFixed(d)}`;
  }
  function fmtPct(v, digits) {
    const n = num(v);
    if (n == null) return '--';
    const d = digits == null ? 2 : digits;
    return `${n > 0 ? '+' : ''}${n.toFixed(d)}%`;
  }
  function fmtDateTime(v) {
    if (!v) return '--';
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return String(v).slice(0, 16);
    const p = (x) => String(x).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtBarTime(t) {
    const s = String(t == null ? '' : t);
    return s.length > 16 ? s.slice(0, 16) : (s || '--');
  }
  function axisDate(t) {
    const s = String(t == null ? '' : t);
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(s)) return `${s.slice(5, 10)} ${s.slice(11, 16)}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s.slice(2, 4)}.${s.slice(5, 7)}.${s.slice(8, 10)}`;
    return s.slice(0, 10);
  }
  function shortDate(t) {
    const s = String(t == null ? '' : t);
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(5, 10);
    return s;
  }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function toneClass(tone) {
    if (tone === 'up') return 'tone-up';
    if (tone === 'down') return 'tone-down';
    return 'tone-warn';
  }
  function badgeTone(tone) {
    if (tone === 'up') return 'cd-badge-up';
    if (tone === 'down') return 'cd-badge-down';
    return 'cd-badge-warn';
  }
  function trendTone(trend) {
    if (trend === 'bull') return 'tone-up';
    if (trend === 'bear') return 'tone-down';
    return 'tone-neutral';
  }
  function trendLabel(trend) {
    if (trend === 'bull') return '多头';
    if (trend === 'bear') return '空头';
    return '震荡';
  }
  function changeClass(v) {
    const n = num(v);
    if (n == null || n === 0) return 'is-flat';
    return n > 0 ? 'is-up' : 'is-down';
  }
  function signClass(v) {
    const n = num(v);
    if (n == null) return 'cd-num-muted';
    if (n > 0) return 'cd-num-up';
    if (n < 0) return 'cd-num-down';
    return 'cd-num-muted';
  }
  function safeToneClass(tone) {
    if (tone === 'up' || tone === 'down' || tone === 'warn') return `tone-${tone}`;
    return 'tone-warn';
  }
  function resonanceTone(r) {
    if (!r) return 'tone-warn';
    if (r.key === 'triple-bull') return 'tone-up';
    if (r.key === 'bear-pressure') return 'tone-down';
    if (r.weekly && r.daily && r.weekly.trend === 'bull' && r.daily.trend === 'bull') return 'tone-up';
    if (r.weekly && r.daily && r.weekly.trend === 'bear' && r.daily.trend === 'bear') return 'tone-down';
    return 'tone-warn';
  }
  function signalMeta(sig) {
    const s = sig && typeof sig === 'object' ? sig : { type: sig };
    let type = String(s.type || '');
    if (type === 'pre_buy') type = 'warn_buy';
    else if (type === 'pre_sell') type = 'warn_sell';
    const warn = s.tier === 'warn' || s.tier === 'early' || type === 'warn_buy' || type === 'warn_sell';
    const side = s.side || (warn ? (type === 'warn_buy' ? 'buy' : 'sell') : type.charAt(0) === 'S' ? 'sell' : 'buy');
    const shortLabel = s.shortLabel || (type === 'warn_buy' ? '预B' : type === 'warn_sell' ? '预S' : type);
    const label = s.label || (type === 'warn_buy' ? '预警B' : type === 'warn_sell' ? '预警S' : '');
    return { type, side, warn, early: warn, shortLabel, label };
  }

  function loadCustom() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      const out = [];
      for (const item of arr) {
        const s = String(item || '').trim().toUpperCase();
        if (SYMBOL_RE.test(s) && !out.includes(s)) out.push(s);
      }
      return out.slice(0, 24);
    } catch (_) {
      return [];
    }
  }
  function saveCustom(list) {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 24))); } catch (_) { /* 忽略隐私模式 */ }
  }

  function quickSymbols(state) {
    const meta = state.lastMeta || {};
    const list = Array.isArray(meta.quickSymbols) && meta.quickSymbols.length
      ? meta.quickSymbols
      : (state.scan && Array.isArray(state.scan.quickSymbols) ? state.scan.quickSymbols : []);
    return list.filter((q) => q && q.symbol).map((q) => ({
      symbol: String(q.symbol).toUpperCase(),
      name: String(q.name || q.symbol),
      short: String(q.short || q.symbol),
      leveraged: !!q.leveraged,
    }));
  }
  function defaultSymbols(state) {
    const list = quickSymbols(state);
    const syms = list.map((q) => q.symbol);
    if (!syms.length && state.lastSymbol) syms.push(state.lastSymbol);
    return syms;
  }
  function poolSymbols(state) {
    const defaults = defaultSymbols(state);
    const out = defaults.slice();
    for (const s of state.custom) {
      if (!out.includes(s)) out.push(s);
    }
    return out;
  }

  function ensureState(container) {
    let st = STATES.get(container);
    if (st) return st;
    st = {
      options: null,
      data: null,
      lastMeta: null,
      lastSymbol: 'QQQ',
      inputValue: null,
      period: 'daily',
      layers: { ema: true, redline: true, channel: true, zhongshu: true, signals: true, volumeProfile: true },
      custom: loadCustom(),
      watchError: '',
      searchError: '',
      pending: false,
      scan: null,
      scanLoading: false,
      scanAutoTried: false,
      scanError: '',
      filter: 'all',
      hoverVisIdx: null,
      hoverFullIdx: null,
      raf: 0,
      ro: null,
      lastW: 0,
      rectMain: null,
      rectSub: null,
      layout: null,
      zoomHost: null,
      brushCtrl: null,
      brushHost: null,
      brushKey: null,
      analogHost: null,
      analogSymbol: '',
    };
    STATES.set(container, st);
    bindEvents(container, st);
    return st;
  }

  function ensureAnalogHost(st) {
    if (st.analogHost) return st.analogHost;
    const sec = document.createElement('section');
    sec.className = 'cd-card cd-kline-analog';
    sec.setAttribute('data-cd-kline-analog', '');
    sec.innerHTML = '<div class="ka-mount-body"><div class="ka-loading">正在计算历史相似 K 线形态与关键点位…</div></div>';
    st.analogHost = sec;
    return sec;
  }

  function syncAnalog(st, sym, force) {
    if (!global.SiteKlineAnalog || typeof global.SiteKlineAnalog.mount !== 'function') return;
    const target = String(sym || st.lastSymbol || 'QQQ').trim().toUpperCase() || 'QQQ';
    const host = ensureAnalogHost(st);
    if (!force && st.analogSymbol === target && host._kaData) return;
    st.analogSymbol = target;
    const prev = host._kaState || {};
    global.SiteKlineAnalog.mount(host, {
      kind: 'qqq',
      symbol: target,
      freq: prev.freq || '1d',
      window: prev.window || 30,
      horizon: prev.horizon || 15,
      force: !!force,
    });
  }

  function bindEvents(container, st) {
    container.addEventListener('click', (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('button, [data-cd-row-symbol], [data-cd-action]') : null;
      if (!target) return;

      const removeWatch = target.closest('[data-cd-remove-watch]');
      if (removeWatch) {
        const sym = String(removeWatch.getAttribute('data-cd-remove-watch') || '').toUpperCase();
        st.custom = st.custom.filter((s) => s !== sym);
        saveCustom(st.custom);
        st.watchError = '';
        paintRadar(container, st);
        return;
      }

      const row = target.closest('[data-cd-row-symbol]');
      if (row) {
        const sym = row.getAttribute('data-cd-row-symbol');
        if (sym) {
          requestSymbol(container, st, sym, false);
          const det = container.closest('details');
          if (det && !det.open) det.open = true;
          if (typeof container.scrollIntoView === 'function') {
            try { container.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { container.scrollIntoView(); }
          }
        }
        return;
      }

      const pick = target.closest('[data-cd-pick]');
      if (pick) {
        requestSymbol(container, st, pick.getAttribute('data-cd-pick') || '', false);
        return;
      }

      const periodEl = target.closest('[data-cd-period]');
      if (periodEl) {
        const p = periodEl.getAttribute('data-cd-period');
        if (PERIOD_LABEL[p]) {
          st.period = p;
          st.hoverVisIdx = null;
          st.hoverFullIdx = null;
          updateActiveControls(container, st);
          scheduleCharts(container, st, true);
        }
        return;
      }

      const layerEl = target.closest('[data-cd-layer]');
      if (layerEl) {
        const key = layerEl.getAttribute('data-cd-layer');
        if (Object.prototype.hasOwnProperty.call(st.layers, key)) {
          st.layers[key] = !st.layers[key];
          updateActiveControls(container, st);
          scheduleCharts(container, st, true);
        }
        return;
      }

      const filterEl = target.closest('[data-cd-filter]');
      if (filterEl) {
        const id = filterEl.getAttribute('data-cd-filter');
        if (FILTERS.some((f) => f.id === id)) {
          st.filter = id;
          paintRadar(container, st);
        }
        return;
      }

      const actionEl = target.closest('[data-cd-action]');
      if (actionEl) {
        const action = actionEl.getAttribute('data-cd-action');
        if (action === 'refresh') {
          requestSymbol(container, st, currentInputSymbol(st), true);
        } else if (action === 'retry') {
          requestSymbol(container, st, currentInputSymbol(st), true);
        } else if (action === 'radar') {
          const radar = container.querySelector('[data-cd-radar], #chandongRadar');
          if (radar) {
            try { radar.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) { radar.scrollIntoView(); }
          }
        } else if (action === 'scan') {
          runScan(container, st, false);
        }
        return;
      }
    });

    container.addEventListener('submit', (ev) => {
      const form = ev.target && ev.target.closest ? ev.target.closest('form[data-cd-form]') : null;
      if (!form) return;
      ev.preventDefault();
      const kind = form.getAttribute('data-cd-form');
      if (kind === 'search') {
        const input = form.querySelector('input[data-cd-input="symbol"]');
        requestSymbol(container, st, input ? input.value : '', false);
      } else if (kind === 'watch') {
        const input = form.querySelector('input[data-cd-input="watch"]');
        addCustom(container, st, input ? input.value : '');
      }
    });

    container.addEventListener('input', (ev) => {
      const el = ev.target;
      if (!el || !el.getAttribute) return;
      if (el.getAttribute('data-cd-input') === 'symbol') {
        st.inputValue = el.value;
        if (st.searchError) {
          st.searchError = '';
          const err = container.querySelector('.cd-search-error');
          if (err) err.textContent = '';
        }
      }
    });

    container.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      const row = ev.target && ev.target.closest ? ev.target.closest('[data-cd-row-symbol]') : null;
      if (row) {
        ev.preventDefault();
        row.click();
      }
    });
  }

  function currentInputSymbol(st) {
    const raw = st.inputValue != null ? st.inputValue : (st.lastSymbol || 'QQQ');
    const s = String(raw || '').trim().toUpperCase();
    return s || 'QQQ';
  }

  function requestSymbol(container, st, rawSymbol, force) {
    const sym = String(rawSymbol || '').trim().toUpperCase();
    if (!SYMBOL_RE.test(sym)) {
      st.searchError = '请输入有效的美股代码（字母开头，可含 . -，最多 15 位）';
      paintSearchError(container, st);
      return;
    }
    st.searchError = '';
    st.inputValue = sym;
    st.hoverVisIdx = null;
    st.hoverFullIdx = null;
    st.pending = true;
    paintPendingUI(container, st);
    syncAnalog(st, sym, !!force);
    const p = (async () => {
      try {
        if (st.options && typeof st.options.onSymbol === 'function') {
          await st.options.onSymbol(sym, !!force);
        } else {
          const url = '/api/chandong?symbol=' + encodeURIComponent(sym) + (force ? '&refresh=1' : '');
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          render(container, data, st.options);
        }
      } catch (e) {
        st.searchError = '分析失败：' + (e && e.message ? e.message : String(e));
        paintSearchError(container, st);
      } finally {
        st.pending = false;
        paintPendingUI(container, st);
      }
    })();
    return p;
  }

  function paintSearchError(container, st) {
    const el = container.querySelector('.cd-search-error');
    if (el) el.textContent = st.searchError || '';
  }

  function paintPendingUI(container, st) {
    const root = container.querySelector('.cd-root');
    if (!root) return;
    root.classList.toggle('is-loading', !!st.pending);
    const btn = root.querySelector('form[data-cd-form="search"] button[type="submit"]');
    if (btn) {
      btn.disabled = !!st.pending;
      btn.textContent = st.pending ? '分析中…' : '分析买卖点';
    }
    const refreshBtn = root.querySelector('[data-cd-action="refresh"]');
    if (refreshBtn) refreshBtn.disabled = !!st.pending;
    const err = root.querySelector('.cd-search-error');
    if (err) err.textContent = st.searchError || '';
  }

  function addCustom(container, st, raw) {
    const sym = String(raw || '').trim().toUpperCase();
    if (!SYMBOL_RE.test(sym)) {
      st.watchError = '请输入有效的美股代码（字母开头，可含 . -，最多 15 位）';
      paintRadar(container, st);
      return;
    }
    const defaults = defaultSymbols(st);
    if (defaults.includes(sym) || st.custom.includes(sym)) {
      st.watchError = `${sym} 已在观察池中`;
      paintRadar(container, st);
      return;
    }
    st.custom.push(sym);
    if (st.custom.length > 24) st.custom = st.custom.slice(0, 24);
    saveCustom(st.custom);
    st.watchError = '';
    paintRadar(container, st);
  }

  function setPeriod(container, st, period) {
    if (!PERIOD_LABEL[period]) return;
    st.period = period;
    st.hoverVisIdx = null;
    st.hoverFullIdx = null;
    updateActiveControls(container, st);
    scheduleCharts(container, st, true);
  }

  function updateActiveControls(container, st) {
    const root = container.querySelector('.cd-root');
    if (!root) return;
    root.querySelectorAll('[data-cd-period]').forEach((el) => {
      const on = el.getAttribute('data-cd-period') === st.period;
      el.classList.toggle('is-active', on);
      if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    root.querySelectorAll('[data-cd-layer]').forEach((el) => {
      const on = !!st.layers[el.getAttribute('data-cd-layer')];
      el.classList.toggle('is-on', on);
      el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function chartFor(state) {
    const data = state.data;
    if (!data || !data.charts) return null;
    const c = data.charts[state.period];
    return c && typeof c === 'object' ? c : null;
  }

  function scheduleCharts(container, st, immediate) {
    if (immediate) {
      drawCharts(container, st);
      updateReadout(container, st, st.hoverFullIdx);
      return;
    }
    if (st.raf) return;
    st.raf = global.requestAnimationFrame(() => {
      st.raf = 0;
      drawCharts(container, st);
      updateReadout(container, st, st.hoverFullIdx);
    });
  }

  function sliceArr(arr, start, count) {
    const src = Array.isArray(arr) ? arr : [];
    const out = new Array(count).fill(null);
    for (let i = 0; i < count; i++) {
      const v = src[start + i];
      const n = v == null ? null : Number(v);
      out[i] = n != null && Number.isFinite(n) ? n : null;
    }
    return out;
  }
  function sliceBool(arr, start, count) {
    const src = Array.isArray(arr) ? arr : [];
    const out = new Array(count).fill(false);
    for (let i = 0; i < count; i++) out[i] = !!src[start + i];
    return out;
  }

  function chartTokens(root) {
    const cs = global.getComputedStyle(root);
    const tok = (name, fallback) => {
      const v = (cs.getPropertyValue(name) || '').trim();
      return v || fallback;
    };
    return {
      font: cs.fontFamily || 'sans-serif',
      text: tok('--cd-text', '#e8eefc'),
      muted: tok('--cd-muted', '#9aa8c0'),
      grid: tok('--cd-grid', 'rgba(148,163,184,.16)'),
      border: tok('--cd-border', 'rgba(148,163,184,.22)'),
      up: tok('--cd-up', '#f87171'),
      down: tok('--cd-down', '#34d399'),
      warn: tok('--cd-warn', '#fbbf24'),
      accent: tok('--cd-accent', '#38bdf8'),
      ema8: tok('--cd-ema8', '#fbbf24'),
      ema21: tok('--cd-ema21', '#38bdf8'),
      redline: tok('--cd-redline', '#f97316'),
      channel: tok('--cd-channel', '#a78bfa'),
      zhongshu: tok('--cd-zhongshu', '#38bdf8'),
      poc: tok('--cd-poc', '#94a3b8'),
      forceBull: tok('--cd-force-bull', '#f59e0b'),
      forceBear: tok('--cd-force-bear', '#38bdf8'),
      cross: tok('--cd-cross', '#cbd5e1'),
      neutral: tok('--cd-candle-neutral', '#94a3b8'),
      preBg: tok('--cd-pre-bg', '#334155'),
      preFg: tok('--cd-pre-fg', '#cbd5e1'),
      preBd: tok('--cd-pre-bd', '#64748b'),
    };
  }
  function roundRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  function strokeSeries(ctx, arr, yOf, color, width, dash, alpha) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = width || 1;
    ctx.setLineDash(Array.isArray(dash) ? dash : []);
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (v == null) { pen = false; continue; }
      const x = yOf.xAt(i);
      const y = yOf.y(v);
      if (!pen) { ctx.moveTo(x, y); pen = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function resizeCanvas(canvas, width, height, dpr) {
    const bw = Math.max(1, Math.round(width * dpr));
    const bh = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return ctx;
  }

  function chartBaseKey(st, chart) {
    const bars = chart && Array.isArray(chart.bars) ? chart.bars : [];
    const sym = st.data && st.data.symbol ? st.data.symbol : '';
    const first = bars.length ? (bars[0] && bars[0].t) : '';
    const last = bars.length ? (bars[bars.length - 1] && bars[bars.length - 1].t) : '';
    return `${sym}|${st.period}|${bars.length}|${first}|${last}`;
  }

  function clearBrush(st) {
    if (st.zoomHost && global.ChartTimeBrush && typeof global.ChartTimeBrush.clear === 'function') {
      try { global.ChartTimeBrush.clear(st.zoomHost); } catch (_) { /* 忽略 */ }
    }
    if (st.brushCtrl) {
      try { st.brushCtrl.destroy(); } catch (_) { /* 忽略 */ }
      st.brushCtrl = null;
    }
    st.brushHost = null;
    st.brushKey = null;
  }

  function disposeChart(st) {
    clearBrush(st);
    if (st.zoomHost && global.ChartZoom && typeof global.ChartZoom.destroy === 'function') {
      try { global.ChartZoom.destroy(st.zoomHost); } catch (_) { /* 忽略 */ }
    }
    st.zoomHost = null;
  }

  function bindChartZoom(container, st, stack, root, baseKey, chart, chartMinPts) {
    const CZ = global.ChartZoom;
    if (!CZ || typeof CZ.bind !== 'function') return;
    const tools = root.querySelector('[data-cz-tools]');
    st.zoomHost = stack;
    CZ.bind(stack, {
      baseKey,
      controls: tools,
      minPoints: chartMinPts,
      maxZoom: CHART_MAX_ZOOM,
      getSurface: () => stack,
      getTotal: () => {
        const c = chartFor(st);
        const bars = c && Array.isArray(c.bars) ? c.bars : (chart && Array.isArray(chart.bars) ? chart.bars : []);
        return bars.length;
      },
      getFrac: (clientX) => {
        const rect = st.rectMain;
        const lay = st.layout;
        if (!rect || !lay || !(lay.innerW > 0)) return 0.5;
        return clamp((clientX - rect.left - lay.pad.l) / lay.innerW, 0, 1);
      },
      getPlotPx: () => {
        const lay = st.layout;
        if (lay && lay.innerW > 0) return lay.innerW;
        return st.rectMain && st.rectMain.width > 0 ? Math.max(1, st.rectMain.width) : 1;
      },
      onChange: (kind) => {
        if (kind === 'x' || kind === 'all') {
          st.hoverVisIdx = null;
          st.hoverFullIdx = null;
        }
        scheduleCharts(container, st, false);
      },
    });
    CZ.sync(stack);
  }

  function syncTimeBrush(container, st, root, chart, xv, nAll, baseKey) {
    const hostEl = root.querySelector('[data-cd-brush]');
    const stack = container.querySelector('[data-cd-chart-stack]');
    if (!hostEl || !stack) return;
    if (global.ChartTimeBrush && typeof global.ChartTimeBrush.sync === 'function') {
      const dates = (chart.bars || []).map((b) => String((b && b.t) || '').slice(0, 10));
      const ctrl = global.ChartTimeBrush.sync(stack, hostEl, {
        dates,
        baseKey,
        minPoints: CHART_MIN_POINTS,
        maxZoom: CHART_MAX_ZOOM,
        onChange: () => {
          st.hoverVisIdx = null;
          st.hoverFullIdx = null;
          scheduleCharts(container, st, false);
        },
      });
      st.brushCtrl = ctrl;
      st.brushHost = ctrl ? hostEl : null;
      st.brushKey = ctrl ? baseKey : null;
      return;
    }
    clearBrush(st);
    hostEl.innerHTML = '';
  }

  function drawCharts(container, st) {
    const root = container.querySelector('.cd-root');
    if (!root) return;
    const stack = root.querySelector('[data-cd-chart-stack]');
    const main = root.querySelector('canvas[data-cd-canvas="main"]');
    const sub = root.querySelector('canvas[data-cd-canvas="sub"]');
    if (!stack || !main || !sub) return;
    const chart = chartFor(st);
    const hasBars = !!(chart && chart.available !== false && Array.isArray(chart.bars) && chart.bars.length);
    if (!hasBars) {
      st.layout = null;
      st.viewEnd = null;
      st.rectMain = null;
      st.rectSub = null;
      clearBrush(st);
      stack.classList.add('is-empty');
      const note = root.querySelector('[data-cd-chart-empty]');
      if (note) {
        note.textContent = (chart && chart.note) || (st.data && st.data.available === false ? '数据暂不可用' : '当前周期暂无 K 线数据');
      }
      return;
    }
    const width = Math.floor(stack.clientWidth || 0);
    if (width < 20) return;
    stack.classList.remove('is-empty');
    st.lastW = width;

    const isMobile = width < 560;
    const mainH = isMobile ? 292 : 380;
    const subH = isMobile ? 122 : 152;
    const pad = { l: 8, r: isMobile ? 46 : 56, t: 14, b: 22 };
    const innerW = Math.max(40, width - pad.l - pad.r);
    const mainInnerH = mainH - pad.t - pad.b;
    const subInnerH = subH - pad.t - pad.b;
    const dpr = Math.min(2, global.devicePixelRatio || 1);
    const ctxM = resizeCanvas(main, width, mainH, dpr);
    const ctxS = resizeCanvas(sub, width, subH, dpr);
    if (!ctxM || !ctxS) return;
    const C = chartTokens(root);
    const font = C.font;
    const fontMuted = `10px ${font}`;
    const fontBold = `700 10px ${font}`;

    const CZ = global.ChartZoom;
    const nAll = chart.bars.length;
    const baseKey = chartBaseKey(st, chart);
    const czState = CZ ? CZ.state(stack) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ) {
      const baseChanged = CZ.ensureBase(stack, baseKey);
      if (baseChanged) CZ.resetY(czState);
    }
    const chartMinPts = Math.max(2, Math.min(CHART_MIN_POINTS, Math.max(2, nAll) - 1));
    const xv = CZ ? CZ.view(nAll, czState, chartMinPts, CHART_MAX_ZOOM) : { vs: 0, ve: nAll - 1, span: nAll, zoom: 1 };
    const start = clamp(xv.vs, 0, Math.max(0, nAll - 1));
    const count = Math.max(1, Math.min(xv.span, nAll - start));
    st.viewEnd = start + count - 1;
    const bars = chart.bars.slice(start, start + count);
    const ovRaw = chart.overlay || {};
    const ov = {
      ema8: sliceArr(ovRaw.ema8, start, count),
      ema21: sliceArr(ovRaw.ema21, start, count),
      redLine: sliceArr(ovRaw.redLine, start, count),
      mid: sliceArr(ovRaw.mid, start, count),
      upper: sliceArr(ovRaw.upper, start, count),
      lower: sliceArr(ovRaw.lower, start, count),
      channelPos: sliceArr(ovRaw.channelPos, start, count),
    };
    const forceRaw = chart.force || {};
    const force = {
      bull: sliceArr(forceRaw.bull, start, count),
      bear: sliceArr(forceRaw.bear, start, count),
      net: sliceArr(forceRaw.net, start, count),
      topDiv: sliceBool(forceRaw.topDiv, start, count),
      bottomDiv: sliceBool(forceRaw.bottomDiv, start, count),
    };
    const signals = (Array.isArray(chart.signals) ? chart.signals : [])
      .filter((s) => s && s.idx >= start && s.idx < start + count)
      .map((s) => ({ ...s, vi: s.idx - start }));
    const zones = (Array.isArray(chart.zones) ? chart.zones : [])
      .map((z) => ({
        ...z,
        from: Math.max(0, Number(z.from) - start),
        to: Math.min(count - 1, Number(z.to) - start),
      }))
      .filter((z) => Number.isFinite(z.from) && Number.isFinite(z.to) && z.to >= z.from && z.to >= 0 && z.from < count);

    const slot = innerW / count;
    const xAt = (vi) => pad.l + (vi + 0.5) * slot;

    // 主图价格范围
    let min = Infinity;
    let max = -Infinity;
    const extend = (v) => {
      const n = num(v);
      if (n == null) return;
      if (n < min) min = n;
      if (n > max) max = n;
    };
    for (const b of bars) { extend(b.l); extend(b.h); }
    if (st.layers.ema) { for (const v of ov.ema8) extend(v); for (const v of ov.ema21) extend(v); }
    if (st.layers.redline) for (const v of ov.redLine) extend(v);
    if (st.layers.channel) { for (const v of ov.mid) extend(v); for (const v of ov.upper) extend(v); for (const v of ov.lower) extend(v); }
    if (st.layers.zhongshu) for (const z of zones) { extend(z.zg); extend(z.zd); }
    if (!Number.isFinite(min) || !Number.isFinite(max)) return;
    if (min === max) { min *= 0.99; max *= 1.01; }
    const priceSpan = max - min;
    let lo = min - priceSpan * 0.06;
    let hi = max + priceSpan * 0.06;
    const yZoom = CZ ? clamp(Number(czState.yZoom) || 1, 1, CZ.MAX_ZOOM) : 1;
    if (yZoom > 1.001) {
      const mid = (lo + hi) / 2;
      const half = (hi - lo) / (2 * yZoom);
      lo = mid - half;
      hi = mid + half;
    }
    const yOf = (v) => pad.t + ((hi - v) / (hi - lo)) * mainInnerH;

    // 横向日期刻度
    const tickCount = isMobile ? 3 : 5;
    const tickVis = [];
    for (let k = 0; k < tickCount; k++) {
      const vi = tickCount === 1 ? 0 : Math.round((k * (count - 1)) / (tickCount - 1));
      if (!tickVis.includes(vi)) tickVis.push(vi);
    }

    function drawXAxis(ctx, paneBottom, withLabels) {
      ctx.save();
      ctx.strokeStyle = C.grid;
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = 1;
      for (const vi of tickVis) {
        const x = Math.round(xAt(vi)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, pad.t);
        ctx.lineTo(x, paneBottom);
        ctx.stroke();
      }
      ctx.restore();
      if (!withLabels) return;
      ctx.save();
      ctx.fillStyle = C.muted;
      ctx.font = fontMuted;
      ctx.textBaseline = 'top';
      for (const vi of tickVis) {
        const x = xAt(vi);
        const label = axisDate(bars[vi] && bars[vi].t);
        let align = 'center';
        let tx = x;
        if (vi === 0) { align = 'left'; tx = pad.l; ctx.textAlign = align; }
        else if (vi === count - 1) { align = 'right'; tx = width - pad.r; }
        ctx.textAlign = align;
        ctx.fillText(label, tx, paneBottom + 6);
      }
      ctx.restore();
    }

    // ===== 主图 =====
    ctxM.save();
    ctxM.fillStyle = C.grid;
    ctxM.strokeStyle = C.grid;
    ctxM.lineWidth = 1;
    ctxM.textAlign = 'left';
    ctxM.textBaseline = 'middle';
    ctxM.font = fontMuted;
    const gridLines = 4;
    for (let g = 1; g < gridLines; g++) {
      const v = hi - ((hi - lo) * g) / gridLines;
      const y = Math.round(yOf(v)) + 0.5;
      ctxM.globalAlpha = 0.75;
      ctxM.beginPath();
      ctxM.moveTo(pad.l, y);
      ctxM.lineTo(width - pad.r, y);
      ctxM.stroke();
      ctxM.globalAlpha = 1;
      ctxM.fillStyle = C.muted;
      ctxM.fillText(fmt(v, v >= 1000 ? 1 : 2), width - pad.r + 5, y);
    }
    ctxM.globalAlpha = 0.75;
    ctxM.beginPath();
    ctxM.moveTo(pad.l, Math.round(yOf(hi)) + 0.5);
    ctxM.lineTo(width - pad.r, Math.round(yOf(hi)) + 0.5);
    ctxM.stroke();
    ctxM.globalAlpha = 0.75;
    ctxM.beginPath();
    ctxM.moveTo(pad.l, Math.round(yOf(lo)) + 0.5);
    ctxM.lineTo(width - pad.r, Math.round(yOf(lo)) + 0.5);
    ctxM.stroke();
    ctxM.restore();

    drawXAxis(ctxM, pad.t + mainInnerH, true);

    // 筹码峰：右侧半透明水平柱
    const vp = chart.volumeProfile || null;
    if (st.layers.volumeProfile && vp && Array.isArray(vp.buckets) && vp.buckets.length) {
      const maxVol = vp.buckets.reduce((m, b) => Math.max(m, Number(b.vol) || 0), 0);
      if (maxVol > 0) {
        const maxBarW = innerW * 0.22;
        const rightEdge = width - pad.r;
        ctxM.save();
        for (const b of vp.buckets) {
          if (!b || !(Number(b.vol) > 0)) continue;
          const bh = Number(b.high);
          const bl = Number(b.low);
          if (!Number.isFinite(bh) || !Number.isFinite(bl)) continue;
          if (bh < lo || bl > hi) continue;
          const y1 = clamp(yOf(Math.max(bh, bl)), pad.t, pad.t + mainInnerH);
          const y2 = clamp(yOf(Math.min(bh, bl)), pad.t, pad.t + mainInnerH);
          const h = Math.max(1, y2 - y1);
          const bw = Math.max(1, (Number(b.vol) / maxVol) * maxBarW);
          ctxM.globalAlpha = b.isPoc ? 0.34 : 0.15;
          ctxM.fillStyle = b.isPoc ? C.accent : C.poc;
          ctxM.fillRect(rightEdge - bw, y1, bw, h);
        }
        ctxM.restore();
        const poc = num(vp.poc);
        if (poc != null && poc >= lo && poc <= hi) {
          ctxM.save();
          ctxM.strokeStyle = C.accent;
          ctxM.globalAlpha = 0.45;
          ctxM.setLineDash([3, 3]);
          ctxM.lineWidth = 1;
          const y = Math.round(yOf(poc)) + 0.5;
          ctxM.beginPath();
          ctxM.moveTo(pad.l, y);
          ctxM.lineTo(width - pad.r, y);
          ctxM.stroke();
          ctxM.restore();
        }
      }
    }

    // 回归通道
    if (st.layers.channel) {
      let runStart = -1;
      const flushRun = (from, to) => {
        if (to - from < 1) return;
        ctxM.save();
        ctxM.beginPath();
        const firstUp = ov.upper[from];
        ctxM.moveTo(xAt(from), yOf(firstUp));
        for (let i = from + 1; i <= to; i++) ctxM.lineTo(xAt(i), yOf(ov.upper[i]));
        for (let i = to; i >= from; i--) ctxM.lineTo(xAt(i), yOf(ov.lower[i]));
        ctxM.closePath();
        ctxM.fillStyle = C.channel;
        ctxM.globalAlpha = 0.11;
        ctxM.fill();
        ctxM.restore();
      };
      for (let i = 0; i < count; i++) {
        const ok = ov.upper[i] != null && ov.lower[i] != null;
        if (ok && runStart < 0) runStart = i;
        if ((!ok || i === count - 1) && runStart >= 0) {
          const end = ok ? i : i - 1;
          flushRun(runStart, end);
          runStart = -1;
        }
      }
      const yMap = { xAt, y: yOf };
      strokeSeries(ctxM, ov.upper, yMap, C.channel, 1, [4, 4], 0.82);
      strokeSeries(ctxM, ov.lower, yMap, C.channel, 1, [4, 4], 0.82);
      strokeSeries(ctxM, ov.mid, yMap, C.channel, 1.2, [], 0.62);
    }

    // 缠论中枢
    if (st.layers.zhongshu && zones.length) {
      ctxM.save();
      for (const z of zones) {
        const zg = Number(z.zg);
        const zd = Number(z.zd);
        if (!Number.isFinite(zg) || !Number.isFinite(zd)) continue;
        const x1 = pad.l + z.from * slot;
        const x2 = pad.l + (z.to + 1) * slot;
        const y1 = clamp(yOf(Math.max(zg, zd)), pad.t, pad.t + mainInnerH);
        const y2 = clamp(yOf(Math.min(zg, zd)), pad.t, pad.t + mainInnerH);
        const rw = Math.max(2, x2 - x1);
        const rh = Math.max(1, y2 - y1);
        ctxM.globalAlpha = 0.10;
        ctxM.fillStyle = C.zhongshu;
        ctxM.fillRect(x1, y1, rw, rh);
        ctxM.globalAlpha = 0.55;
        ctxM.strokeStyle = C.zhongshu;
        ctxM.lineWidth = 1;
        ctxM.setLineDash([4, 3]);
        ctxM.strokeRect(x1 + 0.5, y1 + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));
        ctxM.setLineDash([]);
        if (rw > 44) {
          ctxM.globalAlpha = 0.9;
          ctxM.fillStyle = C.zhongshu;
          ctxM.font = `9px ${font}`;
          ctxM.textAlign = 'left';
          ctxM.textBaseline = 'top';
          ctxM.fillText('中枢', x1 + 4, y1 + 3);
        }
      }
      ctxM.restore();
    }

    // K 线
    const bodyW = Math.max(1.5, Math.min(11, slot * 0.66));
    for (let i = 0; i < count; i++) {
      const b = bars[i];
      const o = Number(b.o);
      const h = Number(b.h);
      const l = Number(b.l);
      const c = Number(b.c);
      if (![o, h, l, c].every(Number.isFinite)) continue;
      const x = xAt(i);
      const up = c >= o;
      const color = c === o ? C.neutral : (up ? C.up : C.down);
      ctxM.strokeStyle = color;
      ctxM.lineWidth = 1;
      ctxM.beginPath();
      ctxM.moveTo(x, yOf(h));
      ctxM.lineTo(x, yOf(l));
      ctxM.stroke();
      const yO = yOf(o);
      const yC = yOf(c);
      const top = Math.min(yO, yC);
      const bh = Math.max(1, Math.abs(yO - yC));
      ctxM.fillStyle = color;
      ctxM.fillRect(x - bodyW / 2, top, bodyW, bh);
    }

    // 生命线与主力红线
    const yMap = { xAt, y: yOf };
    if (st.layers.ema) {
      strokeSeries(ctxM, ov.ema8, yMap, C.ema8, 1.5, [], 0.95);
      strokeSeries(ctxM, ov.ema21, yMap, C.ema21, 1.5, [], 0.95);
    }
    if (st.layers.redline) {
      strokeSeries(ctxM, ov.redLine, yMap, C.redline, 2.2, [], 1);
    }

    // 量化买卖点
    if (st.layers.signals) {
      ctxM.save();
      ctxM.textAlign = 'center';
      for (const s of signals) {
        const vi = s.vi;
        if (vi < 0 || vi >= count) continue;
        const b = bars[vi];
        if (!b) continue;
        const meta = signalMeta(s);
        const x = xAt(vi);
        if (meta.warn) {
          const label = meta.shortLabel;
          ctxM.font = `700 9px ${font}`;
          ctxM.textBaseline = 'middle';
          const tw = ctxM.measureText(label).width;
          const cw = tw + 10;
          const chh = 14;
          const cx = clamp(x, pad.l + cw / 2, width - pad.r - cw / 2);
          const cy = meta.side === 'buy'
            ? clamp(yOf(Number(b.l)) + 16, pad.t + 9 + chh / 2, pad.t + mainInnerH - 2 - chh / 2)
            : clamp(yOf(Number(b.h)) - 16, pad.t + 2 + chh / 2, pad.t + mainInnerH - 9 - chh / 2);
          ctxM.fillStyle = C.preBg;
          ctxM.strokeStyle = C.preBd;
          ctxM.lineWidth = 1;
          roundRectPath(ctxM, cx - cw / 2, cy - chh / 2, cw, chh, 4);
          ctxM.fill();
          ctxM.stroke();
          ctxM.fillStyle = C.preFg;
          ctxM.fillText(label, cx, cy + 0.5);
          continue;
        }
        ctxM.font = fontBold;
        ctxM.textBaseline = 'alphabetic';
        const buy = meta.side === 'buy';
        const yBase = buy
          ? clamp(yOf(Number(b.l)) + 12, pad.t + 8, pad.t + mainInnerH - 4)
          : clamp(yOf(Number(b.h)) - 12, pad.t + 10, pad.t + mainInnerH - 6);
        const color = buy ? C.up : C.down;
        ctxM.fillStyle = color;
        ctxM.beginPath();
        ctxM.arc(x, yBase, 2.8, 0, Math.PI * 2);
        ctxM.fill();
        ctxM.fillText(String(meta.shortLabel || s.type || ''), x, buy ? Math.min(pad.t + mainInnerH - 1, yBase + 12) : Math.max(pad.t + 8, yBase - 7));
      }
      ctxM.restore();
    }

    // 十字准线（主图）
    const hov = st.hoverVisIdx;
    if (hov != null && hov >= 0 && hov < count) {
      const hx = xAt(hov);
      const hb = bars[hov];
      ctxM.save();
      ctxM.strokeStyle = C.cross;
      ctxM.globalAlpha = 0.68;
      ctxM.lineWidth = 1;
      ctxM.setLineDash([3, 3]);
      ctxM.beginPath();
      ctxM.moveTo(Math.round(hx) + 0.5, pad.t);
      ctxM.lineTo(Math.round(hx) + 0.5, pad.t + mainInnerH);
      ctxM.stroke();
      if (hb) {
        const hy = Math.round(yOf(Number(hb.c))) + 0.5;
        ctxM.beginPath();
        ctxM.moveTo(pad.l, hy);
        ctxM.lineTo(width - pad.r, hy);
        ctxM.stroke();
      }
      ctxM.restore();
    }

    // ===== 副图：买卖力道 =====
    const forceMaxRaw = (arr) => arr.reduce((m, v) => (v == null ? m : Math.max(m, Math.abs(v))), 0);
    const maxAbs = Math.max(forceMaxRaw(force.net), forceMaxRaw(force.bull), forceMaxRaw(force.bear), 1e-6);
    const range = maxAbs * 1.16;
    const zeroY = pad.t + subInnerH / 2;
    const yF = (v) => pad.t + (1 - (v + range) / (2 * range)) * subInnerH;

    ctxS.save();
    ctxS.strokeStyle = C.grid;
    ctxS.fillStyle = C.muted;
    ctxS.lineWidth = 1;
    ctxS.font = fontMuted;
    ctxS.textAlign = 'left';
    ctxS.textBaseline = 'middle';
    for (const v of [range, 0, -range]) {
      const y = Math.round(yF(v)) + 0.5;
      ctxS.globalAlpha = v === 0 ? 0.95 : 0.7;
      ctxS.beginPath();
      ctxS.moveTo(pad.l, y);
      ctxS.lineTo(width - pad.r, y);
      ctxS.stroke();
      ctxS.globalAlpha = 1;
      ctxS.fillStyle = C.muted;
      ctxS.fillText(v === 0 ? '0' : fmtSigned(v, 2), width - pad.r + 5, y);
    }
    ctxS.restore();
    drawXAxis(ctxS, pad.t + subInnerH, true);

    const barWSub = Math.max(1, Math.min(8, slot * 0.56));
    for (let i = 0; i < count; i++) {
      const v = force.net[i];
      if (v == null) continue;
      const x = xAt(i);
      const yv = yF(v);
      ctxS.fillStyle = v >= 0 ? C.up : C.down;
      ctxS.globalAlpha = 0.78;
      if (v >= 0) ctxS.fillRect(x - barWSub / 2, yv, barWSub, Math.max(1, zeroY - yv));
      else ctxS.fillRect(x - barWSub / 2, zeroY, barWSub, Math.max(1, yv - zeroY));
    }
    ctxS.globalAlpha = 1;
    const yMapSub = { xAt, y: yF };
    strokeSeries(ctxS, force.bull, yMapSub, C.forceBull, 1.4, [], 0.95);
    strokeSeries(ctxS, force.bear, yMapSub, C.forceBear, 1.4, [], 0.95);

    // 背离预警
    ctxS.save();
    ctxS.textAlign = 'center';
    ctxS.font = `700 9px ${font}`;
    for (let i = 0; i < count; i++) {
      const x = xAt(i);
      if (force.topDiv[i]) {
        ctxS.fillStyle = C.warn;
        ctxS.textBaseline = 'top';
        ctxS.fillText('顶背离', x, pad.t + 2);
      }
      if (force.bottomDiv[i]) {
        ctxS.fillStyle = C.up;
        ctxS.textBaseline = 'bottom';
        ctxS.fillText('底背离', x, pad.t + subInnerH - 1);
      }
    }
    ctxS.restore();

    if (hov != null && hov >= 0 && hov < count) {
      const hx = xAt(hov);
      const hv = force.net[hov];
      ctxS.save();
      ctxS.strokeStyle = C.cross;
      ctxS.globalAlpha = 0.68;
      ctxS.lineWidth = 1;
      ctxS.setLineDash([3, 3]);
      ctxS.beginPath();
      ctxS.moveTo(Math.round(hx) + 0.5, pad.t);
      ctxS.lineTo(Math.round(hx) + 0.5, pad.t + subInnerH);
      ctxS.stroke();
      if (hv != null) {
        const hy = Math.round(yF(hv)) + 0.5;
        ctxS.beginPath();
        ctxS.moveTo(pad.l, hy);
        ctxS.lineTo(width - pad.r, hy);
        ctxS.stroke();
      }
      ctxS.restore();
    }

    st.layout = { pad, innerW, mainH, subH, visibleCount: count, startFull: start, slot, yZoom };
    st.rectMain = main.getBoundingClientRect();
    st.rectSub = sub.getBoundingClientRect();
    bindChartZoom(container, st, stack, root, baseKey, chart, chartMinPts);
    syncTimeBrush(container, st, root, chart, xv, nAll, baseKey);
  }

  function updateReadout(container, st, fullIdx) {
    const root = container.querySelector('.cd-root');
    if (!root) return;
    const el = root.querySelector('[data-cd-readout]');
    if (!el) return;
    const chart = chartFor(st);
    if (!chart || chart.available === false || !Array.isArray(chart.bars) || !chart.bars.length) {
      el.innerHTML = `<span>${esc((chart && chart.note) || '暂无读数')}</span>`;
      return;
    }
    const bars = chart.bars;
    const n = bars.length;
    let idx = fullIdx;
    if (idx == null || idx < 0 || idx >= n) {
      idx = st.viewEnd != null && st.viewEnd >= 0 && st.viewEnd < n ? st.viewEnd : n - 1;
    }
    const bar = bars[idx];
    if (!bar) return;
    const prev = idx > 0 ? bars[idx - 1] : null;
    const chgPct = prev && Number(prev.c) ? ((Number(bar.c) / Number(prev.c)) - 1) * 100 : 0;
    const cls = changeClass(chgPct);
    const ov = chart.overlay || {};
    const force = chart.force || {};
    const sigs = (Array.isArray(chart.signals) ? chart.signals : []).filter((s) => s && s.idx === idx);
    const sig = sigs.length ? sigs[sigs.length - 1] : null;
    const topDiv = Array.isArray(force.topDiv) && force.topDiv[idx];
    const bottomDiv = Array.isArray(force.bottomDiv) && force.bottomDiv[idx];
    const parts = [];
    parts.push(`<span class="cd-readout-date">${esc(fmtBarTime(bar.t))} · ${esc(PERIOD_LABEL[st.period] || '')}</span>`);
    parts.push(`<span>开 <b>${esc(fmt(bar.o))}</b></span>`);
    parts.push(`<span>高 <b>${esc(fmt(bar.h))}</b></span>`);
    parts.push(`<span>低 <b>${esc(fmt(bar.l))}</b></span>`);
    parts.push(`<span>收 <b class="${cls === 'is-up' ? 'is-up' : cls === 'is-down' ? 'is-down' : ''}">${esc(fmt(bar.c))}</b> <span class="${cls}">${esc(fmtPct(chgPct))}</span></span>`);
    parts.push(`<span>EMA8 <b>${esc(fmt(Array.isArray(ov.ema8) ? ov.ema8[idx] : null))}</b></span>`);
    parts.push(`<span>EMA21 <b>${esc(fmt(Array.isArray(ov.ema21) ? ov.ema21[idx] : null))}</b></span>`);
    parts.push(`<span>红线 <b>${esc(fmt(Array.isArray(ov.redLine) ? ov.redLine[idx] : null))}</b></span>`);
    parts.push(`<span>通道 <b>${esc(fmt(Array.isArray(ov.channelPos) ? ov.channelPos[idx] : null, 1))}%</b></span>`);
    const net = Array.isArray(force.net) ? force.net[idx] : null;
    parts.push(`<span>净力道 <b class="${signClass(net)}">${esc(fmtSigned(net, 3))}</b></span>`);
    if (sig) {
      const m = signalMeta(sig);
      const cls = m.warn ? 'is-pre' : (m.side === 'buy' ? 'is-up' : 'is-down');
      parts.push(`<span class="cd-readout-sig ${cls}">${esc(m.shortLabel)} ${esc(m.label || '')}</span>`);
    }
    if (topDiv) parts.push('<span class="cd-readout-div">顶背离预警</span>');
    if (bottomDiv) parts.push('<span class="cd-readout-div">底背离预警</span>');
    el.innerHTML = parts.join('');
  }

  /* ---------------- HTML 模板 ---------------- */

  function topHtml(st, available) {
    const data = st.data || {};
    const quick = quickSymbols(st);
    const activeSymbol = available && data.symbol ? String(data.symbol).toUpperCase() : '';
    const inputVal = st.inputValue != null ? st.inputValue : (activeSymbol || '');
    const chipHtml = quick.map((q) => {
      const active = activeSymbol && q.symbol === activeSymbol;
      return `<button type="button" class="cd-chip${active ? ' is-active' : ''}${q.leveraged ? ' is-leverage' : ''}" data-cd-pick="${esc(q.symbol)}" title="${esc(q.name)}">${esc(q.symbol)}${q.leveraged ? '<span class="cd-chip-tag">LEV</span>' : ''}</button>`;
    }).join('');
    const isStale = !!(available && data.stale);
    const errors = available && Array.isArray(data.errors) ? data.errors.filter(Boolean) : [];
    const notice = available && (isStale || errors.length)
      ? `<div class="cd-notice${isStale ? ' is-stale' : ''}">
          <span class="cd-badge ${isStale ? 'cd-badge-warn' : ''}">${isStale ? 'STALE · 旧快照回退' : '部分数据源降级'}</span>
          <span>${esc(errors.slice(0, 3).join('；') || '上游行情暂不可用，展示最近缓存结果')}</span>
        </div>`
      : '';
    return `<div class="cd-top">
      <div class="cd-search-row">
        <form class="cd-search" data-cd-form="search">
          <input type="text" data-cd-input="symbol" value="${esc(inputVal)}" placeholder="输入任意美股代码，如 QQQ / NVDA / BTC-USD" aria-label="美股代码" autocomplete="off" spellcheck="false">
          <button class="cd-btn cd-btn-primary" type="submit"${st.pending ? ' disabled' : ''}>${st.pending ? '分析中…' : '分析买卖点'}</button>
        </form>
        <button class="cd-btn cd-btn-ghost" type="button" data-cd-action="refresh"${st.pending ? ' disabled' : ''} title="忽略缓存强制回源 Yahoo / 东财 / 新浪">强制刷新</button>
        <button class="cd-btn cd-btn-ghost" type="button" data-cd-action="radar">↓ 查看全池雷达扫描</button>
        <span class="cd-loading-chip">正在分析…</span>
      </div>
      <div class="cd-search-error">${esc(st.searchError || '')}</div>
      ${quick.length ? `<div class="cd-quick"><span class="cd-quick-label">高频池</span>${chipHtml}</div>` : ''}
      ${notice}
    </div>`;
  }

  function scoreRingHtml(score, tone) {
    const n = num(score) || 0;
    const r = 41;
    const circ = 2 * Math.PI * r;
    const dash = clamp(n, 0, 100) / 100 * circ;
    return `<div class="cd-ring-wrap ${toneClass(tone)}">
      <svg viewBox="0 0 100 100" class="cd-ring" aria-hidden="true">
        <circle class="cd-ring-bg" cx="50" cy="50" r="${r}"></circle>
        <circle class="cd-ring-fg" cx="50" cy="50" r="${r}" stroke-dasharray="${dash.toFixed(2)} ${circ.toFixed(2)}"></circle>
      </svg>
      <div class="cd-ring-text"><b>${esc(String(Math.round(n)))}</b><span>综合分</span></div>
    </div>`;
  }

  function kpiHtml(kpis) {
    const k = kpis || {};
    const red = k.redLine || {};
    const ema = k.ema || {};
    const force = k.force || {};
    const redAbove = red.above === true;
    const redBelow = red.above === false;
    const emaBull = ema.bull === true;
    const emaBear = ema.bull === false;
    const pos = num(k.channelPos);
    const posPct = pos == null ? 0 : clamp(pos, 0, 100);
    const net = force.net;
    const forceBits = [];
    if (k.topDiv) forceBits.push('顶背离预警');
    if (k.bottomDiv) forceBits.push('底背离支撑');
    if (!forceBits.length) forceBits.push(force.bullish ? '买盘占优' : '卖盘占优');
    return `<div class="cd-kpis">
      <div class="cd-kpi">
        <div class="cd-kpi-label">主力关键红线</div>
        <div class="cd-kpi-val">${esc(fmt(red.value))} ${redAbove ? '<span class="cd-badge cd-badge-up">站上</span>' : redBelow ? '<span class="cd-badge cd-badge-down">跌破</span>' : ''}</div>
        <div class="cd-kpi-sub">偏离 ${esc(fmtPct(red.distPct))} · 0.6×VWMA20 + 0.4×EMA34</div>
      </div>
      <div class="cd-kpi">
        <div class="cd-kpi-label">8日 / 21日生命线</div>
        <div class="cd-kpi-val">${esc(fmt(ema.ema8))} / ${esc(fmt(ema.ema21))} ${emaBull ? '<span class="cd-badge cd-badge-up">多头</span>' : emaBear ? '<span class="cd-badge cd-badge-down">空头</span>' : ''}</div>
        <div class="cd-kpi-sub">EMA8 相对 EMA21 乖离 ${esc(fmtPct(ema.gapPct))}</div>
      </div>
      <div class="cd-kpi">
        <div class="cd-kpi-label">趋势通道位置</div>
        <div class="cd-kpi-val">${esc(fmt(pos, 1))}% <small>${esc(k.channelZone || '—')}</small></div>
        <div class="cd-posbar"><span style="width:${posPct.toFixed(1)}%"></span></div>
        <div class="cd-posbar-zone"><span>下轨 0%</span><span>中枢 50%</span><span>上轨 100%</span></div>
      </div>
      <div class="cd-kpi">
        <div class="cd-kpi-label">买卖力道净值</div>
        <div class="cd-kpi-val"><span class="${signClass(net)}">${esc(fmtSigned(net, 3))}</span> <span class="cd-badge ${num(net) != null && net >= 0 ? 'cd-badge-up' : 'cd-badge-down'}">${esc(forceBits.join(' · '))}</span></div>
        <div class="cd-kpi-sub">多头 ${esc(fmt(force.bull, 3))} / 空头 ${esc(fmt(force.bear, 3))}</div>
      </div>
    </div>`;
  }

  function resCardHtml(st, kind, tf, period, kicker, title, subtitle) {
    const t = tf || {};
    const active = st.period === period;
    const tone = trendTone(t.trend);
    const sig = t.latestSignal;
    const avail = t.available !== false;
    return `<button type="button" class="cd-res-card${active ? ' is-active' : ''}${avail ? '' : ' is-missing'}" data-cd-period="${period}" aria-pressed="${active ? 'true' : 'false'}">
      <div class="cd-res-top">
        <span class="cd-res-kicker">${esc(kicker)}</span>
        <span class="cd-trend ${tone}">${esc(avail ? trendLabel(t.trend) : '暂缺')}</span>
      </div>
      <div class="cd-res-title">${esc(title)}</div>
      <div class="cd-res-sub">${esc(subtitle)}</div>
      ${avail ? `
        <div class="cd-res-score"><b>${esc(fmt(t.score, 0))}</b><span>周期分</span>${sig ? (() => { const m = signalMeta(sig); return `<em class="${m.warn ? 'is-pre' : ''}" title="${esc(m.label || '')}">${esc(m.shortLabel)} ${esc(shortDate(sig.date))}</em>`; })() : ''}</div>
        <div class="cd-res-summary">${esc(t.summary || '')}</div>
        <div class="cd-res-meta">
          <span>红线 ${esc(fmt(t.redLine))}</span>
          <span>通道 ${esc(fmt(t.channelPos, 0))}%</span>
          <span>净力道 ${esc(fmtSigned(t.netForce, 3))}</span>
        </div>` : `<div class="cd-res-missing">${esc(t.summary || '30F 暂缺，仅以日/周线共振')}</div>`}
    </button>`;
  }

  function verdictCardHtml(data) {
    const tone = safeToneClass(data.verdictTone);
    const pos = data.position || {};
    const badge = data.isLeveraged || data.leverageBadge
      ? `<span class="cd-badge cd-badge-leverage">${esc(data.leverageBadge || '杠杆ETF · 防损耗')}</span>`
      : '';
    const chg = num(data.changePct);
    const chgCls = changeClass(chg);
    const scoreParts = data.scoreParts || {};
    const weights = data.scoreWeights || {};
    const weightBits = [];
    if (weights.weekly) weightBits.push(`周 ${fmt(scoreParts.weekly, 0)}×${weights.weekly}`);
    if (weights.daily) weightBits.push(`日 ${fmt(scoreParts.daily, 0)}×${weights.daily}`);
    if (weights.force) weightBits.push(`力道 ${fmt(scoreParts.force, 0)}×${weights.force}`);
    if (weights.intraday) weightBits.push(`30F ${fmt(scoreParts.intraday, 0)}×${weights.intraday}`);
    return `<section class="cd-card cd-verdict">
      <div class="cd-verdict-head">
        <div>
          <div class="cd-eyebrow">CORE VERDICT · 综合定调</div>
          <div class="cd-symbol-line">
            <span class="cd-symbol">${esc(data.symbol || '--')}</span>
            <span class="cd-name">${esc(data.name || '')}</span>
            ${badge}
            <span class="cd-updated">更新 ${esc(fmtDateTime(data.updatedAt))} · 截至 ${esc(String(data.asOf || '--').slice(0, 10))}</span>
          </div>
          <div class="cd-price-line">
            <span class="cd-price">${esc(fmt(data.price))}</span>
            <span class="cd-chg ${chgCls}">${esc(fmtSigned(data.change))} (${esc(fmtPct(chg))})</span>
          </div>
        </div>
        ${scoreRingHtml(data.score, data.verdictTone)}
      </div>
      <div class="cd-verdict-main">
        <div class="cd-verdict-line">
          <div class="cd-verdict-tag ${tone}">${esc(data.verdict || '--')}</div>
          <div class="cd-position">建议仓位上限 <b>${esc(pos.rangeLabel || '--')}</b>${pos.badge ? `<span class="cd-badge cd-badge-leverage">${esc(pos.badge)}</span>` : ''}</div>
        </div>
        <div class="cd-position-note">${esc(pos.note || '')}${weightBits.length ? ` · 权重：${esc(weightBits.join(' / '))}` : ''}</div>
      </div>
      ${kpiHtml(data.kpis)}
    </section>`;
  }

  function resonanceCardHtml(data, st) {
    const r = data.resonance || {};
    const tone = resonanceTone(r);
    return `<section class="cd-card cd-resonance">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">MULTI-TIMEFRAME · 三周期共振</div>
          <div class="cd-card-title">周 / 日 / 30F 共振矩阵</div>
        </div>
        <span class="cd-res-badge ${tone}">${esc(r.label || '震荡整理 · 等待共振')}</span>
      </div>
      <div class="cd-res-grid">
        ${resCardHtml(st, 'weekly', r.weekly, 'weekly', 'WEEKLY · 周线', '周线 · 定牛熊大势', '看周线趋势与主力红线位置')}
        ${resCardHtml(st, 'daily', r.daily, 'daily', 'DAILY · 日线', '日线 · 看红线与波段', '红线 + 8/21 生命线定波段结构')}
        ${resCardHtml(st, 'intraday', r.intraday, '30m', '30F · 30分钟', '30F · 找精准右侧进出', '右侧转折与买卖点精确触发')}
      </div>
      <div class="cd-res-foot">点击任意周期卡片可同步切换下方主副图；30F 暂缺时仅以日/周线共振并将 30F 权重置 0。</div>
    </section>`;
  }

  function chartCardHtml(data, st) {
    const chart = chartFor(st);
    const periodBtns = PERIODS.map((p) => `<button type="button" class="${st.period === p.id ? 'is-active' : ''}" data-cd-period="${p.id}" aria-pressed="${st.period === p.id ? 'true' : 'false'}">${esc(p.label)}</button>`).join('');
    const zoomToolbar = global.ChartZoom && typeof global.ChartZoom.toolbar === 'function'
      ? global.ChartZoom.toolbar({
          toolsClass: 'ui-chart-tools cd-zoom-tools',
          ariaLabel: 'K线图横轴缩放',
          hint: '滚轮/双指缩放横轴 · Shift+滚轮缩放纵轴 · 拖动平移 · 拖动时间轴选区间',
        })
      : '<div class="ui-chart-tools cd-zoom-tools"><span class="ui-chart-hint">图表缩放组件暂不可用</span></div>';
    const layerBtns = LAYERS.map((l) => `<button type="button" class="cd-layer-btn${st.layers[l.id] ? ' is-on' : ''}" data-cd-layer="${l.id}" aria-pressed="${st.layers[l.id] ? 'true' : 'false'}">${esc(l.label)}</button>`).join('');
    const note = chart && chart.available === false
      ? (chart.note || '30F 暂缺，仅以日/周线共振')
      : '当前周期暂无 K 线数据';
    return `<section class="cd-card cd-chart-card">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">SYNCED CHARTS · 主副图联动</div>
          <div class="cd-card-title">K 线结构 + 买卖力道</div>
        </div>
        <div class="cd-chart-head-right">
          <div class="cd-seg" role="group" aria-label="图表周期">${periodBtns}</div>
        </div>
      </div>
      <div class="cd-layers" role="group" aria-label="叠加图层">${layerBtns}</div>
      <div class="cd-zoom-row">${zoomToolbar}</div>
      <div class="cd-readout" data-cd-readout><span>读数加载中…</span></div>
      <div class="cd-chart-stack" data-cd-chart-stack>
        <div class="cd-chart-pane cd-pane-main"><canvas data-cd-canvas="main" aria-label="K 线主图：蜡烛图、生命线、主力红线、回归通道、缠论中枢、买卖点与筹码峰"></canvas></div>
        <div class="cd-chart-pane cd-pane-sub"><div class="cd-sub-title">买卖力道 · 净力道柱 / 多空力道线 / 背离预警</div><canvas data-cd-canvas="sub" aria-label="同步买卖力道副图"></canvas></div>
        <div class="cd-chart-empty" data-cd-chart-empty>${esc(note)}</div>
      </div>
      <div class="cd-brush-host" data-cd-brush></div>
      <div class="cd-chart-legend">
        <span class="cd-lg"><i class="cd-lg-ema8"></i>EMA8</span>
        <span class="cd-lg"><i class="cd-lg-ema21"></i>EMA21</span>
        <span class="cd-lg"><i class="cd-lg-redline"></i>主力红线</span>
        <span class="cd-lg"><i class="cd-lg-channel"></i>回归通道</span>
        <span class="cd-lg"><i class="cd-lg-zhongshu"></i>缠论中枢</span>
        <span class="cd-lg"><i class="cd-lg-poc"></i>筹码峰 POC</span>
        <span class="cd-lg"><i class="dot cd-lg-up"></i>买点 B1/B2/B3（涨红）</span>
        <span class="cd-lg"><i class="dot cd-lg-down"></i>卖点 S1/S2/S3（跌绿）</span>
        <span class="cd-lg"><i class="dot cd-lg-pre"></i>预警B/预警S = 预B/预S（中性）</span>
        <span class="cd-lg"><i class="cd-lg-bull"></i>多头力道</span>
        <span class="cd-lg"><i class="cd-lg-bear"></i>空头力道</span>
      </div>
    </section>`;
  }

  function riskItemHtml(it, status) {
    const pass = status === 'pass';
    return `<div class="cd-risk-item ${pass ? 'pass' : 'warn'}">
      <span class="cd-risk-ico" aria-hidden="true">${pass ? '✓' : '!'}</span>
      <div class="cd-risk-body">
        <div class="cd-risk-title">${esc(it.title || '')}</div>
        <div class="cd-risk-detail">${esc(it.detail || '')}</div>
      </div>
    </div>`;
  }

  function riskCardHtml(risk) {
    const r = risk || {};
    const pass = Array.isArray(r.pass) ? r.pass : [];
    const warn = Array.isArray(r.warn) ? r.warn : [];
    const passHtml = pass.length ? pass.map((it) => riskItemHtml(it, 'pass')).join('') : '<div class="cd-risk-empty">暂未识别到明确通过项</div>';
    const warnHtml = warn.length ? warn.map((it) => riskItemHtml(it, 'warn')).join('') : '<div class="cd-risk-empty">暂无排雷警示项</div>';
    return `<section class="cd-card cd-risk">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">RISK AUDIT · 风控审视</div>
          <div class="cd-card-title">风控审视 · 信号认同与排雷</div>
        </div>
        <div class="cd-risk-count">
          <span class="cd-risk-pill pass">通过 ${pass.length}</span>
          <span class="cd-risk-pill warn">排雷 ${warn.length}</span>
        </div>
      </div>
      <div class="cd-risk-cols">
        <div class="cd-risk-col">
          <div class="cd-risk-col-head pass">通过项</div>
          ${passHtml}
        </div>
        <div class="cd-risk-col">
          <div class="cd-risk-col-head warn">排雷项</div>
          ${warnHtml}
        </div>
      </div>
    </section>`;
  }

  function planCardHtml(plan, position) {
    const p = plan || {};
    const batches = Array.isArray(p.batches) ? p.batches : [];
    const cards = batches.map((b) => {
      const kind = PLAN_KINDS[b && b.kind] ? b.kind : 'entry';
      return `<div class="cd-plan-item kind-${kind}">
        <div class="cd-plan-top"><span class="cd-plan-stage">${esc(b.stage || '')}</span><span class="cd-plan-weight">${esc(b.weight || '')}</span></div>
        <div class="cd-plan-price">${esc(fmt(b.price))}</div>
        <div class="cd-plan-note">${esc(b.note || '')}</div>
      </div>`;
    }).join('');
    return `<section class="cd-card cd-plan">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">BATCH PLAN · 分批执行</div>
          <div class="cd-card-title">分批建仓 / 止盈 / 防守止损计划</div>
        </div>
        <span class="cd-plan-range">建议仓位 ${esc(position && position.rangeLabel || '--')}</span>
      </div>
      <div class="cd-plan-summary">${esc(p.summary || '')}</div>
      <div class="cd-plan-grid">${cards || '<div class="cd-risk-empty">暂无计划</div>'}</div>
      <div class="cd-plan-foot">
        <span>支撑 <b>${esc(fmt(p.support))}</b></span>
        <span>压力 <b>${esc(fmt(p.resistance))}</b></span>
        <span>通道上轨 <b>${esc(fmt(p.upper))}</b></span>
        <span>通道下轨 <b>${esc(fmt(p.lower))}</b></span>
      </div>
    </section>`;
  }

  function levelsCardHtml(levels, price) {
    const list = (Array.isArray(levels) ? levels.slice() : [])
      .filter((l) => l && num(l.value) != null)
      .sort((a, b) => Number(b.value) - Number(a.value));
    const cur = num(price);
    const rows = list.map((l) => {
      const v = Number(l.value);
      const kind = /^[a-z0-9-]+$/i.test(String(l.kind || '')) ? String(l.kind).toLowerCase() : '';
      const isCurrent = kind === 'current';
      let dist = null;
      let distText = '现价';
      let distCls = 'is-current';
      if (!isCurrent && cur != null) {
        dist = (v / cur - 1) * 100;
        distText = fmtPct(dist);
        distCls = dist >= 0 ? 'is-above' : 'is-below';
      } else if (!isCurrent) {
        distText = '--';
        distCls = 'is-current';
      }
      return `<div class="cd-level-row kind-${kind}${isCurrent ? ' is-current' : ''}">
        <div class="cd-level-label">${esc(l.label || '')}<span class="cd-level-note">${esc(l.note || '')}</span></div>
        <div class="cd-level-val">${esc(fmt(v))}</div>
        <div class="cd-level-dist ${distCls}">${esc(distText)}</div>
      </div>`;
    }).join('');
    return `<section class="cd-card cd-levels">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">KEY LEVELS · 点位天梯</div>
          <div class="cd-card-title">主力关键点位天梯（高 → 低）</div>
        </div>
        <span class="cd-badge">现价锚 ${esc(fmt(cur))}</span>
      </div>
      <div class="cd-levels-list">${rows || '<div class="cd-risk-empty">暂无关键点位</div>'}</div>
    </section>`;
  }

  function backtestCardHtml(bt) {
    const b = bt || {};
    const horizons = Array.isArray(b.horizons) ? b.horizons : [];
    const rows = horizons.map((h) => {
      const avg = num(h.avgRet);
      return `<tr>
        <td>${esc(String(h.horizon))} 根</td>
        <td>${esc(String(h.n == null ? '--' : h.n))}</td>
        <td>${esc(h.winRate == null ? '—' : `${fmt(h.winRate, 1)}%`)}</td>
        <td class="${signClass(avg)}">${esc(h.avgRet == null ? '—' : fmtPct(avg))}</td>
        <td>${esc(h.buyWinRate == null ? '—' : `${fmt(h.buyWinRate, 1)}%`)}${h.buyN ? `<span class="cd-na"> (${esc(String(h.buyN))})</span>` : ''}</td>
        <td>${esc(h.sellWinRate == null ? '—' : `${fmt(h.sellWinRate, 1)}%`)}${h.sellN ? `<span class="cd-na"> (${esc(String(h.sellN))})</span>` : ''}</td>
      </tr>`;
    }).join('');
    const byType = b.byType && typeof b.byType === 'object' ? b.byType : {};
    const typeOrder = Object.keys(byType);
    const horizonCols = horizons.map((h) => h.horizon);
    const typeRows = typeOrder.map((t) => {
      const info = byType[t] || {};
      const meta = signalMeta({ type: t, side: info.side, tier: info.tier, shortLabel: info.shortLabel, label: info.label });
      const hMap = {};
      (Array.isArray(info.horizons) ? info.horizons : []).forEach((h) => { hMap[h.horizon] = h; });
      const cells = horizonCols.map((hh) => {
        const cell = hMap[hh];
        if (!cell || cell.winRate == null) return '<td>—</td>';
        const avg = num(cell.avgRet);
        return `<td><span>${esc(fmt(cell.winRate, 1))}%</span><small class="cd-bt-cell-sub ${signClass(avg)}">${cell.avgRet == null ? '—' : esc(fmtPct(avg))} <span class="cd-na">(${esc(String(cell.n == null ? 0 : cell.n))})</span></small></td>`;
      }).join('');
      return `<tr class="${meta.warn ? 'is-pre' : meta.side === 'buy' ? 'is-buy' : 'is-sell'}" data-cd-bt-type="${esc(t)}">
        <td><span class="cd-sig-type ${meta.warn ? 'is-pre' : (meta.side === 'buy' ? 'is-buy' : 'is-sell')}" title="${esc(info.label || '')}">${esc(meta.shortLabel)}</span></td>
        <td>${esc(info.label || t)}</td>
        <td>${esc(String(info.count == null ? 0 : info.count))}</td>
        ${cells}
      </tr>`;
    }).join('');
    return `<section class="cd-card cd-backtest">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">CAUSAL BACKTEST · 客观回测</div>
          <div class="cd-card-title">历史信号客观回测（严格无未来函数）</div>
        </div>
        <span class="cd-badge">近 2 年 · ${esc(String(b.totalSignals == null ? '--' : b.totalSignals))} 个信号</span>
      </div>
      <div class="cd-table-wrap">
        <table class="cd-table cd-bt-table">
          <thead><tr><th>持有周期</th><th>样本数</th><th>胜率</th><th>平均涨跌幅</th><th>买点胜率 (样本)</th><th>卖点胜率 (样本)</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="6" class="cd-scan-empty">近 2 年暂无足够回测样本</td></tr>'}</tbody>
        </table>
      </div>
      <div class="cd-bt-sub-title">分信号类型回测（含 预警B / 预警S 一阶预警独立统计）</div>
      <div class="cd-table-wrap">
        <table class="cd-table cd-bt-table cd-bt-type-table">
          <thead><tr><th>类型</th><th>说明</th><th>样本</th>${horizonCols.map((hh) => `<th>${esc(String(hh))} 根 · 胜率 / 均涨跌</th>`).join('')}</tr></thead>
          <tbody>${typeRows || '<tr><td colspan="6" class="cd-scan-empty">暂无分类型回测样本</td></tr>'}</tbody>
        </table>
      </div>
      <div class="cd-bt-note">买点未来 N 根收盘上涨计胜，卖点未来 N 根收盘下跌计胜；平均涨跌幅为原始价格变化（%）。预警B（预B）为左侧预警、预警S（预S）为高位预警，仅使用信号出现当时及历史 K 线，无未来函数。</div>
    </section>`;
  }

  function signalsCardHtml(signalsRecent) {
    const list = Array.isArray(signalsRecent) ? signalsRecent : [];
    const rows = list.map((s) => {
      const m = signalMeta(s);
      const typeCls = m.warn ? 'is-pre' : (m.side === 'buy' ? 'is-buy' : 'is-sell');
      const sideCls = m.warn ? 'cd-side-pre' : (m.side === 'buy' ? 'cd-side-buy' : 'cd-side-sell');
      const sideText = m.warn ? (m.side === 'buy' ? '买点预警' : '卖点预警') : (m.side === 'buy' ? '买点' : '卖点');
      return `<tr>
        <td>${esc(String(s.date || '--').slice(0, 10))}</td>
        <td><span class="cd-sig-type ${typeCls}" title="${esc(m.label || '')}">${esc(m.shortLabel)}</span></td>
        <td class="${sideCls}">${esc(sideText)}</td>
        <td>${esc(fmt(s.price))}</td>
        <td>${esc(m.label || '')}：${esc(s.reason || '')}</td>
      </tr>`;
    }).join('');
    return `<section class="cd-card cd-signals">
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">RECENT SIGNALS · 信号流水</div>
          <div class="cd-card-title">近期量化买卖点信号流水</div>
        </div>
        <span class="cd-badge">最近 ${list.length} 条</span>
      </div>
      <div class="cd-table-wrap">
        <table class="cd-table cd-signal-table">
          <thead><tr><th>日期</th><th>类型</th><th>方向</th><th>价格</th><th>触发依据</th></tr></thead>
          <tbody>${rows || '<tr><td colspan="5" class="cd-scan-empty">近期暂无触发信号</td></tr>'}</tbody>
        </table>
      </div>
    </section>`;
  }

  function radarSectionHtml(st) {
    const scan = st.scan;
    const rows = scan && Array.isArray(scan.rows) ? scan.rows : [];
    const defaults = quickSymbols(st);
    const defaultsSet = new Set(defaults.map((q) => q.symbol));
    const custom = st.custom.filter((s) => !defaultsSet.has(s));
    const pool = poolSymbols(st);
    const query = quickSymbols(st).reduce((m, q) => { m[q.symbol] = q; return m; }, {});
    const watchChips = [];
    for (const q of defaults) {
      watchChips.push(`<span class="cd-watch-chip" title="${esc(q.name)}">${esc(q.symbol)}${q.leveraged ? '<span class="cd-chip-tag">LEV</span>' : ''}</span>`);
    }
    for (const sym of custom) {
      watchChips.push(`<span class="cd-watch-chip is-custom" title="自定义观察标的">${esc(sym)}<button type="button" data-cd-remove-watch="${esc(sym)}" aria-label="移出观察池 ${esc(sym)}" title="移出观察池">×</button></span>`);
    }
    const customSet = new Set(custom);
    const flagOn = (flags, id, row) => {
      if (id === 'custom') return !!(row && customSet.has(String(row.symbol || '').toUpperCase()));
      const f = flags || {};
      if (id === 'buy_zone') return !!(f.buy_zone != null ? f.buy_zone : f.buy);
      if (id === 'sell_zone') return !!(f.sell_zone != null ? f.sell_zone : f.sell);
      return !!f[id];
    };
    const countFor = (id) => {
      if (id === 'all') return rows.length;
      return rows.filter((r) => r && flagOn(r.flags, id, r)).length;
    };
    const filterBtns = FILTERS.map((f) => {
      const on = st.filter === f.id;
      return `<button type="button" class="cd-filter-btn${on ? ' is-active' : ''}" data-cd-filter="${f.id}" aria-pressed="${on ? 'true' : 'false'}">${esc(f.label)}<span class="cd-filter-count">(${countFor(f.id)})</span></button>`;
    }).join('');
    const activeFilter = FILTERS.some((f) => f.id === st.filter) ? st.filter : 'all';
    const visibleRows = activeFilter === 'all' ? rows : rows.filter((r) => r && flagOn(r.flags, activeFilter, r));
    const curSym = st.data && st.data.symbol ? String(st.data.symbol).toUpperCase() : '';
    const scanTime = scan ? fmtDateTime(scan.scannedAt || scan.updatedAt) : '';
    const scanErrors = scan && Array.isArray(scan.errors) ? scan.errors.filter(Boolean) : [];
    let metaHtml = '';
    if (st.scanLoading) {
      metaHtml = '<span class="cd-scan-loading">正在扫描全池…（服务端 3 路并发 + 15 分钟缓存，首次可能需要数十秒）</span>';
    } else if (scan) {
      const bits = [`扫描时间 ${esc(scanTime)}`, `${esc(String(rows.length))} 只`, scan.cached ? '缓存命中' : '实时聚合'];
      if (scan.stale) bits.push('部分数据为旧快照');
      metaHtml = `<span>${bits.join(' · ')}</span>`;
      if (scanErrors.length) metaHtml += `<span class="cd-scan-error">${esc(scanErrors.slice(0, 2).join('；'))}${scanErrors.length > 2 ? ' …' : ''}</span>`;
    } else {
      metaHtml = '<span>点击「全池扫描」加载 16 只核心美股与自定义观察池；点击任意行可平滑滚动并切换深度图表。</span>';
    }
    if (st.scanError) metaHtml += `<span class="cd-scan-error">${esc(st.scanError)}</span>`;

    let bodyHtml;
    if (!rows.length) {
      bodyHtml = `<tr><td colspan="12" class="cd-scan-empty">${st.scanLoading ? '正在扫描…' : '尚未扫描。点击右上角「全池扫描」获取全池定调、共振、红线与最新买卖点。'}</td></tr>`;
    } else if (!visibleRows.length) {
      bodyHtml = '<tr><td colspan="12" class="cd-scan-empty">当前筛选无匹配标的</td></tr>';
    } else {
      const scanSigCell = (sig) => {
        if (!sig) return '—';
        const m = signalMeta(sig);
        const cls = m.warn ? 'is-pre' : (m.side === 'buy' ? 'is-buy' : 'is-sell');
        return `<span class="cd-sig-type ${cls}" title="${esc(m.label || '')}">${esc(m.shortLabel)}</span> <span class="cd-na">${esc(shortDate(sig.date))}</span>`;
      };
      bodyHtml = visibleRows.map((r) => {
        const flags = r.flags || {};
        const sym = String(r.symbol || '').toUpperCase();
        const name = r.name && r.name !== sym ? r.name : (query[sym] ? query[sym].name : '');
        const chg = num(r.changePct);
        const chgCls = chg == null ? 'cd-num-muted' : (chg > 0 ? 'cd-num-up' : chg < 0 ? 'cd-num-down' : 'cd-num-muted');
        const net = num(r.netForce);
        const score = num(r.score);
        const scoreTone = r.verdictTone === 'up' ? 'cd-num-up' : r.verdictTone === 'down' ? 'cd-num-down' : 'cd-num-muted';
        const buyZone = flagOn(flags, 'buy_zone');
        const sellZone = flagOn(flags, 'sell_zone');
        const stateCls = buyZone ? 'is-buy' : sellZone ? 'is-sell' : 'is-other';
        const stateLabel = r.stateLabel || (buyZone ? '右侧多头' : sellZone ? '高位警戒' : flags.aboveRed ? '红线之上' : '等待信号');
        const sigCell = scanSigCell(r.latestSignal);
        const sig30Cell = scanSigCell(r.latestSignal30m);
        const chan = num(r.channelPos);
        const chanZone = chan == null ? '—' : (chan < 20 ? '下轨' : chan > 80 ? '上轨' : '中枢');
        const redDist = num(r.redLineDistPct);
        const stale = !!r.stale || !!r.error;
        const lazyBadge = r.isLeveraged ? '<span class="cd-badge cd-badge-leverage">LEV</span>' : '';
        const staleBadge = stale ? '<span class="cd-badge cd-badge-warn" title="数据源降级或旧快照">stale</span>' : '';
        const errNote = r.error ? `<div class="cd-scan-row-err">${esc(String(r.error))}</div>` : '';
        return `<tr data-cd-row-symbol="${esc(sym)}" tabindex="0" class="${sym === curSym ? 'is-current' : ''}${stale ? ' is-stale' : ''}" title="点击加载 ${esc(sym)} 深度图表">
          <td><div class="cd-scan-symbol"><b>${esc(sym)}</b>${name ? `<span>${esc(name)}</span>` : ''}${lazyBadge}${staleBadge}</div>${errNote}</td>
          <td>${esc(fmt(r.price))}</td>
          <td class="${chgCls}">${esc(fmtPct(chg))}</td>
          <td class="cd-scan-score ${scoreTone}">${esc(score == null ? '—' : String(Math.round(score)))}</td>
          <td>${esc(r.verdict || '—')}</td>
          <td>${esc(r.resonanceShort || r.resonance || '—')}</td>
          <td>${esc(fmt(r.redLine))}${redDist != null ? `<div class="cd-na">${esc(fmtPct(redDist))}</div>` : ''}</td>
          <td>${esc(chan == null ? '—' : `${fmt(chan, 1)}%`)}<div class="cd-na">${esc(chanZone)}</div></td>
          <td class="${signClass(net)}">${esc(fmtSigned(net, 3))}</td>
          <td>${sigCell}</td>
          <td>${sig30Cell}</td>
          <td><span class="cd-scan-state ${stateCls}">${esc(stateLabel)}</span></td>
        </tr>`;
      }).join('');
    }

    return `<section class="cd-card cd-radar" id="chandongRadar" data-cd-radar>
      <div class="cd-card-head">
        <div>
          <div class="cd-eyebrow">FULL-POOL RADAR · 自选股扫描雷达</div>
          <div class="cd-card-title">自选股全池扫描雷达</div>
          <div class="cd-radar-sub">16 只核心美股 + 自定义观察池 · 服务端 3 路并发闸门 · 15 分钟缓存 · 点击任意行平滑滚动加载深度图表</div>
        </div>
        <div class="cd-radar-actions">
          <button class="cd-btn cd-btn-primary" type="button" data-cd-action="scan"${st.scanLoading ? ' disabled' : ''}>${st.scanLoading ? '扫描中…' : '全池扫描'}</button>
        </div>
      </div>
      <div class="cd-watch-row">
        <span class="cd-watch-label">观察池 ${esc(String(pool.length))} 只</span>
        <div class="cd-watch-chips">${watchChips.join('')}</div>
        <form class="cd-watch-form" data-cd-form="watch">
          <input type="text" data-cd-input="watch" placeholder="+ 加入观察池（如 COIN）" aria-label="加入观察池美股代码" autocomplete="off" spellcheck="false">
          <button class="cd-btn cd-btn-ghost" type="submit">+ 加入观察池</button>
        </form>
      </div>
      <div class="cd-watch-msg">${esc(st.watchError || '')}</div>
      <div class="cd-filters" role="group" aria-label="全池筛选">${filterBtns}</div>
      <div class="cd-scan-meta">${metaHtml}</div>
      <div class="cd-table-wrap cd-scan-wrap">
        <table class="cd-table cd-scan-table">
          <thead>
            <tr>
              <th>标的</th>
              <th>现价</th>
              <th>涨跌幅</th>
              <th>综合分</th>
              <th>系统定调</th>
              <th>共振状态</th>
              <th>主力红线</th>
              <th>通道位置</th>
              <th>力道净值</th>
              <th>日线量化</th>
              <th>30F 量化</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    </section>`;
  }

  function paintRadar(container, st) {
    const root = container.querySelector('.cd-root');
    if (!root) return;
    const old = root.querySelector('[data-cd-radar]');
    if (!old) return;
    const tmp = document.createElement('div');
    tmp.innerHTML = radarSectionHtml(st);
    const fresh = tmp.firstElementChild;
    if (fresh) old.replaceWith(fresh);
  }

  function runScan(container, st, force) {
    if (st.scanLoading) return Promise.resolve();
    st.scanLoading = true;
    st.scanError = '';
    paintRadar(container, st);
    const symbols = poolSymbols(st);
    return (async () => {
      try {
        let res;
        if (st.options && typeof st.options.onScan === 'function') {
          res = await st.options.onScan(symbols, !!force);
        } else {
          const url = '/api/chandong/scan?symbols=' + encodeURIComponent(symbols.join(',')) + (force ? '&refresh=1' : '');
          const r = await fetch(url, { cache: 'no-store' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          res = await r.json();
        }
        if (res && res.available !== false && Array.isArray(res.rows)) {
          st.scan = res;
        } else {
          st.scanError = (res && res.error) ? String(res.error) : '全池扫描暂不可用';
          if (res && Array.isArray(res.rows) && res.rows.length) st.scan = res;
        }
      } catch (e) {
        st.scanError = '扫描失败：' + (e && e.message ? e.message : String(e));
      } finally {
        st.scanLoading = false;
        paintRadar(container, st);
      }
    })();
  }

  function breadthCardHtml(label, item, subText) {
    const it = item && typeof item === 'object' ? item : {};
    const available = it.available !== false && num(it.value) != null;
    const tone = safeToneClass(it.tone);
    const delta = num(it.delta1d);
    const deltaHtml = delta == null
      ? '<span class="cd-breadth-delta is-flat">日变 --</span>'
      : `<span class="cd-breadth-delta ${changeClass(delta)}">日变 ${esc(fmtSigned(delta, 2))}</span>`;
    return `<div class="cd-breadth-item">
      <div class="cd-breadth-item-top">
        <span class="cd-breadth-item-label">${esc(label || it.label || '')}</span>
        <span class="cd-breadth-pill ${tone}">${esc(it.status || '数据暂缺')}</span>
      </div>
      <div class="cd-breadth-value-row">
        <b class="cd-breadth-value ${available ? signClass(it.value) : 'cd-num-muted'}">${esc(available ? fmtSigned(it.value, 2) : '--')}</b>
        ${deltaHtml}
        ${it.turningDown ? '<span class="cd-breadth-turn">拐头向下</span>' : ''}
      </div>
      <div class="cd-breadth-sub">${esc(subText || '')}</div>
    </div>`;
  }

  function breadthStripHtml(mb) {
    if (!mb || typeof mb !== 'object') return '';
    const spx = mb.spx && typeof mb.spx === 'object' ? mb.spx : {};
    const ndx = mb.ndx && typeof mb.ndx === 'object' ? mb.ndx : {};
    const mcc = mb.mcclellan && typeof mb.mcclellan === 'object' ? mb.mcclellan : {};
    const stale = !!mb.stale;
    const mode = String(mb.sourceMode || spx.sourceMode || '');
    const modeLabel = mode === 'proxy' ? '代理口径' : mode === 'tradingview' ? 'TradingView 主源' : mode === 'unavailable' ? '暂不可用' : (mode || '口径未知');
    const modeCls = mode === 'proxy' ? 'is-proxy' : mode === 'unavailable' ? 'is-stale' : 'is-live';
    const asOf = mb.asOf ? `截至 ${String(mb.asOf).slice(0, 10)}` : '';
    const errors = Array.isArray(mb.errors) ? mb.errors.filter(Boolean) : [];
    const errorNote = errors.length
      ? (mode === 'proxy' ? '主源暂不可用，已自动降级为代理口径' : mode === 'unavailable' ? '主源与代理口径暂不可用，等待下次刷新' : '')
      : '';
    const note = mb.note || spx.note || '';
    const badges = [
      `<span class="cd-breadth-mode ${modeCls}">${esc(modeLabel)}</span>`,
      stale ? '<span class="cd-breadth-mode is-stale">STALE 旧缓存</span>' : '',
      mb.cached ? '<span class="cd-breadth-mode">缓存命中</span>' : '',
      asOf ? `<span class="cd-breadth-asof">${esc(asOf)}</span>` : '',
    ].filter(Boolean).join('');
    const spxSub = spx.available !== false && num(spx.p50) != null
      ? `P50 ${fmt(spx.p50, 1)}% · P200 ${fmt(spx.p200, 1)}%`
      : '等待站上 50/200 日均线比例数据';
    const ndxSub = ndx.available !== false && num(ndx.p50) != null
      ? `P50 ${fmt(ndx.p50, 1)}% · P200 ${fmt(ndx.p200, 1)}%`
      : '等待站上 50/200 日均线比例数据';
    const kVal = mcc.k != null ? mcc.k : mb.k;
    const mccSub = mcc.available !== false && num(mcc.value) != null
      ? `EMA19 ${fmtSigned(mcc.emaFast, 2)} − EMA39 ${fmtSigned(mcc.emaSlow, 2)} · k=${fmt(kVal, 2)}`
      : `EMA19 − EMA39 累积递推 · k=${fmt(kVal, 2)}`;
    return `<section class="cd-card cd-breadth" data-cd-breadth>
      <div class="cd-breadth-head">
        <div class="cd-breadth-title-wrap">
          <span class="cd-eyebrow">MARKET BREADTH ANCHOR · 大盘广度定锚</span>
          <span class="cd-breadth-title">大盘买卖力道定锚条</span>
        </div>
        <div class="cd-breadth-meta">${badges}</div>
      </div>
      <div class="cd-breadth-grid">
        ${breadthCardHtml('标普力道 2.0', spx, spxSub)}
        ${breadthCardHtml('纳指力道 2.0', ndx, ndxSub)}
        ${breadthCardHtml('全市场力道 1.0', mcc, mccSub)}
      </div>
      <div class="cd-breadth-foot">
        <span class="cd-breadth-rule">2.0 = 1.4×P50 + 0.6×P200 − 100；1.0 = McClellan 累积（净上涨占比 EMA19−EMA39 递推）</span>
        ${note ? `<span class="cd-breadth-note">${esc(note)}</span>` : ''}
        ${errorNote ? `<span class="cd-breadth-err">${esc(errorNote)}</span>` : ''}
      </div>
    </section>`;
  }

  // 顶部两卡并排：定调卡 + 三周期共振矩阵
  function analysisLayoutHtml(st) {
    const data = st.data || {};
    return `<div class="cd-top-grid">
        ${verdictCardHtml(data)}
        ${resonanceCardHtml(data, st)}
      </div>
      ${chartCardHtml(data, st)}
      <div class="cd-deep-grid">
        ${riskCardHtml(data.risk)}
        ${planCardHtml(data.plan, data.position)}
        ${levelsCardHtml(data.levels, data.price)}
        ${backtestCardHtml(data.backtest)}
        ${signalsCardHtml(data.signalsRecent)}
      </div>
      ${radarSectionHtml(st)}`;
  }

  function emptyHtml(st) {
    const data = st.data || {};
    const err = data.error ? String(data.error) : '当前标的暂时无法生成量化买卖点分析，请稍后重试或切换标的。';
    return `<section class="cd-card">
      <div class="cd-empty-card">
        <div class="cd-empty-title">${st.pending ? '正在获取三周期行情…' : '量化买卖点暂时无法生成'}</div>
        <div class="cd-empty-sub">${esc(err)}</div>
        <div class="cd-empty-actions">
          <button class="cd-btn cd-btn-primary" type="button" data-cd-action="retry"${st.pending ? ' disabled' : ''}>重新分析</button>
        </div>
      </div>
    </section>`;
  }

  function setupResizeObserver(container, st) {
    if (st.ro) {
      try { st.ro.disconnect(); } catch (_) { /* 忽略 */ }
      st.ro = null;
    }
    const root = container.querySelector('.cd-root');
    const stack = root && root.querySelector('[data-cd-chart-stack]');
    if (!root || !stack || typeof global.ResizeObserver !== 'function') return;
    st.lastW = Math.floor(stack.clientWidth || 0);
    st.ro = new global.ResizeObserver(() => {
      const s = root.querySelector('[data-cd-chart-stack]');
      if (!s) return;
      const w = Math.floor(s.clientWidth || 0);
      if (w < 20) return;
      if (Math.abs(w - st.lastW) < 2) return;
      st.lastW = w;
      scheduleCharts(container, st, false);
    });
    st.ro.observe(stack);
  }

  function bindCanvas(root, container, st) {
    const main = root.querySelector('canvas[data-cd-canvas="main"]');
    const sub = root.querySelector('canvas[data-cd-canvas="sub"]');
    if (!main || !sub) return;
    const cacheRects = () => {
      st.rectMain = main.getBoundingClientRect();
      st.rectSub = sub.getBoundingClientRect();
    };
    const handlePointer = (ev) => {
      const isMain = ev.currentTarget === main;
      const rect = isMain ? st.rectMain : st.rectSub;
      const layout = st.layout;
      if (!rect || !layout) return;
      const x = ev.clientX - rect.left;
      const innerW = layout.innerW;
      const local = x - layout.pad.l;
      if (local < -6 || local > innerW + 6) {
        if (st.hoverVisIdx != null) {
          st.hoverVisIdx = null;
          st.hoverFullIdx = null;
          scheduleCharts(container, st, false);
        }
        return;
      }
      const count = layout.visibleCount;
      const slot = layout.innerW / count;
      let vi = Math.floor(local / slot);
      vi = clamp(vi, 0, count - 1);
      st.hoverVisIdx = vi;
      st.hoverFullIdx = layout.startFull + vi;
      scheduleCharts(container, st, false);
    };
    const onEnter = (ev) => { cacheRects(); handlePointer(ev); };
    const onMove = (ev) => { handlePointer(ev); };
    const onDown = (ev) => { cacheRects(); handlePointer(ev); };
    const onLeave = (ev) => {
      if (ev && ev.pointerType === 'touch') return;
      if (st.hoverVisIdx == null) return;
      st.hoverVisIdx = null;
      st.hoverFullIdx = null;
      scheduleCharts(container, st, false);
    };
    for (const canvas of [main, sub]) {
      canvas.addEventListener('pointerenter', onEnter);
      canvas.addEventListener('pointermove', onMove);
      canvas.addEventListener('pointerdown', onDown);
      canvas.addEventListener('pointerleave', onLeave);
      canvas.addEventListener('pointercancel', onLeave);
    }
  }

  function renderAll(container, st) {
    const data = st.data;
    disposeChart(st);
    if (data && data.meta) st.lastMeta = data.meta;
    const available = !!(data && data.available !== false && data.symbol && data.charts);
    if (available) {
      st.lastSymbol = String(data.symbol).toUpperCase();
      if (st.inputValue == null) st.inputValue = st.lastSymbol;
      if (!PERIOD_LABEL[st.period]) st.period = 'daily';
    }
    const inner = available ? analysisLayoutHtml(st) : emptyHtml(st);
    container.innerHTML = `<div class="cd-root${st.pending ? ' is-loading' : ''}">${topHtml(st, available)}<div data-cd-analog-slot></div>${breadthStripHtml(data && data.marketBreadth)}${inner}</div>`;
    const root = container.querySelector('.cd-root');
    if (!root) return;
    const analogSlot = root.querySelector('[data-cd-analog-slot]');
    if (analogSlot) {
      analogSlot.replaceWith(ensureAnalogHost(st));
      syncAnalog(st, st.lastSymbol || currentInputSymbol(st), false);
    }
    if (available) {
      st.hoverVisIdx = null;
      st.hoverFullIdx = null;
      bindCanvas(root, container, st);
      setupResizeObserver(container, st);
      drawCharts(container, st);
      updateReadout(container, st, null);
      if (!st.scan && !st.scanLoading && !st.scanAutoTried) {
        st.scanAutoTried = true;
        runScan(container, st, false);
      }
    } else {
      if (st.ro) {
        try { st.ro.disconnect(); } catch (_) { /* 忽略 */ }
        st.ro = null;
      }
      st.layout = null;
      disposeChart(st);
    }
  }

  function render(container, data, options) {
    if (!container) return;
    const st = ensureState(container);
    if (options !== undefined) st.options = options || null;
    st.data = data && typeof data === 'object' ? data : { available: false, error: '数据格式异常' };
    renderAll(container, st);
  }

  function redraw(container) {
    if (!container) return;
    const st = STATES.get(container);
    if (!st || !st.data || st.data.available === false) return;
    const root = container.querySelector('.cd-root');
    if (!root) return;
    drawCharts(container, st);
    updateReadout(container, st, st.hoverFullIdx);
  }

  global.SiteChandongSignal = {
    render,
    redraw,
  };
})(window);
