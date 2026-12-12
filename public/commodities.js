'use strict';

const $ = (id) => document.getElementById(id);

function fmtNum(n, d = 2) {
  if (n == null || Number.isNaN(n)) return '--';
  return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function pctStr(v, d = 2) {
  if (v == null || Number.isNaN(v)) return '--';
  return `${v > 0 ? '+' : ''}${fmtNum(v, d)}%`;
}

function toneCls(v) {
  if (v == null || v === 0) return '';
  return v > 0 ? 'up' : 'down';
}

const SERIES_COLORS = {
  QQQ: '#f87171',
  CL: '#38bdf8',
  GC: '#f5b942',
  SI: '#cbd5e1',
  HG: '#fb923c',
  BZ: '#22d3ee',
  RB: '#60a5fa',
  HO: '#818cf8',
  PL: '#a78bfa',
  PA: '#e879f9',
  NG: '#34d399',
};

let snapshot = null;
let selectedKey = null;
let rangeMonths = 6;
let detailRangeMonths = 12;
let overlayQQQ = true;
const activeSeries = new Set(['QQQ', 'CL', 'GC', 'SI']);

try { overlayQQQ = localStorage.getItem('commOverlayQQQ') !== '0'; } catch { /* 忽略 */ }

function renderVerdict(s) {
  const badge = $('commVerdictBadge');
  const grid = $('commVerdictGrid');
  const summaryEl = $('commVerdictSummary');
  if (!badge || !grid || !summaryEl) return;
  const v = s.verdict;
  if (!v) {
    badge.className = 'comm-verdict-badge';
    badge.textContent = '数据不足';
    return;
  }
  badge.className = 'comm-verdict-badge' + (v.tone ? ' ' + v.tone : '');
  badge.textContent = v.verdict || '--';
  grid.innerHTML = (v.indicators || []).map((it) => {
    const t = it.tone || 'flat';
    return `<div class="comm-verdict-item ${t}">
      <div class="comm-verdict-item-head">
        <span class="comm-verdict-item-title">${it.title || ''}</span>
        <span class="comm-verdict-pill ${t}">${it.status || '--'}</span>
      </div>
      <div class="comm-verdict-metric">${it.metric || '--'}</div>
      <div class="comm-verdict-rule">${it.rule || ''}</div>
    </div>`;
  }).join('');
  summaryEl.className = 'comm-verdict-summary' + (v.tone ? ' ' + v.tone : '');
  summaryEl.textContent = v.conclusion || '';
}

function renderSeriesPills(s) {
  const el = $('commSeriesPills');
  if (!el) return;
  const pool = [
    { key: 'QQQ', label: 'QQQ（纳指100）' },
    ...(s.items || []).map((x) => ({ key: x.key, label: x.label })),
  ];
  el.innerHTML = pool.map((p) => {
    const on = activeSeries.has(p.key);
    const col = SERIES_COLORS[p.key] || '#94a3b8';
    return `<button type="button" class="comm-series-pill${on ? ' on' : ''}" data-series="${p.key}">
      <i style="background:${col}"></i><span>${p.label}</span>
    </button>`;
  }).join('');
}

function drawOverlayChart(s) {
  const wrap = $('commChartWrap');
  if (!wrap) return;
  const allMap = new Map();
  if (Array.isArray(s.qqq) && s.qqq.length >= 2) {
    allMap.set('QQQ', { label: 'QQQ', color: SERIES_COLORS.QQQ, hist: s.qqq });
  }
  for (const it of s.items || []) {
    if (Array.isArray(it.hist) && it.hist.length >= 2) {
      allMap.set(it.key, { label: it.label, color: SERIES_COLORS[it.key] || '#94a3b8', hist: it.hist });
    }
  }

  const chosen = [...activeSeries].map((k) => ({ key: k, ...allMap.get(k) })).filter((x) => x.hist);
  if (!chosen.length) {
    wrap.innerHTML = '<div class="liq-chart-empty">请至少选择一个品种</div>';
    return;
  }

  const qBase = s.qqq || chosen[0].hist;
  const lastMs = Date.parse(qBase[qBase.length - 1].d + 'T00:00:00Z');
  const fromMs = rangeMonths ? lastMs - rangeMonths * 30.44 * 86400000 : -Infinity;

  const seriesList = chosen.map((c) => {
    const win = c.hist.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs && Number.isFinite(p.v));
    if (win.length < 2) return null;
    const base = win[0].v;
    const pts = win.map((p) => ({ d: p.d, close: p.v, pct: base ? (p.v / base - 1) * 100 : 0 }));
    return { key: c.key, label: c.label, color: c.color, pts };
  }).filter(Boolean);

  if (!seriesList.length) {
    wrap.innerHTML = '<div class="liq-chart-empty">当前窗口数据不足</div>';
    return;
  }

  const W = 740, H = 260, L = 54, R = 18, T = 16, B = 28;
  const allDates = seriesList[0].pts.map((p) => p.d);
  const t0 = Date.parse(allDates[0] + 'T00:00:00Z');
  const t1 = Date.parse(allDates[allDates.length - 1] + 'T00:00:00Z');

  const allPcts = seriesList.flatMap((sr) => sr.pts.map((p) => p.pct));
  let min = Math.min(...allPcts, 0);
  let max = Math.max(...allPcts, 0);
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

  const paths = seriesList.map((sr) => {
    const w = sr.key === 'QQQ' ? '2.2' : '1.7';
    return `<path d="${pathOf(sr.pts)}" fill="none" stroke="${sr.color}" stroke-width="${w}" opacity="0.95"/>`;
  }).join('');

  wrap.innerHTML = `<div class="liq-chart-box">
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="大宗商品与 QQQ 归一化累计涨跌叠加">
      ${grids}
      ${paths}
      <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${allDates[0].slice(0, 7)}</text>
      <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${allDates[allDates.length - 1].slice(0, 7)}</text>
      <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
      <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
    </svg>
    <div class="chart-tip"></div>
  </div>`;

  const box = wrap.querySelector('.liq-chart-box');
  const svg = box?.querySelector('svg');
  const hit = box?.querySelector('.liq-hit');
  const guide = box?.querySelector('.liq-chart-guide');
  const tip = box?.querySelector('.chart-tip');
  if (!svg || !hit || !guide || !tip) return;

  const refPts = seriesList[0].pts;
  const xs = refPts.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
  const maps = seriesList.map((sr) => ({
    label: sr.label,
    color: sr.color,
    byDate: new Map(sr.pts.map((p) => [p.d, p])),
  }));

  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  let rafId = 0, px = 0, py = 0, lastD = '', tipW = 175;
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
    const d = refPts[i].d;
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');

    if (d !== lastD) {
      lastD = d;
      const rowsHtml = maps.map((m) => {
        const pt = m.byDate.get(d);
        if (!pt) return '';
        return `<div class="tt-row"><span class="tt-dot" style="background:${m.color}"></span>${m.label}：${fmtNum(pt.close, 2)}（${pctStr(pt.pct, 1)}）</div>`;
      }).filter(Boolean).join('');
      tip.innerHTML = `<div class="tt-date">${d}</div>${rowsHtml}`;
      tipW = tip.offsetWidth || 175;
    }
    tip.classList.add('show');
    const leftPx = (sx / W) * rect.width;
    tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
    tip.style.top = Math.max(34, Math.min(rect.height - 8, py - rect.top - 8)) + 'px';
  };
  hit.addEventListener('mousemove', (e) => {
    px = e.clientX; py = e.clientY;
    if (!rafId) rafId = requestAnimationFrame(renderTip);
  }, { passive: true });
  const hideTip = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    guide.setAttribute('opacity', '0');
    tip.classList.remove('show');
  };
  hit.addEventListener('mouseleave', hideTip);
  let touchStart = null;
  hit.addEventListener('touchstart', (ev) => {
    const t = ev.touches[0];
    if (!t) return;
    touchStart = { x: t.clientX, y: t.clientY };
    refreshRect();
    px = t.clientX; py = t.clientY;
    if (!rafId) rafId = requestAnimationFrame(renderTip);
  }, { passive: true });
  hit.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    if (!t || !touchStart) return;
    if (Math.abs(t.clientX - touchStart.x) > Math.abs(t.clientY - touchStart.y) && Math.abs(t.clientX - touchStart.x) > 6) ev.preventDefault();
    px = t.clientX; py = t.clientY;
    if (!rafId) rafId = requestAnimationFrame(renderTip);
  }, { passive: false });
  hit.addEventListener('touchend', () => { touchStart = null; hideTip(); }, { passive: true });
  hit.addEventListener('touchcancel', () => { touchStart = null; hideTip(); }, { passive: true });
}

