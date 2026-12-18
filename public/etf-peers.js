// A 股全市场纳指 ETF 对比模块（旧页 /etf 与 V1–V5 主题页共用）。
// 数据来自 /api/etf 的 nasdaqEtfs（lib/etf-peers.js 采集，随 ETF 快照 15 分钟刷新）。
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const fmtNum = (v, digits = 2) => (v == null || !Number.isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  const fmtPrice = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(3));
  const fmtPct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v))
    ? '—'
    : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(digits)}%`);
  const toneCls = (v) => (v == null || !Number.isFinite(Number(v)) ? 'flat' : Number(v) > 0 ? 'up' : Number(v) < 0 ? 'down' : 'flat');
  const premCls = (p) => (p == null || !Number.isFinite(Number(p)) ? 'na' : Number(p) >= 10 ? 'danger' : Number(p) >= 3 ? 'warn' : 'ok');

  function fmtBeijing(iso) {
    if (!iso) return '--';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '--';
    const d = new Date(ms + 8 * 3600 * 1000);
    return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
  }

  const QUICK_SORTS = [
    ['turnoverYi', '成交额'],
    ['sharesYi', '份额'],
    ['premiumPct', '溢价'],
    ['chgPct', '涨跌'],
  ];
  const COLUMNS = [
    { key: 'code', label: '代码 / 名称', left: true, type: 'text', def: 'asc' },
    { key: 'price', label: '最新价', def: 'desc' },
    { key: 'chgPct', label: '日内涨幅', def: 'desc' },
    { key: 'chg1wPct', label: '周内涨幅', def: 'desc' },
    { key: 'chg1mPct', label: '月内涨幅', def: 'desc' },
    { key: 'chgYtdPct', label: '今年涨幅', def: 'desc' },
    { key: 'iopv', label: 'IOPV', def: 'desc' },
    { key: 'premiumPct', label: '实时溢价', def: 'desc' },
    { key: 'sharesYi', label: '份额(亿份)', def: 'desc' },
    { key: 'volumeWanLots', label: '成交量(万手)', def: 'desc' },
    { key: 'turnoverYi', label: '成交额(亿元)', def: 'desc' },
    { key: 'turnoverRate', label: '换手率', def: 'desc' },
  ];

  const CORE_COLORS = { '513100': '#ef4444', '513300': '#8b5cf6', '159509': '#f59e0b' };
  const PALETTE = ['#3b82f6', '#10b981', '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1', '#14b8a6', '#a855f7', '#0ea5e9', '#64748b', '#d946ef', '#22c55e', '#e11d48'];
  // 与对比表数值表头一一对应；noHist 表示行情接口无历史序列，仅实时快照
  const METRICS = [
    { key: 'price', label: '最新价', unit: '元', histKey: 'c', kind: 'price' },
    { key: 'chgPct', label: '日内涨幅', unit: '%', histKey: 'chg', kind: 'pctSigned' },
    { key: 'chg1wPct', label: '周内涨幅', unit: '%', histKey: 'wk', kind: 'pctSigned' },
    { key: 'chg1mPct', label: '月内涨幅', unit: '%', histKey: 'mo', kind: 'pctSigned' },
    { key: 'chgYtdPct', label: '今年涨幅', unit: '%', histKey: 'ytd', kind: 'pctSigned' },
    { key: 'iopv', label: 'IOPV', unit: '元', noHist: true, kind: 'price' },
    { key: 'premiumPct', label: '实时溢价', unit: '%', kind: 'pctSigned' },
    { key: 'sharesYi', label: '份额(亿份)', unit: '亿份', histKey: 'sh', kind: 'num' },
    { key: 'volumeWanLots', label: '成交量(万手)', unit: '万手', histKey: 'vol', kind: 'num' },
    { key: 'turnoverYi', label: '成交额(亿元)', unit: '亿元', histKey: 'amt', kind: 'num' },
    { key: 'turnoverRate', label: '换手率', unit: '%', histKey: 'tr', kind: 'pct' },
  ];

  function ensureRoot() {
    let root = $('etfPeersModule');
    if (root) {
      root.classList.add('etp-module');
      return root;
    }
    root = document.createElement('section');
    root.id = 'etfPeersModule';
    root.className = 'etp-module';
    root.setAttribute('aria-label', 'A股纳指ETF全市场对比');
    const fc = $('etfForecastModule');
    if (fc && fc.parentElement) {
      fc.parentElement.insertBefore(root, fc.nextSibling);
      return root;
    }
    const pack = document.documentElement.dataset.pack;
    let anchor = null;
    if (pack === 'v2') anchor = $('watchlistBlock');
    else if (pack === 'v3') anchor = $('matrix');
    else if (pack === 'v1' || pack === 'v5') anchor = $('sec-verdict');
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(root, anchor);
    else {
      const main = document.querySelector('main');
      const first = main && main.querySelector('section');
      if (main && first) main.insertBefore(root, first.nextSibling);
      else (main || document.body).appendChild(root);
    }
    return root;
  }

  const root = ensureRoot();
  root.innerHTML = '<div class="etp-loading">正在加载 A 股全市场纳指 ETF 对比数据…</div>';

  let lastData = null;
  let lastSig = '';
  let sortKey = 'turnoverYi';
  let sortDir = 'desc';
  let chartMetric = 'price';
  const chartHidden = new Set();
  const CHART_MIN_POINTS = 8;
  const CHART_ZOOM_FACTOR = 0.5;
  let chartView = { start: 0, end: 1 };
  let rangeDrag = null;
  let chartGeom = null;
  let hoverRaf = 0;
  let hoverEvt = null;

  const isNum = (v) => v != null && Number.isFinite(Number(v));

  function sortItems(items) {
    const key = sortKey;
    const dir = sortDir === 'asc' ? 1 : -1;
    const col = COLUMNS.find((c) => c.key === key);
    const text = !!(col && col.type === 'text');
    return items.slice().sort((a, b) => {
      let cmp = 0;
      if (text) {
        cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
      } else {
        const av = a[key];
        const bv = b[key];
        const aOk = isNum(av);
        const bOk = isNum(bv);
        if (!aOk && !bOk) cmp = 0;
        else if (!aOk) return 1;
        else if (!bOk) return -1;
        else cmp = Number(av) - Number(bv);
      }
      if (cmp !== 0) return cmp * dir;
      const at = isNum(a.turnoverYi) ? Number(a.turnoverYi) : -Infinity;
      const bt = isNum(b.turnoverYi) ? Number(b.turnoverYi) : -Infinity;
      if (bt !== at) return bt - at;
      const as = isNum(a.sharesYi) ? Number(a.sharesYi) : -Infinity;
      const bs = isNum(b.sharesYi) ? Number(b.sharesYi) : -Infinity;
      return bs - as;
    });
  }

  const sortInd = (key) => {
    if (sortKey !== key) return '<span class="etp-sort-ind" aria-hidden="true">↕</span>';
    return `<span class="etp-sort-ind on" aria-hidden="true">${sortDir === 'asc' ? '▲' : '▼'}</span>`;
  };
  const ariaSort = (key) => (sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');

  function buildColorMap(codes) {
    const map = {};
    let k = 0;
    for (const code of codes.slice().sort()) {
      if (CORE_COLORS[code]) { map[code] = CORE_COLORS[code]; continue; }
      map[code] = PALETTE[k % PALETTE.length];
      k++;
    }
    return map;
  }

  function metricVals(series, metric) {
    if (!series || !metric.histKey) return null;
    const vals = series[metric.histKey];
    return Array.isArray(vals) ? vals : null;
  }

  // 实时溢价：行情接口无历史 IOPV，以最新快照溢价为锚点按每日收盘价等比映射；
  // 锚点取最后有收盘价的交易日（今天没有收盘就用昨天）
  function premiumVals(series, item) {
    if (!series || !Array.isArray(series.c) || !series.c.length) return null;
    const prem = item ? item.premiumPct : null;
    if (prem == null || !Number.isFinite(Number(prem))) return series.c.map(() => null);
    let anchorI = -1;
    for (let i = series.c.length - 1; i >= 0; i--) {
      const c = series.c[i];
      if (c != null && Number.isFinite(Number(c)) && Number(c) > 0) { anchorI = i; break; }
    }
    if (anchorI < 0) return series.c.map(() => null);
    const anchorC = Number(series.c[anchorI]);
    const scale = 1 + Number(prem) / 100;
    return series.c.map((c) => {
      if (c == null || !Number.isFinite(Number(c)) || Number(c) <= 0) return null;
      return Math.round(((Number(c) / anchorC) * scale - 1) * 10000) / 100;
    });
  }

  function latestVal(vals) {
    if (!Array.isArray(vals)) return null;
    for (let i = vals.length - 1; i >= 0; i--) {
      const v = vals[i];
      if (v != null && Number.isFinite(v)) return v;
    }
    return null;
  }

  function metricFmt(v, metric) {
    if (v == null || !Number.isFinite(v)) return '—';
    if (metric.kind === 'price') return Number(v).toFixed(3);
    if (metric.kind === 'pctSigned') return `${v >= 0 ? '+' : ''}${Number(v).toFixed(2)}%`;
    if (metric.kind === 'pct') return `${Number(v).toFixed(2)}%`;
    return Number(v).toFixed(2);
  }

  function metricAxis(v, metric) {
    if (metric.kind === 'price') return v.toFixed(2);
    if (metric.kind === 'pctSigned' || metric.kind === 'pct') return `${v.toFixed(1)}%`;
    return v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2);
  }

  function estimateTextW(text, fontSize) {
    let w = 0;
    for (const ch of String(text)) {
      if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]/.test(ch)) w += fontSize;
      else if (/[0-9A-Za-z]/.test(ch)) w += fontSize * 0.62;
      else if (ch === ' ') w += fontSize * 0.32;
      else w += fontSize * 0.42;
    }
    return w;
  }

  function hideHover() {
    const guide = $('etpHoverGuide');
    const dots = $('etpHoverDots');
    const tip = $('etpChartTip');
    if (guide) guide.setAttribute('visibility', 'hidden');
    if (dots) dots.innerHTML = '';
    if (tip) tip.hidden = true;
  }

  function chartChip(code, name, core, color, valTxt, clickable, hidden, metricLabel) {
    const title = esc([code, name, metricLabel, valTxt].filter(Boolean).join(' '));
    const inner = `<span class="etp-chart-dot" style="background:${color}"></span><span class="etp-chart-code">${esc(name)} (${esc(code)})</span>${core ? '<span class="etp-chart-core">核心</span>' : ''}<span class="etp-chart-val">${esc(valTxt)}</span>`;
    if (!clickable) return `<span class="etp-chart-chip static${core ? ' core' : ''}" title="${title}">${inner}</span>`;
    return `<button type="button" class="etp-chart-chip${core ? ' core' : ''}${hidden ? ' off' : ''}" data-code="${esc(code)}" aria-pressed="${!hidden}" title="${title}">${inner}</button>`;
  }

  function pickerCodes() {
    const peers = lastData && lastData.nasdaqEtfs;
    const items = peers && Array.isArray(peers.items) ? peers.items : [];
    return items.filter((it) => !it.lof).map((it) => it.code);
  }

  function syncPicker() {
    const codes = pickerCodes();
    const selected = codes.filter((c) => !chartHidden.has(c)).length;
    const summary = $('etpPickSummary');
    if (summary) summary.textContent = `选择显示标的：已选 ${selected}/${codes.length}`;
    root.querySelectorAll('input[data-etp-pick]').forEach((inp) => {
      inp.checked = !chartHidden.has(inp.getAttribute('data-etp-pick'));
    });
  }

  function clampChartView(start, end, n) {
    if (!(n > 1)) return { start: 0, end: 1 };
    const minSpan = Math.min(1, Math.max((CHART_MIN_POINTS - 1) / (n - 1), 0.02));
    let s = Number.isFinite(start) ? start : 0;
    let e = Number.isFinite(end) ? end : 1;
    s = Math.max(0, Math.min(1, s));
    e = Math.max(0, Math.min(1, e));
    if (e < s) { const tmp = s; s = e; e = tmp; }
    let span = Math.max(minSpan, e - s);
    if (span >= 1) return { start: 0, end: 1 };
    let outStart = s;
    if (outStart + span > 1) outStart = 1 - span;
    if (outStart < 0) outStart = 0;
    return { start: outStart, end: outStart + span };
  }

  function viewIndexRange(n) {
    if (!(n > 1)) return { i0: 0, i1: 0, nView: 1 };
    const v = clampChartView(chartView.start, chartView.end, n);
    const i0 = Math.round(v.start * (n - 1));
    const i1 = Math.min(n - 1, Math.max(i0 + 1, Math.round(v.end * (n - 1))));
    return { i0: Math.max(0, Math.min(i0, i1 - 1)), i1, nView: i1 - Math.max(0, Math.min(i0, i1 - 1)) + 1 };
  }

  function paintChart() {
    const box = $('etpChartSvgBox');
    const legend = $('etpChartLegend');
    const sub = $('etpChartSub');
    chartGeom = null;
    hideHover();
    if (!box || !legend) return;
    syncPicker();
    const peers = lastData && lastData.nasdaqEtfs;
    const hist = peers && peers.hist;
    const metric = METRICS.find((m) => m.key === chartMetric) || METRICS[0];
    const items = peers && Array.isArray(peers.items) ? peers.items : [];
    const chartItems = items.filter((it) => !it.lof);
    const codes = chartItems.map((it) => it.code);
    const colorOf = buildColorMap(codes);
    const metaOf = new Map(items.map((it) => [it.code, it]));
    const shortNameOf = (code) => {
      const it = metaOf.get(code) || {};
      return String(it.name || code).replace(/ETF/gi, '').trim() || code;
    };

    const rangeBox = $('etpRangeBox');
    if (metric.noHist) {
      if (rangeBox) rangeBox.hidden = true;
      const zoomPct = $('etpZoomPct');
      if (zoomPct) zoomPct.textContent = '';
      const rows = chartItems
        .filter((it) => !chartHidden.has(it.code) && isNum(it[metric.key]))
        .map((it) => ({ it, v: Number(it[metric.key]) }))
        .sort((a, b) => b.v - a.v || a.it.code.localeCompare(b.it.code));
      box.innerHTML = `<div class="etp-chart-empty">${esc(metric.label)} 为实时快照指标（行情接口不提供历史序列），不绘制伪历史曲线；下方表格为各标的实时值，以下图例按最新值降序排列。</div>`;
      legend.innerHTML = rows.map(({ it, v }) => chartChip(it.code, shortNameOf(it.code), !!it.core, colorOf[it.code] || '#94a3b8', metricFmt(v, metric), false, false, metric.label)).join('');
      if (sub) sub.textContent = `${metric.label} · 实时快照（无历史序列）· 已选 ${rows.length}/${chartItems.length} 只 · 图例按最新值降序，完整数据见下方表格`;
      return;
    }
    if (rangeBox) rangeBox.hidden = false;

    if (!hist || !Array.isArray(hist.dates) || hist.dates.length < 2 || !hist.byCode) {
      box.innerHTML = '<div class="etp-chart-empty">历史 K 线暂不可用，稍后随快照自动刷新</div>';
      legend.innerHTML = '';
      const rangeSvg = $('etpRangeSvg');
      if (rangeSvg) rangeSvg.innerHTML = '';
      if (sub) sub.textContent = '';
      return;
    }
    const dates = hist.dates;
    const allN = dates.length;
    const viewStart = clampChartView(chartView.start, chartView.end, allN);
    chartView = viewStart;
    const { i0: viewI0, i1: viewI1, nView } = viewIndexRange(allN);
    const vDates = dates.slice(viewI0, viewI1 + 1);
    const histCodes = codes.filter((c) => hist.byCode[c]);
    const valMap = new Map();
    const latestMap = new Map();
    const viewValMap = new Map();
    for (const code of histCodes) {
      const it = metaOf.get(code);
      const vals = metric.key === 'premiumPct'
        ? premiumVals(hist.byCode[code], it)
        : metricVals(hist.byCode[code], metric);
      valMap.set(code, vals);
      latestMap.set(code, latestVal(vals));
      viewValMap.set(code, vals.slice(viewI0, viewI1 + 1));
    }
    const legendOrder = histCodes.slice().sort((a, b) => {
      const av = latestMap.get(a);
      const bv = latestMap.get(b);
      if (av == null && bv == null) return a.localeCompare(b);
      if (av == null) return 1;
      if (bv == null) return -1;
      if (bv !== av) return bv - av;
      return a.localeCompare(b);
    });
    const visible = histCodes.filter((c) => !chartHidden.has(c));
    const series = new Map();
    let min = Infinity;
    let max = -Infinity;
    for (const code of visible) {
      const vals = viewValMap.get(code);
      if (!vals) continue;
      series.set(code, vals);
      for (const v of vals) {
        if (v == null || !Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!series.size || !Number.isFinite(min) || !Number.isFinite(max)) {
      box.innerHTML = '<div class="etp-chart-empty">当前指标暂无可用数据，可切换其他指标或稍后刷新</div>';
    } else {
      const boxCs = getComputedStyle(box);
      const innerW = box.clientWidth - parseFloat(boxCs.paddingLeft || '0') - parseFloat(boxCs.paddingRight || '0');
      const width = Math.max(280, Math.round(innerW || 960));
      const compact = width < 560;
      const height = compact ? 330 : 440;
      const fontSize = compact ? 8.5 : 10.5;
      const labelTexts = new Map();
      let maxLabelW = 0;
      const lastFinite = (vals) => {
        for (let i = vals.length - 1; i >= 0; i--) {
          if (vals[i] != null && Number.isFinite(vals[i])) return vals[i];
        }
        return null;
      };
      for (const code of series.keys()) {
        const txt = `${shortNameOf(code)} (${code}) ${metricFmt(lastFinite(series.get(code)), metric)}`;
        labelTexts.set(code, txt);
        const w = estimateTextW(txt, fontSize);
        if (w > maxLabelW) maxLabelW = w;
      }
      const padL = compact ? 36 : 50;
      const padR = Math.min(Math.round(width * 0.56), Math.max(48, Math.ceil(maxLabelW) + 20), Math.max(48, width - padL - 80));
      const pad = { l: padL, r: padR, t: 12, b: 22 };
      const plotW = width - pad.l - pad.r;
      const plotH = height - pad.t - pad.b;
      if (min === max) {
        const delta = min !== 0 ? Math.abs(min) * 0.02 : 1;
        min -= delta;
        max += delta;
      }
      const span = max - min;
      min -= span * 0.08;
      max += span * 0.08;
      // 价格/份额/成交量/成交额/换手率不可能为负，留白后回夹到 0
      if (metric.kind !== 'pctSigned' && min < 0 && min > -span) min = 0;
      const n = nView;
      const x = (i) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
      const y = (v) => pad.t + (1 - (v - min) / (max - min)) * plotH;
      const parts = [];
      parts.push(`<svg class="etp-chart-svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="${esc(`${metric.label}对比（${vDates[0]} 至 ${vDates[vDates.length - 1]}，${nView} 个交易日）`)}">`);
      for (let g = 0; g <= 4; g++) {
        const v = min + ((max - min) * g) / 4;
        const gy = y(v);
        parts.push(`<line class="etp-grid-line" x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${gy.toFixed(1)}"/>`);
        parts.push(`<text class="etp-axis-label" x="${pad.l - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end">${esc(metricAxis(v, metric))}</text>`);
      }
      if (min < 0 && max > 0) {
        const zy = y(0);
        parts.push(`<line class="etp-zero-line" x1="${pad.l}" y1="${zy.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${zy.toFixed(1)}"/>`);
      }
      const xTicks = Math.min(compact ? 4 : 6, n);
      for (let k = 0; k < xTicks; k++) {
        const i = Math.round((k / Math.max(1, xTicks - 1)) * (n - 1));
        const anchor = k === 0 ? 'start' : k === xTicks - 1 ? 'end' : 'middle';
        const tx = k === 0 ? pad.l : k === xTicks - 1 ? width - pad.r : x(i);
        parts.push(`<text class="etp-axis-label" x="${tx.toFixed(1)}" y="${height - 6}" text-anchor="${anchor}">${esc(String(vDates[i]).slice(5))}</text>`);
      }
      for (const [code, vals] of series) {
        const segs = [];
        let cur = [];
        for (let i = 0; i < vals.length; i++) {
          const v = vals[i];
          if (v == null || !Number.isFinite(v)) {
            if (cur.length > 1) segs.push(cur);
            cur = [];
            continue;
          }
          cur.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
        }
        if (cur.length > 1) segs.push(cur);
        if (!segs.length) continue;
        const d = segs.map((pts) => `M${pts.join('L')}`).join('');
        const isCore = !!((metaOf.get(code) || {}).core);
        parts.push(`<path class="etp-line ${isCore ? 'core' : 'minor'}" data-code="${esc(code)}" d="${d}" fill="none" stroke="${colorOf[code] || '#94a3b8'}" stroke-width="${isCore ? 3 : 1.6}"${isCore ? ' stroke-dasharray="7 4"' : ''} stroke-linejoin="round" stroke-linecap="round"><title>${esc(code)} ${esc(metric.label)}</title></path>`);
      }
      const labels = [];
      for (const [code, vals] of series) {
        let lastI = -1;
        for (let i = vals.length - 1; i >= 0; i--) {
          const v = vals[i];
          if (v != null && Number.isFinite(v)) { lastI = i; break; }
        }
        if (lastI < 0) continue;
        const ly0 = y(vals[lastI]);
        labels.push({ code, px: x(lastI), py: ly0, y: ly0, text: labelTexts.get(code) || code });
      }
      labels.sort((a, b) => a.y - b.y || a.code.localeCompare(b.code));
      const gap = fontSize + 8;
      const topLimit = pad.t + fontSize * 0.4;
      const botLimit = pad.t + plotH;
      const ly = labels.map((l) => l.y);
      for (let i = 0; i < labels.length; i++) {
        ly[i] = Math.max(ly[i], i ? ly[i - 1] + gap : topLimit);
      }
      if (labels.length && ly[ly.length - 1] > botLimit) {
        ly[ly.length - 1] = botLimit;
        for (let i = labels.length - 2; i >= 0; i--) ly[i] = Math.min(ly[i], ly[i + 1] - gap);
      }
      const labelX = width - pad.r + 7;
      for (let i = 0; i < labels.length; i++) {
        const l = labels[i];
        const yAdj = ly[i];
        const color = colorOf[l.code] || '#94a3b8';
        parts.push(`<g class="etp-line-label" data-code="${esc(l.code)}"><line x1="${l.px.toFixed(1)}" y1="${l.py.toFixed(1)}" x2="${(labelX - 4).toFixed(1)}" y2="${yAdj.toFixed(1)}" stroke="${color}" stroke-width="0.8" opacity="0.55"/><circle cx="${(labelX + 1.5).toFixed(1)}" cy="${yAdj.toFixed(1)}" r="2.3" fill="${color}"/><text class="etp-end-label" x="${(labelX + 6).toFixed(1)}" y="${(yAdj + fontSize * 0.35).toFixed(1)}" font-size="${fontSize}">${esc(l.text)}</text></g>`);
      }
      parts.push(`<line class="etp-hover-guide" id="etpHoverGuide" x1="0" y1="${pad.t}" x2="0" y2="${(pad.t + plotH).toFixed(1)}" visibility="hidden"/>`);
      parts.push('<g id="etpHoverDots"></g>');
      parts.push('</svg>');
      box.innerHTML = parts.join('');
      chartGeom = { pad, width, height, plotW, plotH, n, dates: vDates, series, colorOf, metric, min, max, rect: null, bodyRect: null, svg: box.querySelector('svg'), shortNameOf };
      renderRangeChart({ dates, valMap, histCodes, colorOf, view: viewStart });
      if (!box.dataset.hoverBound) {
        box.dataset.hoverBound = '1';
        box.addEventListener('pointermove', onChartMove);
        box.addEventListener('pointerleave', hideHover);
      }
    }
    if (!series.size) renderRangeChart({ dates, valMap, histCodes, colorOf, view: viewStart });
    legend.innerHTML = legendOrder.map((code) => {
      const it = metaOf.get(code) || {};
      const v = latestMap.get(code);
      return chartChip(code, shortNameOf(code), !!it.core, colorOf[code] || '#94a3b8', metricFmt(v, metric), true, chartHidden.has(code), metric.label);
    }).join('');
    const zoomPct = $('etpZoomPct');
    if (zoomPct) zoomPct.textContent = `${nView}/${allN}日`;
    if (sub) sub.textContent = `${metric.label} · ${String(vDates[0])} → ${String(vDates[vDates.length - 1])} · 显示 ${nView}/${allN} 个交易日${metric.key === 'premiumPct' ? ' · 估算口径：以最新快照溢价锚定每日收盘价，今日无收盘自动落到上一交易日' : ''} · 核心 3 只加粗虚线、其余实线 · 折线末端标注 名称(代码) 最新值 · 顶部可多选标的与缩放，底部日期范围图拖动选区 · 点击图例显隐 · 悬停图表读数`;
  }

  function renderRangeChart({ dates, valMap, histCodes, colorOf, view }) {
    const wrap = $('etpRangeSvg');
    const boxEl = $('etpRangeBox');
    if (!wrap || !dates || dates.length < 2) return;
    if (boxEl) boxEl.hidden = false;
    const visible = histCodes.filter((c) => !chartHidden.has(c) && valMap.get(c));
    const boxCs = getComputedStyle(wrap);
    const innerW = wrap.clientWidth - parseFloat(boxCs.paddingLeft || '0') - parseFloat(boxCs.paddingRight || '0');
    const width = Math.max(200, Math.round(innerW || 800));
    const height = width < 560 ? 42 : 52;
    const padY = 5;
    let min = Infinity;
    let max = -Infinity;
    for (const code of visible) {
      for (const v of valMap.get(code)) {
        if (v == null || !Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!visible.length || !Number.isFinite(min) || !Number.isFinite(max)) {
      wrap.innerHTML = '<div class="etp-range-empty">暂无可绘制日期范围</div>';
      return;
    }
    if (min === max) {
      const delta = min !== 0 ? Math.abs(min) * 0.02 : 1;
      min -= delta;
      max += delta;
    }
    const plotH = height - padY * 2;
    const n = dates.length;
    const x = (i) => (i / Math.max(1, n - 1)) * width;
    const y = (v) => padY + (1 - (v - min) / (max - min)) * plotH;
    const parts = [];
    parts.push(`<svg class="etp-range-svg-el" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" aria-hidden="true">`);
    parts.push(`<rect class="etp-range-hit-track" x="0" y="0" width="${width}" height="${height}" data-range-track="1"/>`);
    for (const code of visible) {
      const vals = valMap.get(code);
      const segs = [];
      let cur = [];
      for (let i = 0; i < vals.length; i++) {
        const v = vals[i];
        if (v == null || !Number.isFinite(v)) {
          if (cur.length > 1) segs.push(cur);
          cur = [];
          continue;
        }
        cur.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
      }
      if (cur.length > 1) segs.push(cur);
      if (!segs.length) continue;
      const d = segs.map((pts) => `M${pts.join('L')}`).join('');
      parts.push(`<path class="etp-range-line" d="${d}" fill="none" stroke="${colorOf[code] || '#94a3b8'}" stroke-width="1" opacity="0.55"/>`);
    }
    const sx = Math.max(0, Math.min(width, view.start * width));
    const ex = Math.max(sx, Math.min(width, view.end * width));
    parts.push(`<rect class="etp-range-mask" x="0" y="0" width="${sx.toFixed(1)}" height="${height}"/>`);
    parts.push(`<rect class="etp-range-mask" x="${ex.toFixed(1)}" y="0" width="${(width - ex).toFixed(1)}" height="${height}"/>`);
    parts.push(`<rect class="etp-range-sel" x="${sx.toFixed(1)}" y="1" width="${Math.max(2, ex - sx).toFixed(1)}" height="${height - 2}" data-range-window="1"/>`);
    parts.push(`<rect class="etp-range-handle" x="${(sx - 3).toFixed(1)}" y="0" width="6" height="${height}" data-range-handle="start"/>`);
    parts.push(`<rect class="etp-range-handle" x="${(ex - 3).toFixed(1)}" y="0" width="6" height="${height}" data-range-handle="end"/>`);
    parts.push(`<line class="etp-range-handle-grip" x1="${sx.toFixed(1)}" y1="${(height / 2 - 6).toFixed(1)}" x2="${sx.toFixed(1)}" y2="${(height / 2 + 6).toFixed(1)}"/>`);
    parts.push(`<line class="etp-range-handle-grip" x1="${ex.toFixed(1)}" y1="${(height / 2 - 6).toFixed(1)}" x2="${ex.toFixed(1)}" y2="${(height / 2 + 6).toFixed(1)}"/>`);
    parts.push('</svg>');
    wrap.innerHTML = parts.join('');
    const info = $('etpRangeInfo');
    if (info) {
      const v = clampChartView(view.start, view.end, dates.length);
      const i0 = Math.round(v.start * (dates.length - 1));
      const i1 = Math.round(v.end * (dates.length - 1));
      info.textContent = `${dates[0]} → ${dates[dates.length - 1]} · 共 ${dates.length} 个交易日 · 当前 ${dates[i0]} → ${dates[i1]}`;
    }
  }

  function zoomChart(action) {
    const hist = lastData && lastData.nasdaqEtfs && lastData.nasdaqEtfs.hist;
    const allDates = hist && Array.isArray(hist.dates) ? hist.dates : [];
    const n = allDates.length;
    if (!(n > 1)) return;
    if (action === 'reset') {
      chartView = { start: 0, end: 1 };
      paintChart();
      return;
    }
    const v = clampChartView(chartView.start, chartView.end, n);
    const span = v.end - v.start;
    const minSpan = Math.min(1, Math.max((CHART_MIN_POINTS - 1) / (n - 1), 0.02));
    const nextSpan = action === 'in'
      ? Math.max(minSpan, span * CHART_ZOOM_FACTOR)
      : Math.min(1, span / CHART_ZOOM_FACTOR);
    const center = (v.start + v.end) / 2;
    chartView = clampChartView(center - nextSpan / 2, center + nextSpan / 2, n);
    paintChart();
  }

  function rangeFraction(ev) {
    const svg = document.querySelector('#etpRangeSvg svg');
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return null;
    return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  }

  function onRangePointerDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    const target = ev.target;
    if (!target || !target.closest || !target.closest('#etpRangeSvg')) return;
    const hist = lastData && lastData.nasdaqEtfs && lastData.nasdaqEtfs.hist;
    const allDates = hist && Array.isArray(hist.dates) ? hist.dates : [];
    const n = allDates.length;
    if (!(n > 1)) return;
    const handle = target.closest('[data-range-handle]');
    const win = target.closest('[data-range-window]');
    const track = target.closest('[data-range-track], .etp-range-svg-el');
    if (!handle && !win && !track) return;
    const frac = rangeFraction(ev);
    if (frac == null) return;
    ev.preventDefault();
    const v = clampChartView(chartView.start, chartView.end, n);
    const mode = handle ? handle.getAttribute('data-range-handle') : win ? 'window' : 'track';
    if (mode === 'track') {
      const span = v.end - v.start;
      chartView = clampChartView(frac - span / 2, frac + span / 2, n);
      rangeDrag = { mode: 'window', pointerId: ev.pointerId, x0: frac, view0: chartView, n };
      paintChart();
      return;
    }
    rangeDrag = { mode, pointerId: ev.pointerId, x0: frac, view0: v, n };
  }

  function onRangePointerMove(ev) {
    if (!rangeDrag) return;
    if (rangeDrag.pointerId != null && ev.pointerId !== rangeDrag.pointerId) return;
    const frac = rangeFraction(ev);
    if (frac == null) return;
    const { n, view0, mode, x0 } = rangeDrag;
    if (mode === 'start') chartView = clampChartView(frac, view0.end, n);
    else if (mode === 'end') chartView = clampChartView(view0.start, frac, n);
    else {
      const d = frac - x0;
      chartView = clampChartView(view0.start + d, view0.end + d, n);
    }
    paintChart();
  }

  function onRangePointerUp() {
    rangeDrag = null;
  }

  function onChartMove(ev) {
    if (!chartGeom) return;
    hoverEvt = ev;
    if (!hoverRaf) {
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0;
        paintHover(hoverEvt);
      });
    }
  }

  function paintHover(ev) {
    const g = chartGeom;
    if (!g || !g.svg) return;
    if (!g.rect) g.rect = g.svg.getBoundingClientRect();
    if (!g.bodyRect) {
      const body = $('etpChartBody');
      if (!body) return;
      g.bodyRect = body.getBoundingClientRect();
    }
    if (g.rect.width <= 0) return;
    const px = (ev.clientX - g.rect.left) * (g.width / g.rect.width);
    const idx = Math.max(0, Math.min(g.n - 1, Math.round(((px - g.pad.l) / g.plotW) * (g.n - 1))));
    const guide = $('etpHoverGuide');
    const dots = $('etpHoverDots');
    const tip = $('etpChartTip');
    if (!guide || !dots || !tip) return;
    const gx = g.pad.l + (g.n <= 1 ? 0 : (idx / (g.n - 1)) * g.plotW);
    guide.setAttribute('x1', gx.toFixed(1));
    guide.setAttribute('x2', gx.toFixed(1));
    guide.setAttribute('visibility', 'visible');
    const rows = [];
    const dotParts = [];
    for (const [code, vals] of g.series) {
      const v = vals[idx];
      if (v == null || !Number.isFinite(v)) continue;
      const gy = g.pad.t + (1 - (v - g.min) / (g.max - g.min)) * g.plotH;
      dotParts.push(`<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="2.6" fill="${g.colorOf[code] || '#94a3b8'}"/>`);
      rows.push({ code, v });
    }
    dots.innerHTML = dotParts.join('');
    rows.sort((a, b) => b.v - a.v);
    tip.innerHTML = `<div class="etp-chart-tip-date">${esc(String(g.dates[idx]))}<span>${esc(g.metric.label)}</span></div>`
      + rows.map(({ code, v }) => `<div class="etp-chart-tip-row"><span class="etp-chart-dot" style="background:${g.colorOf[code] || '#94a3b8'}"></span><span class="etp-chart-tip-code" title="${esc(code)}">${esc(g.shortNameOf(code))} (${esc(code)})</span><span class="etp-chart-tip-val">${esc(metricFmt(v, g.metric))}</span></div>`).join('')
      + `<div class="etp-chart-tip-unit">单位：${esc(g.metric.unit)}</div>`;
    tip.hidden = false;
    const localX = ev.clientX - g.bodyRect.left;
    const localY = ev.clientY - g.bodyRect.top;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = localX + 14;
    if (left + tw > g.bodyRect.width - 4) left = localX - tw - 14;
    left = Math.max(4, left);
    let top = localY - th / 2;
    top = Math.max(4, Math.min(top, g.bodyRect.height - th - 4));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function setChartFocus(code) {
    const box = $('etpChartSvgBox');
    const svg = box && box.querySelector('svg');
    if (!svg) return;
    svg.classList.toggle('has-focus', !!code);
    svg.querySelectorAll('path.etp-line').forEach((p) => {
      p.classList.toggle('focus', p.getAttribute('data-code') === code);
    });
    svg.querySelectorAll('.etp-line-label').forEach((g) => {
      g.classList.toggle('focus', g.getAttribute('data-code') === code);
    });
  }


  function render(data) {
    const peers = data && data.nasdaqEtfs;
    const rawItems = peers && Array.isArray(peers.items) ? peers.items : [];
    if (!peers || !rawItems.length) {
      const msg = peers && peers.error ? `全市场纳指 ETF 数据暂不可用（${peers.error}），请稍后刷新。` : '全市场纳指 ETF 数据暂不可用，请稍后刷新。';
      root.innerHTML = `<div class="etp-empty">${esc(msg)}</div>`;
      return;
    }
    const items = sortItems(rawItems);
    const summary = peers.summary || {};
    const count = summary.count != null ? summary.count : items.length;
    const coreCount = items.filter((x) => x.core).length;
    const maxPrem = summary.maxPremium;
    const quoteTxt = fmtBeijing(peers.quoteAt || peers.updatedAt);
    const sourceTxt = peers.source === 'tencent'
      ? '腾讯行情（东财接口异常时兜底）'
      : peers.source === 'eastmoney' ? '东方财富实时行情' : '行情缓存';
    const badges = [];
    if (peers.stale) badges.push('<span class="etp-badge stale">缓存回退 · 上游暂不可用</span>');
    if (peers.source === 'tencent') badges.push('<span class="etp-badge">腾讯兜底源</span>');
    badges.push('<span class="etp-badge accent">A 股全市场</span>');

    const summaryHtml = `
      <div class="etp-summary">
        <div class="etp-stat">
          <div class="k">纳入标的</div>
          <div class="v">${esc(fmtNum(count, 0))} 只</div>
          <div class="sub">核心跟踪 ${esc(fmtNum(coreCount, 0))} 只${summary.lofCount ? ` · 场内基金 ${esc(fmtNum(summary.lofCount, 0))} 只（置灰列示，不进折线）` : ''} · 覆盖纳指100 / 纳指科技</div>
        </div>
        <div class="etp-stat">
          <div class="k">合计份额（亿份）</div>
          <div class="v">${esc(fmtNum(summary.totalSharesYi))}</div>
          <div class="sub">按行情总份额 / 流通市值反推汇总</div>
        </div>
        <div class="etp-stat">
          <div class="k">合计成交额（亿元）</div>
          <div class="v">${esc(fmtNum(summary.totalTurnoverYi))}</div>
          <div class="sub">当日场内成交额合计</div>
        </div>
        <div class="etp-stat">
          <div class="k">平均实时溢价</div>
          <div class="v ${premCls(summary.avgPremiumPct) === 'na' ? '' : summary.avgPremiumPct > 0 ? 'up' : 'down'}">${esc(fmtPct(summary.avgPremiumPct))}</div>
          <div class="sub">= 现价 ÷ IOPV − 1（全部标的均值）</div>
        </div>
        <div class="etp-stat">
          <div class="k">最高实时溢价</div>
          <div class="v danger">${maxPrem ? esc(fmtPct(maxPrem.premiumPct)) : '—'}</div>
          <div class="sub">${maxPrem ? esc(`${maxPrem.code} ${maxPrem.name}`) : '—'}</div>
        </div>
      </div>`;

    const sortHtml = `
      <div class="etp-toolbar">
        <div class="etp-sort" role="group" aria-label="对比表排序">
          <span>排序：</span>
          ${QUICK_SORTS.map(([key, label]) => {
            const on = key === sortKey;
            const dirTxt = on ? (sortDir === 'asc' ? '升序' : '降序') : '降序';
            return `<button type="button" class="etp-sort-btn${on ? ' on' : ''}" data-sort="${key}" aria-pressed="${on}" title="按${esc(label)}${dirTxt}排序，再次点击切换方向">${esc(label)}${on ? `<span class="etp-sort-ind on" aria-hidden="true">${sortDir === 'asc' ? '↑' : '↓'}</span>` : ''}</button>`;
          }).join('')}
        </div>
        <span class="etp-scroll-hint">左右滑动查看完整对比 · 点击表头排序 →</span>
      </div>`;

    const rowsHtml = items.map((it) => {
      const prem = it.premiumPct;
      const premTone = premCls(prem);
      const base = it.periodBase || {};
      const baseTitle = (d) => (d ? `基准日 ${d} 收盘` : '基准缺失（上市不足周期）');
      return `
        <tr data-code="${esc(it.code)}"${it.lof ? ' class="etp-row-lof"' : it.core ? ' class="etp-row-core"' : ''}>
          <td class="etp-td-left">
            <div class="etp-name-row">
              <span class="etp-name">${esc(it.name || it.code)}</span>
              ${it.lof ? '<span class="etp-tag lof">场内基金</span>' : ''}
              ${it.core ? '<span class="etp-tag core">核心跟踪</span>' : ''}
            </div>
            <div class="etp-code-row">
              <span class="etp-num">${esc(it.code)}</span>
              <span>${esc(it.market || '')}</span>
              <span class="etp-tag">${esc(it.benchmark || '纳斯达克100')}</span>
            </div>
          </td>
          <td class="etp-num etp-price">¥${esc(fmtPrice(it.price))}</td>
          <td class="etp-num"><span class="etp-chg ${toneCls(it.chgPct)}">${esc(fmtPct(it.chgPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.week))}"><span class="etp-ret ${toneCls(it.chg1wPct)}">${esc(fmtPct(it.chg1wPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.month))}"><span class="etp-ret ${toneCls(it.chg1mPct)}">${esc(fmtPct(it.chg1mPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.year))}"><span class="etp-ret ${toneCls(it.chgYtdPct)}">${esc(fmtPct(it.chgYtdPct))}</span></td>
          <td class="etp-num">${esc(fmtPrice(it.iopv))}</td>
          <td><span class="etp-prem ${premTone}">${esc(fmtPct(prem))}</span></td>
          <td class="etp-num">${esc(fmtNum(it.sharesYi))}</td>
          <td class="etp-num">${esc(fmtNum(it.volumeWanLots))}</td>
          <td class="etp-num">${esc(fmtNum(it.turnoverYi))}</td>
          <td class="etp-num">${it.turnoverRate == null || !Number.isFinite(Number(it.turnoverRate)) ? '—' : esc(`${Number(it.turnoverRate).toFixed(2)}%`)}</td>
        </tr>`;
    }).join('');

    const chartItems = items.filter((it) => !it.lof);
    const chartColorOf = buildColorMap(chartItems.map((it) => it.code));
    const shortNameOf = (it) => String(it.name || it.code).replace(/ETF/gi, '').trim() || it.code;
    const histDays = peers.hist && peers.hist.days ? peers.hist.days : 250;
    const chartHtml = `
      <div class="etp-chart-card" id="etpChartCard">
        <div class="etp-chart-head">
          <div class="etp-chart-title">
            <span class="etp-chart-name">近 ${esc(fmtNum(histDays, 0))} 个交易日走势对比</span>
            <span class="etp-chart-sub" id="etpChartSub"></span>
          </div>
          <div class="etp-chart-controls">
            <div class="etp-chart-tabs" role="tablist" aria-label="切换对比指标">
              ${METRICS.map((m) => `<button type="button" role="tab" class="etp-chart-tab${chartMetric === m.key ? ' on' : ''}" data-metric="${m.key}" aria-selected="${chartMetric === m.key}">${esc(m.label)}</button>`).join('')}
            </div>
            <div class="etp-chart-tools">
              <details class="etp-picker" id="etpChartPicker">
                <summary class="etp-picker-btn" id="etpPickSummary" title="多选要显示在走势图中的标的">选择显示标的</summary>
                <div class="etp-picker-panel">
                  <div class="etp-picker-actions">
                    <button type="button" class="etp-picker-act" data-etp-pick-all>全选</button>
                    <button type="button" class="etp-picker-act" data-etp-pick-core>仅核心 ${items.filter((it) => it.core && !it.lof).length} 只</button>
                  </div>
                  <div class="etp-picker-list">
                    ${chartItems.map((it) => `<label class="etp-pick-item${it.core ? ' core' : ''}" title="${esc(`${it.name || it.code} (${it.code})`)}"><input type="checkbox" data-etp-pick="${esc(it.code)}"${chartHidden.has(it.code) ? '' : ' checked'}><span class="etp-chart-dot" style="background:${chartColorOf[it.code] || '#94a3b8'}"></span><span class="etp-pick-name">${esc(shortNameOf(it))} (${esc(it.code)})</span>${it.core ? '<span class="etp-chart-core">核心</span>' : ''}</label>`).join('')}
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>
        <div class="etp-chart-body" id="etpChartBody">
          <div class="etp-chart-svg-box" id="etpChartSvgBox"></div>
          <div class="etp-chart-tip" id="etpChartTip" hidden></div>
        </div>
        <div class="etp-range" id="etpRangeBox">
          <div class="etp-range-head">
            <div class="etp-range-meta">
              <span class="etp-range-title">日期范围图</span>
              <span class="etp-range-info" id="etpRangeInfo"></span>
            </div>
            <div class="etp-zoom" role="group" aria-label="日期范围缩放">
              <button type="button" class="etp-zoom-btn" data-etp-zoom="in" title="放大（缩短日期范围）">+</button>
              <button type="button" class="etp-zoom-btn" data-etp-zoom="out" title="缩小（延长日期范围）">−</button>
              <button type="button" class="etp-zoom-btn etp-zoom-reset" data-etp-zoom="reset" title="恢复全部日期">重置</button>
              <span class="etp-zoom-pct" id="etpZoomPct"></span>
            </div>
          </div>
          <div class="etp-range-svg" id="etpRangeSvg"></div>
        </div>
        <div class="etp-chart-legend" id="etpChartLegend"></div>
      </div>`;

    root.innerHTML = `
      <div class="etp-head">
        <div class="etp-title-wrap">
          <div class="etp-kicker">A-SHARE NASDAQ ETF PEERS · FULL UNIVERSE</div>
          <h2 class="etp-title">A 股纳指 ETF 全市场对比</h2>
          <div class="etp-meta">共 ${esc(fmtNum(count, 0))} 只 · 行情时间 ${esc(quoteTxt)}（北京时间）· 数据源：${esc(sourceTxt)} · 随 /api/etf 每 15 分钟整点对齐刷新</div>
        </div>
        <div class="etp-head-badges">${badges.join('')}</div>
      </div>
      ${chartHtml}
      ${summaryHtml}
      ${sortHtml}
      <div class="etp-table-wrap">
        <table class="etp-table" aria-label="A股全市场纳指ETF对比表">
          <thead>
            <tr>
              ${COLUMNS.map((c) => `<th class="${c.left ? 'etp-th-left' : ''}" aria-sort="${ariaSort(c.key)}"><button type="button" class="etp-th-btn" data-sort="${c.key}" title="点击排序，再次点击切换升降序">${esc(c.label)}${sortInd(c.key)}</button></th>`).join('')}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="etp-foot">
        <span>口径：日内涨幅 = 现价相对上一交易日收盘；周内涨幅 = 现价相对上周最后一个交易日收盘；月内涨幅 = 现价相对上月最后一个交易日收盘；今年涨幅 = 现价相对上年最后一个交易日收盘（自然周期，基准缺失显示 —，悬停单元格可看基准日）；实时溢价 =（现价 ÷ IOPV − 1）× 100%；份额由总份额或流通市值 ÷ 现价换算；成交量原始单位为手（1 手 = 100 份），表中折算为万手；成交额单位为亿元；涨红跌绿为 A 股习惯；点击表头或顶部快捷按钮可切换升/降序，缺失值始终置底。</span>
        <span>走势图取近 250 个交易日腾讯日 K：可切换指标与对比表表头一一对应（最新价、日内/周内/月内/今年涨幅、份额、成交量、成交额、换手率），涨跌口径按自然周期基准日收盘计算；核心跟踪标的（513100 / 513300 / 159509）以加粗虚线绘制，其余非核心标的以实线绘制；IOPV 仅提供实时快照，图区给出按最新值降序的图例；实时溢价按最新快照溢价锚定每日收盘价估算（今日无收盘价则落到上一交易日），末点即实时快照值；图例直接显示当前指标最新值并按降序排列，点击可显隐标的；图区右上方「选择显示标的」可多选只显示所选标的（全选 / 仅核心快捷切换），缩放 +/− 与底部「日期范围图」可拖动选区调整显示日期范围（纵轴随可见区间自适应放大），悬停图表读取逐日数值。</span>
        <span>代码 513100 / 513300 / 159509 为本站深度跟踪核心标的；其余为全市场纳指 ETF 横向对比，注意 159509（纳指科技）跟踪指数与纳指 100 不同；跟踪指数不可比的纳指生物科技 ETF 已从对比池剔除；场内基金（LOF，如 161130 纳斯达克100LOF，是 159696 纳指ETF易方达的联接基金）在表中置灰标注、计入汇总仅作参考，不进入走势图且不计入 ETF 汇总统计；159696 本身为深交所上市的场内 ETF（QDII），与其余 ETF 一起正常参与对比表与走势图。</span>
      </div>`;
    paintChart();
    syncPicker();
  }

  async function refreshEtfPeers(force, dataArg) {
    try {
      let data = dataArg && dataArg.nasdaqEtfs ? dataArg : null;
      if (!data) {
        const cache = window.EtfPackCache;
        data = cache && typeof cache.fetchApi === 'function'
          ? await cache.fetchApi({ force: !!force })
          : await fetch('/api/etf', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      }
      const peers = data && data.nasdaqEtfs;
      if (!peers || !Array.isArray(peers.items)) throw new Error('接口未返回 nasdaqEtfs');
      const sig = JSON.stringify([
        peers.updatedAt,
        peers.quoteAt,
        peers.stale,
        peers.source,
        sortKey,
        sortDir,
        peers.items.map((x) => [x.code, x.price, x.chgPct, x.chg1wPct, x.chg1mPct, x.chgYtdPct, x.periodBase && [x.periodBase.week, x.periodBase.month, x.periodBase.year], x.premiumPct, x.sharesYi, x.volumeWanLots, x.turnoverYi, x.turnoverRate]),
        peers.hist && Array.isArray(peers.hist.dates) ? [peers.hist.days, peers.hist.dates[0], peers.hist.dates[peers.hist.dates.length - 1]] : null,
      ]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      lastData = data;
      render(data);
    } catch (e) {
      if (!lastData) root.innerHTML = '<div class="etp-empty">全市场纳指 ETF 数据暂不可用，请稍后刷新。</div>';
    }
  }

  root.addEventListener('click', (ev) => {
    const pickerEl = $('etpChartPicker');
    if (pickerEl && pickerEl.open && ev.target && ev.target.closest && !ev.target.closest('#etpChartPicker')) pickerEl.open = false;
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (chip) {
      if (chip.classList.contains('static')) return;
      const code = chip.getAttribute('data-code');
      if (!code) return;
      if (chartHidden.has(code)) chartHidden.delete(code);
      else chartHidden.add(code);
      paintChart();
      return;
    }
    const zoomBtn = ev.target && ev.target.closest ? ev.target.closest('[data-etp-zoom]') : null;
    if (zoomBtn) {
      zoomChart(zoomBtn.getAttribute('data-etp-zoom'));
      return;
    }
    const pickAct = ev.target && ev.target.closest ? ev.target.closest('[data-etp-pick-all], [data-etp-pick-core]') : null;
    if (pickAct) {
      chartHidden.clear();
      if (pickAct.hasAttribute('data-etp-pick-core')) {
        const items = (lastData && lastData.nasdaqEtfs && lastData.nasdaqEtfs.items) || [];
        const core = new Set(items.filter((it) => it.core && !it.lof).map((it) => it.code));
        pickerCodes().forEach((c) => { if (!core.has(c)) chartHidden.add(c); });
      }
      paintChart();
      return;
    }
    const tab = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-tab') : null;
    if (tab) {
      const key = tab.getAttribute('data-metric');
      if (!key || key === chartMetric) return;
      chartMetric = key;
      root.querySelectorAll('.etp-chart-tab').forEach((b) => {
        const on = b.getAttribute('data-metric') === key;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      paintChart();
      return;
    }
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-sort]') : null;
    if (!btn || !root.contains(btn)) return;
    const next = btn.getAttribute('data-sort');
    const col = COLUMNS.find((c) => c.key === next);
    if (!col) return;
    if (next === sortKey) {
      sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      sortKey = next;
      sortDir = col.def || 'desc';
    }
    if (lastData) render(lastData);
  });

  root.addEventListener('change', (ev) => {
    const inp = ev.target && ev.target.closest ? ev.target.closest('input[data-etp-pick]') : null;
    if (!inp) return;
    const code = inp.getAttribute('data-etp-pick');
    if (!code) return;
    if (inp.checked) chartHidden.delete(code);
    else chartHidden.add(code);
    paintChart();
  });

  root.addEventListener('mouseover', (ev) => {
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (chip) setChartFocus(chip.getAttribute('data-code'));
  });

  root.addEventListener('mouseout', (ev) => {
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (!chip) return;
    const to = ev.relatedTarget && ev.relatedTarget.closest ? ev.relatedTarget.closest('.etp-chart-chip') : null;
    if (to && to !== chip) return;
    setChartFocus(null);
  });

  root.addEventListener('pointerdown', onRangePointerDown);
  window.addEventListener('pointermove', onRangePointerMove);
  window.addEventListener('pointerup', onRangePointerUp);
  window.addEventListener('pointercancel', onRangePointerUp);

  window.addEventListener('scroll', () => {
    if (!chartGeom) return;
    chartGeom.rect = null;
    chartGeom.bodyRect = null;
  }, { passive: true, capture: true });

  let chartResizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      if ($('etpChartCard')) paintChart();
    }, 160);
  });

  window.refreshEtfPeers = refreshEtfPeers;
  refreshEtfPeers(false);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshEtfPeers(false);
  }, 60000);
})();
