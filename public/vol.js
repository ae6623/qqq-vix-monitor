(function () {
'use strict';

const $ = (id) => document.getElementById(id);
const COLORS = { amber: '#f59e0b', sky: '#38bdf8', rose: '#ef4444', violet: '#a78bfa', emerald: '#22c55e', pink: '#f472b6' };

let state = null;
let fng = null;

const fmt = (n, d = 2) => (n == null || Number.isNaN(n) ? '--' : Number(n).toFixed(d));
const pct = (n) => (n == null ? '--' : (n > 0 ? '+' : '') + Number(n).toFixed(2) + '%');
const cls = (n) => (n > 0 ? 'up' : n < 0 ? 'down' : 'flat');
const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
const RATING_CN = { 'extreme fear': '极度恐惧', fear: '恐惧', neutral: '中性', greed: '贪婪', 'extreme greed': '极度贪婪' };

const newsPanel = window.MarketPanels ? window.MarketPanels.mountNews('volNews') : null;

async function loadNews(force) {
  if (!newsPanel) return;
  try {
    const r = await fetch('/api/institutional' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    const s = await r.json();
    if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
    newsPanel.render(s);
  } catch { /* 新闻面板失败不影响主页面 */ }
}
const TERM_CN = {
  contango: '正价差（常态）',
  backwardation: '倒挂（避险）',
  'backwardation-severe': '深度倒挂',
  mixed: '平坦/混合',
  unknown: '--',
};
const RATING_COLOR = {
  'extreme fear': '#ef4444',
  fear: '#f97316',
  neutral: '#94a3b8',
  greed: '#22c55e',
  'extreme greed': '#16a34a',
};

function ratingOf(score) {
  if (score == null) return { key: 'neutral', cn: '中性', color: '#94a3b8' };
  if (score <= 24) return { key: 'extreme fear', cn: '极度恐惧', color: '#ef4444' };
  if (score <= 44) return { key: 'fear', cn: '恐惧', color: '#f97316' };
  if (score <= 55) return { key: 'neutral', cn: '中性', color: '#94a3b8' };
  if (score <= 75) return { key: 'greed', cn: '贪婪', color: '#22c55e' };
  return { key: 'extreme greed', cn: '极度贪婪', color: '#16a34a' };
}

function polar(cx, cy, r, angle) {
  const a = (angle * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx, cy, rOuter, rInner, a0, a1) {
  const p0 = polar(cx, cy, rOuter, a0);
  const p1 = polar(cx, cy, rOuter, a1);
  const p2 = polar(cx, cy, rInner, a1);
  const p3 = polar(cx, cy, rInner, a0);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${p0.x} ${p0.y} A${rOuter} ${rOuter} 0 ${large} 1 ${p1.x} ${p1.y} L${p2.x} ${p2.y} A${rInner} ${rInner} 0 ${large} 0 ${p3.x} ${p3.y} Z`;
}

function renderGauge(score) {
  const svg = $('fngGauge');
  const cx = 160, cy = 158, rOut = 132, rIn = 96;
  const zones = [
    { from: 180, to: 216, color: '#ef4444', label: 'EXTREME\nFEAR' },
    { from: 216, to: 252, color: '#f97316', label: 'FEAR' },
    { from: 252, to: 288, color: '#e2e8f0', label: 'NEUTRAL' },
    { from: 288, to: 324, color: '#22c55e', label: 'GREED' },
    { from: 324, to: 360, color: '#16a34a', label: 'EXTREME\nGREED' },
  ];
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 190">`];
  parts.push(`<defs><radialGradient id="gaugeGlow"><stop offset="0%" stop-color="${ratingOf(score).color}" stop-opacity="0.35"/><stop offset="100%" stop-color="${ratingOf(score).color}" stop-opacity="0"/></radialGradient></defs>`);
  parts.push(`<circle cx="${cx}" cy="${cy}" r="108" fill="url(#gaugeGlow)"/>`);
  for (const z of zones) {
    parts.push(`<path d="${arcPath(cx, cy, rOut, rIn, z.from, z.to)}" fill="${z.color}" opacity="0.22" stroke="rgba(148,163,184,0.12)" stroke-width="1"/>`);
  }
  for (let i = 0; i <= 10; i++) {
    const a = 180 + i * 18;
    const p1 = polar(cx, cy, rIn - 6, a);
    const p2 = polar(cx, cy, rIn - 13, a);
    parts.push(`<circle cx="${p1.x.toFixed(1)}" cy="${p1.y.toFixed(1)}" r="1.6" fill="#64748b"/>`);
    if (i % 2 === 0) {
      const pt = polar(cx, cy, rIn - 24, a);
      parts.push(`<text x="${pt.x.toFixed(1)}" y="${pt.y.toFixed(1)}" fill="#64748b" font-size="9" text-anchor="middle">${i * 10}</text>`);
    }
  }
  const val = Math.max(0, Math.min(100, score == null ? 50 : score));
  const ang = 180 + (val / 100) * 180;
  const tip = polar(cx, cy, rOut - 6, ang);
  const tail = polar(cx, cy, rIn + 12, ang);
  parts.push(`<line x1="${tail.x.toFixed(1)}" y1="${tail.y.toFixed(1)}" x2="${tip.x.toFixed(1)}" y2="${tip.y.toFixed(1)}" stroke="#e2e8f0" stroke-width="5" stroke-linecap="round"/>`);
  parts.push(`<circle cx="${tail.x.toFixed(1)}" cy="${tail.y.toFixed(1)}" r="7" fill="#0f1728" stroke="#e2e8f0" stroke-width="2.5"/>`);
  parts.push(`</svg>`);
  svg.innerHTML = parts.join('');
}

function renderFearGreed(f) {
  fng = f;
  const score = f?.score != null ? Number(f.score) : null;
  const r = ratingOf(score);
  $('fngScore').textContent = score == null ? '--' : Math.round(score);
  $('fngScore').style.color = r.color;
  $('fngRating').textContent = f?.ratingCn || RATING_CN[f?.rating] || r.cn;
  $('fngRating').style.color = r.color;
  $('fngUpdated').textContent = f?.timestamp
    ? '更新时间 ' + new Date(f.timestamp).toLocaleString('zh-CN', { hour12: false })
    : '--';
  renderGauge(score);

  const rows = [
    ['fngPrev', f?.previousClose],
    ['fngWeek', f?.previousWeek],
    ['fngMonth', f?.previousMonth],
    ['fngYear', f?.previousYear],
  ];
  for (const [id, v] of rows) {
    const el = $(id);
    el.textContent = v == null ? '--' : Math.round(v) + ' · ' + ratingOf(v).cn;
    el.style.color = ratingOf(v).color;
  }

  drawLine($('fngChart'), {
    id: 'fng',
    series: [{ name: 'F&G', color: r.color, data: (f?.history || []).map((p) => ({ d: new Date(p.t).toISOString().slice(0, 10), v: p.v })), width: 2 }],
    refLines: [{ y: 25, color: '#ef4444', label: '极度恐惧 25' }, { y: 75, color: '#22c55e', label: '贪婪 75' }],
    yFmt: (v) => Math.round(v),
    yMin: 0,
    yMax: 100,
    compact: true,
    tipRating: (v) => ratingOf(v),
  });
}

function vcard(name, value, chg, sub, tone) {
  const c = chg == null ? 'flat' : cls(chg);
  return `
    <div class="vcard ${tone || ''}">
      <div class="vc-name">${name}</div>
      <div class="vc-price">${value}</div>
      <div class="vc-chg ${c}">${chg == null ? '--' : pct(chg)}</div>
      <div class="vc-sub">${sub || ''}</div>
    </div>`;
}

function renderCards(s) {
  const spot = s.spot || {};
  const vix = spot['^VIX'] || {};
  const vvix = spot['^VVIX'] || {};
  const vxn = spot['^VXN'] || {};
  const t = s.term || {};
  const qqq = s.equity?.QQQ || {};
  const spy = s.equity?.SPY || {};

  const termText = TERM_CN[t.state] || '--';

  $('volCards').innerHTML = [
    vcard('QQQ', fmt(qqq.price), qqq.changePct, `20日RV ${fmt(qqq.rv20)}% · 日内RV ${fmt(qqq.rvIntraday?.annual)}% · 量比 ${fmt(qqq.volumeRatio)}x`, qqq.changePct <= -2 ? 'hot' : ''),
    vcard('SPY', fmt(spy.price), spy.changePct, `20日RV ${fmt(spy.rv20)}% · 日内RV ${fmt(spy.rvIntraday?.annual)}% · 量比 ${fmt(spy.volumeRatio)}x`, spy.changePct <= -2 ? 'hot' : ''),
    vcard('VIX', fmt(vix.price), vix.changePct, `振幅 ${fmt(vix.amplitudePct)}% · 高 ${fmt(vix.high)} 低 ${fmt(vix.low)}`, vix.price >= 25 ? 'danger' : ''),
    vcard('VVIX', fmt(vvix.price), vvix.changePct, `波动率的波动率 · 振幅 ${fmt(vvix.amplitudePct)}%`, ''),
    vcard('VXN', fmt(vxn.price), vxn.changePct, `纳指波动率 · 振幅 ${fmt(vxn.amplitudePct)}%`, ''),
    vcard('期限结构', fmt(t.ratio3m, 3), t.spotPremium ? 1 : -1, `VIX / VIX3M · ${termText}`, t.spotPremium ? 'danger' : ''),
  ].join('');

  $('termState').textContent = termText + (t.spotPremium ? ' · 现货升水' : '');
  $('termState').className = 'hint';
  $('ratio3m').textContent = fmt(t.ratio3m, 3);
  $('qqqRv').textContent = `20日已实现波动率 ${fmt(qqq.rv20)}% · 日内 ${fmt(qqq.rvIntraday?.annual)}%`;
  $('spyRv').textContent = `20日已实现波动率 ${fmt(spy.rv20)}% · 日内 ${fmt(spy.rvIntraday?.annual)}%`;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

function renderCharts(s, sync) {
  const vix = s.spot?.['^VIX'] || {};
  const t = s.term || {};
  const qqq = s.equity?.QQQ || {};
  const spy = s.equity?.SPY || {};

  const drawVix = () => drawLine($('vixChart'), {
    id: 'vix',
    series: [{ name: 'VIX', color: COLORS.amber, data: (vix.series || []).map((p) => ({ d: tsLabel(p.t), v: p.v })), width: 2 }],
    refLines: [
      { y: 25, color: '#ef4444', label: '25 警戒' },
      { y: 30, color: '#dc2626', label: '30 恐慌' },
    ],
    yFmt: (v) => Number(v).toFixed(0),
    tipFmt: (v) => Number(v).toFixed(2),
    prevClose: vix.prevClose,
  });

  const drawTerm = () => {
    const termPoints = [
      { d: '9D', v: t.vix9d },
      { d: 'VIX', v: t.vix },
      { d: '3M', v: t.vix3m },
      { d: '6M', v: t.vix6m },
    ].filter((p) => p.v != null);
    drawLine($('termChart'), {
      id: 'term',
      series: [{
        name: '期限结构',
        color: t.spotPremium ? COLORS.rose : COLORS.emerald,
        data: termPoints,
        width: 2.6,
        points: true,
      }],
      refLines: [],
      yFmt: (v) => Number(v).toFixed(1),
      tipFmt: (v) => Number(v).toFixed(2),
      xIsLabel: true,
    });
  };

  const drawQqq = () => drawLine($('volQqqChart') || $('qqqChart'), {
    id: 'qqq',
    series: [{ name: 'QQQ', color: COLORS.sky, data: (qqq.series || []).map((p) => ({ d: tsLabel(p.t), v: p.v })), width: 1.8 }],
    refLines: [{ y: qqq.prevClose, color: '#64748b', label: '前收 ' + fmt(qqq.prevClose) }],
    yFmt: (v) => Number(v).toFixed(0),
    tipFmt: (v) => Number(v).toFixed(2),
    prevClose: qqq.prevClose,
  });

  const drawSpy = () => drawLine($('spyChart'), {
    id: 'spy',
    series: [{ name: 'SPY', color: COLORS.violet, data: (spy.series || []).map((p) => ({ d: tsLabel(p.t), v: p.v })), width: 1.8 }],
    refLines: [{ y: spy.prevClose, color: '#64748b', label: '前收 ' + fmt(spy.prevClose) }],
    yFmt: (v) => Number(v).toFixed(0),
    tipFmt: (v) => Number(v).toFixed(2),
    prevClose: spy.prevClose,
  });

  // 首屏只同步画 VIX（视口内第一张），其余分帧渲染，避免长时间阻塞主线程
  drawVix();
  if (sync) {
    drawTerm(); drawQqq(); drawSpy();
    return Promise.resolve();
  }
  return nextFrame()
    .then(() => { drawTerm(); return nextFrame(); })
    .then(() => { drawQqq(); return nextFrame(); })
    .then(() => drawSpy());
}

function tsLabel(ms) {
  return new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
}

function renderAlerts(s, history) {
  const now = s.alerts || [];
  if (!now.length) {
    $('alertNow').innerHTML = '<div class="alert-none">当前无告警：VIX 涨幅、绝对水平、期限结构、放量反弹均未触发</div>';
  } else {
    $('alertNow').innerHTML = now.map((a) => `
      <div class="alert-row ${esc(a.level)}">
        <div class="alert-icon">${a.level === 'critical' ? '!!' : a.level === 'warning' ? '!' : 'i'}</div>
        <div>
          <div class="alert-title">${esc(a.title)}</div>
          <div class="alert-detail">${esc(a.detail)}</div>
        </div>
      </div>`).join('');
  }

  if (history && history.length) {
    $('alertHistory').innerHTML = '<h3>最近触发记录</h3>' + history.slice(0, 12).map((h) => `
      <div class="hist-row">
        <span class="hist-level ${esc(h.level)}">${esc(h.level)}</span>
        <span class="hist-time">${new Date(h.at).toLocaleString('zh-CN', { hour12: false })}</span>
        <span class="hist-title">${esc(h.title)}</span>
      </div>`).join('');
  } else {
    $('alertHistory').innerHTML = '<h3>最近触发记录</h3><div class="fng-updated">暂无历史记录</div>';
  }
}

function renderRules() {
  $('rules').innerHTML = [
    ['R1', 'VIX 日内急涨', 'VIX 较前一日收盘涨幅 ≥ 10%，提示情绪快速恶化'],
    ['R2', 'VIX 绝对水平', 'VIX ≥ 25 触发警戒；≥ 30 升级为恐慌级告警'],
    ['R3', '期限结构倒挂', 'VIX 现货 ≥ VIX3M 近月代理，现货升水 = 避险'],
    ['R4', '高位回落 + 放量反弹', 'VIX 自日内高点回落 ≥12%，QQQ 上涨且量比 ≥1.5x'],
  ].map(([id, title, desc]) => `
    <div class="rule"><div class="r-id">${id}</div><div class="r-title">${title}</div><div class="r-desc">${desc}</div></div>`).join('');
}

function drawLine(el, cfg) {
  if (!el) return;
  const CZ = window.ChartZoom;
  const rect = el.getBoundingClientRect();
  const W = Math.max(260, rect.width);
  if (!el._czBaseH) el._czBaseH = Math.max(110, rect.height || 180);
  const baseH = el._czBaseH;
  const pad = { l: cfg.compact ? 34 : 46, r: 12, t: 14, b: cfg.xIsLabel ? 22 : 24 };
  const series = cfg.series.filter((s) => s.data && s.data.length);
  if (!series.length) {
    el.innerHTML = '<div style="height:100%;display:grid;place-items:center;color:#64748b;font-size:12px">暂无分钟数据</div>';
    return;
  }
  const n = series[0].data.length;
  const baseKey = `vol:${cfg.id}:${n}:${series[0].data[0]?.d || ''}:${series[0].data[n - 1]?.d || ''}`;
  const czState = CZ ? CZ.state(el) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ) CZ.ensureBase(el, baseKey);
  const mp = 3;
  const xView = CZ ? CZ.view(n, czState, mp) : { vs: 0, ve: n - 1, span: n, zoom: 1 };
  const vs = xView.vs;
  const ve = xView.ve;
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
  const H = Math.round(pad.t + pad.b + Math.max(40, baseH - pad.t - pad.b) * yZoom);
  el.style.height = H + 'px';
  const plotW = W - pad.l - pad.r;
  const plotH = H - pad.t - pad.b;
  const vals = [];
  series.forEach((s) => s.data.forEach((p, i) => { if (i >= vs && i <= ve && p.v != null) vals.push(p.v); }));
  (cfg.refLines || []).forEach((r) => { if (r.y != null) vals.push(r.y); });
  let min = cfg.yMin != null ? cfg.yMin : Math.min(...vals);
  let max = cfg.yMax != null ? cfg.yMax : Math.max(...vals);
  if (min === max) { min -= 1; max += 1; }
  const range = max - min;
  if (cfg.yMin == null) min -= range * 0.08;
  if (cfg.yMax == null) max += range * 0.08;

  const X = (i) => pad.l + ((i - vs) / Math.max(1, ve - vs)) * plotW;
  const Y = (v) => pad.t + (1 - (v - min) / (max - min)) * plotH;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">`];
  parts.push(`<defs><linearGradient id="vg-${cfg.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${series[0].color}" stop-opacity="0.22"/><stop offset="100%" stop-color="${series[0].color}" stop-opacity="0"/></linearGradient></defs>`);
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    const y = Y(v);
    parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.1)"/>`);
    parts.push(`<text x="${pad.l - 7}" y="${(y + 3).toFixed(1)}" fill="#65758f" font-size="9.5" text-anchor="end">${cfg.yFmt(v)}</text>`);
  }
  if (!cfg.compact || cfg.xIsLabel) {
    for (let i = 0; i < 5; i++) {
      const idx = Math.round(vs + (i / 4) * (ve - vs));
      const label = series[0].data[idx]?.d;
      if (label == null) continue;
      parts.push(`<text x="${X(idx).toFixed(1)}" y="${H - 5}" fill="#65758f" font-size="9.5" text-anchor="${i === 0 ? 'start' : i === 4 ? 'end' : 'middle'}">${esc(label)}</text>`);
    }
  }
  for (const r of cfg.refLines || []) {
    if (r.y == null || r.y < min || r.y > max) continue;
    const y = Y(r.y);
    parts.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="${r.color}" stroke-width="1.1" stroke-dasharray="5 4" opacity="0.8"/>`);
    parts.push(`<text x="${W - pad.r - 2}" y="${(y - 4).toFixed(1)}" fill="${r.color}" font-size="9" text-anchor="end">${esc(r.label)}</text>`);
  }
  for (const s of series) {
    let d = '';
    let started = false;
    let first = null;
    let last = null;
    s.data.forEach((p, i) => {
      if (i < vs || i > ve) { started = false; return; }
      if (p.v == null) { started = false; return; }
      const x = X(i).toFixed(1);
      const y = Y(p.v).toFixed(1);
      d += (started ? 'L' : 'M') + x + ' ' + y + ' ';
      if (!started) { first = x; started = true; }
      last = x;
    });
    if (s === series[0] && first && last && !cfg.xIsLabel) {
      parts.push(`<path d="${d}L${last} ${Y(min).toFixed(1)} L${first} ${Y(min).toFixed(1)} Z" fill="url(#vg-${cfg.id})"/>`);
    }
    if (d) parts.push(`<path d="${d}" fill="none" stroke="${s.color}" stroke-width="${s.width || 2}" stroke-linejoin="round" stroke-linecap="round"/>`);
    if (cfg.points && cfg.xIsLabel) {
      s.data.forEach((p, i) => {
        if (i < vs || i > ve || p.v == null) return;
        parts.push(`<circle cx="${X(i).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="4" fill="#0b1220" stroke="${s.color}" stroke-width="2"/>`);
      });
    }
  }
  const gid = 'dl-' + cfg.id;
  parts.push(`<line id="${gid}-guide" x1="0" y1="${pad.t}" x2="0" y2="${H - pad.b}" stroke="#94a3b8" stroke-width="1" opacity="0"/>`);
  parts.push(`<rect id="${gid}-hit" x="${pad.l}" y="${pad.t}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>`);
  parts.push('</svg><div class="chart-tip"></div>');
  el.innerHTML = parts.join('');
  attachLineHover(el, { cfg, series, X, n, W, H, pad, plotW, gid, vs, ve });
  if (CZ) {
    const bar = CZ.mountBar(el, { showX: true, showY: true });
    CZ.bind(el, {
      controls: bar,
      svgSelector: 'svg',
      hitSelector: '#' + gid + '-hit',
      getTotal: () => n,
      minPoints: mp,
      onChange: () => drawLine(el, cfg),
    });
  }
}