function renderRatios(s) {
  const el = $('commRatiosGrid');
  if (!el) return;
  const list = s.ratios || [];
  if (!list.length) {
    el.innerHTML = '<div class="liq-loading">暂无宏观比值数据</div>';
    return;
  }
  el.innerHTML = list.map((r) => {
    const pct = r.pctRank ?? 50;
    const zStr = r.zScore == null ? '--' : `${r.zScore > 0 ? '+' : ''}${fmtNum(r.zScore, 2)}`;
    return `<div class="comm-ratio-card">
      <div class="comm-ratio-head">
        <span class="comm-ratio-name">${r.name}</span>
        <span class="comm-ratio-pct">分位 <b>${r.pctRank == null ? '--' : r.pctRank + '%'}</b> · Z <b>${zStr}</b></span>
      </div>
      <div class="comm-ratio-val">${fmtNum(r.value, r.key === 'HG_GC' ? 3 : 2)}
        <span class="comm-ratio-chg ${toneCls(r.chg20dPct)}">20日 ${pctStr(r.chg20dPct, 2)}</span>
      </div>
      <div class="comm-ratio-bar"><div class="comm-ratio-fill" style="width:${Math.max(4, Math.min(100, pct))}%"></div></div>
      <div class="comm-ratio-range">2年区间 ${fmtNum(r.min2y, 2)} ~ ${fmtNum(r.max2y, 2)}</div>
      <div class="comm-ratio-interp">${r.interpretation}</div>
    </div>`;
  }).join('');
}

