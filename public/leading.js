'use strict';
(function () {

const { $, fmtNum, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

let snapshot = null;
let selectedKey = null;
let semiRangeMonths = 6;
let detailRangeMonths = 12;
let selectedMagKey = null;
let mag7RangeMonths = 12;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('leadingOverlayQQQ') !== '0'; } catch { /* 隐私模式默认开 */ }

const stylePanel = window.MarketPanels ? window.MarketPanels.mountStyle('leadStyle') : null;

async function loadStyle(force) {
  if (!stylePanel) return;
  try {
    const r = await fetch('/api/institutional' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    stylePanel.render(s);
  } catch { /* 风格因子面板失败不影响主页面 */ }
}

function renderVerdict(s) {
  const sc = s.verdict?.score;
  renderVerdictCard({
    badgeId: 'leadVerdictBadge',
    scoreId: 'leadVerdictScore',
    gridId: 'leadVerdictGrid',
    summaryId: 'leadVerdictSummary',
    prefix: 'lead-verdict',
    data: s.verdict,
    scoreText: sc == null ? '先行得分 --' : `先行得分 ${sc > 0 ? '+' : ''}${sc} / 4`,
  });
}

function semiCardHtml(card) {
  const tCls = card.trendScore >= 2 ? 'up' : card.trendScore <= -2 ? 'down' : 'flat';
  const extraCls = card.key === 'SOXL' ? ' is-soxl' : (card.key === 'MU' || card.key === 'NVDA') ? ' is-comp' : '';
  return `<div class="semi-stat-card${extraCls}">
    <div class="semi-stat-top">
      <div>
        <div class="semi-stat-sym">${card.key}</div>
        <div class="semi-stat-name">${card.label}</div>
      </div>
      <span class="lead-verdict-pill ${tCls}">${card.bias} (${card.trendScore > 0 ? '+' : ''}${card.trendScore})</span>
    </div>
    <div class="semi-stat-price">$${fmtNum(card.close, 2)} <span class="semi-stat-1d ${toneCls(card.chg1dPct)}">${pctStr(card.chg1dPct, 2)}</span></div>
    <div class="semi-stat-row">
      <span>5日 <b class="${toneCls(card.chg5dPct)}">${pctStr(card.chg5dPct, 2)}</b></span>
      <span>20日 <b class="${toneCls(card.chg20dPct)}">${pctStr(card.chg20dPct, 2)}</b></span>
      <span>距MA20 <b class="${toneCls(card.distMa20Pct)}">${pctStr(card.distMa20Pct, 2)}</b></span>
    </div>
    <div class="semi-stat-foot">20日年化波动 ${card.annVol20 == null ? '--' : fmtNum(card.annVol20, 1) + '%'} · MA20 $${fmtNum(card.ma20, 2)}</div>
  </div>`;
}

function drawSemiCompareChart(s) {
  const semi = s.semi || {};
  const soxx = semi.cards?.find((c) => c.key === 'SOXX')?.hist || [];
  const soxl = semi.cards?.find((c) => c.key === 'SOXL')?.hist || [];
  const mu = semi.cards?.find((c) => c.key === 'MU')?.hist || [];
  const nvda = semi.cards?.find((c) => c.key === 'NVDA')?.hist || [];
  const qqq = s.qqq || [];
  const lines = [
    { key: 'QQQ', label: 'QQQ（纳指100）', shortLabel: 'QQQ', color: '#f87171', width: 1.8, prefix: '$', hist: qqq },
    { key: 'SOXX', label: 'SOXX（1x 半导体）', shortLabel: 'SOXX', color: '#38bdf8', width: 2.0, prefix: '$', hist: soxx },
    { key: 'SOXL', label: 'SOXL（3x 半导体）', shortLabel: 'SOXL', color: '#f5b942', width: 1.6, dash: '4 2', prefix: '$', hist: soxl },
    { key: 'MU', label: 'MU（美光）', shortLabel: 'MU', color: '#a78bfa', width: 1.4, prefix: '$', hist: mu },
    { key: 'NVDA', label: 'NVDA（英伟达）', shortLabel: 'NVDA', color: '#f472b6', width: 1.4, prefix: '$', hist: nvda },
  ].filter((l) => l.hist && l.hist.length);
  renderCompareChart($('semiChartWrap'), lines, {
    rangeMonths: semiRangeMonths,
    H: 240,
    showLegend: true,
    ariaLabel: 'SOXX SOXL MU NVDA QQQ 归一化累计涨跌对比',
  });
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
  if (grid) grid.innerHTML = (semi.cards || []).map(semiCardHtml).join('');
  const linkGrid = $('semiLinkageGrid');
  if (linkGrid) {
    const rows = semi.linkage || [];
    linkGrid.innerHTML = rows.length ? rows.map((it) => `<div class="semi-link-card">
      <div class="semi-link-head">
        <span class="semi-link-sym">${it.key}</span>
        <span class="semi-link-name">${it.name}</span>
        <span class="lead-verdict-pill flat">${it.level || '联动'}</span>
      </div>
      <div class="semi-link-main">与 SOXX 60日相关性 <b>${fmtNum(it.corrSoxx60, 2)}</b> · 与 SOXL 60日相关性 <b>${fmtNum(it.corrSoxl60, 2)}</b></div>
      <div class="semi-link-sub">5日相对SOXX <b class="${toneCls(it.rel5d)}">${pctStr(it.rel5d, 2)}</b> · 20日相对SOXX <b class="${toneCls(it.rel20d)}">${pctStr(it.rel20d, 2)}</b></div>
    </div>`).join('') : '<div class="liq-loading">暂无联动数据</div>';
  }
  drawSemiCompareChart(s);
}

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
    const valStr = it.key === 'DFII10' ? `${fmtNum(it.close, 2)}%` : fmtNum(it.close, it.key.includes('_') ? 4 : 2);
    return `<tr class="liq-row${it.key === selectedKey ? ' selected' : ''}" data-key="${it.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${it.label}<div class="liq-code">${it.asOf || '--'}</div></td>
      <td data-label="类别"><span class="lead-cat-tag">${it.category}</span></td>
      <td data-label="最新"><span class="liq-val">${valStr}</span></td>
      <td data-label="5日 / 20日"><span class="liq-chg ${toneCls(it.chg5dPct)}">${pctStr(it.chg5dPct, 2)}</span> / <span class="liq-chg ${toneCls(it.chg20dPct)}">${pctStr(it.chg20dPct, 2)}</span></td>
      <td data-label="趋势站位"><span class="lead-verdict-pill ${tCls}">${it.bias} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
      <td data-label="含义" class="liq-note">${it.note || ''}</td>
    </tr>`;
  }).join('');
}

