'use strict';

const { $, esc, fmtNum, pctStr, toneCls, renderVerdictCard, renderDetailChart } = window.UIKit;

let snapshot = null;
let selectedCotKey = null;
let selectedFactorKey = null;
let detailRangeMonths = 12;
let newsFilter = 'all';
let selectedNewsIdx = null;
let overlayQQQ = true;
try { overlayQQQ = localStorage.getItem('instOverlayQQQ') !== '0'; } catch { /* 忽略 */ }

function fmtContracts(n) {
  if (n == null || Number.isNaN(n)) return '--';
  const k = n / 1000;
  return `${k > 0 ? '+' : ''}${fmtNum(k, 1)}K`;
}

function fmtRelTime(iso) {
  if (!iso) return '--';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '--';
  const diffMin = Math.round((Date.now() - ms) / 60000);
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  const d = new Date(ms);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderVerdict(s) {
  const sc = s.verdict?.score;
  renderVerdictCard({
    badgeId: 'instVerdictBadge',
    scoreId: 'instVerdictScore',
    gridId: 'instVerdictGrid',
    summaryId: 'instVerdictSummary',
    prefix: 'ui-verdict',
    data: s.verdict,
    scoreText: sc == null ? '机构得分 --' : `机构得分 ${sc > 0 ? '+' : ''}${sc} / 4`,
  });
}

function renderCot(s) {
  const tbody = $('instCotTable');
  const chip = $('cotAsOfChip');
  if (chip) chip.textContent = `CFTC 报告截至 ${s.cotAsOf || '--'}`;
  if (!tbody) return;
  const rows = s.cot || [];
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="liq-loading">CFTC 持仓暂缺</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((c) => `
    <tr class="liq-row${c.key === selectedCotKey ? ' selected' : ''}" data-cot="${c.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${esc(c.label)}<div class="liq-code">代码 ${esc(c.code)} · ${esc(c.asOf)}</div></td>
      <td>
        <span class="liq-val ${toneCls(c.amNet)}">${fmtContracts(c.amNet)}</span>
        <div class="inst-sub-line">周变 <b class="${toneCls(c.amChg1w)}">${fmtContracts(c.amChg1w)}</b> · 1Y分位 ${c.amPct1y}%</div>
      </td>
      <td>
        <span class="liq-val ${toneCls(c.lfNet)}">${fmtContracts(c.lfNet)}</span>
        <div class="inst-sub-line">周变 <b class="${toneCls(c.lfChg1w)}">${fmtContracts(c.lfChg1w)}</b> · 1Y分位 ${c.lfPct1y}%</div>
      </td>
      <td><span class="liq-val">${fmtNum(c.openInterest / 1000, 1)}K</span></td>
      <td class="liq-note">${esc(c.note)}</td>
    </tr>
  `).join('');
}

function renderFactors(s) {
  const tbody = $('instFactorTable');
  if (!tbody) return;
  const rows = s.factors || [];
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="liq-loading">暂无风格因子数据</td></tr>';
    return;
  }
  tbody.innerHTML = rows.map((it) => {
    const tCls = it.trendScore >= 2 ? 'up' : it.trendScore <= -2 ? 'down' : 'flat';
    const d = it.key === 'AIQ' ? 2 : 4;
    return `<tr class="liq-row${it.key === selectedFactorKey ? ' selected' : ''}" data-factor="${it.key}">
      <td class="liq-name"><span class="liq-caret">▸</span>${esc(it.label)}<div class="liq-code">${esc(it.asOf || '--')}</div></td>
      <td><span class="ui-cat-tag">${esc(it.category)}</span></td>
      <td><span class="liq-val">${fmtNum(it.close, d)}</span></td>
      <td><span class="liq-chg ${toneCls(it.chg5dPct)}">${pctStr(it.chg5dPct, 2)}</span> / <span class="liq-chg ${toneCls(it.chg20dPct)}">${pctStr(it.chg20dPct, 2)}</span></td>
      <td><span class="ui-verdict-pill ${tCls}">${esc(it.bias)} (${it.trendScore > 0 ? '+' : ''}${it.trendScore})</span></td>
      <td class="liq-note">${esc(it.note)}</td>
    </tr>`;
  }).join('');
}

function renderNews(s) {
  const el = $('instNewsList');
  if (!el) return;
  const all = (s.news || []).filter((n) => (n.contentZh || n.summaryZh || '').trim().length >= 15);
  const filtered = newsFilter === 'all' ? all : all.filter((n) => n.category === newsFilter);
  if (!filtered.length) {
    el.innerHTML = '<div class="liq-loading">暂无有正文内容的最新动态</div>';
    return;
  }
  el.innerHTML = filtered.map((n, idx) => {
    const catCls = n.category === 'AI' ? 'is-ai' : 'is-fin';
    const zhTitle = n.titleZh || n.title;
    const bodyZh = n.contentZh || n.summaryZh || '';
    const isOpen = selectedNewsIdx === n.link;
    const showOrig = n.title && n.title !== zhTitle;
    return `<div class="inst-news-item${isOpen ? ' open' : ''}" data-news="${esc(n.link)}" role="button" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}">
      <div class="inst-news-top">
        <span class="inst-news-caret">${isOpen ? '▾' : '▸'}</span>
        <span class="inst-news-idx">${String(idx + 1).padStart(2, '0')}</span>
        <span class="inst-news-cat ${catCls}">${esc(n.category)}</span>
        <span class="inst-news-title">${esc(zhTitle)}</span>
        <span class="inst-news-meta">${esc(n.source)} · ${esc(fmtRelTime(n.publishedAt))}</span>
      </div>
      ${isOpen ? `<div class="inst-news-body">
        <div class="inst-news-content">${esc(bodyZh)}</div>
        ${showOrig ? `<div class="inst-news-orig">原文标题：${esc(n.title)}</div>` : ''}
        <div class="inst-news-actions">
          <a class="inst-news-ext" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">查看英文原文 ↗</a>
        </div>
      </div>` : ''}
    </div>`;
  }).join('');
}

