'use strict';
(function () {

const { $, fmtNum, pctStr, toneCls, renderVerdictCard, renderDetailChart, bindCrosshair } = window.UIKit;

let snapshot = null;
let selectedKey = null;
let compareRangeMonths = 6;
let detailRangeMonths = 12;
const MERGED = !!document.getElementById('liqLens');
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('fedOverlayQQQ') !== '0'; } catch { /* 忽略 */ }

function renderVerdict(s) {
  renderVerdictCard({
    badgeId: 'fedVerdictBadge',
    gridId: 'fedVerdictGrid',
    summaryId: 'fedVerdictSummary',
    prefix: 'fed-verdict',
    data: s.verdict,
  });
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
  const CZ = window.ChartZoom;
  const effr = s.policy?.effr;
  const baseKey = `fedcurve:${pts.length}:${pts.map((p) => p.label).join(',')}`;
  const st = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ) CZ.ensureBase(wrap, baseKey);
  const mp = 3;
  const xView = CZ ? CZ.view(pts.length, st, mp) : { vs: 0, ve: pts.length - 1, span: pts.length, zoom: 1 };
  const vis = pts.slice(xView.vs, xView.ve + 1);
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(st.yZoom) || 1)) : 1;
  const W = Math.max(520, Math.round(wrap.clientWidth || 520)), L = 48, R = 18, T = 16, B = 28;
  const H = Math.round(T + B + Math.max(60, 210 - T - B) * yZoom);
  const vals = vis.map((p) => p.v);
  if (effr != null) vals.push(effr);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 0.5; min -= 0.5; }
  const pad = (max - min) * 0.15;
  min -= pad; max += pad;

  const X = (i) => L + ((i - xView.vs) / Math.max(1, xView.ve - xView.vs)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const path = vis.map((p, j) => `${j ? 'L' : 'M'}${X(xView.vs + j).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';

  wrap.innerHTML = `${toolbarHtml}<div class="liq-chart-box">
    <svg class="liq-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="短端政策预期曲线">
      ${[max, (max + min) / 2, min].map((v) => {
        const y = Y(v).toFixed(1);
        return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
          <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v.toFixed(2)}%</text>`;
      }).join('')}
      ${effr != null ? `<line x1="${L}" y1="${Y(effr).toFixed(1)}" x2="${W - R}" y2="${Y(effr).toFixed(1)}" stroke="#f5b942" stroke-width="1.2" stroke-dasharray="4 3"/>` : ''}
      <path d="${path}" fill="none" stroke="#38bdf8" stroke-width="2.2"/>
      ${vis.map((p, j) => `<circle cx="${X(xView.vs + j).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.5" fill="#38bdf8"/>
        <text x="${X(xView.vs + j).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="liq-chart-xtick">${p.label}</text>
        <text x="${X(xView.vs + j).toFixed(1)}" y="${Math.max(12, Y(p.v) - 8).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="10">${p.v.toFixed(2)}</text>`).join('')}
    </svg>
  </div>`;
  if (CZ) {
    CZ.bind(wrap, {
      svgSelector: 'svg.liq-chart',
      hitSelector: 'svg.liq-chart',
      getTotal: () => pts.length,
      minPoints: mp,
      onChange: () => drawCurveChart(s),
    });
  }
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

  const CZ = window.ChartZoom;
  const baseKey = `fedcompare:${compareRangeMonths}:${dgs2.length}:${dWin[0].d}:${dWin[dWin.length - 1].d}`;
  const st = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ) CZ.ensureBase(wrap, baseKey);
  const mp = 6;
  const xView = CZ ? CZ.view(dWin.length, st, mp) : { vs: 0, ve: dWin.length - 1, span: dWin.length, zoom: 1 };
  const vs = xView.vs;
  const ve = xView.ve;
  const dVis = dWin.slice(vs, ve + 1);
  const visStartD = dVis[0].d, visEndD = dVis[dVis.length - 1].d;
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(st.yZoom) || 1)) : 1;
  const clipDates = (list) => {
    let a = list.findIndex((p) => p.d >= visStartD);
    if (a < 0) a = Math.max(0, list.length - 1);
    else if (a > 0) a -= 1;
    let b = list.length - 1;
    for (let k = list.length - 1; k >= 0; k--) {
      if (list[k].d <= visEndD) { b = k; break; }
    }
    if (b < list.length - 1) b += 1;
    return list.slice(a, b + 1);
  };
  const eVis = clipDates(eWin);
  const hasQ = qWin.length >= 2;

  const W = Math.max(540, Math.round(wrap.clientWidth || 540)), L = 48, R = hasQ ? 52 : 18, T = 16, B = 28;
  const H = Math.round(T + B + Math.max(60, 210 - T - B) * yZoom);
  const t0 = Date.parse(dVis[0].d + 'T00:00:00Z');
  const t1 = Date.parse(dVis[dVis.length - 1].d + 'T00:00:00Z');
  const vals = [...dVis.map((p) => p.v)];
  for (const p of eWin) {
    if (p.d >= visStartD && p.d <= visEndD) vals.push(p.v);
  }
  let min = Math.min(...vals), max = Math.max(...vals);
  if (max === min) { max += 0.5; min -= 0.5; }
  const pad = (max - min) * 0.1; min -= pad; max += pad;

  const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const lineOf = (arr) => arr.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');

  let qLine = '', qTicks = '', qp = [], qVis = [];
  if (hasQ) {
    const base = qWin[0].v;
    qp = qWin.map((p) => ({ d: p.d, close: p.v, cum: base ? (p.v / base - 1) * 100 : 0 }));
    qVis = clipDates(qp);
    const qStrict = qp.filter((p) => p.d >= visStartD && p.d <= visEndD);
    const qRange = qStrict.length ? qStrict : qVis;
    let cmin = Math.min(...qRange.map((x) => x.cum)), cmax = Math.max(...qRange.map((x) => x.cum));
    if (cmax === cmin) { cmax += 1; cmin -= 1; }
    const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
    const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
    qLine = qVis.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
    qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
  }

  const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
  wrap.innerHTML = `${toolbarHtml}<div class="liq-chart-box">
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
      ${eVis.length >= 2 ? `<path d="${lineOf(eVis)}" fill="none" stroke="#f5b942" stroke-width="1.5" stroke-dasharray="4 2"/>` : ''}
      <path d="${lineOf(dVis)}" fill="none" stroke="#38bdf8" stroke-width="2"/>
      <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${dVis[0].d.slice(0, 7)}</text>
      <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${dVis[dVis.length - 1].d.slice(0, 7)}</text>
      ${qTicks}
      <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
      <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
    </svg>
    <div class="chart-tip"></div>
  </div>`;

  const xs = dVis.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
  const eMap = new Map(eWin.map((p) => [p.d, p.v]));
  const qMap = new Map(qp.map((p) => [p.d, p]));
  bindCrosshair(wrap.querySelector('.liq-chart-box'), {
    W,
    xs,
    onIndex: (i) => {
      const p = dVis[i];
      const ev = eMap.get(p.d);
      const qpt = qMap.get(p.d);
      return `<div class="tt-date">${p.d}</div>
        <div class="tt-row"><span class="tt-dot" style="background:#38bdf8"></span>2Y 美债：${fmtNum(p.v, 2)}%</div>
        ${ev != null ? `<div class="tt-row"><span class="tt-dot" style="background:#f5b942"></span>EFFR：${fmtNum(ev, 2)}%</div>` : ''}
        ${qpt ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${fmtNum(qpt.close, 2)}（${pctStr(qpt.cum, 1)}）</div>` : ''}`;
    },
  });
  if (CZ) {
    CZ.bind(wrap, {
      svgSelector: 'svg.liq-chart',
      hitSelector: '.liq-hit',
      getTotal: () => dWin.length,
      minPoints: mp,
      onChange: () => drawCompareChart(s),
    });
  }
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

function insertDetail() {
  document.querySelectorAll('#fedTable tr.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const item = (snapshot.indicators || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`#fedTable tr.liq-row[data-key="${selectedKey}"]`);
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
      <div class="ui-detail-chart-host"></div>
    </div>
  </td></tr>`);
  const host = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
  renderDetailChart(host, item, {
    rangeMonths: detailRangeMonths,
    overlayQQQ,
    qqq: snapshot.qqq,
    digits: item.key === 'ZQ_IMPLIED' ? 3 : item.key === 'ICSA' || item.key === 'UNRATE' ? 1 : item.key === 'NFP' ? 0 : 2,
    unit: item.key === 'ICSA' || item.key === 'NFP' ? 'K' : '%',
  });
}

function renderTicker(s) {
  const el = $('fedTicker');
  if (!el) return;
  const p = s.policy || {};
  el.innerHTML = [
    `<span class="tkr-item">政策判定 <b>${s.verdict?.verdict || '--'}</b></span>`,
    p.effr != null ? `<span class="tkr-item">EFFR <b>${fmtNum(p.effr, 2)}%</b></span>` : '',
    p.zqImplied != null ? `<span class="tkr-item">ZQ隐含 <b>${fmtNum(p.zqImplied, 3)}%</b> <span class="tkr-chg ${p.zqDiffBp > 0 ? 'tkr-up' : p.zqDiffBp < 0 ? 'tkr-down' : ''}">(${p.zqDiffBp > 0 ? '+' : ''}${p.zqDiffBp}bp)</span></span>` : '',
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

  if (!MERGED) {
    const stale = s.stale;
    $('livePill').classList.toggle('stale', !!stale);
    $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
    $('asof').textContent = stale
      ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
      : '美联储快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
    $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
  }
}

async function load(force) {
  try {
    const r = await fetch('/api/fed' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    render(s);
  } catch (e) {
    if (!MERGED) {
      $('livePill').classList.add('stale');
      $('liveText').textContent = '连接失败';
      $('asof').textContent = String(e.message || e);
    }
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
  const tr = e.target.closest('#fedTable tr.liq-row');
  if (tr) {
    selectedKey = selectedKey === tr.dataset.key ? null : tr.dataset.key;
    document.querySelectorAll('#fedTable tr.liq-row').forEach((row) => row.classList.toggle('selected', row.dataset.key === selectedKey));
    insertDetail();
  }
});

document.addEventListener('site:moduleexpand', (e) => {
  const id = e.detail && e.detail.id;
  if (!snapshot || (id !== 'fedPricing' && id !== 'fedMission')) return;
  drawCurveChart(snapshot);
  drawCompareChart(snapshot);
  if (selectedKey) insertDetail();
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

})();