function renderMag7(s) {
  const grid = $('mag7Grid');
  const chip = $('mag7SummaryChip');
  const list = s.mag7 || [];
  if (chip) {
    const a20 = list.filter((x) => x.distMa20Pct != null && x.distMa20Pct > 0).length;
    const a60 = list.filter((x) => x.distMa60Pct != null && x.distMa60Pct > 0).length;
    chip.textContent = `Mag7+MU · 站上 MA20：${a20}/${list.length} · 站上 MA60：${a60}/${list.length}`;
  }
  if (!grid) return;
  const sel = list.some((m) => m.key === selectedMagKey) ? selectedMagKey : null;
  selectedMagKey = sel;
  grid.innerHTML = list.map((m) => {
    const tCls = m.trendScore >= 2 ? 'up' : m.trendScore <= -2 ? 'down' : 'flat';
    const on = m.key === selectedMagKey;
    return `<div class="mag7-card ${tCls}${on ? ' selected' : ''}" data-key="${m.key}" role="button" tabindex="0" aria-expanded="${on}" title="点击查看 ${m.key} 日线图与 MA5 / MA20 / MA200">
      <div class="mag7-top">
        <span class="mag7-sym">${m.key}</span>
        <span class="lead-verdict-pill ${tCls}">${m.bias}</span>
      </div>
      <div class="mag7-name">${m.label}</div>
      <div class="mag7-price ${toneCls(m.chg1dPct)}">$${fmtNum(m.close, 2)} <span class="${toneCls(m.chg5dPct)}">5日 ${pctStr(m.chg5dPct, 2)}</span></div>
      <div class="mag7-sub">20日 <b class="${toneCls(m.chg20dPct)}">${pctStr(m.chg20dPct, 2)}</b> · 距MA20 <b class="${toneCls(m.distMa20Pct)}">${pctStr(m.distMa20Pct, 2)}</b></div>
    </div>`;
  }).join('');
}

const MAG7_MA_LINES = [
  { key: 'm5', label: 'MA5', color: '#f5b942', tipColor: '#f5b942' },
  { key: 'm20', label: 'MA20', color: '#a78bfa', tipColor: '#a78bfa' },
  { key: 'm200', label: 'MA200', color: '#64748b', width: 1.5, opacity: 0.95, tipColor: '#94a3b8' },
];