function insertCotDetail() {
  document.querySelectorAll('#instCotTable .liq-detail-row').forEach((el) => el.remove());
  if (!selectedCotKey || !snapshot) return;
  const item = (snapshot.cot || []).find((x) => x.key === selectedCotKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-cot="${selectedCotKey}"]`);
  if (!tr) return;
  tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="5">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${esc(item.label)} · 对冲基金净头寸（千手）vs QQQ</div>
          <div class="liq-detail-sub">CFTC 周度 TFF 官方数据 · 资管净头寸 ${fmtContracts(item.amNet)} · 对冲基金净头寸 ${fmtContracts(item.lfNet)}</div>
        </div>
      </div>
      <div class="ui-detail-chart-host"></div>
    </div>
  </td></tr>`);
  const host = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
  renderDetailChart(host, { ...item, label: `${item.label} 对冲净头寸` }, {
    rangeMonths: 0,
    overlayQQQ,
    qqq: snapshot.qqq,
    digits: 1,
    unit: 'K手',
  });
}

function insertFactorDetail() {
  document.querySelectorAll('#instFactorTable .liq-detail-row').forEach((el) => el.remove());
  if (!selectedFactorKey || !snapshot) return;
  const item = (snapshot.factors || []).find((x) => x.key === selectedFactorKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-factor="${selectedFactorKey}"]`);
  if (!tr) return;
  const ranges = [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
    .map(([r, label]) => `<button type="button" data-dr="${r}" class="${detailRangeMonths === r ? 'on' : ''}">${label}</button>`).join('');
  tr.insertAdjacentHTML('afterend', `<tr class="liq-detail-row"><td colspan="6">
    <div class="liq-detail">
      <div class="liq-detail-head">
        <div>
          <div class="liq-detail-title">${esc(item.label)} · 历史趋势</div>
          <div class="liq-detail-sub">${esc(item.category)} · ${esc(item.note)}</div>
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
    digits: item.key === 'AIQ' ? 2 : 3,
  });
}

function renderTicker(s) {
  const el = $('instTicker');
  if (!el) return;
  const nq = (s.cot || []).find((x) => x.key === 'NQ_COT');
  const es = (s.cot || []).find((x) => x.key === 'ES_COT');
  el.innerHTML = [
    `<span class="tkr-item">机构态度 <b>${esc(s.verdict?.verdict || '--')}</b></span>`,
    nq ? `<span class="tkr-item">CFTC纳指资管 <b class="${nq.amNet >= 0 ? 'tkr-up' : 'tkr-down'}">${fmtContracts(nq.amNet)}</b></span>` : '',
    nq ? `<span class="tkr-item">对冲周变 <b class="${nq.lfChg1w >= 0 ? 'tkr-up' : 'tkr-down'}">${fmtContracts(nq.lfChg1w)}</b></span>` : '',
    es ? `<span class="tkr-item">标普资管 <b class="${es.amNet >= 0 ? 'tkr-up' : 'tkr-down'}">${fmtContracts(es.amNet)}</b></span>` : '',
    `<span class="tkr-item">金融/AI动态 <b>${(s.news || []).length} 条</b></span>`,
  ].filter(Boolean).join('');
}

function render(s) {
  snapshot = s;
  renderVerdict(s);
  renderCot(s);
  renderFactors(s);
  renderNews(s);
  renderTicker(s);
  insertCotDetail();
  insertFactorDetail();

  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale
    ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
    : '机构快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/institutional' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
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
  const ntab = e.target.closest('#instNewsTabs button');
  if (ntab) {
    newsFilter = ntab.dataset.cat;
    selectedNewsIdx = null;
    document.querySelectorAll('#instNewsTabs button').forEach((b) => b.classList.toggle('on', b === ntab));
    if (snapshot) renderNews(snapshot);
    return;
  }
  if (e.target.closest('.inst-news-ext')) return;
  const newsRow = e.target.closest('.inst-news-item');
  if (newsRow) {
    const id = newsRow.dataset.news;
    selectedNewsIdx = selectedNewsIdx === id ? null : id;
    if (snapshot) renderNews(snapshot);
    return;
  }
  const drb = e.target.closest('.liq-range button[data-dr]');
  if (drb) {
    detailRangeMonths = Number(drb.dataset.dr);
    insertFactorDetail();
    return;
  }
  const cotTr = e.target.closest('tr.liq-row[data-cot]');
  if (cotTr) {
    selectedCotKey = selectedCotKey === cotTr.dataset.cot ? null : cotTr.dataset.cot;
    document.querySelectorAll('tr.liq-row[data-cot]').forEach((row) => row.classList.toggle('selected', row.dataset.cot === selectedCotKey));
    insertCotDetail();
    return;
  }
  const facTr = e.target.closest('tr.liq-row[data-factor]');
  if (facTr) {
    selectedFactorKey = selectedFactorKey === facTr.dataset.factor ? null : facTr.dataset.factor;
    document.querySelectorAll('tr.liq-row[data-factor]').forEach((row) => row.classList.toggle('selected', row.dataset.factor === selectedFactorKey));
    insertFactorDetail();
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
  try { localStorage.setItem('instOverlayQQQ', overlayQQQ ? '1' : '0'); } catch { /* 忽略 */ }
  syncQqqToggle();
  insertCotDetail();
  insertFactorDetail();
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
