// 中期选举走势对比组件（共享：旧页 /etf 挂在每日复盘下方，五主题页挂在 #sec-forecast 末尾）。
// 数据只读 /api/etf-midterm；图表手写 SVG，配色只走 etf-midterm.css 的 --mt-* token。
(function () {
  'use strict';

  const TITLE = '中期选举走势对比 2026 vs 2018';
  const DESC = '各自选举日收盘 = 100，按选后交易日对齐。';
  const DEFAULT = ['qqq'];
  const ALL = ['qqq', 'spx'];
  const THEMES = ['v1', 'v2', 'v3', 'v4', 'v5'];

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

  function readState() {
    try {
      const saved = JSON.parse(localStorage.getItem('__etf_midterm_ui_v1') || '{}');
      if (Array.isArray(saved.sel)) {
        const next = saved.sel.filter((k) => ALL.includes(k));
        if (next.length) selected = new Set(next);
      }
      if (saved.mode === 'full' || saved.mode === 'same') mode = saved.mode;
    } catch (e) { /* ignore */ }
  }
  function saveState() {
    try { localStorage.setItem('__etf_midterm_ui_v1', JSON.stringify({ sel: Array.from(selected), mode })); } catch (e) { /* ignore */ }
  }

  function activeKeys() {
    const list = ALL.filter((k) => selected.has(k));
    return list.length ? list : [DEFAULT[0]];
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

    const summarySub = `各自选举日收盘 = 100 · 按选后交易日对齐 · 标普 500 / QQQ 多选（默认 QQQ）`;
    if (!onTheme) {
      const prev = card.querySelector('#etfMidtermCard');
      const wasOpen = !!(prev && prev.open);
      const sum = window.EtfNode
        ? window.EtfNode.summaryHtml('⑥', '中期选举走势对比 2026 vs 2018', {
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
    const cs = getComputedStyle(wrap);
    const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    const W = Math.max(300, Math.floor((wrap.clientWidth || 900) - padX));
    wrap.innerHTML = renderChartSvg(model, W);
    hoverKey = '';
    updateReadout(null, model);
  }

  function renderChartSvg(model, W) {
    const compact = W < 560;
    const H = compact ? 250 : 300;
    const padL = compact ? 32 : 42;
    const padR = compact ? 12 : 16;
    const padT = compact ? 26 : 30;
    const padB = compact ? 30 : 34;
    const plotW = Math.max(60, W - padL - padR);
    const plotH = Math.max(80, H - padT - padB);
    const maxIdx = Math.max(1, model.maxIdx);
    const vals = [];
    for (const ln of model.lines) for (const p of ln.pts) if (Number.isFinite(p.norm)) vals.push(p.norm);
    if (!vals.length) return '<div class="mt-empty">暂无走势数据</div>';
    let lo = Math.floor((Math.min(...vals) - 1) / 2) * 2;
    let hi = Math.ceil((Math.max(...vals) + 1) / 2) * 2;
    lo = Math.min(lo, 94);
    hi = Math.max(hi, 104);
    if (hi - lo < 8) { hi += 4; lo -= 4; }
    const xOf = (i) => padL + (maxIdx ? (Math.min(i, maxIdx) / maxIdx) * plotW : 0);
    const yOf = (v) => padT + (1 - ((v - lo) / (hi - lo))) * plotH;
    const ticks = [];
    const span = maxIdx;
    const step = span <= 10 ? 2 : span <= 45 ? 10 : 15;
    for (let i = 0; i <= span; i += step) ticks.push(i);
    if (ticks[ticks.length - 1] !== span) ticks.push(span);
    const yStep = hi - lo > 30 ? 8 : 5;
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
      const anchor = i === 0 ? 'start' : i === span ? 'end' : 'middle';
      parts.push(`<text x="${x}" y="${H - 10}" text-anchor="${anchor}" class="mt-tick">D+${i}</text>`);
    }

    for (const ln of model.lines) {
      if (!ln.pts.length) continue;
      const pts = ln.pts;
      const d = pts.map((p, idx) => `${idx ? 'L' : 'M'} ${xOf(p.i).toFixed(1)} ${yOf(p.norm).toFixed(1)}`).join(' ');
      parts.push(`<path d="${d}" class="mt-path ${lineColorClass(ln.key, ln.win)}"/>`);
      const last = pts[pts.length - 1];
      parts.push(`<circle cx="${xOf(last.i).toFixed(1)}" cy="${yOf(last.norm).toFixed(1)}" r="${compact ? 3.4 : 4.2}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
      // 关键点：低点与修复点（仅历史线）
      if (ln.win === 'history') {
        const w = ln.meta;
        const lowPt = pts.find((p) => p.d === w.low.d);
        if (lowPt) {
          parts.push(`<circle cx="${xOf(lowPt.i).toFixed(1)}" cy="${yOf(lowPt.norm).toFixed(1)}" r="${compact ? 3.2 : 3.8}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
        }
        if (w.recovery) {
          const recPt = pts.find((p) => p.d === w.recovery.d) || last;
          parts.push(`<circle cx="${xOf(recPt.i).toFixed(1)}" cy="${yOf(recPt.norm).toFixed(1)}" r="${compact ? 3.2 : 3.8}" class="mt-dot ${dotColorClass(ln.key, ln.win)}"/>`);
        }
      }
      // 当前线末端标签
      if (ln.win === 'current' && pts.length && ln.key === model.keys[0]) {
        const w = ln.meta;
        const lx = Math.min(W - padR - 4, xOf(last.i) + 8);
        const ly = Math.max(padT + 12, yOf(last.norm) - 8);
        const anchor = xOf(last.i) > W - 170 ? 'end' : 'start';
        const textX = anchor === 'end' ? Math.min(W - padR, xOf(last.i) - 8) : lx;
        parts.push(`<text x="${textX.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" class="mt-label ${lineColorClass(ln.key, ln.win)}">${esc(w.last.close.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))} 点 · ${esc(pct(w.last.vsBasePct))}</text>`);
      }
    }

    // 历史线回撤/修复标注（主选标的）
    const histMain = model.lines.find((ln) => ln.key === model.keys[0] && ln.win === 'history')
      || model.lines.find((ln) => ln.win === 'history');
    if (histMain) {
      const w = histMain.meta;
      const lowPt = histMain.pts.find((p) => p.d === w.low.d);
      if (lowPt) {
        const lx = xOf(lowPt.i);
        const ly = yOf(lowPt.norm);
        const anchor = lx > W - 150 ? 'end' : lx < 90 ? 'start' : 'middle';
        const tx = anchor === 'end' ? Math.min(W - padR, lx - 6) : anchor === 'start' ? Math.max(padL, lx + 6) : lx;
        const ty = Math.min(H - padB - 8, ly + (compact ? 22 : 20));
        parts.push(`<text x="${tx.toFixed(1)}" y="${(ty - 10).toFixed(1)}" text-anchor="${anchor}" class="mt-anno mt-anno-down">回撤 ${esc(pct(w.low.drawdownPct))}</text>`);
        parts.push(`<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}" class="mt-anno-sub">${esc(w.low.d)} · ${esc(num(w.low.close, 2))} 点</text>`);
      }
      if (w.recovery) {
        const recPt = histMain.pts.find((p) => p.d === w.recovery.d) || histMain.pts[histMain.pts.length - 1];
        const rx = xOf(recPt.i);
        const ry = yOf(recPt.norm);
        const anchor = rx > W - 165 ? 'end' : 'start';
        const tx = anchor === 'end' ? Math.min(W - padR, rx - 3) : Math.max(padL, rx + 3);
        parts.push(`<text x="${tx.toFixed(1)}" y="${Math.max(padT + 10, ry - 20).toFixed(1)}" text-anchor="${anchor}" class="mt-anno mt-anno-up">修复所有跌幅，共 ${esc(w.recovery.naturalDays)} 天</text>`);
        parts.push(`<text x="${tx.toFixed(1)}" y="${Math.max(padT + 22, ry - 8).toFixed(1)}" text-anchor="${anchor}" class="mt-anno-sub">${esc(w.recovery.d)} · ${esc(num(w.recovery.close, 2))} 点</text>`);
      }
    }

    // 悬停热区按交易日列
    for (let i = 0; i <= span; i++) {
      const x0 = padL + (span ? (i - 0.5) / span * plotW : 0);
      const x1 = padL + (span ? (i + 0.5) / span * plotW : plotW);
      parts.push(`<rect x="${Math.max(padL, x0).toFixed(1)}" y="${padT}" width="${Math.max(1, x1 - Math.max(padL, x0)).toFixed(1)}" height="${plotH}" class="mt-hit" data-mt-i="${i}" fill="transparent"/>`);
    }
    parts.push('</svg>');
    return parts.join('');
  }

  function updateReadout(i, modelArg) {
    const out = document.getElementById('etfMidtermReadout');
    if (!out) return;
    const model = modelArg || (data ? buildChartModel() : null);
    if (!model) { out.textContent = '悬停图表查看各交易日归一化点位'; return; }
    if (i == null) {
      out.textContent = '悬停图表查看 D+n 归一化点位与回撤';
      return;
    }
    const bits = [`D+${i}`];
    for (const ln of model.lines) {
      const p = ln.pts.find((x) => x.i === i);
      if (!p) continue;
      const name = `${ln.key === 'qqq' ? 'QQQ' : '标普500'} ${ln.year}`;
      const w = ln.meta;
      const dd = p.close && w.high ? ((p.close / w.high.close) - 1) * 100 : null;
      bits.push(`${name} ${p.d} ${num(p.close, 2)} 点（${p.norm.toFixed(2)}${dd != null ? `，回撤 ${pct(dd)}` : ''}）`);
    }
    out.textContent = bits.join(' · ');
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
          const W = svg.viewBox.baseVal.width, H = svg.viewBox.baseVal.height;
          const padL = W < 560 ? 32 : 42;
          const padR = W < 560 ? 12 : 16;
          const padT = W < 560 ? 26 : 30;
          const padB = W < 560 ? 30 : 34;
          const maxIdx = Math.max(1, model.maxIdx);
          const x = padL + (i / maxIdx) * (W - padL - padR);
          line.setAttribute('x1', x.toFixed(1));
          line.setAttribute('x2', x.toFixed(1));
          line.setAttribute('y1', padT);
          line.setAttribute('y2', H - padB);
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
    if (!box) {
      box = document.createElement('div');
      box.id = 'etfMidtermThemeBox';
      box.className = 'mt-theme-box etp-chart-scope';
      const fold = anchor.closest ? anchor.closest('details.site-fold-node') : null;
      if (fold && fold.parentElement) fold.parentElement.insertBefore(box, fold.nextSibling);
      else if (anchor.parentElement) anchor.parentElement.insertBefore(box, anchor.nextSibling);
      else anchor.appendChild(box);
    } else {
      box.classList.add('etp-chart-scope');
    }
    mount(box, { node: true });
  }

  readState();
  window.EtfMidterm = { mount, mountTheme, repaint: paintChart, refresh: (force) => {
    const host = document.getElementById('etfMidtermBox') || document.getElementById('etfMidtermThemeBox');
    if (host && typeof host._mtRun === 'function') return host._mtRun(!!force);
    return null;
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
