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

function fmtValue(row) {
  const v = row.latest;
  if (v == null) return '--';
  if (row.unit === 'B') return `$${fmtNum(v, 1)}B`;
  if (row.unit === '%') return `${fmtNum(v, 1)}%`;
  if (row.unit === 'bp') return `${v > 0 ? '+' : ''}${fmtNum(v, 0)}bp`;
  return fmtNum(v, 2);
}

function fmtChange(row) {
  if (row.change == null) return '<span class="liq-flat">--</span>';
  const tone = row.change * (row.goodDirection || 1) >= 0 ? 'good' : 'bad';
  const sign = row.change > 0 ? '+' : '';
  let text;
  if (row.changeUnit === 'B') text = `${row.change > 0 ? '+' : '-'}$${fmtNum(Math.abs(row.change), 1)}B`;
  else if (row.changeUnit === '%') text = `${sign}${fmtNum(row.change, 2)}%`;
  else if (row.changeUnit === 'bp') text = `${sign}${fmtNum(row.change, 0)}bp`;
  else if (row.changeUnit === 'pp') text = `${sign}${fmtNum(row.change, 1)}pp`;
  else text = `${sign}${fmtNum(row.change, 2)}`;
  const extra = row.tag ? `（${row.tag}）` : (row.changePct != null ? `（${row.changePct > 0 ? '+' : ''}${row.changePct.toFixed(2)}%）` : '');
  return `<span class="liq-chg ${tone}">${text}${extra}</span>`;
}

function rowHtml(row) {
  const sub = row.formula ? `<div class="liq-sub">${row.formula}</div>` : '';
  return `<tr>
    <td class="liq-name">${row.name}${sub}<div class="liq-code">${row.code}</div></td>
    <td><span class="liq-val">${fmtValue(row)}</span> <span class="liq-date">(${fmtDate(row.latestDate)})</span></td>
    <td><span class="liq-val prev">${row.prev == null ? '--' : fmtValue({ ...row, latest: row.prev })}</span> <span class="liq-date">(${fmtDate(row.prevDate)})</span></td>
    <td>${fmtChange(row)}</td>
  </tr>`;
}

function renderTicker(s) {
  const el = $('liqTicker');
  if (!el) return;
  const item = (label, row, digits, unit) => {
    if (!row || row.latest == null) return '';
    const chg = row.change;
    const tone = chg == null ? '' : (chg * (row.goodDirection || 1) >= 0 ? 'tkr-down' : 'tkr-up');
    const v = row.unit === 'B' ? `$${fmtNum(row.latest, 1)}B` : row.unit === '%' ? `${fmtNum(row.latest, digits)}%` : fmtNum(row.latest, digits);
    return `<span class="tkr-item">${label} <b>${v}</b> <span class="tkr-chg ${tone}">${chg == null ? '--' : (chg > 0 ? '+' : '') + fmtNum(chg, unit === 'bp' ? 0 : 2) + (row.changeUnit || '')}</span></span>`;
  };
  const find = (k) => s.rows.find((r) => r.key === k);
  const parts = [
    item('净流动性', find('net'), 1, 'B'),
    item('DXY', find('dxy'), 2, ''),
    item('准备金', find('wresbal'), 1, 'B'),
    item('SOFR', find('sofr'), 2, '%'),
  ].filter(Boolean);
  el.innerHTML = parts.join('');
}

function renderRating(r) {
  const el = $('liqRating');
  if (!el) return;
  const stars = r?.stars || 0;
  const gold = '★'.repeat(stars);
  const gray = '☆'.repeat(5 - stars);
  el.innerHTML = `<span class="stars"><b>${gold}</b>${gray}</span><span class="liq-rating-cn">${r?.cn || '--'}</span>`;
}

function render(s) {
  if (s.rows) {
    $('coreTable').innerHTML = s.core.map(rowHtml).join('');
    $('reserveTable').innerHTML = s.reserve.map(rowHtml).join('');
    renderTicker(s);
    renderRating(s.rating);
  }
  const stale = s.stale;
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = stale ? '缓存 · ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false }) : 'FRED 快照 · 数据截至 ' + (s.asOf || '--');
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });
}

async function load(force) {
  try {
    const r = await fetch('/api/liquidity' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    render(s);
  } catch (e) {
    $('livePill').classList.add('stale');
    $('liveText').textContent = '连接失败';
    $('asOf').textContent = String(e.message || e);
  }
}

$('refreshBtn').addEventListener('click', () => {
  $('refreshBtn').classList.add('spin');
  load(true).finally(() => $('refreshBtn').classList.remove('spin'));
});

load(false);
setInterval(() => load(false), 10 * 60 * 1000);
