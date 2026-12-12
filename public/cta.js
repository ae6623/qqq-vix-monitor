'use strict';

const $ = (id) => document.getElementById(id);

const fmtDate = (d) => {
  if (!d) return '';
  const [, m, day] = d.split('-');
  return `${Number(m)}/${Number(day)}`;
};

function fmtNum(n, d = 2) {
  if (n == null || Number.isNaN(n)) return '--';
  return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function priceDigits(v) {
  if (v == null) return 2;
  const a = Math.abs(v);
  if (a >= 1000) return 1;
  if (a >= 100) return 2;
  return 3;
}

function priceStr(v) {
  return v == null ? '--' : fmtNum(v, priceDigits(v));
}

function pctStr(v, digits = 2) {
  if (v == null) return '--';
  return `${v > 0 ? '+' : ''}${fmtNum(v, digits)}%`;
}

function signedStr(v, digits = 2) {
  if (v == null) return '--';
  const p = Math.pow(10, digits);
  const r = Math.round(v * p) / p;
  if (r === 0) return fmtNum(0, digits);
  return `${r > 0 ? '+' : ''}${fmtNum(r, digits)}`;
}

function actionTone(action) {
  if (!action) return '';
  if (action.includes('买入')) return 'up';
  if (action.includes('卖出')) return 'down';
  return 'flat';
}

function linkageTone(regime) {
  if (!regime) return '';
  if (regime === '顺风助涨' || regime === '回补托底') return 'up';
  if (regime === '共振杀跌' || regime === '被动压制') return 'down';
  if (regime === '数据不足') return '';
  return 'warn';
}

let snapshot = null;
let selectedKey = null;
let rangeMonths = 12;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('ctaOverlayQQQ') !== '0'; } catch { /* 隐私模式保持默认开 */ }

/* -------- 顶部：CTA 多空趋势判断 -------- */

function renderVerdict(s) {
  const badge = $('ctaVerdictBadge');
  const scoreEl = $('ctaVerdictScore');
  const grid = $('ctaVerdictGrid');
  const summaryEl = $('ctaVerdictSummary');
  if (!badge || !grid || !summaryEl) return;
  const j = s.trendJudgment;
  if (!j) {
    badge.className = 'cta-verdict-badge';
    badge.textContent = '数据不足';
    if (scoreEl) scoreEl.textContent = '方向票 --';
    grid.innerHTML = '<div class="liq-loading">暂无判定数据</div>';
    summaryEl.textContent = '';
    return;
  }
  badge.className = 'cta-verdict-badge' + (j.tone ? ' ' + j.tone : '');
  badge.textContent = j.verdict || '--';
  if (scoreEl) {
    const ds = j.dirScore;
    scoreEl.textContent = ds == null ? '方向票 --' : `方向票 ${ds > 0 ? '+' : ''}${ds} / 3`;
  }
  const items = Array.isArray(j.indicators) ? j.indicators : [];
  grid.innerHTML = items.map((it) => {
    const t = it.tone || 'flat';
    return `<div class="cta-verdict-item ${t}">
      <div class="cta-verdict-item-head">
        <span class="cta-verdict-item-title">${it.title || ''}</span>
        <span class="cta-verdict-pill ${t}">${it.status || '--'}</span>
      </div>
      <div class="cta-verdict-metric">${it.metric || '--'}</div>
      <div class="cta-verdict-rule">${it.rule || ''}</div>
    </div>`;
  }).join('');
  summaryEl.className = 'cta-verdict-summary' + (j.tone ? ' ' + j.tone : '');
  summaryEl.textContent = j.conclusion || '';
}

/* -------- 顶部趋势温度 -------- */

function regimeTone(regime) {
  if (!regime) return '';
  if (regime.includes('偏多')) return 'up';
  if (regime.includes('偏空')) return 'down';
  return 'warn';
}

