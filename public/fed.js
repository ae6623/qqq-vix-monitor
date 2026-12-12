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

let snapshot = null;
let selectedKey = null;
let compareRangeMonths = 6;
let detailRangeMonths = 12;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('fedOverlayQQQ') !== '0'; } catch { /* 忽略 */ }

function renderVerdict(s) {
  const badge = $('fedVerdictBadge');
  const grid = $('fedVerdictGrid');
  const summaryEl = $('fedVerdictSummary');
  if (!badge || !grid || !summaryEl) return;
  const v = s.verdict;
  if (!v) {
    badge.className = 'fed-verdict-badge';
    badge.textContent = '数据不足';
    return;
  }
  badge.className = 'fed-verdict-badge' + (v.tone ? ' ' + v.tone : '');
  badge.textContent = v.verdict || '--';
  grid.innerHTML = (v.indicators || []).map((it) => {
    const t = it.tone || 'flat';
    return `<div class="fed-verdict-item ${t}">
      <div class="fed-verdict-item-head">
        <span class="fed-verdict-item-title">${it.title || ''}</span>
        <span class="fed-verdict-pill ${t}">${it.status || '--'}</span>
      </div>
      <div class="fed-verdict-metric">${it.metric || '--'}</div>
      <div class="fed-verdict-rule">${it.rule || ''}</div>
    </div>`;
  }).join('');
  summaryEl.className = 'fed-verdict-summary' + (v.tone ? ' ' + v.tone : '');
  summaryEl.textContent = v.conclusion || '';
}

function renderKpis(s) {
  const el = $('fedKpiGrid');
  if (!el) return;
  const p = s.policy || {};
  const tarTxt = p.targetLow != null && p.targetHigh != null ? `${fmtNum(p.targetLow, 2)}% – ${fmtNum(p.targetHigh, 2)}%` : '--';
  const zqCuts = p.zqCuts25;
  const cutsLabel = zqCuts == null ? '--'
    : zqCuts <= -0.2 ? `定价降息 ${Math.abs(zqCuts).toFixed(2)} 次 (25bp)`
      : zqCuts >= 0.2 ? `定价加息 ${zqCuts.toFixed(2)} 次 (25bp)` : '接近按兵不动';
  const sp2 = p.spread2yBp;
  const sp2Tone = sp2 == null ? '' : sp2 <= -12 ? 'up' : sp2 >= 15 ? 'down' : '';
  const zqTone = p.zqDiffBp == null ? '' : p.zqDiffBp <= -8 ? 'up' : p.zqDiffBp >= 15 ? 'down' : '';

  el.innerHTML = `
    <div class="fed-kpi">
      <div class="fed-kpi-label">联邦基金目标区间 / EFFR</div>
      <div class="fed-kpi-val">${tarTxt}</div>
      <div class="fed-kpi-sub">EFFR ${p.effr == null ? '--' : fmtNum(p.effr, 2) + '%'} · SOFR ${p.sofr == null ? '--' : fmtNum(p.sofr, 2) + '%'} · IORB ${p.iorb == null ? '--' : fmtNum(p.iorb, 2) + '%'}</div>
    </div>
    <div class="fed-kpi">
      <div class="fed-kpi-label">联邦基金期货（ZQ=F）隐含利率</div>
      <div class="fed-kpi-val ${zqTone}">${p.zqImplied == null ? '--' : fmtNum(p.zqImplied, 3) + '%'}</div>
      <div class="fed-kpi-sub">较 EFFR ${p.zqDiffBp == null ? '--' : (p.zqDiffBp > 0 ? '+' : '') + p.zqDiffBp + 'bp'} · <b>${cutsLabel}</b></div>
    </div>
    <div class="fed-kpi">
      <div class="fed-kpi-label">2Y 美债 − EFFR 利差</div>
      <div class="fed-kpi-val ${sp2Tone}">${sp2 == null ? '--' : (sp2 > 0 ? '+' : '') + sp2 + ' bp'}</div>
      <div class="fed-kpi-sub">2Y 美债 ${p.dgs2 == null ? '--' : fmtNum(p.dgs2, 2) + '%'} · 负值越大降息预期越强</div>
    </div>
    <div class="fed-kpi">
      <div class="fed-kpi-label">双重使命（CPI / 核心 PCE / 就业）</div>
      <div class="fed-kpi-val">${p.cpiYoy == null ? '--' : fmtNum(p.cpiYoy, 2) + '%'} <span style="font-size:12px;color:var(--muted)">CPI · 核心 ${p.coreCpiYoy == null ? '--' : fmtNum(p.coreCpiYoy, 2) + '%'}</span></div>
      <div class="fed-kpi-sub">核心PCE ${p.corePceYoy == null ? '--' : fmtNum(p.corePceYoy, 2) + '%'} · 非农 ${p.nfpMom == null ? '--' : (p.nfpMom > 0 ? '+' : '') + fmtNum(p.nfpMom, 0) + 'K'} · 失业率 ${p.unrate == null ? '--' : fmtNum(p.unrate, 1) + '%'}</div>
    </div>`;
}

