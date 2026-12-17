// A 股全市场纳指 ETF 对比模块（旧页 /etf 与 V1–V5 主题页共用）。
// 数据来自 /api/etf 的 nasdaqEtfs（lib/etf-peers.js 采集，随 ETF 快照 15 分钟刷新）。
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const fmtNum = (v, digits = 2) => (v == null || !Number.isFinite(Number(v))
    ? '—'
    : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  const fmtPrice = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(3));
  const fmtPct = (v, digits = 2) => (v == null || !Number.isFinite(Number(v))
    ? '—'
    : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(digits)}%`);
  const toneCls = (v) => (v == null || !Number.isFinite(Number(v)) ? 'flat' : Number(v) > 0 ? 'up' : Number(v) < 0 ? 'down' : 'flat');
  const premCls = (p) => (p == null || !Number.isFinite(Number(p)) ? 'na' : Number(p) >= 10 ? 'danger' : Number(p) >= 3 ? 'warn' : 'ok');

  function fmtBeijing(iso) {
    if (!iso) return '--';
    const ms = Date.parse(iso);
    if (!Number.isFinite(ms)) return '--';
    const d = new Date(ms + 8 * 3600 * 1000);
    return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}`;
  }

  const QUICK_SORTS = [
    ['turnoverYi', '成交额'],
    ['sharesYi', '份额'],
    ['premiumPct', '溢价'],
    ['chgPct', '涨跌'],
  ];
  const COLUMNS = [
    { key: 'code', label: '代码 / 名称', left: true, type: 'text', def: 'asc' },
    { key: 'price', label: '最新价', def: 'desc' },
    { key: 'chgPct', label: '日内涨幅', def: 'desc' },
    { key: 'chg1wPct', label: '周内涨幅', def: 'desc' },
    { key: 'chg1mPct', label: '月内涨幅', def: 'desc' },
    { key: 'chgYtdPct', label: '今年涨幅', def: 'desc' },
    { key: 'iopv', label: 'IOPV', def: 'desc' },
    { key: 'premiumPct', label: '实时溢价', def: 'desc' },
    { key: 'sharesYi', label: '份额(亿份)', def: 'desc' },
    { key: 'volumeWanLots', label: '成交量(万手)', def: 'desc' },
    { key: 'turnoverYi', label: '成交额(亿元)', def: 'desc' },
    { key: 'turnoverRate', label: '换手率', def: 'desc' },
  ];

  const CORE_COLORS = { '513100': '#ef4444', '513300': '#8b5cf6', '159509': '#f59e0b' };
  const PALETTE = ['#3b82f6', '#10b981', '#ec4899', '#06b6d4', '#84cc16', '#f97316', '#6366f1', '#14b8a6', '#a855f7', '#0ea5e9', '#64748b', '#d946ef', '#22c55e', '#e11d48'];
  const METRICS = [
    { key: 'ret', label: '累计涨幅', unit: '%' },
    { key: 'amt', label: '成交额', unit: '亿元' },
    { key: 'tr', label: '换手率', unit: '%' },
    { key: 'sh', label: '份额(估)', unit: '亿份' },
  ];

  function ensureRoot() {
    let root = $('etfPeersModule');
    if (root) {
      root.classList.add('etp-module');
      return root;
    }
    root = document.createElement('section');
    root.id = 'etfPeersModule';
    root.className = 'etp-module';
    root.setAttribute('aria-label', 'A股纳指ETF全市场对比');
    const fc = $('etfForecastModule');
    if (fc && fc.parentElement) {
      fc.parentElement.insertBefore(root, fc.nextSibling);
      return root;
    }
    const pack = document.documentElement.dataset.pack;
    let anchor = null;
    if (pack === 'v2') anchor = $('watchlistBlock');
    else if (pack === 'v3') anchor = $('matrix');
    else if (pack === 'v1' || pack === 'v5') anchor = $('sec-verdict');
    if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(root, anchor);
    else {
      const main = document.querySelector('main');
      const first = main && main.querySelector('section');
      if (main && first) main.insertBefore(root, first.nextSibling);
      else (main || document.body).appendChild(root);
    }
    return root;
  }

  const root = ensureRoot();
  root.innerHTML = '<div class="etp-loading">正在加载 A 股全市场纳指 ETF 对比数据…</div>';

  let lastData = null;
  let lastSig = '';
  let sortKey = 'turnoverYi';
  let sortDir = 'desc';
  let chartMetric = 'ret';
  const chartHidden = new Set();
  let chartGeom = null;
  let hoverRaf = 0;
  let hoverEvt = null;

  const isNum = (v) => v != null && Number.isFinite(Number(v));

  function sortItems(items) {
    const key = sortKey;
    const dir = sortDir === 'asc' ? 1 : -1;
    const col = COLUMNS.find((c) => c.key === key);
    const text = !!(col && col.type === 'text');
    return items.slice().sort((a, b) => {
      let cmp = 0;
      if (text) {
        cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
      } else {
        const av = a[key];
        const bv = b[key];
        const aOk = isNum(av);
        const bOk = isNum(bv);
        if (!aOk && !bOk) cmp = 0;
        else if (!aOk) return 1;
        else if (!bOk) return -1;
        else cmp = Number(av) - Number(bv);
      }
      if (cmp !== 0) return cmp * dir;
      const at = isNum(a.turnoverYi) ? Number(a.turnoverYi) : -Infinity;
      const bt = isNum(b.turnoverYi) ? Number(b.turnoverYi) : -Infinity;
      if (bt !== at) return bt - at;
      const as = isNum(a.sharesYi) ? Number(a.sharesYi) : -Infinity;
      const bs = isNum(b.sharesYi) ? Number(b.sharesYi) : -Infinity;
      return bs - as;
    });
  }

  const sortInd = (key) => {
    if (sortKey !== key) return '<span class="etp-sort-ind" aria-hidden="true">↕</span>';
    return `<span class="etp-sort-ind on" aria-hidden="true">${sortDir === 'asc' ? '▲' : '▼'}</span>`;
  };
  const ariaSort = (key) => (sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none');

  function buildColorMap(codes) {
    const map = {};
    let k = 0;
    for (const code of codes.slice().sort()) {
      if (CORE_COLORS[code]) { map[code] = CORE_COLORS[code]; continue; }
      map[code] = PALETTE[k % PALETTE.length];
      k++;
    }
    return map;
  }

  function metricValues(series, key) {
    if (!series) return null;
    if (key === 'ret') {
      const closes = series.c || [];
      let base = null;
      for (const v of closes) {
        if (v != null && Number.isFinite(v) && v > 0) { base = v; break; }
      }
      if (base == null) return null;
      return closes.map((v) => (v == null || !Number.isFinite(v) || v <= 0 ? null : (v / base - 1) * 100));
    }
    return series[key] || null;
  }

  function metricFmt(v, key) {
    if (v == null || !Number.isFinite(v)) return '—';
    if (key === 'ret') return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
    if (key === 'tr') return `${v.toFixed(2)}%`;
    return v.toFixed(2);
  }

  function metricAxis(v, key) {
    if (key === 'ret' || key === 'tr') return `${v.toFixed(1)}%`;
    if (key === 'sh') return v >= 100 ? v.toFixed(0) : v.toFixed(1);
    return v.toFixed(v >= 10 ? 1 : 2);
  }

  function hideHover() {
    const guide = $('etpHoverGuide');
    const dots = $('etpHoverDots');
    const tip = $('etpChartTip');
    if (guide) guide.setAttribute('visibility', 'hidden');
    if (dots) dots.innerHTML = '';
    if (tip) tip.hidden = true;
  }

  function paintChart() {
    const box = $('etpChartSvgBox');
    const legend = $('etpChartLegend');
    const sub = $('etpChartSub');
    chartGeom = null;
    hideHover();
    if (!box || !legend) return;
    const peers = lastData && lastData.nasdaqEtfs;
    const hist = peers && peers.hist;
    const metric = METRICS.find((m) => m.key === chartMetric) || METRICS[0];
    const items = peers && Array.isArray(peers.items) ? peers.items : [];
    if (!hist || !Array.isArray(hist.dates) || hist.dates.length < 2 || !hist.byCode) {
      box.innerHTML = '<div class="etp-chart-empty">近 60 个交易日历史 K 线暂不可用，稍后随快照自动刷新</div>';
      legend.innerHTML = '';
      if (sub) sub.textContent = '';
      return;
    }
    const dates = hist.dates;
    const codes = items.map((it) => it.code).filter((c) => hist.byCode[c]);
    const colorOf = buildColorMap(codes);
    const visible = codes.filter((c) => !chartHidden.has(c));
    const series = new Map();
    let min = Infinity;
    let max = -Infinity;
    for (const code of visible) {
      const vals = metricValues(hist.byCode[code], metric.key);
      if (!vals) continue;
      series.set(code, vals);
      for (const v of vals) {
        if (v == null || !Number.isFinite(v)) continue;
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
    if (!series.size || !Number.isFinite(min) || !Number.isFinite(max)) {
      box.innerHTML = '<div class="etp-chart-empty">当前指标暂无可用数据，可切换其他指标或稍后刷新</div>';
    } else {
      const width = Math.max(280, Math.round(box.clientWidth || 960));
      const compact = width < 560;
      const height = compact ? 236 : 300;
      const pad = { l: compact ? 38 : 48, r: 12, t: 12, b: 22 };
      const plotW = width - pad.l - pad.r;
      const plotH = height - pad.t - pad.b;
      if (min === max) { min -= 1; max += 1; }
      const span = max - min;
      min -= span * 0.08;
      max += span * 0.08;
      // 成交额/换手率/份额不可能为负，留白后回夹到 0
      if (metric.key !== 'ret' && min < 0 && min > -span) min = 0;
      const n = dates.length;
      const x = (i) => pad.l + (n <= 1 ? 0 : (i / (n - 1)) * plotW);
      const y = (v) => pad.t + (1 - (v - min) / (max - min)) * plotH;
      const parts = [];
      parts.push(`<svg class="etp-chart-svg" viewBox="0 0 ${width} ${height}" width="100%" height="${height}" role="img" aria-label="${esc(`近 60 个交易日${metric.label}对比`)}">`);
      for (let g = 0; g <= 4; g++) {
        const v = min + ((max - min) * g) / 4;
        const gy = y(v);
        parts.push(`<line class="etp-grid-line" x1="${pad.l}" y1="${gy.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${gy.toFixed(1)}"/>`);
        parts.push(`<text class="etp-axis-label" x="${pad.l - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end">${esc(metricAxis(v, metric.key))}</text>`);
      }
      if (min < 0 && max > 0) {
        const zy = y(0);
        parts.push(`<line class="etp-zero-line" x1="${pad.l}" y1="${zy.toFixed(1)}" x2="${(width - pad.r).toFixed(1)}" y2="${zy.toFixed(1)}"/>`);
      }
      const xTicks = Math.min(compact ? 4 : 6, n);
      for (let k = 0; k < xTicks; k++) {
        const i = Math.round((k / Math.max(1, xTicks - 1)) * (n - 1));
        const anchor = k === 0 ? 'start' : k === xTicks - 1 ? 'end' : 'middle';
        const tx = k === 0 ? pad.l : k === xTicks - 1 ? width - pad.r : x(i);
        parts.push(`<text class="etp-axis-label" x="${tx.toFixed(1)}" y="${height - 6}" text-anchor="${anchor}">${esc(String(dates[i]).slice(5))}</text>`);
      }
      for (const [code, vals] of series) {
        const segs = [];
        let cur = [];
        for (let i = 0; i < vals.length; i++) {
          const v = vals[i];
          if (v == null || !Number.isFinite(v)) {
            if (cur.length > 1) segs.push(cur);
            cur = [];
            continue;
          }
          cur.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
        }
        if (cur.length > 1) segs.push(cur);
        if (!segs.length) continue;
        const d = segs.map((pts) => `M${pts.join('L')}`).join('');
        parts.push(`<path class="etp-line" data-code="${esc(code)}" d="${d}" fill="none" stroke="${colorOf[code] || '#94a3b8'}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><title>${esc(code)} ${esc(metric.label)}</title></path>`);
      }
      parts.push(`<line class="etp-hover-guide" id="etpHoverGuide" x1="0" y1="${pad.t}" x2="0" y2="${(pad.t + plotH).toFixed(1)}" visibility="hidden"/>`);
      parts.push('<g id="etpHoverDots"></g>');
      parts.push('</svg>');
      box.innerHTML = parts.join('');
      chartGeom = { pad, width, height, plotW, plotH, n, dates, series, colorOf, metric, min, max, rect: null, bodyRect: null, svg: box.querySelector('svg') };
      if (!box.dataset.hoverBound) {
        box.dataset.hoverBound = '1';
        box.addEventListener('pointermove', onChartMove);
        box.addEventListener('pointerleave', hideHover);
      }
    }
    legend.innerHTML = codes.map((code) => {
      const it = items.find((x) => x.code === code) || {};
      const hidden = chartHidden.has(code);
      const color = colorOf[code] || '#94a3b8';
      return `<button type="button" class="etp-chart-chip${hidden ? ' off' : ''}" data-code="${esc(code)}" aria-pressed="${!hidden}" title="${esc(`${code} ${it.name || ''}`)}"><span class="etp-chart-dot" style="background:${color}"></span>${esc(code)}${it.core ? '<span class="etp-chart-core">核心</span>' : ''}</button>`;
    }).join('');
    if (sub) sub.textContent = `${metric.label} · ${String(dates[0])} → ${String(dates[dates.length - 1])} · 悬停读数，点击图例显隐`;
  }

  function onChartMove(ev) {
    if (!chartGeom) return;
    hoverEvt = ev;
    if (!hoverRaf) {
      hoverRaf = requestAnimationFrame(() => {
        hoverRaf = 0;
        paintHover(hoverEvt);
      });
    }
  }

  function paintHover(ev) {
    const g = chartGeom;
    if (!g || !g.svg) return;
    if (!g.rect) g.rect = g.svg.getBoundingClientRect();
    if (!g.bodyRect) {
      const body = $('etpChartBody');
      if (!body) return;
      g.bodyRect = body.getBoundingClientRect();
    }
    if (g.rect.width <= 0) return;
    const px = (ev.clientX - g.rect.left) * (g.width / g.rect.width);
    const idx = Math.max(0, Math.min(g.n - 1, Math.round(((px - g.pad.l) / g.plotW) * (g.n - 1))));
    const guide = $('etpHoverGuide');
    const dots = $('etpHoverDots');
    const tip = $('etpChartTip');
    if (!guide || !dots || !tip) return;
    const gx = g.pad.l + (g.n <= 1 ? 0 : (idx / (g.n - 1)) * g.plotW);
    guide.setAttribute('x1', gx.toFixed(1));
    guide.setAttribute('x2', gx.toFixed(1));
    guide.setAttribute('visibility', 'visible');
    const rows = [];
    const dotParts = [];
    for (const [code, vals] of g.series) {
      const v = vals[idx];
      if (v == null || !Number.isFinite(v)) continue;
      const gy = g.pad.t + (1 - (v - g.min) / (g.max - g.min)) * g.plotH;
      dotParts.push(`<circle cx="${gx.toFixed(1)}" cy="${gy.toFixed(1)}" r="2.6" fill="${g.colorOf[code] || '#94a3b8'}"/>`);
      rows.push({ code, v });
    }
    dots.innerHTML = dotParts.join('');
    rows.sort((a, b) => b.v - a.v);
    tip.innerHTML = `<div class="etp-chart-tip-date">${esc(String(g.dates[idx]))}<span>${esc(g.metric.label)}</span></div>`
      + rows.map(({ code, v }) => `<div class="etp-chart-tip-row"><span class="etp-chart-dot" style="background:${g.colorOf[code] || '#94a3b8'}"></span><span class="etp-chart-tip-code">${esc(code)}</span><span class="etp-chart-tip-val">${esc(metricFmt(v, g.metric.key))}</span></div>`).join('')
      + `<div class="etp-chart-tip-unit">单位：${esc(g.metric.unit)}${g.metric.key === 'ret' ? '（区间首日收盘为基准）' : ''}</div>`;
    tip.hidden = false;
    const localX = ev.clientX - g.bodyRect.left;
    const localY = ev.clientY - g.bodyRect.top;
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = localX + 14;
    if (left + tw > g.bodyRect.width - 4) left = localX - tw - 14;
    left = Math.max(4, left);
    let top = localY - th / 2;
    top = Math.max(4, Math.min(top, g.bodyRect.height - th - 4));
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function setChartFocus(code) {
    const box = $('etpChartSvgBox');
    const svg = box && box.querySelector('svg');
    if (!svg) return;
    svg.classList.toggle('has-focus', !!code);
    svg.querySelectorAll('path.etp-line').forEach((p) => {
      p.classList.toggle('focus', p.getAttribute('data-code') === code);
    });
  }


  function render(data) {
    const peers = data && data.nasdaqEtfs;
    const rawItems = peers && Array.isArray(peers.items) ? peers.items : [];
    if (!peers || !rawItems.length) {
      const msg = peers && peers.error ? `全市场纳指 ETF 数据暂不可用（${peers.error}），请稍后刷新。` : '全市场纳指 ETF 数据暂不可用，请稍后刷新。';
      root.innerHTML = `<div class="etp-empty">${esc(msg)}</div>`;
      return;
    }
    const items = sortItems(rawItems);
    const summary = peers.summary || {};
    const count = summary.count != null ? summary.count : items.length;
    const coreCount = items.filter((x) => x.core).length;
    const maxPrem = summary.maxPremium;
    const quoteTxt = fmtBeijing(peers.quoteAt || peers.updatedAt);
    const sourceTxt = peers.source === 'tencent'
      ? '腾讯行情（东财接口异常时兜底）'
      : peers.source === 'eastmoney' ? '东方财富实时行情' : '行情缓存';
    const badges = [];
    if (peers.stale) badges.push('<span class="etp-badge stale">缓存回退 · 上游暂不可用</span>');
    if (peers.source === 'tencent') badges.push('<span class="etp-badge">腾讯兜底源</span>');
    badges.push('<span class="etp-badge accent">A 股全市场</span>');

    const summaryHtml = `
      <div class="etp-summary">
        <div class="etp-stat">
          <div class="k">纳入标的</div>
          <div class="v">${esc(fmtNum(count, 0))} 只</div>
          <div class="sub">核心跟踪 ${esc(fmtNum(coreCount, 0))} 只 · 覆盖纳指100 / 纳指科技 / 生物科技</div>
        </div>
        <div class="etp-stat">
          <div class="k">合计份额（亿份）</div>
          <div class="v">${esc(fmtNum(summary.totalSharesYi))}</div>
          <div class="sub">按行情总份额 / 流通市值反推汇总</div>
        </div>
        <div class="etp-stat">
          <div class="k">合计成交额（亿元）</div>
          <div class="v">${esc(fmtNum(summary.totalTurnoverYi))}</div>
          <div class="sub">当日场内成交额合计</div>
        </div>
        <div class="etp-stat">
          <div class="k">平均实时溢价</div>
          <div class="v ${premCls(summary.avgPremiumPct) === 'na' ? '' : summary.avgPremiumPct > 0 ? 'up' : 'down'}">${esc(fmtPct(summary.avgPremiumPct))}</div>
          <div class="sub">= 现价 ÷ IOPV − 1（全部标的均值）</div>
        </div>
        <div class="etp-stat">
          <div class="k">最高实时溢价</div>
          <div class="v danger">${maxPrem ? esc(fmtPct(maxPrem.premiumPct)) : '—'}</div>
          <div class="sub">${maxPrem ? esc(`${maxPrem.code} ${maxPrem.name}`) : '—'}</div>
        </div>
      </div>`;

    const sortHtml = `
      <div class="etp-toolbar">
        <div class="etp-sort" role="group" aria-label="对比表排序">
          <span>排序：</span>
          ${QUICK_SORTS.map(([key, label]) => {
            const on = key === sortKey;
            const dirTxt = on ? (sortDir === 'asc' ? '升序' : '降序') : '降序';
            return `<button type="button" class="etp-sort-btn${on ? ' on' : ''}" data-sort="${key}" aria-pressed="${on}" title="按${esc(label)}${dirTxt}排序，再次点击切换方向">${esc(label)}${on ? `<span class="etp-sort-ind on" aria-hidden="true">${sortDir === 'asc' ? '↑' : '↓'}</span>` : ''}</button>`;
          }).join('')}
        </div>
        <span class="etp-scroll-hint">左右滑动查看完整对比 · 点击表头排序 →</span>
      </div>`;

    const rowsHtml = items.map((it) => {
      const prem = it.premiumPct;
      const premTone = premCls(prem);
      const base = it.periodBase || {};
      const baseTitle = (d) => (d ? `基准日 ${d} 收盘` : '基准缺失（上市不足周期）');
      return `
        <tr data-code="${esc(it.code)}">
          <td class="etp-td-left">
            <div class="etp-name-row">
              <span class="etp-name">${esc(it.name || it.code)}</span>
              ${it.core ? '<span class="etp-tag core">核心跟踪</span>' : ''}
            </div>
            <div class="etp-code-row">
              <span class="etp-num">${esc(it.code)}</span>
              <span>${esc(it.market || '')}</span>
              <span class="etp-tag">${esc(it.benchmark || '纳斯达克100')}</span>
            </div>
          </td>
          <td class="etp-num etp-price">¥${esc(fmtPrice(it.price))}</td>
          <td class="etp-num"><span class="etp-chg ${toneCls(it.chgPct)}">${esc(fmtPct(it.chgPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.week))}"><span class="etp-ret ${toneCls(it.chg1wPct)}">${esc(fmtPct(it.chg1wPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.month))}"><span class="etp-ret ${toneCls(it.chg1mPct)}">${esc(fmtPct(it.chg1mPct))}</span></td>
          <td class="etp-num" title="${esc(baseTitle(base.year))}"><span class="etp-ret ${toneCls(it.chgYtdPct)}">${esc(fmtPct(it.chgYtdPct))}</span></td>
          <td class="etp-num">${esc(fmtPrice(it.iopv))}</td>
          <td><span class="etp-prem ${premTone}">${esc(fmtPct(prem))}</span></td>
          <td class="etp-num">${esc(fmtNum(it.sharesYi))}</td>
          <td class="etp-num">${esc(fmtNum(it.volumeWanLots))}</td>
          <td class="etp-num">${esc(fmtNum(it.turnoverYi))}</td>
          <td class="etp-num">${it.turnoverRate == null || !Number.isFinite(Number(it.turnoverRate)) ? '—' : esc(`${Number(it.turnoverRate).toFixed(2)}%`)}</td>
        </tr>`;
    }).join('');

    const chartHtml = `
      <div class="etp-chart-card" id="etpChartCard">
        <div class="etp-chart-head">
          <div class="etp-chart-title">
            <span class="etp-chart-name">近 60 个交易日走势对比</span>
            <span class="etp-chart-sub" id="etpChartSub"></span>
          </div>
          <div class="etp-chart-tabs" role="tablist" aria-label="切换对比指标">
            ${METRICS.map((m) => `<button type="button" role="tab" class="etp-chart-tab${chartMetric === m.key ? ' on' : ''}" data-metric="${m.key}" aria-selected="${chartMetric === m.key}">${esc(m.label)}</button>`).join('')}
          </div>
        </div>
        <div class="etp-chart-body" id="etpChartBody">
          <div class="etp-chart-svg-box" id="etpChartSvgBox"></div>
          <div class="etp-chart-tip" id="etpChartTip" hidden></div>
        </div>
        <div class="etp-chart-legend" id="etpChartLegend"></div>
      </div>`;

    root.innerHTML = `
      <div class="etp-head">
        <div class="etp-title-wrap">
          <div class="etp-kicker">A-SHARE NASDAQ ETF PEERS · FULL UNIVERSE</div>
          <h2 class="etp-title">A 股纳指 ETF 全市场对比</h2>
          <div class="etp-meta">共 ${esc(fmtNum(count, 0))} 只 · 行情时间 ${esc(quoteTxt)}（北京时间）· 数据源：${esc(sourceTxt)} · 随 /api/etf 每 15 分钟整点对齐刷新</div>
        </div>
        <div class="etp-head-badges">${badges.join('')}</div>
      </div>
      ${chartHtml}
      ${summaryHtml}
      ${sortHtml}
      <div class="etp-table-wrap">
        <table class="etp-table" aria-label="A股全市场纳指ETF对比表">
          <thead>
            <tr>
              ${COLUMNS.map((c) => `<th class="${c.left ? 'etp-th-left' : ''}" aria-sort="${ariaSort(c.key)}"><button type="button" class="etp-th-btn" data-sort="${c.key}" title="点击排序，再次点击切换升降序">${esc(c.label)}${sortInd(c.key)}</button></th>`).join('')}
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      <div class="etp-foot">
        <span>口径：日内涨幅 = 现价相对上一交易日收盘；周内涨幅 = 现价相对上周最后一个交易日收盘；月内涨幅 = 现价相对上月最后一个交易日收盘；今年涨幅 = 现价相对上年最后一个交易日收盘（自然周期，基准缺失显示 —，悬停单元格可看基准日）；实时溢价 =（现价 ÷ IOPV − 1）× 100%；份额由总份额或流通市值 ÷ 现价换算；成交量原始单位为手（1 手 = 100 份），表中折算为万手；成交额单位为亿元；涨红跌绿为 A 股习惯；点击表头或顶部快捷按钮可切换升/降序，缺失值始终置底。</span>
        <span>走势图取近 60 个交易日腾讯日 K：累计涨幅以区间首日收盘为基准；份额(估) = 成交量 ÷ 换手率；实时溢价无历史 IOPV 序列，仅见表格；点击图例可显隐标的，悬停图表读取逐日数值。</span>
        <span>代码 513100 / 513300 / 159509 为本站深度跟踪核心标的；其余为全市场同主题 ETF 横向对比，注意 159509（纳指科技）、513290（纳指生物科技）跟踪指数与纳指 100 不同。</span>
      </div>`;
    paintChart();
  }

  async function refreshEtfPeers(force, dataArg) {
    try {
      let data = dataArg && dataArg.nasdaqEtfs ? dataArg : null;
      if (!data) {
        const cache = window.EtfPackCache;
        data = cache && typeof cache.fetchApi === 'function'
          ? await cache.fetchApi({ force: !!force })
          : await fetch('/api/etf', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      }
      const peers = data && data.nasdaqEtfs;
      if (!peers || !Array.isArray(peers.items)) throw new Error('接口未返回 nasdaqEtfs');
      const sig = JSON.stringify([
        peers.updatedAt,
        peers.quoteAt,
        peers.stale,
        peers.source,
        sortKey,
        sortDir,
        peers.items.map((x) => [x.code, x.price, x.chgPct, x.chg1wPct, x.chg1mPct, x.chgYtdPct, x.periodBase && [x.periodBase.week, x.periodBase.month, x.periodBase.year], x.premiumPct, x.sharesYi, x.volumeWanLots, x.turnoverYi, x.turnoverRate]),
        peers.hist && Array.isArray(peers.hist.dates) ? [peers.hist.days, peers.hist.dates[0], peers.hist.dates[peers.hist.dates.length - 1]] : null,
      ]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      lastData = data;
      render(data);
    } catch (e) {
      if (!lastData) root.innerHTML = '<div class="etp-empty">全市场纳指 ETF 数据暂不可用，请稍后刷新。</div>';
    }
  }

  root.addEventListener('click', (ev) => {
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (chip) {
      const code = chip.getAttribute('data-code');
      if (!code) return;
      if (chartHidden.has(code)) chartHidden.delete(code);
      else chartHidden.add(code);
      paintChart();
      return;
    }
    const tab = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-tab') : null;
    if (tab) {
      const key = tab.getAttribute('data-metric');
      if (!key || key === chartMetric) return;
      chartMetric = key;
      root.querySelectorAll('.etp-chart-tab').forEach((b) => {
        const on = b.getAttribute('data-metric') === key;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      paintChart();
      return;
    }
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-sort]') : null;
    if (!btn || !root.contains(btn)) return;
    const next = btn.getAttribute('data-sort');
    const col = COLUMNS.find((c) => c.key === next);
    if (!col) return;
    if (next === sortKey) {
      sortDir = sortDir === 'desc' ? 'asc' : 'desc';
    } else {
      sortKey = next;
      sortDir = col.def || 'desc';
    }
    if (lastData) render(lastData);
  });

  root.addEventListener('mouseover', (ev) => {
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (chip) setChartFocus(chip.getAttribute('data-code'));
  });

  root.addEventListener('mouseout', (ev) => {
    const chip = ev.target && ev.target.closest ? ev.target.closest('.etp-chart-chip') : null;
    if (!chip) return;
    const to = ev.relatedTarget && ev.relatedTarget.closest ? ev.relatedTarget.closest('.etp-chart-chip') : null;
    if (to && to !== chip) return;
    setChartFocus(null);
  });

  window.addEventListener('scroll', () => {
    if (!chartGeom) return;
    chartGeom.rect = null;
    chartGeom.bodyRect = null;
  }, { passive: true, capture: true });

  let chartResizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      if ($('etpChartCard')) paintChart();
    }, 160);
  });

  window.refreshEtfPeers = refreshEtfPeers;
  refreshEtfPeers(false);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshEtfPeers(false);
  }, 60000);
})();