function renderRegime(s) {
  const badge = $('ctaRegimeBadge');
  const note = $('ctaRegimeNote');
  const grid = $('ctaRegimeGrid');
  if (!badge || !note || !grid) return;
  const sum = s.summary || {};
  const tone = regimeTone(sum.regime);
  badge.className = 'cta-regime-badge' + (tone ? ' ' + tone : '');
  badge.textContent = sum.regime || '--';
  note.textContent = sum.regimeNote || '';

  const fb = $('ctaFlowBanner');
  if (fb) {
    const f = sum.equityFlow5d;
    const q = sum.qqqRet5dPct;
    const lg = sum.qqqRegime;
    const lTone = linkageTone(lg);
    const fTone = f == null ? '' : f > 0 ? 'up' : f < 0 ? 'down' : '';
    fb.className = 'cta-flow-banner' + (lTone ? ' ' + lTone : '');
    fb.innerHTML = `权益 CTA（ES + NQ）5日流向 <b class="${fTone}">${signedStr(f, 2)}</b><span class="cta-flow-tag">${sum.equitySignal || '--'}</span> · QQQ 5日 <b class="${q > 0 ? 'up' : q < 0 ? 'down' : ''}">${pctStr(q, 2)}</b> · 联动 <b>${lg || '--'}</b>`;
  }

  const score = sum.avgTrendScore;
  const scoreTone = score == null ? '' : score > 0 ? 'up' : score < 0 ? 'down' : '';
  const hy = s.macro?.hyOas;
  const d10 = s.macro?.dgs10;
  const boUp = (s.items || []).filter((x) => String(x.breakout55 || '').startsWith('向上')).length;
  const boDown = (s.items || []).filter((x) => String(x.breakout55 || '').startsWith('向下')).length;

  grid.innerHTML = `
    <div class="cta-stat">
      <div class="cta-stat-label">平均趋势分</div>
      <div class="cta-stat-value ${scoreTone}">${score == null ? '--' : (score > 0 ? '+' : '') + fmtNum(score, 2)}</div>
      <div class="cta-stat-sub">${sum.tracked || 0} 个品种 · 区间 −3 ~ +3</div>
    </div>
    <div class="cta-stat">
      <div class="cta-stat-label">方向分布</div>
      <div class="cta-stat-value"><span class="up">多 ${sum.longs ?? '--'}</span> <span class="down">空 ${sum.shorts ?? '--'}</span></div>
      <div class="cta-stat-sub">中性观望 ${sum.neutrals ?? '--'} 个</div>
    </div>
    <div class="cta-stat">
      <div class="cta-stat-label">突破通道</div>
      <div class="cta-stat-value">20日 <span class="up">↑${sum.breakoutsUp ?? 0}</span> · <span class="down">↓${sum.breakoutsDown ?? 0}</span></div>
      <div class="cta-stat-sub">55日 ↑${boUp} · ↓${boDown}</div>
    </div>
    <div class="cta-stat">
      <div class="cta-stat-label">宏观背景</div>
      <div class="cta-stat-value">HY ${hy ? fmtNum(hy.latest, 2) + '%' : '--'}</div>
      <div class="cta-stat-sub">${hy ? `HY OAS 5日 ${hy.change == null ? '--' : (hy.change > 0 ? '+' : '') + fmtNum(hy.change * 100, 0) + 'bp'}` : 'HY OAS 缺失'} · 10Y ${d10 ? fmtNum(d10.latest, 2) + '%' : '--'}</div>
    </div>`;
}

/* -------- 品种表 -------- */

function maChip(label, close, ma) {
  if (ma == null) return `<span>${label} --</span>`;
  const up = close > ma;
  return `<span>${label} <b class="${up ? 'up' : 'down'}">${up ? '↑' : '↓'}</b></span>`;
}

