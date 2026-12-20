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
  // 旧页把「未来一周」独立为页面级节点放在每日复盘之上；主题页仍由本模块内部承载。
  const externalWeekHost = $('etpWeekForecast');
  const externalWeekCard = externalWeekHost ? externalWeekHost.closest('details.etp-fold') : null;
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
  let chartFoldOpen = false;
  let weekModuleOpen = false;
  let outlookOpen = false;
  let tableBlockOpen = false;
  let weekMoreOpen = false;
  let weekChartOpen = false;
  let weekTableOpen = false;
  let projectFoldOpen = false;
  let weekChartFocus = null;
  let weekChartDate = null;
  let lastWeekCtx = null;
  let weekLcAc = null;
  const ptHoverAcMap = new WeakMap();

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

  const cleanZero = (v, eps = 1e-9) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.abs(n) < eps ? 0 : n;
  };

  function metricDeltaFmt(v, metric) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = cleanZero(v, metric && metric.kind === 'price' ? 5e-4 : 5e-3);
    const sign = n > 0 ? '+' : (n === 0 ? '+' : '');
    if (metric.kind === 'price') return `${sign}${n.toFixed(3)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'num') return `${sign}${n.toFixed(2)}${metric.unit ? ` ${metric.unit}` : ''}`;
    if (metric.kind === 'pctSigned' || metric.kind === 'pct') return `${sign}${n.toFixed(2)}pp`;
    return `${sign}${n.toFixed(2)}`;
  }

  function relValFmt(v, metric, relMode) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = cleanZero(v, 5e-3);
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

  // 中国 A 股（上交所/深交所）2024–2027 法定节假日休市表（与服务端 lib/cn-calendar.js 同步）
  const CN_HOLIDAYS = new Set([
    '2024-01-01', '2024-02-09', '2024-02-12', '2024-02-13', '2024-02-14', '2024-02-15', '2024-02-16',
    '2024-04-04', '2024-04-05', '2024-05-01', '2024-05-02', '2024-05-03', '2024-06-10',
    '2024-09-16', '2024-09-17', '2024-10-01', '2024-10-02', '2024-10-03', '2024-10-04', '2024-10-07',
    '2025-01-01', '2025-01-28', '2025-01-29', '2025-01-30', '2025-01-31', '2025-02-03', '2025-02-04',
    '2025-04-04', '2025-05-01', '2025-05-02', '2025-05-05', '2025-05-30', '2025-06-02',
    '2025-10-01', '2025-10-02', '2025-10-03', '2025-10-06', '2025-10-07', '2025-10-08',
    '2026-01-01', '2026-01-02', '2026-02-16', '2026-02-17', '2026-02-18', '2026-02-19', '2026-02-20', '2026-02-23',
    '2026-04-06', '2026-05-01', '2026-05-04', '2026-05-05', '2026-06-19', '2026-09-25',
    '2026-10-01', '2026-10-02', '2026-10-05', '2026-10-06', '2026-10-07',
    '2027-01-01', '2027-02-05', '2027-02-08', '2027-02-09', '2027-02-10', '2027-02-11', '2027-02-12',
    '2027-04-05', '2027-05-03', '2027-05-04', '2027-05-05', '2027-06-09', '2027-09-15',
    '2027-10-01', '2027-10-04', '2027-10-05', '2027-10-06', '2027-10-07',
  ]);

  function nextCnTradingDates(lastDate, count) {
    const out = [];
    const n = Math.max(0, Math.floor(Number(count) || 0));
    if (!n) return out;
    const start = Date.parse(`${lastDate}T00:00:00Z`);
    if (!Number.isFinite(start)) return out;
    let cur = start;
    let guard = 0;
    while (out.length < n && guard < n * 10 + 60) {
      guard++;
      cur += 86400000;
      const dt = new Date(cur);
      const day = dt.getUTCDay();
      if (day === 0 || day === 6) continue;
      const ymd = dt.toISOString().slice(0, 10);
      if (CN_HOLIDAYS.has(ymd)) continue;
      out.push(ymd);
    }
    return out;
  }

  function signTone(v) {
    const n = cleanZero(v, 5e-3);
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
    // 稳健收缩漂移：混合近期差分中位/EWMA 与全窗口回归斜率，并向 0 温和收缩防噪音外推
    const diffs = [];
    let ss = 0;
    let m = 0;
    for (let k = 1; k < pts.length; k++) {
      const dt = ts[k] - ts[k - 1] || 1;
      const dy = ys[k] - ys[k - 1];
      diffs.push(dy / dt);
      const resid = dy - reg.slope * dt;
      ss += (resid * resid) / dt;
      m++;
    }
    const sigma = m > 1 ? Math.sqrt(ss / (m - 1)) : 0;
    const rs = robustDiffStats(ys, 25);
    const rawDrift = diffs.length >= 10 ? 0.55 * reg.slope + 0.45 * rs.drift : reg.slope;
    const shrink = pts.length / (pts.length + 18);
    const drift = rawDrift * shrink;
    const lastVal = pts[pts.length - 1].v;
    const expectedRaw = cleanZero(logMode ? (Math.exp(drift * PROJ_HORIZON) - 1) * 100 : drift * PROJ_HORIZON, 5e-3);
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

  // 对称两两价差去趋势残差 ZigZag：直接在 r_t = x_t - (alpha + beta * t) 上识别阶段顶底，
  // 交换 (A, B) <-> (B, A) 时拐点日期 100% 不变（top <-> bottom 精确互换）
  function detectPairEvents(series, alpha, beta, sigma, isLogMode = true, aValues = null) {
    const n = series ? series.length : 0;
    if (n < 10) return [];
    const residuals = new Array(n);
    let rMin = Infinity;
    let rMax = -Infinity;
    let drSum2 = 0;
    let drCnt = 0;
    for (let i = 0; i < n; i++) {
      const x = Number(series[i].x);
      if (!Number.isFinite(x)) return [];
      const r = x - (alpha + beta * series[i].t);
      residuals[i] = r;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (i > 0) {
        const dr = r - residuals[i - 1];
        drSum2 += dr * dr;
        drCnt++;
      }
    }
    const rSpan = rMax - rMin;
    const sigmaR = sigmaROf(residuals);
    if (!Number.isFinite(sigmaR) || sigmaR < 1e-6 || rSpan < 1e-6) return [];
    const sigmaDr = drCnt > 0 ? Math.sqrt(drSum2 / drCnt) : sigmaR * 0.5;
    const floor = isLogMode ? 0.0035 : rSpan * 0.10;
    const revThresh = Math.max(1.15 * sigmaR, Math.min(1.8 * sigmaDr, 1.45 * sigmaR), floor);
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
        aVal: Array.isArray(aValues) && aValues[idx] != null ? Number(aValues[idx]) : pt.x,
        residual: residuals[idx],
        prominence,
        label,
        icon,
      };
      if (confirmIdx != null) ev.confirmIdx = confirmIdx;
      return ev;
    };

    // 对称初始化：同时跟踪最高残差与最低残差，确保正负镜像严格对称
    let dir = 0;
    let hiIdx = 0;
    let hiVal = residuals[0];
    let loIdx = 0;
    let loVal = residuals[0];
    let extIdx = 0;
    let extVal = residuals[0];
    let lastConfIdx = 0;
    let lastConfVal = residuals[0];
    const rawPivots = [];

    for (let i = 1; i < n; i++) {
      const rv = residuals[i];
      if (dir === 0) {
        if (rv > hiVal) { hiVal = rv; hiIdx = i; }
        if (rv < loVal) { loVal = rv; loIdx = i; }
        const upMove = rv - loVal;
        const dnMove = hiVal - rv;
        if (upMove >= revThresh && upMove >= dnMove && i - loIdx >= 1) {
          rawPivots.push({ idx: loIdx, kind: 'bottom', val: loVal, confirmIdx: i });
          lastConfIdx = loIdx;
          lastConfVal = loVal;
          dir = 1;
          extIdx = i;
          extVal = rv;
        } else if (dnMove >= revThresh && dnMove > upMove && i - hiIdx >= 1) {
          rawPivots.push({ idx: hiIdx, kind: 'top', val: hiVal, confirmIdx: i });
          lastConfIdx = hiIdx;
          lastConfVal = hiVal;
          dir = -1;
          extIdx = i;
          extVal = rv;
        }
      } else if (dir === 1) {
        if (rv > extVal) {
          extVal = rv;
          extIdx = i;
        } else if (extVal - rv >= revThresh && extIdx - lastConfIdx >= minBars) {
          const prom = Math.abs(extVal - lastConfVal) / sigmaR;
          if (prom >= 1.2) rawPivots.push({ idx: extIdx, kind: 'top', val: extVal, prominence: prom, confirmIdx: i });
          lastConfIdx = extIdx;
          lastConfVal = extVal;
          dir = -1;
          extIdx = i;
          extVal = rv;
        }
      } else if (dir === -1) {
        if (rv < extVal) {
          extVal = rv;
          extIdx = i;
        } else if (rv - extVal >= revThresh && extIdx - lastConfIdx >= minBars) {
          const prom = Math.abs(extVal - lastConfVal) / sigmaR;
          if (prom >= 1.2) rawPivots.push({ idx: extIdx, kind: 'bottom', val: extVal, prominence: prom, confirmIdx: i });
          lastConfIdx = extIdx;
          lastConfVal = extVal;
          dir = 1;
          extIdx = i;
          extVal = rv;
        }
      }
    }

    const pivots = [];
    for (let k = 0; k < rawPivots.length; k++) {
      const p = rawPivots[k];
      let prom = p.prominence;
      if (prom == null) {
        const refVal = k + 1 < rawPivots.length ? rawPivots[k + 1].val : extVal;
        prom = Math.abs(refVal - p.val) / sigmaR;
      }
      if (prom >= 1.2) pivots.push(makeEvent(p.kind, p.idx, prom, p.confirmIdx));
    }

    const rawEvents = pivots.slice();
    const deadband = Math.max(0.35 * sigmaR, isLogMode ? 0.0015 : rSpan * 0.02);
    const minExcursion = 0.8 * sigmaR;
    let sign = 0;
    let holdBars = 0;
    let maxExc = 0;
    for (let i = 0; i < n; i++) {
      const x = series[i].x;
      if (sign === 0) {
        if (Math.abs(x) > deadband) {
          sign = x > 0 ? 1 : -1;
          holdBars = 1;
          maxExc = Math.abs(x);
        }
      } else if (x * sign > deadband) {
        holdBars++;
        if (Math.abs(x) > maxExc) maxExc = Math.abs(x);
      } else if (x * sign <= 0) {
        if (holdBars >= 2 && maxExc >= minExcursion) {
          const bestIdx = i > 0 && Math.abs(series[i - 1].x) < Math.abs(x) ? i - 1 : i;
          rawEvents.push(makeEvent('cross', bestIdx, maxExc / sigmaR, i));
        }
        if (Math.abs(x) > deadband) {
          sign = x > 0 ? 1 : -1;
          holdBars = 1;
          maxExc = Math.abs(x);
        } else {
          sign = 0;
          holdBars = 0;
          maxExc = 0;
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

  // 稳健统计：指数加权漂移（半衰期 hl 日，近期权重更高）+ MAD 稳健波动（抗单日异常跳空）
  function robustDiffStats(xs, hl = 20) {
    const d = [];
    for (let i = 1; i < xs.length; i++) if (Number.isFinite(xs[i]) && Number.isFinite(xs[i - 1])) d.push(xs[i] - xs[i - 1]);
    if (d.length < 3) return { drift: 0, sigma: 0, n: d.length };
    const lam = Math.pow(0.5, 1 / hl);
    let w = 1, sw = 0, swx = 0;
    for (let i = d.length - 1; i >= 0; i--) { sw += w; swx += w * d[i]; w *= lam; }
    const drift = swx / sw;
    const sorted = d.slice().sort((a, b) => a - b);
    const med = sorted[sorted.length >> 1];
    const dev = d.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    let sigma = 1.4826 * dev[dev.length >> 1];
    if (!(sigma > 1e-12)) {
      const mean = d.reduce((s, v) => s + v, 0) / d.length;
      sigma = Math.sqrt(d.reduce((s, v) => s + (v - mean) ** 2, 0) / Math.max(1, d.length - 1));
    }
    return { drift, sigma, n: d.length };
  }

  function hash32(str) {
    let h = 2166136261 >>> 0;
    const s = String(str || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h || 1;
  }

  // 确定性正态随机数（基于配对代码与截止日哈希，不依赖浮点 xLast 尾差，交换 A/B 结果一致）
  function seededNormal(seed) {
    let a = (seed >>> 0) || 1;
    const rand = () => {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    return () => {
      if (spare != null) { const v = spare; spare = null; return v; }
      const u1 = Math.max(1e-12, rand());
      const u2 = rand();
      const mag = Math.sqrt(-2 * Math.log(u1));
      const ang = 2 * Math.PI * u2;
      spare = mag * Math.sin(ang);
      return mag * Math.cos(ang);
    };
  }

  function medianOfArr(arr) {
    if (!arr || !arr.length) return 0;
    const s = arr.slice().sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 ? s[mid] : 0.5 * (s[mid - 1] + s[mid]);
  }

  // 800 对偶路径（400 对 ±z）+ Rao-Blackwellized Brownian Bridge 步内连续触及修正首达分布
  function simulateFirstPassageBB({ x0, cEff, phiEff, sigmaEps, deadband, maxH, seed, flipSign = 1, halfPaths = 400 }) {
    const rng = seededNormal(seed);
    const initSign = x0 > 0 ? 1 : -1;
    const varEps = Math.max(1e-12, sigmaEps * sigmaEps);
    const survSum = new Array(maxH).fill(0);
    const totalPaths = halfPaths * 2;
    for (let p = 0; p < halfPaths; p++) {
      let xPos = x0;
      let xNeg = x0;
      let sPos = 1;
      let sNeg = 1;
      for (let h = 0; h < maxH; h++) {
        const z = rng() * flipSign;
        const nextPos = cEff + phiEff * xPos + sigmaEps * z;
        const nextNeg = cEff + phiEff * xNeg - sigmaEps * z;
        if (sPos > 0) {
          if (nextPos * initSign <= 0 || Math.abs(nextPos) <= deadband * 0.45) sPos = 0;
          else sPos *= (1 - Math.min(1, Math.max(0, Math.exp((-2 * Math.abs(xPos * nextPos)) / varEps))));
        }
        if (sNeg > 0) {
          if (nextNeg * initSign <= 0 || Math.abs(nextNeg) <= deadband * 0.45) sNeg = 0;
          else sNeg *= (1 - Math.min(1, Math.max(0, Math.exp((-2 * Math.abs(xNeg * nextNeg)) / varEps))));
        }
        xPos = nextPos;
        xNeg = nextNeg;
        survSum[h] += sPos + sNeg;
      }
    }
    const cum = survSum.map((sv) => Math.max(0, Math.min(0.995, 1 - sv / totalPaths)));
    const daily = cum.map((c, idx) => Math.max(0, idx === 0 ? c : c - cum[idx - 1]));
    let median = null;
    for (let h = 0; h < maxH; h++) {
      if (cum[h] >= 0.5) { median = h + 1; break; }
    }
    return { cum, daily, probBy: (H) => cum[Math.max(0, Math.min(maxH - 1, H - 1))], median };
  }

  function predictPairTrajectory(series, latestRelA, latestRelB, horizon = PROJ_HORIZON, isLogMode = true, relMode = true, pairOpts = {}) {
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
    const tail = [];
    for (let i = start; i < n; i++) tail.push(series[i].x);
    const m = tail.length;
    const k = m - 1;
    const meanTail = tail.reduce((s, v) => s + v, 0) / m;
    const varTail = tail.reduce((s, v) => s + (v - meanTail) * (v - meanTail), 0) / Math.max(1, k);
    if (!Number.isFinite(varTail) || varTail < 1e-12) {
      return empty('flat', '价差波动过小，暂不预测');
    }

    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    const diffs = [];
    for (let i = 1; i < m; i++) {
      const x0 = tail[i - 1];
      const x1 = tail[i];
      sx += x0;
      sy += x1;
      sxx += x0 * x0;
      sxy += x0 * x1;
      diffs.push(x1 - x0);
    }
    const denom = k * sxx - sx * sx;
    const phiOls = Math.abs(denom) > 1e-14 ? (k * sxy - sx * sy) / denom : 0.9;
    // Kendall 小样本偏差修正 + 按同指数/跨指数经验贝叶斯先验收缩
    const phiKendall = Math.max(-0.4, Math.min(0.996, (m * phiOls + 1) / Math.max(2, m - 3)));
    const sameBenchmark = pairOpts.sameBenchmark !== false;
    const phiPrior = sameBenchmark ? 0.90 : 0.965;
    const shrinkW = (sameBenchmark ? 14 : 10) / (m + (sameBenchmark ? 14 : 10));
    const phi = Math.max(-0.4, Math.min(0.995, (1 - shrinkW) * phiKendall + shrinkW * phiPrior));

    const cEst = (sy - phi * sx) / k;
    const resids = [];
    for (let i = 1; i < m; i++) resids.push(tail[i] - (cEst + phi * tail[i - 1]));
    const madEps = medianOfArr(resids.map((e) => Math.abs(e))) * 1.4826;
    const rmseEps = Math.sqrt(resids.reduce((s, e) => s + e * e, 0) / Math.max(1, k - 2));
    const sigmaEps = Math.max(1e-6, madEps > 0 ? 0.65 * madEps + 0.35 * rmseEps : rmseEps);

    const xLast = tail[m - 1];
    const lastDate = series[n - 1].date;
    const deadband = Math.max(0.28 * sigmaEps, isLogMode ? 0.0012 : Math.sqrt(varTail) * 0.06);
    const curSpread = latestRelA - latestRelB;
    let yScale = relMode ? 100 : 1;
    if (Math.abs(xLast) > 1e-6 && Number.isFinite(curSpread)) {
      const dyn = curSpread / xLast;
      if (Number.isFinite(dyn) && dyn > 1e-6) yScale = dyn;
    }
    const midBase = (latestRelA + latestRelB) / 2;

    if (Math.abs(xLast) <= deadband) {
      const etaDays = 1;
      const etaDates = nextCnTradingDates(lastDate, 1);
      const spreadView = relMode && isLogMode ? (Math.exp(xLast) - 1) * 100 : xLast * yScale;
      const pathA = [];
      const pathB = [];
      for (let h = 1; h <= horizon; h++) {
        const half = (spreadView * Math.pow(0.25, h - 1)) / 2;
        pathA.push({ step: h, y: midBase + half, sd: Math.abs(half) * 0.5 + 1e-6 });
        pathB.push({ step: h, y: midBase - half, sd: Math.abs(half) * 0.5 + 1e-6 });
      }
      return {
        status: 'ok',
        model: 'ou_calibrated',
        label: '当前已接近相遇，预计 1 个交易日内收敛（20日概率 99%）',
        etaDays,
        etaDate: etaDates[0] || null,
        prob20: 0.99,
        prob60: 0.99,
        crossProbCum: new Array(60).fill(0.99),
        crossProbDaily: new Array(60).fill(0).map((_, idx) => (idx === 0 ? 0.99 : 0)),
        halfLife: 1,
        pathA,
        pathB,
        midBase,
        yScale,
        xLast,
        mu: 0,
        phi: Math.round(phi * 1000) / 1000,
      };
    }

    // 修复 phi <= 0.05 快均值回归误判发散：-0.40 <= phi < 0.985 均走均值回归，仅 phi >= 0.985 走漂移随机游走
    const isMeanRev = phi < 0.985;
    const medX = medianOfArr(tail);
    const sdX = Math.sqrt(varTail);
    const rawMu = isMeanRev ? cEst / (1 - phi) : medX;
    const mu = isMeanRev ? Math.max(medX - 2.5 * sdX, Math.min(medX + 2.5 * sdX, 0.75 * rawMu + 0.25 * medX)) : null;
    const rwDrift = Math.max(-0.2 * sigmaEps, Math.min(0.2 * sigmaEps, 0.25 * (diffs.reduce((s, d) => s + d, 0) / Math.max(1, diffs.length))));
    const cEff = isMeanRev ? mu * (1 - phi) : rwDrift;
    const phiEff = isMeanRev ? phi : 1;
    const halfLife = !isMeanRev
      ? null
      : (Math.abs(phi) <= 0.02 ? 0.5 : Math.round((Math.LN2 / -Math.log(Math.abs(phi))) * 10) / 10);

    const codeA = String(pairOpts.codeA || 'A');
    const codeB = String(pairOpts.codeB || 'B');
    const sortedPair = [codeA, codeB].sort();
    const flipSign = codeA > codeB ? -1 : 1;
    const seed = hash32(`${sortedPair[0]}|${sortedPair[1]}|${lastDate}|${m}|${pairOpts.metricKey || 'price'}`);

    const sim = simulateFirstPassageBB({
      x0: xLast,
      cEff,
      phiEff,
      sigmaEps,
      deadband,
      maxH: 60,
      seed,
      flipSign,
    });
    const prob20 = sim.probBy(20);
    const prob60 = sim.probBy(60);
    const etaDays = sim.median;
    let etaDate = null;
    if (etaDays != null && etaDays > 0 && etaDays <= 250) {
      const etaDates = nextCnTradingDates(lastDate, etaDays);
      etaDate = etaDates.length ? etaDates[etaDates.length - 1] : null;
    }

    const pathA = [];
    const pathB = [];
    for (let h = 1; h <= horizon; h++) {
      let meanH;
      let sdH;
      if (isMeanRev) {
        const phiH = Math.pow(phi, h);
        meanH = mu + (xLast - mu) * phiH;
        const varH = Math.abs(1 - phi * phi) > 1e-8
          ? (sigmaEps * sigmaEps) * (1 - phiH * phiH) / (1 - phi * phi)
          : (sigmaEps * sigmaEps) * h;
        sdH = Math.sqrt(Math.max(varH, 1e-12));
      } else {
        meanH = xLast + rwDrift * h;
        sdH = sigmaEps * Math.sqrt(h);
      }
      const half = (meanH * yScale) / 2;
      pathA.push({ step: h, y: midBase + half, sd: sdH * yScale });
      pathB.push({ step: h, y: midBase - half, sd: sdH * yScale });
    }

    const p20Pct = Math.round(prob20 * 100);
    const p60Pct = Math.round(prob60 * 100);
    const label = etaDays != null && etaDays <= 60
      ? `${isMeanRev ? '预计' : '漂移型 · 预计'} ${etaDays} 个交易日后相遇（20日概率 ${p20Pct}%）`
      : `价差收敛较慢（20日相遇概率 ${p20Pct}%，60日 ${p60Pct}%）`;

    return {
      status: 'ok',
      model: isMeanRev ? 'ou_calibrated' : 'trend_rw',
      label,
      etaDays,
      etaDate,
      prob20,
      prob60,
      crossProbCum: sim.cum,
      crossProbDaily: sim.daily,
      halfLife,
      pathA,
      pathB,
      midBase,
      yScale,
      xLast,
      mu,
      phi: Math.round(phi * 1000) / 1000,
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
    const sigmaOls = m > 1 ? Math.sqrt(ss / (m - 1)) : 0;
    const rsPair = robustDiffStats(xs);
    const rawDriftBlend = rsPair.n >= 10 ? 0.55 * rsPair.drift + 0.45 * reg.slope : reg.slope;
    const driftBlend = rawDriftBlend * (pts.length / (pts.length + 16));
    const sigma = rsPair.sigma > 1e-12 ? rsPair.sigma : sigmaOls;
    const leader = xLast >= 0 ? a : b;
    const trailing = xLast >= 0 ? b : a;
    const gapMag = Math.abs(xLast);
    const gapPct = logMode ? Math.abs(Math.exp(xLast) - 1) * 100 : null;
    const gapText = gapMag <= 1e-9
      ? '当前持平'
      : `${leader.name} 领先 ${logMode ? `${gapPct.toFixed(2)}%` : metricAbsFmt(gapMag, metric)}`;

    const useRel = relMode != null ? !!relMode : (metric.kind === 'price' || metric.kind === 'num');
    const aValues = useRel
      ? pts.map((p) => (p.va / baseA - 1) * 100)
      : pts.map((p) => p.va - baseA);
    const series = pts.map((p, idx) => ({ date: p.date, t: p.t, x: xs[idx], idx }));
    const events = detectPairEvents(series, reg.intercept, beta, sigma, logMode, aValues);
    const lastPt = pts[pts.length - 1];
    const latestRelA = useRel ? (lastPt.va / baseA - 1) * 100 : lastPt.va - baseA;
    const latestRelB = useRel ? (lastPt.vb / baseB - 1) * 100 : lastPt.vb - baseB;

    const peersItems = (lastData && lastData.nasdaqEtfs && lastData.nasdaqEtfs.items) || [];
    const metaA = peersItems.find((it) => it.code === a.code);
    const metaB = peersItems.find((it) => it.code === b.code);
    const sameBenchmark = metaA && metaB ? String(metaA.benchmark || '') === String(metaB.benchmark || '') : true;

    const prediction = predictPairTrajectory(series, latestRelA, latestRelB, PROJ_HORIZON, logMode, useRel, {
      codeA: a.code,
      codeB: b.code,
      sameBenchmark,
      metricKey: metric.key,
    });

    // 单一事实来源：追平估算、20日再相遇概率与下一次相遇预测统一读取同一分层收缩 AR(1)/OU + Brownian Bridge 首达分布
    let prob = 0;
    let catchDays = null;
    let catchText = '';
    const speed = xLast > 0 ? -driftBlend : driftBlend;
    if (gapMag <= 1e-9) {
      prob = 1;
      catchDays = 0;
      catchText = `${a.name} 与 ${b.name} 当前已相遇`;
    } else if (prediction && prediction.status === 'ok' && Number.isFinite(prediction.prob20)) {
      prob = prediction.prob20;
      if (prediction.etaDays != null && prediction.etaDays > 0) {
        catchDays = prediction.etaDays;
        catchText = `${trailing.name} 追平 ${leader.name}：中位约 ${prediction.etaDays} 个交易日${prediction.etaDays > 45 ? '（收敛较慢）' : ''}`;
      } else if (prob >= 0.20) {
        catchDays = null;
        catchText = `${trailing.name} 追平 ${leader.name}：中位 >60 日（20日相遇 ${Math.round(prob * 100)}%）`;
      } else {
        catchDays = null;
        catchText = `${trailing.name} 追平 ${leader.name}：价差收敛较弱（20日相遇 ${Math.round(prob * 100)}%）`;
      }
    } else {
      // 样本 < 30 日极短区间回退布朗首达闭式
      const closingFallback = gapMag > 1e-9 && speed > 1e-9;
      if (sigma < 1e-9) {
        prob = closingFallback && (gapMag / speed) <= PROJ_HORIZON ? 1 : 0;
      } else {
        const muB = xLast > 0 ? driftBlend : -driftBlend;
        const sd = sigma * Math.sqrt(PROJ_HORIZON);
        const z1 = (-muB * PROJ_HORIZON - gapMag) / sd;
        const z2 = (muB * PROJ_HORIZON - gapMag) / sd;
        const expo = Math.max(-700, Math.min(700, (-2 * muB * gapMag) / (sigma * sigma)));
        prob = Math.max(0, Math.min(1, normCdf(z1) + Math.exp(expo) * normCdf(z2)));
      }
      if (closingFallback) {
        const days = Math.max(1, Math.ceil(gapMag / speed));
        catchDays = days;
        catchText = `${trailing.name} 追平 ${leader.name}：短窗估算约 ${days} 个交易日${days > 250 ? '（较远）' : ''}`;
      } else {
        catchText = `${trailing.name} 追平 ${leader.name}：样本 <30 日，暂未见收敛`;
      }
    }
    const closing = catchDays != null && catchDays <= 60;

    // 相对强弱趋势方向同样以预测末端均值变化 (mean_20 - xLast) 为准，避免 OU 回归与漂移外推打架
    const predDelta20 = (prediction && prediction.status === 'ok' && prediction.pathA && prediction.pathA.length >= PROJ_HORIZON && prediction.yScale > 0)
      ? ((prediction.pathA[PROJ_HORIZON - 1].y - prediction.pathB[PROJ_HORIZON - 1].y) / prediction.yScale) - xLast
      : driftBlend * PROJ_HORIZON;
    let relDir = 'flat';
    const relExpRaw = cleanZero(logMode ? (Math.exp(predDelta20) - 1) * 100 : predDelta20, 5e-3);
    if (sigma > 1e-9) {
      const z = Math.abs(predDelta20) / (sigma * Math.sqrt(PROJ_HORIZON));
      if (z >= 0.22 && Math.abs(relExpRaw) >= (logMode ? 0.15 : 0.005)) relDir = predDelta20 > 0 ? 'a' : 'b';
    } else if (Math.abs(predDelta20) > 1e-12) {
      relDir = predDelta20 > 0 ? 'a' : 'b';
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

    return {
      a,
      b,
      pairKey: `${a.code}|${b.code}`,
      sameBenchmark,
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

  const PROJ_X_MIN_POINTS = 12;

  function renderProjectionChart(container, seriesList, opts = {}) {
    if (!container) return null;
    const dates = Array.isArray(opts.dates) ? opts.dates.map(String) : [];
    if (dates.length < 2 || !Array.isArray(seriesList) || !seriesList.length) return null;
    const total = dates.length;
    const CZ = window.ChartZoom;
    const zoomState = CZ ? CZ.state(container) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ) CZ.ensureBase(container, `proj:${total}:${dates[0]}:${dates[total - 1]}`);
    const xView = CZ
      ? CZ.view(total, zoomState, PROJ_X_MIN_POINTS)
      : { vs: 0, ve: total - 1, span: total, zoom: 1 };
    const vs = xView.vs;
    const ve = xView.ve;
    const viewDates = dates.slice(vs, ve + 1);
    if (container._projListeners) container._projListeners.abort();
    const ac = new AbortController();
    container._projListeners = ac;
    const xZoom = Math.max(1, Number(xView.zoom) || 1);
    const showEndLabels = ve >= total - 1;
    const W = Math.max(280, Math.round(opts.W || container.clientWidth || 960));
    const compact = W < 560;
    const baseH = opts.H || (compact ? 280 : 330);
    const L = 54;
    const T = 16;
    const B = 28;
    const yZoom = CZ
      ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(zoomState.yZoom) || 1))
      : Math.max(1, Number(opts.yZoom) || 1);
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

    const toolbarHtml = CZ
      ? CZ.toolbar({
          toolsClass: 'etp-proj-tools',
          hintClass: 'etp-proj-hint',
          labelClass: 'etp-proj-zoom-label',
          groupClass: 'etp-proj-zoom',
          btnClass: 'etp-proj-zoom-btn',
          resetClass: 'etp-proj-zoom-btn etp-proj-zoom-reset',
          xValClass: 'etp-proj-zoom-val',
          yValClass: 'ui-zoom-val cz-zoom-val etp-proj-zoom-val',
          xExtraAttr: 'data-etp-proj-xzoom',
          yExtraAttr: 'data-etp-proj-zoom',
          hint: '滚轮/捏合缩放横轴 · 拖动平移',
        })
      : '';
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
    if (CZ) {
      CZ.bind(container, {
        svgSelector: 'svg.etp-proj-svg',
        hitSelector: '.etp-proj-hit',
        getTotal: () => dates.length,
        minPoints: PROJ_X_MIN_POINTS,
        onChange: () => { renderProjectionChart(container, seriesList, opts); },
      });
    }
    return { W, H, L, R, zoom: yZoom, xZoom, startIdx: vs, endIdx: ve };
  }

  function hideProjection() {
    if (projRaf) {
      cancelAnimationFrame(projRaf);
      projRaf = 0;
    }
    projPending = null;
    projInput = null;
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
          color: isBottom ? 'var(--etp-up)' : 'var(--etp-down)',
          text: `${ev.icon} ${ev.label}（${gapTxt}${trendShort}）`,
          tip: `${ev.date} ${ev.icon} ${ev.label}（历史确认拐点） · ${pair.a.name}(${pair.a.code}) ↔ ${pair.b.name}(${pair.b.code}) · 相对价差 ${gapTxt} · 显著度 ${promTxt} · 后续 ${pair.postTrendShort}`,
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
          color: 'var(--etp-muted)',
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
          color: isCross ? 'var(--etp-muted)' : (isBottom ? 'var(--etp-up)' : 'var(--etp-down)'),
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
    const peersAllItems = (lastData && lastData.nasdaqEtfs && Array.isArray(lastData.nasdaqEtfs.items))
      ? lastData.nasdaqEtfs.items.filter((it) => !it.lof)
      : [];
    const checkedItems = peersAllItems.filter((it) => !projHidden.has(String(it.code)));
    if (checkedItems.length < 2 || !dates || eIdx - sIdx < 4) {
      wrap.hidden = true;
      return;
    }
    if (selected.length < 2) {
      wrap.hidden = false;
      body.innerHTML = '<div class="etp-chart-empty">所选标的有效历史序列不足 2 只（部分标的历史缺失已降级），下方未来一周预测区仍保留可用标的推算。</div>';
      trendsEl.innerHTML = '';
      pairsEl.innerHTML = '<div class="etp-project-empty">有效历史序列不足 2 只，暂无法计算两两追赶配对。</div>';
      if (forecastEl) forecastEl.innerHTML = '';
      paintWeekForecast(checkedItems, null, []);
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
    const futureDates = nextCnTradingDates(dates[eIdx], PROJ_HORIZON);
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
          color: 'var(--etp-muted)',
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
    };
    renderProjectionChart(body, chartSeries, projOpts);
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
    paintWeekForecast(checkedItems, activePair, shownPairs);
  }

  const WEEK_CORE_CODES = ['513100', '513300', '159509'];
  const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function weekdayLabelOf(ymd) {
    const dt = Date.parse(`${ymd}T00:00:00Z`);
    if (!Number.isFinite(dt)) return '';
    return WEEKDAY_CN[new Date(dt).getUTCDay()] || '';
  }

  function clientFallbackSeries(code, meta, hist, weekDates, baseDate) {
    const rec = hist && hist.byCode && hist.byCode[code];
    const dArr = (hist && Array.isArray(hist.dates)) ? hist.dates : [];
    const cArr = rec && Array.isArray(rec.c) ? rec.c : [];
    const oArr = rec && Array.isArray(rec.o) ? rec.o : [];
    const hArr = rec && Array.isArray(rec.h) ? rec.h : [];
    const lArr = rec && Array.isArray(rec.l) ? rec.l : [];
    const clean = [];
    for (let i = 0; i < dArr.length && i < cArr.length; i++) {
      const c = Number(cArr[i]);
      if (!dArr[i] || !Number.isFinite(c) || c <= 0) continue;
      const o = Number(oArr[i]);
      const h = Number(hArr[i]);
      const l = Number(lArr[i]);
      clean.push({
        d: dArr[i],
        o: Number.isFinite(o) && o > 0 ? o : c,
        h: Number.isFinite(h) && h > 0 ? Math.max(h, c) : c,
        l: Number.isFinite(l) && l > 0 ? Math.min(l, c) : c,
        c,
      });
    }
    const name = (meta && meta.name) || (code === '513100' ? '纳指ETF国泰' : code === '513300' ? '纳斯达克ETF华夏' : code === '159509' ? '纳指科技ETF景顺' : code);
    if (clean.length < 5) {
      const spot = meta && Number.isFinite(Number(meta.price)) && Number(meta.price) > 0 ? Math.round(Number(meta.price) * 1000) / 1000 : null;
      return {
        code,
        name,
        core: WEEK_CORE_CODES.includes(code) || !!(meta && meta.core),
        unit: 'CNY',
        status: 'insufficient',
        statusReason: '历史有效收盘不足 5 日',
        sampleN: clean.length,
        anchor: { date: clean.length ? clean[clean.length - 1].d : baseDate, price: clean.length ? Math.round(clean[clean.length - 1].c * 1000) / 1000 : spot },
        points: weekDates.map((d) => ({
          date: d, price: null, q10: null, q50: null, q90: null, low: null, high: null, chgLowPct: null, chgHighPct: null, chgPct: null, cumChgPct: null, upProb: null, status: 'insufficient',
        })),
        weekEnd: { upProb: null, q10: null, q50: null, q90: null, chgLowPct: null, chgHighPct: null, cumChgLowPct: null, cumChgHighPct: null, cumChgPct: null },
      };
    }
    // 客户端同源 GK + EWMA(0.94) + 经验残差分位兜底
    const n = clean.length;
    const ret = [0];
    let s2 = 0.00018;
    const gkC = 2 * Math.LN2 - 1;
    for (let i = 1; i < n; i++) {
      const r = Math.log(clean[i].c / clean[i - 1].c);
      ret.push(r);
      const u = Math.log(clean[i].o / clean[i - 1].c);
      const hl = Math.log(Math.max(clean[i].h, clean[i].l) / Math.max(1e-8, clean[i].l));
      const co = Math.log(clean[i].c / clean[i].o);
      const v = Math.max(u * u + 0.5 * hl * hl - gkC * co * co, 0.3 * r * r, 1e-8);
      s2 = i === 1 ? v : (0.94 * s2 + 0.06 * Math.min(v, s2 * 9));
    }
    const sig = Math.max(0.003, Math.min(0.10, Math.sqrt(s2)));
    const tailRet = ret.slice(-Math.min(60, n - 1));
    const mu = Math.max(-0.15 * sig, Math.min(0.15 * sig, 0.20 * (tailRet.reduce((s, v) => s + v, 0) / Math.max(1, tailRet.length))));
    const anchorC = clean[n - 1].c;
    const anchorP = Math.round(anchorC * 1000) / 1000;
    const st = n >= 60 ? 'ok' : 'degraded';
    const pts = [];
    let prevRef = anchorP;
    for (let h = 1; h <= 5; h++) {
      const sc = sig * Math.sqrt(h);
      const center = h * mu;
      const q10 = Math.round(anchorC * Math.exp(center - 1.2816 * sc) * 1000) / 1000;
      const q50 = Math.round(anchorC * Math.exp(center) * 1000) / 1000;
      const q90 = Math.round(anchorC * Math.exp(center + 1.2816 * sc) * 1000) / 1000;
      const chgLowPct = Math.round(((q10 / prevRef) - 1) * 10000) / 100;
      const chgHighPct = Math.round(((q90 / prevRef) - 1) * 10000) / 100;
      const chgPct = Math.round(((q50 / prevRef) - 1) * 10000) / 100;
      const cumChgPct = Math.round(((q50 / anchorP) - 1) * 10000) / 100;
      const thresh = (Math.log(prevRef / anchorC) - center) / Math.max(1e-6, sc);
      const upProb = Math.round(Math.max(0.05, Math.min(0.95, 1 - normCdf(thresh))) * 1000) / 1000;
      pts.push({
        date: weekDates[h - 1], price: q50, q10, q50, q90, low: q10, high: q90, chgLowPct, chgHighPct, chgPct, cumChgPct, upProb, status: st,
      });
      prevRef = q50;
    }
    const last = pts[pts.length - 1];
    return {
      code,
      name,
      core: WEEK_CORE_CODES.includes(code) || !!(meta && meta.core),
      unit: 'CNY',
      status: st,
      statusReason: st === 'degraded' ? '前端历史窗口回退校准' : '',
      sampleN: n,
      anchor: { date: clean[n - 1].d, price: anchorP },
      points: pts,
      weekEnd: {
        upProb: Math.round(Math.max(0.05, Math.min(0.95, 1 - normCdf((-5 * mu) / (sig * Math.sqrt(5))))) * 1000) / 1000,
        q10: last.q10,
        q50: last.q50,
        q90: last.q90,
        chgLowPct: last.chgLowPct,
        chgHighPct: last.chgHighPct,
        cumChgLowPct: Math.round(((last.q10 / anchorP) - 1) * 10000) / 100,
        cumChgHighPct: Math.round(((last.q90 / anchorP) - 1) * 10000) / 100,
        cumChgPct: Math.round(((last.q50 / anchorP) - 1) * 10000) / 100,
      },
    };
  }

  function resolveWeekForecast(peers, checkedItems, activePair) {
    const hist = peers && peers.hist;
    const proj = peers && peers.projection;
    const srvWf = proj && proj.weekForecast;
    const items = (peers && Array.isArray(peers.items)) ? peers.items : [];
    const metaByCode = new Map(items.map((it) => [String(it.code), it]));

    let baseDate = (srvWf && srvWf.baseDate)
      || (hist && Array.isArray(hist.dates) && hist.dates.length ? hist.dates[hist.dates.length - 1] : null)
      || new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
    const weekDates = (srvWf && Array.isArray(srvWf.dates) && srvWf.dates.length === 5)
      ? srvWf.dates.slice()
      : nextCnTradingDates(baseDate, 5);

    const srvSeriesMap = new Map(
      (srvWf && Array.isArray(srvWf.series) ? srvWf.series : []).map((s) => [String(s.code), s])
    );

    // 需要确保所有核心 3 只 + 当前勾选标的都有完整 5 日契约；若前端运行态 hist 被置空/抹除，实时识别降级为 insufficient
    const needCodes = [];
    WEEK_CORE_CODES.forEach((c) => { if (!needCodes.includes(c)) needCodes.push(c); });
    (checkedItems || []).forEach((it) => { if (it && !needCodes.includes(String(it.code))) needCodes.push(String(it.code)); });

    const outSeries = new Map();
    for (const code of needCodes) {
      const meta = metaByCode.get(code);
      // 检查当前 peers.hist 中该标的是否被显式置为 null 或 <5 个有效收盘点
      let histBroken = false;
      if (hist && hist.byCode) {
        const hRec = hist.byCode[code];
        if (!hRec || !Array.isArray(hRec.c)) {
          histBroken = true;
        } else {
          let validC = 0;
          for (let i = 0; i < hRec.c.length; i++) {
            if (hRec.c[i] != null && Number.isFinite(Number(hRec.c[i])) && Number(hRec.c[i]) > 0) validC++;
          }
          if (validC < 5) histBroken = true;
        }
      } else if (!hist) {
        histBroken = true;
      }

      if (histBroken) {
        outSeries.set(code, clientFallbackSeries(code, meta, null, weekDates, baseDate));
      } else if (srvSeriesMap.has(code)) {
        outSeries.set(code, srvSeriesMap.get(code));
      } else {
        outSeries.set(code, clientFallbackSeries(code, meta, hist, weekDates, baseDate));
      }
    }

    // 解析聚焦配对的 5 日交叉概率序列与今日顶底/交叉条件概率
    let focusWeekPair = null;
    let focusSrvPair = null;
    if (activePair) {
      const pk1 = `${activePair.a.code}|${activePair.b.code}`;
      const pk2 = `${activePair.b.code}|${activePair.a.code}`;
      if (srvWf && Array.isArray(srvWf.pairs)) {
        focusWeekPair = srvWf.pairs.find((p) => p.pairKey === pk1 || p.pairKey === pk2) || null;
      }
      if (proj && Array.isArray(proj.pairs)) {
        focusSrvPair = proj.pairs.find((p) => p.pairKey === pk1 || p.pairKey === pk2) || null;
      }
      // 若服务端未预置该非核心对或历史被前端动态裁剪，则直接从当前 activePair.prediction 同源构造 5 日交叉概率
      const sA = outSeries.get(activePair.a.code);
      const sB = outSeries.get(activePair.b.code);
      const pairBroken = (sA && sA.status === 'insufficient') || (sB && sB.status === 'insufficient');
      if (pairBroken) {
        focusWeekPair = {
          pairKey: pk1,
          status: 'insufficient',
          points: weekDates.map((d) => ({ date: d, crossProbDaily: null, crossProbCum: null, aOutperformProb: null })),
          weekEnd: { crossProb5: null, crossProb20: null, etaMedian: null, aOutperformProb: null },
        };
      } else if (!focusWeekPair && activePair.prediction) {
        const pred = activePair.prediction;
        const cumArr = Array.isArray(pred.crossProbCum) ? pred.crossProbCum : [];
        const dayArr = Array.isArray(pred.crossProbDaily) ? pred.crossProbDaily : [];
        focusWeekPair = {
          pairKey: pk1,
          status: pred.status || 'ok',
          points: weekDates.map((d, idx) => ({
            date: d,
            crossProbDaily: dayArr[idx] != null ? dayArr[idx] : null,
            crossProbCum: cumArr[idx] != null ? cumArr[idx] : null,
            aOutperformProb: 0.5,
          })),
          weekEnd: {
            crossProb5: cumArr[4] != null ? cumArr[4] : null,
            crossProb20: pred.prob20 != null ? pred.prob20 : null,
            etaMedian: pred.etaDays != null ? pred.etaDays : null,
            aOutperformProb: 0.5,
          },
        };
      }
    }

    return {
      baseDate,
      dates: weekDates,
      seriesMap: outSeries,
      history: (srvWf && srvWf.history) || null,
      hist: hist || null,
      backtest: (proj && proj.backtest) || null,
      dataQuality: (proj && proj.dataQuality) || { ohlc: false, realPremium: false, calendar: 'cn_exchange' },
      focusWeekPair,
      focusSrvPair,
      disclaimer: (srvWf && srvWf.disclaimer) || '预测为样本外校准概率区间（q10–q90 为 80% 预测区间，q50 为中位点位），非确定性目标价，不构成任何投资建议。',
    };
  }

  function fmtProbPct(p, digits = 0) {
    if (p == null || !Number.isFinite(Number(p))) return '—';
    return `${(Number(p) * 100).toFixed(digits)}%`;
  }

  function probToneCls(p) {
    if (p == null || !Number.isFinite(Number(p))) return 'tone-flat';
    if (Number(p) > 0.505) return 'tone-up';
    if (Number(p) < 0.495) return 'tone-down';
    return 'tone-flat';
  }

  function pctToneCls(v) {
    if (v == null || !Number.isFinite(Number(v))) return 'tone-flat';
    if (Number(v) > 0) return 'tone-up';
    if (Number(v) < 0) return 'tone-down';
    return 'tone-flat';
  }

  function stackPointVal(o) {
    if (o == null) return null;
    const v = o.val != null ? o.val : o.price;
    return v != null && Number.isFinite(Number(v)) ? Number(v) : null;
  }

  function stackPointChg(o) {
    if (o == null) return null;
    const v = o.chg != null ? o.chg : o.chgPct;
    return v != null && Number.isFinite(Number(v)) ? Number(v) : null;
  }

  function stackValFmt(model, v, axis, compactLabel) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    if (model && model.mode === 'premium') {
      return `${n.toFixed(axis || compactLabel ? 1 : 2)}%`;
    }
    return axis ? n.toFixed(2) : fmtPrice(n);
  }

  function stackChgFmt(model, c, compactLabel) {
    if (c == null || !Number.isFinite(Number(c))) return '';
    const n = Number(c);
    if (model && model.mode === 'premium') {
      return `${n >= 0 ? '+' : ''}${n.toFixed(compactLabel ? 1 : 2)}pp`;
    }
    return fmtPct(n, 2);
  }

  function pointChgPct(sObj, ptIdx) {
    if (!sObj || !Array.isArray(sObj.points)) return null;
    const pt = sObj.points[ptIdx];
    if (!pt) return null;
    if (pt.chgPct != null && Number.isFinite(Number(pt.chgPct))) return Number(pt.chgPct);
    const q50 = Number(pt.q50);
    if (!Number.isFinite(q50) || q50 <= 0) return null;
    const prev = ptIdx > 0
      ? Number((sObj.points[ptIdx - 1] || {}).q50)
      : Number(sObj.anchor && sObj.anchor.price);
    if (!Number.isFinite(prev) || prev <= 0) return null;
    return Math.round(((q50 / prev) - 1) * 10000) / 100;
  }

  function pointCumChgPct(sObj, ptIdx) {
    if (!sObj || !Array.isArray(sObj.points)) return null;
    const pt = sObj.points[ptIdx];
    if (!pt) return null;
    if (pt.cumChgPct != null && Number.isFinite(Number(pt.cumChgPct))) return Number(pt.cumChgPct);
    const q50 = Number(pt.q50);
    const anchor = Number(sObj.anchor && sObj.anchor.price);
    if (!Number.isFinite(q50) || q50 <= 0 || !Number.isFinite(anchor) || anchor <= 0) return null;
    return Math.round(((q50 / anchor) - 1) * 10000) / 100;
  }

  function weekCumChgPct(sObj) {
    const we = (sObj && sObj.weekEnd) || {};
    if (we.cumChgPct != null && Number.isFinite(Number(we.cumChgPct))) return Number(we.cumChgPct);
    const q50 = Number(we.q50);
    const anchor = Number(sObj && sObj.anchor && sObj.anchor.price);
    if (!Number.isFinite(q50) || q50 <= 0 || !Number.isFinite(anchor) || anchor <= 0) return null;
    return Math.round(((q50 / anchor) - 1) * 10000) / 100;
  }

  function directionOf(upProb, chgPct) {
    const p = Number(upProb);
    if (upProb != null && Number.isFinite(p)) {
      if (p > 0.505) return { key: 'up', label: '看涨', tone: 'tone-up' };
      if (p < 0.495) return { key: 'down', label: '看跌', tone: 'tone-down' };
      return { key: 'flat', label: '震荡', tone: 'tone-flat' };
    }
    const c = Number(chgPct);
    if (chgPct != null && Number.isFinite(c)) {
      if (c > 0) return { key: 'up', label: '看涨', tone: 'tone-up' };
      if (c < 0) return { key: 'down', label: '看跌', tone: 'tone-down' };
    }
    return { key: 'flat', label: '震荡', tone: 'tone-flat' };
  }

  function buildWeekOutlook(wf) {
    const dates = (wf && Array.isArray(wf.dates)) ? wf.dates : [];
    const horizons = [
      { key: 'today', title: '今日 / 下一交易日', sub: dates[0] ? `T+1 · ${dates[0]} ${weekdayLabelOf(dates[0])}` : 'T+1', ptIdx: 0, cumulative: false },
      { key: 'tomorrow', title: '明日 / 次一交易日', sub: dates[1] ? `T+2 · ${dates[1]} ${weekdayLabelOf(dates[1])}` : 'T+2', ptIdx: 1, cumulative: false },
      { key: 'week', title: '未来一周', sub: dates.length ? `T+${dates.length} · ${dates[dates.length - 1]} ${weekdayLabelOf(dates[dates.length - 1])}` : 'T+5', ptIdx: Math.max(0, dates.length - 1), cumulative: true },
    ];
    return horizons.map((h) => {
      const cells = WEEK_CORE_CODES.map((code) => {
        const sObj = wf && wf.seriesMap ? wf.seriesMap.get(code) : null;
        if (!sObj || sObj.status === 'insufficient') return { code, name: sObj ? sObj.name : code, ok: false };
        const name = sObj.name || code;
        if (h.cumulative) {
          const we = sObj.weekEnd || {};
          const price = Number(we.q50);
          const chgPct = weekCumChgPct(sObj);
          if (!Number.isFinite(price) || price <= 0) return { code, name, ok: false };
          return { code, name, ok: true, price, upProb: we.upProb, chgPct, cumChgPct: chgPct, dir: directionOf(we.upProb, chgPct) };
        }
        const pt = Array.isArray(sObj.points) ? sObj.points[h.ptIdx] : null;
        const price = pt ? Number(pt.q50) : NaN;
        if (!pt || !Number.isFinite(price) || price <= 0) return { code, name, ok: false };
        const chgPct = pointChgPct(sObj, h.ptIdx);
        const cumChgPct = pointCumChgPct(sObj, h.ptIdx);
        return { code, name, ok: true, price, upProb: pt.upProb, chgPct, cumChgPct, dir: directionOf(pt.upProb, chgPct) };
      });
      return { ...h, cells };
    });
  }

  function nodeSummaryHtml(key, title, opts) {
    const o = opts || {};
    const prefix = o.prefix !== undefined ? o.prefix : ((root.dataset && root.dataset.nodePrefix) || '');
    const idx = window.EtfNode ? window.EtfNode.formatIdx(key, prefix) : key;
    if (window.EtfNode) return window.EtfNode.summaryHtml(idx, title, o);
    return `<span class="etp-node-idx" aria-hidden="true">${esc(idx)}</span><span class="etp-node-title${o.titleClass ? ` ${o.titleClass}` : ''}">${esc(title)}</span>${o.pillHtml || ''}${o.subHtml || ''}`;
  }

  // 未来一周节点编号固定 ③ / ③-x，不受所在模块前缀（旧页 ⑤）影响。
  function weekSummaryHtml(key, title, opts) {
    return nodeSummaryHtml(key, title, Object.assign({ prefix: '' }, opts || {}));
  }

  function renderWeekOutlookHtml(wf, colorOf, outlookModel) {
    const horizons = buildWeekOutlook(wf);
    const summaryHtml = horizons.map((h) => {
      const okCells = h.cells.filter((c) => c.ok);
      if (!okCells.length) {
        return `<div class="wk-outlook-line"><span class="wk-outlook-line-h">${esc(h.title)}（${esc(h.sub)}）</span>：<span class="wk-outlook-weak">样本不足·降级</span></div>`;
      }
      const ups = okCells.filter((c) => c.dir.key === 'up').length;
      const downs = okCells.filter((c) => c.dir.key === 'down').length;
      const flats = okCells.filter((c) => c.dir.key === 'flat').length;
      const probs = okCells.map((c) => Number(c.upProb)).filter((v) => Number.isFinite(v));
      const pMin = probs.length ? Math.min(...probs) : null;
      const pMax = probs.length ? Math.max(...probs) : null;
      let verdictHtml = '';
      if (ups === okCells.length) {
        verdictHtml = `<b class="wk-outlook-dir tone-up">${okCells.length > 1 ? `核心 ${okCells.length} 只整体看涨` : '看涨'}</b>`;
      } else if (downs === okCells.length) {
        verdictHtml = `<b class="wk-outlook-dir tone-down">${okCells.length > 1 ? `核心 ${okCells.length} 只整体看跌` : '看跌'}</b>`;
      } else if (flats === okCells.length) {
        verdictHtml = '<b class="wk-outlook-dir tone-flat">整体震荡</b>';
      } else {
        verdictHtml = okCells.map((c) => {
          const shortName = String(c.name || c.code).replace(/ETF/gi, '').trim() || c.code;
          return `<b class="wk-outlook-dir ${c.dir.tone}">${esc(shortName)}${esc(c.dir.label)}</b>`;
        }).join('、');
      }
      const pTxt = pMin != null ? `${fmtProbPct(pMin, 0)}${pMax != null && pMax !== pMin ? `–${fmtProbPct(pMax, 0)}` : ''}` : '—';
      const weak = probs.length && probs.every((p) => p >= 0.45 && p <= 0.55);
      const missing = h.cells.length - okCells.length;
      return `<div class="wk-outlook-line"><span class="wk-outlook-line-h">${esc(h.title)}（${esc(h.sub)}）</span>：${verdictHtml} · 上涨概率 ${esc(pTxt)}${h.cumulative ? '（相对锚点）' : ''}${weak ? '<span class="wk-outlook-weak"> · 概率接近五五开，信号偏弱</span>' : ''}${missing > 0 ? `<span class="wk-outlook-weak"> · ${missing} 只样本不足</span>` : ''}</div>`;
    }).join('');
    const headCells = WEEK_CORE_CODES.map((code) => {
      const sObj = wf && wf.seriesMap ? wf.seriesMap.get(code) : null;
      const nm = sObj ? sObj.name : code;
      const color = colorOf[code] || CORE_COLORS[code] || '#38bdf8';
      return `<th scope="col"><span class="etp-chart-dot" style="background:${esc(color)}"></span>${esc(nm)} (${esc(code)})</th>`;
    }).join('');
    const bodyRows = horizons.map((h) => {
      const cellsHtml = h.cells.map((c) => {
        const label = `${c.name} (${c.code})`;
        if (!c.ok) {
          return `<td class="wk-outlook-cell is-degraded" data-code="${esc(c.code)}" data-etf-label="${esc(label)}"><span class="wk-outlook-dir tone-flat">—</span><span class="wk-outlook-sub">样本不足·降级</span></td>`;
        }
        const chgTone = pctToneCls(c.chgPct);
        const probTone = probToneCls(c.upProb);
        const cumTxt = !h.cumulative && c.cumChgPct != null && Math.abs(c.cumChgPct - c.chgPct) > 0.005
          ? ` · 较锚点 <em class="${pctToneCls(c.cumChgPct)}">${esc(fmtPct(c.cumChgPct, 2))}</em>`
          : '';
        return `<td class="wk-outlook-cell" data-code="${esc(c.code)}" data-etf-label="${esc(label)}">
          <div class="wk-outlook-cell-top">
            <span class="wk-outlook-dir ${c.dir.tone}">${esc(c.dir.label)}</span>
            <span class="wk-outlook-prob ${probTone}">上涨概率 ${esc(fmtProbPct(c.upProb, 0))}</span>
          </div>
          <div class="wk-outlook-sub"><b>¥${esc(fmtPrice(c.price))}</b> · ${h.cumulative ? '较锚点' : '预测涨跌'} <em class="${chgTone}">${esc(fmtPct(c.chgPct, 2))}</em>${cumTxt}</div>
        </td>`;
      }).join('');
      return `<tr data-outlook-horizon="${esc(h.key)}">
        <td class="wk-outlook-horizon"><div class="wk-d-main">${esc(h.title)}</div><div class="wk-d-sub">${esc(h.sub)}</div></td>
        ${cellsHtml}
      </tr>`;
    }).join('');
    const outlookSummary = weekSummaryHtml('3-1', '预测结论：今日 / 明日 / 未来一周方向一览', {
      titleClass: 'wk-card-title',
      subHtml: '<span class="wk-card-meta etp-node-sub">方向规则：上涨概率 &gt;50.5% 看涨（红） / &lt;49.5% 看跌（绿） / 其间震荡 · 上涨概率为校准概率（非涨跌幅）· 红涨绿跌</span>',
    });
    return `<details class="etp-fold etp-node-fold etp-week-outlook-card" id="etpWeekOutlook"${outlookOpen ? ' open' : ''}>
      <summary class="etp-fold-summary">${outlookSummary}</summary>
      <div class="etp-fold-body etp-week-outlook-body">
        ${outlookModel ? renderOutlookPointSvg(outlookModel) : ''}
        <div class="wk-outlook-summary" id="etpWeekOutlookSummary">${summaryHtml}</div>
        <div class="etp-week-outlook-wrap">
          <table class="etp-week-outlook-table" id="etpWeekOutlookTable" aria-label="今日、明日与未来一周核心 ETF 方向预测表">
            <thead><tr><th scope="col">预测周期</th>${headCells}</tr></thead>
            <tbody>${bodyRows}</tbody>
          </table>
        </div>
        <div class="wk-outlook-note">口径：T+1 为锚点 ${esc(wf ? wf.baseDate : '')} 收盘后的下一交易日，T+2 为次一交易日；「未来一周」为 T+5 相对锚点 T 日收盘的涨跌（较锚点）。方向仅由校准概率与预测中位涨跌给出，概率接近 50% 时请结合 80% 区间判断，不构成投资建议。</div>
      </div>
    </details>`;
  }

  function renderFanCardSvg(seriesObj, color, cardW) {
    const pts = Array.isArray(seriesObj.points) ? seriesObj.points : [];
    const validPts = pts.filter((p) => p && Number.isFinite(Number(p.q50)) && Number.isFinite(Number(p.low)) && Number.isFinite(Number(p.high)));
    if (seriesObj.status === 'insufficient' || validPts.length < 5 || !Number.isFinite(Number(seriesObj.anchor && seriesObj.anchor.price))) {
      return `<div class="etp-week-fan-empty"><span class="wk-badge is-degraded">样本不足 · 降级</span><span>${esc(seriesObj.statusReason || '历史有效收盘不足 5 日，暂无法生成 80% 校准扇形区间')}</span></div>`;
    }
    const W = Math.max(250, Math.round(cardW || 340));
    const H = 176;
    const L = 42;
    const R = 14;
    const T = 20;
    const B = 36;
    const plotW = W - L - R;
    const plotH = H - T - B;
    const anchorP = Number(seriesObj.anchor.price);
    const allY = [anchorP];
    validPts.forEach((p) => { allY.push(Number(p.low), Number(p.q50), Number(p.high)); });
    let minY = Math.min(...allY);
    let maxY = Math.max(...allY);
    if (maxY - minY < 1e-4) { minY -= 0.02; maxY += 0.02; }
    const padY = (maxY - minY) * 0.18;
    minY -= padY;
    maxY += padY;

    const X = (stepIdx) => L + (stepIdx / 5) * plotW;
    const Y = (val) => T + (1 - (val - minY) / (maxY - minY)) * plotH;

    const x0 = X(0);
    const y0 = Y(anchorP);
    const sepX = 0.5 * (X(0) + X(1));

    // 80% 置信区间多边形 (anchor -> q90[0..4] -> q10[4..0] -> anchor)
    const upperCoords = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
    const lowerCoords = [];
    const medCoords = [];
    const upperEdge = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
    const lowerEdge = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
    validPts.forEach((p, idx) => {
      const cx = X(idx + 1).toFixed(1);
      upperCoords.push(`${cx},${Y(Number(p.high)).toFixed(1)}`);
      upperEdge.push(`${cx},${Y(Number(p.high)).toFixed(1)}`);
      lowerEdge.push(`${cx},${Y(Number(p.low)).toFixed(1)}`);
      medCoords.push(`${cx},${Y(Number(p.q50)).toFixed(1)}`);
    });
    for (let idx = validPts.length - 1; idx >= 0; idx--) {
      const cx = X(idx + 1).toFixed(1);
      lowerCoords.push(`${cx},${Y(Number(validPts[idx].low)).toFixed(1)}`);
    }
    const polyPts = upperCoords.concat(lowerCoords).join(' ');

    const midYVal = 0.5 * (minY + maxY);
    const gridsHtml = [maxY - padY * 0.4, midYVal, minY + padY * 0.4].map((gv) => {
      const gy = Y(gv).toFixed(1);
      return `<line x1="${L}" y1="${gy}" x2="${W - R}" y2="${gy}" class="etp-week-grid"/><text x="${L - 4}" y="${(Number(gy) + 3).toFixed(1)}" text-anchor="end" class="etp-week-ytick">${gv.toFixed(3)}</text>`;
    }).join('');

    const ptsHtml = validPts.map((p, idx) => {
      const cx = X(idx + 1);
      const cy = Y(Number(p.q50));
      const hiY = Y(Number(p.high));
      const loY = Y(Number(p.low));
      const upPct = Math.round(Number(p.upProb || 0.5) * 100);
      const pCls = Number(p.upProb) > 0.505 ? 'is-up' : (Number(p.upProb) < 0.495 ? 'is-down' : 'is-flat');
      const colW = plotW / 5;
      const hitX = Math.max(sepX, cx - colW * 0.5);
      return `<g class="etp-week-day-group" data-idx="${idx}" data-date="${esc(p.date)}">
        <line x1="${cx.toFixed(1)}" y1="${hiY.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${loY.toFixed(1)}" stroke="${esc(color)}" stroke-width="1.3" stroke-opacity="0.48" class="etp-week-range-bar"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.1" fill="${esc(color)}" class="etp-week-fan-pt" data-code="${esc(seriesObj.code)}" data-date="${esc(p.date)}"/>
        <text x="${cx.toFixed(1)}" y="${Math.max(T + 9, hiY - 4).toFixed(1)}" text-anchor="middle" class="etp-week-pt-val">${Number(p.q50).toFixed(3)}</text>
        <text x="${cx.toFixed(1)}" y="${(H - 18).toFixed(1)}" text-anchor="middle" class="etp-week-pt-prob ${pCls}">涨概率${upPct}%</text>
        <text x="${cx.toFixed(1)}" y="${(H - 5).toFixed(1)}" text-anchor="middle" class="etp-week-xtick">${esc(String(p.date).slice(5))}</text>
        <rect x="${hitX.toFixed(1)}" y="${T}" width="${colW.toFixed(1)}" height="${plotH}" fill="transparent" class="etp-week-hit-col" data-code="${esc(seriesObj.code)}" data-idx="${idx}"/>
      </g>`;
    }).join('');

    return `<div class="etp-week-svg-box" data-fan-box="${esc(seriesObj.code)}">
      <svg class="etp-week-fan-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${seriesObj.name}(${seriesObj.code}) 未来 5 个交易日价格区间预测`)}">
        <rect x="${sepX.toFixed(1)}" y="${T}" width="${(W - R - sepX).toFixed(1)}" height="${plotH}" class="etp-week-fc-zone"/>
        ${gridsHtml}
        <line x1="${sepX.toFixed(1)}" y1="${T}" x2="${sepX.toFixed(1)}" y2="${H - B}" class="etp-week-sep"/>
        <text x="${(sepX + 4).toFixed(1)}" y="${T + 9}" class="etp-week-zone-tag">预测区 (80% 区间)</text>
        <polygon points="${polyPts}" fill="${esc(color)}" fill-opacity="0.16" class="etp-week-fan-band"/>
        <polyline points="${upperEdge.join(' ')}" fill="none" stroke="${esc(color)}" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.55"/>
        <polyline points="${lowerEdge.join(' ')}" fill="none" stroke="${esc(color)}" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.55"/>
        <line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${X(1).toFixed(1)}" y2="${Y(Number(validPts[0].q50)).toFixed(1)}" stroke="${esc(color)}" stroke-width="1.8" stroke-dasharray="4 3"/>
        <polyline points="${medCoords.join(' ')}" fill="none" stroke="${esc(color)}" stroke-width="2.2" class="etp-week-fan-line"/>
        <circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="3.2" class="etp-week-anchor-dot"/>
        <text x="${(x0 + 2).toFixed(1)}" y="${Math.max(T + 10, y0 - 6).toFixed(1)}" text-anchor="start" class="etp-week-anchor-txt">${anchorP.toFixed(3)}</text>
        <text x="${x0.toFixed(1)}" y="${(H - 5).toFixed(1)}" text-anchor="middle" class="etp-week-xtick">${esc(String(seriesObj.anchor.date || '').slice(5))}锚</text>
        ${ptsHtml}
      </svg>
      <div class="etp-week-tip" hidden></div>
    </div>`;
  }

  function renderCrossProbSvg(focusWeekPair, activePair, boxW) {
    if (!activePair || !focusWeekPair || focusWeekPair.status === 'insufficient' || !Array.isArray(focusWeekPair.points)) {
      return '<div class="etp-week-fan-empty"><span class="wk-badge is-degraded">样本不足 · 降级</span><span>当前聚焦配对历史样本不足，暂无法绘制未来 5 日首次交叉概率柱状图</span></div>';
    }
    const pts = focusWeekPair.points;
    const W = Math.max(260, Math.round(boxW || 440));
    const H = 172;
    const L = 38;
    const R = 12;
    const T = 20;
    const B = 32;
    const plotW = W - L - R;
    const plotH = H - T - B;
    const maxP = Math.max(0.25, ...pts.map((p) => Number(p.crossProbCum) || 0)) * 1.18;
    const Y = (p) => T + (1 - Math.min(1, Math.max(0, p / maxP))) * plotH;
    const colW = plotW / Math.max(1, pts.length);

    const grids = [0, maxP * 0.5, maxP / 1.18].map((gv) => {
      const gy = Y(gv).toFixed(1);
      return `<line x1="${L}" y1="${gy}" x2="${W - R}" y2="${gy}" class="etp-week-grid"/><text x="${L - 4}" y="${(Number(gy) + 3).toFixed(1)}" text-anchor="end" class="etp-week-ytick">${Math.round(gv * 100)}%</text>`;
    }).join('');

    const bars = pts.map((p, idx) => {
      const cum = Number(p.crossProbCum) || 0;
      const day = Number(p.crossProbDaily) || 0;
      const cx = L + (idx + 0.5) * colW;
      const bw = Math.min(34, colW * 0.52);
      const yCum = Y(cum);
      const yDay = Y(day);
      const hCum = Math.max(1.5, T + plotH - yCum);
      const hDay = Math.max(1.5, T + plotH - yDay);
      return `<g class="etp-week-cross-bar" data-idx="${idx}" data-date="${esc(p.date)}">
        <title>${esc(`${p.date}：截至当日曾发生交叉 ${Math.round(cum * 100)}%（把前面几天算在一起）· 当天首次交叉 ${Math.round(day * 100)}%`)}</title>
        <rect x="${(cx - bw / 2).toFixed(1)}" y="${yCum.toFixed(1)}" width="${bw.toFixed(1)}" height="${hCum.toFixed(1)}" rx="3" class="etp-week-bar-cum"/>
        <rect x="${(cx - bw * 0.32).toFixed(1)}" y="${yDay.toFixed(1)}" width="${(bw * 0.64).toFixed(1)}" height="${hDay.toFixed(1)}" rx="2" class="etp-week-bar-day"/>
        <text x="${cx.toFixed(1)}" y="${Math.max(T + 9, yCum - 4).toFixed(1)}" text-anchor="middle" class="etp-week-pt-val">至当日${Math.round(cum * 100)}%</text>
        <text x="${cx.toFixed(1)}" y="${(H - 16).toFixed(1)}" text-anchor="middle" class="etp-week-bar-sub">当日${Math.round(day * 100)}%</text>
        <text x="${cx.toFixed(1)}" y="${(H - 4).toFixed(1)}" text-anchor="middle" class="etp-week-xtick">${esc(String(p.date).slice(5))}</text>
        <rect x="${(L + idx * colW).toFixed(1)}" y="${T}" width="${colW.toFixed(1)}" height="${plotH}" fill="transparent" class="etp-week-cross-hit" data-idx="${idx}"/>
      </g>`;
    }).join('');

    return `<div class="etp-week-svg-box" data-cross-box="1">
      <svg class="etp-week-cross-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="聚焦配对未来 5 日首次交叉概率柱状图">
        ${grids}
        ${bars}
      </svg>
      <div class="wk-cross-legend">粗柱 = 截至当日曾发生交叉的概率（把前面几天算在一起）· 细柱 = 当天首次交叉的概率</div>
      <div class="etp-week-tip" hidden></div>
    </div>`;
  }

  function stackPanelLayout(W, compact, count) {
    const L = compact ? 36 : 46;
    const R = compact ? 8 : 12;
    const T = compact ? 16 : 18;
    const B = compact ? 20 : 24;
    const gap = compact ? 8 : 10;
    const panelH = compact ? 98 : 118;
    const plotW = Math.max(80, W - L - R);
    const H = T + count * panelH + Math.max(0, count - 1) * gap + B;
    return { L, R, T, B, gap, panelH, plotW, H };
  }

  function stackContentTop(top, compact) {
    return top + (compact ? 17 : 19);
  }

  function stackContentBottom(top, panelH, compact) {
    return top + panelH - (compact ? 4 : 6);
  }

  function scaleForValues(values, padRatio) {
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (!Number.isFinite(min) || !Number.isFinite(max)) { min = 0; max = 1; }
    if (max - min < 1e-4) { min -= 0.02; max += 0.02; }
    const pad = (max - min) * (padRatio == null ? 0.16 : padRatio);
    return { min: min - pad, max: max + pad };
  }

  function clampNum(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function buildOutlookPointModel(wf, colorOf) {
    const datesWf = (wf && Array.isArray(wf.dates)) ? wf.dates.slice(0, 5) : [];
    const baseDate = (wf && wf.baseDate) || datesWf[0] || '';
    const hist = wf && wf.hist;
    const histDates = (hist && Array.isArray(hist.dates)) ? hist.dates : [];
    const histByCode = (hist && hist.byCode) || {};
    const entries = (wf && wf.history && Array.isArray(wf.history.entries)) ? wf.history.entries.slice() : [];

    const histCloseMap = {};
    for (const code of WEEK_CORE_CODES) {
      const m = new Map();
      const rec = histByCode[code];
      const cArr = rec && Array.isArray(rec.c) ? rec.c : [];
      const n = Math.min(histDates.length, cArr.length);
      for (let i = 0; i < n; i++) {
        const d = histDates[i];
        const c = Number(cArr[i]);
        if (d && Number.isFinite(c) && c > 0) m.set(String(d), Math.round(c * 1000) / 1000);
      }
      histCloseMap[code] = m;
    }

    const seriesMap = new Map();
    WEEK_CORE_CODES.forEach((code) => {
      const sObj = wf && wf.seriesMap && typeof wf.seriesMap.get === 'function' ? wf.seriesMap.get(code) : null;
      seriesMap.set(code, sObj || null);
    });

    const baseMs = Date.parse(`${baseDate}T00:00:00Z`);
    const archived = entries.filter((e) => {
      if (!e || !e.baseDate || e.baseDate >= baseDate || !e.series) return false;
      const dt = Date.parse(`${e.baseDate}T00:00:00Z`);
      return Number.isFinite(dt) && Number.isFinite(baseMs) && baseMs - dt <= 21 * 86400000;
    }).sort((a, b) => String(a.baseDate).localeCompare(String(b.baseDate))).slice(-2);

    const archiveActualByCode = {};
    for (const code of WEEK_CORE_CODES) archiveActualByCode[code] = new Map();
    for (const e of entries) {
      for (const code of WEEK_CORE_CODES) {
        const s = e && e.series && e.series[code];
        if (!s || !Array.isArray(s.points)) continue;
        for (const p of s.points) {
          if (p && p.date && p.actual != null && Number.isFinite(Number(p.actual))) {
            archiveActualByCode[code].set(String(p.date), Number(p.actual));
          }
        }
      }
    }

    const pastCandidates = [];
    for (let i = histDates.length - 1; i >= 0 && pastCandidates.length < 5; i--) {
      const d = String(histDates[i]);
      if (d > baseDate) continue;
      if (WEEK_CORE_CODES.some((code) => histCloseMap[code].has(d))) pastCandidates.unshift(d);
    }
    if (!pastCandidates.length) {
      const set = new Set();
      for (const code of WEEK_CORE_CODES) {
        for (const [d] of archiveActualByCode[code]) if (d <= baseDate) set.add(d);
      }
      [...set].sort().slice(-5).forEach((d) => pastCandidates.push(d));
    }

    const tlSet = new Set();
    pastCandidates.forEach((d) => tlSet.add(String(d)));
    if (baseDate) tlSet.add(baseDate);
    datesWf.forEach((d) => tlSet.add(String(d)));
    for (const e of archived) {
      for (const code of WEEK_CORE_CODES) {
        const s = e.series && e.series[code];
        if (s && Array.isArray(s.points)) {
          for (const p of s.points) if (p && p.date) tlSet.add(String(p.date));
        }
      }
    }
    let timeline = [...tlSet].sort();
    if (Number.isFinite(baseMs)) {
      const minMs = baseMs - 14 * 86400000;
      const lastFc = datesWf.length ? Date.parse(`${datesWf[datesWf.length - 1]}T00:00:00Z`) : baseMs;
      const maxMs = (Number.isFinite(lastFc) ? Math.max(lastFc, baseMs) : baseMs) + 2 * 86400000;
      timeline = timeline.filter((d) => {
        const t = Date.parse(`${d}T00:00:00Z`);
        return Number.isFinite(t) && t >= minMs && t <= maxMs;
      });
    }
    if (!timeline.length) timeline = [...new Set([...pastCandidates, ...datesWf.map(String)])].sort();

    const anchorDate = baseDate || timeline[0] || '';
    const anchorIdx = Math.max(0, timeline.indexOf(anchorDate));

    const codesInfo = WEEK_CORE_CODES.map((code) => {
      const sObj = seriesMap.get(code);
      const name = (sObj && sObj.name) || code;
      return {
        code,
        name,
        shortName: String(name).replace(/ETF/gi, '').trim() || code,
        color: (colorOf && colorOf[code]) || CORE_COLORS[code] || '#38bdf8',
      };
    });

    const byCode = {};
    for (const info of codesInfo) {
      const code = info.code;
      const sObj = seriesMap.get(code);
      const ok = !!(sObj && sObj.status !== 'insufficient' && Array.isArray(sObj.points) && sObj.points.length >= 5
        && isNum(sObj.points[4] && sObj.points[4].q50) && isNum(sObj.anchor && sObj.anchor.price));
      const anchorP = Number(sObj && sObj.anchor && sObj.anchor.price);
      const actualByDate = {};
      for (const d of timeline) {
        const hv = histCloseMap[code].get(d);
        if (hv != null) actualByDate[d] = hv;
        else if (archiveActualByCode[code].has(d)) actualByDate[d] = archiveActualByCode[code].get(d);
      }
      if (actualByDate[anchorDate] == null && Number.isFinite(anchorP) && anchorP > 0) {
        actualByDate[anchorDate] = Math.round(anchorP * 1000) / 1000;
      }
      const actualChgByDate = {};
      const histMap = histCloseMap[code];
      const archMap = archiveActualByCode[code];
      const allActualDates = [...new Set([...histMap.keys(), ...archMap.keys(), ...(Number.isFinite(anchorP) && anchorP > 0 ? [anchorDate] : [])])]
        .filter((d) => !baseDate || d <= baseDate).sort();
      const actualOf = (d) => {
        if (histMap.has(d)) return histMap.get(d);
        if (archMap.has(d)) return archMap.get(d);
        if (d === anchorDate && Number.isFinite(anchorP) && anchorP > 0) return Math.round(anchorP * 1000) / 1000;
        return null;
      };
      for (const d of timeline) {
        const cur = actualByDate[d];
        if (cur == null) continue;
        const pos = allActualDates.indexOf(d);
        let prev = null;
        for (let k = pos - 1; k >= 0; k--) {
          const pv = actualOf(allActualDates[k]);
          if (pv != null && pv > 0) { prev = pv; break; }
        }
        actualChgByDate[d] = prev != null ? ((cur / prev) - 1) * 100 : null;
      }
      const currentByDate = {};
      if (ok) {
        sObj.points.slice(0, 5).forEach((p, i) => {
          const d = String((p && p.date) || datesWf[i] || '');
          const q50 = Number(p && p.q50);
          if (!d || !Number.isFinite(q50) || q50 <= 0) return;
          currentByDate[d] = {
            price: Math.round(q50 * 1000) / 1000,
            chgPct: pointChgPct(sObj, i),
            upProb: p.upProb,
          };
        });
      }
      const archives = archived.map((e) => {
        const s = e.series && e.series[code];
        const map = {};
        let anchorPt = null;
        if (s) {
          const ad = s.anchor && s.anchor.date ? String(s.anchor.date) : '';
          const ap = Number(s.anchor && s.anchor.price);
          if (ad && timeline.includes(ad) && Number.isFinite(ap) && ap > 0) {
            anchorPt = { date: ad, price: Math.round(ap * 1000) / 1000 };
          }
          for (const p of (Array.isArray(s.points) ? s.points : [])) {
            const d = String(p && p.date || '');
            const v = Number(p && p.q50);
            if (d && timeline.includes(d) && Number.isFinite(v) && v > 0) map[d] = Math.round(v * 1000) / 1000;
          }
        }
        const points = timeline.filter((d) => map[d] != null).map((d) => ({ date: d, price: map[d] }));
        return { baseDate: String(e.baseDate), anchor: anchorPt, points };
      }).filter((a) => a.points.length || a.anchor);
      byCode[code] = {
        ...info,
        sObj,
        ok,
        anchorP: Number.isFinite(anchorP) && anchorP > 0 ? Math.round(anchorP * 1000) / 1000 : null,
        actualByDate,
        actualChgByDate,
        currentByDate,
        archives,
      };
    }
    return { timeline, anchorDate, anchorIdx, baseDate, datesWf, byCode, codesInfo, width: 640 };
  }

  function renderOutlookPointSvg(model) {
    const timeline = model.timeline || [];
    if (timeline.length < 2) {
      return '<div class="wk-pt-empty">暂无足够点位绘制实际 / 预测对照图</div>';
    }
    const W = Math.max(280, Math.round(model.width || 640));
    const compact = W < 560;
    const infos = model.codesInfo;
    const layout = stackPanelLayout(W, compact, infos.length);
    const { L, R, T, gap, panelH, plotW, H } = layout;
    const premiumMode = model.mode === 'premium';
    const n = timeline.length;
    const colW = plotW / n;
    const X = (idx) => L + (idx + 0.5) * colW;
    const sepX = model.anchorIdx < n - 1
      ? (X(model.anchorIdx) + X(model.anchorIdx + 1)) / 2
      : X(model.anchorIdx);
    const hitBottom = T + infos.length * panelH + Math.max(0, infos.length - 1) * gap;

    let panelsHtml = '';
    infos.forEach((info, pi) => {
      const code = info.code;
      const cd = model.byCode[code];
      const top = T + pi * (panelH + gap);
      const ctop = stackContentTop(top, compact);
      const cbot = stackContentBottom(top, panelH, compact);
      const ch = cbot - ctop;
      const vals = [];
      timeline.forEach((d) => {
        if (cd.actualByDate[d] != null) vals.push(cd.actualByDate[d]);
        if (cd.currentByDate[d]) {
          const cv = stackPointVal(cd.currentByDate[d]);
          if (cv != null) vals.push(cv);
        }
      });
      cd.archives.forEach((a) => {
        if (a.anchor) { const av = stackPointVal(a.anchor); if (av != null) vals.push(av); }
        a.points.forEach((p) => { const pv = stackPointVal(p); if (pv != null) vals.push(pv); });
      });
      if (cd.anchorP != null) vals.push(cd.anchorP);
      if (!vals.length) vals.push(0, 1);
      const range = scaleForValues(vals, 0.16);
      const Y = (v) => ctop + (1 - (v - range.min) / (range.max - range.min)) * ch;

      let gridHtml = '';
      [range.max - (range.max - range.min) * 0.08, (range.min + range.max) / 2, range.min + (range.max - range.min) * 0.08].forEach((gv) => {
        const gy = Y(gv);
        gridHtml += `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="etp-stack-grid"/>`
          + `<text x="${(L - 4).toFixed(1)}" y="${clampNum(gy + 3, top + 9, top + panelH - 2).toFixed(1)}" text-anchor="end" class="etp-stack-ytick">${esc(stackValFmt(model, gv, true))}</text>`;
      });

      let latestActualDate = null;
      for (let i = timeline.length - 1; i >= 0; i--) {
        const d = timeline[i];
        if (d <= model.baseDate && cd.actualByDate[d] != null) { latestActualDate = d; break; }
      }
      let subTxt = latestActualDate != null
        ? `最新实际 ${premiumMode ? stackValFmt(model, cd.actualByDate[latestActualDate]) : '¥' + fmtPrice(cd.actualByDate[latestActualDate])}`
        : (cd.anchorP != null ? `锚点 ${premiumMode ? stackValFmt(model, cd.anchorP) : '¥' + fmtPrice(cd.anchorP)}` : '');
      if (!cd.ok) subTxt += `${subTxt ? ' · ' : ''}预测样本不足`;
      if (model.rowHit) subTxt += `${subTxt ? ' · ' : ''}${compact ? '点击行展开' : '点击本行展开/收起明细'}`;

      let archHtml = '';
      cd.archives.forEach((a) => {
        const pts = [];
        if (a.anchor && timeline.includes(a.anchor.date)) {
          const av = stackPointVal(a.anchor);
          if (av != null) pts.push({ idx: timeline.indexOf(a.anchor.date), v: av });
        }
        a.points.forEach((p) => {
          if (timeline.includes(p.date)) {
            const pv = stackPointVal(p);
            if (pv != null) pts.push({ idx: timeline.indexOf(p.date), v: pv });
          }
        });
        pts.sort((x, y) => x.idx - y.idx);
        const uniq = [];
        for (const p of pts) {
          if (!uniq.length || uniq[uniq.length - 1].idx !== p.idx) uniq.push(p);
        }
        if (!uniq.length) return;
        const coords = uniq.map((p) => `${X(p.idx).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
        archHtml += `<g class="wk-pt-arch" data-entry-base="${esc(a.baseDate)}">`;
        if (uniq.length > 1) {
          archHtml += `<polyline points="${coords}" fill="none" stroke="${esc(info.color)}" stroke-width="1.5" stroke-dasharray="2 3" opacity="0.62"/>`;
        }
        archHtml += uniq.map((p) => `<circle cx="${X(p.idx).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="${compact ? 2 : 2.3}" fill="${esc(info.color)}" fill-opacity="0.72"/>`).join('');
        archHtml += '</g>';
      });

      const ptLabelHtml = (idx, cy, price, chg, toneCls) => {
        const cx = X(idx);
        const atEnd = idx >= n - 1;
        const lx = atEnd ? Math.min(cx, W - R) : cx;
        const anchor = atEnd ? 'end' : 'middle';
        const compactPrem = premiumMode && compact;
        const aboveRoom = compact ? idx % 2 === 0 : cy - ctop >= 28;
        let yPrice;
        let yChg;
        if (compactPrem) {
          yPrice = aboveRoom ? cy - 17 : cy + 11;
          yPrice = clampNum(yPrice, ctop + 8, cbot - 18);
          yChg = yPrice + 9;
        } else if (aboveRoom) {
          yChg = cy - (compact ? 5 : 6);
          yPrice = yChg - (compact ? 8 : 9);
          yPrice = clampNum(yPrice, ctop + (compact ? 8 : 9), cbot - 2);
          yChg = clampNum(yChg, ctop + (compact ? 16 : 18), cbot);
        } else {
          yPrice = cy + (compact ? 11 : 12);
          yChg = yPrice + (compact ? 8 : 9);
          yPrice = clampNum(yPrice, ctop + (compact ? 8 : 9), cbot - 2);
          yChg = clampNum(yChg, ctop + (compact ? 16 : 18), cbot);
        }
        const chgTxt = stackChgFmt(model, chg, compactPrem);
        return `<text x="${lx.toFixed(1)}" y="${yPrice.toFixed(1)}" text-anchor="${anchor}" class="wk-pt-plabel">${esc(stackValFmt(model, price, false, compactPrem))}</text>`
          + (chgTxt ? `<text x="${lx.toFixed(1)}" y="${yChg.toFixed(1)}" text-anchor="${anchor}" class="wk-pt-clabel ${toneCls}">${esc(chgTxt)}</text>` : '');
      };

      const actualPts = [];
      let actualDots = '';
      let actualLabels = '';
      timeline.forEach((d, idx) => {
        if (cd.actualByDate[d] == null) return;
        const cx = X(idx);
        const cy = Y(cd.actualByDate[d]);
        actualPts.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
        actualDots += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${compact ? 2.3 : 2.6}" class="wk-pt-actual-dot"/>`;
        const aChg = cd.actualChgByDate[d];
        actualLabels += ptLabelHtml(idx, cy, cd.actualByDate[d], aChg, pctToneCls(aChg));
      });
      const actualLineHtml = actualPts.length > 1
        ? `<polyline points="${actualPts.join(' ')}" fill="none" class="wk-pt-actual-line"/>`
        : '';

      let curLineHtml = '';
      let curDots = '';
      let curLabels = '';
      if (cd.ok) {
        const curList = [];
        const anchorD = model.anchorDate;
        const aIdx = timeline.indexOf(anchorD);
        if (aIdx >= 0) {
          const av = cd.actualByDate[anchorD] != null ? cd.actualByDate[anchorD] : cd.anchorP;
          if (av != null) curList.push({ idx: aIdx, v: av, anchor: true });
        }
        timeline.forEach((d, idx) => {
          const cp = cd.currentByDate[d];
          if (cp) {
            const cv = stackPointVal(cp);
            if (cv != null) curList.push({ idx, v: cv, date: d, chg: stackPointChg(cp) });
          }
        });
        curList.sort((x, y) => x.idx - y.idx);
        const curCoords = curList.map((p) => `${X(p.idx).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
        if (curList.length > 1) {
          curLineHtml = `<polyline points="${curCoords}" fill="none" stroke="${esc(info.color)}" stroke-width="2.2" stroke-dasharray="5 4" class="etp-week-lc-line wk-pt-cur-line"/>`;
        }
        curDots = curList.map((p) => {
          const cx = X(p.idx).toFixed(1);
          const cy = Y(p.v).toFixed(1);
          if (p.anchor && !p.date) {
            return `<circle cx="${cx}" cy="${cy}" r="${compact ? 2.6 : 2.9}" fill="var(--etp-bg)" stroke="${esc(info.color)}" stroke-width="1.8"/>`;
          }
          return `<circle cx="${cx}" cy="${cy}" r="${compact ? 2.6 : 2.9}" fill="${esc(info.color)}" stroke="var(--etp-bg)" stroke-width="1"/>`;
        }).join('');
        curList.filter((p) => p.date).forEach((p) => {
          curLabels += ptLabelHtml(p.idx, Y(p.v), p.v, p.chg, pctToneCls(p.chg));
        });
      }

      panelsHtml += `<g class="etp-stack-panel${cd.ok ? '' : ' is-degraded'}${model.rowHit ? ' is-clickable' : ''}" data-panel="${esc(code)}">
        ${pi > 0 ? `<line x1="${L}" y1="${(top - gap / 2).toFixed(1)}" x2="${W - R}" y2="${(top - gap / 2).toFixed(1)}" class="etp-stack-sep"/>` : ''}
        <circle cx="${(L + 3).toFixed(1)}" cy="${(top + 9).toFixed(1)}" r="3" fill="${esc(info.color)}"/>
        <text x="${(L + 10).toFixed(1)}" y="${(top + 12).toFixed(1)}" class="etp-stack-ptitle">${esc(info.shortName)} (${esc(code)})</text>
        ${subTxt ? `<text x="${(W - R).toFixed(1)}" y="${(top + 12).toFixed(1)}" text-anchor="end" class="etp-stack-psub">${esc(subTxt)}</text>` : ''}
        <rect x="${L}" y="${ctop}" width="${plotW}" height="${ch}" rx="4" class="etp-stack-plotbg"/>
        <rect x="${sepX.toFixed(1)}" y="${ctop}" width="${Math.max(0, W - R - sepX).toFixed(1)}" height="${ch}" class="wk-pt-fc-zone"/>
        ${gridHtml}
        <line x1="${sepX.toFixed(1)}" y1="${ctop}" x2="${sepX.toFixed(1)}" y2="${cbot}" class="etp-week-sep"/>
        ${archHtml}
        ${curLineHtml}
        ${actualLineHtml}
        ${actualDots}
        ${curDots}
        ${actualLabels}
        ${curLabels}
      </g>`;
    });

    const stride = Math.max(1, Math.ceil(n / Math.max(4, Math.floor(plotW / (compact ? 44 : 56)))));
    const rawTicks = [];
    for (let i = 0; i < n; i += stride) rawTicks.push(i);
    if (!rawTicks.includes(model.anchorIdx)) rawTicks.push(model.anchorIdx);
    if (!rawTicks.includes(n - 1)) rawTicks.push(n - 1);
    rawTicks.sort((a, b) => a - b);
    const minGap = compact ? 30 : 46;
    const ticks = [];
    rawTicks.forEach((idx) => {
      const x = X(idx);
      const priority = idx === model.anchorIdx || idx === n - 1;
      const prevIdx = ticks.length ? ticks[ticks.length - 1] : -1;
      const lastX = prevIdx >= 0 ? X(prevIdx) : -1e9;
      if (x - lastX < minGap) {
        if (!priority) return;
        if (prevIdx >= 0 && prevIdx !== model.anchorIdx && prevIdx !== n - 1) ticks.pop();
        else if (x - lastX < minGap * 0.72) return;
      }
      ticks.push(idx);
    });
    let xTicks = '';
    ticks.forEach((idx) => {
      const d = timeline[idx];
      const isAnchor = idx === model.anchorIdx;
      xTicks += `<text x="${X(idx).toFixed(1)}" y="${(H - (compact ? 5 : 7)).toFixed(1)}" text-anchor="middle" class="etp-week-lc-xtick${isAnchor ? ' is-anchor' : ''}">${esc(String(d).slice(5))}${isAnchor ? (compact ? '锚' : ' 锚') : ''}</text>`;
    });

    let hitRects = '';
    if (model.rowHit) {
      model.codesInfo.forEach((info, pi) => {
        const rowTop = T + pi * (panelH + gap);
        timeline.forEach((d, idx) => {
          const x = L + idx * colW;
          hitRects += `<rect x="${x.toFixed(1)}" y="${rowTop.toFixed(1)}" width="${colW.toFixed(1)}" height="${panelH}" fill="transparent" class="wk-pt-hit wk-pt-rowhit" data-row-code="${esc(info.code)}" data-pt-idx="${idx}" data-gx="${X(idx).toFixed(1)}"/>`;
        });
      });
    } else {
      timeline.forEach((d, idx) => {
        const x = L + idx * colW;
        hitRects += `<rect x="${x.toFixed(1)}" y="${T}" width="${colW.toFixed(1)}" height="${(hitBottom - T).toFixed(1)}" fill="transparent" class="wk-pt-hit" data-pt-idx="${idx}" data-gx="${X(idx).toFixed(1)}"/>`;
      });
    }

    const chartTitle = model.title || (premiumMode
      ? '核心 3 只 5 日杀溢价对照：过去 5 日实际 + 未来 5 日预测 · 历史预测保留并逐日追加实际'
      : '核心 3 只点位对照：过去 5 日实际 + 未来 5 日预测 · 历史预测保留并逐日追加实际');
    const legendLabels = Array.isArray(model.legend) && model.legend.length >= 3
      ? model.legend
      : (premiumMode ? ['实际溢价', '本周预测', '历史周预测'] : ['实际收盘', '本周预测', '历史周预测']);
    const chartId = model.domId || 'etpWeekOutlookPoint';
    const ariaLabel = model.ariaLabel || (premiumMode
      ? '核心 3 只 ETF 过去 5 日实际动态溢价与未来 5 日预测溢价对照图'
      : '核心 3 只 ETF 过去 5 日实际收盘与未来 5 日预测点位对照图');

    return `<div class="wk-pt-box${premiumMode ? ' is-premium-mode' : ''}" id="${esc(chartId)}" data-wk-pt-box="1">
      <div class="wk-pt-head">
        <span class="wk-pt-title">${esc(chartTitle)}</span>
        <span class="wk-pt-legend">
          <span><i class="wk-pt-lg-solid"></i>${esc(legendLabels[0])}</span>
          <span><i class="wk-pt-lg-dash"></i>${esc(legendLabels[1])}</span>
          <span><i class="wk-pt-lg-arch"></i>${esc(legendLabels[2])}</span>
        </span>
      </div>
      <div class="etp-week-svg-box wk-pt-svg-box">
        <svg class="wk-pt-svg etp-wk-stack-svg${compact ? ' is-compact' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ariaLabel)}">
          ${panelsHtml}
          <line class="wk-pt-guide" x1="${X(model.anchorIdx).toFixed(1)}" y1="${T}" x2="${X(model.anchorIdx).toFixed(1)}" y2="${hitBottom}" style="display:none"/>
          ${xTicks}
          ${hitRects}
        </svg>
        <div class="etp-week-tip wk-pt-tip" hidden></div>
      </div>
    </div>`;
  }

  function bindOutlookPointHover(host, model) {
    if (!host || !model) return;
    const prevAc = ptHoverAcMap.get(host);
    if (prevAc) prevAc.abort();
    const box = host.querySelector('[data-wk-pt-box]');
    if (!box) return;
    const tip = box.querySelector('.wk-pt-tip');
    const guide = box.querySelector('.wk-pt-guide');
    if (!tip) return;
    const ac = new AbortController();
    ptHoverAcMap.set(host, ac);
    const timeline = model.timeline || [];
    const premiumMode = model.mode === 'premium';
    const fmtV = (v) => (premiumMode ? stackValFmt(model, v, false) : (v == null || !Number.isFinite(Number(v)) ? '—' : '¥' + fmtPrice(Number(v))));
    const fmtC = (c) => stackChgFmt(model, c);
    let rectCache = null;
    let rafId = 0;
    let activeIdx = -1;
    let pinnedIdx = -1;
    let clientX = 0;
    const refreshRect = () => { rectCache = box.getBoundingClientRect(); };
    window.addEventListener('scroll', refreshRect, { passive: true, signal: ac.signal });
    window.addEventListener('resize', refreshRect, { signal: ac.signal });
    box.addEventListener('mouseenter', refreshRect, { signal: ac.signal });

    const setGuide = (gx) => {
      if (!guide) return;
      if (gx == null) { guide.style.display = 'none'; return; }
      guide.setAttribute('x1', gx);
      guide.setAttribute('x2', gx);
      guide.style.display = '';
    };

    const paintTip = () => {
      rafId = 0;
      if (activeIdx < 0 || !timeline[activeIdx]) { tip.hidden = true; return; }
      if (!rectCache || !rectCache.width) refreshRect();
      const d = timeline[activeIdx];
      const isFuture = d > model.baseDate;
      const headTag = d === model.baseDate ? '锚点' : (isFuture ? '预测' : '历史');
      let html = `<div class="wk-tip-head">[${headTag}] ${esc(d)} (${esc(weekdayLabelOf(d))})${d === model.baseDate ? ' · T 日收盘' : ''}</div>`;
      let rows = 0;
      model.codesInfo.forEach((info) => {
        const cd = model.byCode[info.code];
        if (!cd) return;
        const actual = stackPointVal(cd.actualByDate[d] != null ? { val: cd.actualByDate[d] } : null);
        const cp = cd.currentByDate[d];
        const cpVal = stackPointVal(cp);
        const archs = [];
        cd.archives.forEach((a) => {
          let pv = null;
          if (a.anchor && a.anchor.date === d) pv = stackPointVal(a.anchor);
          const fp = a.points.find((p) => p.date === d);
          if (fp) pv = stackPointVal(fp);
          if (pv != null) archs.push({ baseDate: a.baseDate, val: pv });
        });
        if (actual == null && cpVal == null && !archs.length) {
          if (!isFuture && !cd.ok) {
            rows++;
            html += `<div class="wk-lc-tip-row"><div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(info.color)}"></span>${esc(info.shortName)} (${esc(info.code)}) <span class="wk-badge is-degraded">样本不足</span></div></div>`;
          }
          return;
        }
        rows++;
        let nameHtml = `<div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(info.color)}"></span>${esc(info.shortName)} (${esc(info.code)})`;
        if (actual != null) {
          const aChg = cd.actualChgByDate ? cd.actualChgByDate[d] : null;
          nameHtml += `<span class="wk-pt-tip-tag">实际 ${esc(fmtV(actual))}</span>`;
          if (aChg != null) nameHtml += `<span class="wk-lc-tip-chg ${pctToneCls(aChg)}" title="${premiumMode ? '较前一交易日实际溢价变动' : '较前一交易日实际收盘涨跌'}">${esc(fmtC(aChg))}</span>`;
        }
        if (cp && cpVal != null) {
          nameHtml += `<span class="wk-pt-tip-tag">本周预测 ${esc(fmtV(cpVal))}</span>`;
          const cpChg = stackPointChg(cp);
          if (cpChg != null) nameHtml += `<span class="wk-lc-tip-chg ${pctToneCls(cpChg)}">${esc(fmtC(cpChg))}</span>`;
        }
        nameHtml += '</div>';
        let subHtml = '';
        if (premiumMode && cp && (cp.low != null || cp.high != null)) {
          subHtml += `<div class="wk-lc-tip-sub">本周预测 80% 区间 ${esc(fmtV(cp.low))} – ${esc(fmtV(cp.high))}（q10–q90）</div>`;
        }
        archs.forEach((a) => {
          let diff = null;
          if (actual != null) diff = premiumMode ? (actual - a.val) : (a.val > 0 ? ((actual / a.val) - 1) * 100 : null);
          const diffTxt = diff == null ? '' : (premiumMode ? `${diff >= 0 ? '+' : ''}${diff.toFixed(2)}pp` : fmtPct(diff, 2));
          subHtml += `<div class="wk-lc-tip-sub">历史预测（锚 ${esc(String(a.baseDate).slice(5))}）${esc(fmtV(a.val))}${diff != null ? ` · 实际较预测 <em class="${pctToneCls(diff)}">${esc(diffTxt)}</em>` : ''}</div>`;
        });
        if (cp && cpVal != null && actual != null) {
          const diffCur = premiumMode ? (actual - cpVal) : (cpVal > 0 ? ((actual / cpVal) - 1) * 100 : null);
          if (diffCur != null) {
            const diffTxt = premiumMode ? `${diffCur >= 0 ? '+' : ''}${diffCur.toFixed(2)}pp` : fmtPct(diffCur, 2);
            subHtml += `<div class="wk-lc-tip-sub">本周预测已到期：实际较预测 <em class="${pctToneCls(diffCur)}">${esc(diffTxt)}</em></div>`;
          }
        }
        html += `<div class="wk-lc-tip-row">${nameHtml}${subHtml}</div>`;
      });
      if (!rows) html += '<div class="wk-lc-tip-sub">该日暂无实际或预测点位</div>';
      html += `<div class="wk-pt-tip-foot">${premiumMode ? '实线 = 实际动态溢价 · 粗虚线 = 本周预测 q50 · 淡虚线 = 历史周预测（跨周保留，实际逐日追加）' : '实线 = 实际收盘 · 粗虚线 = 本周预测 · 淡虚线 = 历史周预测（跨周保留，实际逐日追加）'}</div>`;
      tip.innerHTML = html;
      tip.hidden = false;
      if (rectCache && rectCache.width) {
        tip.style.maxWidth = `${Math.max(150, Math.min(300, rectCache.width - 8))}px`;
      }
      const w = tip.offsetWidth || 220;
      const relX = rectCache ? (clientX - rectCache.left) : 80;
      const left = Math.max(4, Math.min((rectCache ? rectCache.width : 280) - w - 4, relX - w / 2));
      tip.style.left = `${Math.round(left)}px`;
    };

    box.addEventListener('mousemove', (e) => {
      if (pinnedIdx >= 0) return;
      const col = e.target && e.target.closest ? e.target.closest('.wk-pt-hit') : null;
      if (col) {
        activeIdx = Number(col.getAttribute('data-pt-idx'));
        clientX = e.clientX;
        setGuide(col.getAttribute('data-gx'));
      } else {
        activeIdx = -1;
        setGuide(null);
      }
      if (!rafId) rafId = requestAnimationFrame(paintTip);
    }, { passive: true, signal: ac.signal });

    box.addEventListener('click', (e) => {
      const col = e.target && e.target.closest ? e.target.closest('.wk-pt-hit') : null;
      if (!col) return;
      if (model.rowHit) {
        const code = col.getAttribute('data-row-code');
        if (code && typeof model.onRowClick === 'function') model.onRowClick(code);
        return;
      }
      const idx = Number(col.getAttribute('data-pt-idx'));
      if (pinnedIdx === idx) {
        pinnedIdx = -1;
        activeIdx = -1;
        setGuide(null);
        tip.hidden = true;
        return;
      }
      pinnedIdx = idx;
      activeIdx = idx;
      const cr = col.getBoundingClientRect();
      clientX = cr.left + cr.width / 2;
      setGuide(col.getAttribute('data-gx'));
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(paintTip);
    }, { signal: ac.signal });

    box.addEventListener('mouseleave', () => {
      if (pinnedIdx >= 0) return;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      activeIdx = -1;
      setGuide(null);
      tip.hidden = true;
    }, { signal: ac.signal });
  }

  function weekChartEntries(ctx) {
    const wf = ctx && ctx.wf;
    const list = (ctx && ctx.coreSeriesList) || [];
    const colorOf = (ctx && ctx.colorOf) || {};
    return WEEK_CORE_CODES.map((code, idx) => {
      const sObj = list[idx];
      const color = colorOf[code] || CORE_COLORS[code] || '#38bdf8';
      const name = (sObj && sObj.name) || code;
      const shortName = String(name).replace(/ETF/gi, '').trim() || code;
      const anchorP = Number(sObj && sObj.anchor && sObj.anchor.price);
      const pts = (sObj && Array.isArray(sObj.points) ? sObj.points : []).slice(0, 5);
      const ok = !!(sObj && sObj.status !== 'insufficient' && Number.isFinite(anchorP) && anchorP > 0 && pts.length >= 5 && pts.every((p) => {
        if (!p) return false;
        const low = p.low != null ? p.low : p.q10;
        const high = p.high != null ? p.high : p.q90;
        return isNum(p.q50) && isNum(low) && isNum(high);
      }));
      const anchorDate = (sObj && sObj.anchor && sObj.anchor.date) || (wf && wf.baseDate) || '';
      const we = (sObj && sObj.weekEnd) || {};
      return { code, name, shortName, color, sObj, anchorP, anchorDate, pts, ok, we };
    });
  }

  function buildWeekLineChartHtml(ctx) {
    const wf = (ctx && ctx.wf) || {};
    const entries = weekChartEntries(ctx);
    const focusCode = weekChartFocus && entries.some((e) => e.ok && e.code === weekChartFocus) ? weekChartFocus : null;
    const legendHtml = entries.map((e) => {
      if (!e.ok) {
        return `<span class="etp-week-chart-lg is-degraded"><span class="etp-chart-dot" style="background:${esc(e.color)}"></span><span class="wk-lg-name">${esc(e.shortName)} (${esc(e.code)})</span><span class="wk-badge is-degraded">样本不足·降级</span></span>`;
      }
      const fridayChg = weekCumChgPct(e.sObj);
      const fridayTxt = e.we.q50 != null
        ? `周五 ¥${esc(fmtPrice(e.we.q50))} <em class="wk-lg-chg ${pctToneCls(fridayChg)}" title="周五中位相对锚点收盘的涨跌（较锚点）">${esc(fmtPct(fridayChg, 2))}</em>${e.we.upProb != null ? ` · 上涨概率 ${esc(fmtProbPct(e.we.upProb, 0))}` : ''}`
        : `锚点 ¥${esc(fmtPrice(e.anchorP))}`;
      const cls = focusCode ? (focusCode === e.code ? ' is-focus' : ' is-dim') : '';
      return `<button type="button" class="etp-week-chart-lg${cls}" data-code="${esc(e.code)}" aria-pressed="${focusCode === e.code}" title="点击聚焦/取消聚焦 ${esc(e.name)} (${esc(e.code)}) 预测折线">
        <span class="etp-chart-dot" style="background:${esc(e.color)}"></span>
        <span class="wk-lg-name">${esc(e.shortName)} (${esc(e.code)})</span>
        <span class="wk-lg-val">${fridayTxt}</span>
      </button>`;
    }).join('');
    const headHtml = `<div class="etp-week-chart-head">
      <span class="wk-card-meta">3 只核心标的分面板独立价格轴 · 阴影带 = q10–q90 预测带 · 虚线 = 预测中位 q50 · 每个预测日直标价格与预测涨跌 · 悬停/点击日期查看逐日明细 · 点击图例聚焦/取消</span>
    </div>`;
    const drawable = entries.filter((e) => e.ok);
    if (!drawable.length) {
      return `<div class="etp-week-chart-inner">
        ${headHtml}
        <div class="etp-week-chart-legend">${legendHtml}</div>
        <div class="etp-week-chart-empty"><span class="wk-badge is-degraded">样本不足 · 降级</span><span>核心 3 只 ETF 历史有效收盘不足 5 日，暂无法绘制未来一周预测图；逐日预测见下方列表。</span></div>
      </div>`;
    }
    const W = Math.max(280, Math.round((ctx && ctx.chartW) || 640));
    const compact = W < 560;
    const layout = stackPanelLayout(W, compact, entries.length);
    const { L, R, T, gap, panelH, plotW, H } = layout;
    const colW = plotW / 6;
    const X = (step) => L + (step + 0.5) * colW;
    const sepX = (X(0) + X(1)) / 2;
    const hitBottom = T + entries.length * panelH + Math.max(0, entries.length - 1) * gap;

    const firstOk = drawable[0];
    const anchorDate = firstOk.anchorDate || wf.baseDate || '';
    const dates = (Array.isArray(wf.dates) && wf.dates.length ? wf.dates.slice(0, 5) : firstOk.pts.map((p) => p.date));

    let panelsHtml = '';
    entries.forEach((e, pi) => {
      const top = T + pi * (panelH + gap);
      const ctop = stackContentTop(top, compact);
      const cbot = stackContentBottom(top, panelH, compact);
      const ch = cbot - ctop;
      const panelCls = focusCode ? (focusCode === e.code ? ' is-focus' : ' is-dim') : '';
      let titleSub = '';
      if (e.ok) {
        titleSub = `锚点 ¥${fmtPrice(e.anchorP)}`;
        if (e.we && e.we.q50 != null) titleSub += ` · 周五 ¥${fmtPrice(e.we.q50)}`;
      } else {
        titleSub = '样本不足 · 降级';
      }
      let bodyHtml = '';
      if (e.ok) {
        const vals = [e.anchorP];
        e.pts.forEach((p) => {
          vals.push(Number(p.q50), Number(p.high != null ? p.high : p.q90), Number(p.low != null ? p.low : p.q10));
        });
        const range = scaleForValues(vals, 0.22);
        const Y = (v) => ctop + (1 - (v - range.min) / (range.max - range.min)) * ch;
        const gridHtml = [range.max - (range.max - range.min) * 0.08, (range.min + range.max) / 2, range.min + (range.max - range.min) * 0.08].map((gv) => {
          const gy = Y(gv);
          return `<line x1="${L}" y1="${gy.toFixed(1)}" x2="${W - R}" y2="${gy.toFixed(1)}" class="etp-stack-grid"/>`
            + `<text x="${(L - 4).toFixed(1)}" y="${clampNum(gy + 3, top + 9, top + panelH - 2).toFixed(1)}" text-anchor="end" class="etp-stack-ytick">${gv.toFixed(2)}</text>`;
        }).join('');

        const x0 = X(0);
        const y0 = Y(e.anchorP);
        const hiPts = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
        const loPts = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
        const loRev = [];
        const medPts = [`${x0.toFixed(1)},${y0.toFixed(1)}`];
        let labelsHtml = '';
        let dotsHtml = `<circle cx="${x0.toFixed(1)}" cy="${y0.toFixed(1)}" r="${compact ? 2.7 : 3}" fill="${esc(e.color)}" stroke="var(--etp-bg)" stroke-width="1"/>`;
        const anchorLabelY = clampNum(y0 - ctop >= (compact ? 18 : 20) ? y0 - (compact ? 7 : 8) : y0 + (compact ? 12 : 13), ctop + (compact ? 8 : 9), cbot);
        labelsHtml += `<text x="${x0.toFixed(1)}" y="${anchorLabelY.toFixed(1)}" text-anchor="middle" class="etp-week-lc-plabel">${esc(fmtPrice(e.anchorP))}</text>`;
        e.pts.forEach((p, i) => {
          const cx = X(i + 1);
          const hi = Number(p.high != null ? p.high : p.q90);
          const lo = Number(p.low != null ? p.low : p.q10);
          const med = Number(p.q50);
          const cy = Y(med);
          hiPts.push(`${cx.toFixed(1)},${Y(hi).toFixed(1)}`);
          loPts.push(`${cx.toFixed(1)},${Y(lo).toFixed(1)}`);
          loRev.push(`${cx.toFixed(1)},${Y(lo).toFixed(1)}`);
          medPts.push(`${cx.toFixed(1)},${cy.toFixed(1)}`);
          dotsHtml += `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${compact ? 2.5 : 2.8}" fill="${esc(e.color)}" stroke="var(--etp-bg)" stroke-width="1"/>`;
          const chgPct = pointChgPct(e.sObj, i);
          const above = cy - ctop >= (compact ? 30 : 34);
          let py;
          let cyTxt;
          if (above) {
            py = cy - (compact ? 15 : 17);
            cyTxt = cy - (compact ? 5 : 6);
          } else {
            py = cy + (compact ? 11 : 12);
            cyTxt = cy + (compact ? 21 : 23);
          }
          py = clampNum(py, ctop + (compact ? 8 : 9), cbot - 2);
          cyTxt = clampNum(cyTxt, ctop + (compact ? 18 : 20), cbot);
          const anchorX = i === e.pts.length - 1 && (i + 1) === 5 ? 'end' : 'middle';
          const lx = anchorX === 'end' ? Math.min(cx, W - R) : cx;
          labelsHtml += `<text x="${lx.toFixed(1)}" y="${py.toFixed(1)}" text-anchor="${anchorX}" class="etp-week-lc-plabel">${esc(fmtPrice(med))}</text>`
            + `<text x="${lx.toFixed(1)}" y="${cyTxt.toFixed(1)}" text-anchor="${anchorX}" class="etp-week-lc-clabel ${pctToneCls(chgPct)}">${esc(fmtPct(chgPct, 2))}</text>`;
        });
        loRev.reverse();
        const lineW = focusCode === e.code ? (compact ? 2.6 : 3) : (compact ? 2 : 2.2);
        bodyHtml = `
          ${gridHtml}
          <line x1="${sepX.toFixed(1)}" y1="${ctop}" x2="${sepX.toFixed(1)}" y2="${cbot}" class="etp-week-sep"/>
          <g class="etp-week-lc-series${panelCls}" data-series="${esc(e.code)}">
            <polygon points="${hiPts.join(' ')} ${loRev.join(' ')}" fill="${esc(e.color)}" fill-opacity="0.12"/>
            <polyline points="${hiPts.join(' ')}" fill="none" stroke="${esc(e.color)}" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.45"/>
            <polyline points="${loPts.join(' ')}" fill="none" stroke="${esc(e.color)}" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.45"/>
            <polyline points="${medPts.join(' ')}" fill="none" stroke="${esc(e.color)}" stroke-width="${lineW}" stroke-dasharray="5 4" class="etp-week-lc-line"/>
            ${dotsHtml}
            ${labelsHtml}
          </g>`;
      } else {
        bodyHtml = `<rect x="${L}" y="${ctop}" width="${plotW}" height="${ch}" rx="4" class="etp-stack-plotbg"/>
          <text x="${(L + plotW / 2).toFixed(1)}" y="${((ctop + cbot) / 2 + 3).toFixed(1)}" text-anchor="middle" class="etp-stack-empty">历史有效收盘不足 5 日 · 预测降级</text>`;
      }
      panelsHtml += `<g class="etp-stack-panel${e.ok ? '' : ' is-degraded'}${panelCls ? ' is-solo-dim' : ''}" data-panel="${esc(e.code)}">
        ${pi > 0 ? `<line x1="${L}" y1="${(top - gap / 2).toFixed(1)}" x2="${W - R}" y2="${(top - gap / 2).toFixed(1)}" class="etp-stack-sep"/>` : ''}
        <circle cx="${(L + 3).toFixed(1)}" cy="${(top + 9).toFixed(1)}" r="3" fill="${esc(e.color)}"/>
        <text x="${(L + 10).toFixed(1)}" y="${(top + 12).toFixed(1)}" class="etp-stack-ptitle">${esc(e.shortName)} (${esc(e.code)})</text>
        <text x="${(W - R).toFixed(1)}" y="${(top + 12).toFixed(1)}" text-anchor="end" class="etp-stack-psub">${esc(titleSub)}</text>
        <rect x="${L}" y="${ctop}" width="${plotW}" height="${ch}" rx="4" class="etp-stack-plotbg"/>
        <rect x="${sepX.toFixed(1)}" y="${ctop}" width="${Math.max(0, W - R - sepX).toFixed(1)}" height="${ch}" class="etp-week-fc-zone"/>
        ${bodyHtml}
      </g>`;
    });

    let xTicks = '';
    const tickSteps = [0, 1, 2, 3, 4, 5];
    tickSteps.forEach((step) => {
      const d = step === 0 ? anchorDate : dates[step - 1];
      if (!d) return;
      xTicks += `<text x="${X(step).toFixed(1)}" y="${(H - (compact ? 5 : 7)).toFixed(1)}" text-anchor="middle" class="etp-week-lc-xtick${step === 0 ? ' is-anchor' : ''}">${esc(String(d).slice(5))}${step === 0 ? (compact ? '锚' : ' 锚') : ''}</text>`;
    });

    let hitRects = '';
    for (let step = 0; step < 6; step++) {
      const hx = L + step * colW;
      hitRects += `<rect x="${hx.toFixed(1)}" y="${T}" width="${colW.toFixed(1)}" height="${(hitBottom - T).toFixed(1)}" fill="transparent" class="etp-week-lc-hit" data-lc-idx="${step}" data-gx="${X(step).toFixed(1)}"/>`;
    }

    const svgHtml = `<div class="etp-week-chart-svg-box" data-lc-box="1">
      <svg class="etp-week-lc-svg etp-wk-stack-svg${compact ? ' is-compact' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="未来一周核心 ETF 分标的价格预测区间图（513100 / 513300 / 159509）">
        ${panelsHtml}
        <line class="etp-week-lc-guide" x1="${X(0).toFixed(1)}" y1="${T}" x2="${X(0).toFixed(1)}" y2="${hitBottom}" style="display:none"/>
        ${xTicks}
        ${hitRects}
      </svg>
      <div class="etp-week-tip etp-week-lc-tip" hidden></div>
    </div>`;
    return `<div class="etp-week-chart-inner">
      ${headHtml}
      <div class="etp-week-chart-legend">${legendHtml}</div>
      ${svgHtml}
    </div>`;
  }

  function bindWeekLineHover(scope, ctx) {
    const box = scope && scope.querySelector ? scope.querySelector('[data-lc-box]') : null;
    if (!box || !ctx) return;
    if (weekLcAc) weekLcAc.abort();
    const ac = new AbortController();
    weekLcAc = ac;
    const tip = box.querySelector('.etp-week-lc-tip');
    const guide = box.querySelector('.etp-week-lc-guide');
    if (!tip) return;
    const entries = weekChartEntries(ctx);
    const wf = ctx.wf || {};
    const dates = Array.isArray(wf.dates) ? wf.dates.slice(0, 5) : [];
    const firstOk = entries.find((e) => e.ok);
    let rectCache = null;
    let rafId = 0;
    let activeIdx = -1;
    let pinnedIdx = -1;
    let clientX = 0;
    const refreshRect = () => { rectCache = box.getBoundingClientRect(); };
    window.addEventListener('scroll', refreshRect, { passive: true, signal: ac.signal });
    window.addEventListener('resize', refreshRect, { signal: ac.signal });
    box.addEventListener('mouseenter', refreshRect, { signal: ac.signal });
    const setGuide = (gx) => {
      if (!guide) return;
      if (gx == null) { guide.style.display = 'none'; return; }
      guide.setAttribute('x1', gx);
      guide.setAttribute('x2', gx);
      guide.style.display = '';
    };
    const paintTip = () => {
      rafId = 0;
      if (activeIdx < 0) { tip.hidden = true; return; }
      if (!rectCache || !rectCache.width) refreshRect();
      let html = '';
      if (activeIdx === 0) {
        const d = (firstOk && firstOk.anchorDate) || wf.baseDate || '';
        html = `<div class="wk-tip-head">[锚点] ${esc(d)} (${esc(weekdayLabelOf(d))}) · T 日收盘（非预测）</div>` + entries.map((e) => {
          if (!e.ok) return `<div class="wk-lc-tip-row"><div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(e.color)}"></span>${esc(e.shortName)} (${esc(e.code)}) <span class="wk-badge is-degraded">样本不足</span></div></div>`;
          return `<div class="wk-lc-tip-row"><div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(e.color)}"></span>${esc(e.shortName)} (${esc(e.code)}) <b>¥${esc(fmtPrice(e.anchorP))}</b></div></div>`;
        }).join('');
      } else {
        const ptIdx = activeIdx - 1;
        const d = (firstOk && firstOk.pts[ptIdx] && firstOk.pts[ptIdx].date) || dates[ptIdx] || '';
        html = `<div class="wk-tip-head">[预测] ${esc(d)} (${esc(weekdayLabelOf(d))}) · T+${activeIdx}</div>` + entries.map((e) => {
          if (!e.ok || !e.pts[ptIdx]) {
            return `<div class="wk-lc-tip-row"><div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(e.color)}"></span>${esc(e.shortName)} (${esc(e.code)}) <span class="wk-badge is-degraded">样本不足</span></div></div>`;
          }
          const p = e.pts[ptIdx];
          const chgPct = pointChgPct(e.sObj, ptIdx);
          const cumChg = pointCumChgPct(e.sObj, ptIdx);
          const upPct = p.upProb != null ? `${Math.round(Number(p.upProb) * 100)}%` : '—';
          return `<div class="wk-lc-tip-row">
            <div class="wk-lc-tip-name"><span class="etp-chart-dot" style="background:${esc(e.color)}"></span>${esc(e.shortName)} (${esc(e.code)}) <b>¥${esc(fmtPrice(p.q50))}</b><span class="wk-lc-tip-chg ${pctToneCls(chgPct)}" title="当日预测涨跌（相对前一日基准，首日相对 T 收盘）">${esc(fmtPct(chgPct, 2))}</span></div>
            <div class="wk-lc-tip-sub">较锚点 <em class="${pctToneCls(cumChg)}">${esc(fmtPct(cumChg, 2))}</em> · 上涨概率 ${esc(upPct)}</div>
          </div>`;
        }).join('');
      }
      tip.innerHTML = html;
      tip.hidden = false;
      if (rectCache && rectCache.width) {
        tip.style.maxWidth = `${Math.max(140, Math.min(290, rectCache.width - 8))}px`;
      }
      const w = tip.offsetWidth || 220;
      const relX = rectCache ? (clientX - rectCache.left) : 80;
      const left = Math.max(4, Math.min((rectCache ? rectCache.width : 280) - w - 4, relX - w / 2));
      tip.style.left = `${Math.round(left)}px`;
    };
    box.addEventListener('mousemove', (e) => {
      if (pinnedIdx >= 0) return;
      const col = e.target && e.target.closest ? e.target.closest('.etp-week-lc-hit') : null;
      if (col) {
        activeIdx = Number(col.getAttribute('data-lc-idx'));
        clientX = e.clientX;
        setGuide(col.getAttribute('data-gx'));
      } else {
        activeIdx = -1;
        setGuide(null);
      }
      if (!rafId) rafId = requestAnimationFrame(paintTip);
    }, { passive: true, signal: ac.signal });
    box.addEventListener('click', (e) => {
      const col = e.target && e.target.closest ? e.target.closest('.etp-week-lc-hit') : null;
      if (!col) return;
      const idx = Number(col.getAttribute('data-lc-idx'));
      if (pinnedIdx === idx) {
        pinnedIdx = -1;
        activeIdx = -1;
        setGuide(null);
        tip.hidden = true;
        return;
      }
      pinnedIdx = idx;
      activeIdx = idx;
      const cr = col.getBoundingClientRect();
      clientX = cr.left + cr.width / 2;
      setGuide(col.getAttribute('data-gx'));
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(paintTip);
    }, { signal: ac.signal });
    box.addEventListener('mouseleave', () => {
      if (pinnedIdx >= 0) return;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      activeIdx = -1;
      setGuide(null);
      tip.hidden = true;
    }, { signal: ac.signal });
  }

  function clearWeekTableActive() {
    const tbl = $('etpWeekTable');
    if (tbl) tbl.querySelectorAll('.is-active').forEach((n) => n.classList.remove('is-active'));
  }

  function updateWeekChartDom() {
    if (weekLcAc) { weekLcAc.abort(); weekLcAc = null; }
    const ctx = lastWeekCtx;
    const panel = $('etpWeekChartPanel');
    const btn = $('etpWeekChartToggle');
    const fold = $('etpWeekChartFold');
    if (fold && fold.open !== weekChartOpen) fold.open = weekChartOpen;
    if (btn) btn.setAttribute('aria-expanded', String(weekChartOpen));
    if (!panel || !ctx) return;
    panel.hidden = !weekChartOpen;
    if (!weekChartOpen) { panel.innerHTML = ''; return; }
    panel.innerHTML = buildWeekLineChartHtml(ctx);
    bindWeekLineHover(panel, ctx);
    if (weekChartDate) {
      const dates = Array.isArray(ctx.wf && ctx.wf.dates) ? ctx.wf.dates : [];
      const di = dates.indexOf(weekChartDate);
      if (di >= 0) {
        const hit = panel.querySelector(`.etp-week-lc-hit[data-lc-idx="${di + 1}"]`);
        if (hit) hit.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      }
    }
  }

  function bindWeekHover(host, wfState, activePair) {
    if (!host) return;
    if (host._weekAc) host._weekAc.abort();
    const ac = new AbortController();
    host._weekAc = ac;

    // 绑定单标的扇形小图悬停（rAF 合并 + getBoundingClientRect 缓存）
    host.querySelectorAll('[data-fan-box]').forEach((box) => {
      const code = box.getAttribute('data-fan-box');
      const sObj = wfState.seriesMap.get(code);
      const tip = box.querySelector('.etp-week-tip');
      const svg = box.querySelector('svg');
      if (!sObj || !tip || !svg) return;
      let rectCache = null;
      let rafId = 0;
      let activeIdx = -1;
      let clientX = 0;
      const refreshRect = () => { rectCache = box.getBoundingClientRect(); };
      window.addEventListener('scroll', refreshRect, { passive: true, signal: ac.signal });
      window.addEventListener('resize', refreshRect, { signal: ac.signal });
      box.addEventListener('mouseenter', refreshRect, { signal: ac.signal });

      const paintTip = () => {
        rafId = 0;
        if (activeIdx < 0 || !sObj.points || !sObj.points[activeIdx]) {
          tip.hidden = true;
          return;
        }
        if (!rectCache || !rectCache.width) refreshRect();
        const pt = sObj.points[activeIdx];
        const upPct = pt.upProb != null ? `${Math.round(pt.upProb * 100)}%` : '—';
        const chgStr = (pt.chgLowPct != null && pt.chgHighPct != null)
          ? `${pt.chgLowPct >= 0 ? '+' : ''}${pt.chgLowPct.toFixed(2)}% ~ ${pt.chgHighPct >= 0 ? '+' : ''}${pt.chgHighPct.toFixed(2)}%`
          : '—';
        tip.innerHTML = `<div class="wk-tip-head">[预测] ${esc(pt.date)} (${esc(weekdayLabelOf(pt.date))}) · ${esc(sObj.name)} (${esc(sObj.code)})</div>
          <div class="wk-tip-row"><span>预测点位 (q50)</span><b>¥${esc(fmtPrice(pt.q50))}</b></div>
          <div class="wk-tip-row"><span>当日 80% 区间</span><b>¥${esc(fmtPrice(pt.low))} – ¥${esc(fmtPrice(pt.high))}</b></div>
          <div class="wk-tip-row"><span>当日涨跌范围</span><b>${esc(chgStr)}</b></div>
          <div class="wk-tip-row"><span>上涨概率</span><b>${esc(upPct)}</b></div>`;
        tip.hidden = false;
        const w = tip.offsetWidth || 190;
        const relX = rectCache ? (clientX - rectCache.left) : 80;
        const left = Math.max(4, Math.min((rectCache ? rectCache.width : 280) - w - 4, relX - w / 2));
        tip.style.left = `${Math.round(left)}px`;
      };

      box.addEventListener('mousemove', (e) => {
        const col = e.target && e.target.closest ? e.target.closest('.etp-week-hit-col') : null;
        if (!col) return;
        activeIdx = Number(col.getAttribute('data-idx'));
        clientX = e.clientX;
        if (!rafId) rafId = requestAnimationFrame(paintTip);
      }, { passive: true, signal: ac.signal });

      box.addEventListener('mouseleave', () => {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        activeIdx = -1;
        tip.hidden = true;
      }, { signal: ac.signal });
    });

    // 绑定聚焦配对交叉柱状图悬停
    const crossBox = host.querySelector('[data-cross-box]');
    if (crossBox && wfState.focusWeekPair && activePair) {
      const tip = crossBox.querySelector('.etp-week-tip');
      let rectCache = null;
      let rafId = 0;
      let activeIdx = -1;
      let clientX = 0;
      const refreshRect = () => { rectCache = crossBox.getBoundingClientRect(); };
      window.addEventListener('scroll', refreshRect, { passive: true, signal: ac.signal });
      window.addEventListener('resize', refreshRect, { signal: ac.signal });
      crossBox.addEventListener('mouseenter', refreshRect, { signal: ac.signal });
      const paintCrossTip = () => {
        rafId = 0;
        const pt = wfState.focusWeekPair.points && wfState.focusWeekPair.points[activeIdx];
        if (activeIdx < 0 || !pt || !tip) {
          if (tip) tip.hidden = true;
          return;
        }
        if (!rectCache || !rectCache.width) refreshRect();
        tip.innerHTML = `<div class="wk-tip-head">[预测] ${esc(pt.date)} · ${esc(activePair.a.name)} ↔ ${esc(activePair.b.name)}</div>
          <div class="wk-tip-row"><span>当日首次交叉概率</span><b>${esc(fmtProbPct(pt.crossProbDaily, 1))}</b></div>
          <div class="wk-tip-row"><span>截至当日曾交叉（含前几日）</span><b>${esc(fmtProbPct(pt.crossProbCum, 1))}</b></div>
          <div class="wk-tip-row"><span>${esc(activePair.a.name)} 相对跑赢</span><b>${esc(fmtProbPct(pt.aOutperformProb, 0))}</b></div>`;
        tip.hidden = false;
        const w = tip.offsetWidth || 190;
        const relX = rectCache ? (clientX - rectCache.left) : 80;
        const left = Math.max(4, Math.min((rectCache ? rectCache.width : 280) - w - 4, relX - w / 2));
        tip.style.left = `${Math.round(left)}px`;
      };
      crossBox.addEventListener('mousemove', (e) => {
        const col = e.target && e.target.closest ? e.target.closest('.etp-week-cross-hit') : null;
        if (!col) return;
        activeIdx = Number(col.getAttribute('data-idx'));
        clientX = e.clientX;
        if (!rafId) rafId = requestAnimationFrame(paintCrossTip);
      }, { passive: true, signal: ac.signal });
      crossBox.addEventListener('mouseleave', () => {
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        activeIdx = -1;
        if (tip) tip.hidden = true;
      }, { signal: ac.signal });
    }
  }

  function paintWeekForecast(checkedItems, activePair) {
    const host = $('etpWeekForecast');
    if (!host) return;
    const prevPtAc = ptHoverAcMap.get(host);
    if (prevPtAc) { prevPtAc.abort(); ptHoverAcMap.delete(host); }
    const peers = lastData && lastData.nasdaqEtfs;
    if (!peers) {
      if (weekLcAc) { weekLcAc.abort(); weekLcAc = null; }
      lastWeekCtx = null;
      host.innerHTML = '';
      return;
    }
    const wf = resolveWeekForecast(peers, checkedItems, activePair);
    const allItems = Array.isArray(peers.items) ? peers.items.filter((it) => !it.lof) : [];
    const colorOf = buildColorMap(allItems.map((it) => it.code));
    const isTopWeek = !!externalWeekHost && host === externalWeekHost;
    const shellW = isTopWeek && externalWeekCard ? externalWeekCard.clientWidth : 0;
    const hostW = Math.max(280, Math.round(host.clientWidth || ($('etpProject') && $('etpProject').clientWidth) || (shellW ? shellW - 28 : 0) || 960));
    const cols = hostW < 640 ? 1 : (checkedItems.length >= 3 ? 3 : Math.max(1, checkedItems.length));
    const estCardW = Math.max(250, Math.floor((hostW - (cols - 1) * 10) / cols) - 20);

    const bt = wf.backtest;
    const btSummary = bt && bt.coverage80 != null
      ? `样本外回测（N=${fmtNum(bt.sampleCount, 0)}）：80% 区间实测覆盖率 ${(bt.coverage80 * 100).toFixed(1)}% · Brier=${Number(bt.brierUp).toFixed(4)}（基线 ${Number(bt.brierRwBaseline).toFixed(4)}）· ECE=${(bt.ece * 100).toFixed(1)}pp`
      : '前端实时窗口校准模式';

    // 1. 已选标的（默认核心 3 只）未来 5 个交易日价格扇形小图
    const fanCardsHtml = (checkedItems || []).map((it) => {
      const code = String(it.code);
      const sObj = wf.seriesMap.get(code) || clientFallbackSeries(code, it, peers.hist, wf.dates, wf.baseDate);
      const color = colorOf[code] || CORE_COLORS[code] || '#38bdf8';
      const shortName = String(sObj.name || code).replace(/ETF/gi, '').trim() || code;
      const we = sObj.weekEnd || {};
      const statusBadge = sObj.status === 'ok'
        ? ''
        : `<span class="wk-badge is-degraded">${sObj.status === 'insufficient' ? '样本不足' : '先验降级'}</span>`;
      const endSummary = sObj.status === 'insufficient' || we.q50 == null
        ? '周五目标 —'
        : `周五中位 ¥${fmtPrice(we.q50)}（较锚点 ${fmtPct(weekCumChgPct(sObj), 2)} · 上涨概率 ${fmtProbPct(we.upProb, 0)}）`;
      return `<div class="etp-week-fan-card" data-fan-card="${esc(code)}">
        <div class="etp-week-fan-head">
          <div class="etp-week-fan-title">
            <span class="etp-chart-dot" style="background:${esc(color)}"></span>
            <span class="wk-name">${esc(shortName)} (${esc(code)})</span>
            ${it.core ? '<span class="etp-chart-core">核心</span>' : ''}
            ${statusBadge}
          </div>
          <div class="etp-week-fan-meta">锚点 ¥${esc(fmtPrice(sObj.anchor && sObj.anchor.price))} · ${esc(endSummary)}</div>
        </div>
        ${renderFanCardSvg(sObj, color, estCardW)}
      </div>`;
    }).join('');

    // 2. 聚焦配对未来 5 日交叉概率柱状图 + 右侧今日顶/底/交叉实时条件概率与周五目标点位
    const estMidW = hostW < 820 ? hostW - 24 : Math.floor((hostW - 12) * 0.52) - 24;
    const fwp = wf.focusWeekPair;
    const fsp = wf.focusSrvPair;
    const todayObj = (fsp && fsp.today) || {};
    const premDiagTxt = todayObj.premiumUpProb != null && Array.isArray(todayObj.premiumMoveRange)
      ? `${fmtProbPct(todayObj.premiumUpProb, 0)}（80% Δ ${todayObj.premiumMoveRange[0] >= 0 ? '+' : ''}${todayObj.premiumMoveRange[0]}~${todayObj.premiumMoveRange[1] >= 0 ? '+' : ''}${todayObj.premiumMoveRange[1]}pp · ${todayObj.premiumSource === 'iopv_close' ? '真实收盘IOPV' : '滞后动态公允'}）`
      : '降级待补齐（需 ≥20 日真实收盘 IOPV，禁用合成溢价回代）';

    const pairTitle = activePair
      ? `${activePair.a.name}(${activePair.a.code}) ↔ ${activePair.b.name}(${activePair.b.code})`
      : '暂无聚焦配对';
    const crossEndMeta = fwp && fwp.weekEnd && fwp.weekEnd.crossProb5 != null
      ? `5 日内曾交叉 ${fmtProbPct(fwp.weekEnd.crossProb5, 0)} · 20 日内 ${fmtProbPct(fwp.weekEnd.crossProb20, 0)} · 中位首达 ${fwp.weekEnd.etaMedian != null ? `${fwp.weekEnd.etaMedian} 日` : '>60 日'}`
      : '样本不足';

    const targetRowsHtml = WEEK_CORE_CODES.map((code) => {
      const sObj = wf.seriesMap.get(code);
      if (!sObj) return '';
      const shortName = String(sObj.name || code).replace(/ETF/gi, '').trim() || code;
      const we = sObj.weekEnd || {};
      if (sObj.status === 'insufficient' || we.q50 == null) {
        return `<div class="etp-week-target-row"><span>${esc(shortName)} (${esc(code)})</span><span class="wk-badge is-degraded">样本不足 · —</span></div>`;
      }
      const cumChg = weekCumChgPct(sObj);
      return `<div class="etp-week-target-row">
        <span class="wk-t-name"><span class="etp-chart-dot" style="background:${esc(colorOf[code] || CORE_COLORS[code] || '#38bdf8')}"></span>${esc(shortName)} (${esc(code)})</span>
        <span class="wk-t-vals">锚 ¥${esc(fmtPrice(sObj.anchor && sObj.anchor.price))} → 周五 <b>¥${esc(fmtPrice(we.q50))}</b> <small>[${esc(fmtPrice(we.q10))}–${esc(fmtPrice(we.q90))}]</small> <em class="${pctToneCls(cumChg)}" title="周五中位相对锚点收盘的涨跌（较锚点）">${esc(fmtPct(cumChg, 2))}</em> <em class="${probToneCls(we.upProb)}" title="周五相对锚点收盘的校准上涨概率（非涨跌幅）">上涨概率 ${esc(fmtProbPct(we.upProb, 0))}</em></span>
      </div>`;
    }).join('');

    const coreSeriesList = WEEK_CORE_CODES.map((code) => wf.seriesMap.get(code));
    lastWeekCtx = { wf, coreSeriesList, colorOf, chartW: Math.max(280, hostW - 24) };
    const lastWeekDate = wf.dates[wf.dates.length - 1];
    const summaryCells = coreSeriesList.map((sObj, cIdx) => {
      const code = WEEK_CORE_CODES[cIdx];
      const labelForMobile = sObj ? `${sObj.name} (${code})` : code;
      const we = (sObj && sObj.weekEnd) || {};
      if (!sObj || sObj.status === 'insufficient' || we.q50 == null || we.q10 == null || we.q90 == null) {
        return `<td class="etp-week-cell etp-week-summary-cell is-degraded" data-date="${esc(lastWeekDate || '')}" data-code="${esc(code)}" data-etf-label="${esc(labelForMobile)}" title="点击查看 ${esc(labelForMobile)} 未来一周预测折线图">
          <div class="wk-cell-top"><span class="wk-mid">—</span><span class="wk-badge is-degraded">样本不足·降级</span></div>
          <div class="wk-cell-sub">5 日区间 — · 较锚点范围 — · 上涨概率 —</div>
        </td>`;
      }
      const anchorP = Number(sObj.anchor && sObj.anchor.price);
      const cumLow = Number.isFinite(Number(we.cumChgLowPct))
        ? Number(we.cumChgLowPct)
        : (Number.isFinite(anchorP) && anchorP > 0 ? ((Number(we.q10) / anchorP) - 1) * 100 : null);
      const cumHigh = Number.isFinite(Number(we.cumChgHighPct))
        ? Number(we.cumChgHighPct)
        : (Number.isFinite(anchorP) && anchorP > 0 ? ((Number(we.q90) / anchorP) - 1) * 100 : null);
      const lowCls = cumLow != null && cumLow > 0 ? 'tone-up' : (cumLow != null && cumLow < 0 ? 'tone-down' : 'tone-flat');
      const highCls = cumHigh != null && cumHigh > 0 ? 'tone-up' : (cumHigh != null && cumHigh < 0 ? 'tone-down' : 'tone-flat');
      const lowTxt = cumLow != null ? `${cumLow >= 0 ? '+' : ''}${cumLow.toFixed(2)}%` : '—';
      const highTxt = cumHigh != null ? `${cumHigh >= 0 ? '+' : ''}${cumHigh.toFixed(2)}%` : '—';
      const cumChg = weekCumChgPct(sObj);
      return `<td class="etp-week-cell etp-week-summary-cell" data-date="${esc(lastWeekDate || '')}" data-code="${esc(code)}" data-etf-label="${esc(labelForMobile)}" data-week-summary="1" title="点击查看 ${esc(labelForMobile)} 未来一周预测折线图">
        <div class="wk-cell-top">
          <span class="wk-mid" title="周五（T+5）预测中位点位 q50">¥${esc(fmtPrice(we.q50))}</span>
          <span class="wk-chg-mid ${pctToneCls(cumChg)}" title="周五中位相对锚点 T 日收盘的预测涨跌（较锚点，红涨绿跌）">${esc(fmtPct(cumChg, 2))}</span>
          <span class="wk-prob ${probToneCls(we.upProb)}" title="上涨概率：周五（T+5）相对锚点 T 日收盘的校准上涨概率（非涨跌幅）">上涨概率 ${esc(fmtProbPct(we.upProb, 0))}</span>
        </div>
        <div class="wk-cell-sub">
          <span class="wk-range" title="周五 80% 校准预测区间 q10–q90">区间 ${esc(fmtPrice(we.q10))} – ${esc(fmtPrice(we.q90))}</span>
          <span class="wk-chg" title="周五 80% 区间相对锚点 T 日收盘的涨跌范围（较锚点）">较锚点范围 <em class="${lowCls}">${esc(lowTxt)}</em> ~ <em class="${highCls}">${esc(highTxt)}</em></span>
        </div>
      </td>`;
    }).join('');
    const summaryRowHtml = `<tr class="etp-week-summary-row" data-week-summary="1" data-week-date="${esc(lastWeekDate || '')}">
      <td class="etp-week-date-td" title="点击查看核心 3 只未来一周预测折线图">
        <div class="wk-d-main">周五收盘汇总</div>
        <div class="wk-d-sub">较锚点 · T+${wf.dates.length}（预测）</div>
      </td>
      ${summaryCells}
    </tr>`;

    // 3. 底部固定核心 3 只（513100 / 513300 / 159509）未来 5 个交易日逐日预测列表（15 格 + 周五汇总行，与扇形图和 Tooltip 100% 同源）
    const tableBodyHtml = wf.dates.map((d, dIdx) => {
      const wDay = weekdayLabelOf(d);
      const cells = coreSeriesList.map((sObj, cIdx) => {
        const code = WEEK_CORE_CODES[cIdx];
        const labelForMobile = sObj ? `${sObj.name} (${code})` : code;
        const pt = sObj && Array.isArray(sObj.points) ? sObj.points[dIdx] : null;
        if (!sObj || sObj.status === 'insufficient' || !pt || pt.q50 == null) {
          return `<td class="etp-week-cell is-degraded" data-date="${esc(d)}" data-code="${esc(code)}" data-etf-label="${esc(labelForMobile)}" title="点击查看 ${esc(labelForMobile)} 未来一周预测折线图">
            <div class="wk-cell-top"><span class="wk-mid">—</span><span class="wk-badge is-degraded">样本不足·降级</span></div>
            <div class="wk-cell-sub">当日区间 — · 涨跌范围 — · 上涨概率 —</div>
          </td>`;
        }
        const pCls = probToneCls(pt.upProb);
        const lowChgCls = pt.chgLowPct > 0 ? 'tone-up' : (pt.chgLowPct < 0 ? 'tone-down' : 'tone-flat');
        const highChgCls = pt.chgHighPct > 0 ? 'tone-up' : (pt.chgHighPct < 0 ? 'tone-down' : 'tone-flat');
        const lowChgTxt = `${pt.chgLowPct >= 0 ? '+' : ''}${pt.chgLowPct.toFixed(2)}%`;
        const highChgTxt = `${pt.chgHighPct >= 0 ? '+' : ''}${pt.chgHighPct.toFixed(2)}%`;
        const ptChg = pointChgPct(sObj, dIdx);
        return `<td class="etp-week-cell" data-date="${esc(d)}" data-code="${esc(code)}" data-etf-label="${esc(labelForMobile)}" title="点击查看 ${esc(labelForMobile)} 未来一周预测折线图">
          <div class="wk-cell-top">
            <span class="wk-mid" title="预测中位点位 q50">¥${esc(fmtPrice(pt.q50))}</span>
            <span class="wk-chg-mid ${pctToneCls(ptChg)}" title="当日预测中位相对前一日基准的涨跌（首日相对 T 收盘，红涨绿跌）">${esc(fmtPct(ptChg, 2))}</span>
            <span class="wk-prob ${pCls}" title="上涨概率：当日预测中位高于前一日基准的校准概率（非涨跌幅）">上涨概率 ${esc(fmtProbPct(pt.upProb, 0))}</span>
            ${pt.status === 'degraded' ? '<span class="wk-badge is-degraded">降级</span>' : ''}
          </div>
          <div class="wk-cell-sub">
            <span class="wk-range" title="80% 校准预测区间 q10–q90">区间 ${esc(fmtPrice(pt.low))} – ${esc(fmtPrice(pt.high))}</span>
            <span class="wk-chg" title="当日区间相对前一日预测中位（首日相对 T 日收盘）涨跌范围">范围 <em class="${lowChgCls}">${esc(lowChgTxt)}</em> ~ <em class="${highChgCls}">${esc(highChgTxt)}</em></span>
          </div>
        </td>`;
      }).join('');
      return `<tr data-week-date="${esc(d)}">
        <td class="etp-week-date-td" title="点击查看核心 3 只未来一周预测折线图">
          <div class="wk-d-main">${esc(d)}</div>
          <div class="wk-d-sub">${esc(wDay)} · T+${dIdx + 1}（预测）</div>
        </td>
        ${cells}
      </tr>`;
    }).join('');

    const outlookModel = buildOutlookPointModel(wf, colorOf);
    outlookModel.width = Math.max(280, Math.round(hostW - 30));
    const outlookHtml = renderWeekOutlookHtml(wf, colorOf, outlookModel);
    const weekBodyHtml = `
          <div class="etp-week-head">
            <div class="etp-week-sub" id="etpWeekSub">预测窗口 ${esc(wf.dates[0])} → ${esc(wf.dates[wf.dates.length - 1])}（锚点 ${esc(wf.baseDate)} 收盘 · A 股交易日历跳过周末与法定节假日）· ${esc(btSummary)} · 涨概率/上涨概率为校准概率（0–100%，非涨跌幅）· 红涨绿跌</div>
          </div>
          ${outlookHtml}
          <details class="etp-fold etp-node-fold etp-week-table-card" id="etpWeekTableCard"${weekTableOpen ? ' open' : ''}>
            <summary class="etp-fold-summary">
              ${weekSummaryHtml('3-2', '未来一周核心 ETF 逐日预测列表（513100 国泰 / 513300 华夏 / 159509 纳指科技）', { titleClass: 'wk-card-title' })}
            </summary>
            <div class="etp-fold-body">
              <div class="etp-week-card-head">
                <span class="wk-card-meta">预测点位 = q50 中位 · 预测涨跌 = q50 相对前一日基准（首日相对 ${esc(wf.baseDate)} 收盘，汇总行相对锚点）· 当日区间 = q10–q90 (80% 覆盖率) · 上涨概率 = 校准概率（非涨跌幅）· 红涨绿跌 · 点击任意日期行（展开区间图并固定当天读数）或标的格（同时聚焦该 ETF）</span>
              </div>
              <details class="etp-fold etp-node-fold etp-week-chart-fold" id="etpWeekChartFold"${weekChartOpen ? ' open' : ''}>
                <summary class="etp-fold-summary etp-week-chart-toggle" id="etpWeekChartToggle" aria-expanded="${weekChartOpen}" aria-controls="etpWeekChartPanel" title="点击展开/收起未来一周核心 ETF 预测区间图">
                  ${weekSummaryHtml('3-2-1', '未来一周核心 ETF 预测区间图（横轴：日期 · 纵轴：各标的价格）', {
                    titleClass: 'wk-card-title',
                    closedHint: '已收起 · 点击展开区间图',
                    openHint: '已展开 · 点击收起区间图',
                  })}
                </summary>
                <div class="etp-week-chart-panel" id="etpWeekChartPanel" hidden></div>
              </details>
              <div class="etp-week-table-wrap">
                <table class="etp-week-table" id="etpWeekTable" aria-label="未来一周核心纳指ETF逐日点位与区间预测列表">
                  <thead>
                    <tr>
                      <th title="点击查看核心 3 只未来一周预测折线图">预测交易日</th>
                      ${coreSeriesList.map((sObj, idx) => {
                        const code = WEEK_CORE_CODES[idx];
                        const nm = sObj ? sObj.name : code;
                        const anc = sObj && sObj.anchor && sObj.anchor.price != null ? `锚点 ¥${fmtPrice(sObj.anchor.price)}` : '锚点 —';
                        return `<th data-code="${esc(code)}" title="点击查看 ${esc(nm)} (${esc(code)}) 未来一周预测折线图"><span class="etp-chart-dot" style="background:${esc(colorOf[code] || CORE_COLORS[code] || '#38bdf8')}"></span>${esc(nm)} (${esc(code)}) <small>${esc(anc)}</small></th>`;
                      }).join('')}
                    </tr>
                  </thead>
                  <tbody>${tableBodyHtml}${summaryRowHtml}</tbody>
                </table>
              </div>
              <div class="etp-week-disclaimer">${esc(wf.disclaimer)}</div>
            </div>
          </details>
          <details class="etp-fold etp-node-fold etp-week-more" id="etpWeekMore"${weekMoreOpen ? ' open' : ''}>
            <summary class="etp-fold-summary">
              ${weekSummaryHtml('3-3', '更多预测统计：区间扇形图 · 配对交叉概率 · 今日顶底概率')}
            </summary>
            <div class="etp-fold-body etp-week-more-body">
              <div class="etp-week-fans" id="etpWeekFans">${fanCardsHtml}</div>
              <div class="etp-week-mid">
                <div class="etp-week-cross-card">
                  <div class="etp-week-card-head">
                    <span class="wk-card-title">聚焦配对 5 日首次交叉概率（${esc(pairTitle)}）</span>
                    <span class="wk-card-meta">${esc(crossEndMeta)}</span>
                  </div>
                  ${renderCrossProbSvg(fwp, activePair, estMidW)}
                </div>
                <div class="etp-week-diag-card">
                  <div class="etp-week-card-head">
                    <span class="wk-card-title">今日阶段顶底 / 交叉实时条件概率与周五目标点位</span>
                    <span class="wk-card-meta">3 日 Embargo 无前视校准</span>
                  </div>
                  <div class="etp-week-diag-grid">
                    <div class="wk-diag-item"><span class="k">今日阶段触顶概率</span><span class="v">${esc(fmtProbPct(todayObj.topProb, 1))}</span></div>
                    <div class="wk-diag-item"><span class="k">今日阶段触底概率</span><span class="v">${esc(fmtProbPct(todayObj.bottomProb, 1))}</span></div>
                    <div class="wk-diag-item"><span class="k">次日收盘交叉概率</span><span class="v">${esc(fmtProbPct(todayObj.crossCloseProb, 1))}</span></div>
                    <div class="wk-diag-item"><span class="k">次日盘中触及交叉(BB)</span><span class="v">${esc(fmtProbPct(todayObj.crossIntradayProb != null ? todayObj.crossIntradayProb : (fwp && fwp.points && fwp.points[0] ? fwp.points[0].crossProbDaily : null), 1))}</span></div>
                    <div class="wk-diag-item"><span class="k">日内高低波幅 ≥1.2%</span><span class="v">${esc(fmtProbPct(todayObj.highLowProb, 0))}</span></div>
                    <div class="wk-diag-item is-wide"><span class="k">两两溢价差波动预测</span><span class="v">${esc(premDiagTxt)}</span></div>
                  </div>
                  <div class="etp-week-targets">${targetRowsHtml}</div>
                </div>
              </div>
            </div>
          </details>`;
    host.innerHTML = isTopWeek
      ? weekBodyHtml
      : `
      <details class="etp-fold etp-node-fold etp-week-module-fold" id="etpWeekModuleFold"${weekModuleOpen ? ' open' : ''}>
        <summary class="etp-fold-summary">
          ${weekSummaryHtml('3', '未来一周（5 个交易日）点位与涨跌预测', {
            titleClass: 'etp-week-title',
            pillHtml: '<span class="etp-week-pill">Split-Conformal 80% 区间校准</span>',
          })}
        </summary>
        <div class="etp-fold-body etp-week-module-body">${weekBodyHtml}</div>
      </details>`;

    updateWeekChartDom();
    bindWeekHover(host, wf, activePair);
    bindOutlookPointHover(host, outlookModel);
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
        <details class="etp-fold etp-node-fold etp-chart-fold" id="etpChartFold"${chartFoldOpen ? ' open' : ''}>
          <summary class="etp-fold-summary etp-chart-summary">
            ${nodeSummaryHtml('1', `近 ${fmtNum(histDays, 0)} 个交易日走势对比`, {
              titleClass: 'etp-chart-name',
              subHtml: '<span class="etp-chart-sub etp-node-sub" id="etpChartSub"></span>',
            })}
          </summary>
          <div class="etp-fold-body etp-chart-fold-body">
            <div class="etp-chart-head">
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
          </div>
        </details>
      </div>
      <div class="etp-project" id="etpProject" hidden>
              <details class="etp-fold etp-node-fold etp-project-fold" id="etpProjectFold"${projectFoldOpen ? ' open' : ''}>
                <summary class="etp-fold-summary">
                  ${nodeSummaryHtml('2', '多标的追赶与交叉预测', {
                    titleClass: 'etp-project-name',
                    subHtml: '<span class="etp-project-sub etp-node-sub" id="etpProjectSub"></span>',
                  })}
                </summary>
                <div class="etp-fold-body">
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
                  <div class="etp-project-forecast" id="etpProjForecast"></div>
                  <div class="etp-project-trends" id="etpProjectTrends"></div>
                  <div class="etp-project-chart" id="etpProjectBody"></div>
                  <div class="etp-project-note"><span>两两组合（追平时间最短、再相遇概率优先）</span><span id="etpProjectPairNote"></span></div>
                  <div class="etp-project-pairs" id="etpProjectPairs"></div>
                  <div class="etp-project-foot">模型口径：未来交易日严格按中国 A 股交易所日历跳过周末及法定节假日；历史触底/触顶直接基于两两相对价差序列去趋势回归残差 r_t = x_t − (α + βt) 的标准差 σR 运行对称波动率自适应 ZigZag（交换 A/B 拐点日期不变，反转阈值 max(1.15σR, min(1.8σΔr, 1.45σR), floor)、最小波段间隔 max(3, min(8, floor(n/35)))、显著度 ≥ 1.2，均为历史事后确认拐点），⬆️ 触底 / ⬇️ 触顶 锚定主体 A 曲线并附悬停 A-B 价差连线，◆ 相遇记录极值后关键回归；追平估算、未来 ${PROJ_HORIZON} 日再相遇概率与下一次相遇预测统一采用分层经验贝叶斯收缩 AR(1)/OU（同指数向 0.90 收缩、跨指数向 0.965 收缩，−0.40 ≤ φ &lt; 0.985 走均值回归、φ ≥ 0.985 走漂移随机游走）+ 800 对偶路径 Rao-Blackwellized Brownian Bridge 连续触及首达分布（预测区标注「OU 均值回归预测区（非历史数据）」）；未来一周（5 个交易日）价格点位 q50、80% 区间 q10–q90 与上涨概率由 640 日 Garman-Klass OHLC + 隔夜跳空 EWMA(λ=0.94) 波动率与 Walk-Forward Split-Conformal 样本外分位数校准生成，今日阶段顶/底条件概率采用 3 日 Embargo 无前视正则逻辑回归，非核心标的溢价波动在真实收盘 IOPV 快照不足 20 日时诚实降级。所有推算均为统计概率分布而非确定性目标价，仅供参考，不构成任何投资建议。</div>
                </div>
              </details>
      </div>
      ${externalWeekHost ? '' : '<div class="etp-week" id="etpWeekForecast"></div>'}`;

    const metaHtml = `<div class="etp-meta">共 ${esc(fmtNum(count, 0))} 只 · 行情时间 ${esc(quoteTxt)}（北京时间）· 数据源：${esc(sourceTxt)} · 随 /api/etf 每 15 分钟整点对齐刷新</div>`;
    const nodePrefix = (root.dataset && root.dataset.nodePrefix) || '';
    const headHtml = nodePrefix
      ? `<div class="etp-head etp-head-compact"><div class="etp-title-wrap">${metaHtml}</div><div class="etp-head-badges">${badges.join('')}</div></div>`
      : `<div class="etp-head">
        <div class="etp-title-wrap">
          <div class="etp-kicker">A-SHARE NASDAQ ETF PEERS · FULL UNIVERSE</div>
          <h2 class="etp-title">A 股纳指 ETF 全市场对比</h2>
          ${metaHtml}
        </div>
        <div class="etp-head-badges">${badges.join('')}</div>
      </div>`;
    root.innerHTML = `
      ${headHtml}
      ${chartHtml}
      <details class="etp-fold etp-node-fold etp-table-fold" id="etpTableFold"${tableBlockOpen ? ' open' : ''}>
        <summary class="etp-fold-summary">
          ${nodeSummaryHtml(externalWeekHost ? '3' : '4', '全市场汇总与对比表', {
            subHtml: '<span class="etp-node-sub">汇总 KPI · 快捷排序 · 12 列可排序对比表</span>',
          })}
        </summary>
        <div class="etp-fold-body etp-table-fold-body">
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
        </div>
      </details>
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
        (root.dataset && root.dataset.nodePrefix) || '',
        peers.updatedAt,
        peers.quoteAt,
        peers.stale,
        peers.source,
        sortKey,
        sortDir,
        peers.items.map((x) => [x.code, x.price, x.chgPct, x.chg1wPct, x.chg1mPct, x.chgYtdPct, x.periodBase && [x.periodBase.week, x.periodBase.month, x.periodBase.year], x.premiumPct, x.sharesYi, x.volumeWanLots, x.turnoverYi, x.turnoverRate]),
        peers.hist && Array.isArray(peers.hist.dates) ? [peers.hist.days, peers.hist.dates[0], peers.hist.dates[peers.hist.dates.length - 1]] : null,
        peers.projection ? [
          peers.projection.asOf,
          peers.projection.modelVersion,
          peers.projection.weekForecast && peers.projection.weekForecast.baseDate,
          peers.projection.weekForecast && peers.projection.weekForecast.history && peers.projection.weekForecast.history.updatedAt,
          peers.projection.weekForecast && peers.projection.weekForecast.history && Array.isArray(peers.projection.weekForecast.history.entries)
            ? peers.projection.weekForecast.history.entries.length : null,
        ] : null,
      ]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      lastData = data;
      render(data);
    } catch (e) {
      if (!lastData) root.innerHTML = '<div class="etp-empty">全市场纳指 ETF 数据暂不可用，请稍后刷新。</div>';
    }
  }

  window.setEtfPeersPrefix = function (prefix) {
    const p = prefix == null ? '' : String(prefix);
    if (((root.dataset && root.dataset.nodePrefix) || '') === p) return;
    root.dataset.nodePrefix = p;
    if (lastData) render(lastData);
  };

  window.repaintEtfPeers = function () {
    requestAnimationFrame(() => {
      const cf = $('etpChartFold');
      if (cf && cf.open) paintChart();
      if (weekChartOpen) updateWeekChartDom();
    });
  };

  function onPeersToggle(ev) {
    const t = ev.target;
    if (!t || !t.id) return;
    if (t.id === 'etfWeekCard') {
      if (t.open) requestAnimationFrame(() => { if (projInput) repaintProjection(); });
    } else if (t.id === 'etpChartFold') {
      chartFoldOpen = !!t.open;
      if (chartFoldOpen) requestAnimationFrame(() => { if ($('etpChartCard')) paintChart(); });
    } else if (t.id === 'etpProjectFold') {
      projectFoldOpen = !!t.open;
    } else if (t.id === 'etpWeekModuleFold') {
      weekModuleOpen = !!t.open;
    } else if (t.id === 'etpWeekOutlook') {
      outlookOpen = !!t.open;
    } else if (t.id === 'etpWeekMore') {
      weekMoreOpen = !!t.open;
    } else if (t.id === 'etpTableFold') {
      tableBlockOpen = !!t.open;
    } else if (t.id === 'etpWeekTableCard') {
      weekTableOpen = !!t.open;
    } else if (t.id === 'etpWeekChartFold') {
      const next = !!t.open;
      if (next === weekChartOpen) return;
      weekChartOpen = next;
      if (!weekChartOpen) {
        weekChartFocus = null;
        weekChartDate = null;
        clearWeekTableActive();
      }
      updateWeekChartDom();
    }
  }

  function onPeersClick(ev) {
    root.querySelectorAll('.etp-picker[open]').forEach((p) => {
      if (ev.target && !p.contains(ev.target)) p.open = false;
    });
    const wkLegend = ev.target && ev.target.closest ? ev.target.closest('.etp-week-chart-lg') : null;
    if (wkLegend) {
      const code = wkLegend.getAttribute('data-code');
      if (code) {
        weekChartFocus = weekChartFocus === code ? null : code;
        updateWeekChartDom();
      }
      return;
    }
    const wkCell = ev.target && ev.target.closest ? ev.target.closest('#etpWeekTable td, #etpWeekTable th') : null;
    if (wkCell) {
      const code = wkCell.getAttribute('data-code') || null;
      const row = wkCell.closest('tr');
      const date = wkCell.getAttribute('data-date') || (row && row.getAttribute('data-week-date')) || null;
      weekChartOpen = true;
      weekChartFocus = code;
      weekChartDate = date;
      clearWeekTableActive();
      if (row && row.parentNode && row.parentNode.tagName === 'TBODY') row.classList.add('is-active');
      wkCell.classList.add('is-active');
      updateWeekChartDom();
      const panel = $('etpWeekChartPanel');
      if (panel && typeof panel.scrollIntoView === 'function') panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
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
  }

  root.addEventListener('click', onPeersClick);
  if (externalWeekHost) externalWeekHost.addEventListener('click', onPeersClick);
  root.addEventListener('toggle', onPeersToggle, true);
  if (externalWeekCard) externalWeekCard.addEventListener('toggle', onPeersToggle, true);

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

  window.EtfStackChart = { render: renderOutlookPointSvg, bindHover: bindOutlookPointHover, coreColors: CORE_COLORS };
  window.refreshEtfPeers = refreshEtfPeers;
  refreshEtfPeers(false);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshEtfPeers(false);
  }, 60000);
})();
