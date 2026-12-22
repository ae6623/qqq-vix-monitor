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
  const ds = s.trendJudgment?.dirScore;
  window.UIKit.renderVerdictCard({
    badgeId: 'ctaVerdictBadge',
    scoreId: 'ctaVerdictScore',
    gridId: 'ctaVerdictGrid',
    summaryId: 'ctaVerdictSummary',
    prefix: 'cta-verdict',
    data: s.trendJudgment,
    scoreText: ds == null ? '方向票 --' : `方向票 ${ds > 0 ? '+' : ''}${ds} / 3`,
  });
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
      <div class="cta-stat-sub">55日 <span class="up">↑${boUp}</span> · <span class="down">↓${boDown}</span></div>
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
    `<span class="tkr-item">平均趋势分 <b class="${scoreTone}">${score == null ? '--' : (score > 0 ? '+' : '') + fmtNum(score, 2)}</b> <span class="tkr-chg ${scoreTone}">${sum.regime || '--'}</span></span>`,
    `<span class="tkr-item">权益 CTA 5日流向 <b class="${sum.equityFlow5d > 0 ? 'tkr-up' : sum.equityFlow5d < 0 ? 'tkr-down' : ''}">${signedStr(sum.equityFlow5d, 2)}</b> <span class="tkr-chg">${sum.qqqRegime || '--'}</span></span>`,
    `<span class="tkr-item">多头 <b class="tkr-up">${sum.longs ?? '--'}</b> · 空头 <b class="tkr-down">${sum.shorts ?? '--'}</b></span>`,
    `<span class="tkr-item">20日突破 <b class="tkr-up">↑${sum.breakoutsUp ?? 0}</b> · <b class="tkr-down">↓${sum.breakoutsDown ?? 0}</b></span>`,
    hy
      ? `<span class="tkr-item">HY OAS <b>${fmtNum(hy.latest, 2)}%</b> <span class="tkr-chg ${hyTone}">${hy.change == null ? '--' : (hy.change > 0 ? '+' : '') + fmtNum(hy.change * 100, 0) + 'bp'}</span></span>`
      : '',
  ].filter(Boolean);
  el.innerHTML = parts.join('');
}

/* -------- 展开明细 -------- */

function detailHtml(item) {
  const hasHist = Array.isArray(item.hist) && item.hist.length >= 2;
  const ranges = hasHist
    ? [[3, '3M'], [6, '6M'], [12, '1Y'], [0, '全部']]
      .map(([r, label]) => `<button type="button" data-r="${r}" class="${rangeMonths === r ? 'on' : ''}">${label}</button>`).join('')
    : '';
  const chart = '<div class="ui-detail-chart-host"></div>';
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
  document.querySelectorAll('tr.liq-row[data-key] + tr.liq-detail-row').forEach((el) => el.remove());
  if (!selectedKey || !snapshot) return;
  const item = (snapshot.items || []).find((x) => x.key === selectedKey);
  if (!item) return;
  const tr = document.querySelector(`tr.liq-row[data-key="${selectedKey}"]`);
  if (!tr) return;
  tr.insertAdjacentHTML('afterend', detailHtml(item));
  const host = tr.nextElementSibling?.querySelector('.ui-detail-chart-host');
  if (host && window.UIKit) {
    window.UIKit.renderDetailChart(host, item, {
      rangeMonths,
      overlayQQQ,
      qqq: snapshot.qqq,
      digits: priceDigits(item.close),
      showMa120: true,
      showDailyChg: true,
    });
  }
}

function selectRow(key) {
  selectedKey = selectedKey === key ? null : key;
  document.querySelectorAll('#ctaTable tr.liq-row[data-key]').forEach((tr) => {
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
    ? '缓存 · ' + window.SiteHeader.formatAsof(s.generatedAt)
    : 'CTA 快照 · 数据截至 ' + (s.asOf || '--') + ' · ' + window.SiteHeader.formatAsof(s.generatedAt);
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
  const tr = e.target.closest('#ctaTable tr.liq-row[data-key]');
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
