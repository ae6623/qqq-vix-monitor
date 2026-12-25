// 中期选举走势对比组件（共享：旧页 /etf 挂在每日复盘下方，五主题页挂在 #sec-forecast 末尾）。
// 数据只读 /api/etf-midterm；图表手写 SVG，配色只走 etf-midterm.css 的 --mt-* token。
(function () {
  'use strict';

  const TITLE = '中期选举走势对比 2026 vs 2018';
  const DESC = '各自选举日收盘 = 100，按选后交易日对齐。';
  const DEFAULT = ['qqq', 'spx'];
  const ALL = ['qqq', 'spx'];
  const THEMES = ['v1', 'v2', 'v3', 'v4', 'v5'];
  const STATE_KEY = '__etf_midterm_ui_v2';

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const num = (v, d) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  const pct = (v, d = 2) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(d)}%`);
  const toneCls = (v) => (v == null || !Number.isFinite(Number(v)) || Math.abs(Number(v)) < 0.005 ? 'flat' : Number(v) > 0 ? 'up' : 'down');

  let data = null;
  let selected = new Set(DEFAULT);
  let mode = 'full';
  let hoverKey = '';
  let reqId = 0;
  let brushState = null;

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem(STATE_KEY) || '{}');
      if (Array.isArray(saved.sel)) {
        const next = saved.sel.filter((k) => ALL.includes(k));
        if (next.length) selected = new Set(next);
      }
      if (saved.mode === 'full' || saved.mode === 'same') mode = saved.mode;
    } catch (e) { /* ignore */ }
  }
  function saveState() {
    try { localStorage.setItem(STATE_KEY, JSON.stringify({ sel: Array.from(selected), mode })); } catch (e) { /* ignore */ }
  }

  function activeKeys() {
    const list = ALL.filter((k) => selected.has(k));
    return list.length ? list : DEFAULT.slice();
  }

  function seriesFor(key, win) {
    return (data && data.series && data.series[key] && data.series[key][win]) || null;
  }

  function buildChartModel() {
    const keys = activeKeys();
    const curYear = seriesFor(keys[0], 'current')?.year || 2026;
    const histYear = seriesFor(keys[0], 'history')?.year || 2018;
    const curEnd = Math.max(0, ...keys.map((k) => seriesFor(k, 'current')?.maxIdx || 0));
    const histEnd = Math.max(0, ...keys.map((k) => seriesFor(k, 'history')?.maxIdx || 0));
    const maxIdx = mode === 'same' ? Math.min(curEnd, histEnd) : Math.max(curEnd, histEnd);
    const lines = [];
    for (const key of keys) {
      for (const win of ['history', 'current']) {
        const w = seriesFor(key, win);
        if (!w || !Array.isArray(w.points)) continue;
        const pts = w.points.filter((p) => p.i <= maxIdx);
        if (!pts.length) continue;
        lines.push({
          key,
          win,
          year: w.year,
          meta: w,
          pts,
          // 颜色分组：QQQ 使用红/蓝（默认与截图一致），标普 500 使用琥珀/紫区分；多选时同图叠加。
          cls: `mt-line mt-${key}-${win}`,
        });
      }
    }
    return { c: curYear, h: histYear, maxIdx, lines, keys };
  }

  function yearLabel(y) { return String(y); }

  function lineColorClass(key, win) { return `mt-c-${key}-${win}`; }
  function dotColorClass(key, win) { return `mt-d-${key}-${win}`; }

  function render() {
    const host = document.getElementById('etfMidtermBox') || document.getElementById('etfMidtermThemeBox');
    if (!host) return;
    const onTheme = !!document.documentElement.dataset.pack;
    const card = host;
    if (!data || !data.series) {
      card.innerHTML = '<div class="mt-empty">中期选举走势数据暂不可用，请稍后刷新。</div>';
      return;
    }
    const keys = activeKeys();
    const model = buildChartModel();
    const mainKey = keys[0];
    const cur = seriesFor(mainKey, 'current');
    const hist = seriesFor(mainKey, 'history');

    const chips = ALL.map((k) => {
      const ins = (data.instruments || []).find((x) => x.key === k) || { key: k, short: k === 'qqq' ? 'QQQ' : '标普 500', name: k === 'qqq' ? 'QQQ · 纳指 100 ETF' : '标普 500 指数' };
      const on = selected.has(k);
      return `<button type="button" class="mt-chip${on ? ' on' : ''}" data-mt-inst="${esc(k)}" aria-pressed="${on}">${esc(ins.short)}</button>`;
    }).join('');

    const legend = model.lines.map((ln) => {
      const w = ln.meta;
      const last = w.last || {};
      const label = `${ln.key === 'qqq' ? 'QQQ' : '标普 500'} ${yearLabel(ln.year)}`;
      const note = ln.win === 'current'
        ? `${num(last.close, 2)} 点 · 较选举日 ${pct(last.vsBasePct)}`
        : (w.recovery ? `修复 ${w.recovery.naturalDays} 天 · ${num(w.recovery.close, 2)} 点` : `低点回撤 ${pct(w.low?.drawdownPct)}`);
      return `<span class="mt-leg"><i class="mt-swatch ${lineColorClass(ln.key, ln.win)}"></i><b>${esc(label)}</b><span class="mt-leg-val ${toneCls(ln.win === 'current' ? last.vsBasePct : (w.recovery ? last.vsBasePct : -Math.abs(w.low?.drawdownPct || 0)))}">${esc(note)}</span></span>`;
    }).join('');

    const cards = keys.map((k) => {
      const yc = seriesFor(k, 'current');
      const yh = seriesFor(k, 'history');
      if (!yc || !yh) return '';
      const ins = (data.instruments || []).find((x) => x.key === k) || { short: k };
      const histRec = yh.recovery
        ? `修复所有跌幅 · 共 ${yh.recovery.naturalDays} 天（${esc(yh.recovery.d)} · ${num(yh.recovery.close, 2)} 点）`
        : '窗口内尚未修复';
      const curRec = yc.recovery
        ? `已修复（${esc(yc.recovery.d)} · ${yc.recovery.naturalDays} 天）`
        : `距选后高点 ${pct(yc.low && yc.high ? ((yc.last.close / yc.high.close) - 1) * 100 : null)} · 当前低点回撤 ${pct(yc.low?.drawdownPct)}`;
      return `<div class="mt-stat">
        <div class="mt-stat-head"><b>${esc(ins.short || k)}</b><span>${esc(yc.year)} vs ${esc(yh.year)}</span></div>
        <div class="mt-stat-row"><span class="k">${esc(yc.year)} 最新</span><span class="v">${esc(yc.last.d)} · ${num(yc.last.close, 2)} 点</span><span class="chg ${toneCls(yc.last.vsBasePct)}">较选举日 ${pct(yc.last.vsBasePct)}</span></div>
        <div class="mt-stat-row"><span class="k">${esc(yc.year)} 回撤</span><span class="v">${esc(yc.low.d)} · ${num(yc.low.close, 2)} 点</span><span class="chg down">${pct(yc.low.drawdownPct)}</span></div>
        <div class="mt-stat-row"><span class="k">${esc(yh.year)} 低点回撤</span><span class="v">${esc(yh.low.d)} · ${num(yh.low.close, 2)} 点</span><span class="chg down">${pct(yh.low.drawdownPct)}</span></div>
        <div class="mt-stat-row"><span class="k">${esc(yh.year)} 修复</span><span class="v">${esc(histRec)}</span></div>
        <div class="mt-stat-note">${esc(yc.year)} 状态：${esc(curRec)}</div>
      </div>`;
    }).join('');

    const bodyHtml = `
      <div class="etf-midterm" id="etfMidtermContent">
        <div class="mt-top">
          <div class="mt-title-wrap">
            <div class="mt-kicker">${esc(keys.map((k) => (k === 'qqq' ? 'QQQ · 纳指 100 ETF' : '标普 500 指数')).join(' / '))}</div>
            <div class="mt-title">${esc(TITLE)}</div>
            <div class="mt-desc">${esc(DESC)}</div>
          </div>
          <div class="mt-seg" role="group" aria-label="对比模式">
            <button type="button" class="${mode === 'full' ? 'on' : ''}" data-mt-mode="full">完整走势</button>
            <button type="button" class="${mode === 'same' ? 'on' : ''}" data-mt-mode="same">同期对比</button>
          </div>
        </div>
        <div class="mt-controls">
          <div class="mt-chips" role="group" aria-label="选择指数（可多选）">${chips}</div>
          <div class="mt-hint">${mode === 'same' ? '同期对比：把 2018 线裁剪到 2026 已走到的交易日' : '完整走势：2018 展示到修复日，2026 展示到最新收盘'}</div>
        </div>
        <div class="mt-legend">${legend}</div>
        <div class="mt-chart-wrap" id="etfMidtermChartWrap" aria-label="中期选举后走势归一化折线图"></div>
        <div class="mt-readout" id="etfMidtermReadout" aria-live="polite">悬停图表查看 D+n 归一化点位与回撤</div>
        <div class="mt-stats">${cards}</div>
        <div class="mt-foot" id="etfMidtermFoot"></div>
      </div>`;

    const summarySub = `各自选举日收盘 = 100 · 按选后交易日对齐 · 标普 500 / QQQ 多选（默认 QQQ + 标普 500）`;
    if (!onTheme) {
      const prev = card.querySelector('#etfMidtermCard');
      const wasOpen = !!(prev && prev.open);
      const sum = window.EtfNode
        ? window.EtfNode.summaryHtml('⑦', '中期选举走势对比 2026 vs 2018', {
          pillHtml: `<span class="mt-pill">${esc(keys.map((k) => (k === 'qqq' ? 'QQQ' : '标普500')).join(' + '))}</span>`,
          subHtml: `<span class="etp-node-sub">${esc(summarySub)}</span>`,
        })
        : `<span class="etp-node-title">中期选举走势对比 2026 vs 2018</span>`;
      card.innerHTML = `<details class="etp-fold etp-node-fold etf-page-node mt-node" id="etfMidtermCard"${wasOpen ? ' open' : ''}>
        <summary class="etp-fold-summary">${sum}</summary>
        <div class="etp-fold-body etf-page-node-body">${bodyHtml}</div>
      </details>`;
    } else {
      card.innerHTML = `<div class="mt-node mt-theme-node">${bodyHtml}</div>`;
    }
    paintChart();
    bind(card);
    fillFoot();
  }

  function renderNote() {
    if (!data || !data.updatedAt) return '';
    const d = new Date(data.updatedAt);
    const stamp = Number.isNaN(d.getTime()) ? '' : d.toLocaleString('zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    return stamp ? `更新 ${stamp}` : '';
  }

  function fillFoot() {
    const foot = document.getElementById('etfMidtermFoot');
    if (!foot || !data || !data.series) return;
    const keys = activeKeys();
    const parts = [];
    for (const k of keys) {
      const cur = seriesFor(k, 'current');
      const hist = seriesFor(k, 'history');
      if (!cur || !hist) continue;
      const name = k === 'qqq' ? 'QQQ' : '标普 500';
      parts.push(`${name}：${cur.electionDate} = 100（${num(cur.base, 2)} 点）；${hist.electionDate} = 100（${num(hist.base, 2)} 点）`);
    }
    foot.innerHTML = `<div class="mt-footline">${esc(parts.join(' · '))}${renderNote() ? ` · ${esc(renderNote())}` : ''}</div>
      <div class="mt-footline">D+0 为选举日。回撤以选后高点为基准，修复用时从低点起按自然日计。</div>`;
  }

  function paintChart() {
    const wrap = document.getElementById('etfMidtermChartWrap');
    if (!wrap || !data || !data.series) return;
    const model = buildChartModel();
    const maxIdx = Math.max(1, model.maxIdx);
    const total = maxIdx + 1;
    const bKey = `${model.keys.join('+')}|${mode}|${maxIdx}`;
    const minSpan = Math.min(total, 6);
    if (!brushState || brushState.key !== bKey) {
      brushState = { key: bKey, s: 0, e: total - 1 };
    } else {
      brushState.s = Math.max(0, Math.min(total - minSpan, brushState.s));
      brushState.e = Math.max(brushState.s + minSpan - 1, Math.min(total - 1, brushState.e));
    }
    const bs = brushState.s;
    const be = brushState.e;
    const baseCount = be - bs + 1;
    const CZ = window.ChartZoom;
    if (CZ) CZ.ensureBase(wrap, `${bKey}|${bs}-${be}`);
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    const xView = CZ ? CZ.view(baseCount, czState, 6) : { vs: 0, ve: baseCount - 1, span: baseCount, zoom: 1 };
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const vStart = bs + xView.vs;
    const vEnd = bs + xView.ve;
    wrap._mtBaseCount = baseCount;

    let stage = wrap.querySelector(':scope > .mt-stage');
    if (!stage) {
      wrap.innerHTML = '<div class="mt-stage"></div><div class="mt-brush"></div>';
      stage = wrap.querySelector(':scope > .mt-stage');
    }
    const brushBox = wrap.querySelector(':scope > .mt-brush');
    if (brushBox) {
      if (total > minSpan && window.UIKit && typeof window.UIKit.mountTimeBrush === 'function') {
        if (brushBox.dataset.mtBrushKey !== bKey) {
          brushBox.innerHTML = '';
          brushBox.dataset.mtBrushKey = bKey;
          window.UIKit.mountTimeBrush(brushBox, {
            dates: Array.from({ length: total }, (_, i) => `D+${i}`),
            startIdx: bs,
            endIdx: be,
            minSpan,
            onChange: (ns, ne) => {
              if (!brushState || brushState.key !== bKey) return;
              brushState.s = ns;
              brushState.e = ne;
              if (CZ) CZ.resetX(CZ.state(wrap));
              paintChart();
            },
          });
        }
      } else if (brushBox.innerHTML) {
        brushBox.innerHTML = '';
        delete brushBox.dataset.mtBrushKey;
      }
    }

    const W = Math.max(300, Math.floor(stage.clientWidth || 900));
    const out = renderChartSvg(model, W, { vStart, vEnd, yZoom });
    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = `${toolbarHtml}${out.html}`;
    wrap._mtView = out.geom;
    hoverKey = '';
    updateReadout(null, model);
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.mt-svg',
        hitSelector: '.mt-plot-hit',
        getTotal: () => wrap._mtBaseCount || 0,
        minPoints: 6,
        onChange: () => paintChart(),
      });
    }
  }

  function renderChartSvg(model, W, view) {
    const compact = W < 560;
    const padL = compact ? 32 : 42;
    const padR = compact ? 12 : 16;
    const padT = compact ? 26 : 30;
    const padB = compact ? 30 : 34;
    const basePlotH = Math.max(80, (compact ? 250 : 300) - padT - padB);
    const yZoom = view && view.yZoom > 1 ? view.yZoom : 1;
    const plotH = Math.round(basePlotH * yZoom);
    const H = padT + padB + plotH;
    const plotW = Math.max(60, W - padL - padR);
    const maxIdx = Math.max(1, model.maxIdx);
    const vStart = view ? Math.max(0, Math.min(maxIdx, view.vStart)) : 0;
    const vEnd = view ? Math.max(vStart, Math.min(maxIdx, view.vEnd)) : maxIdx;
    const spanV = Math.max(1, vEnd - vStart);
    const vis = (ln) => ln.pts.filter((p) => p.i >= vStart && p.i <= vEnd);
    const vals = [];
    for (const ln of model.lines) for (const p of vis(ln)) if (Number.isFinite(p.norm)) vals.push(p.norm);
    if (!vals.length) return { html: '<div class="mt-empty">暂无走势数据</div>', geom: null };
    const isFull = vStart === 0 && vEnd === maxIdx;
    let lo = Math.floor((Math.min(...vals) - 1) / 2) * 2;
    let hi = Math.ceil((Math.max(...vals) + 1) / 2) * 2;
    if (isFull) {
      lo = Math.min(lo, 94);
      hi = Math.max(hi, 104);
      if (hi - lo < 8) { hi += 4; lo -= 4; }
    } else if (hi - lo < 6) {
      hi += 2; lo -= 2;
    }
    const xOf = (i) => padL + ((i - vStart) / spanV) * plotW;
    const yOf = (v) => padT + (1 - ((v - lo) / (hi - lo))) * plotH;
    const xMaxTicks = Math.max(2, Math.floor(plotW / (compact ? 56 : 84)));
    const rawStep = Math.max(1, Math.ceil(spanV / xMaxTicks));
    const niceStep = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60, 90];
    const xStep = niceStep.find((s) => s >= rawStep) || rawStep;
    const ticks = [];
    for (let i = Math.ceil(vStart / xStep) * xStep; i <= vEnd; i += xStep) ticks.push(i);
    const minTickPx = compact ? 44 : 56;
    if (!ticks.length) ticks.push(vStart);
    if (ticks[0] > vStart && (xOf(ticks[0]) - xOf(vStart)) >= minTickPx) ticks.unshift(vStart);
    if (ticks[ticks.length - 1] < vEnd && (xOf(vEnd) - xOf(ticks[ticks.length - 1])) >= minTickPx) ticks.push(vEnd);
    const yRange = hi - lo;
    const yStep = yRange > 30 ? 8 : yRange > 14 ? 5 : yRange > 6 ? 2 : 1;
    const yTicks = [];
    for (let v = Math.ceil(lo / yStep) * yStep; v <= hi; v += yStep) yTicks.push(v);

    const parts = [];
    parts.push(`<svg class="mt-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="中期选举后走势归一化对比折线图，2026 与 2018 各自选举日收盘为 100">`);
    parts.push('<defs>' +
      '<pattern id="mtHatchSp" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" class="mt-hatch-line"/></pattern>' +
      '</defs>');
    for (const v of yTicks) {
      const y = yOf(v).toFixed(1);
      parts.push(`<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" class="mt-grid${v === 100 ? ' mt-grid-100' : ''}"/>`);
      parts.push(`<text x="${padL - 6}" y="${Number(y) + 3.5}" text-anchor="end" class="mt-tick">${v}</text>`);
    }
    if (lo < 100 && hi > 100) {
      const y100 = yOf(100).toFixed(1);
      parts.push(`<line x1="${padL}" y1="${y100}" x2="${W - padR}" y2="${y100}" class="mt-grid-base"/>`);
    }
    for (const i of ticks) {
      const x = xOf(i).toFixed(1);
      parts.push(`<line x1="${x}" y1="${padT}" x2="${x}" y2="${H - padB}" class="mt-grid-v"/>`);
      const anchor = i === vStart ? 'start' : i === vEnd ? 'end' : 'middle';
      parts.push(`<text x="${x}" y="${H - 10}" text-anchor="${anchor}" class="mt-tick">D+${i}</text>`);
    }
    parts.push(`<rect x="${padL}" y="${padT}" width="${plotW.toFixed(1)}" height="${plotH}" class="mt-plot-hit" fill="transparent"/>`);

    for (const ln of model.lines) {
      const pts = vis(ln);
      if (!pts.length) continue;
      const d = pts.map((p, idx) => `${idx ? 'L' : 'M'} ${xOf(p.i).toFixed(1)} ${yOf(p.norm).toFixed(1)}`).join(' ');
      parts.push(`<path d="${d}" class="mt-path ${lineColorClass(ln.key, ln.win)}"/>`);
      const last = pts[pts.length - 1];
      parts.push(`<circle cx="${xOf(last.i).toFixed(1)}" cy="${yOf(last.norm).toFixed(1)}" r="${compact ? 3.4 : 4.2}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
      // 关键点：低点与修复点（仅历史线，落在当前可视区间才画）
      if (ln.win === 'history') {
        const w = ln.meta;
        if (w.low) {
          const lowPt = pts.find((p) => p.d === w.low.d);
          if (lowPt) parts.push(`<circle cx="${xOf(lowPt.i).toFixed(1)}" cy="${yOf(lowPt.norm).toFixed(1)}" r="${compact ? 3.2 : 3.8}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
        }
        if (w.recovery) {
          const recPt = pts.find((p) => p.d === w.recovery.d);
          if (recPt) parts.push(`<circle cx="${xOf(recPt.i).toFixed(1)}" cy="${yOf(recPt.norm).toFixed(1)}" r="${compact ? 3.2 : 3.8}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
        }
      }
    }

    // 文本宽度估算（10.5px Inter + CJK），用于末端标签与标注块跨类避让
    const estTextW = (s, fs) => {
      let w = 0;
      for (const ch of String(s)) {
        const c = ch.charCodeAt(0);
        w += c > 255 ? fs : c === 32 ? fs * 0.34 : fs * 0.64;
      }
      return w;
    };
    const boxHit = (p, q) => !(p.x1 <= q.x0 - 3 || q.x1 <= p.x0 - 3 || p.y1 <= q.y0 - 3 || q.y1 <= p.y0 - 3);

    // 历史线回撤/修复标注（全部已选标的）：每块两行，按基线排序推开防重叠，触底整组上移
    const lineGap = 15;
    const needY = lineGap + 15 + 4;
    const annos = [];
    for (const hist of model.lines.filter((ln) => ln.win === 'history')) {
      const w = hist.meta;
      const pts = vis(hist);
      const lowPt = pts.find((p) => p.d === w.low?.d);
      if (lowPt) {
        const lx = xOf(lowPt.i);
        const ly = yOf(lowPt.norm);
        const anchor = lx > W - 150 ? 'end' : lx < 90 ? 'start' : 'middle';
        const tx = anchor === 'end' ? Math.min(W - padR, lx - 6) : anchor === 'start' ? Math.max(padL, lx + 6) : lx;
        annos.push({ cls: lineColorClass(hist.key, hist.win), x: tx, anchor, baseY: Math.min(H - padB - 4, ly + lineGap + 6), text: `回撤 ${pct(w.low.drawdownPct)}`, sub: `${w.low.d} · ${num(w.low.close, 2)} 点`, kind: 'down' });
      }
      if (w.recovery) {
        const recPt = pts.find((p) => p.d === w.recovery.d);
        if (recPt) {
          const rx = xOf(recPt.i);
          const ry = yOf(recPt.norm);
          const anchor = rx > W - 165 ? 'end' : 'start';
          const tx = anchor === 'end' ? Math.min(W - padR, rx - 3) : Math.max(padL, rx + 3);
          annos.push({ cls: lineColorClass(hist.key, hist.win), x: tx, anchor, baseY: Math.max(padT + lineGap + 10, ry - lineGap - 7), text: `修复所有跌幅，共 ${w.recovery.naturalDays} 天`, sub: `${w.recovery.d} · ${num(w.recovery.close, 2)} 点`, kind: 'up' });
        }
      }
    }
    annos.sort((a, b) => a.baseY - b.baseY);
    const overlapX = (a, b) => Math.abs(a.x - b.x) < 150 || (a.anchor === b.anchor && a.anchor !== 'middle');
    for (let j = 1; j < annos.length; j++) {
      const prev = annos[j - 1];
      const cur = annos[j];
      if (overlapX(prev, cur) && cur.baseY < prev.baseY + needY) cur.baseY = prev.baseY + needY;
    }
    const maxBaseY = H - padB - 4;
    const minBaseY = lineGap + 12;
    for (let j = annos.length - 1; j >= 0; j--) {
      const cur = annos[j];
      if (cur.baseY > maxBaseY) cur.baseY = maxBaseY;
      if (j > 0) {
        const prev = annos[j - 1];
        if (overlapX(prev, cur) && prev.baseY > cur.baseY - needY) prev.baseY = Math.max(minBaseY, cur.baseY - needY);
      }
    }
    for (const a of annos) {
      a.w = Math.max(estTextW(a.text, 10.5), estTextW(a.sub, 10)) + 8;
      a.x0 = a.anchor === 'end' ? a.x - a.w : a.anchor === 'start' ? a.x : a.x - a.w / 2;
      a.x1 = a.x0 + a.w;
      a.y0 = a.baseY - lineGap - 12;
      a.y1 = a.baseY + 3;
    }
    for (const a of annos) {
      const y = a.baseY;
      parts.push(`<text x="${a.x.toFixed(1)}" y="${(y - lineGap).toFixed(1)}" text-anchor="${a.anchor}" class="mt-anno mt-anno-${a.kind} ${a.cls}">${esc(a.text)}</text>`);
      parts.push(`<text x="${a.x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${a.anchor}" class="mt-anno-sub">${esc(a.sub)}</text>`);
    }

    // 当前线末端标签（所有已选标的，含标普 500）：取各自可视区间末点，按 y 排序推开并避让标注块
    const endLabels = [];
    for (const ln of model.lines) {
      if (ln.win !== 'current') continue;
      const pts = vis(ln);
      if (!pts.length) continue;
      const last = pts[pts.length - 1];
      endLabels.push({ ln, x: xOf(last.i), y: yOf(last.norm), w: ln.meta, last });
    }
    endLabels.sort((a, b) => a.y - b.y);
    const gapY = compact ? 16 : 17;
    const labelBox = (e, ty) => {
      const x0 = e.anchorEnd ? e.tx - e.tw : e.tx;
      return { x0, x1: x0 + e.tw, y0: ty - 12, y1: ty + 3 };
    };
    for (const e of endLabels) {
      e.text = `${num(e.last.close, 2)} 点 · ${pct(((e.last.close / e.w.base) - 1) * 100)}`;
      e.anchorEnd = e.x > W - 150;
      e.tx = e.anchorEnd ? Math.min(W - padR, e.x - 8) : e.x + 8;
      e.tw = estTextW(e.text, 10.5) + 6;
      e.ty = Math.max(padT + 10, e.y + 3.5);
    }
    const maxLabelY = padT + plotH - 2;
    for (let i = 0; i < endLabels.length; i++) {
      const e = endLabels[i];
      for (let guard = 0; guard < 12; guard++) {
        const lb = labelBox(e, e.ty);
        const blocker = annos.find((a) => boxHit(lb, a));
        if (blocker) {
          const minTy = i > 0 ? endLabels[i - 1].ty + gapY : padT + 10;
          const cands = [blocker.y0 - 6, blocker.y1 + 16]
            .filter((ty) => ty >= minTy && ty <= maxLabelY)
            .sort((x, y) => Math.abs(x - e.ty) - Math.abs(y - e.ty));
          const free = cands.find((ty) => !annos.some((a) => boxHit(labelBox(e, ty), a)));
          e.ty = free != null ? free : blocker.y1 + 16;
          continue;
        }
        if (i > 0 && e.ty < endLabels[i - 1].ty + gapY) { e.ty = endLabels[i - 1].ty + gapY; continue; }
        break;
      }
    }
    const minLabelY = padT + 10;
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (let j = endLabels.length - 1; j >= 0; j--) {
        const e = endLabels[j];
        const limit = j === endLabels.length - 1 ? maxLabelY : endLabels[j + 1].ty - gapY;
        if (e.ty <= limit) continue;
        let ty = limit;
        for (let guard = 0; guard < 12 && ty >= minLabelY; guard++) {
          const blocker = annos.find((a) => boxHit(labelBox(e, ty), a));
          if (!blocker) break;
          ty = blocker.y0 - 6;
        }
        if (ty >= minLabelY) { e.ty = ty; changed = true; }
      }
      if (!changed) break;
    }
    for (const e of endLabels) {
      const ty = e.ty;
      if (Math.abs(ty - (yOf(e.last.norm) + 3.5)) > 1) {
        parts.push(`<line x1="${e.x.toFixed(1)}" y1="${yOf(e.last.norm).toFixed(1)}" x2="${(e.anchorEnd ? e.x - 4 : e.x + 4).toFixed(1)}" y2="${ty.toFixed(1)}" class="mt-leader ${lineColorClass(e.ln.key, e.ln.win)}"/>`);
      }
      parts.push(`<text x="${e.tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${e.anchorEnd ? 'end' : 'start'}" class="mt-label ${lineColorClass(e.ln.key, e.ln.win)}">${esc(e.text)}</text>`);
    }

    // 悬停热区按可视交易日列
    for (let i = vStart; i <= vEnd; i++) {
      const x0 = Math.max(padL, xOf(i - 0.5));
      const x1 = Math.min(padL + plotW, xOf(i + 0.5));
      if (x1 - x0 < 0.5) continue;
      parts.push(`<rect x="${x0.toFixed(1)}" y="${padT}" width="${(x1 - x0).toFixed(1)}" height="${plotH}" class="mt-hit" data-mt-i="${i}" fill="transparent"/>`);
    }
    parts.push('</svg>');
    return { html: parts.join(''), geom: { padL, padR, padT, padB, W, H, vStart, vEnd } };
  }

  function updateReadout(i, modelArg) {
    const out = document.getElementById('etfMidtermReadout');
    if (!out) return;
    const model = modelArg || (data ? buildChartModel() : null);
    if (!model) { out.textContent = '悬停图表查看各交易日归一化点位'; return; }
    if (i == null) {
      out.innerHTML = '<span class="mt-rd-empty">悬停图表查看 D+n 归一化点位与回撤</span>';
      return;
    }
    const bits = [];
    for (const ln of model.lines) {
      const p = ln.pts.find((x) => x.i === i);
      if (!p) continue;
      const name = `${ln.key === 'qqq' ? 'QQQ' : '标普500'} ${ln.year}`;
      const w = ln.meta;
      const dd = p.close && w.high ? ((p.close / w.high.close) - 1) * 100 : null;
      bits.push(`<span class="mt-rd-item"><span class="mt-rd-name ${lineColorClass(ln.key, ln.win)}">${esc(name)}</span><span class="mt-rd-date">${esc(p.d)}</span><span class="mt-rd-pt">${esc(num(p.close, 2))} 点</span><span class="mt-rd-norm">${esc(p.norm.toFixed(2))}</span>${dd != null ? `<span class="mt-rd-dd ${toneCls(dd)}">回撤 ${esc(pct(dd))}</span>` : ''}</span>`);
    }
    out.innerHTML = `<span class="mt-rd-day">D+${i}</span>${bits.join('<span class="mt-rd-sep">·</span>')}`;
  }

  function bind(host) {
    if (!host || host.dataset.mtBound === '1') return;
    host.dataset.mtBound = '1';
    host.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-mt-inst]');
      if (chip) {
        const k = chip.getAttribute('data-mt-inst');
        if (selected.has(k)) {
          if (selected.size <= 1) return;
          selected.delete(k);
        } else selected.add(k);
        saveState();
        render();
        return;
      }
      const modeBtn = e.target.closest('[data-mt-mode]');
      if (modeBtn) {
        const m = modeBtn.getAttribute('data-mt-mode');
        if (m !== mode) { mode = m; saveState(); render(); }
      }
    });
    host.addEventListener('pointermove', (e) => {
      const hit = e.target.closest && e.target.closest('[data-mt-i]');
      if (!hit) return;
      const i = Number(hit.getAttribute('data-mt-i'));
      if (!Number.isFinite(i)) return;
      const model = buildChartModel();
      const key = `i:${i}`;
      if (key !== hoverKey) {
        hoverKey = key;
        updateReadout(i, model);
        const svg = host.querySelector('svg.mt-svg');
        let line = svg && svg.querySelector('.mt-hover-line');
        if (svg) {
          if (!line) {
            line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('class', 'mt-hover-line');
            svg.appendChild(line);
          }
          const W = svg.viewBox.baseVal.width;
          const wrapEl = host.querySelector('#etfMidtermChartWrap');
          const g = wrapEl && wrapEl._mtView;
          if (g) {
            const spanV = Math.max(1, g.vEnd - g.vStart);
            const x = g.padL + ((i - g.vStart) / spanV) * (g.W - g.padL - g.padR);
            line.setAttribute('x1', x.toFixed(1));
            line.setAttribute('x2', x.toFixed(1));
            line.setAttribute('y1', g.padT);
            line.setAttribute('y2', g.H - g.padB);
          } else {
            const padL = W < 560 ? 32 : 42;
            const padR = W < 560 ? 12 : 16;
            const padT = W < 560 ? 26 : 30;
            const padB = W < 560 ? 30 : 34;
            const maxIdx = Math.max(1, model.maxIdx);
            const x = padL + (i / maxIdx) * (W - padL - padR);
            line.setAttribute('x1', x.toFixed(1));
            line.setAttribute('x2', x.toFixed(1));
            line.setAttribute('y1', padT);
            line.setAttribute('y2', svg.viewBox.baseVal.height - padB);
          }
          line.style.display = '';
        }
      }
    });
    host.addEventListener('pointerleave', () => {
      hoverKey = '';
      updateReadout(null);
      const line = host.querySelector('.mt-hover-line');
      if (line) line.style.display = 'none';
    }, { passive: true });
    if (!host._mtFoldBound) {
      host._mtFoldBound = true;
      host.addEventListener('toggle', (ev) => {
        const t = ev.target;
        if (t && t.id === 'etfMidtermCard' && t.open) requestAnimationFrame(() => paintChart());
      }, true);
    }
  }

  function mount(host, opts) {
    if (!host) return;
    if (host._mtMounted) return;
    host._mtMounted = true;
    readState();
    if (!opts || !opts.keepData) {
      host.innerHTML = `<div class="mt-loading">${opts && opts.node ? '' : '正在加载中期选举走势数据…'}</div>`;
    }
    const run = async (force) => {
      const id = ++reqId;
      try {
        const res = await fetch('/api/etf-midterm' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const json = await res.json();
        if (json.error) throw new Error(json.error);
        if (id !== reqId) return;
        data = json;
        render();
      } catch (e) {
        if (id !== reqId) return;
        if (data) render();
        else host.innerHTML = `<div class="mt-empty">中期选举走势数据加载失败：${esc(e.message || e)}</div>`;
      }
    };
    host._mtRun = run;
    bind(host);
    run(false);
  }

  function mountTheme() {
    if (!document.documentElement.dataset.pack) return;
    const sec = document.getElementById('sec-forecast');
    const fcMod = document.getElementById('etfForecastModule');
    const anchor = fcMod || sec;
    if (!anchor) return;
    let box = document.getElementById('etfMidtermThemeBox');
    const qqqBox = document.getElementById('qqqTop3StrategyThemeBox');
    if (!box) {
      box = document.createElement('div');
      box.id = 'etfMidtermThemeBox';
      box.className = 'mt-theme-box etp-chart-scope';
      const fold = anchor.closest ? anchor.closest('details.site-fold-node') : null;
      if (qqqBox && qqqBox.parentElement) qqqBox.parentElement.insertBefore(box, qqqBox.nextSibling);
      else if (fold && fold.parentElement) fold.parentElement.insertBefore(box, fold.nextSibling);
      else if (anchor.parentElement) anchor.parentElement.insertBefore(box, anchor.nextSibling);
      else anchor.appendChild(box);
    } else {
      box.classList.add('etp-chart-scope');
    }
    placeAfterQqq(qqqBox, box);
    mount(box, { node: true });
  }

  function placeAfterQqq(qqqBox, midBox) {
    if (!qqqBox || !midBox || !qqqBox.parentElement || qqqBox.parentElement !== midBox.parentElement) return;
    if (midBox.previousElementSibling !== qqqBox) qqqBox.parentElement.insertBefore(midBox, qqqBox.nextSibling);
  }

  readState();
  window.EtfMidterm = { mount, mountTheme, repaint: paintChart, refresh: (force) => {
    const host = document.getElementById('etfMidtermBox') || document.getElementById('etfMidtermThemeBox');
    if (host && typeof host._mtRun === 'function') return host._mtRun(!!force);
    return null;
  }, _placeAfterQqq: (qqqBox) => {
    placeAfterQqq(qqqBox, document.getElementById('etfMidtermThemeBox'));
  } };

  document.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('etfMidtermBox')) mount(document.getElementById('etfMidtermBox'));
    if (document.documentElement.dataset.pack) mountTheme();
  });
  if (document.readyState !== 'loading') {
    if (document.getElementById('etfMidtermBox')) mount(document.getElementById('etfMidtermBox'));
    if (document.documentElement.dataset.pack) mountTheme();
  }

  let roRaf = 0;
  window.addEventListener('resize', () => {
    if (roRaf) return;
    roRaf = requestAnimationFrame(() => { roRaf = 0; paintChart(); });
  }, { passive: true });
})();