function rowHtml(item) {
  const scoreTone = item.trendScore > 0 ? 'up' : item.trendScore < 0 ? 'down' : '';
  const biasCls = item.bias === '趋势做多' ? 'up' : item.bias === '趋势做空' ? 'down' : 'flat';
  const chgTone = item.change5dPct == null ? '' : item.change5dPct > 0 ? 'up' : item.change5dPct < 0 ? 'down' : '';
  const boCls = String(item.breakout20 || '').startsWith('向上') ? 'up' : String(item.breakout20 || '').startsWith('向下') ? 'down' : 'flat';
  return `<tr class="liq-row${item.key === selectedKey ? ' selected' : ''}" data-key="${item.key}">
    <td class="liq-name cta-name"><span class="liq-caret">▸</span>${item.name}<div class="liq-code">${item.symbol} · ${item.assetClass}</div></td>
    <td data-label="最新"><span class="liq-val">${priceStr(item.close)}</span> <span class="liq-date">(${fmtDate(item.asOf)})</span></td>
    <td data-label="5日"><span class="liq-chg ${chgTone}">${pctStr(item.change5dPct, 2)}</span></td>
    <td data-label="趋势分 · 倾向">
      <span class="cta-score-tag ${scoreTone}">${item.trendScore > 0 ? '+' : ''}${item.trendScore}</span><span class="cta-bias ${biasCls}">${item.bias}</span>
      <div class="cta-ma-row">${maChip('MA20', item.close, item.ma20)}${maChip('MA60', item.close, item.ma60)}${maChip('MA120', item.close, item.ma120)}</div>
    </td>
    <td data-label="有效仓位 · 流向">
      <div class="cta-pos ${item.effectivePos > 0 ? 'up' : item.effectivePos < 0 ? 'down' : ''}">${signedStr(item.effectivePos, 2)}</div>
      <div class="cta-action ${actionTone(item.action)}">${item.action || '--'}</div>
      <div class="cta-driver">${item.driver || ''}</div>
    </td>
    <td data-label="波动 / 权重">
      <div class="cta-vol-main">σ ${item.annVolPct == null ? '--' : fmtNum(item.annVolPct, 2) + '%'}</div>
      <div class="cta-weight">权重 <b>${item.volWeight == null ? '--' : fmtNum(item.volWeight, 2) + '×'}</b></div>
    </td>
    <td data-label="20日突破">
      <div class="cta-bo ${boCls}">${item.breakout20 || '--'}</div>
      <div class="cta-bo-sub">20日高 ${priceStr(item.high20)} / 低 ${priceStr(item.low20)}</div>
    </td>
  </tr>`;
}

function renderTable(items) {
  const el = $('ctaTable');
  if (!el) return;
  el.innerHTML = items.length
    ? items.map(rowHtml).join('')
    : '<tr><td colspan="7" class="liq-loading">暂无数据</td></tr>';
}

function renderTicker(s) {
  const el = $('ctaTicker');
  if (!el) return;
  const sum = s.summary || {};
  const score = sum.avgTrendScore;
  const scoreTone = score == null ? '' : score > 0 ? 'tkr-up' : score < 0 ? 'tkr-down' : '';
  const hy = s.macro?.hyOas;
  const hyTone = hy && hy.change != null ? (hy.change > 0 ? 'tkr-up' : hy.change < 0 ? 'tkr-down' : '') : '';
  const parts = [
    `<span class="tkr-item">平均趋势分 <b>${score == null ? '--' : (score > 0 ? '+' : '') + fmtNum(score, 2)}</b> <span class="tkr-chg ${scoreTone}">${sum.regime || '--'}</span></span>`,
    `<span class="tkr-item">权益 CTA 5日流向 <b class="${sum.equityFlow5d > 0 ? 'tkr-up' : sum.equityFlow5d < 0 ? 'tkr-down' : ''}">${signedStr(sum.equityFlow5d, 2)}</b> <span class="tkr-chg">${sum.qqqRegime || '--'}</span></span>`,
    `<span class="tkr-item">多头 <b class="tkr-up">${sum.longs ?? '--'}</b> · 空头 <b class="tkr-down">${sum.shorts ?? '--'}</b></span>`,
    `<span class="tkr-item">20日突破 <b>↑${sum.breakoutsUp ?? 0} · ↓${sum.breakoutsDown ?? 0}</b></span>`,
    hy
      ? `<span class="tkr-item">HY OAS <b>${fmtNum(hy.latest, 2)}%</b> <span class="tkr-chg ${hyTone}">${hy.change == null ? '--' : (hy.change > 0 ? '+' : '') + fmtNum(hy.change * 100, 0) + 'bp'}</span></span>`
      : '',
  ].filter(Boolean);
  el.innerHTML = parts.join('');
}

/* -------- 图表 -------- */

function axisNum(v) {
  const a = Math.abs(v);
  if (a >= 1000) return Math.round(v).toLocaleString('zh-CN');
  if (a >= 100) return Number(v).toFixed(1);
  return Number(v).toFixed(2);
}