function rsiBadge(rsi) {
  if (rsi == null) return '--';
  const cls = rsi >= 70 ? 'up' : rsi <= 30 ? 'down' : 'flat';
  const tag = rsi >= 70 ? '超买' : rsi <= 30 ? '超卖' : '中性';
  return `<span class="comm-verdict-pill ${cls}">${fmtNum(rsi, 1)} · ${tag}</span>`;
}

function renderTable(s) {
  const tbody = $('commTable');
  if (!tbody) return;
  const items = s.items || [];
  if (!items.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="liq-loading">暂无数据</td></tr>';
    return;
  }
  tbody.innerHTML = items.map((it) => {
    const tCls = it.trendScore >= 2 ? 'up' : it.trendScore <= -2 ? 'down' : 'flat';
    const d = it.digits ?? 2;
    const pos52 = it.pos52 ?? 50;
    return `<tr class="liq-row${it.key === selectedKey ? ' selected' : ''}" data-key="${it.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${it.label}<div class="liq-code">${it.symbol} · ${it.category} · ${it.asOf || '--'}</div></td>
      <td data-label="最新价"><span class="liq-val">${fmtNum(it.close, d)}</span> <span class="liq-date">${it.unit || ''}</span></td>
      <td data-label="1日 / 5日 / 20日 / YTD">
        <div class="comm-perf-grid">
          <span>1D <b class="${toneCls(it.chg1dPct)}">${pctStr(it.chg1dPct, 1)}</b></span>
          <span>5D <b class="${toneCls(it.chg5dPct)}">${pctStr(it.chg5dPct, 1)}</b></span>
          <span>20D <b class="${toneCls(it.chg20dPct)}">${pctStr(it.chg20dPct, 1)}</b></span>
          <span>YTD <b class="${toneCls(it.ytdPct)}">${pctStr(it.ytdPct, 1)}</b></span>
        </div>
      </td>
      <td data-label="RSI(14)">${rsiBadge(it.rsi14)}</td>
      <td data-label="52周区间位置">
        <div class="comm-w52-wrap">
          <div class="comm-w52-bar"><div class="comm-w52-dot" style="left:${Math.max(4, Math.min(96, pos52))}%"></div></div>
          <div class="comm-w52-txt">${fmtNum(it.low52, d)} – ${fmtNum(it.high52, d)} (${pos52}%)</div>
        </div>
      </td>
      <td data-label="趋势站位"><span class="comm-verdict-pill ${tCls}">${it.bias} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
      <td data-label="QQQ相关性 (20D/60D)">${it.corrQqq20d == null ? '--' : fmtNum(it.corrQqq20d, 2)} / ${it.corrQqq60d == null ? '--' : fmtNum(it.corrQqq60d, 2)}</td>
    </tr>`;
  }).join('');
}

