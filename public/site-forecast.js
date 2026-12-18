/* 全站共享预判模块组件（唯一实现）：开盘/收盘/实时预判表 + 实时预判历史折线图 + 时段说明。
 * 旧页 /etf 与五风格主题页共用同一套结构（.sfc-*）与样式（site-forecast.css）；
 * 主题差异只通过 HTML 上的 data-theme / data-pack 变量适配，不自创版式。 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(3));
  const toneCls = (v) => (v == null || !Number.isFinite(v) ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');
  const toneDirCls = (tone) => (tone === 'up' ? 'up' : tone === 'down' ? 'down' : 'warn');
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const HIST_COLORS = { '513100': '#38bdf8', '513300': '#a78bfa', '159509': '#f5b942' };
  const HIST_PALETTE = ['#38bdf8', '#a78bfa', '#f5b942', '#f87171', '#34d399'];
  const DEFAULT_HOURS = ['10', '11', '12', '13', '14', '15'];

  function histMidOf(it) {
    if (!it) return null;
    if (Number.isFinite(it.adjLivePct)) return it.adjLivePct;
    if (Number.isFinite(it.liveLowPct) && Number.isFinite(it.liveHighPct)) return (it.liveLowPct + it.liveHighPct) / 2;
    return null;
  }

  function histRange(it) {
    if (!it) return '—';
    const lo = it.liveLowPct;
    const hi = it.liveHighPct;
    if (lo == null && hi == null) return '—';
    if (lo != null && hi != null) return Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`;
    return fmtS(lo != null ? lo : hi);
  }

  function buildHistoryChart(ascHours, byHour, order, histDate, containerW, closeByCode, prevCloseByCode, czHost) {
    if (!ascHours.length || !order.length) return { html: '', bind: null, totalSlots: 0 };
    const W = Math.max(280, Math.round((containerW || 760) - 28));
    const compact = W < 560;
    const mL = 46;
    const mR = compact ? 16 : 150;
    const mT = 16;
    const mB = 40;
    const plotW = W - mL - mR;
    const baseH = compact ? 236 : 320;
    const dateTxt = histDate || '';
    const dateMD = dateTxt.length >= 10 ? dateTxt.slice(5) : dateTxt;
    const closeOf = (code) => {
      const v = closeByCode ? closeByCode.get(code) : null;
      return Number.isFinite(v) ? v : null;
    };
    const prevCloseOf = (code) => {
      const v = prevCloseByCode ? prevCloseByCode.get(code) : null;
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    const priceOf = (code, pct) => {
      const base = prevCloseOf(code);
      if (base == null || !Number.isFinite(pct)) return null;
      return r3(base * (1 + pct / 100));
    };
    const fmtPx = (v) => (v == null || !Number.isFinite(v) ? '' : `${fmtP(v)} `);
    const pctLabel = (v) => {
      const num = Number(v);
      const txt = Number.isFinite(num) ? `${num >= 0 ? '+' : ''}${num.toFixed(2)}%` : '—';
      return `<tspan class="sfc-chart-pct ${toneCls(v) || 'flat'}">（${esc(txt)}）</tspan>`;
    };
    const hasClose = order.some((it) => closeOf(it.code) != null);
    const slots = hasClose ? ascHours.concat(['收盘']) : ascHours;
    const totalSlots = slots.length;
    const hourIdx = new Map(ascHours.map((h, i) => [h, i]));
    const CZ = window.ChartZoom;
    const baseKey = `sfc:${histDate}:${ascHours.join(',')}:${hasClose ? 1 : 0}:${order.map((o) => o.code).join(',')}`;
    if (CZ && czHost) CZ.ensureBase(czHost, baseKey);
    const czState = CZ && czHost ? CZ.state(czHost) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    let vr = CZ ? CZ.view(totalSlots, czState, 3) : { vs: 0, ve: Math.max(0, totalSlots - 1), zoom: 1 };
    if (CZ && czHost) {
      const dataSlots = [];
      ascHours.forEach((hh, idx) => {
        const x = byHour.get(hh);
        if (!x) return;
        const rows = x.items || [];
        if (order.some((it) => { const r = rows.find((row) => row.code === it.code); return r && histMidOf(r) != null; })) dataSlots.push(idx);
      });
      if (hasClose) dataSlots.push(totalSlots - 1);
      if (dataSlots.length && !dataSlots.some((i) => i >= vr.vs && i <= vr.ve)) {
        CZ.resetX(czState);
        vr = CZ.view(totalSlots, czState, 3);
      }
    }
    const vs = vr.vs;
    const ve = vr.ve;
    const span = Math.max(1, ve - vs);
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const H = Math.round(mT + mB + Math.max(48, baseH - mT - mB) * yZoom);
    const plotH = H - mT - mB;
    const xOfIdx = (idx) => (totalSlots <= 1 ? mL + plotW / 2 : mL + ((idx - vs) / span) * plotW);
    const visibleIdxList = [];
    for (let i = vs; i <= ve; i++) visibleIdxList.push(i);
    const closeVisible = hasClose && ve >= totalSlots - 1;
    const rawSeries = order.map((it, idx) => {
      const color = HIST_COLORS[it.code] || HIST_PALETTE[idx % HIST_PALETTE.length];
      const pts = [];
      ascHours.forEach((hh) => {
        const x = byHour.get(hh);
        if (!x) return;
        const v = (x.items || []).find((row) => row.code === it.code);
        const mid = histMidOf(v);
        if (mid == null) return;
        pts.push({ hh, mid, price: priceOf(it.code, mid), range: histRange(v) });
      });
      const close = closeOf(it.code);
      return { it, color, pts, close, closePrice: close != null ? priceOf(it.code, close) : null };
    });
    const allVals = [];
    for (const s of rawSeries) {
      for (const p of s.pts) {
        const hi = hourIdx.get(p.hh);
        if (hi != null && hi >= vs && hi <= ve) allVals.push(p.mid);
      }
    }
    if (closeVisible) for (const s of rawSeries) if (s.close != null) allVals.push(s.close);
    if (!allVals.length) return { html: '', bind: null, totalSlots };
    let lo = Math.min(...allVals);
    let hi = Math.max(...allVals);
    if (hi - lo < 0.4) {
      const mid = (hi + lo) / 2;
      lo = mid - 0.2;
      hi = mid + 0.2;
    }
    const pad = (hi - lo) * 0.16;
    lo -= pad;
    hi += pad;
    const yOf = (v) => mT + plotH * (1 - (v - lo) / (hi - lo));
    const yTicks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    const gridSvg = yTicks.map((v) => {
      const y = yOf(v).toFixed(1);
      return `<line class="sfc-chart-grid" x1="${mL}" y1="${y}" x2="${W - mR}" y2="${y}"/>`
        + `<text class="sfc-chart-ytick" x="${mL - 5}" y="${(Number(y) + 3.2).toFixed(1)}" text-anchor="end">${esc(fmtS(v))}</text>`;
    }).join('');
    const zeroSvg = lo < 0 && hi > 0
      ? `<line class="sfc-chart-zero" x1="${mL}" y1="${yOf(0).toFixed(1)}" x2="${W - mR}" y2="${yOf(0).toFixed(1)}"/>`
      : '';
    const xTicksSvg = visibleIdxList.map((idx) => {
      const slot = slots[idx];
      const x = xOfIdx(idx).toFixed(1);
      const isClose = slot === '收盘';
      const timeTxt = isClose ? '收盘' : `${slot}:00`;
      const dateLine = dateMD ? `<tspan class="sfc-xtick-date" x="${x}" dy="0">${esc(dateMD)}</tspan>` : '';
      const timeLine = `<tspan class="sfc-xtick-time" x="${x}" dy="${dateMD ? 12 : 0}">${esc(timeTxt)}</tspan>`;
      return `<line class="sfc-chart-vgrid" x1="${x}" y1="${mT}" x2="${x}" y2="${mT + plotH}"/>`
        + `<text class="sfc-chart-xtick${isClose ? ' sfc-chart-xtick-close' : ''}" x="${x}" y="${H - 22}" text-anchor="middle">${dateLine}${timeLine}</text>`;
    }).join('');
    const closeLabelY = new Map();
    if (closeVisible) {
      const group = rawSeries.filter((s) => s.closePrice != null)
        .map((s) => ({ s, y: yOf(s.close) })).sort((a, b) => a.y - b.y);
      let lastY = -Infinity;
      const cx = xOfIdx(slots.length - 1);
      for (const g of group) {
        let ly = g.y + 3.4;
        if (ly - lastY < 12) ly = lastY + 12;
        closeLabelY.set(g.s.it.code, { x: cx + 9, y: ly });
        lastY = ly;
      }
    }
    const closeSvg = !closeVisible ? '' : rawSeries.map((s) => {
      if (s.close == null) return '';
      const y = yOf(s.close);
      const cx = xOfIdx(slots.length - 1);
      const lastPt = s.pts.length ? s.pts[s.pts.length - 1] : null;
      const lastPtH = lastPt ? hourIdx.get(lastPt.hh) : null;
      const lastPtVisible = lastPt && lastPtH != null && lastPtH >= vs && lastPtH <= ve;
      const line = lastPt && lastPtVisible
        ? `<line class="sfc-chart-close-line" x1="${xOfIdx(lastPtH).toFixed(1)}" y1="${yOf(lastPt.mid).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${s.color}" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`
        : '';
      const labelPos = closeLabelY.get(s.it.code);
      const label = !compact && labelPos && s.closePrice != null
        ? `<text class="sfc-chart-close-label" x="${labelPos.x.toFixed(1)}" y="${labelPos.y.toFixed(1)}" text-anchor="start" fill="${s.color}">${esc(fmtP(s.closePrice))}${pctLabel(s.close)} ${esc(s.it.shortName)}</text>`
        : '';
      const marker = `<path class="sfc-chart-close-dot" d="M ${cx.toFixed(1)} ${(y - 4.6).toFixed(1)} L ${(cx + 4.6).toFixed(1)} ${y.toFixed(1)} L ${cx.toFixed(1)} ${(y + 4.6).toFixed(1)} L ${(cx - 4.6).toFixed(1)} ${y.toFixed(1)} Z" fill="${s.color}" stroke-width="1.3"><title>${esc(`${dateTxt} 收盘 ${s.it.shortName} 实际收盘 ${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</title></path>`;
      return `<g class="sfc-chart-close-series" data-code="${esc(s.it.code)}">${line}${marker}${label}</g>`;
    }).join('');
    const pointLabelY = new Map();
    for (const hh of ascHours) {
      const group = rawSeries.map((s) => {
        const p = s.pts.find((x) => x.hh === hh);
        return p && p.price != null ? { s, y: yOf(p.mid) } : null;
      }).filter(Boolean).sort((a, b) => a.y - b.y);
      let lastY = -Infinity;
      for (const g of group) {
        let ly = g.y - 8;
        if (ly - lastY < 12) ly = g.y + 15;
        if (ly - lastY < 12) ly = lastY + 12;
        pointLabelY.set(`${g.s.it.code}|${hh}`, ly);
        lastY = ly;
      }
    }
    const seriesSvg = rawSeries.map((s) => {
      if (!s.pts.length) return '';
      const coords = s.pts
        .filter((p) => { const hi = hourIdx.get(p.hh); return hi != null && hi >= vs && hi <= ve; })
        .map((p) => ({ ...p, x: xOfIdx(hourIdx.get(p.hh)), y: yOf(p.mid) }));
      if (!coords.length) return '';
      const line = coords.length >= 2
        ? `<polyline class="sfc-chart-line" points="${coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
        : '';
      const dots = coords.map((p) => {
        const errPp = s.close != null ? s.close - p.mid : null;
        const errPx = s.close != null && s.closePrice != null && p.price != null ? r3(s.closePrice - p.price) : null;
        const errTxt = errPp == null && errPx == null
          ? ''
          : ` · 误差 ${errPx != null ? `${errPx >= 0 ? '+' : ''}${fmtP(errPx)} ` : ''}(${errPp != null ? `${errPp >= 0 ? '+' : ''}${errPp.toFixed(2)}pp` : '—'})`;
        return `<circle class="sfc-chart-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${s.color}" stroke-width="1.4"><title>${esc(`${dateTxt} ${p.hh}:00 ${s.it.shortName} 预测 ${fmtPx(p.price)}${fmtS(p.mid)}（${p.range}）${errTxt}`)}</title></circle>`;
      }).join('');
      const firstVisibleHour = vs < ascHours.length ? ascHours[vs] : '';
      const labels = coords.map((p) => {
        if (compact || p.price == null) return '';
        const ly = pointLabelY.get(`${s.it.code}|${p.hh}`);
        if (ly == null) return '';
        const atEdge = p.hh === firstVisibleHour;
        const lx = atEdge ? p.x + 3 : p.x;
        const anchor = atEdge ? 'start' : 'middle';
        return `<text class="sfc-chart-pt-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="${s.color}">${esc(fmtP(p.price))}${pctLabel(p.mid)}</text>`;
      }).join('');
      return `<g class="sfc-chart-series" data-code="${esc(s.it.code)}">${line}${dots}${labels}</g>`;
    }).join('');
    const legend = rawSeries.map((s) => {
      const latest = s.pts.length ? s.pts[s.pts.length - 1] : null;
      const hasCloseVal = s.close != null;
      const closeCls = hasCloseVal && s.close >= 0 ? 'up' : 'down';
      const off = hasCloseVal && latest ? s.close - latest.mid : null;
      const offPrice = hasCloseVal && latest && s.closePrice != null && latest.price != null ? r3(s.closePrice - latest.price) : null;
      const offCls = off == null ? '' : off >= 0 ? 'sfc-err-up' : 'sfc-err-down';
      const offTxt = off == null ? '' : `误差 ${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtP(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)`;
      const whenTxt = latest ? `${dateTxt} ${latest.hh}:00` : (dateTxt || '暂无预测');
      return `<span class="sfc-legend-item"><i style="background:${s.color}"></i><span class="sfc-legend-name">${esc(s.it.shortName)}</span>`
        + (latest
          ? `<b class="${toneCls(latest.mid)}">预测 ${esc(`${fmtPx(latest.price)}${fmtS(latest.mid)}`)}</b><em>${esc(whenTxt)}</em>`
          : `<em>${esc(dateTxt ? `${dateTxt} 暂无预测` : '暂无预测')}</em>`)
        + (hasCloseVal
          ? `<span class="sfc-legend-close ${closeCls}">收盘 ${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</span>`
            + (offTxt ? `<em class="sfc-offset ${offCls}">${esc(offTxt)}</em>` : '')
          : '')
        + '</span>';
    }).join('');
    const keyHtml = `<div class="sfc-key">`
      + '<span><i class="solid"></i>实线 = 预测价</span>'
      + '<span><i class="dash"></i>虚线 = 最后一段（最新预测 → 实际收盘价）</span>'
      + '<span>误差 <b class="sfc-err-up-txt">+ 橙</b> / <b class="sfc-err-down-txt">− 蓝</b></span>'
      + '<span>线色区分 ETF · 价格旁括号为涨跌幅（红涨绿跌） · 悬停查看预测 / 收盘 / 误差</span></div>';
    const note = hasClose
      ? `实线/圆点 = 每小时实时预判中枢（预测价）；最后一小段虚线与菱形 = ${dateTxt ? `${dateTxt} ` : ''}实际收盘价（从最新预测点连到收盘）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；涨跌数值红涨绿跌，误差 = 收盘 − 预测（价差与 pp，正值橙 / 负值蓝）；横轴按 10:00 → 15:00 正序并标日期，缺失小时不补点。`
      : `实线/圆点 = 实时预判中枢（预测价）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；横轴按 10:00 → 15:00 正序并标日期，缺失小时不补点，折线仅连接已采集时点。`;
    const tipForIndex = (i) => {
      const slot = slots[i] || '';
      const isClose = slot === '收盘';
      const hourItem = isClose ? null : byHour.get(slot);
      const title = isClose
        ? `${dateTxt} 收盘 · 各 ETF 实际收盘与误差`
        : `${dateTxt} ${slot}:00${hourItem ? ' · 实时预判中枢 vs 收盘' : ' · 未采集'}`;
      const rows = rawSeries.map((s) => {
        if (isClose) {
          if (s.close == null) return '';
          const latest = s.pts.length ? s.pts[s.pts.length - 1] : null;
          const off = latest ? s.close - latest.mid : null;
          const offPrice = latest && s.closePrice != null && latest.price != null ? r3(s.closePrice - latest.price) : null;
          const offHtml = off != null ? ` · 误差 <b class="${off >= 0 ? 'sfc-err-up' : 'sfc-err-down'}">${esc(`${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtP(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)`)}</b>` : '';
          return `<div class="sfc-tip-row"><i class="sfc-tip-dot" style="background:${s.color}"></i><span class="sfc-tip-name">${esc(s.it.shortName)}</span><span class="sfc-tip-body">收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</b>${offHtml}</span></div>`;
        }
        const pt = s.pts.find((p) => p.hh === slot);
        const predHtml = pt ? `预测 <b class="${toneCls(pt.mid)}">${esc(`${fmtPx(pt.price)}${fmtS(pt.mid)}`)}</b>` : '<span class="sfc-tip-missing">未采集</span>';
        const closeHtml = s.close != null ? ` · 收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</b>` : '';
        let errHtml = '';
        if (pt && s.close != null) {
          const ePp = s.close - pt.mid;
          const ePx = s.closePrice != null && pt.price != null ? r3(s.closePrice - pt.price) : null;
          const eCls = ePp >= 0 ? 'sfc-err-up' : 'sfc-err-down';
          const eTxt = ePx != null
            ? `${ePx >= 0 ? '+' : ''}${fmtP(ePx)} (${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`
            : `(${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`;
          errHtml = ` · 误差 <b class="${eCls}">${esc(eTxt)}</b>`;
        }
        return `<div class="sfc-tip-row"><i class="sfc-tip-dot" style="background:${s.color}"></i><span class="sfc-tip-name">${esc(s.it.shortName)}</span><span class="sfc-tip-body">${predHtml}${closeHtml}${errHtml}</span></div>`;
      }).join('');
      return `<div class="sfc-tip-title">${esc(title)}</div>${rows}`;
    };
    const xs = visibleIdxList.map((idx) => xOfIdx(idx));
    const visibleSlotIdx = visibleIdxList.slice();
    const bind = (root) => {
      const box = root && root.querySelector('.sfc-chart-box');
      if (!box) return;
      const svg = box.querySelector('.sfc-chart-svg');
      const guide = box.querySelector('.sfc-chart-guide');
      const tip = box.querySelector('.sfc-tip');
      if (!svg || !guide || !tip) return;
      let rect = null;
      let raf = 0;
      let pendingX = 0;
      const updateRect = () => { rect = svg.getBoundingClientRect(); };
      const move = () => {
        raf = 0;
        if (!rect || !rect.width) return;
        const scale = W / rect.width;
        const vx = Math.max(mL, Math.min(W - mR, (pendingX - rect.left) * scale));
        let idx = 0;
        let best = Infinity;
        xs.forEach((xv, i) => {
          const d = Math.abs(xv - vx);
          if (d < best) { best = d; idx = i; }
        });
        const gx = xs[idx];
        guide.setAttribute('x1', gx.toFixed(1));
        guide.setAttribute('x2', gx.toFixed(1));
        guide.setAttribute('opacity', '1');
        tip.innerHTML = tipForIndex(visibleSlotIdx[idx]);
        tip.classList.add('on');
        const boxRect = box.getBoundingClientRect();
        const px = gx / scale;
        const tw = tip.offsetWidth || 200;
        const th = tip.offsetHeight || 60;
        let left = px + 12;
        if (left + tw > boxRect.width - 4) left = px - tw - 12;
        left = Math.max(4, Math.min(boxRect.width - tw - 4, left));
        let top = 10;
        if (top + th > boxRect.height - 4) top = Math.max(4, boxRect.height - th - 4);
        tip.style.left = left.toFixed(1) + 'px';
        tip.style.top = top.toFixed(1) + 'px';
      };
      const schedule = (clientX) => {
        pendingX = clientX;
        if (!raf) raf = requestAnimationFrame(move);
      };
      box.addEventListener('pointerenter', () => { updateRect(); });
      box.addEventListener('pointerleave', () => {
        rect = null;
        guide.setAttribute('opacity', '0');
        tip.classList.remove('on');
      });
      box.addEventListener('pointermove', (ev) => {
        if (!rect) updateRect();
        schedule(ev.clientX);
      });
      box.addEventListener('touchstart', (ev) => {
        if (ev.touches && ev.touches[0]) { updateRect(); schedule(ev.touches[0].clientX); }
      }, { passive: true });
      box.addEventListener('touchmove', (ev) => {
        if (ev.touches && ev.touches[0]) schedule(ev.touches[0].clientX);
      }, { passive: true });
      if (root._sfcResizeAbort) { try { root._sfcResizeAbort.abort(); } catch (e) {} }
      const rac = new AbortController();
      root._sfcResizeAbort = rac;
      window.addEventListener('resize', () => { if (rect) updateRect(); }, { passive: true, signal: rac.signal });
    };
    const toolbarHtml = CZ ? CZ.toolbar({ toolsClass: 'ui-chart-tools sfc-zoom-tools', showX: true, showY: true }) : '';
    const html = `
      <div class="sfc-chart">
        <div class="sfc-legend">${legend}</div>
        ${keyHtml}
        ${toolbarHtml}
        <div class="sfc-chart-box">
          <svg class="sfc-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="实时预判预测价与实际收盘价折线图${dateTxt ? `（${dateTxt}）` : ''}，实线为预测价、虚线为实际收盘价，10:00 至 15:00 正序">
            ${gridSvg}${zeroSvg}${xTicksSvg}${closeSvg}${seriesSvg}
            <line class="sfc-chart-guide" x1="0" y1="${mT}" x2="0" y2="${mT + plotH}" opacity="0"/>
            <rect class="sfc-chart-hit" x="${mL - 8}" y="${mT}" width="${plotW + 16}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
          </svg>
          <div class="sfc-tip"></div>
        </div>
        <div class="sfc-note">${esc(note)}</div>
      </div>`;
    return { html, bind, totalSlots };
  }

  function buildTableHtml(fc) {
    const rangeTxt = (lo, hi) => (lo != null && hi != null
      ? (Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`)
      : fmtS(lo));
    const deltaTxt = (v, label) => (v != null
      ? `<em class="sfc-delta ${toneCls(v)}">${esc(label)} ${esc(fmtS(v))}</em>` : '');
    const mkRow = ({ tagCls, scene, basis, dir, dirCls, items, cell }) => `
      <div class="sfc-row">
        <span class="sfc-scene"><span class="sfc-tag ${tagCls}">${esc(scene)}</span></span>
        <span class="sfc-basis">${basis}</span>
        <span class="sfc-dir"><span class="sfc-tier ${dirCls}">${esc(dir || '--')}</span></span>
        ${items.map((it) => `<span class="sfc-val" data-fund="${esc(it.shortName || it.code || '')}">${cell(it)}</span>`).join('')}
      </div>`;
    const head = `
      <div class="sfc-row sfc-head">
        <span>场景</span><span>依据 / 触发</span><span>方向判断</span>
        ${(fc.items || []).map((it) => `<span>${esc(it.shortName || it.code)} <em>${esc(it.code || '')}</em></span>`).join('')}
      </div>`;
    const fcTradeDate = (fc.snapshot && fc.snapshot.tradeDate) || '';
    const qqqBasis = `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}隔夜参考 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="sfc-num ${toneCls(fc.qqq1dPct)}">${esc(fmtS(fc.qqq1dPct))}</span>`;
    let rows = mkRow({
      tagCls: 'open',
      scene: '开盘预判',
      basis: qqqBasis,
      dir: fc.direction,
      dirCls: toneDirCls(fc.tone),
      items: fc.items || [],
      cell: (it) => `<span class="sfc-num ${toneCls(it.adjEstPct)}">${esc(rangeTxt(it.estLowPct, it.estHighPct))}</span>`,
    });
    rows += mkRow({
      tagCls: 'close',
      scene: '收盘预判',
      basis: qqqBasis,
      dir: fc.closeDirection || '震荡',
      dirCls: 'warn',
      items: fc.items || [],
      cell: (it) => `<span class="sfc-num ${toneCls(it.adjClosePct)}">${esc(rangeTxt(it.closeLowPct, it.closeHighPct))}</span>`
        + deltaTxt(it.adjClosePct != null && it.adjEstPct != null ? it.adjClosePct - it.adjEstPct : null, '较开盘'),
    });
    const live = fc.live;
    if (live && Array.isArray(live.items)) {
      const nqTxt = live.nqPrice != null ? `NQ=F $${live.nqPrice.toLocaleString('en-US')}` : 'NQ=F';
      const liveBasis = (fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 实时 · ` : '')
        + (live.nqPrice != null
          ? `${esc(nqTxt)} <span class="sfc-num ${toneCls(live.nqChgPct)}">${esc(fmtS(live.nqChgPct))}</span>` + deltaTxt(live.nqDeltaPct, '较隔夜预期')
          : '<span class="sfc-num">NQ=F 数据暂缺</span>')
        + (live.spotAvgChgPct != null
          ? ` · 场内${esc(live.phaseLabel || '实时')} <span class="sfc-num ${toneCls(live.spotAvgChgPct)}">${esc(fmtS(live.spotAvgChgPct))}</span>`
          : '');
      rows += mkRow({
        tagCls: 'live',
        scene: '实时预判',
        basis: liveBasis,
        dir: live.direction,
        dirCls: live.tone === 'up' ? 'up' : live.tone === 'down' ? 'down' : 'sky',
        items: live.items,
        cell: (it) => `<span class="sfc-num ${toneCls(it.adjLivePct)}">${esc(rangeTxt(it.liveLowPct, it.liveHighPct))}</span>`
          + (it.anchor === 'spot' && it.etfChgPct != null
            ? `<em class="sfc-delta sfc-muted">现 ${esc(fmtS(it.etfChgPct))}</em>` : '')
          + deltaTxt(it.deltaVsClose, live.phase === 'post' ? '预判误差' : '较收盘'),
      });
    }
    return `<div class="sfc-strip"><div class="sfc-table">${head}${rows}</div></div>`;
  }

  function render(container, data, opts) {
    if (!container || !data) return;
    const fc = data.forecast;
    const etfs = Array.isArray(data.etfs) ? data.etfs : [];
    if (!fc || !Array.isArray(fc.items)) {
      container.innerHTML = '<div class="sfc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
      return;
    }
    container.classList.add('sfc-root');
    const width = container.clientWidth || (opts && opts.width) || 760;
    const hist = fc.liveHistory || {};
    const ascHours = (Array.isArray(hist.hours) && hist.hours.length ? hist.hours : DEFAULT_HOURS)
      .slice().sort((a, b) => Number(a) - Number(b)).filter((h) => h !== '09');
    const histItems = Array.isArray(hist.items) ? hist.items : [];
    const histDate = hist.tradeDate || '';
    const histPrev = !!(hist.isPreviousDay || hist.fallback);
    const byHour = new Map(histItems.map((x) => [x.hour, x]));
    const order = (fc.items || []).map((x) => ({ code: x.code, shortName: x.shortName }));
    if (!order.length) {
      const first = histItems.find((x) => Array.isArray(x.items) && x.items.length);
      for (const it of (first && first.items) || []) order.push({ code: it.code, shortName: it.shortName });
    }
    const tableHtml = buildTableHtml(fc);

    let historyHtml = '';
    let bindChart = null;
    if (histItems.length) {
      const closeByCode = new Map();
      const useLiveClose = !histPrev && (!histDate || !fc.snapshot || histDate === fc.snapshot.tradeDate);
      if (useLiveClose) {
        for (const it of (fc.live && Array.isArray(fc.live.items) ? fc.live.items : [])) {
          if (it && it.anchor === 'close' && Number.isFinite(it.etfChgPct)) closeByCode.set(it.code, it.etfChgPct);
        }
      }
      if (!closeByCode.size && histDate) {
        for (const e of etfs) {
          const rows = Array.isArray(e.hist) ? e.hist : [];
          for (let i = 1; i < rows.length; i++) {
            if (rows[i] && rows[i].d === histDate && Number.isFinite(rows[i].v) && Number.isFinite(rows[i - 1].v) && rows[i - 1].v > 0) {
              closeByCode.set(e.code, r2((rows[i].v / rows[i - 1].v - 1) * 100));
              break;
            }
          }
        }
      }
      const prevCloseByCode = new Map();
      for (const e of etfs) {
        const rows = Array.isArray(e.hist) ? e.hist : [];
        let prev = null;
        for (const row of rows) {
          if (row && Number.isFinite(row.v) && (!histDate || !row.d || row.d < histDate)) prev = row.v;
        }
        if (prev == null && Number.isFinite(e.price) && Number.isFinite(e.chgPct)) prev = e.price / (1 + e.chgPct / 100);
        if (prev != null && Number.isFinite(prev)) prevCloseByCode.set(e.code, prev);
      }
      const chart = buildHistoryChart(ascHours, byHour, order, histDate, width, closeByCode, prevCloseByCode, container);
      if (chart.html) {
        bindChart = chart.bind;
        container._sfcSlots = chart.totalSlots || 0;
        const countTxt = `已记录 ${histItems.length}/${ascHours.length}`;
        historyHtml = `
          <details class="sfc-history" open>
            <summary class="sfc-hist-summary">
              <span class="sfc-hist-arrow" aria-hidden="true"></span>
              <span class="sfc-hist-title">实时预判历史</span>
              <span class="sfc-hist-date">${esc(histDate || '--')}${histPrev ? '（上一交易日）' : ''}</span>
              <span class="sfc-hist-range">10点–15点</span>
              <span class="sfc-hist-count">${esc(countTxt)} · <span class="sfc-hist-when-closed">点击展开</span><span class="sfc-hist-when-open">点击收起</span></span>
            </summary>
            ${chart.html}
          </details>`;
      }
    }
    if (!historyHtml) {
      historyHtml = `
        <details class="sfc-history" open>
          <summary class="sfc-hist-summary">
            <span class="sfc-hist-arrow" aria-hidden="true"></span>
            <span class="sfc-hist-title">实时预判历史</span>
            <span class="sfc-hist-date">${esc(histDate || '--')}</span>
            <span class="sfc-hist-range">10点–15点</span>
            <span class="sfc-hist-count">已记录 0/${ascHours.length} · 暂无历史</span>
          </summary>
          <div class="sfc-hist-empty">暂无历史记录，开盘后 10:00 起自动记录。</div>
        </details>`;
    }
    const metaTxt = `当前时段：${fc.windowLabel || '--'} · 美股 QQQ 最新收盘 $${fc.qqqLatest != null ? fc.qqqLatest.toFixed(2) : '--'}（每日 00:00 盘中映射 / 09:00 盘前定调）`;
    const html = `${tableHtml}${historyHtml}<div class="sfc-meta">${esc(metaTxt)}</div>`;
    const sig = `${width}|${html}`;
    if (container.dataset.sfcSig !== sig) {
      container.dataset.sfcSig = sig;
      container.innerHTML = html;
      if (bindChart) bindChart(container);
    }
    if (bindChart && window.ChartZoom) {
      window.ChartZoom.bind(container, {
        svgSelector: 'svg.sfc-chart-svg',
        hitSelector: '.sfc-chart-hit',
        getTotal: () => container._sfcSlots || 0,
        minPoints: 3,
        onChange: () => render(container, data, opts),
      });
    }
  }

  // ===== 主题页自动挂载（旧页 /etf 由 etf.js 主动调用 render） =====
  let themeRoot = null;
  let lastData = null;
  let lastSig = '';
  let lastWidth = 0;
  let resizeRaf = 0;

  function findThemeHost() {
    const pack = document.documentElement.dataset.pack;
    if (pack === 'v1') {
      const main = document.querySelector('.main-wrap');
      if (main) return { parent: main, before: main.firstElementChild };
    } else if (pack === 'v2') {
      const main = document.querySelector('main.desk');
      if (main) return { parent: main, before: main.firstElementChild };
    } else if (pack === 'v3') {
      const main = document.querySelector('main.page');
      if (main) return { parent: main, before: main.firstElementChild };
    } else if (pack === 'v4') {
      const main = document.querySelector('main.wrap');
      if (main) return { parent: main, before: main.firstElementChild };
    } else if (pack === 'v5') {
      const main = document.querySelector('main.shell');
      if (main) return { parent: main, before: main.firstElementChild };
    }
    const main = document.querySelector('main');
    if (main) return { parent: main, before: main.firstElementChild };
    return null;
  }

  function renderTheme(data, widthOverride) {
    if (!themeRoot) return;
    lastData = data;
    window.__etfApiData = data;
    try { window.dispatchEvent(new CustomEvent('etf-api-data', { detail: data })); } catch (e) {}
    const fc = data && data.forecast;
    if (!fc || !Array.isArray(fc.items)) {
      themeRoot.innerHTML = '<div class="sfc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
      return;
    }
    const width = widthOverride || themeRoot.clientWidth || 760;
    lastWidth = themeRoot.clientWidth || width;
    themeRoot.classList.add('sfc-root');
    render(themeRoot, data, { width });
  }

  async function refreshEtfForecast(force) {
    if (!themeRoot) return;
    try {
      const cache = window.EtfPackCache;
      const data = cache && typeof cache.fetchApi === 'function'
        ? await cache.fetchApi({ force: !!force })
        : await fetch('/api/etf', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      const sig = JSON.stringify([
        data.updatedAt,
        data.forecast,
        (data.etfs || []).map((e) => [e.code, e.price, e.chgPct, (e.hist || []).slice(-2)]),
      ]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      renderTheme(data);
    } catch (e) {
      if (!lastData) themeRoot.innerHTML = '<div class="sfc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
    }
  }

  function mountTheme() {
    const pack = document.documentElement.dataset.pack;
    if (!pack) return;
    themeRoot = $('etfForecastModule');
    if (!themeRoot) {
      themeRoot = document.createElement('section');
      themeRoot.id = 'etfForecastModule';
      const host = findThemeHost();
      if (host) host.parent.insertBefore(themeRoot, host.before);
      else (document.querySelector('main') || document.body).prepend(themeRoot);
    }
    themeRoot.className = 'sfc-module sfc-root';
    themeRoot.setAttribute('aria-label', '今日预判与实时预判历史');
    themeRoot.innerHTML = '<div class="sfc-loading">正在加载实时预判数据…</div>';
    window.SiteForecast.themeRoot = themeRoot;
    window.refreshEtfForecast = refreshEtfForecast;
    refreshEtfForecast(false);
    window.setInterval(() => {
      if (document.visibilityState === 'visible') refreshEtfForecast(false);
    }, 60000);
    window.addEventListener('resize', () => {
      if (!lastData) return;
      cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        const w = themeRoot.clientWidth || 0;
        if (w && Math.abs(w - lastWidth) > 40) renderTheme(lastData, w);
      });
    }, { passive: true });
  }

  window.SiteForecast = { render, mountTheme };
  if (document.documentElement.dataset.pack) mountTheme();
})();