function chartGeom(item) {
  const hist = (item.hist || []).filter((p) => p && p.d != null && Number.isFinite(p.v));
  if (hist.length < 2) return null;
  const last = Date.parse(hist[hist.length - 1].d + 'T00:00:00Z');
  const from = rangeMonths ? last - rangeMonths * 30.44 * 86400000 : -Infinity;
  let pts = hist.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= from);
  if (pts.length < 2) pts = hist.slice(-2);

  const W = 640, H = 230, L = 64, T = 14, B = 28;
  const t0 = Date.parse(pts[0].d + 'T00:00:00Z');
  const t1 = Date.parse(pts[pts.length - 1].d + 'T00:00:00Z');

  const qSrc = overlayQQQ && snapshot && Array.isArray(snapshot.qqq) ? snapshot.qqq : null;
  const qPrevClose = new Map();
  if (qSrc) {
    let prev = null;
    for (const p of qSrc) {
      if (p && p.d != null && Number.isFinite(p.v)) {
        qPrevClose.set(p.d, prev);
        prev = p.v;
      }
    }
  }
  const qIn = qSrc
    ? qSrc.filter((p) => {
        const t = Date.parse(p.d + 'T00:00:00Z');
        return Number.isFinite(p.v) && t >= t0 && t <= t1;
      })
    : null;
  const hasQ = !!(qIn && qIn.length >= 2);
  const R = hasQ ? 64 : 18;

  const vals = [];
  for (const p of pts) {
    for (const k of ['v', 'm20', 'm60', 'm120']) {
      if (Number.isFinite(p[k])) vals.push(p[k]);
    }
  }
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  if (max === min) { max += 1; min -= 1; }
  const pad = (max - min) * 0.08;
  min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);

  let qqq = null;
  let axis = null;
  if (hasQ) {
    const base = qIn[0].v;
    const qpts = qIn.map((p) => {
      const prev = qPrevClose.get(p.d);
      const pct = Number.isFinite(prev) && prev ? (p.v / prev - 1) * 100 : 0;
      const cum = base ? (p.v / base - 1) * 100 : 0;
      return { d: p.d, close: p.v, pct, cum };
    });
    let cmin = Math.min(...qpts.map((p) => p.cum));
    let cmax = Math.max(...qpts.map((p) => p.cum));
    if (cmax === cmin) { cmax += 0.5; cmin -= 0.5; }
    const cpad = (cmax - cmin) * 0.08;
    cmin -= cpad; cmax += cpad;
    const CUMY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
    for (const p of qpts) {
      p.x = X(Date.parse(p.d + 'T00:00:00Z'));
      p.cy = CUMY(p.cum);
    }
    qqq = { pts: qpts };
    axis = { cmin, cmax, CUMY };
  }
  return { item, pts, W, H, L, R, T, B, t0, t1, min, max, X, Y, qqq, axis };
}

