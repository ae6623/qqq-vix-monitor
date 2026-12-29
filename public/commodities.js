(function () {
'use strict';

const { $, fmtNum, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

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
  renderVerdictCard({
    badgeId: 'commVerdictBadge',
    gridId: 'commVerdictGrid',
    summaryId: 'commVerdictSummary',
    prefix: 'comm-verdict',
    data: s.verdict,
  });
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
  const allMap = new Map();
  if (Array.isArray(s.qqq) && s.qqq.length >= 2) {
    allMap.set('QQQ', { label: 'QQQ', color: SERIES_COLORS.QQQ, width: 2.2, hist: s.qqq });
  }
  for (const it of s.items || []) {
    if (Array.isArray(it.hist) && it.hist.length >= 2) {
      allMap.set(it.key, { label: it.label, color: SERIES_COLORS[it.key] || '#94a3b8', width: 1.7, hist: it.hist });
    }
  }
  const chosen = [...activeSeries].map((k) => ({ key: k, ...allMap.get(k) })).filter((x) => x.hist);
  renderCompareChart($('commChartWrap'), chosen, {
    rangeMonths,
    W: 740,
    H: 260,
    showLegend: false,
    ariaLabel: '跨资产归一化累计涨跌对比',
  });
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
      <div class="ui-detail-chart-host"></div>
    </div>
  </td></tr>`);
  const host = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
  renderDetailChart(host, item, {
    rangeMonths: detailRangeMonths,
    overlayQQQ,
    qqq: snapshot.qqq,
    digits: item.digits ?? 2,
    showMa120: true,
    showDailyChg: true,
  });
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
    hg ? `<span class="tkr-item">铜 <b>$${fmtNum(hg.close, 3)}</b> <span class="tkr-chg ${hg.chg20dPct >= 0 ? 'tkr-up' : 'tkr-down'}">20日 ${pctStr(hg.chg20dPct, 1)}</span></span>` : '',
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
    ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
    : '大宗快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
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

document.addEventListener('site:moduleexpand', (e) => {
  const id = e.detail && e.detail.id;
  if (!snapshot) return;
  if (id === 'commOverlay') drawOverlayChart(snapshot);
  if (selectedKey) insertDetail();
});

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
})();
