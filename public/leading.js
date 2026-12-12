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
let semiRangeMonths = 6;
let detailRangeMonths = 12;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('leadingOverlayQQQ') !== '0'; } catch { /* 隐私模式默认开 */ }

/* -------- 顶部预判结论 -------- */

function renderVerdict(s) {
  const badge = $('leadVerdictBadge');
  const scoreEl = $('leadVerdictScore');
  const grid = $('leadVerdictGrid');
  const summaryEl = $('leadVerdictSummary');
  if (!badge || !grid || !summaryEl) return;
  const v = s.verdict;
  if (!v) {
    badge.className = 'lead-verdict-badge';
    badge.textContent = '数据不足';
    return;
  }
  badge.className = 'lead-verdict-badge' + (v.tone ? ' ' + v.tone : '');
  badge.textContent = v.verdict || '--';
  if (scoreEl) {
    const sc = v.score;
    scoreEl.textContent = sc == null ? '先行得分 --' : `先行得分 ${sc > 0 ? '+' : ''}${sc} / 4`;
  }
  grid.innerHTML = (v.indicators || []).map((it) => {
    const t = it.tone || 'flat';
    return `<div class="lead-verdict-item ${t}">
      <div class="lead-verdict-item-head">
        <span class="lead-verdict-item-title">${it.title || ''}</span>
        <span class="lead-verdict-pill ${t}">${it.status || '--'}</span>
      </div>
      <div class="lead-verdict-metric">${it.metric || '--'}</div>
      <div class="lead-verdict-rule">${it.rule || ''}</div>
    </div>`;
  }).join('');
  summaryEl.className = 'lead-verdict-summary' + (v.tone ? ' ' + v.tone : '');
  summaryEl.textContent = v.conclusion || '';
}

/* -------- 半导体专项监控（SOXX & SOXL） -------- */

function semiCardHtml(card) {
  const tCls = card.trendScore >= 2 ? 'up' : card.trendScore <= -2 ? 'down' : 'flat';
  const c1Cls = toneCls(card.chg1dPct);
  const c5Cls = toneCls(card.chg5dPct);
  const c20Cls = toneCls(card.chg20dPct);
  const d20Cls = toneCls(card.distMa20Pct);
  return `<div class="semi-stat-card ${card.key === 'SOXL' ? 'is-soxl' : ''}">
    <div class="semi-stat-top">
      <div>
        <div class="semi-stat-sym">${card.key}</div>
        <div class="semi-stat-name">${card.label}</div>
      </div>
      <span class="lead-verdict-pill ${tCls}">${card.bias} (${card.trendScore > 0 ? '+' : ''}${card.trendScore})</span>
    </div>
    <div class="semi-stat-price">$${fmtNum(card.close, 2)} <span class="semi-stat-1d ${c1Cls}">${pctStr(card.chg1dPct, 2)}</span></div>
    <div class="semi-stat-row">
      <span>5日 <b class="${c5Cls}">${pctStr(card.chg5dPct, 2)}</b></span>
      <span>20日 <b class="${c20Cls}">${pctStr(card.chg20dPct, 2)}</b></span>
      <span>距MA20 <b class="${d20Cls}">${pctStr(card.distMa20Pct, 2)}</b></span>
    </div>
    <div class="semi-stat-foot">20日年化波动 ${card.annVol20 == null ? '--' : fmtNum(card.annVol20, 1) + '%'} · MA20 $${fmtNum(card.ma20, 2)}</div>
  </div>`;
}