function linePath(pts, key, X, Y) {
  let d = '';
  let pen = false;
  for (const p of pts) {
    const v = p[key];
    const t = Date.parse(p.d + 'T00:00:00Z');
    if (!Number.isFinite(v)) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`;
    pen = true;
  }
  return d;
}

function chartSvg(item) {
  const g = chartGeom(item);
  if (!g) return '<div class="liq-chart-empty">暂无足够历史数据</div>';
  const { pts, W, H, L, R, T, B, t0, t1, min, max, X, Y, qqq, axis } = g;

  const closeLine = linePath(pts, 'v', X, Y);
  const ma20Line = linePath(pts, 'm20', X, Y);
  const ma60Line = linePath(pts, 'm60', X, Y);
  const ma120Line = linePath(pts, 'm120', X, Y);
  const area = `${closeLine} L${X(t1).toFixed(1)},${H - B} L${X(t0).toFixed(1)},${H - B} Z`;

  const grids = [max, (max + min) / 2, min].map((v) => {
    const y = Y(v).toFixed(1);
    return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
      <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${axisNum(v)}</text>`;
  }).join('');

  const qcLine = qqq
    ? qqq.pts.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.cy.toFixed(1)}`).join(' ')
    : '';
  const cTicks = axis
    ? [axis.cmax, (axis.cmax + axis.cmin) / 2, axis.cmin].map((v) => {
        const y = (axis.CUMY(v) + 3.5).toFixed(1);
        return `<text x="${W - 3}" y="${y}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`;
      }).join('')
    : '';

  const legendParts = ['<span><i></i>收盘</span>', '<span><i class="cta-legend-ma20"></i>MA20</span>', '<span><i class="cta-legend-ma60"></i>MA60</span>', '<span><i class="cta-legend-ma120"></i>MA120</span>'];
  if (qqq) legendParts.push('<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>');

  const xl = pts[0].d.slice(0, 7), xr = pts[pts.length - 1].d.slice(0, 7);
  const lp = pts[pts.length - 1];
  const tone = item.change5dPct == null ? '#38bdf8' : (item.change5dPct > 0 ? '#f87171' : '#34d399');
  return `<div class="liq-chart-box">
  <div class="liq-chart-legend">${legendParts.join('')}</div>
  <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${item.name} 历史曲线">
    <defs><linearGradient id="cta-lg-${item.key}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity=".18"/>
      <stop offset="100%" stop-color="#38bdf8" stop-opacity="0"/>
    </linearGradient></defs>
    ${grids}
    <path d="${area}" fill="url(#cta-lg-${item.key})"/>
    ${qcLine ? `<path d="${qcLine}" class="liq-chart-qqq-cum"/>` : ''}
    ${ma120Line ? `<path d="${ma120Line}" class="cta-chart-ma120"/>` : ''}
    ${ma60Line ? `<path d="${ma60Line}" class="cta-chart-ma60"/>` : ''}
    ${ma20Line ? `<path d="${ma20Line}" class="cta-chart-ma20"/>` : ''}
    <path d="${closeLine}" class="liq-chart-line"/>
    <circle cx="${X(t1).toFixed(1)}" cy="${Y(lp.v).toFixed(1)}" r="3.5" fill="${tone}"/>
    <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${xl}</text>
    <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${xr}</text>
    <text x="${W - R}" y="${Math.max(14, Y(lp.v) - 9).toFixed(1)}" text-anchor="end" class="liq-chart-last">${axisNum(lp.v)}</text>
    ${cTicks}
    <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
    <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
  </svg>
  <div class="chart-tip"></div>
</div>`;
}