function drawCurveChart(s) {
  const wrap = $('fedCurveWrap');
  if (!wrap) return;
  const pts = (s.curve || []).filter((p) => p.v != null);
  if (pts.length < 2) {
    wrap.innerHTML = '<div class="liq-chart-empty">暂无曲线数据</div>';
    return;
  }
  const effr = s.policy?.effr;
  const W = 520, H = 210, L = 48, R = 18, T = 16, B = 28;
  const vals = pts.map((p) => p.v);
  if (effr != null) vals.push(effr);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 0.5; min -= 0.5; }
  const pad = (max - min) * 0.15;
  min -= pad; max += pad;

  const X = (i) => L + (i / (pts.length - 1)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');

  wrap.innerHTML = `<div class="liq-chart-box">
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="短端政策预期曲线">
      ${[max, (max + min) / 2, min].map((v) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v.toFixed(2)}%</text>`;
      }).join('')}
      ${effr != null ? `<line x1="${L}" y1="${Y(effr).toFixed(1)}" x2="${W - R}" y2="${Y(effr).toFixed(1)}" stroke="#f5b942" stroke-width="1.2" stroke-dasharray="4 3"/>` : ''}
      <path d="${path}" fill="none" stroke="#38bdf8" stroke-width="2.2"/>
      ${pts.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.5" fill="#38bdf8"/>
        <text x="${X(i).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="liq-chart-xtick">${p.label}</text>
        <text x="${X(i).toFixed(1)}" y="${Math.max(12, Y(p.v) - 8).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="10">${p.v.toFixed(2)}</text>`).join('')}
    </svg>
  </div>`;
}

function drawCompareChart(s) {
  const wrap = $('fedCompareWrap');
  if (!wrap) return;
  const effr = s.compare?.effr || [];
  const dgs2 = s.compare?.dgs2 || [];
  const qqq = s.qqq || [];
  if (dgs2.length < 2) {
    wrap.innerHTML = '<div class="liq-chart-empty">暂无历史对比数据</div>';
    return;
  }

  const lastMs = Date.parse(dgs2[dgs2.length - 1].d + 'T00:00:00Z');
  const fromMs = compareRangeMonths ? lastMs - compareRangeMonths * 30.44 * 86400000 : -Infinity;
  const f = (arr) => arr.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs && Number.isFinite(p.v));
  const dWin = f(dgs2), eWin = f(effr), qWin = f(qqq);
  if (dWin.length < 2) return;

  const W = 540, H = 210, L = 48, R = qWin.length >= 2 ? 52 : 18, T = 16, B = 28;
  const t0 = Date.parse(dWin[0].d + 'T00:00:00Z');
  const t1 = Date.parse(dWin[dWin.length - 1].d + 'T00:00:00Z');
  const vals = [...dWin.map((p) => p.v), ...eWin.map((p) => p.v)];
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 0.5; min -= 0.5; }
  const pad = (max - min) * 0.1; min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const lineOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');

  let qLine = '', qTicks = '', qp = [];
  if (qWin.length >= 2) {
    const base = qWin[0].v;
    qp = qWin.map((p) => ({ d: p.d, close: p.v, cum: base ? (p.v / base - 1) * 100 : 0 }));
    let cmin = Math.min(...qp.map((x) => x.cum)), cmax = Math.max(...qp.map((x) => x.cum));
    if (cmax === cmin) { cmax += 1; cmin -= 1; }
    const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
    const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
    qLine = qp.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
    qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
  }

  wrap.innerHTML = `<div class="liq-chart-box">
    <div class="liq-chart-legend">
      <span><i style="background:#38bdf8"></i>2Y 美债</span>
      <span><i style="background:#f5b942"></i>EFFR</span>
      ${qLine ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
    </div>
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="2Y美债与EFFR及QQQ对比">
      ${[max, (max + min) / 2, min].map((v) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v.toFixed(2)}%</text>`;
      }).join('')}
      ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
      ${eWin.length >= 2 ? `<path d="${lineOf(eWin)}" fill="none" stroke="#f5b942" stroke-width="1.5" stroke-dasharray="4 2"/>` : ''}
      <path d="${lineOf(dWin)}" fill="none" stroke="#38bdf8" stroke-width="2"/>
      <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${dWin[0].d.slice(0, 7)}</text>
      <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${dWin[dWin.length - 1].d.slice(0, 7)}</text>
      ${qTicks}
      <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
      <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
    </svg>
    <div class="chart-tip"></div>
  </div>`;

  // 鼠标悬停 + 触摸滑动十字准星
  const box = wrap.querySelector('.liq-chart-box');
  const svg = box?.querySelector('svg');
  const hit = box?.querySelector('.liq-hit');
  const guide = box?.querySelector('.liq-chart-guide');
  const tip = box?.querySelector('.chart-tip');
  if (!svg || !hit || !guide || !tip) return;

  const xs = dWin.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
  const eMap = new Map(eWin.map((p) => [p.d, p.v]));
  const qMap = new Map(qp.map((p) => [p.d, p]));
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
    const mx = (px - rect.left) * (W / rect.width);
    let lo = 0, hi = xs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < mx) lo = mid + 1;
      else hi = mid;
    }
    let i = lo;
    if (i > 0 && Math.abs(xs[i - 1] - mx) < Math.abs(xs[i] - mx)) i--;
    const p = dWin[i];
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');

    if (p.d !== lastD) {
      lastD = p.d;
      const ev = eMap.get(p.d);
      const qpt = qMap.get(p.d);
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>2Y 美债：${fmtNum(p.v, 2)}%</div>
        ${ev != null ? `<div class="tt-row"><span class="tt-dot" style="background:#f5b942"></span>EFFR：${fmtNum(ev, 2)}%</div>` : ''}
        ${qpt ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qpt.close, 2)}（${pctStr(qpt.cum, 1)}）</div>` : ''}`;
      tipW = tip.offsetWidth || 165;
    }
    tip.classList.add('show');
    const leftPx = (sx / W) * rect.width;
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

