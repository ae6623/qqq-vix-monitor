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

  const CORE_COLORS = { '513100': '#ef4444', '513300': '#8b5cf6', '159509': '#f59e0b', '159941': '#000000' };
  const PALETTE = ['#3b82f6', '#10b981', '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1', '#14b8a6', '#a855f7', '#0ea5e9', '#64748b', '#d946ef', '#22c55e', '#e11d48'];
  const PROJ_HORIZON = 20;
  const PROJ_MAX_PAIRS = 10;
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
  let chartMetric = 'chgPct';
  const chartHidden = new Set();
  const projHidden = new Set();
  let hiddenDefaultsApplied = false;
  let chartRangeMonths = 0;
  let chartBrush = null;
  let chartYZoom = 1;

  const isNum = (v) => v != null && Number.isFinite(Number(v));

  function applyDefaultCoreHidden(items) {
    if (hiddenDefaultsApplied) return;
    hiddenDefaultsApplied = true;
    const chartItems = (items || []).filter((it) => !it.lof);
    const core = new Set(chartItems.filter((it) => it.core).map((it) => it.code));
    if (!core.size) return;
    chartItems.forEach((it) => {
      if (core.has(it.code)) return;
      chartHidden.add(it.code);
      projHidden.add(it.code);
    });
  }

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

  function metricAbsFmt(v, metric) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    if (metric.kind === 'price') return `${n.toFixed(3)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'num') return `${n.toFixed(2)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'pctSigned' || metric.kind === 'pct') return `${n.toFixed(2)}%`;
    return n.toFixed(2);
  }

  function metricDeltaFmt(v, metric) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const sign = n >= 0 ? '+' : '';
    if (metric.kind === 'price') return `${sign}${n.toFixed(3)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'num') return `${sign}${n.toFixed(2)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'pctSigned' || metric.kind === 'pct') return `${sign}${n.toFixed(2)}pp`;
    return `${sign}${n.toFixed(2)}`;
  }

  function relValFmt(v, metric, relMode) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    const sign = n >= 0 ? '+' : '';
    if (relMode) return `${sign}${n.toFixed(2)}%`;
    if (metric.kind === 'pctSigned' || metric.kind === 'pct') return `${sign}${n.toFixed(2)}pp`;
    return `${sign}${n.toFixed(2)}${metric.unit ? ` ${metric.unit}` : ''}`;
  }

  function linReg(ts, ys) {
    const n = ts.length;
    if (n < 2) return { slope: 0, intercept: ys[0] || 0, n };
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < n; i++) {
      sx += ts[i];
      sy += ys[i];
      sxx += ts[i] * ts[i];
      sxy += ts[i] * ys[i];
    }
    const denom = n * sxx - sx * sx;
    const slope = Math.abs(denom) > 1e-12 ? (n * sxy - sx * sy) / denom : 0;
    const intercept = (sy - slope * sx) / n;
    return { slope, intercept, n };
  }

  function normCdf(x) {
    if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
    const ax = Math.abs(x);
    const t = 1 / (1 + 0.2316419 * ax);
    const d = 0.3989422804014327 * Math.exp(-ax * ax / 2);
    const p = d * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return x >= 0 ? 1 - p : p;
  }

  function nextBusinessDates(lastDate, count) {
    const out = [];
    const start = Date.parse(`${lastDate}T00:00:00Z`);
    if (!Number.isFinite(start)) return out;
    let cur = start;
    while (out.length < count) {
      cur += 86400000;
      const day = new Date(cur).getUTCDay();
      if (day === 0 || day === 6) continue;
      out.push(new Date(cur).toISOString().slice(0, 10));
    }
    return out;
  }

  function signTone(v) {
    const n = Number(v);
    if (!Number.isFinite(n) || n === 0) return 'flat';
    return n > 0 ? 'up' : 'down';
  }

  function fitSeriesTrend(vals, sIdx, eIdx, metric) {
    const pts = [];
    for (let i = sIdx; i <= eIdx; i++) {
      const v = vals[i];
      if (v != null && Number.isFinite(Number(v))) pts.push({ t: i - sIdx, v: Number(v) });
    }
    if (pts.length < 5) return null;
    const logMode = pts.every((p) => p.v > 0);
    const ys = pts.map((p) => (logMode ? Math.log(p.v) : p.v));
    const ts = pts.map((p) => p.t);
    const reg = linReg(ts, ys);
    const drift = reg.slope;
    let ss = 0;
    let m = 0;
    for (let k = 1; k < pts.length; k++) {
      const dt = ts[k] - ts[k - 1] || 1;
      const dy = ys[k] - ys[k - 1];
      const resid = dy - drift * dt;
      ss += (resid * resid) / dt;
      m++;
    }
    const sigma = m > 1 ? Math.sqrt(ss / (m - 1)) : 0;
    const lastVal = pts[pts.length - 1].v;
    const expectedRaw = logMode ? (Math.exp(drift * PROJ_HORIZON) - 1) * 100 : drift * PROJ_HORIZON;
    let dir = 'flat';
    if (pts.length >= 6 && sigma > 1e-9) {
      const z = (Math.abs(drift) * Math.sqrt(PROJ_HORIZON)) / sigma;
      if (z >= 0.25 && Math.abs(expectedRaw) >= (logMode ? 0.15 : 0.005)) dir = drift > 0 ? 'up' : 'down';
    } else if (Math.abs(drift) > 1e-12) {
      dir = drift > 0 ? 'up' : 'down';
    }
    return {
      logMode,
      drift,
      sigma,
      lastVal,
      expectedRaw,
      dir,
      dirLabel: dir === 'up' ? '上行' : dir === 'down' ? '下行' : '震荡',
      expectedText: logMode
        ? `${expectedRaw >= 0 ? '+' : ''}${expectedRaw.toFixed(2)}%`
        : metricDeltaFmt(expectedRaw, metric),
      expectedTone: signTone(expectedRaw),
    };
  }

  function detectPairEvents(series, alpha, beta, sigma, isLogMode = true, aValues = null) {
    const n = series ? series.length : 0;
    if (n < 10) return [];
    const av = Array.isArray(aValues) && aValues.length === n
      ? aValues.map((v) => Number(v))
      : series.map((pt) => pt.x);
    let diffSum = 0;
    let aMin = Infinity;
    let aMax = -Infinity;
    for (let i = 0; i < n; i++) {
      const v = av[i];
      if (!Number.isFinite(v)) return [];
      if (v < aMin) aMin = v;
      if (v > aMax) aMax = v;
      if (i > 0) {
        const d = v - av[i - 1];
        diffSum += d * d;
      }
    }
    const diffSigma = Math.sqrt(diffSum / Math.max(1, n - 1));
    const aRange = aMax - aMin;
    if (!Number.isFinite(diffSigma) || diffSigma < 1e-6 || aRange < 1e-6) return [];
    const residuals = new Array(n);
    let rMin = Infinity;
    let rMax = -Infinity;
    for (let i = 0; i < n; i++) {
      const r = series[i].x - (alpha + beta * series[i].t);
      residuals[i] = r;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
    }
    const rSpan = rMax - rMin;
    const revThresh = Math.max(1.25 * diffSigma, aRange * 0.04);
    const minBars = Math.max(3, Math.min(8, Math.floor(n / 35)));
    const makeEvent = (kind, idx, prominence, confirmIdx = null) => {
      const pt = series[idx];
      const label = kind === 'bottom' ? '触底' : kind === 'top' ? '触顶' : '相遇';
      const icon = kind === 'bottom' ? '⬆️' : kind === 'top' ? '⬇️' : '◆';
      const ev = {
        kind,
        type: kind,
        idx,
        i: idx,
        date: pt.date,
        x: pt.x,
        aVal: av[idx],
        residual: residuals[idx],
        prominence,
        label,
        icon,
      };
      if (confirmIdx != null) ev.confirmIdx = confirmIdx;
      return ev;
    };
    const isLocalExtreme = (idx, kind) => {
      if (idx < 2 || idx >= n - 2) return false;
      let hasStrict = false;
      for (let d = -2; d <= 2; d++) {
        if (d === 0) continue;
        const v = av[idx + d];
        if (kind === 'top') {
          if (v > av[idx]) return false;
          if ((d === -1 || d === 1) && v < av[idx]) hasStrict = true;
        } else {
          if (v < av[idx]) return false;
          if ((d === -1 || d === 1) && v > av[idx]) hasStrict = true;
        }
      }
      return hasStrict;
    };
    const snapPivot = (idx, kind) => {
      if (isLocalExtreme(idx, kind)) return idx;
      let best = null;
      for (let k = Math.max(2, idx - 2); k <= Math.min(n - 3, idx + 2); k++) {
        if (k === idx || !isLocalExtreme(k, kind)) continue;
        if (best == null || Math.abs(k - idx) < Math.abs(best - idx)) best = k;
      }
      return best;
    };
    const pivots = [];
    let lastConfirmedIdx = -minBars;
    let lastConfirmedVal = av[0];
    const confirmPivot = (kind, idx, confirmIdx) => {
      const snapped = snapPivot(idx, kind);
      if (snapped == null) return;
      if (pivots.length && snapped <= pivots[pivots.length - 1].idx) return;
      const prom = Math.abs(av[snapped] - lastConfirmedVal) / diffSigma;
      lastConfirmedIdx = snapped;
      lastConfirmedVal = av[snapped];
      if (prom >= 1.2) pivots.push(makeEvent(kind, snapped, prom, confirmIdx));
    };
    let state = 0;
    let pivotIdx = 0;
    let pivotVal = av[0];
    for (let i = 1; i < n; i++) {
      const val = av[i];
      if (state === 0) {
        if (val - pivotVal >= revThresh) {
          state = 1;
          pivotIdx = i;
          pivotVal = val;
        } else if (pivotVal - val >= revThresh) {
          state = -1;
          pivotIdx = i;
          pivotVal = val;
        } else if (Math.abs(val - av[0]) > Math.abs(pivotVal - av[0])) {
          pivotVal = val;
          pivotIdx = i;
        }
        continue;
      }
      if (state === 1) {
        if (val > pivotVal) {
          pivotVal = val;
          pivotIdx = i;
          continue;
        }
        if (pivotVal - val >= revThresh) {
          if (pivotIdx - lastConfirmedIdx >= minBars) confirmPivot('top', pivotIdx, i);
          state = -1;
          pivotIdx = i;
          pivotVal = val;
        }
      } else if (state === -1) {
        if (val < pivotVal) {
          pivotVal = val;
          pivotIdx = i;
          continue;
        }
        if (val - pivotVal >= revThresh) {
          if (pivotIdx - lastConfirmedIdx >= minBars) confirmPivot('bottom', pivotIdx, i);
          state = 1;
          pivotIdx = i;
          pivotVal = val;
        }
      }
    }
    const rawEvents = pivots.slice();
    const deadband = Math.max(0.35 * sigmaROf(residuals), isLogMode ? 0.0015 : rSpan * 0.02);
    const minExcursion = 0.8 * sigmaROf(residuals);
    for (let p = 0; p < pivots.length; p++) {
      const startIdx = pivots[p].idx;
      const endIdx = p + 1 < pivots.length ? pivots[p + 1].idx : n - 1;
      const startX = series[startIdx].x;
      if (Math.abs(startX) < minExcursion) continue;
      const startSign = startX > 0 ? 1 : -1;
      let holdBars = 0;
      for (let i = startIdx + 1; i <= endIdx; i++) {
        const x = series[i].x;
        if (x * startSign > deadband) {
          holdBars++;
        } else if (x * startSign <= 0 && holdBars >= 2) {
          const bestIdx = Math.abs(series[i - 1].x) < Math.abs(x) ? i - 1 : i;
          rawEvents.push(makeEvent('cross', bestIdx, 0.9));
          break;
        }
      }
    }
    const byDate = new Map();
    rawEvents.forEach((ev) => {
      const prev = byDate.get(ev.date);
      const prio = ev.kind === 'cross' ? 1 : 2;
      const prevPrio = prev ? (prev.kind === 'cross' ? 1 : 2) : 0;
      if (!prev || prio > prevPrio || (prio === prevPrio && ev.prominence > prev.prominence)) byDate.set(ev.date, ev);
    });
    return Array.from(byDate.values()).sort((a, b) => a.idx - b.idx);
  }

  function sigmaROf(residuals) {
    const n = residuals.length;
    if (n < 2) return 0;
    let mean = 0;
    for (let i = 0; i < n; i++) mean += residuals[i];
    mean /= n;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const d = residuals[i] - mean;
      sum += d * d;
    }
    return Math.sqrt(sum / Math.max(1, n - 1));
  }

  function predictPairTrajectory(series, latestRelA, latestRelB, horizon = PROJ_HORIZON, isLogMode = true, relMode = true) {
    const n = series ? series.length : 0;
    const empty = (status, label, extra = {}) => ({
      status,
      label,
      etaDays: null,
      etaDate: null,
      prob20: null,
      prob60: null,
      halfLife: null,
      pathA: [],
      pathB: [],
      ...extra,
    });
    if (n < 30 || !Number.isFinite(latestRelA) || !Number.isFinite(latestRelB)) {
      return empty('insufficient', '样本不足，暂不预测');
    }
    const win = Math.min(n, 120);
    const start = n - win;
    const m = win - 1;
    let sumX = 0;
    let sumY = 0;
    for (let i = start + 1; i < n; i++) {
      sumX += series[i - 1].x;
      sumY += series[i].x;
    }
    const meanX = sumX / m;
    const meanY = sumY / m;
    let varX = 0;
    let cov = 0;
    for (let i = start + 1; i < n; i++) {
      const dx = series[i - 1].x - meanX;
      const dy = series[i].x - meanY;
      varX += dx * dx;
      cov += dx * dy;
    }
    varX /= m;
    cov /= m;
    if (!Number.isFinite(varX) || varX < 1e-12) {
      return empty('flat', '价差波动过小，暂不预测');
    }
    const phi = cov / varX;
    const c = meanY - phi * meanX;
    let sse = 0;
    for (let i = start + 1; i < n; i++) {
      const err = series[i].x - (c + phi * series[i - 1].x);
      sse += err * err;
    }
    const sigmaEps = Math.sqrt(sse / Math.max(1, m - 2));
    const xLast = series[n - 1].x;
    const deadband = Math.max(0.4 * sigmaEps, isLogMode ? 0.0015 : 0.002);
    if (Math.abs(xLast) <= deadband) {
      const etaDays = 1;
      const etaDates = nextBusinessDates(series[n - 1].date, 1);
      const midBase = (latestRelA + latestRelB) / 2;
      const spreadView = relMode ? (Math.exp(xLast) - 1) * 100 : xLast;
      const pathA = [];
      const pathB = [];
      for (let h = 1; h <= horizon; h++) {
        const half = (spreadView * Math.pow(0.25, h - 1)) / 2;
        pathA.push({ step: h, y: midBase + half, sd: Math.abs(half) * 0.5 + 1e-6 });
        pathB.push({ step: h, y: midBase - half, sd: Math.abs(half) * 0.5 + 1e-6 });
      }
      return {
        status: 'ok',
        label: '当前已接近相遇，预计 1 个交易日内收敛（20日概率 99%）',
        etaDays,
        etaDate: etaDates[0] || null,
        prob20: 0.99,
        prob60: 0.99,
        halfLife: 1,
        pathA,
        pathB,
        midBase,
        yScale: 100,
        xLast,
        mu: 0,
        phi: 0,
      };
    }
    if (!Number.isFinite(phi) || phi >= 0.985 || phi <= 0.05) {
      return empty('diverging', '价差呈趋势或逐步发散，暂不预计相遇');
    }
    const mu = c / (1 - phi);
    const halfLife = Math.log(2) / -Math.log(phi);
    const signLast = xLast > 0 ? 1 : -1;
    const forecastAt = (h) => {
      const phiH = Math.pow(phi, h);
      const meanH = mu + (xLast - mu) * phiH;
      const varH = (sigmaEps * sigmaEps) * (1 - phiH * phiH) / (1 - phi * phi);
      const sdH = Math.sqrt(Math.max(varH, 1e-12));
      const crossProb = normCdf((-signLast * meanH) / sdH);
      return { meanH, sdH, crossProb: Math.max(0, Math.min(1, crossProb)) };
    };
    const f20 = forecastAt(20);
    const f60 = forecastAt(60);
    let etaDays = null;
    if (mu * signLast < 0 && Math.abs(xLast - mu) > 1e-12) {
      const ratio = -mu / (xLast - mu);
      if (ratio > 0) {
        const raw = Math.log(ratio) / Math.log(phi);
        if (Number.isFinite(raw) && raw > 0) etaDays = Math.max(1, Math.round(raw));
      }
    }
    if (etaDays == null && Math.abs(mu) < Math.abs(xLast) && f60.crossProb >= 0.5) {
      for (let h = 1; h <= 60; h++) {
        if (forecastAt(h).crossProb >= 0.5) { etaDays = h; break; }
      }
    }
    let etaDate = null;
    if (etaDays != null && etaDays > 0 && etaDays <= 250) {
      const etaDates = nextBusinessDates(series[n - 1].date, etaDays);
      etaDate = etaDates.length ? etaDates[etaDates.length - 1] : null;
    }
    const p20 = Math.round(f20.crossProb * 100);
    const p60 = Math.round(f60.crossProb * 100);
    const label = etaDays != null && etaDays <= 60
      ? `预计 ${etaDays} 个交易日后相遇（20日概率 ${p20}%）`
      : `价差收敛较慢（20日相遇概率 ${p20}%，60日 ${p60}%）`;
    const curSpread = latestRelA - latestRelB;
    let yScale = relMode ? 100 : 1;
    if (Math.abs(xLast) > 1e-6 && Number.isFinite(curSpread)) {
      const dyn = curSpread / xLast;
      if (Number.isFinite(dyn) && dyn > 1e-6) yScale = dyn;
    }
    const midBase = (latestRelA + latestRelB) / 2;
    const pathA = [];
    const pathB = [];
    for (let h = 1; h <= horizon; h++) {
      const fh = forecastAt(h);
      const half = (fh.meanH * yScale) / 2;
      pathA.push({ step: h, y: midBase + half, sd: fh.sdH * yScale });
      pathB.push({ step: h, y: midBase - half, sd: fh.sdH * yScale });
    }
    return {
      status: 'ok',
      label,
      etaDays,
      etaDate,
      prob20: f20.crossProb,
      prob60: f60.crossProb,
      halfLife: Number.isFinite(halfLife) ? Math.round(halfLife * 10) / 10 : null,
      pathA,
      pathB,
      midBase,
      yScale,
      xLast,
      mu,
      phi,
    };
  }

  function analyzePair(a, b, metric, dates, sIdx, eIdx, statA = null, statB = null, relMode = null) {
    const pts = [];
    for (let i = sIdx; i <= eIdx; i++) {
      const va = a.values[i];
      const vb = b.values[i];
      if (va == null || vb == null || !Number.isFinite(Number(va)) || !Number.isFinite(Number(vb))) continue;
      pts.push({ t: i - sIdx, i, date: dates[i], va: Number(va), vb: Number(vb) });
    }
    if (pts.length < 5) return null;
    const baseA = pts[0].va;
    const baseB = pts[0].vb;
    const logMode = baseA > 0 && baseB > 0 && pts.every((p) => p.va > 0 && p.vb > 0);
    const xs = pts.map((p) => (logMode
      ? Math.log(p.va / baseA) - Math.log(p.vb / baseB)
      : (p.va - baseA) - (p.vb - baseB)));
    const ts = pts.map((p) => p.t);
    const reg = linReg(ts, xs);
    const beta = reg.slope;
    const xLast = xs[xs.length - 1];
    let ss = 0;
    let m = 0;
    for (let k = 1; k < pts.length; k++) {
      const dt = ts[k] - ts[k - 1] || 1;
      const dx = xs[k] - xs[k - 1];
      const resid = dx - beta * dt;
      ss += (resid * resid) / dt;
      m++;
    }
    const sigma = m > 1 ? Math.sqrt(ss / (m - 1)) : 0;
    const leader = xLast >= 0 ? a : b;
    const trailing = xLast >= 0 ? b : a;
    const gapMag = Math.abs(xLast);
    const gapPct = logMode ? Math.abs(Math.exp(xLast) - 1) * 100 : null;
    const gapText = gapMag <= 1e-9
      ? '当前持平'
      : `${leader.name} 领先 ${logMode ? `${gapPct.toFixed(2)}%` : metricAbsFmt(gapMag, metric)}`;
    const speed = xLast > 0 ? -beta : beta;
    const closing = gapMag > 1e-9 && speed > 1e-9;
    let catchDays = null;
    let catchText;
    if (gapMag <= 1e-9) {
      catchDays = 0;
      catchText = `${a.name} 与 ${b.name} 当前已相遇`;
    } else if (closing) {
      const rawDays = gapMag / speed;
      catchDays = rawDays;
      const days = Math.max(1, Math.ceil(rawDays));
      catchText = `${trailing.name} 追平 ${leader.name}：约 ${days} 个交易日${days > 250 ? '（较远）' : ''}`;
    } else if (speed < -1e-9) {
      catchText = `${trailing.name} 追平 ${leader.name}：差距仍在扩大，暂无追平信号`;
    } else {
      catchText = `${trailing.name} 追平 ${leader.name}：趋势未收敛，暂无追平信号`;
    }
    let prob;
    if (sigma < 1e-9) {
      prob = gapMag <= 1e-9 ? 1 : (closing && catchDays != null && catchDays <= PROJ_HORIZON ? 1 : 0);
    } else {
      const mu = xLast > 0 ? beta : -beta;
      const d = gapMag;
      const sd = sigma * Math.sqrt(PROJ_HORIZON);
      const z1 = (-mu * PROJ_HORIZON - d) / sd;
      const z2 = (mu * PROJ_HORIZON - d) / sd;
      const expo = Math.max(-700, Math.min(700, (-2 * mu * d) / (sigma * sigma)));
      prob = normCdf(z1) + Math.exp(expo) * normCdf(z2);
      if (!Number.isFinite(prob)) prob = 0;
      prob = Math.max(0, Math.min(1, prob));
    }
    let relDir = 'flat';
    const relExpRaw = logMode ? (Math.exp(beta * PROJ_HORIZON) - 1) * 100 : beta * PROJ_HORIZON;
    if (sigma > 1e-9) {
      const z = (Math.abs(beta) * Math.sqrt(PROJ_HORIZON)) / sigma;
      if (z >= 0.25 && Math.abs(relExpRaw) >= (logMode ? 0.15 : 0.005)) relDir = beta > 0 ? 'a' : 'b';
    } else if (Math.abs(beta) > 1e-12) {
      relDir = beta > 0 ? 'a' : 'b';
    }
    const relExpText = logMode
      ? `${relExpRaw >= 0 ? '+' : ''}${relExpRaw.toFixed(2)}%`
      : metricDeltaFmt(relExpRaw, metric);
    const dirA = statA ? statA.dirLabel : '数据不足';
    const moveA = statA ? statA.expectedText : '—';
    const dirB = statB ? statB.dirLabel : '数据不足';
    const moveB = statB ? statB.expectedText : '—';
    const relStrong = relDir === 'a'
      ? `${a.name} 相对 ${b.name} 走强`
      : relDir === 'b'
        ? `${b.name} 相对 ${a.name} 走强`
        : `${a.name} 与 ${b.name} 相对走势震荡`;
    const postTrendShort = `${relStrong}${relDir === 'flat' ? '' : `（未来 ${PROJ_HORIZON} 日相对 ${relExpText}）`}`;
    const postTrendText = `${postTrendShort}；${a.name} ${dirA} ${moveA}，${b.name} ${dirB} ${moveB}`;
    const postTrend = {
      relDir,
      relText: relStrong,
      relExpText,
      relExpTone: signTone(relExpRaw),
      a: {
        name: a.name,
        dir: statA ? statA.dir : 'flat',
        dirLabel: dirA,
        move: moveA,
        moveTone: statA ? statA.expectedTone : 'flat',
      },
      b: {
        name: b.name,
        dir: statB ? statB.dir : 'flat',
        dirLabel: dirB,
        move: moveB,
        moveTone: statB ? statB.expectedTone : 'flat',
      },
    };
    const useRel = relMode != null ? !!relMode : (metric.kind === 'price' || metric.kind === 'num');
    const aValues = useRel
      ? pts.map((p) => (p.va / baseA - 1) * 100)
      : pts.map((p) => p.va - baseA);
    const series = pts.map((p, idx) => ({ date: p.date, t: p.t, x: xs[idx], idx }));
    const events = detectPairEvents(series, reg.intercept, beta, sigma, logMode, aValues);
    const lastPt = pts[pts.length - 1];
    const latestRelA = useRel ? (lastPt.va / baseA - 1) * 100 : lastPt.va - baseA;
    const latestRelB = useRel ? (lastPt.vb / baseB - 1) * 100 : lastPt.vb - baseB;
    const prediction = predictPairTrajectory(series, latestRelA, latestRelB, PROJ_HORIZON, logMode, useRel);
    return {
      a,
      b,
      pairKey: `${a.code}|${b.code}`,
      logMode,
      alpha: reg.intercept,
      beta,
      sigma,
      xLast,
      gapMag,
      gapText,
      leader,
      trailing,
      speed,
      closing,
      catchDays,
      catchText,
      probPct: Math.round(prob * 100),
      events,
      latestEvent: events.length ? events[events.length - 1] : null,
      prediction,
      relDir,
      relExpText,
      postTrendText,
      postTrendShort,
      postTrend,
      postTrendTone: relDir === 'flat' ? 'flat' : 'strong',
    };
  }

  let projRaf = 0;
  let projPending = null;
  let projInput = null;
  let projFocusPair = null;
  let projYZoom = 1;
  let projXZoom = 1;
  let projXCenter = 0.5;
  let projChartState = null;
  let projRedrawRaf = 0;

  const PROJ_ZOOM_LEVELS = [1, 1.5, 2, 3, 4, 6, 8];
  const PROJ_X_MIN_POINTS = 12;

  function projViewRange(total) {
    if (!(total > 1)) return { vs: 0, ve: Math.max(0, total - 1) };
    const minSpan = Math.min(total, PROJ_X_MIN_POINTS);
    const span = Math.max(minSpan, Math.min(total, Math.round(total / Math.max(1, projXZoom))));
    const centerIdx = Math.max(0, Math.min(total - 1, projXCenter * (total - 1)));
    let s = Math.round(centerIdx - (span - 1) / 2);
    s = Math.max(0, Math.min(total - span, s));
    return { vs: s, ve: s + span - 1 };
  }

  function projApplyXZoom(nextZoom, anchorFrac, total) {
    if (!(total > 1)) return;
    const cur = projViewRange(total);
    const f = Math.max(0, Math.min(1, anchorFrac == null ? 0.5 : anchorFrac));
    const ci = cur.vs + f * (cur.ve - cur.vs);
    const zoom = Math.max(1, Math.min(PROJ_ZOOM_LEVELS[PROJ_ZOOM_LEVELS.length - 1], Number(nextZoom) || 1));
    const minSpan = Math.min(total, PROJ_X_MIN_POINTS);
    const span = Math.max(minSpan, Math.min(total, Math.round(total / zoom)));
    let s = Math.round(ci - f * (span - 1));
    s = Math.max(0, Math.min(total - span, s));
    projXZoom = total / span;
    projXCenter = (s + (span - 1) / 2) / (total - 1);
  }

  function fmtProjZoom(z) {
    const num = Number(z) || 1;
    return `×${Math.abs(num - Math.round(num)) < 0.05 ? String(Math.round(num)) : num.toFixed(1)}`;
  }

  function projGeom() {
    if (!projChartState) return null;
    const svg = projChartState.body ? projChartState.body.querySelector('.etp-proj-svg') : null;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return null;
    const { W, L, R } = projChartState.geom || {};
    if (!(W > L + R)) return null;
    return { svg, rect, W, L, R };
  }

  function projFracFromClientX(clientX, g) {
    const mx = (clientX - g.rect.left) * (g.W / g.rect.width);
    return Math.max(0, Math.min(1, (mx - g.L) / (g.W - g.L - g.R)));
  }

  function redrawProjectionChart() {
    if (!projChartState) return;
    const { body, series, opts } = projChartState;
    const total = opts.dates ? opts.dates.length : 0;
    if (!(total > 1)) return;
    const vr = projViewRange(total);
    opts.view = { s: vr.vs, e: vr.ve };
    opts.xZoom = projXZoom;
    const info = renderProjectionChart(body, series, opts);
    if (info) projChartState.geom = info;
  }

  function scheduleProjChartRedraw() {
    if (projRedrawRaf) return;
    projRedrawRaf = requestAnimationFrame(() => {
      projRedrawRaf = 0;
      redrawProjectionChart();
    });
  }

  function bindProjectionInteractions(body) {
    if (!body || body._projBound) return;
    body._projBound = true;
    const totalOf = () => (projChartState && projChartState.opts && projChartState.opts.dates ? projChartState.opts.dates.length : 0);
    body.addEventListener('wheel', (ev) => {
      if (!projChartState) return;
      const g = projGeom();
      if (!g) return;
      if (ev.target && ev.target.closest && !ev.target.closest('.etp-proj-svg')) return;
      if (ev.deltaY > 0 && projXZoom <= 1.001) return;
      ev.preventDefault();
      const f = projFracFromClientX(ev.clientX, g);
      const factor = Math.exp(-Math.max(-240, Math.min(240, ev.deltaY)) * (ev.ctrlKey ? 0.008 : 0.0018));
      projApplyXZoom(projXZoom * factor, f, totalOf());
      scheduleProjChartRedraw();
    }, { passive: false });
    body.addEventListener('dblclick', (ev) => {
      if (!ev.target || !ev.target.closest || !ev.target.closest('.etp-proj-svg')) return;
      if (!projChartState) return;
      projXZoom = 1;
      projXCenter = 0.5;
      scheduleProjChartRedraw();
    });
    let drag = null;
    body.addEventListener('pointerdown', (ev) => {
      if (ev.pointerType === 'touch') return;
      if (ev.button !== 0 || !projChartState) return;
      if (!ev.target || !ev.target.closest || !ev.target.closest('.etp-proj-hit')) return;
      const g = projGeom();
      if (!g) return;
      const total = totalOf();
      const vr = projViewRange(total);
      drag = { id: ev.pointerId, startX: ev.clientX, vs: vr.vs, span: Math.max(1, vr.ve - vr.vs), plotPx: Math.max(1, g.rect.width * (g.W - g.L - g.R) / g.W), moved: false };
      ev.preventDefault();
    });
    window.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      const dx = ev.clientX - drag.startX;
      if (!drag.moved && Math.abs(dx) < 5) return;
      drag.moved = true;
      const total = totalOf();
      if (!(total > 1) || projXZoom <= 1) return;
      const span = drag.span;
      const maxStart = Math.max(0, total - 1 - span);
      let s = Math.round(drag.vs - (dx / drag.plotPx) * span);
      s = Math.max(0, Math.min(maxStart, s));
      projXCenter = (s + span / 2) / (total - 1);
      const g = projGeom();
      if (g) g.svg.classList.add('is-panning');
      scheduleProjChartRedraw();
    });
    const endDrag = (ev) => {
      if (drag && ev.pointerId === drag.id) {
        const g = projGeom();
        if (g) g.svg.classList.remove('is-panning');
        drag = null;
      }
    };
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
    let pinch = null;
    let touchStart = null;
    const touchDist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const touchMidX = (t) => (t[0].clientX + t[1].clientX) / 2;
    body.addEventListener('touchstart', (ev) => {
      if (!projChartState) return;
      if (ev.touches.length === 2) {
        const g = projGeom();
        if (!g) return;
        pinch = { dist: Math.max(1, touchDist(ev.touches)), f: projFracFromClientX(touchMidX(ev.touches), g), zoom: projXZoom };
        touchStart = null;
        ev.preventDefault();
      } else if (ev.touches.length === 1 && ev.target && ev.target.closest && ev.target.closest('.etp-proj-hit')) {
        const t = ev.touches[0];
        const g = projGeom();
        const total = totalOf();
        const vr = projViewRange(total);
        touchStart = { x: t.clientX, y: t.clientY, decided: false, pan: false, vs: vr.vs, span: Math.max(1, vr.ve - vr.vs), total, plotPx: g ? Math.max(1, g.rect.width * (g.W - g.L - g.R) / g.W) : 1 };
      }
    }, { passive: false });
    body.addEventListener('touchmove', (ev) => {
      if (!projChartState) return;
      const total = totalOf();
      if (ev.touches.length === 2 && pinch) {
        ev.preventDefault();
        const g = projGeom();
        if (!g) return;
        const dist = Math.max(1, touchDist(ev.touches));
        projApplyXZoom(pinch.zoom * (dist / pinch.dist), pinch.f, total);
        scheduleProjChartRedraw();
        return;
      }
      if (ev.touches.length === 1 && touchStart) {
        const t = ev.touches[0];
        const dx = t.clientX - touchStart.x;
        const dy = t.clientY - touchStart.y;
        if (!touchStart.decided && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
          touchStart.decided = true;
          touchStart.pan = Math.abs(dx) > Math.abs(dy) && projXZoom > 1;
        }
        if (touchStart.pan) {
          ev.preventDefault();
          const tTotal = touchStart.total;
          const span = touchStart.span;
          if (!(tTotal > 1) || span >= tTotal - 1 || projXZoom <= 1) return;
          const maxStart = Math.max(0, tTotal - 1 - span);
          const s = Math.max(0, Math.min(maxStart, Math.round(touchStart.vs - (dx / touchStart.plotPx) * span)));
          projXCenter = (s + span / 2) / (tTotal - 1);
          scheduleProjChartRedraw();
        }
      }
    }, { passive: false });
    const endTouch = (ev) => {
      if (ev.touches && ev.touches.length < 2) pinch = null;
      if (!ev.touches || !ev.touches.length) touchStart = null;
    };
    body.addEventListener('touchend', endTouch, { passive: true });
    body.addEventListener('touchcancel', endTouch, { passive: true });
  }

  function renderProjectionChart(container, seriesList, opts = {}) {
    if (!container) return null;
    const dates = Array.isArray(opts.dates) ? opts.dates.map(String) : [];
    if (dates.length < 2 || !Array.isArray(seriesList) || !seriesList.length) return null;
    const total = dates.length;
    let vs = 0;
    let ve = total - 1;
    if (opts.view && Number.isFinite(Number(opts.view.s)) && Number.isFinite(Number(opts.view.e))) {
      vs = Math.max(0, Math.min(total - 2, Math.round(Number(opts.view.s))));
      ve = Math.max(vs + 1, Math.min(total - 1, Math.round(Number(opts.view.e))));
    }
    const viewDates = dates.slice(vs, ve + 1);
    if (container._projListeners) container._projListeners.abort();
    const ac = new AbortController();
    container._projListeners = ac;
    const xZoom = Math.max(1, Number(opts.xZoom) || 1);
    const showEndLabels = ve >= total - 1;
    const W = Math.max(280, Math.round(opts.W || container.clientWidth || 960));
    const compact = W < 560;
    const baseH = opts.H || (compact ? 280 : 330);
    const L = 54;
    const T = 16;
    const B = 28;
    const yZoom = Math.max(1, Number(opts.yZoom) || 1);
    const plotH = Math.max(60, baseH - T - B);
    const H = Math.round(T + B + plotH * yZoom);
    const values = [];
    seriesList.forEach((sr) => {
      const vals = sr.values || [];
      for (let i = vs; i <= ve && i < vals.length; i++) {
        const v = vals[i];
        if (v != null && Number.isFinite(Number(v))) values.push(Number(v));
      }
    });
    if (!values.length) {
      container.innerHTML = '<div class="etp-chart-empty">暂无足够预测数据</div>';
      return null;
    }
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (max === min) { max += 1; min -= 1; }
    const pad = (max - min) * 0.08;
    min -= pad;
    max += pad;
    const labelFs = opts.labelFontSize != null ? opts.labelFontSize : (compact ? 8.5 : 10.5);
    const gap = labelFs + 8;
    const lastPts = showEndLabels ? seriesList.filter((sr) => !sr.noEndLabel && sr.role !== 'forecast').map((sr) => {
      const vals = sr.values || [];
      for (let i = Math.min(ve, vals.length - 1); i >= Math.max(0, vs); i--) {
        if (vals[i] != null && Number.isFinite(Number(vals[i]))) return { sr, i, v: Number(vals[i]) };
      }
      return null;
    }).filter(Boolean) : [];
    let R = 18;
    if (lastPts.length) {
      let maxW = 0;
      lastPts.forEach(({ sr }) => {
        const txt = sr.endLabel || sr.label || sr.key || '';
        let w = 0;
        for (const ch of String(txt)) w += /[⺀-鿿豈-﫿＀-￯]/.test(ch) ? labelFs : labelFs * 0.58;
        if (w > maxW) maxW = w;
      });
      R = Math.min(Math.round(W * 0.52), Math.max(60, Math.ceil(maxW) + 24));
      if (W - L - R < 120) R = Math.max(18, W - L - 120);
    }
    const t0 = Date.parse(dates[vs] + 'T00:00:00Z');
    const t1 = Date.parse(dates[ve] + 'T00:00:00Z');
    const X = (d) => L + (t1 === t0 ? 0 : (Date.parse(d + 'T00:00:00Z') - t0) / (t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    let grids = '';
    for (let k = 0; k <= 4; k++) {
      const v = min + ((max - min) * k) / 4;
      const y = Y(v).toFixed(1);
      grids += `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="etp-proj-grid-line${Math.abs(v) < 1e-9 ? ' is-zero' : ''}"/>`;
      grids += `<text x="${L - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" class="etp-proj-ytick">${esc(opts.yFormat ? opts.yFormat(v) : v.toFixed(2))}</text>`;
    }
    if (min < 0 && max > 0) {
      const zy = Y(0).toFixed(1);
      grids += `<line x1="${L}" y1="${zy}" x2="${W - R}" y2="${zy}" class="etp-proj-grid-line is-zero"/>`;
    }
    let forecastBandHtml = '';
    let forecastLabelHtml = '';
    if (opts.forecastFrom != null) {
      const fx = Math.max(L, Math.min(W - R, X(String(opts.forecastFrom))));
      const bw = Math.max(0, W - R - fx);
      if (bw > 1) {
        forecastBandHtml = `<rect class="etp-proj-forecast-band" x="${fx.toFixed(1)}" y="${T}" width="${bw.toFixed(1)}" height="${Math.max(0, H - T - B)}"/>`;
        if (opts.forecastLabel) {
          forecastLabelHtml = `<text class="etp-proj-forecast-label" x="${(fx + bw - 4).toFixed(1)}" y="${(T + 11).toFixed(1)}" text-anchor="end">${esc(String(opts.forecastLabel))}</text>`;
        }
      }
    }
    renderProjectionChart._seq = (renderProjectionChart._seq || 0) + 1;
    const clipId = 'etpProjClip' + renderProjectionChart._seq;
    const paths = seriesList.map((sr) => {
      const vals = sr.values || [];
      let d = '';
      let pen = false;
      const i0 = Math.max(0, vs - 1);
      const i1 = Math.min(total - 1, ve + 1);
      for (let i = i0; i <= i1; i++) {
        const raw = vals[i];
        if (raw == null || !Number.isFinite(Number(raw))) { pen = false; continue; }
        d += `${pen ? 'L' : 'M'}${X(dates[i]).toFixed(1)},${Y(Number(raw)).toFixed(1)}`;
        pen = true;
      }
      if (!d) return '';
      const dash = sr.dash ? ` stroke-dasharray="${esc(sr.dash)}"` : '';
      return `<path class="etp-proj-line${sr.role === 'forecast' ? ' etp-proj-forecast-line' : ''}" data-key="${esc(String(sr.key))}" data-role="${esc(String(sr.role || 'hist'))}" d="${d}" fill="none" stroke="${esc(sr.color || '#38bdf8')}" stroke-width="${sr.width || 1.8}"${dash} opacity="${sr.opacity != null ? sr.opacity : 0.95}"/>`;
    }).join('');

    const endLabels = lastPts.map(({ sr, v }) => {
      const py = Math.max(T, Math.min(H - B, Y(v)));
      const px = X(dates[dates.length - 1]);
      return { sr, px, py, y: py, text: sr.endLabel || sr.label || '' };
    });
    endLabels.sort((a, b) => a.y - b.y || String(a.sr.key || '').localeCompare(String(b.sr.key || '')));
    const ly = endLabels.map((l) => l.y);
    for (let i = 0; i < endLabels.length; i++) ly[i] = Math.max(ly[i], i ? ly[i - 1] + gap : T);
    if (endLabels.length && ly[ly.length - 1] > H - B) {
      ly[endLabels.length - 1] = H - B;
      for (let i = endLabels.length - 2; i >= 0; i--) ly[i] = Math.min(ly[i], ly[i + 1] - gap);
    }
    const labelX = W - R + 7;
    const endLabelsHtml = endLabels.map((l, i) => {
      const yAdj = ly[i];
      const color = l.sr.color || '#38bdf8';
      return `<g class="etp-proj-line-label" data-key="${esc(String(l.sr.key))}"><line x1="${l.px.toFixed(1)}" y1="${l.py.toFixed(1)}" x2="${(labelX - 4).toFixed(1)}" y2="${yAdj.toFixed(1)}" stroke="${esc(color)}" stroke-width="0.8" opacity="0.55"/><circle cx="${(labelX + 1.5).toFixed(1)}" cy="${yAdj.toFixed(1)}" r="2.3" fill="${esc(color)}"/><text class="etp-proj-end-label" x="${(labelX + 6).toFixed(1)}" y="${(yAdj + labelFs * 0.35).toFixed(1)}" font-size="${labelFs}">${esc(l.text)}</text></g>`;
    }).join('');

    const markerFont = compact ? 9 : 10;
    const markerItems = [];
    (Array.isArray(opts.markers) ? opts.markers : []).forEach((m) => {
      if (!m || m.date == null) return;
      const md = String(m.date);
      if (md < dates[vs] || md > dates[ve]) return;
      const val = m.value != null && Number.isFinite(Number(m.value)) ? Number(m.value) : null;
      if (val == null) return;
      const text = String(m.text != null ? m.text : m.label != null ? m.label : m.icon || '');
      if (!text) return;
      markerItems.push({ m, md, cx: X(md), cy: Math.max(T, Math.min(H - B, Y(val))), text, color: m.color || '#38bdf8' });
    });
    const placed = [];
    const textWidthOf = (txt) => {
      let tw = 0;
      for (const ch of txt) tw += /[⺀-鿿豈-﫿＀-￯]/.test(ch) ? markerFont : markerFont * 0.62;
      return tw;
    };
    const markersHtml = markerItems.map((it) => {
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
      for (let k = 0; k <= 5; k++) {
        candidates.push(it.cy - 5 - th - k * step);
        candidates.push(it.cy + 5 + k * step);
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
      const colorStyle = it.m.color ? ` style="--etp-proj-marker-color:${esc(String(it.m.color))}"` : '';
      let spanHtml = '';
      if (it.m.spanTo != null && Number.isFinite(Number(it.m.spanTo))) {
        const spanY = Math.max(T, Math.min(H - B, Y(Number(it.m.spanTo))));
        spanHtml = `<line class="etp-proj-marker-span" x1="${it.cx.toFixed(1)}" y1="${Math.min(it.cy, spanY).toFixed(1)}" x2="${it.cx.toFixed(1)}" y2="${Math.max(it.cy, spanY).toFixed(1)}"/>`;
      }
      return `<g class="etp-proj-marker${kind ? ` etp-proj-marker-${kind}` : ''}" data-date="${esc(it.md)}"${spanHtml ? ' data-span="1"' : ''}${colorStyle}><title>${esc(String(tip))}</title><line class="etp-proj-marker-line" x1="${it.cx.toFixed(1)}" y1="${T}" x2="${it.cx.toFixed(1)}" y2="${(H - B).toFixed(1)}"/>${spanHtml}<circle class="etp-proj-marker-dot" cx="${it.cx.toFixed(1)}" cy="${it.cy.toFixed(1)}" r="3"/><text class="etp-proj-marker-text" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" font-size="${markerFont}">${esc(it.text)}</text></g>`;
    }).join('');

    const zoomVal = `×${yZoom}`;
    const xZoomVal = fmtProjZoom(xZoom);
    const xMaxZoom = PROJ_ZOOM_LEVELS[PROJ_ZOOM_LEVELS.length - 1];
    const toolbarHtml = `<div class="etp-proj-tools"><span class="etp-proj-hint" title="滚轮或双指捏合缩放横轴，按住拖动平移，双击恢复">滚轮/捏合缩放横轴 · 拖动平移</span><span class="etp-proj-zoom-label">横轴缩放</span><div class="etp-proj-zoom" role="group" aria-label="折线图横轴缩放"><button type="button" class="etp-proj-zoom-btn" data-etp-proj-xzoom="in" title="放大横轴（聚焦更短时间窗口）"${xZoom >= xMaxZoom - 0.01 ? ' disabled' : ''}>+</button><button type="button" class="etp-proj-zoom-btn" data-etp-proj-xzoom="out" title="缩小横轴（查看更长日期范围）"${xZoom <= 1.001 ? ' disabled' : ''}>−</button><button type="button" class="etp-proj-zoom-btn etp-proj-zoom-reset" data-etp-proj-xzoom="reset" title="恢复默认横轴">重置</button><span class="etp-proj-zoom-val" aria-live="polite">${xZoomVal}</span></div><span class="etp-proj-zoom-label">纵轴缩放</span><div class="etp-proj-zoom" role="group" aria-label="折线图纵轴缩放"><button type="button" class="etp-proj-zoom-btn" data-etp-proj-zoom="in" title="放大纵轴（自适应加高画布，拉开密集折线）"${yZoom >= PROJ_ZOOM_LEVELS[PROJ_ZOOM_LEVELS.length - 1] ? ' disabled' : ''}>+</button><button type="button" class="etp-proj-zoom-btn" data-etp-proj-zoom="out" title="缩小纵轴（自适应降低画布）"${yZoom <= 1 ? ' disabled' : ''}>−</button><button type="button" class="etp-proj-zoom-btn etp-proj-zoom-reset" data-etp-proj-zoom="reset" title="恢复默认纵轴">重置</button><span class="etp-proj-zoom-val" aria-live="polite">${zoomVal}</span></div></div>`;
    const startMonth = dates[vs] ? dates[vs].slice(0, 7) : '';
    const endMonth = dates[ve] ? dates[ve].slice(0, 7) : '';
    container.innerHTML = `<div class="etp-proj-stage">${toolbarHtml}<div class="etp-proj-box"><svg class="etp-proj-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(opts.ariaLabel || '追赶与交叉预测图')}"><defs><clipPath id="${clipId}"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>${forecastBandHtml}${grids}<g clip-path="url(#${clipId})">${paths}</g>${endLabelsHtml}${forecastLabelHtml}<text x="${L}" y="${H - 8}" class="etp-proj-xtick">${esc(startMonth)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" class="etp-proj-xtick">${esc(endMonth)}</text><line class="etp-proj-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/><rect class="etp-proj-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>${markersHtml}</svg><div class="chart-tip"></div></div></div>`;

    const box = container.querySelector('.etp-proj-box');
    const svg = container.querySelector('.etp-proj-svg');
    const hit = container.querySelector('.etp-proj-hit');
    const guide = container.querySelector('.etp-proj-guide');
    const tip = container.querySelector('.chart-tip');
    if (box && svg && hit && guide && tip) {
      const xs = viewDates.map((d) => X(d));
      let rectCache = null;
      let rafId = 0, px = 0, py = 0, lastIdx = -1, tipW = 165;
      const refreshRect = () => { rectCache = svg.getBoundingClientRect(); };
      refreshRect();
      window.addEventListener('scroll', refreshRect, { passive: true, signal: ac.signal });
      window.addEventListener('resize', refreshRect, { signal: ac.signal });
      svg.addEventListener('mouseenter', refreshRect, { signal: ac.signal });
      const renderTip = () => {
        rafId = 0;
        if (!rectCache || !rectCache.width || !xs.length) return;
        const mx = (px - rectCache.left) * (W / rectCache.width);
        let lo = 0, hi = xs.length - 1;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (xs[mid] < mx) lo = mid + 1; else hi = mid;
        }
        let i = lo;
        if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;
        const sx = xs[i];
        const gi = vs + i;
        guide.setAttribute('x1', sx.toFixed(1));
        guide.setAttribute('x2', sx.toFixed(1));
        guide.setAttribute('opacity', '0.5');
        if (gi !== lastIdx) {
          lastIdx = gi;
          const d = dates[gi];
          const head = opts.tooltipTitle ? opts.tooltipTitle(d, gi) : `<div class="tt-date">${esc(d)}</div>`;
          const rows = seriesList.map((sr) => {
            const raw = (sr.values || [])[gi];
            if (raw == null || !Number.isFinite(Number(raw))) return '';
            const pt = { val: Number(raw) };
            if (opts.tooltipRow) return opts.tooltipRow(sr, pt, d);
            return `<div class="tt-row"><span class="tt-dot" style="background:${esc(sr.color)}"></span>${esc(sr.tipLabel || sr.label || sr.key || '')}：${esc(opts.valueFormat ? opts.valueFormat(pt.val) : pt.val.toFixed(2))}</div>`;
          }).filter(Boolean).join('');
          tip.innerHTML = head + rows;
          tipW = tip.offsetWidth || 165;
        }
        tip.classList.add('show');
        const leftPx = (sx / W) * rectCache.width;
        tip.style.left = Math.max(tipW / 2 + 2, Math.min(rectCache.width - tipW / 2 - 2, leftPx)) + 'px';
        tip.style.top = Math.max(34, Math.min(rectCache.height - 8, py - rectCache.top - 8)) + 'px';
      };
      hit.addEventListener('mousemove', (e) => {
        px = e.clientX; py = e.clientY;
        if (!rafId) rafId = requestAnimationFrame(renderTip);
      }, { passive: true, signal: ac.signal });
      hit.addEventListener('mouseleave', () => {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        guide.setAttribute('opacity', '0');
        tip.classList.remove('show');
        lastIdx = -1;
      }, { signal: ac.signal });
      hit.addEventListener('touchstart', () => { rectCache = svg.getBoundingClientRect(); }, { passive: true, signal: ac.signal });
    }
    container.querySelectorAll('[data-etp-proj-zoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-etp-proj-zoom');
        let idx = PROJ_ZOOM_LEVELS.findIndex((v) => v >= yZoom - 1e-6);
        if (idx < 0) idx = PROJ_ZOOM_LEVELS.length - 1;
        if (act === 'in') idx = Math.min(PROJ_ZOOM_LEVELS.length - 1, idx + 1);
        else if (act === 'out') idx = Math.max(0, idx - 1);
        else if (act === 'reset') idx = 0;
        projYZoom = PROJ_ZOOM_LEVELS[idx];
        if (projInput) scheduleProjection(projInput.metric, projInput.rawSeries, projInput.dates, projInput.sIdx, projInput.eIdx);
      });
    });
    container.querySelectorAll('[data-etp-proj-xzoom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.getAttribute('data-etp-proj-xzoom');
        if (act === 'reset') {
          projXZoom = 1;
          projXCenter = 0.5;
        } else if (act === 'in') {
          const next = PROJ_ZOOM_LEVELS.find((v) => v > projXZoom + 0.04) || PROJ_ZOOM_LEVELS[PROJ_ZOOM_LEVELS.length - 1];
          projApplyXZoom(next, 0.5, total);
        } else if (act === 'out') {
          let prev = 1;
          PROJ_ZOOM_LEVELS.forEach((v) => { if (v < projXZoom - 0.04) prev = v; });
          projApplyXZoom(prev, 0.5, total);
        }
        scheduleProjChartRedraw();
      });
    });
    return { W, H, L, R, zoom: yZoom, xZoom, startIdx: vs, endIdx: ve };
  }

  function hideProjection() {
    if (projRaf) {
      cancelAnimationFrame(projRaf);
      projRaf = 0;
    }
    if (projRedrawRaf) {
      cancelAnimationFrame(projRedrawRaf);
      projRedrawRaf = 0;
    }
    projPending = null;
    projInput = null;
    projChartState = null;
    const wrap = $('etpProject');
    if (wrap) wrap.hidden = true;
  }

  function scheduleProjection(metric, rawSeries, dates, sIdx, eIdx) {
    projInput = { metric, rawSeries, dates, sIdx, eIdx };
    projPending = projInput;
    if (projRaf) return;
    projRaf = requestAnimationFrame(() => {
      projRaf = 0;
      const p = projPending;
      projPending = null;
      if (p) paintProjection(p.metric, p.rawSeries, p.dates, p.sIdx, p.eIdx);
    });
  }

  function repaintProjection() {
    syncPickers();
    if (!projInput) return;
    scheduleProjection(projInput.metric, projInput.rawSeries, projInput.dates, projInput.sIdx, projInput.eIdx);
  }

  function buildProjectionMarkers(shownPairs, relByDateMap, focusedPairKey) {
    const brief = (name) => String(name || '').replace(/^(纳斯达克100|纳斯达克|纳指100|纳指)/, '') || String(name || '');
    const pair = shownPairs.find((p) => p.pairKey === focusedPairKey) || shownPairs[0] || null;
    if (!pair) return [];
    const relA = relByDateMap.get(pair.a.code);
    const relB = relByDateMap.get(pair.b.code);
    const pivotMarkers = [];
    const crossMarkers = [];
    const latestMarkers = [];
    if (relA && relB && Array.isArray(pair.events) && pair.events.length) {
      const pivots = pair.events.filter((ev) => ev.kind === 'bottom' || ev.kind === 'top');
      const crosses = pair.events.filter((ev) => ev.kind === 'cross');
      const pickedPivots = pivots.length > 12 ? pivots.slice(-12) : pivots;
      pickedPivots.forEach((ev) => {
        const yA = relA.get(ev.date);
        const yB = relB.get(ev.date);
        if (yA == null || yB == null || !Number.isFinite(yA) || !Number.isFinite(yB)) return;
        const isBottom = ev.kind === 'bottom';
        const gapTxt = pair.logMode ? `${(Math.abs(Math.exp(ev.x) - 1) * 100).toFixed(2)}%` : `${Number(ev.x).toFixed(2)}pp`;
        const promTxt = `${(Number(ev.prominence) || 0).toFixed(1)}σ`;
        const trendShort = pair.relDir === 'flat' ? '' : ` · ${brief(pair.relDir === 'a' ? pair.a.name : pair.b.name)}走强${pair.relExpText ? ` ${pair.relExpText}` : ''}`;
        pivotMarkers.push({
          date: ev.date,
          kind: ev.kind,
          value: yA,
          spanTo: yB,
          color: isBottom ? '#f87171' : '#34d399',
          text: `${ev.icon} ${ev.label}（${gapTxt}${trendShort}）`,
          tip: `${ev.date} ${ev.icon} ${ev.label} · ${pair.a.name}(${pair.a.code}) ↔ ${pair.b.name}(${pair.b.code}) · 相对价差 ${gapTxt} · 显著度 ${promTxt} · 后续 ${pair.postTrendShort}`,
          prominence: ev.prominence,
          idx: ev.idx,
          pairKey: pair.pairKey,
        });
      });
      crosses.slice(-4).forEach((ev) => {
        const yA = relA.get(ev.date);
        const yB = relB.get(ev.date);
        if (yA == null || yB == null || !Number.isFinite(yA) || !Number.isFinite(yB)) return;
        const gapTxt = pair.logMode ? `${(Math.abs(Math.exp(ev.x) - 1) * 100).toFixed(2)}%` : `${Number(ev.x).toFixed(2)}pp`;
        const trendShort = pair.relDir === 'flat' ? '' : ` · ${brief(pair.relDir === 'a' ? pair.a.name : pair.b.name)}走强${pair.relExpText ? ` ${pair.relExpText}` : ''}`;
        crossMarkers.push({
          date: ev.date,
          kind: 'cross',
          value: (yA + yB) / 2,
          spanTo: null,
          color: '#94a3b8',
          text: `◆ 相遇（反转回归${trendShort}）`,
          tip: `${ev.date} ◆ 相遇（反转后关键回归） · ${pair.a.name}(${pair.a.code}) ↔ ${pair.b.name}(${pair.b.code}) · 相对价差 ${gapTxt} · 后续 ${pair.postTrendShort}`,
          prominence: ev.prominence,
          idx: ev.idx,
          pairKey: pair.pairKey,
        });
      });
    }
    const latest = pair.latestEvent;
    if (latest && relA && relB) {
      const yA = relA.get(latest.date);
      const yB = relB.get(latest.date);
      if (yA != null && yB != null && Number.isFinite(yA) && Number.isFinite(yB)) {
        const isCross = latest.kind === 'cross';
        const isBottom = latest.kind === 'bottom';
        const gapTxt = pair.logMode ? `${(Math.abs(Math.exp(latest.x) - 1) * 100).toFixed(2)}%` : `${Number(latest.x).toFixed(2)}pp`;
        latestMarkers.push({
          date: latest.date,
          kind: 'signal',
          value: isCross ? (yA + yB) / 2 : yA,
          spanTo: isCross ? null : yB,
          color: isCross ? '#cbd5e1' : (isBottom ? '#f87171' : '#34d399'),
          text: `${latest.icon} ${latest.label}（${gapTxt}）`,
          tip: `${latest.date} ${latest.icon} ${latest.label} · ${pair.a.name}(${pair.a.code}) ↔ ${pair.b.name}(${pair.b.code}) · 相对价差 ${gapTxt} · 后续 ${pair.postTrendShort}`,
          prominence: latest.prominence,
          idx: latest.idx,
          pairKey: pair.pairKey,
        });
      }
    }
    const out = pivotMarkers.concat(crossMarkers, latestMarkers);
    out.sort((a, b) => (a.idx || 0) - (b.idx || 0) || a.date.localeCompare(b.date));
    return out;
  }

  function paintProjection(metric, rawSeries, dates, sIdx, eIdx) {
    if (projRaf) {
      cancelAnimationFrame(projRaf);
      projRaf = 0;
    }
    projPending = null;
    const wrap = $('etpProject');
    const body = $('etpProjectBody');
    const trendsEl = $('etpProjectTrends');
    const pairsEl = $('etpProjectPairs');
    const subEl = $('etpProjectSub');
    const pairNoteEl = $('etpProjectPairNote');
    const forecastEl = $('etpProjForecast');
    if (!wrap || !body || !trendsEl || !pairsEl) return;
    const selected = (rawSeries || [])
      .filter((sr) => Array.isArray(sr.values) && !projHidden.has(String(sr.key)))
      .map((sr) => ({
        code: String(sr.key),
        name: sr.shortName || sr.tipLabel || String(sr.key),
        color: sr.color || '#94a3b8',
        values: sr.values,
      }));
    if (selected.length < 2 || !dates || eIdx - sIdx < 4) {
      wrap.hidden = true;
      return;
    }
    wrap.hidden = false;
    const visibleDates = dates.slice(sIdx, eIdx + 1);
    const trendStats = selected.map((sr) => ({ sr, stat: fitSeriesTrend(sr.values, sIdx, eIdx, metric) }));
    let relMode = metric.kind === 'price' || metric.kind === 'num';
    const baseMap = new Map();
    for (const sr of selected) {
      let base = null;
      for (let i = sIdx; i <= eIdx; i++) {
        const v = sr.values[i];
        if (v != null && Number.isFinite(Number(v))) { base = Number(v); break; }
      }
      baseMap.set(sr.code, base);
      if (relMode && !(base > 0)) relMode = false;
    }
    const statMap = new Map(trendStats.map((x) => [x.sr.code, x.stat]));
    const futureDates = nextBusinessDates(dates[eIdx], PROJ_HORIZON);
    const chartDates = visibleDates.concat(futureDates);
    const relByDateMap = new Map();
    const chartSeries = [];
    for (const sr of selected) {
      const base = baseMap.get(sr.code);
      if (base == null || !Number.isFinite(base)) continue;
      const relVal = (v) => (relMode ? (v / base - 1) * 100 : v - base);
      const stat = statMap.get(sr.code);
      const drift = stat ? stat.drift : 0;
      const logMode = stat ? stat.logMode : false;
      const histVals = [];
      const relMap = new Map();
      let lastVal = null;
      for (let i = sIdx; i <= eIdx; i++) {
        const raw = sr.values[i];
        if (raw == null || !Number.isFinite(Number(raw))) { histVals.push(null); continue; }
        const num = Number(raw);
        lastVal = num;
        const rv = relVal(num);
        histVals.push(rv);
        relMap.set(dates[i], rv);
      }
      relByDateMap.set(sr.code, relMap);
      const futVals = [];
      if (lastVal != null) {
        for (let h = 1; h <= PROJ_HORIZON; h++) {
          const pred = logMode ? lastVal * Math.exp(drift * h) : lastVal + drift * h;
          futVals.push(relVal(pred));
        }
      } else {
        for (let h = 1; h <= PROJ_HORIZON; h++) futVals.push(null);
      }
      const vals = histVals.concat(futVals);
      const endVal = latestVal(vals);
      chartSeries.push({
        key: sr.code,
        label: `${sr.name} (${sr.code})`,
        tipLabel: `${sr.name} (${sr.code})`,
        shortName: sr.name,
        color: sr.color,
        values: vals,
        endLabel: `${sr.name} 预测 ${relValFmt(endVal, metric, relMode)}`,
      });
    }
    const pairList = [];
    for (let i = 0; i < selected.length; i++) {
      for (let j = i + 1; j < selected.length; j++) {
        const res = analyzePair(
          selected[i], selected[j], metric, dates, sIdx, eIdx,
          statMap.get(selected[i].code), statMap.get(selected[j].code), relMode,
        );
        if (res) pairList.push(res);
      }
    }
    pairList.sort((p, q) => {
      const pc = p.catchDays == null ? 1e9 : p.catchDays;
      const qc = q.catchDays == null ? 1e9 : q.catchDays;
      if (pc !== qc) return pc - qc;
      if (q.probPct !== p.probPct) return q.probPct - p.probPct;
      return p.a.code.localeCompare(q.a.code) || p.b.code.localeCompare(q.b.code);
    });
    const shownPairs = pairList.slice(0, PROJ_MAX_PAIRS);
    const focusSel = $('etpProjFocus');
    const shownKeys = new Set(shownPairs.map((p) => p.pairKey));
    if (!projFocusPair || !shownKeys.has(projFocusPair)) projFocusPair = shownPairs[0] ? shownPairs[0].pairKey : null;
    if (focusSel) {
      focusSel.innerHTML = shownPairs.map((p) => `<option value="${esc(p.pairKey)}">${esc(`${p.a.name}(${p.a.code}) ↔ ${p.b.name}(${p.b.code})`)}</option>`).join('');
      focusSel.value = projFocusPair || '';
    }
    const activePair = shownPairs.find((p) => p.pairKey === projFocusPair) || shownPairs[0] || null;
    const activePred = activePair ? activePair.prediction : null;
    const lastHistDate = dates[eIdx];
    const chartMarkers = buildProjectionMarkers(shownPairs, relByDateMap, projFocusPair);
    if (activePair && activePred && activePred.status === 'ok' && activePred.etaDays != null
      && activePred.etaDays >= 1 && activePred.etaDays <= PROJ_HORIZON
      && activePred.pathA && activePred.pathA.length) {
      const etaIdx = visibleDates.length + activePred.etaDays - 1;
      const etaDate = chartDates[etaIdx];
      if (etaDate) {
        chartMarkers.push({
          date: etaDate,
          kind: 'forecast',
          value: activePred.midBase,
          spanTo: null,
          color: '#94a3b8',
          text: `◇ 预计相遇（${activePred.etaDays}个交易日 · 20日${Math.round((activePred.prob20 || 0) * 100)}%）`,
          tip: `${etaDate} ◇ 预计相遇 · ${activePair.a.name}(${activePair.a.code}) ↔ ${activePair.b.name}(${activePair.b.code}) · 约 ${activePred.etaDays} 个交易日后（20日概率 ${Math.round((activePred.prob20 || 0) * 100)}%） · 非历史数据，仅供参考`,
          prominence: 1,
          idx: etaIdx,
          pairKey: activePair.pairKey,
        });
        chartMarkers.sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.idx || 0) - (b.idx || 0));
      }
    }
    if (activePair && activePred && activePred.status === 'ok' && activePred.pathA && activePred.pathA.length) {
      const codeA = activePair.a.code;
      const codeB = activePair.b.code;
      chartSeries.forEach((sr) => {
        if (sr.key === codeA || sr.key === codeB) {
          for (let i = visibleDates.length; i < sr.values.length; i++) sr.values[i] = null;
        }
      });
      const lastIdx = visibleDates.length - 1;
      const makePredSeries = (code, name, color, relMap, path) => {
        const lastVal = relMap ? relMap.get(lastHistDate) : null;
        if (lastVal == null || !Number.isFinite(lastVal)) return null;
        const vals = new Array(chartDates.length).fill(null);
        vals[lastIdx] = lastVal;
        path.forEach((pt, i) => {
          const idx = visibleDates.length + i;
          if (idx >= vals.length) return;
          vals[idx] = Number.isFinite(pt.y) ? pt.y : null;
        });
        return {
          key: `${code}~ou`,
          label: `${name} OU 预测`,
          tipLabel: `${name} (${code}) · OU 预测`,
          shortName: name,
          color,
          values: vals,
          endLabel: '',
          role: 'forecast',
          noEndLabel: true,
          dash: '5 4',
          opacity: 0.8,
          width: 1.8,
        };
      };
      const predA = makePredSeries(codeA, activePair.a.name, activePair.a.color, relByDateMap.get(codeA), activePred.pathA);
      const predB = makePredSeries(codeB, activePair.b.name, activePair.b.color, relByDateMap.get(codeB), activePred.pathB);
      if (predA) chartSeries.push(predA);
      if (predB) chartSeries.push(predB);
    }
    const unitLabel = metric.unit ? `${metric.label}（${metric.unit}）` : metric.label;
    const relTxt = relMode ? '相对区间起点涨跌（%）' : `相对区间起点变化（${metric.unit ? `${metric.unit}，` : ''}${metric.kind === 'pctSigned' || metric.kind === 'pct' ? 'pp' : '指标单位'}）`;
    if (subEl) {
      subEl.textContent = `${selected.length} 只标的 · ${dates[sIdx]} → ${dates[eIdx]}（${eIdx - sIdx + 1} 个交易日）· 历史走势 + 未来 ${PROJ_HORIZON} 个工作日推算 · 纵轴为${relTxt} · ⬆️ 触底 / ⬇️ 触顶 / ◆ 关键相遇 · 标记聚焦单对 · 滚轮或捏合缩放横轴 · OU 均值回归预测当前有效配对`;
    }
    const width = Math.max(280, Math.round(body.clientWidth || 960));
    const compact = width < 560;
    const projOpts = {
      dates: chartDates,
      W: width,
      minWidth: 280,
      H: compact ? 280 : 330,
      showLegend: false,
      normalize: false,
      includeZero: false,
      showBrush: false,
      zoomable: true,
      ariaLabel: `追赶与交叉预测图（历史 + 未来 ${PROJ_HORIZON} 个交易日）`,
      yFormat: (v) => relValFmt(v, metric, relMode),
      valueFormat: (v) => relValFmt(v, metric, relMode),
      tooltipTitle: (d) => {
        const fut = String(d) > lastHistDate;
        return `<div class="tt-date etp-chart-tip-date"><span>${esc(String(d))}</span><em>${fut ? '预测' : esc(unitLabel)}</em></div>`;
      },
      tooltipRow: (sr, pt, d) => {
        const fut = String(d) > lastHistDate;
        if (sr.role === 'forecast') {
          return `<div class="tt-row etp-chart-tip-row etp-chart-tip-forecast"><span class="tt-dot" style="background:${esc(sr.color)}"></span><span class="etp-chart-tip-code">[预测] ${esc(sr.tipLabel)}</span><span class="etp-chart-tip-val">${esc(relValFmt(pt.val, metric, relMode))}</span></div>`;
        }
        return `<div class="tt-row etp-chart-tip-row"><span class="tt-dot" style="background:${esc(sr.color)}"></span><span class="etp-chart-tip-code">${esc(sr.tipLabel)}${fut ? ' · 预测' : ''}</span><span class="etp-chart-tip-val">${esc(relValFmt(pt.val, metric, relMode))}</span></div>`;
      },
      endLabels: true,
      labelFontSize: compact ? 8.5 : 10.5,
      markers: chartMarkers,
      forecastFrom: activePred && activePred.status === 'ok' && activePred.pathA && activePred.pathA.length ? lastHistDate : null,
      forecastLabel: 'OU 均值回归预测区（非历史数据）',
      yZoom: projYZoom,
      xZoom: projXZoom,
    };
    const vr = projViewRange(chartDates.length);
    projOpts.view = { s: vr.vs, e: vr.ve };
    projChartState = { body, series: chartSeries, opts: projOpts, geom: null };
    bindProjectionInteractions(body);
    const projInfo = renderProjectionChart(body, chartSeries, projOpts);
    if (projInfo) projChartState.geom = projInfo;
    trendsEl.innerHTML = trendStats.map(({ sr, stat }) => {
      const dir = stat ? stat.dir : 'flat';
      const dirLabel = stat ? stat.dirLabel : '数据不足';
      const move = stat ? stat.expectedText : '—';
      return `<span class="etp-project-trend" data-code="${esc(sr.code)}"><span class="etp-chart-dot" style="background:${esc(sr.color)}"></span><span class="name">${esc(sr.name)} (${esc(sr.code)})</span><span class="dir ${dir}">${esc(dirLabel)}</span><span class="move">未来 ${PROJ_HORIZON} 日推算 ${esc(move)}</span></span>`;
    }).join('');
    if (forecastEl) {
      if (!activePair || !activePred) {
        forecastEl.innerHTML = '';
      } else {
        const predPct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${Math.round(v * 100)}%`);
        const etaText = activePred.etaDays != null && activePred.etaDays > 0
          ? `预计 ${activePred.etaDays} 个交易日后相遇${activePred.etaDate ? `（约 ${activePred.etaDate}）` : ''} · 20日概率 ${predPct(activePred.prob20)} · 60日 ${predPct(activePred.prob60)}`
          : activePred.label;
        const predTone = activePred.status === 'ok'
          ? ((activePred.prob20 || 0) >= 0.5 ? 'converge' : 'slow')
          : (activePred.status === 'already_crossed' ? 'converge' : 'diverging');
        forecastEl.innerHTML = `<span class="etp-project-forecast-tag">OU 均值回归预测区（非历史数据）</span><span class="etp-project-forecast-pair"><span class="etp-chart-dot" style="background:${esc(activePair.a.color)}"></span>${esc(activePair.a.name)} (${esc(activePair.a.code)}) ↔ <span class="etp-chart-dot" style="background:${esc(activePair.b.color)}"></span>${esc(activePair.b.name)} (${esc(activePair.b.code)})</span><span class="etp-project-forecast-text ${predTone}">${esc(etaText)}</span>${activePred.halfLife != null ? `<span class="etp-project-forecast-meta">半衰期 ${esc(String(activePred.halfLife))} 日</span>` : ''}`;
      }
    }
    if (pairNoteEl) {
      pairNoteEl.textContent = pairList.length > shownPairs.length
        ? `共 ${pairList.length} 组，按追平时间优先展示前 ${shownPairs.length} 组`
        : `共 ${pairList.length} 组`;
    }
    pairsEl.innerHTML = shownPairs.length
      ? shownPairs.map((p) => {
        const latest = p.latestEvent;
        const latestHtml = latest
          ? `<span class="etp-project-event ${latest.kind}">${esc(latest.date.slice(5))} ${latest.icon} ${esc(latest.label)}</span>`
          : '<span class="etp-project-event none">区间内暂无信号</span>';
        const catchTone = p.catchDays == null ? 'diverging' : p.catchDays <= PROJ_HORIZON ? 'converge' : 'slow';
        const probTone = p.probPct >= 60 ? 'hi' : p.probPct >= 30 ? 'mid' : 'lo';
        const pred = p.prediction;
        const predPct = (v) => (v == null || !Number.isFinite(v) ? '—' : `${Math.round(v * 100)}%`);
        const predHtml = pred && pred.etaDays != null && pred.etaDays > 0
          ? `<span class="forecast-line">预计 ${pred.etaDays} 个交易日后${pred.etaDate ? `（${esc(String(pred.etaDate))}）` : ''}</span><span class="forecast-line forecast-metrics"><span class="forecast-metric">20日 <b>${predPct(pred.prob20)}</b></span><span class="forecast-metric">60日 <b>${predPct(pred.prob60)}</b></span></span>`
          : `<span class="forecast-line">${esc(pred ? pred.label : '样本不足，暂不预测')}</span>`;
        const predTone = pred && pred.status === 'ok'
          ? ((pred.prob20 || 0) >= 0.5 ? 'converge' : 'slow')
          : (pred && pred.status === 'already_crossed' ? 'converge' : 'diverging');
        const pt = p.postTrend;
        const trendLineHtml = (o) => `<span class="trend-line"><span class="trend-name">${esc(o.name)}</span><span class="trend-dir tone-${o.dir}">${esc(o.dirLabel)}</span><span class="trend-move tone-${o.moveTone}">${esc(o.move)}</span></span>`;
        const relHtml = pt
          ? (pt.relDir === 'flat'
            ? `<span class="trend-line"><span class="trend-rel">${esc(pt.relText)}</span></span>`
            : `<span class="trend-line"><span class="trend-rel">${esc(pt.relText)}</span><span class="trend-rel-exp">（未来 ${PROJ_HORIZON} 日相对 <span class="tone-${pt.relExpTone}">${esc(pt.relExpText)}</span>）</span></span>`)
          : '';
        const trendHtml = pt ? `${relHtml}${trendLineHtml(pt.a)}${trendLineHtml(pt.b)}` : esc(p.postTrendText || '');
        return `<div class="etp-project-pair" data-pair="${esc(p.a.code)}-${esc(p.b.code)}">
          <div class="etp-project-pair-head">
            <span class="etp-chart-dot" style="background:${esc(p.a.color)}"></span><span class="pair-name">${esc(p.a.name)} (${esc(p.a.code)})</span>
            <span class="vs">↔</span>
            <span class="etp-chart-dot" style="background:${esc(p.b.color)}"></span><span class="pair-name">${esc(p.b.name)} (${esc(p.b.code)})</span>
          </div>
          <div class="etp-project-pair-row"><span class="k">当前差距</span><span class="v">${esc(p.gapText)}</span></div>
          <div class="etp-project-pair-row"><span class="k">追平估算</span><span class="v ${catchTone}">${esc(p.catchText)}</span></div>
          <div class="etp-project-pair-row"><span class="k">未来 ${PROJ_HORIZON} 日再相遇概率</span><span class="v prob ${probTone}">${p.probPct}%</span></div>
          <div class="etp-project-pair-row stacked is-highlight"><span class="k">下一次相遇预测（OU）</span><span class="v forecast ${predTone}">${predHtml}</span></div>
          <div class="etp-project-pair-row stacked is-highlight"><span class="k">相遇后趋势</span><span class="v trend ${p.postTrendTone}">${trendHtml}</span></div>
          <div class="etp-project-pair-row"><span class="v event-cell">${latestHtml}</span></div>
        </div>`;
      }).join('')
      : '<div class="etp-project-empty">所选区间内数据不足（至少需要 5 个共同交易日），暂无法生成两两预测。</div>';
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

  function pickerHtml({ id, summaryId, pickerKey, title, hiddenSet, chartItems, colorOf, shortNameOf }) {
    const coreCount = chartItems.filter((it) => it.core).length;
    return `<details class="etp-picker" id="${esc(id)}" data-picker="${esc(pickerKey)}">
      <summary class="etp-picker-btn" id="${esc(summaryId)}" title="${esc(title)}">选择显示标的</summary>
      <div class="etp-picker-panel">
        <div class="etp-picker-actions">
          <button type="button" class="etp-picker-act" data-etp-pick-all>全选</button>
          <button type="button" class="etp-picker-act" data-etp-pick-core>仅核心 ${coreCount} 只</button>
        </div>
        <div class="etp-picker-list">
          ${chartItems.map((it) => `<label class="etp-pick-item${it.core ? ' core' : ''}" title="${esc(`${it.name || it.code} (${it.code})`)}"><input type="checkbox" data-etp-pick="${esc(it.code)}"${hiddenSet.has(it.code) ? '' : ' checked'}><span class="etp-chart-dot" style="background:${colorOf[it.code] || '#94a3b8'}"></span><span class="etp-pick-name">${esc(shortNameOf(it))} (${esc(it.code)})</span>${it.core ? '<span class="etp-chart-core">核心</span>' : ''}</label>`).join('')}
        </div>
      </div>
    </details>`;
  }

  function syncPickers() {
    const codes = pickerCodes();
    root.querySelectorAll('.etp-picker[data-picker]').forEach((box) => {
      const hiddenSet = box.getAttribute('data-picker') === 'project' ? projHidden : chartHidden;
      const selected = codes.filter((c) => !hiddenSet.has(c)).length;
      const summary = box.querySelector('summary');
      if (summary) summary.textContent = `选择显示标的：已选 ${selected}/${codes.length}`;
      box.querySelectorAll('input[data-etp-pick]').forEach((inp) => {
        inp.checked = !hiddenSet.has(inp.getAttribute('data-etp-pick'));
      });
    });
  }

  function chartRangeParams() {
    if (chartBrush) return { startIdx: chartBrush.s, endIdx: chartBrush.e, rangeMonths: 0 };
    return { rangeMonths: chartRangeMonths };
  }

  function updateRangeButtons() {
    root.querySelectorAll('#etpChartRange button[data-etp-range]').forEach((b) => {
      const on = !chartBrush && Number(b.getAttribute('data-etp-range')) === chartRangeMonths;
      b.classList.toggle('on', on);
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  function setChartSub(metric, info, total) {
    const sub = $('etpChartSub');
    if (!sub) return;
    const extra = metric.key === 'premiumPct'
      ? ' · 估算口径：以最新快照溢价锚定每日收盘价，今日无收盘自动落到上一交易日'
      : '';
    sub.textContent = `${metric.label} · ${info.startDate} → ${info.endDate} · 显示 ${info.count}/${total} 个交易日${extra} · 核心 3 只加粗虚线、其余实线 · 折线末端标注 名称(代码) 最新值 · 日期范围按钮（3M/6M/1Y/全部）与 +/− 纵轴缩放（只放大纵轴并自适应加高画布，不改日期），底部拖动时间轴滑块 · 点击图例显隐 · 悬停图表读数`;
  }

  function paintChart() {
    const host = $('etpChartBody');
    const legend = $('etpChartLegend');
    const sub = $('etpChartSub');
    const rangeBox = $('etpChartRange');
    if (!host || !legend) return;
    syncPickers();
    updateRangeButtons();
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

    if (metric.noHist) {
      hideProjection();
      if (rangeBox) rangeBox.hidden = true;
      const rows = chartItems
        .filter((it) => !chartHidden.has(it.code) && isNum(it[metric.key]))
        .map((it) => ({ it, v: Number(it[metric.key]) }))
        .sort((a, b) => b.v - a.v || a.it.code.localeCompare(b.it.code));
      host.innerHTML = `<div class="etp-chart-empty">${esc(metric.label)} 为实时快照指标（行情接口不提供历史序列），不绘制伪历史曲线；下方表格为各标的实时值，以下图例按最新值降序排列。</div>`;
      legend.innerHTML = rows.map(({ it, v }) => chartChip(it.code, shortNameOf(it.code), !!it.core, colorOf[it.code] || '#94a3b8', metricFmt(v, metric), false, false, metric.label)).join('');
      if (sub) sub.textContent = `${metric.label} · 实时快照（无历史序列）· 已选 ${rows.length}/${chartItems.length} 只 · 图例按最新值降序，完整数据见下方表格`;
      return;
    }

    if (!hist || !Array.isArray(hist.dates) || hist.dates.length < 2 || !hist.byCode) {
      hideProjection();
      if (rangeBox) rangeBox.hidden = true;
      host.innerHTML = '<div class="etp-chart-empty">历史 K 线暂不可用，稍后随快照自动刷新</div>';
      legend.innerHTML = '';
      if (sub) sub.textContent = '';
      return;
    }
    if (rangeBox) rangeBox.hidden = false;
    const dates = hist.dates;
    const allN = dates.length;
    if (chartBrush && (chartBrush.s < 0 || chartBrush.e >= allN || chartBrush.e - chartBrush.s < 1)) chartBrush = null;

    const valMap = new Map();
    const latestMap = new Map();
    for (const it of chartItems) {
      if (!hist.byCode[it.code]) continue;
      const vals = metric.key === 'premiumPct'
        ? premiumVals(hist.byCode[it.code], it)
        : metricVals(hist.byCode[it.code], metric);
      if (!vals) continue;
      valMap.set(it.code, vals);
      latestMap.set(it.code, latestVal(vals));
    }
    const legendOrder = chartItems.filter((it) => valMap.has(it.code)).slice().sort((a, b) => {
      const av = latestMap.get(a.code);
      const bv = latestMap.get(b.code);
      if (av == null && bv == null) return a.code.localeCompare(b.code);
      if (av == null) return 1;
      if (bv == null) return -1;
      if (bv !== av) return bv - av;
      return a.code.localeCompare(b.code);
    });
    const allSeries = [];
    for (const it of chartItems) {
      const vals = valMap.get(it.code);
      if (!vals) continue;
      const name = shortNameOf(it.code);
      const latest = latestVal(vals);
      allSeries.push({
        key: it.code,
        label: `${name} (${it.code})`,
        tipLabel: `${name} (${it.code})`,
        shortName: name,
        color: colorOf[it.code] || '#94a3b8',
        width: it.core ? 3 : 1.6,
        dash: it.core ? '7 4' : '',
        values: vals,
        endLabel: `${name} (${it.code}) ${metricFmt(latest, metric)}`,
        core: !!it.core,
      });
    }
    const rawSeries = allSeries.filter((sr) => !chartHidden.has(sr.key));
    const legendHtml = legendOrder.map((it) => {
      const v = latestMap.get(it.code);
      return chartChip(it.code, shortNameOf(it.code), !!it.core, colorOf[it.code] || '#94a3b8', metricFmt(v, metric), true, chartHidden.has(it.code), metric.label);
    }).join('');
    if (!rawSeries.length) {
      if (allSeries.length >= 2 && window.UIKit && typeof window.UIKit.resolveCompareWindow === 'function') {
        const win = window.UIKit.resolveCompareWindow(dates, chartRangeParams());
        scheduleProjection(metric, allSeries, dates, win.sIdx, win.eIdx);
      } else {
        hideProjection();
      }
      host.innerHTML = '<div class="etp-chart-empty">当前指标暂无可用数据，可切换其他指标或稍后刷新</div>';
      legend.innerHTML = legendHtml;
      if (sub) sub.textContent = `${metric.label} · 已选 0/${chartItems.length} 只 · 请勾选要显示在走势图中的标的`;
      return;
    }

    const width = Math.max(280, Math.round(host.clientWidth || 960));
    const compact = width < 560;
    const rangeParams = chartRangeParams();
    const unitLabel = metric.unit ? `${metric.label}（${metric.unit}）` : metric.label;
    const opts = {
      dates,
      rangeMonths: rangeParams.rangeMonths,
      startIdx: rangeParams.startIdx,
      endIdx: rangeParams.endIdx,
      W: width,
      minWidth: 280,
      H: compact ? 330 : 440,
      showLegend: false,
      normalize: false,
      includeZero: false,
      ariaLabel: `${metric.label}对比走势图（近 ${allN} 个交易日）`,
      yFormat: (v) => metricAxis(v, metric),
      valueFormat: (v) => metricFmt(v, metric),
      tooltipTitle: (d) => `<div class="tt-date etp-chart-tip-date"><span>${esc(String(d))}</span><em>${esc(unitLabel)}</em></div>`,
      tooltipRow: (sr, pt) => `<div class="tt-row etp-chart-tip-row"><span class="tt-dot" style="background:${esc(sr.color)}"></span><span class="etp-chart-tip-code">${esc(sr.tipLabel)}</span><span class="etp-chart-tip-val">${esc(metricFmt(pt.val, metric))}</span></div>`,
      zoomable: true,
      yZoom: chartYZoom,
      onZoomChange: (z) => { chartYZoom = z; },
      endLabels: true,
      labelFontSize: compact ? 8.5 : 10.5,
      onBrushChange: (d0, d1, s, e) => {
        chartBrush = { s, e };
        updateRangeButtons();
        setChartSub(metric, { startDate: d0, endDate: d1, count: e - s + 1 }, allN);
        if (allSeries.length >= 2) scheduleProjection(metric, allSeries, dates, s, e);
        else hideProjection();
      },
    };
    const infoThat = window.UIKit && typeof window.UIKit.renderCompareChart === 'function'
      ? window.UIKit.renderCompareChart(host, rawSeries, opts)
      : null;
    if (!infoThat) {
      hideProjection();
      host.innerHTML = '<div class="etp-chart-empty">共享图表组件未加载，无法绘制走势图</div>';
      legend.innerHTML = legendHtml;
      if (sub) sub.textContent = '';
      return;
    }
    legend.innerHTML = legendHtml;
    setChartSub(metric, infoThat, allN);
    if (allSeries.length >= 2) scheduleProjection(metric, allSeries, dates, infoThat.startIdx, infoThat.endIdx);
    else hideProjection();
  }

  function setChartFocus(code) {
    const box = document.querySelector('#etpChartBody .ui-chart-box');
    if (!box) return;
    box.classList.toggle('has-focus', !!code);
    box.querySelectorAll('.ui-chart-line').forEach((p) => {
      p.classList.toggle('focus', p.getAttribute('data-key') === code);
    });
    box.querySelectorAll('.ui-chart-line-label').forEach((g) => {
      g.classList.toggle('focus', g.getAttribute('data-key') === code);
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
    applyDefaultCoreHidden(items);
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
              <div class="etp-chart-range liq-range" id="etpChartRange" role="group" aria-label="走势图日期范围">
                <button type="button" data-etp-range="3" title="最近 3 个月">3M</button>
                <button type="button" data-etp-range="6" title="最近 6 个月">6M</button>
                <button type="button" data-etp-range="12" title="最近 1 年">1Y</button>
                <button type="button" data-etp-range="0" class="on active" aria-pressed="true" title="全部 250 个交易日">全部</button>
              </div>
              ${pickerHtml({
                id: 'etpChartPicker',
                summaryId: 'etpPickSummary',
                pickerKey: 'main',
                title: '多选要显示在走势图中的标的',
                hiddenSet: chartHidden,
                chartItems,
                colorOf: chartColorOf,
                shortNameOf,
              })}
            </div>
          </div>
        </div>
        <div class="etp-chart-body" id="etpChartBody"></div>
        <div class="etp-chart-legend" id="etpChartLegend"></div>
        <div class="etp-project" id="etpProject" hidden>
          <div class="etp-project-head">
            <div class="etp-project-title">
              <span class="etp-project-name">多标的追赶与交叉预测</span>
              <span class="etp-project-sub" id="etpProjectSub"></span>
            </div>
            <div class="etp-project-controls">
              <label class="etp-project-focus-wrap" for="etpProjFocus" title="选择要聚焦查看触底/触顶/相遇标记的配对">
                <span>标记聚焦</span>
                <select id="etpProjFocus" class="etp-project-focus" aria-label="标记聚焦配对"></select>
              </label>
              ${pickerHtml({
                id: 'etpProjPicker',
                summaryId: 'etpProjPickSummary',
                pickerKey: 'project',
                title: '多选要显示在追赶预测图中的标的',
                hiddenSet: projHidden,
                chartItems,
                colorOf: chartColorOf,
                shortNameOf,
              })}
            </div>
          </div>
          <div class="etp-project-forecast" id="etpProjForecast"></div>
          <div class="etp-project-trends" id="etpProjectTrends"></div>
          <div class="etp-project-chart" id="etpProjectBody"></div>
          <div class="etp-project-note"><span>两两组合（追平时间最短、再相遇概率优先）</span><span id="etpProjectPairNote"></span></div>
          <div class="etp-project-pairs" id="etpProjectPairs"></div>
          <div class="etp-project-foot">模型口径：单标的趋势、追平天数与未来 ${PROJ_HORIZON} 日再相遇概率沿用区间回归与布朗运动首达近似；触底/触顶来自两两相对强弱序列去趋势回归残差的标准差 σR 驱动波动率自适应 ZigZag（反转阈值 max(1.25σR, 1.8σ, floor)、最小波段间隔 max(3, min(8, floor(n/35)))、显著度 ≥ 1.2），⬆️ 触底 / ⬇️ 触顶 锚定主体 A 曲线并标出 A/B 简称（悬停显示 A-B 竖直价差线）；◆ 相遇仅在已确认极值后的关键回归记录，落在两曲线中点（聚焦配对最多显示最近 4 个）；下一次相遇预测用 AR(1)/OU 均值回归模型（窗口 ≤120，n &lt; 30 或价差发散/平稳时不预测），从最新点画出当前有效配对的两条同色虚线（预测区底色标注「OU 均值回归预测区（非历史数据）」），给出预计交易日与日期、20/60 日相遇概率与半衰期，预测相遇落在 ${PROJ_HORIZON} 日内时标 ◇ 预计相遇；可用「标记聚焦」聚焦单对查看全部触底/触顶与关键相遇。推算为统计外推，仅供参考，不构成任何投资建议。预测图横轴可用滚轮/双指捏合缩放、按住拖动平移、双击恢复，或用「横轴缩放」按钮调整。</div>
        </div>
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
        <span>走势图取近 250 个交易日腾讯日 K：可切换指标与对比表表头一一对应（最新价、日内/周内/月内/今年涨幅、份额、成交量、成交额、换手率），涨跌口径按自然周期基准日收盘计算；核心跟踪标的（513100 / 513300 / 159509）以加粗虚线绘制，其余非核心标的以实线绘制；IOPV 仅提供实时快照，图区给出按最新值降序的图例；实时溢价按最新快照溢价锚定每日收盘价估算（今日无收盘价则落到上一交易日），末点即实时快照值；图例直接显示当前指标最新值并按降序排列，点击可显隐标的；主走势图与追赶预测图默认仅显示核心跟踪标的（其余非核心标的默认隐藏，可在各自独立的「选择显示标的」多选器中勾选展开或点「全选」，两图筛选互不影响）；日期范围复用共享图表组件底部时间轴滑块与 3M / 6M / 1Y / 全部 快捷按钮，+/− 为纵轴缩放（拉开贴近的折线并自适应加高画布，不裁切折线、不改变日期范围），悬停图表读取逐日数值。</span>
        <span>代码 513100 / 513300 / 159509 为本站深度跟踪核心标的；其余为全市场纳指 ETF 横向对比，注意 159509（纳指科技）跟踪指数与纳指 100 不同；跟踪指数不可比的纳指生物科技 ETF 已从对比池剔除；场内基金（LOF，如 161130 纳斯达克100LOF，是 159696 纳指ETF易方达的联接基金）在表中置灰标注、计入汇总仅作参考，不进入走势图且不计入 ETF 汇总统计；159696 本身为深交所上市的场内 ETF（QDII），与其余 ETF 一起正常参与对比表与走势图。</span>
      </div>`;
    paintChart();
    syncPickers();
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
    root.querySelectorAll('.etp-picker[open]').forEach((p) => {
      if (ev.target && !p.contains(ev.target)) p.open = false;
    });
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
    const rangeBtn = ev.target && ev.target.closest ? ev.target.closest('#etpChartRange button[data-etp-range]') : null;
    if (rangeBtn) {
      const m = Number(rangeBtn.getAttribute('data-etp-range'));
      if (!Number.isFinite(m)) return;
      chartBrush = null;
      chartRangeMonths = m;
      updateRangeButtons();
      paintChart();
      return;
    }
    const pickAct = ev.target && ev.target.closest ? ev.target.closest('[data-etp-pick-all], [data-etp-pick-core]') : null;
    if (pickAct) {
      const picker = pickAct.closest('.etp-picker');
      const isProject = !!(picker && picker.getAttribute('data-picker') === 'project');
      const hiddenSet = isProject ? projHidden : chartHidden;
      hiddenSet.clear();
      if (pickAct.hasAttribute('data-etp-pick-core')) {
        const items = (lastData && lastData.nasdaqEtfs && lastData.nasdaqEtfs.items) || [];
        const core = new Set(items.filter((it) => it.core && !it.lof).map((it) => it.code));
        pickerCodes().forEach((c) => { if (!core.has(c)) hiddenSet.add(c); });
      }
      if (isProject) repaintProjection();
      else paintChart();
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
    const focusSel = ev.target && ev.target.closest ? ev.target.closest('#etpProjFocus') : null;
    if (focusSel) {
      projFocusPair = focusSel.value || null;
      repaintProjection();
      return;
    }
    const inp = ev.target && ev.target.closest ? ev.target.closest('input[data-etp-pick]') : null;
    if (!inp) return;
    const code = inp.getAttribute('data-etp-pick');
    if (!code) return;
    const picker = inp.closest('.etp-picker');
    const isProject = !!(picker && picker.getAttribute('data-picker') === 'project');
    const hiddenSet = isProject ? projHidden : chartHidden;
    if (inp.checked) hiddenSet.delete(code);
    else hiddenSet.add(code);
    if (isProject) repaintProjection();
    else paintChart();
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