function detailChartGeom(item) {
  const hist = (item.hist || []).filter((p) => p && p.d != null && Number.isFinite(p.v));
  if (hist.length < 2) return null;
  const lastMs = Date.parse(hist[hist.length - 1].d + 'T00:00:00Z');
  const fromMs = detailRangeMonths ? lastMs - detailRangeMonths * 30.44 * 86400000 : -Infinity;
  let pts = hist.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
  if (pts.length < 2) pts = hist.slice(-2);

  const W = 640, H = 220, L = 60, T = 14, B = 28;
  const t0 = Date.parse(pts[0].d + 'T00:00:00Z');
  const t1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');
  const qSrc = overlayQQQ && snapshot?.qqq ? snapshot.qqq : null;
  const qIn = qSrc ? qSrc.filter((p) => {
    const t = Date.parse(p.d + 'T00:00:00Z');
    return Number.isFinite(p.v) && t >= t0 && t <= t1;
  }) : null;
  const hasQ = !!(qIn && qIn.length >= 2);
  const R = hasQ ? 58 : 18;

  const vals = [];
  for (const p of pts) for (const k of ['v', 'm20', 'm60', 'm120']) if (Number.isFinite(p[k])) vals.push(p[k]);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 1; min -= 1; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  let qp = null, cmin = 0, cmax = 0, CY = null;
  if (hasQ) {
    const base = qIn[0].v;
    qp = qIn.map((p) => ({ d: p.d, close: p.v, cum: base ? (p.v / base - 1) * 100 : 0 }));
    cmin = Math.min(...qp.map((x) => x.cum));
    cmax = Math.max(...qp.map((x) => x.cum));
    if (cmax === cmin) { cmax += 1; cmin -= 1; }
    const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
    CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
    for (const p of qp) p.x = X(Date.parse(p.d + 'T00:00:00Z'));
  }
  return { item, pts, W, H, L, R, T, B, min, max, X, Y, hasQ, qp, cmin, cmax, CY };
}

function detailChartSvg(item) {
  const g = detailChartGeom(item);
  if (!g) return '<div class="liq-chart-empty">暂无足够历史数据</div>';
  const { pts, W, H, L, R, T, B, min, max, X, Y, hasQ, qp, cmin, cmax, CY } = g;
  const d = item.digits ?? 2;
  const lineOf = (key) => {
    let pStr = '', pen = false;
    for (const p of pts) {
      const v = p[key];
      if (!Number.isFinite(v)) { pen = false; continue; }
      pStr += `${pen ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(v).toFixed(1)}`;
      pen = true;
    }
    return pStr;
  };
  const qLine = hasQ ? qp.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ') : '';
  const qTicks = hasQ
    ? [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('')
    : '';

  return `<div class="liq-chart-box">
    <div class="liq-chart-legend">
      <span><i></i>${item.label}</span>
      <span><i style="background:#f5b942"></i>MA20</span>
      <span><i style="background:#a78bfa"></i>MA60</span>
      <span><i style="background:#64748b"></i>MA120</span>
      ${hasQ ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
    </div>
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${item.label} 历史曲线">
      ${[max, (max + min) / 2, min].map((v) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${fmtNum(v, d)}</text>`;
      }).join('')}
      ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
      <path d="${lineOf('m120')}" fill="none" stroke="#64748b" stroke-width="1.1" opacity="0.8"/>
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
}