function insertMag7Detail() {
  const box = $('mag7Detail');
  if (!box) return;
  const item = selectedMagKey && snapshot ? (snapshot.mag7 || []).find((m) => m.key === selectedMagKey) : null;
  if (!item) {
    selectedMagKey = null;
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
    .map(([r, label]) => `<button type="button" data-mr="${r}" class="${mag7RangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
  box.hidden = false;
  box.innerHTML = `<div class="liq-detail">
    <div class="liq-detail-head">
      <div>
        <div class="liq-detail-title">${item.label} · 日线趋势（MA5 / MA20 / MA200）</div>
        <div class="liq-detail-sub">收盘价与 5 / 10 / 200 日均线 · ${item.note || 'Mag7'}</div>
      </div>
      <div class="liq-range" id="mag7Range">${ranges}</div>
    </div>
    <div class="ui-detail-chart-host"></div>
  </div>`;
  const host = box.querySelector('.ui-detail-chart-host');
  renderDetailChart(host, item, {
    rangeMonths: mag7RangeMonths,
    overlayQQQ,
    qqq: snapshot.qqq,
    digits: 2,
    unit: '',
    maLines: MAG7_MA_LINES,
  });
}

function insertDetail() {
  document.querySelectorAll('#leadIndTable .liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const item = (snapshot.indicators || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`#leadIndTable tr.liq-row[data-key="${selectedKey}"]`);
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
    digits: item.key.includes('_') ? 3 : 2,
    unit: item.key === 'DFII10' ? '%' : '',
  });
}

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
  if (selectedMagKey && !(s.mag7 || []).some((m) => m.key === selectedMagKey)) selectedMagKey = null;
  insertDetail();
  insertMag7Detail();

  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
    : '纳指快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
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

document.addEventListener('site:moduleexpand', (e) => {
  const id = e.detail && e.detail.id;
  if (!snapshot) return;
  if (id === 'leadSemi') drawSemiCompareChart(snapshot);
  if (selectedKey) insertDetail();
  if (selectedMagKey) insertMag7Detail();
});

document.addEventListener('click', (e) => {
  const srb = e.target.closest('#semiRange button');
  if (srb) {
    semiRangeMonths = Number(srb.dataset.r);
    document.querySelectorAll('#semiRange button').forEach((b) => b.classList.toggle('on', b === srb));
    if (snapshot) drawSemiCompareChart(snapshot);
    return;
  }
  const drb = e.target.closest('#leadBreadth .liq-range button[data-dr]');
  if (drb) {
    detailRangeMonths = Number(drb.dataset.dr);
    insertDetail();
    return;
  }
  const mrb = e.target.closest('#mag7Range button[data-mr]');
  if (mrb) {
    mag7RangeMonths = Number(mrb.dataset.mr);
    insertMag7Detail();
    return;
  }
  const magCard = e.target.closest('.mag7-card[data-key]');
  if (magCard) {
    selectedMagKey = selectedMagKey === magCard.dataset.key ? null : magCard.dataset.key;
    document.querySelectorAll('.mag7-card[data-key]').forEach((c) => {
      const on = c.dataset.key === selectedMagKey;
      c.classList.toggle('selected', on);
      c.setAttribute('aria-expanded', on ? 'true' : 'false');
    });
    insertMag7Detail();
    return;
  }
  const tr = e.target.closest('#leadIndTable tr.liq-row');
  if (tr) {
    selectedKey = selectedKey === tr.dataset.key ? null : tr.dataset.key;
    document.querySelectorAll('#leadIndTable tr.liq-row').forEach((row) => row.classList.toggle('selected', row.dataset.key === selectedKey));
    insertDetail();
  }
});

$('refreshBtn').addEventListener('click', () => {
  $('refreshBtn').classList.add('spin');
  load(true).finally(() => $('refreshBtn').classList.remove('spin'));
  loadStyle(true);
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
  insertMag7Detail();
  if (stylePanel) stylePanel.setOverlay(overlayQQQ);
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const card = e.target.closest && e.target.closest('.mag7-card[data-key]');
  if (!card) return;
  e.preventDefault();
  card.click();
});

load(false);
loadStyle(false);
setInterval(() => { load(false); loadStyle(false); }, 10 * 60 * 1000);
})();