function renderTable(s) {
  const tbody = $('fedTable');
  if (!tbody) return;
  const rows = s.indicators || [];
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="liq-loading">暂无数据</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((it) => {
    const tCls = it.trendScore >= 2 ? 'up' : it.trendScore <= -2 ? 'down' : 'flat';
    const unit = it.key === 'ICSA' || it.key === 'NFP' ? 'K' : '%';
    const d = it.key === 'ZQ_IMPLIED' ? 3 : it.key === 'ICSA' || it.key === 'UNRATE' ? 1 : it.key === 'NFP' ? 0 : 2;
    return `<tr class="liq-row${it.key === selectedKey ? ' selected' : ''}" data-key="${it.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${it.label}<div class="liq-code">${it.asOf || '--'}</div></td>
      <td data-label="类别"><span class="fed-cat-tag">${it.category}</span></td>
      <td data-label="最新"><span class="liq-val">${fmtNum(it.close, d)}${unit}</span></td>
      <td data-label="5日 / 20日"><span class="liq-chg ${toneCls(it.chg5dPct)}">${pctStr(it.chg5dPct, 2)}</span> / <span class="liq-chg ${toneCls(it.chg20dPct)}">${pctStr(it.chg20dPct, 2)}</span></td>
      <td data-label="趋势站位"><span class="fed-verdict-pill ${tCls}">${it.bias} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
      <td data-label="含义" class="liq-note">${it.note || ''}</td>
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
  for (const p of pts) for (const k of ['v', 'm20', 'm60']) if (Number.isFinite(p[k])) vals.push(p[k]);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 0.5; min -= 0.5; }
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
  const d = item.key === 'ZQ_IMPLIED' ? 3 : item.key === 'ICSA' || item.key === 'UNRATE' ? 1 : 2;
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
      ${hasQ ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
    </div>
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${item.label} 历史曲线">
      ${[max, (max + min) / 2, min].map((v) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${fmtNum(v, d)}</text>`;
      }).join('')}
      ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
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

  const unit = item.key === 'ICSA' || item.key === 'NFP' ? 'K' : '%';
  const d = item.key === 'ZQ_IMPLIED' ? 3 : item.key === 'ICSA' || item.key === 'UNRATE' ? 1 : item.key === 'NFP' ? 0 : 2;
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
      const qp = qMap ? qMap.get(p.d) : null;
      const qHtml = qp ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qp.close, 2)}（${pctStr(qp.cum, 1)} 累计）</div>` : '';
      const maHtml = ['m20', 'm60'].map((k, idx) => Number.isFinite(p[k]) ? `<span style="color:${['#f5b942', '#a78bfa'][idx]};margin-right:8px">MA${[20, 60][idx]} ${fmtNum(p[k], d)}${unit}</span>` : '').join('');
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${item.label}：${fmtNum(p.v, d)}${unit}</div>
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
  const item = (snapshot.indicators || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
    .map(([r, label]) => `<button type="button" data-dr="${r}" class="${detailRangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
  tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="6">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${item.label} · 历史趋势</div>
          <div class="liq-detail-sub">${item.category} · ${item.note || ''}</div>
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
  const el = $('fedTicker');
  if (!el) return;
  const p = s.policy || {};
  el.innerHTML = [
    `<span class="tkr-item">政策判定 <b>${s.verdict?.verdict || '--'}</b></span>`,
    p.effr != null ? `<span class="tkr-item">EFFR <b>${fmtNum(p.effr, 2)}%</b></span>` : '',
    p.zqImplied != null ? `<span class="tkr-item">ZQ隐含 <b>${fmtNum(p.zqImplied, 3)}%</b> (${p.zqDiffBp > 0 ? '+' : ''}${p.zqDiffBp}bp)</span>` : '',
    p.spread2yBp != null ? `<span class="tkr-item">2Y−EFFR <b class="${p.spread2yBp <= -12 ? 'tkr-up' : 'tkr-down'}">${p.spread2yBp > 0 ? '+' : ''}${p.spread2yBp}bp</b></span>` : '',
  ].filter(Boolean).join('');
}

function render(s) {
  snapshot = s;
  renderVerdict(s);
  renderKpis(s);
  drawCurveChart(s);
  drawCompareChart(s);
  renderTable(s);
  renderTicker(s);
  if (selectedKey && !(s.indicators || []).some((x) => x.key === selectedKey)) selectedKey = null;
  insertDetail();

  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false })
    : '美联储快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/fed' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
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
  const crb = e.target.closest('#fedCompareRange button');
  if (crb) {
    compareRangeMonths = Number(crb.dataset.r);
    document.querySelectorAll('#fedCompareRange button').forEach((b) => b.classList.toggle('on', b === crb));
    if (snapshot) drawCompareChart(snapshot);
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
  try { localStorage.setItem('fedOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