function attachDetailHover(box, item) {
  const g = detailChartGeom(item);
  const svg = box?.querySelector('svg');
  const hit = box?.querySelector('.liq-hit');
  const guide = box?.querySelector('.liq-chart-guide');
  const tip = box?.querySelector('.chart-tip');
  if (!g || !svg || !hit || !guide || !tip) return;

  const d = item.digits ?? 2;
  const xs = g.pts.map((p) => g.X(Date.parse(p.d + 'T00:00:00Z')));
  const qMap = g.qp ? new Map(g.qp.map((p) => [p.d, p])) : null;
  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  let rafId = 0, px = 0, py = 0, lastD = '', tipW = 165;
  const renderTip = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = (px - rect.left) * (g.W / rect.width);
    let lo = 0, hi = xs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < mx) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;
    const p = g.pts[i];
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');

    if (p.d !== lastD) {
      lastD = p.d;
      const prev = i > 0 ? g.pts[i - 1] : null;
      const chg = prev && prev.v ? (p.v / prev.v - 1) * 100 : null;
      const col = chg == null ? '#cbd5e1' : chg >= 0 ? '#f87171' : '#34d399';
      const qp = qMap ? qMap.get(p.d) : null;
      const qHtml = qp
        ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qp.close, 2)}（${pctStr(qp.cum, 1)} 累计）</div>`
        : '';
      const maHtml = ['m20', 'm60', 'm120']
        .map((k, idx) => Number.isFinite(p[k]) ? `<span style="color:${['#f5b942', '#a78bfa', '#94a3b8'][idx]};margin-right:8px">MA${[20, 60, 120][idx]} ${fmtNum(p[k], d)}</span>` : '')
        .join('');
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${item.label}：${fmtNum(p.v, d)} <span style="color:${col};margin-left:6px">${chg == null ? '' : pctStr(chg, 2)}</span></div>
        <div class="tt-row" style="font-size:10.5px">${maHtml}</div>${qHtml}`;
      tipW = tip.offsetWidth || 165;
    }
    tip.classList.add('show');
    const leftPx = (sx / g.W) * rect.width;
    tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
    tip.style.top = Math.max(34, Math.min(rect.height - 8, py - rect.top - 8)) + 'px';
  };
  const schedule = (x, y) => { px = x; py = y; if (!rafId) rafId = requestAnimationFrame(renderTip); };
  const hideTip = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    guide.setAttribute('opacity', '0');
    tip.classList.remove('show');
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
    if (Math.abs(t.clientX - touchStart.x) > Math.abs(t.clientY - touchStart.y) && Math.abs(t.clientX - touchStart.x) > 6) ev.preventDefault();
    schedule(t.clientX, t.clientY);
  }, { passive: false });
  hit.addEventListener('touchend', () => { touchStart = null; hideTip(); }, { passive: true });
  hit.addEventListener('touchcancel', () => { touchStart = null; hideTip(); }, { passive: true });
}

