// A 股全市场纳指 ETF 对比模块 · 纯工具/统计/几何函数（自 etf-peers.js 原样抽出，算法零改动）。
(function () {
  'use strict';

  const fmtPrice = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(3));
  const fmtPct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v))
    ? '—'
    : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(digits)}%`);
  const cleanZero = (v, eps = 1e-9) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.abs(n) < eps ? 0 : n;
  };

  const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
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

  function weekdayLabelOf(ymd) {
    const dt = Date.parse(`${ymd}T00:00:00Z`);
    if (!Number.isFinite(dt)) return '';
    return WEEKDAY_CN[new Date(dt).getUTCDay()] || '';
  }

  function fmtBeijing(iso) {
    if (!iso) return '--';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '--';
    const d = new Date(ms + 8 * 3600 * 1000);
    return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
  }

  window.EtfPeersUtils = {
    fmtBeijing, linReg, normCdf, nextCnTradingDates, sigmaROf, robustDiffStats, hash32, seededNormal, medianOfArr,
    estimateTextW, scaleForValues, clampNum, fmtProbPct, probToneCls, pctToneCls, stackPointVal, stackPointChg,
    stackValFmt, stackChgFmt, pointChgPct, pointCumChgPct, weekCumChgPct, directionOf, stackPanelLayout,
    stackContentTop, stackContentBottom, weekdayLabelOf, cleanZero,
  };
})();