function drawSemiCompareChart(s) {
  const wrap = $('semiChartWrap');
  if (!wrap) return;
  const semi = s.semi || {};
  const soxx = semi.cards?.find((c) => c.key === 'SOXX')?.hist || [];
  const soxl = semi.cards?.find((c) => c.key === 'SOXL')?.hist || [];
  const qqq = s.qqq || [];
  if (soxx.length < 2 || qqq.length < 2) {
    wrap.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
    return;
  }

  const lastDate = qqq[qqq.length - 1].d;
  const lastMs = Date.parse(lastDate + 'T00:00:00Z');
  const fromMs = semiRangeMonths ? lastMs - semiRangeMonths * 30.44 * 86400000 : -Infinity;

  const filterWin = (arr) => arr.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
  const qWin = filterWin(qqq);
  const sxWin = filterWin(soxx);
  const slWin = filterWin(soxl);
  if (qWin.length < 2 || sxWin.length < 2) {
    wrap.innerHTML = '<div class="liq-chart-empty">窗口数据不足</div>';
    return;
  }

  const norm = (arr) => {
    const base = arr[0]?.v;
    return arr.map((p) => ({ d: p.d, close: p.v, pct: base ? (p.v / base - 1) * 100 : 0 }));
  };
  const qNorm = norm(qWin);
  const sxNorm = norm(sxWin);
  const slNorm = slWin.length >= 2 ? norm(slWin) : [];

  const W = 720, H = 240, L = 54, R = 18, T = 16, B = 28;
  const t0 = Date.parse(qNorm[0].d + 'T00:00:00Z');
  const t1 = Date.parse(qNorm[qNorm.length - 1].d + 'T00:00:00Z');
  const allPcts = [...qNorm, ...sxNorm, ...slNorm].map((p) => p.pct);
  let min = Math.min(...allPcts, 0);
  let max = Math.max(...allPcts, 0);
  if (max === min) { max += 5; min -= 5; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const pathOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.pct).toFixed(1)}`).join(' ');

  const grids = [max, 0, min].map((v) => {
    const y = Y(v).toFixed(1);
    return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid${v === 0 ? ' is-zero' : ''}"/>
      <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`;
  }).join('');

  wrap.innerHTML = `<div class="liq-chart-box">
    <div class="liq-chart-legend">
      <span><i style="background:#38bdf8"></i>SOXX（1x 半导体）</span>
      <span><i style="background:#f5b942"></i>SOXL（3x 半导体）</span>
      <span><i style="background:#f87171"></i>QQQ（纳指100）</span>
    </div>
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="SOXX SOXL QQQ 归一化累计涨跌对比">
      ${grids}
      ${slNorm.length ? `<path d="${pathOf(slNorm)}" fill="none" stroke="#f5b942" stroke-width="1.6" stroke-dasharray="4 2" opacity="0.9"/>` : ''}
      <path d="${pathOf(sxNorm)}" fill="none" stroke="#38bdf8" stroke-width="2"/>
      <path d="${pathOf(qNorm)}" fill="none" stroke="#f87171" stroke-width="1.8"/>
      <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${qNorm[0].d.slice(0, 7)}</text>
      <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${qNorm[qNorm.length - 1].d.slice(0, 7)}</text>
      <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
      <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
    </svg>
    <div class="chart-tip"></div>
  </div>`;

  // 悬停交互（rAF 合并）
  const box = wrap.querySelector('.liq-chart-box');
  const svg = box?.querySelector('svg');
  const hit = box?.querySelector('.liq-hit');
  const guide = box?.querySelector('.liq-chart-guide');
  const tip = box?.querySelector('.chart-tip');
  if (!svg || !hit || !guide || !tip) return;

  const sxMap = new Map(sxNorm.map((p) => [p.d, p]));
  const slMap = new Map(slNorm.map((p) => [p.d, p]));
  const xs = qNorm.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  let rafId = 0, px = 0, py = 0, lastD = '', tipW = 160;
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
    const qp = qNorm[i];
    const sx = xs[i];
    guide.setAttribute('x1', sx.toFixed(1));
    guide.setAttribute('x2', sx.toFixed(1));
    guide.setAttribute('opacity', '0.5');
    if (qp.d !== lastD) {
      lastD = qp.d;
      const sxp = sxMap.get(qp.d);
      const slp = slMap.get(qp.d);
      tip.innerHTML = `<div class="tt-date">${qp.d}</div>
        ${sxp ? `<div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>SOXX：$${fmtNum(sxp.close, 2)}（${pctStr(sxp.pct, 1)}）</div>` : ''}
        ${slp ? `<div class="tt-row"><span class="tt-dot" style="background:#f5b942"></span>SOXL：$${fmtNum(slp.close, 2)}（${pctStr(slp.pct, 1)}）</div>` : ''}
        <div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qp.close, 2)}（${pctStr(qp.pct, 1)}）</div>`;
      tipW = tip.offsetWidth || 160;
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

function renderSemi(s) {
  const semi = s.semi || {};
  const badge = $('semiSignalBadge');
  const banner = $('semiBanner');
  const grid = $('semiCardsGrid');
  if (badge) {
    badge.className = 'semi-signal-badge' + (semi.tone ? ' ' + semi.tone : '');
    badge.textContent = semi.signal || '--';
  }
  if (banner) {
    const r20 = semi.rel20d;
    const drag = semi.leverageDrag20d;
    banner.className = 'semi-banner' + (semi.tone ? ' ' + semi.tone : '');
    banner.innerHTML = `${semi.note || ''} <span class="semi-banner-metrics">｜ 5日超额 <b class="${toneCls(semi.rel5d)}">${pctStr(semi.rel5d, 2)}</b> · 20日超额 <b class="${toneCls(r20)}">${pctStr(r20, 2)}</b> · 5日领先相关性 <b>${semi.lead5dCorr == null ? '--' : fmtNum(semi.lead5dCorr, 2)}</b> · SOXL 20日波动损耗 <b class="${toneCls(drag)}">${pctStr(drag, 2)}</b></span>`;
  }
  if (grid) {
    grid.innerHTML = (semi.cards || []).map(semiCardHtml).join('');
  }
  drawSemiCompareChart(s);
}

/* -------- 广度与跨市场指标表 -------- */

function renderIndicators(s) {
  const tbody = $('leadIndTable');
  if (!tbody) return;
  const rows = s.indicators || [];
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="liq-loading">暂无数据</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((it) => {
    const tCls = it.trendScore >= 2 ? 'up' : it.trendScore <= -2 ? 'down' : 'flat';
    const c5Cls = toneCls(it.chg5dPct);
    const c20Cls = toneCls(it.chg20dPct);
    const valStr = it.key === 'DFII10' ? `${fmtNum(it.close, 2)}%` : fmtNum(it.close, it.key.includes('_') ? 4 : 2);
    return `<tr class="liq-row${it.key === selectedKey ? ' selected' : ''}" data-key="${it.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${it.label}<div class="liq-code">${it.asOf || '--'}</div></td>
      <td data-label="类别"><span class="lead-cat-tag">${it.category}</span></td>
      <td data-label="最新"><span class="liq-val">${valStr}</span></td>
      <td data-label="5日 / 20日"><span class="liq-chg ${c5Cls}">${pctStr(it.chg5dPct, 2)}</span> / <span class="liq-chg ${c20Cls}">${pctStr(it.chg20dPct, 2)}</span></td>
      <td data-label="趋势站位"><span class="lead-verdict-pill ${tCls}">${it.bias} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
      <td data-label="含义" class="liq-note">${it.note || ''}</td>
    </tr>`;
  }).join('');
}

/* -------- Mag7 矩阵 -------- */

function renderMag7(s) {
  const grid = $('mag7Grid');
  const chip = $('mag7SummaryChip');
  const list = s.mag7 || [];
  if (chip) {
    const a20 = list.filter((x) => x.distMa20Pct != null && x.distMa20Pct > 0).length;
    const a60 = list.filter((x) => x.distMa60Pct != null && x.distMa60Pct > 0).length;
    chip.textContent = `站上 MA20：${a20}/${list.length} · 站上 MA60：${a60}/${list.length}`;
  }
  if (!grid) return;
  grid.innerHTML = list.map((m) => {
    const tCls = m.trendScore >= 2 ? 'up' : m.trendScore <= -2 ? 'down' : 'flat';
    return `<div class="mag7-card ${tCls}">
      <div class="mag7-top">
        <span class="mag7-sym">${m.key}</span>
        <span class="lead-verdict-pill ${tCls}">${m.bias}</span>
      </div>
      <div class="mag7-name">${m.label}</div>
      <div class="mag7-price">$${fmtNum(m.close, 2)} <span class="${toneCls(m.chg5dPct)}">5日 ${pctStr(m.chg5dPct, 2)}</span></div>
      <div class="mag7-sub">20日 <b class="${toneCls(m.chg20dPct)}">${pctStr(m.chg20dPct, 2)}</b> · 距MA20 <b class="${toneCls(m.distMa20Pct)}">${pctStr(m.distMa20Pct, 2)}</b></div>
    </div>`;
  }).join('');
}

/* -------- 行展开详情（含均线与 QQQ 叠加） -------- */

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
  const lineOf = (key) => {
    let d = '', pen = false;
    for (const p of pts) {
      const v = p[key];
      if (!Number.isFinite(v)) { pen = false; continue; }
      d += `${pen ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(v).toFixed(1)}`;
      pen = true;
    }
    return d;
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
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${fmtNum(v, item.key.includes('_') ? 3 : 2)}</text>`;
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

  const d = item.key.includes('_') ? 3 : 2;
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
      const maHtml = ['m20', 'm60'].map((k, idx) => Number.isFinite(p[k]) ? `<span style="color:${['#f5b942', '#a78bfa'][idx]};margin-right:8px">MA${[20, 60][idx]} ${fmtNum(p[k], d)}</span>` : '').join('');
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${item.label}：${fmtNum(p.v, d)}</div>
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

/* -------- Ticker 与全局渲染 -------- */

function renderTicker(s) {
  const el = $('leadingTicker');
  if (!el) return;
  const v = s.verdict || {};
  const semi = s.semi || {};
  const sx = semi.cards?.find((c) => c.key === 'SOXX');
  const sl = semi.cards?.find((c) => c.key === 'SOXL');
  el.innerHTML = [
    `<span class="tkr-item">QQQ 预判 <b>${v.verdict || '--'}</b></span>`,
    sx ? `<span class="tkr-item">SOXX <b>$${fmtNum(sx.close, 2)}</b> <span class="tkr-chg ${sx.chg5dPct >= 0 ? 'tkr-up' : 'tkr-down'}">5日 ${pctStr(sx.chg5dPct, 2)}</span></span>` : '',
    sl ? `<span class="tkr-item">SOXL <b>$${fmtNum(sl.close, 2)}</b> <span class="tkr-chg ${sl.chg5dPct >= 0 ? 'tkr-up' : 'tkr-down'}">5日 ${pctStr(sl.chg5dPct, 2)}</span></span>` : '',
    `<span class="tkr-item">SOXX/QQQ 20日超额 <b class="${semi.rel20d >= 0 ? 'tkr-up' : 'tkr-down'}">${pctStr(semi.rel20d, 2)}</b></span>`,
  ].filter(Boolean).join('');
}

function render(s) {
  snapshot = s;
  renderVerdict(s);
  renderSemi(s);
  renderIndicators(s);
  renderMag7(s);
  renderTicker(s);
  if (selectedKey && !(s.indicators || []).some((x) => x.key === selectedKey)) selectedKey = null;
  insertDetail();

  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false })
    : '先行快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/leading' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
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
  const srb = e.target.closest('#semiRange button');
  if (srb) {
    semiRangeMonths = Number(srb.dataset.r);
    document.querySelectorAll('#semiRange button').forEach((b) => b.classList.toggle('on', b === srb));
    if (snapshot) drawSemiCompareChart(snapshot);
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
  try { localStorage.setItem('leadingOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