function attachLineHover(el, g) {
  const hit = el.querySelector('#' + g.gid + '-hit');
  const guide = el.querySelector('#' + g.gid + '-guide');
  const tip = el.querySelector('.chart-tip');
  if (!hit || !tip) return;

  const fmt2 = (v) => (v == null ? '--' : Number(v).toFixed(2));

  // 缓存布局，滚动/尺寸变化时失效
  let rect = null;
  const refreshRect = () => { rect = el.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  el.addEventListener('mouseenter', refreshRect);

  let tipW = 150;
  let lastKey = '';
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;

  const render = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = (pendingX - rect.left) * (g.W / rect.width);
    let i = Math.round(g.vs + ((mx - g.pad.l) / g.plotW) * (g.ve - g.vs));
    i = Math.max(g.vs, Math.min(g.ve, i));
    const sx = g.X(i);

    if (guide) {
      guide.setAttribute('x1', sx.toFixed(1));
      guide.setAttribute('x2', sx.toFixed(1));
      guide.setAttribute('opacity', '0.45');
    }

    const label = g.series[0].data[i]?.d ?? '';
    const vals = g.series.map((s) => (s.data[i] && s.data[i].v != null ? s.data[i].v : null));
    const key = label + '|' + vals.join(',');
    if (key !== lastKey) {
      lastKey = key;
      const rows = g.series.map((s) => {
        const p = s.data[i];
        if (!p || p.v == null) return '';
        let extra = '';
        if (g.cfg.prevClose != null && g.cfg.prevClose !== 0) {
          const diff = p.v - g.cfg.prevClose;
          const pv = (diff / g.cfg.prevClose) * 100;
          const col = diff >= 0 ? '#f87171' : '#34d399'; // 红涨绿跌
          const sign = diff >= 0 ? '+' : '−';
          extra = `<span style="color:${col};margin-left:6px">${sign}${Math.abs(diff).toFixed(2)}（${sign}${Math.abs(pv).toFixed(2)}%）</span>`;
        }
        if (g.cfg.tipRating) {
          // 情绪指数：分数 + 评级描述，整行按评级着色
          const rt = g.cfg.tipRating(p.v);
          const col = rt.color;
          return `<div class="tt-row tt-rated" style="color:${col}"><span class="tt-dot" style="background:${col}"></span>${esc(s.name)}：<b style="color:${col}">${Math.round(p.v)}</b><span class="tt-badge" style="color:${col};border-color:${col}">${esc(rt.cn)}</span></div>`;
        }
        const fmtV = g.cfg.tipFmt || g.cfg.yFmt;
        return `<div class="tt-row"><span class="tt-dot" style="background:${s.color}"></span>${esc(s.name)}：${fmtV(p.v)}${extra}</div>`;
      }).join('');
      tip.innerHTML = `<div class="tt-date">${esc(label)}</div>${rows}`;
      if (g.cfg.tipRating) {
        const rv = vals.find((v) => v != null);
        if (rv != null) {
          const rt = g.cfg.tipRating(rv);
          tip.classList.add('tt-fng');
          tip.style.setProperty('--tt-accent', rt.color);
        } else {
          tip.classList.remove('tt-fng');
        }
      } else {
        tip.classList.remove('tt-fng');
      }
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
    if (guide) guide.setAttribute('opacity', '0');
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

function renderTicker(s) {
  const el = $('volTicker');
  if (!el) return;
  const v = s.spot || {};
  const item = (label, q, digits, invert) => {
    const chg = q?.changePct;
    const tone = chg == null ? '' : (invert ? chg >= 0 : chg < 0) ? 'tkr-up' : 'tkr-down';
    return `<span class="tkr-item">${label} <b>${fmt(q?.price, digits)}</b> <span class="tkr-chg ${tone}">${chg == null ? '--' : pct(chg)}</span></span>`;
  };
  const parts = [
    item('VIX', v['^VIX'], 2, true),
    item('VVIX', v['^VVIX'], 2, true),
    item('VXN', v['^VXN'], 2, true),
  ];
  const t = s.term || {};
  parts.push(`<span class="tkr-item">期限结构 <b>${TERM_CN[t.state] || '--'}</b> <span class="tkr-chg">VIX/3M ${fmt(t.ratio3m, 3)}</span></span>`);
  el.innerHTML = parts.join('');
}

function renderVolVerdict(s) {
  window.UIKit.renderVerdictCard({
    badgeId: 'volVerdictBadge',
    gridId: 'volVerdictGrid',
    summaryId: 'volVerdictSummary',
    prefix: 'vol-verdict',
    data: s.verdict,
  });
}

function renderAll(s) {
  state = s;
  const stale = s.stale || (s.snapshotAgeMs && s.snapshotAgeMs > 35 * 60000);
  $('livePill').classList.toggle('stale', !!stale);
  $('liveText').textContent = stale ? '缓存数据' : 'LIVE · 30 分钟更新';
  $('asof').textContent = (s.marketOpen ? '盘中' : '休市') + ' · ' + window.SiteHeader.formatAsof(s.asOf || s.generatedAt);
  $('footTime').textContent = '快照生成于 ' + new Date(s.generatedAt).toLocaleString('zh-CN', { hour12: false });

  renderVolVerdict(s);
  renderTicker(s);
  renderCards(s);
  loadHistory();
  return renderCharts(s);
}

async function loadHistory() {
  try {
    const r = await fetch('/api/vol/alerts?limit=12', { cache: 'no-store' });
    const d = await r.json();
    renderAlerts(state || {}, d.alerts || []);
  } catch {
    renderAlerts(state || {}, []);
  }
}

async function loadFearGreed(force) {
  $('fngRating').textContent = '加载中';
  try {
    const r = await fetch('/api/fear-greed' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    if (d && d.score != null) renderFearGreed(d);
    else {
      $('fngRating').textContent = '接口暂不可用';
      $('fngRating').style.color = '#f59e0b';
      $('fngUpdated').textContent = d?.error ? String(d.error).slice(0, 80) : '';
    }
  } catch (e) {
    $('fngRating').textContent = '接口暂不可用';
    $('fngRating').style.color = '#f59e0b';
    $('fngUpdated').textContent = e.message;
  }
}

async function loadVol(force) {
  const btn = $('refreshBtn');
  btn.classList.add('loading');
  try {
    const r = await fetch('/api/vol/state' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const d = await r.json();
    const charts = renderAll(d);
    // 情绪指数已单独优先加载过，避免重复渲染覆盖
    if (d.fearGreed && d.fearGreed.score != null && !fng) renderFearGreed(d.fearGreed);
    else if (!fng) loadFearGreed(force);
    if (force) loadHistory();
    await charts;
  } catch (e) {
    $('liveText').textContent = '连接失败';
    $('livePill').classList.add('stale');
    $('asof').textContent = e.message;
  } finally {
    btn.classList.remove('loading');
  }
}

$('refreshBtn').addEventListener('click', () => {
  loadVol(true);
  loadFearGreed(true);
  loadNews(true);
});

let overlayRows = null;
let overlayDays = 126;

function drawOverlay(el, rows) {
  if (!el) return;
  if (!rows || rows.length < 2) {
    el.innerHTML = '<div style="padding:24px;color:#94a3b8;font-size:12px">叠加图数据加载中…</div>';
    return;
  }
  const CZ = window.ChartZoom;
  const w = el.clientWidth || 900;
  if (!el._czBaseH) el._czBaseH = Math.max(180, el.clientHeight || 300);
  const baseH = el._czBaseH;
  const L = 46, R = 54, T = 22, B = 26;
  const n = rows.length;
  const baseKey = `voloverlay:${n}:${rows[0].d}:${rows[n - 1].d}`;
  const czState = CZ ? CZ.state(el) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
  if (CZ) CZ.ensureBase(el, baseKey);
  const mp = 6;
  const xView = CZ ? CZ.view(n, czState, mp) : { vs: 0, ve: n - 1, span: n, zoom: 1 };
  const vs = xView.vs;
  const ve = xView.ve;
  const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
  const h = Math.round(T + B + Math.max(80, baseH - T - B) * yZoom);
  el.style.height = h + 'px';
  const iw = w - L - R;
  const ih = h - T - B;
  const xs = (i) => L + ((i - vs) / Math.max(1, ve - vs)) * iw;
  const visRows = rows.slice(vs, ve + 1);
  const vixVals = visRows.map((r) => r.vix);
  const qqqVals = visRows.map((r) => r.qqq);
  const pad = (a, b) => [a - (b - a) * 0.08, b + (b - a) * 0.08];
  const [v0, v1] = pad(Math.min(...vixVals), Math.max(...vixVals));
  const [q0, q1] = pad(Math.min(...qqqVals), Math.max(...qqqVals));
  const yv = (v) => T + ih - ((v - v0) / (v1 - v0)) * ih;
  const yq = (v) => T + ih - ((v - q0) / (q1 - q0)) * ih;
  const line = (vals, yf) => vals.map((v, i) => (i ? 'L' : 'M') + xs(vs + i).toFixed(1) + ' ' + yf(v).toFixed(1)).join(' ');
  const parts = [`<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none">`];

  for (let g = 0; g <= 4; g++) {
    const y = T + (ih * g) / 4;
    const vv = v1 - ((v1 - v0) * g) / 4;
    const qv = q1 - ((q1 - q0) * g) / 4;
    parts.push(`<line x1="${L}" y1="${y.toFixed(1)}" x2="${L + iw}" y2="${y.toFixed(1)}" stroke="rgba(148,163,184,0.1)"/>`);
    parts.push(`<text x="${L - 8}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" fill="#f87171" font-size="10">${vv.toFixed(1)}</text>`);
    parts.push(`<text x="${L + iw + 8}" y="${(y + 3.5).toFixed(1)}" fill="#38bdf8" font-size="10">${qv.toFixed(0)}</text>`);
  }

  const visN = visRows.length;
  const step = Math.max(1, Math.ceil(visN / 6));
  for (let j = 0; j < visN; j += step) {
    const i = vs + j;
    parts.push(`<text x="${xs(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" fill="#64748b" font-size="10">${rows[i].d.slice(5)}</text>`);
  }

  const qPath = line(qqqVals, yq);
  parts.push(`<path d="${qPath} L${xs(ve).toFixed(1)} ${T + ih} L${xs(vs).toFixed(1)} ${T + ih} Z" fill="rgba(56,189,248,0.06)" stroke="none"/>`);
  parts.push(`<path d="${qPath}" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linejoin="round"/>`);
  parts.push(`<path d="${line(vixVals, yv)}" fill="none" stroke="#f87171" stroke-width="2" stroke-linejoin="round"/>`);

  parts.push(`<circle cx="${L + 6}" cy="${T - 10}" r="4" fill="#f87171"/><text x="${L + 15}" y="${T - 6}" fill="#cbd5e1" font-size="11">VIX（左轴）</text>`);
  parts.push(`<circle cx="${L + 92}" cy="${T - 10}" r="4" fill="#38bdf8"/><text x="${L + 101}" y="${T - 6}" fill="#cbd5e1" font-size="11">QQQ（右轴）</text>`);

  const last = visRows[visN - 1];
  parts.push(`<circle cx="${xs(ve).toFixed(1)}" cy="${yv(last.vix).toFixed(1)}" r="3" fill="#f87171"/>`);
  parts.push(`<circle cx="${xs(ve).toFixed(1)}" cy="${yq(last.qqq).toFixed(1)}" r="3" fill="#38bdf8"/>`);

  parts.push(`<g class="ov-cursor" style="display:none">
    <line class="ov-guide" y1="${T}" y2="${T + ih}" stroke="rgba(226,232,240,0.35)" stroke-dasharray="3 3" stroke-width="1"/>
    <circle class="ov-dot-v" r="3.5" fill="#0b1220" stroke="#f87171" stroke-width="2"/>
    <circle class="ov-dot-q" r="3.5" fill="#0b1220" stroke="#38bdf8" stroke-width="2"/>
  </g>`);
  parts.push('</svg><div class="ov-tip"></div>');
  el.innerHTML = parts.join('');
  attachOverlayHover(el, { rows: visRows, xs: (j) => xs(vs + j), yv, yq, L, iw, T, ih, n: visN, w, h, vs });
  if (CZ) {
    const bar = CZ.mountBar(el, { showX: true, showY: true });
    CZ.bind(el, {
      controls: bar,
      svgSelector: 'svg',
      hitSelector: 'svg',
      getTotal: () => n,
      minPoints: mp,
      onChange: () => drawOverlay(el, rows),
    });
  }
}

function attachOverlayHover(el, g) {
  const svg = el.querySelector('svg');
  const tip = el.querySelector('.ov-tip');
  const cursor = svg && svg.querySelector('.ov-cursor');
  const guide = svg && svg.querySelector('.ov-guide');
  const dotV = svg && svg.querySelector('.ov-dot-v');
  const dotQ = svg && svg.querySelector('.ov-dot-q');
  if (!svg || !tip || !cursor) return;

  const fmt2 = (v) => (v == null ? '--' : Number(v).toFixed(2));
  const chg = (v, prev) => {
    if (v == null || prev == null || prev === 0) return '';
    const abs = v - prev;
    const p = (abs / prev) * 100;
    return (abs >= 0 ? '+' : '−') + Math.abs(abs).toFixed(2) + '（' + (p >= 0 ? '+' : '−') + Math.abs(p).toFixed(2) + '%）';
  };

  // 缓存布局，避免每帧 getBoundingClientRect 触发强制重排
  let rect = null;
  const refreshRect = () => { rect = svg.getBoundingClientRect(); };
  refreshRect();
  window.addEventListener('scroll', refreshRect, { passive: true });
  window.addEventListener('resize', refreshRect);
  svg.addEventListener('mouseenter', refreshRect);

  // 缓存浮层宽度，只在内容变化时重新测量
  let tipW = 190;
  let lastKey = '';

  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;

  const render = () => {
    rafId = 0;
    if (!rect || !rect.width) return;
    const mx = ((pendingX - rect.left) / rect.width) * g.w;
    let i = Math.round(((mx - g.L) / g.iw) * (g.n - 1));
    i = Math.max(0, Math.min(g.n - 1, i));
    const r = g.rows[i];
    const prev = i > 0 ? g.rows[i - 1] : null;
    const x = g.xs(i);

    cursor.style.display = '';
    guide.setAttribute('x1', x.toFixed(1));
    guide.setAttribute('x2', x.toFixed(1));
    dotV.setAttribute('cx', x.toFixed(1));
    dotV.setAttribute('cy', g.yv(r.vix).toFixed(1));
    dotQ.setAttribute('cx', x.toFixed(1));
    dotQ.setAttribute('cy', g.yq(r.qqq).toFixed(1));

    // 红涨绿跌
    const vCol = prev == null || r.vix >= prev.vix ? '#f87171' : '#34d399';
    const qCol = prev == null || r.qqq >= prev.qqq ? '#f87171' : '#34d399';
    const key = r.d + '|' + r.vix + '|' + r.qqq;
    if (key !== lastKey) {
      lastKey = key;
      tip.innerHTML =
        `<div class="ov-tip-date">${r.d}</div>` +
        `<div class="ov-tip-row"><i style="background:#f87171"></i>VIX <b>${fmt2(r.vix)}</b><span style="color:${vCol}">${chg(r.vix, prev?.vix)}</span></div>` +
        `<div class="ov-tip-row"><i style="background:#38bdf8"></i>QQQ <b>${fmt2(r.qqq)}</b><span style="color:${qCol}">${chg(r.qqq, prev?.qqq)}</span></div>`;
      tipW = tip.offsetWidth || 190;
    }
    tip.style.display = 'block';

    const cw = el.clientWidth || rect.width;
    const anchorPx = (x / g.w) * cw;
    // 靠右侧时翻到光标左边，避免贴边裁切
    let left = anchorPx + 14;
    if (left + tipW > cw - 8) left = anchorPx - tipW - 14;
    tip.style.left = Math.max(8, Math.min(cw - tipW - 8, left)) + 'px';
    const topPx = pendingY - rect.top - 18;
    tip.style.top = Math.max(4, Math.min(g.h - (tip.offsetHeight || 80) - 4, topPx)) + 'px';
  };

  const schedule = (clientX, clientY) => {
    pendingX = clientX;
    pendingY = clientY;
    if (rafId) return;
    rafId = requestAnimationFrame(render);
  };

  const hide = () => {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    cursor.style.display = 'none';
    tip.style.display = 'none';
  };

  svg.addEventListener('mousemove', (ev) => schedule(ev.clientX, ev.clientY), { passive: true });
  svg.addEventListener('mouseleave', hide);

  // 移动端：横向拖动查看数据，纵向仍可滚动页面
  let touchStart = null;
  svg.addEventListener('touchstart', (ev) => {
    const t = ev.touches[0];
    if (!t) return;
    touchStart = { x: t.clientX, y: t.clientY };
    refreshRect();
    schedule(t.clientX, t.clientY);
  }, { passive: true });
  svg.addEventListener('touchmove', (ev) => {
    const t = ev.touches[0];
    if (!t || !touchStart) return;
    const dx = Math.abs(t.clientX - touchStart.x);
    const dy = Math.abs(t.clientY - touchStart.y);
    if (dx > dy && dx > 6) ev.preventDefault();
    schedule(t.clientX, t.clientY);
  }, { passive: false });
  svg.addEventListener('touchend', () => { touchStart = null; hide(); }, { passive: true });
  svg.addEventListener('touchcancel', () => { touchStart = null; hide(); }, { passive: true });
}

async function loadOverlay(days) {
  overlayDays = days;
  const el = $('overlayChart');
  const note = $('overlayNote');
  try {
    const r = await fetch('/api/vol/overlay?days=' + days, { cache: 'no-store' });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
    overlayRows = d.rows || [];
    drawOverlay(el, overlayRows);
    const last = overlayRows[overlayRows.length - 1];
    note.textContent = `左轴 VIX · 右轴 QQQ · 日收盘 · ${overlayRows.length} 个交易日` + (last ? ` · 截至 ${last.d}` : '');
  } catch (e) {
    el.innerHTML = '<div style="padding:24px;color:#f59e0b;font-size:12px">叠加图加载失败：' + esc(e.message) + '</div>';
  }
}

$('overlayRange').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-days]');
  if (!btn) return;
  for (const b of $('overlayRange').querySelectorAll('button')) b.classList.toggle('active', b === btn);
  loadOverlay(Number(btn.dataset.days));
});

/* ---------------- 首屏加载进度 ---------------- */
const LB = {
  el: null,
  fill: null,
  pct: 0,
  timer: null,
  start() {
    this.el = $('loadbar');
    this.fill = $('loadbarFill');
    if (!this.el) return;
    this.el.classList.add('on');
    this.set(12);
    // 慢速自动爬升，长时间等待时也有反馈，最多爬到 88%
    this.timer = setInterval(() => {
      if (this.pct < 88) this.set(this.pct + (88 - this.pct) * 0.05);
    }, 400);
  },
  set(p) {
    this.pct = Math.max(this.pct, Math.min(100, p));
    if (this.fill) this.fill.style.width = this.pct + '%';
  },
  done() {
    clearInterval(this.timer);
    this.timer = null;
    this.set(100);
    setTimeout(() => {
      if (this.el) this.el.classList.remove('on');
      setTimeout(() => {
        if (this.fill) this.fill.style.width = '0%';
        this.pct = 0;
      }, 400);
    }, 320);
  },
};

/* 加载顺序：三条链路并行，谁先回来谁先渲染，全部到齐才收加载条
   这样首屏不用等最慢的那条，用户更早看到内容 */
async function boot() {
  renderRules();
  LB.start();

  const tasks = [
    loadFearGreed(false).catch(() => {}).then(() => LB.set(45)),
    loadOverlay(overlayDays).catch(() => {}).then(() => LB.set(72)),
    loadVol(false).catch(() => {}).then(() => LB.set(92)),
    loadNews(false).catch(() => {}),
  ];

  // 并行跑，但最多等 15 秒，超时也收掉加载条，避免永远卡着
  await Promise.race([
    Promise.all(tasks),
    new Promise((r) => setTimeout(r, 15000)),
  ]);

  LB.done();
}

boot();

// 每 30 分钟强制回源一次，拉 QQQ 最新价（?refresh=1 忽略 raw 缓存直连上游）
setInterval(() => loadVol(true), 30 * 60 * 1000);

let rt = null;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => {
    if (state) renderCharts(state, true);
    if (fng) renderFearGreed(fng);
    if (overlayRows) drawOverlay($('overlayChart'), overlayRows);
  }, 200);
});

document.addEventListener('site:moduleexpand', (e) => {
  const id = e.detail && e.detail.id;
  if ((id === 'volTerm' || id === 'volIntraday') && state) renderCharts(state, true);
  else if (id === 'fngHero' && fng) renderFearGreed(fng);
  else if (id === 'volOverlay' && overlayRows) drawOverlay($('overlayChart'), overlayRows);
});
})();