function insertDetail() {
  document.querySelectorAll('.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const item = (snapshot.items || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
    .map(([r, label]) => `<button type="button" data-dr="${r}" class="${detailRangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
  tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="7">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${item.label} · 均线与 QQQ 叠加</div>
          <div class="liq-detail-sub">${item.symbol} · ${item.category} · 20日年化波动 ${item.annVol20 == null ? '--' : fmtNum(item.annVol20, 1) + '%'}</div>
        </div>
        <div class="liq-range">${ranges}</div>
      </div>
      ${detailChartSvg(item)}
    </div>
  </td></tr>`);
  const box = tr.nextElementSibling?.querySelector('.liq-chart-box');
  if (box) attachDetailHover(box, item);
}

function renderTicker(s) {
  const el = $('commTicker');
  if (!el) return;
  const items = s.items || [];
  const cl = items.find((x) => x.key === 'CL');
  const gc = items.find((x) => x.key === 'GC');
  const si = items.find((x) => x.key === 'SI');
  const hg = items.find((x) => x.key === 'HG');
  el.innerHTML = [
    cl ? `<span class="tkr-item">WTI <b>$${fmtNum(cl.close, 2)}</b> <span class="tkr-chg ${cl.chg20dPct >= 0 ? 'tkr-up' : 'tkr-down'}">20日 ${pctStr(cl.chg20dPct, 1)}</span></span>` : '',
    gc ? `<span class="tkr-item">黄金 <b>$${fmtNum(gc.close, 1)}</b> <span class="tkr-chg ${gc.chg20dPct >= 0 ? 'tkr-up' : 'tkr-down'}">20日 ${pctStr(gc.chg20dPct, 1)}</span></span>` : '',
    si ? `<span class="tkr-item">白银 <b>$${fmtNum(si.close, 2)}</b> <span class="tkr-chg ${si.chg20dPct >= 0 ? 'tkr-up' : 'tkr-down'}">20日 ${pctStr(si.chg20dPct, 1)}</span></span>` : '',
    hg ? `<span class="tkr-item">铜 <b>$${fmtNum(hg.close, 3)}</b></span>` : '',
  ].filter(Boolean).join('');
}

function render(s) {
  snapshot = s;
  renderVerdict(s);
  renderSeriesPills(s);
  drawOverlayChart(s);
  renderRatios(s);
  renderTable(s);
  renderTicker(s);
  if (selectedKey && !(s.items || []).some((x) => x.key === selectedKey)) selectedKey = null;
  insertDetail();

  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false })
    : '大宗快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/commodities' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    render(s);
  } catch (e) {
    $('livePill').classList.add('stale');
    $('liveText').textContent = '连接失败';
    $('asof').textContent = String(e.message || e);
  }
}

document.addEventListener('click', (e) => {
  const sp = e.target.closest('.comm-series-pill');
  if (sp) {
    const k = sp.dataset.series;
    if (activeSeries.has(k) && activeSeries.size > 1) activeSeries.delete(k);
    else activeSeries.add(k);
    if (snapshot) {
      renderSeriesPills(snapshot);
      drawOverlayChart(snapshot);
    }
    return;
  }
  const crb = e.target.closest('#commRange button');
  if (crb) {
    rangeMonths = Number(crb.dataset.r);
    document.querySelectorAll('#commRange button').forEach((b) => b.classList.toggle('on', b === crb));
    if (snapshot) drawOverlayChart(snapshot);
    return;
  }
  const drb = e.target.closest('.liq-range button[data-dr]');
  if (drb) {
    detailRangeMonths = Number(drb.dataset.dr);
    insertDetail();
    return;
  }
  const tr = e.target.closest('tr.liq-row');
  if (tr) {
    selectedKey = selectedKey === tr.dataset.key ? null : tr.dataset.key;
    document.querySelectorAll('tr.liq-row').forEach((row) => row.classList.toggle('selected', row.dataset.key === selectedKey));
    insertDetail();
  }
});

$('refreshBtn').addEventListener('click', () => {
  $('refreshBtn').classList.add('spin');
  load(true).finally(() => $('refreshBtn').classList.remove('spin'));
});

const qqqToggleEl = $('qqqToggle');
function syncQqqToggle() {
  if (qqqToggleEl) qqqToggleEl.setAttribute('aria-pressed', overlayQQQ ? 'true' : 'false');
}
syncQqqToggle();
qqqToggleEl?.addEventListener('click', () => {
  overlayQQQ = !overlayQQQ;
  try { localStorage.setItem('commOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