function attachChartHover(box, item) {
  const svg = box.querySelector('svg');
  const hit = box.querySelector('.liq-hit');
  const guide = box.querySelector('.liq-chart-guide');
  const tip = box.querySelector('.chart-tip');
  const g = chartGeom(item);
  if (!svg || !hit || !guide || !tip || !g) return;

  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  const xs = g.pts.map((p) => g.X(Date.parse(p.d + 'T00:00:00Z')));
  const qxs = g.qqq ? g.qqq.pts.map((p) => p.x) : [];
  let tipW = 150;
  let lastKey = '';
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;

  const render = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = (pendingX - rect.left) * (g.W / rect.width);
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

    let qp = null;
    if (qxs.length) {
      let qlo = 0, qhi = qxs.length - 1;
      while (qlo < qhi) {
        const mid = (qlo + qhi) >> 1;
        if (qxs[mid] < mx) qlo = mid + 1;
        else qhi = mid;
      }
      if (qlo > 0 && Math.abs(qxs[qlo - 1] - mx) < Math.abs(qxs[qlo] - mx)) qlo--;
      qp = g.qqq.pts[qlo];
    }

    const key = p.d + '|' + p.v + '|' + (qp ? qp.d : '');
    if (key !== lastKey) {
      lastKey = key;
      const prev = i > 0 ? g.pts[i - 1] : null;
      let extra = '';
      if (prev && Number.isFinite(prev.v)) {
        const diff = p.v - prev.v;
        const col = diff >= 0 ? '#f87171' : '#34d399';
        extra = `<span style="color:${col};margin-left:6px">${diff >= 0 ? '+' : '−'}${fmtNum(Math.abs(diff), priceDigits(Math.abs(diff)))}</span>`;
      }
      let qHtml = '';
      if (qp) {
        const qcol = qp.pct >= 0 ? '#f87171' : '#34d399';
        qHtml = `<div class="tt-row"><span class="tt-dot" style="background:#f5b942"></span>QQQ：${fmtNum(qp.close, 2)} <span style="color:${qcol};margin-left:6px">${qp.pct >= 0 ? '+' : ''}${qp.pct.toFixed(2)}%（当日）</span><span style="color:#f87171;margin-left:8px">${qp.cum >= 0 ? '+' : ''}${qp.cum.toFixed(1)}%（累计）</span></div>`;
      }
      const maHtml = ['m20', 'm60', 'm120']
        .map((k, idx) => Number.isFinite(p[k])
          ? `<span style="color:${['#f5b942', '#a78bfa', '#64748b'][idx]};margin-left:8px">MA${[20, 60, 120][idx]} ${axisNum(p[k])}</span>`
          : '')
        .join('');
      tip.innerHTML = `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>${item.name}：${priceStr(p.v)}${extra}</div>
        <div class="tt-row" style="font-size:10.5px">${maHtml}</div>${qHtml}`;
      tipW = tip.offsetWidth || 150;
    }
    tip.classList.add('show');

    const leftPx = (sx / g.W) * rect.width;
    tip.style.left = Math.max(tipW / 2 + 2, Math.min(rect.width - tipW / 2 - 2, leftPx)) + 'px';
    tip.style.top = Math.max(34, Math.min(rect.height - 8, pendingY - rect.top - 8)) + 'px';
  };

  const schedule = (clientX, clientY) => {
    pendingX = clientX;
    pendingY = clientY;
    if (rafId) return;
    rafId = requestAnimationFrame(render);
  };

  const hide = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    guide.setAttribute('opacity', '0');
    tip.classList.remove('show');
  };

  hit.addEventListener('mousemove', (ev) => schedule(ev.clientX, ev.clientY), { passive: true });
  hit.addEventListener('mouseleave', hide);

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
    const dx = Math.abs(t.clientX - touchStart.x);
    const dy = Math.abs(t.clientY - touchStart.y);
    if (dx > dy && dx > 6) ev.preventDefault();
    schedule(t.clientX, t.clientY);
  }, { passive: false });
  hit.addEventListener('touchend', () => { touchStart = null; hide(); }, { passive: true });
  hit.addEventListener('touchcancel', () => { touchStart = null; hide(); }, { passive: true });
}

/* -------- 展开明细 -------- */

function detailHtml(item) {
  const hasHist = Array.isArray(item.hist) && item.hist.length >= 2;
  const ranges = hasHist
    ? [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
      .map(([r, label]) => `<button type="button" data-r="${r}" class="${rangeMonths === r ? 'on' : ''}">${label}</button>`).join('')
    : '';
  const chart = hasHist ? chartSvg(item) : '<div class="liq-chart-empty">暂无足够历史数据</div>';
  const distTone = item.distMa60Pct == null ? '' : item.distMa60Pct > 0 ? 'up' : item.distMa60Pct < 0 ? 'down' : '';
  const d20Tone = item.distMa20Pct == null ? '' : item.distMa20Pct > 0 ? 'up' : item.distMa20Pct < 0 ? 'down' : '';
  const f5Tone = item.flow5d == null ? '' : item.flow5d > 0 ? 'up' : item.flow5d < 0 ? 'down' : '';
  const posTone = item.effectivePos == null ? '' : item.effectivePos > 0 ? 'up' : item.effectivePos < 0 ? 'down' : '';
  const trigParts = [];
  if (item.distMa20Pct != null) {
    trigParts.push(`MA20 ${priceStr(item.ma20)}（${item.distMa20Pct >= 0 ? `再跌 ${fmtNum(item.distMa20Pct, 2)}%` : `已低 ${fmtNum(Math.abs(item.distMa20Pct), 2)}%`} 触及）`);
  }
  if (item.distMa60Pct != null) {
    trigParts.push(`MA60 ${priceStr(item.ma60)}（${item.distMa60Pct >= 0 ? `再跌 ${fmtNum(item.distMa60Pct, 2)}%` : `已低 ${fmtNum(Math.abs(item.distMa60Pct), 2)}%`} 触及）`);
  }
  const ql = item.qqqLinkage;
  const qlTone = ql ? linkageTone(ql.regime) : '';
  const trigger = trigParts.length
    ? `<div class="cta-trigger">趋势触发位：${trigParts.join(' · ')}。跌破 MA20 先丢 1 分趋势分，跌破 MA60 再丢 1 分，对应 CTA 机械减仓。</div>`
    : '';
  const link = ql
    ? `<div class="cta-linkage ${qlTone}">QQQ 联动：1日 ${pctStr(ql.qqqRet1dPct, 2)} · 5日 ${pctStr(ql.qqqRet5dPct, 2)} · 20日仓变相关性 ${ql.corr20d == null ? '--' : signedStr(ql.corr20d, 2)}${ql.regime ? ` · ${ql.regime}` : ''}</div>`
    : '';
  return `<tr class="liq-detail-row"><td colspan="7">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${item.name} · ${hasHist ? '价格与均线' : '指标说明'}</div>
          <div class="liq-detail-sub">${item.symbol} · ${item.assetClass} · 数据源 Yahoo Finance 日线</div>
        </div>
        ${ranges ? `<div class="liq-range">${ranges}</div>` : ''}
      </div>
      ${chart}
      <div class="cta-stats">
        <div class="cta-stat-cell"><div class="k">有效仓位</div><div class="v liq-chg ${posTone}">${signedStr(item.effectivePos, 2)}</div></div>
        <div class="cta-stat-cell"><div class="k">5日流向</div><div class="v liq-chg ${f5Tone}">${signedStr(item.flow5d, 2)}</div></div>
        <div class="cta-stat-cell"><div class="k">买卖动作</div><div class="v ${actionTone(item.action)}">${item.action || '--'}</div></div>
        <div class="cta-stat-cell"><div class="k">驱动</div><div class="v cta-stat-driver">${item.driver || '--'}</div></div>
        <div class="cta-stat-cell"><div class="k">距 MA20</div><div class="v liq-chg ${d20Tone}">${pctStr(item.distMa20Pct, 2)}</div></div>
        <div class="cta-stat-cell"><div class="k">距 MA60</div><div class="v liq-chg ${distTone}">${pctStr(item.distMa60Pct, 2)}</div></div>
        <div class="cta-stat-cell"><div class="k">MA20 / MA60</div><div class="v">${priceStr(item.ma20)} / ${priceStr(item.ma60)}</div></div>
        <div class="cta-stat-cell"><div class="k">ATR20</div><div class="v">${priceStr(item.atr20)}</div></div>
        <div class="cta-stat-cell"><div class="k">55日突破</div><div class="v">${item.breakout55 || '--'}</div></div>
        <div class="cta-stat-cell"><div class="k">5日涨跌 / 年化波动</div><div class="v">${pctStr(item.change5dPct, 2)} / ${item.annVolPct == null ? '--' : fmtNum(item.annVolPct, 2) + '%'}</div></div>
      </div>
      ${trigger}
      ${link}
    </div>
  </td></tr>`;
}

function insertDetail() {
  document.querySelectorAll('.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const item = (snapshot.items || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  tr.insertAdjacentHTML('afterend', detailHtml(item));
  const box = tr.nextElementSibling?.querySelector('.liq-chart-box');
  if (box) attachChartHover(box, item);
}

function selectRow(key) {
  selectedKey = selectedKey === key ? null : key;
  document.querySelectorAll('tr.liq-row').forEach((tr) => {
    tr.classList.toggle('selected', tr.dataset.key === selectedKey);
  });
  insertDetail();
}

/* -------- 渲染与加载 -------- */

function render(s) {
  snapshot = s;
  renderVerdict(s);
  renderRegime(s);
  renderTable(s.items || []);
  renderTicker(s);
  if (selectedKey && !(s.items || []).some((x) => x.key === selectedKey)) selectedKey = null;
  insertDetail();
  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false })
    : 'CTA 快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/cta' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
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
  const rb = e.target.closest('.liq-range button');
  if (rb) {
    rangeMonths = Number(rb.dataset.r);
    insertDetail();
    return;
  }
  const tr = e.target.closest('tr.liq-row');
  if (tr) selectRow(tr.dataset.key);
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
  try { localStorage.setItem('ctaOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
