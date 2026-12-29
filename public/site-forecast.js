/* 全站共享预判模块组件（唯一实现）：开盘/收盘/实时预判表 + 实时预判历史折线图 + 时段说明。
 * 旧页 /etf 与五风格主题页共用同一套结构（.sfc-*）与样式（site-forecast.css）；
 * 主题差异只通过 HTML 上的 data-theme / data-pack 变量适配，不自创版式。 */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(3));
  const toneCls = (v) => (v == null || !Number.isFinite(v) ? '' : v > 0 ? 'up' : v < 0 ? 'down' : '');
  const avgFinite = (items, field) => {
    const vals = (Array.isArray(items) ? items : [])
      .map((it) => (it && Number.isFinite(Number(it[field])) ? Number(it[field]) : null))
      .filter((v) => v != null);
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };
  const dirOf = (value, text, tone, fallback) => {
    const num = Number(value);
    if (Number.isFinite(num) && num !== 0) return num > 0 ? 'up' : 'down';
    const txt = String(text || '');
    const pctM = txt.match(/([+-]?\d+(?:\.\d+)?)\s*%/);
    if (pctM) {
      const pct = Number(pctM[1]);
      if (Number.isFinite(pct) && pct !== 0) return pct > 0 ? 'up' : 'down';
    }
    if (/高开低走|冲高回落|跳水/.test(txt)) return 'down';
    if (/低开高走|探底回升/.test(txt)) return 'up';
    if (/跌|降|低开|低走|走弱|下行|下探|承压|偏空|看跌|回落/.test(txt)) return 'down';
    if (/涨|升|高开|高走|走强|上行|反弹|拉升|偏多|看涨/.test(txt)) return 'up';
    if (tone === 'up') return 'up';
    if (tone === 'down') return 'down';
    const fb = Number(fallback);
    if (Number.isFinite(fb) && fb !== 0) return fb > 0 ? 'up' : 'down';
    return 'up';
  };
  const dirArrowHtml = (dir) => {
    const safe = dir === 'down' ? 'down' : 'up';
    const label = safe === 'up' ? '看涨' : '看跌';
    return `<span class="sfc-dir sfc-dir-${safe}" role="img" aria-label="${label}" title="${label}">`
      + '<svg class="sfc-dir-arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false">'
      + '<path d="M8 2.2 13.2 7.6H9.8V13.8H6.2V7.6H2.8Z" fill="currentColor"/></svg></span>';
  };
  const r2 = (v) => Math.round(v * 100) / 100;
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const HIST_COLORS = { '513100': '#38bdf8', '513300': '#a78bfa', '159509': '#f5b942' };
  const HIST_PALETTE = ['#38bdf8', '#a78bfa', '#f5b942', '#f87171', '#34d399'];
  const SITE_CFG = window.SITE_CONFIG;
  const DEFAULT_HOURS = SITE_CFG.FORECAST_HISTORY_SLOTS;
  const slotMinutes = (s) => SITE_CFG.forecastSlotMinutes(s);
  const slotLabel = (s) => SITE_CFG.forecastSlotLabel(s);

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

  function buildHistoryChart(ascHours, byHour, order, histDate, containerW, closeByCode, prevCloseByCode, czHost, verTag) {
    if (!ascHours.length || !order.length) return { html: '', bind: null, totalSlots: 0 };
    const ver = verTag || 'v1';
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
    const baseKey = `sfc:${ver}:${histDate}:${ascHours.join(',')}:${hasClose ? 1 : 0}:${order.map((o) => o.code).join(',')}`;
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
        pts.push({
          hh,
          mid,
          price: priceOf(it.code, mid),
          range: histRange(v),
          halted: !!(v && (v.halted || v.anchor === 'halted')),
          pendingResume: !!(v && !v.halted && (v.pendingResume || v.anchor === 'pending_resume')),
        });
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
    const xTickPositions = [];
    const maxXTickLabels = Math.max(2, Math.floor(plotW / 36) + 1);
    const xTickStep = Math.max(1, Math.ceil((visibleIdxList.length - 1) / (maxXTickLabels - 1)));
    for (let i = 0; i < visibleIdxList.length; i += xTickStep) xTickPositions.push(i);
    const lastVisPos = visibleIdxList.length - 1;
    if (xTickPositions[xTickPositions.length - 1] !== lastVisPos) {
      if (lastVisPos - xTickPositions[xTickPositions.length - 1] < xTickStep && xTickPositions.length > 1) xTickPositions.pop();
      xTickPositions.push(lastVisPos);
    }
    const xTickPosSet = new Set(xTickPositions);
    const xTicksSvg = visibleIdxList.map((idx, pos) => {
      const slot = slots[idx];
      const x = xOfIdx(idx).toFixed(1);
      const isClose = slot === '收盘';
      const showLabel = xTickPosSet.has(pos);
      const timeTxt = isClose ? '收盘' : slotLabel(slot);
      const dateLine = dateMD && showLabel ? `<tspan class="sfc-xtick-date" x="${x}" dy="0">${esc(dateMD)}</tspan>` : '';
      const timeLine = showLabel ? `<tspan class="sfc-xtick-time" x="${x}" dy="${dateMD ? 12 : 0}">${esc(timeTxt)}</tspan>` : '';
      return `<line class="sfc-chart-vgrid" x1="${x}" y1="${mT}" x2="${x}" y2="${mT + plotH}"/>`
        + (showLabel ? `<text class="sfc-chart-xtick${isClose ? ' sfc-chart-xtick-close' : ''}" x="${x}" y="${H - 22}" text-anchor="middle">${dateLine}${timeLine}</text>` : '');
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
        const haltNote = p.halted ? ' · 停牌锁定' : (p.pendingResume ? ' · 临停待10:30复牌' : '');
        return `<circle class="sfc-chart-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${s.color}" stroke-width="1.4"><title>${esc(`${dateTxt} ${slotLabel(p.hh)} ${s.it.shortName} 预测 ${fmtPx(p.price)}${fmtS(p.mid)}（${p.range}）${haltNote}${errTxt}`)}</title></circle>`;
      }).join('');
      const labels = coords.map((p) => {
        if (compact || p.price == null) return '';
        const ly = pointLabelY.get(`${s.it.code}|${p.hh}`);
        if (ly == null) return '';
        return `<text class="sfc-chart-pt-label" x="${p.x.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" fill="${s.color}">${esc(fmtP(p.price))}${pctLabel(p.mid)}</text>`;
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
      const whenTxt = latest ? `${dateTxt} ${slotLabel(latest.hh)}` : (dateTxt || '暂无预测');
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
      ? `实线/圆点 = 盘中实时预判中枢（预测价，整点与半点各取首次采集）；最后一小段虚线与菱形 = ${dateTxt ? `${dateTxt} ` : ''}实际收盘价（从最新预测点连到收盘）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；涨跌数值红涨绿跌，误差 = 收盘 − 预测（价差与 pp，正值橙 / 负值蓝）；横轴按 10:00 → 15:00 正序（含 :30 半点）并标日期，缺失时点不补点。`
      : `实线/圆点 = 盘中实时预判中枢（预测价，整点与半点各取首次采集）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；横轴按 10:00 → 15:00 正序（含 :30 半点）并标日期，缺失时点不补点，折线仅连接已采集时点。`;
    const tipForIndex = (i) => {
      const slot = slots[i] || '';
      const isClose = slot === '收盘';
      const hourItem = isClose ? null : byHour.get(slot);
      const title = isClose
        ? `${dateTxt} 收盘 · 各 ETF 实际收盘与误差`
        : `${dateTxt} ${slotLabel(slot)}${hourItem ? ' · 实时预判中枢 vs 收盘' : ' · 未采集'}`;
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
        const predHtml = pt
          ? `预测 <b class="${pt.halted ? '' : toneCls(pt.mid)}">${esc(`${fmtPx(pt.price)}${fmtS(pt.mid)}${pt.halted ? ' [停牌锁定]' : (pt.pendingResume ? ' [10:30复牌前]' : '')}`)}</b>`
          : '<span class="sfc-tip-missing">未采集</span>';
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
          <svg class="sfc-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="实时预判预测价与实际收盘价折线图${dateTxt ? `（${dateTxt}）` : ''}，实线为预测价、虚线为实际收盘价，10:00 至 15:00（含半点）正序">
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

  function buildV2Chips(fc) {
    const src = fc.sources || {};
    const qExt = src.qqqExtended || {};
    const nq = src.nq00y || {};
    const qStaleHandoff = !fc.usHolidayClosed && qExt.available && qExt.weight === 0 && Number(qExt.lagSec || 0) > 7200 && nq.available;
    const chips = [];
    if (fc.usHolidayClosed) {
      chips.push('<span class="sfc-ver-chip holiday-closed">QQQ夜盘 <em>已休市</em></span>');
    } else if (qExt.available && qExt.extPrice != null) {
      const handoffNote = qStaleHandoff ? ' <em>(已休市·期货接棒)</em>' : '';
      chips.push(`<span class="sfc-ver-chip${qStaleHandoff ? ' muted' : ''}">QQQ${esc(qExt.sessionLabel || '夜盘')} <b>$${Number(qExt.extPrice).toFixed(2)}</b> <em class="${toneCls(qExt.extDeltaPct)}">${esc(fmtS(qExt.extDeltaPct))}</em>${handoffNote}</span>`);
    } else {
      chips.push('<span class="sfc-ver-chip muted">QQQ夜盘 <em>暂缺/休市</em></span>');
    }
    if (fc.usHolidayClosed) {
      chips.push('<span class="sfc-ver-chip holiday-closed">NQ00Y <em>已休市</em></span>');
      chips.push('<span class="sfc-ver-chip holiday">美股休市 · 境内因子主导</span>');
    } else if (nq.available && nq.price != null) {
      const sameAsChg = nq.postUsCloseDeltaPct != null && nq.chgPct != null && Math.abs(nq.postUsCloseDeltaPct - nq.chgPct) < 0.015;
      const postTxt = nq.postUsCloseDeltaPct != null
        ? (sameAsChg ? ' <em>(较美股收盘)</em>' : ` <em>(较美股收盘${fmtS(nq.postUsCloseDeltaPct)})</em>`)
        : '';
      chips.push(`<span class="sfc-ver-chip">NQ00Y <b>${esc(Number(nq.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</b> <em class="${toneCls(nq.chgPct)}">${esc(fmtS(nq.chgPct))}</em>${postTxt}</span>`);
    } else {
      chips.push('<span class="sfc-ver-chip muted">NQ00Y <em>数据暂缺</em></span>');
    }
    const lof = src.lof161130 || {};
    if (lof.price != null) {
      const lofOff = !lof.available;
      const lofCls = lofOff ? (lof.status === 'halted' || lof.status === 'zero_volume' ? ' halt' : ' muted') : '';
      const stTxt = factorStatusLabel(lof.status, false);
      const lofWeightTxt = lof.available && Number.isFinite(Number(lof.weightEff))
        ? ` <em>权重 ${esc(Number(lof.weightEff).toFixed(2))}</em>`
        : ` <em>${esc(stTxt)}</em>`;
      const momTxt = lof.momentumAvailable ? ` <em>(15m ${esc(fmtS(lof.delta15mPct))})</em>` : '';
      chips.push(`<span class="sfc-ver-chip sfc-chip-lof${lofCls}" title="${esc(lof.reason || '')}">161130 <b>¥${esc(Number(lof.price).toFixed(3))}</b> <em class="${lofOff ? '' : toneCls(lof.chgPct)}">${esc(fmtS(lof.chgPct))}</em>${momTxt}${lofWeightTxt}</span>`);
    } else {
      chips.push('<span class="sfc-ver-chip muted" title="161130 纳斯达克100LOF 行情暂缺">161130 <em>数据暂缺</em></span>');
    }
    const haltedCodes = Array.isArray(fc.haltedCodes) ? fc.haltedCodes : [];
    const pendingResumeCodes = Array.isArray(fc.pendingResumeCodes) ? fc.pendingResumeCodes : [];
    if (haltedCodes.length) {
      chips.push(`<span class="sfc-ver-chip halt">停牌锁定 ${esc(haltedCodes.join('/'))}</span>`);
    } else if (pendingResumeCodes.length) {
      chips.push(`<span class="sfc-ver-chip warn">09:30-10:34临停 ${esc(pendingResumeCodes.join('/'))} <em>(待10:30后复牌)</em></span>`);
    } else {
      chips.push('<span class="sfc-ver-chip ok">停牌监控 正常</span>');
    }
    const alertSeen = new Set();
    for (const it of [...(fc.items || []), ...(fc.live?.items || [])]) {
      const al = it && it.premiumAlert;
      if (!al || al.level !== 'ceiling' || alertSeen.has(it.code)) continue;
      alertSeen.add(it.code);
      chips.push(`<span class="sfc-ver-chip corridor-warn" title="${esc(al.message || '')}">${esc(`${it.code} ${al.label}`)}</span>`);
    }
    return chips;
  }

  const V2_DESC = '溢价走廊专版：高溢价钝化 Beta + 溢价走廊回归 + 成交额区间与盘中 U 型量价拟合 + 国泰-华夏价差 + 161130 均价锚 + 停牌锁定（贡献拆解见面板内）';

  function factorStatusLabel(status, locked) {
    if (locked) return '锁定';
    const map = {
      active: '生效',
      inactive: '未触发',
      damped: '阻尼',
      clipped: '已裁剪',
      halted: '停牌',
      zero_volume: '零成交',
      zero_turnover: '零成交额',
      insufficient_history: '量额历史不足',
      early_session: '刚开盘',
      off_session: '非交易',
      low_turnover: '低成交',
      stale: '陈旧',
      missing: '缺失',
      pending_resume: '临停待复牌',
      holiday_closed: '休市(权重0%)',
      holiday_boosted: '美股休市提权',
      priced_in: '已定价(权重0%)',
      error: '异常',
      unregistered: '未注册',
      unavailable: '不可用',
    };
    return map[status] || status || '未知';
  }

  function factorStatusClass(status, locked) {
    if (locked) return 'is-warn';
    if (status === 'active' || status === 'holiday_boosted') return 'is-ok';
    if (status === 'inactive' || status === 'holiday_closed' || status === 'priced_in') return 'is-muted';
    if (status === 'damped' || status === 'clipped' || status === 'pending_resume') return 'is-warn';
    if (status === 'halted' || status === 'zero_volume' || status === 'zero_turnover' || status === 'low_turnover'
      || status === 'stale' || status === 'insufficient_history' || status === 'early_session'
      || status === 'missing' || status === 'error' || status === 'unregistered') return 'is-bad';
    return 'is-muted';
  }

  function fmtPP(v) {
    if (v == null || !Number.isFinite(Number(v))) return '—';
    const n = Number(v);
    return `${n >= 0 ? '+' : ''}${n.toFixed(2)}pp`;
  }

  function clipBoundText(e) {
    if (!e || !e.clipped) return '';
    const b = e.clipBounds;
    if (b && (b.min != null || b.max != null)) {
      const lo = b.min != null ? `${b.min}%` : '—';
      const hi = b.max != null ? `${b.max}%` : '—';
      return `（已按 ${lo} ~ ${hi} 边界裁剪）`;
    }
    return '（已按因子配置边界裁剪）';
  }

  function buildFactorCardHtml(sceneLabel, it, entries, totalPct, fallbackCode) {
    const list = Array.isArray(entries) ? entries : [];
    const sum = Math.round(list.reduce((s, e) => s + (Number.isFinite(e.contributionPct) ? e.contributionPct : 0), 0) * 100) / 100;
    const rows = list.map((e) => {
      const cls = factorStatusClass(e.status, e.locked);
      const wTxt = e.weightEff != null && Number.isFinite(e.weightEff) ? Number(e.weightEff).toFixed(2) : '—';
      const sigTxt = e.signalPct != null && Number.isFinite(e.signalPct)
        ? `${e.signalPct >= 0 ? '+' : ''}${Number(e.signalPct).toFixed(2)}%` : '—';
      return `<div class="sfc-fac-row${e.available ? '' : ' is-off'}">
        <div class="sfc-fac-name">
          <span class="sfc-fac-fname">${esc(e.name || e.id)}</span>
          <em class="sfc-fac-group">${esc(e.group || '')}</em>
          <span class="sfc-fac-pill ${cls}">${esc(factorStatusLabel(e.status, e.locked))}</span>
        </div>
        <div class="sfc-fac-nums">
          <span>信号 <b class="${toneCls(e.signalPct)}">${esc(sigTxt)}</b></span>
          <span>权重 <b>${esc(wTxt)}</b></span>
          <span>贡献 <b class="${toneCls(e.contributionPct)}">${esc(fmtPP(e.contributionPct))}</b></span>
        </div>
        <div class="sfc-fac-reason">${esc(e.reason || '')}${esc(clipBoundText(e))}</div>
      </div>`;
    }).join('');
    const lockTxt = it.halted ? ' <span class="sfc-fac-pill is-warn">停牌锁定</span>' : '';
    return `<div class="sfc-fac-card" data-fund="${esc(it.shortName || it.code || fallbackCode || '')}">
      <div class="sfc-fac-card-head">
        <span class="sfc-fac-fund"><b>${esc(it.shortName || it.code || fallbackCode || '')}</b> <em>${esc(it.code || '')}</em>${lockTxt}</span>
        <span class="sfc-fac-card-total">${esc(sceneLabel)}中枢 <b class="${toneCls(totalPct)}">${esc(fmtS(totalPct))}</b> · 因子合计 <b class="${toneCls(sum)}">${esc(fmtS(sum))}</b></span>
      </div>
      <div class="sfc-fac-rows">${rows || '<div class="sfc-fac-empty">暂无因子拆解数据</div>'}</div>
    </div>`;
  }

  function highlightNums(text) {
    return esc(String(text || '')).replace(/([+-]?\d+(?:\.\d+)?(?:%|pp|亿|倍|x|日)?)/g, (m) => {
      const cls = m.startsWith('+') ? ' is-up' : m.startsWith('-') ? ' is-down' : '';
      return `<span class="sfc-log-num${cls}">${m}</span>`;
    });
  }

  function buildAlgoLogHtml(fc, open) {
    if (!fc || !Array.isArray(fc.items) || !fc.items.length) return '';
    const liveItems = (fc.live && Array.isArray(fc.live.items)) ? fc.live.items : [];
    const fPct = (n) => (Number.isFinite(Number(n)) ? `${Number(n) >= 0 ? '+' : ''}${Number(n).toFixed(2)}%` : '--');
    const numCls = (n) => (Number.isFinite(Number(n)) ? (Number(n) > 0 ? ' is-up' : Number(n) < 0 ? ' is-down' : '') : '');
    const cardsHtml = fc.items.map((it) => {
      if (!it) return '';
      const liveIt = liveItems.find((x) => x && x.code === it.code) || null;
      const liveRows = (liveIt && Array.isArray(liveIt.factorBreakdown)) ? liveIt.factorBreakdown : [];
      const closeRows = (it.factorBreakdown && Array.isArray(it.factorBreakdown.close)) ? it.factorBreakdown.close : [];
      const rows = liveRows.length ? liveRows : closeRows;
      const sceneLabel = liveRows.length ? '实时' : '收盘';
      const total = liveIt && Number.isFinite(liveIt.adjLivePct) ? liveIt.adjLivePct : it.adjClosePct;
      const steps = rows.map((f, idx) => {
        if (!f) return '';
        const contrib = Number(f.contributionPct) || 0;
        const rawLabel = Number.isFinite(Number(f.rawValue)) ? String(Number(f.rawValue).toFixed(2)) : '--';
        const isOff = !f.available || f.status === 'inactive' || f.status === 'stale' || f.status === 'missing' || f.status === 'no_15m_history';
        const stMap = {
          active: '生效',
          damped: '已阻尼',
          capped: '组封顶',
          clipped: '已裁剪',
          inactive: '未触发',
          stale: '陈旧忽略',
          missing: '缺数据',
          off_session: '非交易时段',
          no_15m_history: '观测中',
          holiday_closed: '休市归零',
          priced_in: '已定价',
        };
        const stTxt = stMap[f.status] || f.status || '--';
        return `<div class="sfc-log-step${isOff ? ' is-muted' : ''}">
          <div class="sfc-log-step-head">
            <span class="sfc-log-idx">${idx + 1}</span>
            <span class="sfc-log-name">${esc(f.name || f.id)}</span>
            <span class="sfc-log-st">${esc(stTxt)}</span>
            <span class="sfc-log-out${numCls(contrib)}">${fPct(contrib)}</span>
          </div>
          <div class="sfc-log-step-io">
            <span class="sfc-log-io-tag">输入</span> ${rawLabel !== '--' ? `<span class="sfc-log-num">${esc(rawLabel)}</span> · ` : ''}${highlightNums(f.reason || '—')}
          </div>
        </div>`;
      }).join('');
      return `<div class="sfc-log-card">
        <div class="sfc-log-card-head">
          <div>
            <div class="sfc-log-code">${esc(it.code)}</div>
            <div class="sfc-log-short">${esc(it.shortName || '')}</div>
          </div>
          <div class="sfc-log-total">
            <span class="sfc-log-total-lbl">${esc(sceneLabel)}总计</span>
            <strong class="sfc-log-total-val${numCls(total)}">${fPct(total)}</strong>
          </div>
        </div>
        <div class="sfc-log-summary-row">
          <span>开盘 <em class="sfc-log-num${numCls(it.adjEstPct)}">${fPct(it.adjEstPct)}</em></span>
          <span>收盘 <em class="sfc-log-num${numCls(it.adjClosePct)}">${fPct(it.adjClosePct)}</em></span>
          <span>实时 <em class="sfc-log-num${numCls(liveIt ? liveIt.adjLivePct : null)}">${liveIt ? fPct(liveIt.adjLivePct) : '--'}</em></span>
          <span>溢价 <em class="sfc-log-num">${Number.isFinite(it.premiumPct) ? `${it.premiumPct.toFixed(2)}%` : '--'}</em></span>
        </div>
        <div class="sfc-log-steps">${steps}</div>
      </div>`;
    }).join('');
    return `<details class="sfc-factors sfc-algo-log"${open ? ' open' : ''}>
      <summary class="sfc-fac-summary">
        <span class="sfc-fac-arrow" aria-hidden="true"></span>
        <span class="sfc-fac-title">算法日志（V2）</span>
        <span class="sfc-fac-ver">横向三标的 · 1/2/3/4/5 逐步输入→输出 · 数字高亮</span>
        <span class="sfc-fac-when-closed">点击展开</span><span class="sfc-fac-when-open">点击收起</span>
      </summary>
      <div class="sfc-fac-body">
        <div class="sfc-log-grid">${cardsHtml}</div>
      </div>
    </details>`;
  }

  function buildFactorsHtml(fc, open) {
    if (!fc || !Array.isArray(fc.items)) return '';
    const liveItems = (fc.live && Array.isArray(fc.live.items)) ? fc.live.items : [];
    const hasAny = fc.items.some((it) => it && it.factorBreakdown && (Array.isArray(it.factorBreakdown.open) || Array.isArray(it.factorBreakdown.close)))
      || liveItems.some((it) => it && Array.isArray(it.factorBreakdown));
    if (!hasAny) return '';
    const scenes = [
      {
        key: 'open',
        label: '开盘',
        items: fc.items.map((it) => ({ it, entries: it.factorBreakdown && it.factorBreakdown.open, total: it.adjEstPct })),
      },
      {
        key: 'close',
        label: '收盘',
        items: fc.items.map((it) => ({ it, entries: it.factorBreakdown && it.factorBreakdown.close, total: it.adjClosePct })),
      },
      {
        key: 'live',
        label: '实时',
        items: liveItems.map((it) => ({ it, entries: it.factorBreakdown, total: it.adjLivePct })),
      },
    ].filter((sc) => sc.items.some((x) => Array.isArray(x.entries) && x.entries.length));
    if (!scenes.length) return '';
    const activeCount = Array.isArray(fc.activeFactors) ? fc.activeFactors.length : 0;
    const sceneHtml = scenes.map((sc) => `
      <div class="sfc-fac-scene" data-scene="${esc(sc.key)}">
        <div class="sfc-fac-scene-title"><span class="sfc-tag ${esc(sc.key)}">${esc(sc.label)}</span><em>贡献 = 信号 × 有效权重（状态权重 × 置信度）</em></div>
        <div class="sfc-fac-grid">
          ${sc.items.map((x) => buildFactorCardHtml(sc.label, x.it, x.entries, x.total, x.it.code)).join('')}
        </div>
      </div>`).join('');
    return `<details class="sfc-factors"${open ? ' open' : ''}>
      <summary class="sfc-fac-summary">
        <span class="sfc-fac-arrow" aria-hidden="true"></span>
        <span class="sfc-fac-title">因子贡献拆解（V2）</span>
        <span class="sfc-fac-ver">${esc(fc.engineVersion || '因子化引擎')}${activeCount ? ` · ${activeCount} 个因子` : ''}</span>
        <span class="sfc-fac-when-closed">点击展开</span><span class="sfc-fac-when-open">点击收起</span>
      </summary>
      <div class="sfc-fac-body">
        <div class="sfc-fac-tip">每个因子展示可用状态、裁剪/跨标的 β 后的信号%、有效权重与实际贡献 pp；中枢与各因子贡献合计闭合。停牌、零成交、非交易时段的因子权重严格归零。</div>
        ${sceneHtml}
      </div>
    </details>`;
  }

  function buildVerHeadHtml(fc, ver) {
    if (ver === 'v2') {
      return `<div class="sfc-ver-bar">`
        + `<span class="sfc-ver-badge v2">V2</span>`
        + `<strong class="sfc-ver-title">溢价走廊专版</strong>`
        + `<span class="sfc-ver-desc">${esc(V2_DESC)}</span>`
        + `<span class="sfc-ver-chips">${buildV2Chips(fc).join('')}</span>`
        + `</div>`;
    }
    return `<div class="sfc-ver-bar">`
      + `<span class="sfc-ver-badge v1">V1</span>`
      + `<strong class="sfc-ver-title">经典预判模型</strong>`
      + `<span class="sfc-ver-desc">隔夜 QQQ 常规收盘 + NQ=F 日线增量（原版保留对照）</span>`
      + `</div>`;
  }

  function buildVerNodeTitle(fc, ver) {
    if (ver === 'v2') {
      return {
        title: '溢价走廊专版',
        pillHtml: '<span class="sfc-ver-badge v2">V2</span>',
        subHtml: `<span class="etp-node-sub sfc-node-subline"><span class="sfc-ver-desc">${esc(V2_DESC)}</span><span class="sfc-ver-chips">${buildV2Chips(fc).join('')}</span></span>`,
      };
    }
    return {
      title: '经典预判模型',
      pillHtml: '<span class="sfc-ver-badge v1">V1</span>',
      subHtml: '<span class="etp-node-sub sfc-node-subline"><span class="sfc-ver-desc">隔夜 QQQ 常规收盘 + NQ=F 日线增量（原版保留对照）</span></span>',
    };
  }

  function renderHaltCell(pctVal, haltLabel, haltPrice, shadowPct) {
    const pxTxt = haltPrice != null && Number.isFinite(Number(haltPrice)) ? ` ¥${fmtP(Number(haltPrice))}` : '';
    const shadowHtml = shadowPct != null && Number.isFinite(shadowPct)
      ? `<em class="sfc-delta sfc-muted">理论 ${esc(fmtS(shadowPct))}</em>`
      : '';
    return `<span class="sfc-num halted">${esc(fmtS(pctVal != null ? pctVal : 0))}</span>`
      + `<span class="sfc-halt-pill">${esc(`${haltLabel || '停牌锁定'}${pxTxt}`)}</span>`
      + shadowHtml;
  }

  function corridorPill(it) {
    const al = it && it.premiumAlert;
    if (!al || al.level !== 'ceiling') return '';
    return `<span class="sfc-corridor-pill" title="${esc(al.message || '')}">${esc(al.label || '触天花板·防杀溢价')}</span>`;
  }

  function buildTableHtml(fc, ver) {
    const isV2 = ver === 'v2';
    const rangeTxt = (lo, hi) => (lo != null && hi != null
      ? (Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`)
      : fmtS(lo));
    const deltaTxt = (v, label) => (v != null
      ? `<em class="sfc-delta ${toneCls(v)}">${esc(label)} ${esc(fmtS(v))}</em>` : '');
    const mkRow = ({ tagCls, scene, basis, dir, items, cell }) => `
      <div class="sfc-row">
        <span class="sfc-scene"><span class="sfc-tag ${tagCls}">${esc(scene)}</span></span>
        <span class="sfc-basis">${basis}</span>
        ${dirArrowHtml(dir)}
        ${items.map((it) => `<span class="sfc-val" data-fund="${esc(it.shortName || it.code || '')}">${cell(it)}</span>`).join('')}
      </div>`;
    const head = `
      <div class="sfc-row sfc-head">
        <span>场景</span><span>依据 / 触发</span><span>方向判断</span>
        ${(fc.items || []).map((it) => `<span>${esc(it.shortName || it.code)} <em>${esc(it.code || '')}</em></span>`).join('')}
      </div>`;
    const fcTradeDate = (fc.snapshot && fc.snapshot.tradeDate) || '';
    let qqqBasis = `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}隔夜参考 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="sfc-num ${toneCls(fc.qqq1dPct)}">${esc(fmtS(fc.qqq1dPct))}</span>`;
    if (!isV2 && fc.qqqStale) qqqBasis += ' <span class="sfc-data-hint is-stale">· QQQ 基准日线滞后</span>';
    else if (!isV2 && fc.qqqDailyBackfilled) qqqBasis += ' <span class="sfc-data-hint is-backfill">· 已补齐最新美股收盘基准</span>';
    if (isV2) {
      const src = fc.sources || {};
      const qExt = src.qqqExtended || {};
      const nq = src.nq00y || {};
      const preDelta = src.preLockedDeltaPct != null ? src.preLockedDeltaPct : src.fusedPostDeltaPct;
      const isLockedDiff = src.preLockedDeltaPct != null && src.fusedPostDeltaPct != null
        && Math.abs(src.preLockedDeltaPct - src.fusedPostDeltaPct) >= 0.02;
      const lockLabel = isLockedDiff ? '(盘前定调)' : '';
      const qActive = qExt.available && qExt.extDeltaPct != null && (qExt.weight == null || qExt.weight > 0);
      const nqActive = nq.available && nq.postUsCloseDeltaPct != null && (nq.weight == null || nq.weight > 0);
      if (fc.usHolidayClosed) {
        const lead = `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}美股休市（夜盘/NQ00Y 权重 0%）· 境内独立定价（溢价走廊 + 161130 + 量价）`;
        const regTxt = `<em class="sfc-delta sfc-muted">${src.regBasePricedIn === true ? '已定价(权重0%)' : '夜盘/期货休市'}</em>`;
        const parts = [lead, `隔夜 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="sfc-num ${toneCls(fc.qqq1dPct)}">${esc(fmtS(fc.qqq1dPct))}</span> ${regTxt}`];
        qqqBasis = parts.join(' · ');
      } else {
        const parts = [
          `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}隔夜 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="sfc-num ${toneCls(fc.qqq1dPct)}">${esc(fmtS(fc.qqq1dPct))}</span>`,
        ];
        if (qActive && nqActive) {
          const subDetail = isLockedDiff
            ? `（盘中最新 ${esc(fmtS(src.fusedPostDeltaPct))}）`
            : `（QQQ${esc(qExt.sessionLabel || '夜盘')} ${esc(fmtS(qExt.extDeltaPct))} / NQ00Y ${esc(fmtS(nq.postUsCloseDeltaPct))}）`;
          parts.push(`双擎夜盘${lockLabel} <span class="sfc-num ${toneCls(preDelta)}">${esc(fmtS(preDelta))}</span>${subDetail}`);
        } else if (nqActive) {
          const usedNq = preDelta != null ? preDelta : nq.postUsCloseDeltaPct;
          const staleHint = (qExt.available && qExt.extDeltaPct != null) ? `（QQQ${esc(qExt.sessionLabel || '夜盘')} ${esc(fmtS(qExt.extDeltaPct))} 已休市）` : '';
          parts.push(`NQ00Y夜盘${lockLabel} <span class="sfc-num ${toneCls(usedNq)}">${esc(fmtS(usedNq))}</span>${staleHint}`);
        } else if (qActive) {
          const usedQ = preDelta != null ? preDelta : qExt.extDeltaPct;
          parts.push(`QQQ${esc(qExt.sessionLabel || '夜盘')}${lockLabel} <span class="sfc-num ${toneCls(usedQ)}">${esc(fmtS(usedQ))}</span>`);
        }
        if (fc.driverPrePct != null) {
          parts.push(`融合驱动 <span class="sfc-num ${toneCls(fc.driverPrePct)}">${esc(fmtS(fc.driverPrePct))}</span>`);
        }
        qqqBasis = parts.join(' + ').replace(' + 融合驱动', ' → 融合驱动');
      }
    }

    let rows = mkRow({
      tagCls: 'open',
      scene: '开盘预判',
      basis: qqqBasis,
      dir: dirOf(avgFinite(fc.items, 'adjEstPct'), fc.direction, fc.tone, fc.qqq1dPct),
      items: fc.items || [],
      cell: (it) => (isV2 && it.halted && it.haltType !== 'intraday_halt'
        ? renderHaltCell(it.adjEstPct, it.haltLabel, it.haltPrice, it.shadowEstPct)
        : `<span class="sfc-num ${toneCls(it.adjEstPct)}">${esc(rangeTxt(it.estLowPct, it.estHighPct))}</span>`
          + (isV2 && it.pendingResume ? `<em class="sfc-delta sfc-muted">${esc(it.haltLabel || '10:30复牌')}</em>` : '')
          + (isV2 ? corridorPill(it) : '')),
    });
    rows += mkRow({
      tagCls: 'close',
      scene: '收盘预判',
      basis: qqqBasis,
      dir: dirOf(avgFinite(fc.items, 'adjClosePct'), fc.closeDirection, null, avgFinite(fc.items, 'adjEstPct')),
      items: fc.items || [],
      cell: (it) => (isV2 && it.halted
        ? renderHaltCell(it.adjClosePct, it.haltLabel, it.haltPrice, it.shadowClosePct)
        : `<span class="sfc-num ${toneCls(it.adjClosePct)}">${esc(rangeTxt(it.closeLowPct, it.closeHighPct))}</span>`
          + deltaTxt(it.adjClosePct != null && it.adjEstPct != null ? it.adjClosePct - it.adjEstPct : null, '较开盘')
          + (isV2 ? corridorPill(it) : '')),
    });
    const live = fc.live;
    if (live && Array.isArray(live.items)) {
      let liveBasis;
      if (isV2) {
        const src = fc.sources || {};
        const qExt = src.qqqExtended || {};
        const qStale = !fc.usHolidayClosed && qExt.available && qExt.weight === 0 && Number(qExt.lagSec || 0) > 7200 && live.nqPrice != null;
        const segs = [];
        if (fc.usHolidayClosed) {
          segs.push('<span class="sfc-num">QQQ夜盘 已休市</span>');
          segs.push('<span class="sfc-num">NQ00Y 已休市</span>');
          segs.push('<span class="sfc-num">美股休市 · 境内因子主导</span>');
        } else {
          if (live.qqqExtAvailable && live.qqqExtPrice != null) {
            segs.push(`QQQ${esc(live.qqqExtSessionLabel || '夜盘')} $${Number(live.qqqExtPrice).toFixed(2)} <span class="sfc-num ${toneCls(live.qqqExtDeltaPct)}">${esc(fmtS(live.qqqExtDeltaPct))}</span>${qStale ? '<em class="sfc-delta sfc-muted">已休市</em>' : ''}`);
          } else {
            segs.push('<span class="sfc-num">QQQ夜盘暂缺</span>');
          }
          if (live.nqPrice != null) {
            const nqNumTxt = Number(live.nqPrice).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const sameAsChg = live.nqDeltaPct != null && live.nqChgPct != null && Math.abs(live.nqDeltaPct - live.nqChgPct) < 0.015;
            const postDeltaHtml = sameAsChg ? '<em class="sfc-delta sfc-muted">较美股收盘</em>' : deltaTxt(live.nqDeltaPct, '较美股收盘');
            segs.push(`NQ00Y ${esc(nqNumTxt)} <span class="sfc-num ${toneCls(live.nqChgPct)}">${esc(fmtS(live.nqChgPct))}</span>` + postDeltaHtml);
          } else {
            segs.push('<span class="sfc-num">NQ00Y 数据暂缺</span>');
          }
        }
        if (live.spotAvgChgPct != null) {
          segs.push(`场内${esc(live.phaseLabel || '实时')} <span class="sfc-num ${toneCls(live.spotAvgChgPct)}">${esc(fmtS(live.spotAvgChgPct))}</span>`);
        }
        liveBasis = (fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 实时 · ` : '') + segs.join(' · ');
      } else {
        const nqTxt = live.nqPrice != null ? `NQ=F $${live.nqPrice.toLocaleString('en-US')}` : 'NQ=F';
        liveBasis = (fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 实时 · ` : '')
          + (live.nqPrice != null
            ? `${esc(nqTxt)} <span class="sfc-num ${toneCls(live.nqChgPct)}">${esc(fmtS(live.nqChgPct))}</span>` + deltaTxt(live.nqDeltaPct, '较隔夜预期')
            : '<span class="sfc-num">NQ=F 数据暂缺</span>')
          + (live.spotAvgChgPct != null
            ? ` · 场内${esc(live.phaseLabel || '实时')} <span class="sfc-num ${toneCls(live.spotAvgChgPct)}">${esc(fmtS(live.spotAvgChgPct))}</span>`
            : '');
      }
      rows += mkRow({
        tagCls: 'live',
        scene: '实时预判',
        basis: liveBasis,
        dir: dirOf(avgFinite(live.items, 'adjLivePct'), live.direction, live.tone, live.spotAvgChgPct),
        items: live.items,
        cell: (it) => (isV2 && (it.halted || it.anchor === 'halted')
          ? renderHaltCell(it.adjLivePct, it.haltLabel, it.haltPrice, it.shadowLivePct)
          : `<span class="sfc-num ${toneCls(it.adjLivePct)}">${esc(rangeTxt(it.liveLowPct, it.liveHighPct))}</span>`
            + (it.anchor === 'spot' && it.etfChgPct != null
              ? `<em class="sfc-delta sfc-muted">现 ${esc(fmtS(it.etfChgPct))}</em>` : '')
            + (isV2 && (it.pendingResume || it.anchor === 'pending_resume')
              ? '<em class="sfc-delta sfc-muted">待10:30复牌</em>'
              : (isV2 && it.resumedFromHalt ? '<em class="sfc-delta sfc-muted">已复牌</em>' : ''))
            + deltaTxt(it.deltaVsClose, live.phase === 'post' ? '预判误差' : '较收盘')
            + (isV2 ? corridorPill(it) : '')),
      });
    }
    return `<div class="sfc-strip"><div class="sfc-table">${head}${rows}</div></div>`;
  }

  function liveCloseByCode(fc, histDate, histPrev) {
    const out = new Map();
    if (!fc || histPrev) return out;
    const tradeDate = fc.snapshot && fc.snapshot.tradeDate;
    if (tradeDate && histDate && tradeDate !== histDate) return out;
    for (const it of (fc.live && Array.isArray(fc.live.items) ? fc.live.items : [])) {
      if (it && it.anchor === 'close' && Number.isFinite(it.etfChgPct)) out.set(it.code, it.etfChgPct);
    }
    return out;
  }

  function histCloseByCode(etfs, histDate) {
    const out = new Map();
    for (const e of etfs) {
      const rows = Array.isArray(e.hist) ? e.hist : [];
      for (let i = 1; i < rows.length; i++) {
        if (rows[i] && rows[i].d === histDate && Number.isFinite(rows[i].v) && Number.isFinite(rows[i - 1].v) && rows[i - 1].v > 0) {
          out.set(e.code, r2((rows[i].v / rows[i - 1].v - 1) * 100));
          break;
        }
      }
    }
    return out;
  }

  function renderPanel(panelEl, fc, etfs, ver, width, peerFc) {
    if (!panelEl || !fc || !Array.isArray(fc.items)) return;
    const isV2 = ver === 'v2';
    const verLabel = isV2 ? 'V2' : 'V1';
    const hist = fc.liveHistory || {};
    const ascHours = (Array.isArray(hist.hours) && hist.hours.length ? hist.hours : DEFAULT_HOURS)
      .slice().sort((a, b) => slotMinutes(a) - slotMinutes(b)).filter((h) => h !== '09');
    const histItems = Array.isArray(hist.items) ? hist.items : [];
    const histDate = hist.tradeDate || (fc.snapshot && fc.snapshot.tradeDate) || '';
    const histPrev = !!(hist.isPreviousDay || hist.fallback);
    const byHour = new Map(histItems.map((x) => [x.hour, x]));
    const order = (fc.items || []).map((x) => ({ code: x.code, shortName: x.shortName }));
    if (!order.length) {
      const first = histItems.find((x) => Array.isArray(x.items) && x.items.length);
      for (const it of (first && first.items) || []) order.push({ code: it.code, shortName: it.shortName });
    }
    const prevDetails = panelEl.querySelector('details.sfc-history');
    const openAttr = (!prevDetails || prevDetails.open) ? ' open' : '';
    const prevFacDet = isV2 ? panelEl.querySelector('details.sfc-factors:not(.sfc-algo-log)') : null;
    const facOpen = prevFacDet ? prevFacDet.open : !!panelEl._sfcFactorsOpen;
    const factorsHtml = isV2 ? buildFactorsHtml(fc, facOpen) : '';
    const prevLogDet = isV2 ? panelEl.querySelector('details.sfc-algo-log') : null;
    const logOpen = prevLogDet ? prevLogDet.open : !!panelEl._sfcAlgoLogOpen;
    const algoLogHtml = isV2 ? buildAlgoLogHtml(fc, logOpen) : '';
    const headHtml = buildVerHeadHtml(fc, ver);
    const tableHtml = buildTableHtml(fc, ver);

    let historyHtml = '';
    let bindChart = null;
    if (histItems.length) {
      const closeByCode = liveCloseByCode(fc, histDate, histPrev);
      for (const [code, pct] of liveCloseByCode(peerFc, histDate, histPrev)) {
        if (!closeByCode.has(code)) closeByCode.set(code, pct);
      }
      if (histDate) {
        for (const [code, pct] of histCloseByCode(etfs, histDate)) {
          if (!closeByCode.has(code)) closeByCode.set(code, pct);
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
      const chart = buildHistoryChart(ascHours, byHour, order, histDate, width, closeByCode, prevCloseByCode, panelEl, ver);
      if (chart.html) {
        bindChart = chart.bind;
        panelEl._sfcSlots = chart.totalSlots || 0;
        const countTxt = `已记录 ${histItems.length}/${ascHours.length}`;
        historyHtml = `
          <details class="sfc-history"${openAttr}>
            <summary class="sfc-hist-summary">
              <span class="sfc-hist-arrow" aria-hidden="true"></span>
              <span class="sfc-hist-title">实时预判历史（${verLabel}）</span>
              <span class="sfc-hist-date">${esc(histDate || '--')}${histPrev ? '（上一交易日）' : ''}</span>
              <span class="sfc-hist-range">10:00–15:00（含半点）</span>
              <span class="sfc-hist-count">${esc(countTxt)} · <span class="sfc-hist-when-closed">点击展开</span><span class="sfc-hist-when-open">点击收起</span></span>
            </summary>
            ${chart.html}
          </details>`;
      }
    }
    if (!historyHtml) {
      historyHtml = `
        <details class="sfc-history"${openAttr}>
          <summary class="sfc-hist-summary">
            <span class="sfc-hist-arrow" aria-hidden="true"></span>
            <span class="sfc-hist-title">实时预判历史（${verLabel}）</span>
            <span class="sfc-hist-date">${esc(histDate || '--')}</span>
            <span class="sfc-hist-range">10:00–15:00（含半点）</span>
            <span class="sfc-hist-count">已记录 0/${ascHours.length} · 暂无历史</span>
          </summary>
          <div class="sfc-hist-empty">暂无 ${verLabel} 盘中历史记录，A 股交易日开盘后 10:00 起每半小时自动记录。</div>
        </details>`;
    }

    const holidayMeta = isV2 && fc.usHolidayClosed
      ? `美股休市境内独立定价模式：夜盘/NQ00Y 权重 0%，${fc.regBasePricedIn ? '隔夜 QQQ 已定价权重 0%' : '隔夜 QQQ 保留常规收盘基准'}，161130 提权 + 溢价走廊回归 + 国泰-华夏价差 + 量价拟合 · `
      : '';
    const metaTxt = isV2
      ? `V2 口径（${fc.engineVersion || '因子化引擎'}）：${holidayMeta}${fc.windowLabel || '--'} · 融合 QQQ 夜盘/盘后（权重 ${Math.round(((fc.sources?.qqqExtended?.weight) ?? 0) * 100)}%）+ NQ00Y 当月连续（权重 ${Math.round(((fc.sources?.nq00y?.weight) ?? 0) * 100)}%，16:00 ET 收盘锚点）+ 高溢价钝化 Beta + 溢价走廊回归（国泰 20%→18% / 华夏 18%→15.8% / 纳指科技 38%→35.5%，下跌日杀溢价 ×0.35）+ 成交额区间与盘中 U 型量价拟合（5/10/20 日均额四象限 + 15 分钟进度拟合）+ 国泰-华夏价差走廊（中枢 2.45pp）+ 161130 均价锚（${esc(fc.sources?.lof161130?.reason || '不可用时权重为 0')}）；停牌标的（价格恒定且零成交）自动锁定为停牌价。`
      : `当前时段：${fc.windowLabel || '--'} · 美股 QQQ 最新收盘 $${fc.qqqLatest != null ? fc.qqqLatest.toFixed(2) : '--'}（每日 00:00 盘中映射 / 09:00 盘前定调）`;
    const v2Analog15mHtml = isV2 ? `
      <details class="sfc-history sfc-v2-15m-fold" open>
        <summary class="sfc-hist-summary">
          <span class="sfc-hist-arrow" aria-hidden="true"></span>
          <span class="sfc-hist-title">相似 K 线形态匹配与未来推演（左：纳指 ETF · 右：QQQ · 桌面并排 / 手机平铺）</span>
          <span class="sfc-hist-range">默认华夏 513300 & QQQ · 日K / 15 / 30 / 60 分可选 · 压力 / 0.618 / 支撑 / 虚线推演</span>
          <span class="sfc-hist-count"><span class="sfc-hist-when-closed">点击展开</span><span class="sfc-hist-when-open">点击收起</span></span>
        </summary>
        <div class="sfc-v2-15m-host"></div>
      </details>` : '';
    const node = panelEl._sfcNode && window.EtfNode ? panelEl._sfcNode : null;
    let html;
    if (node) {
      const nt = buildVerNodeTitle(fc, ver);
      if (node.staticOpen) {
        html = `<div class="etp-fold etp-node-fold etp-node-static sfc-node-static" data-sfc-node="${ver}">
          <div class="etp-node-head">${window.EtfNode.headHtml(node.idx, nt.title, { titleClass: 'sfc-ver-title', pillHtml: nt.pillHtml, subHtml: nt.subHtml })}</div>
          <div class="etp-fold-body sfc-node-body">${tableHtml}${historyHtml}${algoLogHtml}${factorsHtml}${v2Analog15mHtml}<div class="sfc-meta">${esc(metaTxt)}</div></div>
        </div>`;
      } else {
        const isOpen = panelEl._sfcOpen === true;
        html = `<details class="etp-fold etp-node-fold sfc-node-fold" data-sfc-node="${ver}"${isOpen ? ' open' : ''}>
          <summary class="etp-fold-summary">${window.EtfNode.summaryHtml(node.idx, nt.title, { titleClass: 'sfc-ver-title', pillHtml: nt.pillHtml, subHtml: nt.subHtml })}</summary>
          <div class="etp-fold-body sfc-node-body">${tableHtml}${historyHtml}${algoLogHtml}${factorsHtml}${v2Analog15mHtml}<div class="sfc-meta">${esc(metaTxt)}</div></div>
        </details>`;
      }
    } else {
      html = `${headHtml}${tableHtml}${historyHtml}${algoLogHtml}${factorsHtml}${v2Analog15mHtml}<div class="sfc-meta">${esc(metaTxt)}</div>`;
    }
    const sig = `${width}|${html}`;
    if (panelEl.dataset.sfcSig !== sig) {
      panelEl.dataset.sfcSig = sig;
      panelEl.innerHTML = html;
      if (bindChart) bindChart(panelEl);
      if (isV2 && window.SiteKlineAnalog && typeof window.SiteKlineAnalog.render15m === 'function') {
        const host15m = panelEl.querySelector('.sfc-v2-15m-host');
        if (host15m) (window.SiteKlineAnalog.renderDualEtf ? window.SiteKlineAnalog.renderDualEtf(host15m, { code: '513300' }) : window.SiteKlineAnalog.render15m(host15m, { code: '513300' }));
      }
      const facDet = panelEl.querySelector('details.sfc-factors:not(.sfc-algo-log)');
      if (facDet) {
        facDet.open = facOpen;
        facDet.addEventListener('toggle', () => { panelEl._sfcFactorsOpen = !!facDet.open; });
      }
      const logDet = panelEl.querySelector('details.sfc-algo-log');
      if (logDet) {
        logDet.open = logOpen;
        logDet.addEventListener('toggle', () => { panelEl._sfcAlgoLogOpen = !!logDet.open; });
      }
      if (node && !node.staticOpen) {
        const det = panelEl.querySelector(':scope > details.sfc-node-fold');
        if (det) det.addEventListener('toggle', () => { panelEl._sfcOpen = !!det.open; });
      }
    }
    if (bindChart && window.ChartZoom) {
      window.ChartZoom.bind(panelEl, {
        svgSelector: 'svg.sfc-chart-svg',
        hitSelector: '.sfc-chart-hit',
        getTotal: () => panelEl._sfcSlots || 0,
        minPoints: 3,
        onChange: () => renderPanel(panelEl, fc, etfs, ver, panelEl.clientWidth || width, peerFc),
      });
    }
  }

  function ensurePanelEl(container, ver) {
    let el = container.querySelector(`:scope > .sfc-panel[data-sfc-ver="${ver}"]`);
    if (!el) {
      el = document.createElement('div');
      el.className = `sfc-panel sfc-panel-${ver}`;
      el.dataset.sfcVer = ver;
      container.appendChild(el);
    }
    return el;
  }

  let introPlayed = false;

  function scrollToPanel(el, behavior) {
    if (!el || typeof window.scrollTo !== 'function') return;
    const rect = el.getBoundingClientRect();
    const topbar = document.querySelector('.topbar.site-header');
    let offset = 0;
    if (topbar) {
      const pos = getComputedStyle(topbar).position;
      if (pos === 'sticky' || pos === 'fixed') offset = topbar.offsetHeight || 0;
    }
    const top = Math.max(0, Math.round(window.scrollY + rect.top - offset));
    if (behavior === 'instant') {
      const root = document.documentElement;
      const prev = root.style.scrollBehavior;
      root.style.scrollBehavior = 'auto';
      try { window.scrollTo({ top, behavior: 'auto' }); }
      catch (_) { try { window.scrollTo(0, top); } catch (_) { /* 忽略 */ } }
      root.style.scrollBehavior = prev;
      return;
    }
    try {
      window.scrollTo({ top, behavior: behavior || 'smooth' });
    } catch (_) {
      try { window.scrollTo(0, top); } catch (_) { /* 忽略 */ }
    }
  }

  function playNodeIntro(container, p1, p2) {
    const d1 = p1.querySelector(':scope > details.sfc-node-fold');
    const d2 = p2 && p2.querySelector(':scope > details.sfc-node-fold');
    if (!d1 || !d2) {
      if (p1) p1._sfcOpen = false;
      if (p2) p2._sfcOpen = true;
      scrollToPanel(p2, 'instant');
      return;
    }
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      d1.open = false;
      d2.open = true;
      p1._sfcOpen = false;
      p2._sfcOpen = true;
      if (window.EtfNode && window.EtfNode.expandRelated) window.EtfNode.expandRelated(d2);
      scrollToPanel(p2, 'instant');
      return;
    }
    container._sfcIntroRunning = true;
    window.setTimeout(() => {
      window.EtfNode.animateFold(d1, false, 900, () => {
        p1._sfcOpen = false;
        window.setTimeout(() => {
          window.EtfNode.animateFold(d2, true, 1000, () => {
            p2._sfcOpen = true;
            container._sfcIntroRunning = false;
            scrollToPanel(p2, 'smooth');
          }, true);
        }, 180);
      });
    }, 480);
  }

  function render(container, data, opts) {
    if (!container || !data) return;
    if (container._sfcIntroRunning) return;
    const fc = data.forecast;
    const fcV2 = data.forecastV2;
    const etfs = Array.isArray(data.etfs) ? data.etfs : [];
    if (!fc || !Array.isArray(fc.items)) {
      container.innerHTML = '<div class="sfc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
      return;
    }
    container.classList.add('sfc-root');
    if (container.querySelector(':scope > .sfc-loading, :scope > .sfc-empty, :scope > .sfc-strip')) {
      container.innerHTML = '';
    }
    const width = container.clientWidth || (opts && opts.width) || 760;
    let nodes = opts && opts.nodes ? opts.nodes : null;
    if (!nodes && window.EtfNode) {
      nodes = {
        v1: { idx: window.EtfNode.deriveIdx(container, '1') },
        v2: { idx: window.EtfNode.deriveIdx(container, '2') },
      };
    }
    const hasV2 = !!(fcV2 && Array.isArray(fcV2.items) && fcV2.items.length);
    const playIntro = !!(nodes && nodes.v1 && nodes.v2 && hasV2 && !introPlayed && !container._sfcIntroDone);
    const p1 = ensurePanelEl(container, 'v1');
    p1._sfcNode = nodes && nodes.v1 ? nodes.v1 : null;
    if (p1._sfcNode && p1._sfcOpen == null) p1._sfcOpen = true;
    if (playIntro) p1._sfcOpen = true;
    renderPanel(p1, fc, etfs, 'v1', width, hasV2 ? fcV2 : null);
    let p2 = null;
    if (hasV2) {
      p2 = ensurePanelEl(container, 'v2');
      p2._sfcNode = nodes && nodes.v2 ? nodes.v2 : null;
      if (playIntro) p2._sfcOpen = false;
      renderPanel(p2, fcV2, etfs, 'v2', width, fc);
      if (playIntro) {
        introPlayed = true;
        container._sfcIntroDone = true;
        playNodeIntro(container, p1, p2);
      }
      renderViewSwitcher(container, p1, p2);
    } else {
      const staleP2 = container.querySelector(':scope > .sfc-panel[data-sfc-ver="v2"]');
      if (staleP2) staleP2.remove();
      const staleSw = container.querySelector(':scope > .sfc-view-bar');
      if (staleSw) staleSw.remove();
      p1.hidden = false;
    }
  }

  function getSavedViewMode() {
    try {
      const v = localStorage.getItem('__sfc_view_mode');
      return (v === 'v2' || v === 'v1' || v === 'all') ? v : 'all';
    } catch { return 'all'; }
  }

  function applyViewMode(bar, p1, p2, mode) {
    if (p1) p1.hidden = mode === 'v2';
    if (p2) p2.hidden = mode === 'v1';
    if (bar) {
      bar.querySelectorAll('[data-sfc-view]').forEach((btn) => {
        const on = btn.getAttribute('data-sfc-view') === mode;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
  }

  function renderViewSwitcher(container, p1, p2) {
    let bar = container.querySelector(':scope > .sfc-view-bar');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'sfc-view-bar';
      bar.setAttribute('role', 'group');
      bar.setAttribute('aria-label', '预判版本视图切换');
      bar.innerHTML = '<span class="sfc-view-label">视图切换</span>'
        + '<button type="button" class="sfc-view-btn" data-sfc-view="all">V1 + V2 对比</button>'
        + '<button type="button" class="sfc-view-btn" data-sfc-view="v2">仅看 V2 升级版</button>'
        + '<button type="button" class="sfc-view-btn" data-sfc-view="v1">仅看 V1 经典版</button>';
      bar.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-sfc-view]');
        if (!btn) return;
        const mode = btn.getAttribute('data-sfc-view');
        try { localStorage.setItem('__sfc_view_mode', mode); } catch { /* ignore */ }
        applyViewMode(bar, p1, p2, mode);
      });
      container.insertBefore(bar, container.firstChild);
    }
    applyViewMode(bar, p1, p2, getSavedViewMode());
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

  function themePrefix() {
    if (window.EtfNode && typeof window.EtfNode.parentPrefix === 'function') {
      return window.EtfNode.parentPrefix(themeRoot);
    }
    const outer = themeRoot && themeRoot.closest ? themeRoot.closest('details.site-fold-node') : null;
    const badge = outer ? outer.querySelector(':scope > summary .etp-node-idx') : null;
    return badge ? String(badge.textContent || '').trim() : '';
  }

  function themeNodeConfig() {
    const prefix = themePrefix();
    const fmt = (key) => (window.EtfNode ? window.EtfNode.formatIdx(key, prefix) : (prefix ? `${prefix}-${key}` : key));
    return { v1: { idx: fmt('1') }, v2: { idx: fmt('2') } };
  }

  function ensureThemeExtraHosts() {
    if (!themeRoot) return;
    let diff = $('etfDiffThemeBox');
    if (!diff) {
      diff = document.createElement('div');
      diff.id = 'etfDiffThemeBox';
      diff.className = 'etf-diff-box etf-diff-theme-box';
      themeRoot.appendChild(diff);
    }
    let review = $('etfReviewThemeBox');
    if (!review) {
      review = document.createElement('div');
      review.id = 'etfReviewThemeBox';
      review.className = 'etf-review-box etf-review-theme-box';
      if (diff.parentNode === themeRoot) themeRoot.insertBefore(review, diff.nextSibling);
      else themeRoot.appendChild(review);
    }
  }

  function renderTheme(data, widthOverride) {
    if (!themeRoot) return;
    lastData = data;
    window.__etfApiData = data;
    const fc = data && data.forecast;
    if (!fc || !Array.isArray(fc.items)) {
      themeRoot.innerHTML = '<div class="sfc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
      return;
    }
    const width = widthOverride || themeRoot.clientWidth || 760;
    lastWidth = themeRoot.clientWidth || width;
    if (!themeRoot.closest('details.site-fold-node') && document.readyState === 'loading') {
      if (!themeRoot._sfcThemePending) {
        themeRoot._sfcThemePending = true;
        document.addEventListener('DOMContentLoaded', () => {
          themeRoot._sfcThemePending = false;
          if (lastData) renderTheme(lastData, lastWidth || undefined);
        }, { once: true });
      }
      return;
    }
    themeRoot.classList.add('sfc-root');
    render(themeRoot, data, { width, nodes: themeNodeConfig() });
    ensureThemeExtraHosts();
    try { window.dispatchEvent(new CustomEvent('etf-api-data', { detail: data })); } catch (e) {}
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
        data.forecastV2,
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
    themeRoot.setAttribute('data-fold-title', '今日预判与实时预判历史');
    themeRoot.setAttribute('data-fold-sub', '经典预判 V1 / 夜盘双擎 V2 / V1-V2 差异对照 / 每日复盘');
    themeRoot.setAttribute('data-fold-managed-children', '');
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

  // 旧页 /etf 底部：V1 / V2 实时预判算法说明与昨日整点实例（仅旧页调用，主题页不挂载）
  function renderAlgoDoc(container, data) {
    if (!container) return;
    const fc = (data && data.forecast) || {};
    const fcV2 = (data && data.forecastV2) || {};
    const h1 = fc.liveHistory || {};
    const h2 = fcV2.liveHistory || {};
    const map1 = new Map((h1.items || []).map((it) => [String(it.hour), it]));
    const map2 = new Map((h2.items || []).map((it) => [String(it.hour), it]));
    const hours = Array.from(new Set([...map1.keys(), ...map2.keys()]))
      .filter((h) => /^\d+$/.test(h))
      .sort((a, b) => Number(a) - Number(b));
    const rows = hours.map((h) => {
      const e1 = map1.get(h) || null;
      const e2 = map2.get(h) || null;
      return { hour: h, label: (e1 || e2 || {}).label || `${h}:00`, e1, e2 };
    });
    const firstItems = (rows[0] && ((rows[0].e1 && rows[0].e1.items) || (rows[0].e2 && rows[0].e2.items))) || [];
    const primary = firstItems.find((it) => it.code === '513100') || firstItems[0] || null;
    const code = primary ? primary.code : '513100';
    const pname = primary && primary.shortName ? `${code} ${primary.shortName}` : code;
    const tradeDate = h1.tradeDate || h2.tradeDate || '';
    const isPrev = !!(h1.isPreviousDay || h2.isPreviousDay);
    const dateCls = isPrev ? '昨日' : '最近交易日';

    const cellHtml = (ver, entry) => {
      if (!entry) {
        return `<div class="sfc-algo-model"><div class="sfc-algo-model-head"><span class="sfc-algo-ver sfc-algo-${ver}">${ver.toUpperCase()}</span></div>`
          + '<div class="sfc-algo-empty">该时点无采集快照</div></div>';
      }
      const it = (entry.items || []).find((x) => x.code === code) || (entry.items || [])[0] || null;
      const mid = histMidOf(it);
      const range = histRange(it);
      const dir = dirOf(mid != null ? mid : entry.spotAvgChgPct, entry.direction, null, mid);
      const delta = ver === 'v1' ? entry.nqDeltaPct : entry.fusedDeltaPct;
      const deltaLabel = ver === 'v1' ? 'NQ=F 增量' : '双擎融合增量';
      const spot = it ? it.etfChgPct : null;
      return `<div class="sfc-algo-model">
        <div class="sfc-algo-model-head">
          <span class="sfc-algo-ver sfc-algo-${ver}">${ver.toUpperCase()}</span>
          ${dirArrowHtml(dir)}
          <span class="sfc-algo-mid ${toneCls(mid)}">${fmtS(mid)}</span>
        </div>
        <div class="sfc-algo-line">区间 ${range} · ${deltaLabel} ${fmtS(delta)}</div>
        <div class="sfc-algo-line">实价 ${fmtS(spot)} · ${esc(entry.direction || '—')}</div>
      </div>`;
    };

    const exampleHtml = rows.length
      ? `<div class="sfc-algo-ex">
          <div class="sfc-algo-ex-head">
            <b>${esc(dateCls)}整点实例 · ${esc(tradeDate || '—')}</b>
            <span>取自 /api/etf 的 V1 / V2 liveHistory 整点冻结快照（10:00–15:00），未补造缺失时点；展示标的 ${esc(pname)}，涨跌单位 %。</span>
          </div>
          ${rows.map((r) => {
            const spot = (r.e1 && r.e1.spotAvgChgPct != null ? r.e1.spotAvgChgPct : (r.e2 ? r.e2.spotAvgChgPct : null));
            return `<div class="sfc-algo-row">
              <div class="sfc-algo-time"><b>${esc(r.label)}</b><span>场内实价均值 ${fmtS(spot)}</span></div>
              ${cellHtml('v1', r.e1)}
              ${cellHtml('v2', r.e2)}
            </div>`;
          }).join('')}
        </div>`
      : '<div class="sfc-algo-empty">暂无昨日整点实时预判快照，待交易日 10:00–15:00 采集后自动生成示例。</div>';

    const widthOf = (entry) => {
      const it = entry && (entry.items || []).find((x) => x.code === code);
      if (!it || it.liveLowPct == null || it.liveHighPct == null) return null;
      return Math.abs(it.liveHighPct - it.liveLowPct);
    };
    const diffs = rows.map((r) => {
      const m1 = histMidOf((r.e1 && (r.e1.items || []).find((x) => x.code === code)) || null);
      const m2 = histMidOf((r.e2 && (r.e2.items || []).find((x) => x.code === code)) || null);
      return m1 != null && m2 != null ? { label: r.label, d: Math.abs(m2 - m1) } : null;
    }).filter(Boolean);
    const w1 = rows.map((r) => widthOf(r.e1)).filter((v) => v != null);
    const w2 = rows.map((r) => widthOf(r.e2)).filter((v) => v != null);
    const avgOf = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null);
    const maxDiff = diffs.length ? diffs.reduce((a, b) => (b.d > a.d ? b : a)) : null;
    const avgW1 = avgOf(w1);
    const avgW2 = avgOf(w2);
    const takeParts = [];
    if (maxDiff) takeParts.push(`V1 与 V2 对 ${esc(code)} 的预判中值在 ${esc(maxDiff.label)} 相差最大，为 ${maxDiff.d.toFixed(2)} 个百分点`);
    if (avgW1 != null && avgW2 != null) takeParts.push(`平均区间宽度 V1 ${avgW1.toFixed(2)}pp、V2 ${avgW2.toFixed(2)}pp`);
    takeParts.push('V1 只用 NQ=F 增量与实价进度修正，V2 额外融合 QQQ 夜盘 / NQ00Y 双擎、溢价走廊与量价成交额等 11 个可加因子 + 现价锚并给出动态区间，二者同时展示便于对照而非互相替代');


    const fNum = (v, digits) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${Number(v) >= 0 ? '+' : ''}${Number(v).toFixed(digits == null ? 2 : digits)}`);
    const fPlain = (v, digits) => (v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(digits == null ? 2 : digits));
    const fPct = (v, digits) => (v == null || !Number.isFinite(Number(v)) ? '—' : `${fNum(v, digits)}%`);
    const bjtClock = (iso) => {
      const t = Date.parse(iso);
      if (!Number.isFinite(t)) return '—';
      const d = new Date(t + 8 * 3600 * 1000);
      return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
    };
    const itemOutOf = (entry, targetCode) => ((entry && entry.items) || []).find((x) => x.code === targetCode) || null;
    const v1Cands = rows.map((r) => {
      const e = r.e1;
      const c = e && e.calc && e.calc.itemMap ? e.calc.itemMap[code] : null;
      const out = itemOutOf(e, code);
      return c && out ? { r, e, ec: e.calc, c, out } : null;
    }).filter(Boolean);
    const v1Ex = v1Cands.filter((x) => x.e.nqDeltaPct != null && Math.abs(x.e.nqDeltaPct) > 0.001 && x.c.premWeight !== 1).pop()
      || v1Cands.filter((x) => x.e.nqDeltaPct != null && Math.abs(x.e.nqDeltaPct) > 0.001).pop()
      || v1Cands[v1Cands.length - 1] || null;
    const v2Cands = rows.map((r) => {
      const e = r.e2;
      const c = e && e.calc && e.calc.itemMap ? e.calc.itemMap[code] : null;
      const out = itemOutOf(e, code);
      return c && out ? { r, e, ec: e.calc, c, out } : null;
    }).filter(Boolean);
    const v2Exact = v2Cands.filter((x) => x.ec.sourceExact);
    const v2Ex = (v2Exact.length ? v2Exact : v2Cands).pop() || null;

    const v1CalcHtml = (() => {
      if (!v1Ex) return '';
      const { r, e, ec, c, out } = v1Ex;
      const qqq = ec.qqq1dPct;
      const nqChg = e.nqChgPct;
      const nqDelta = e.nqDeltaPct ?? 0;
      const vr = c.volRatio;
      const prem = c.premiumPct;
      const spot = out.etfChgPct;
      const p = ec.sessionProgress;
      const volTxt = vr == null ? '—' : `${fPlain(vr, 2)}${vr >= 1.2 ? ' ≥ 1.2 → 1.0' : vr < 0.85 ? ' < 0.85 → 0.65' : ' → 0.85'}`;
      const premTxt = prem == null ? '—' : `${fPlain(prem, 2)}%${prem >= 15 ? ` ≥ 15% 且 nqDelta ${nqDelta >= 0 ? '≥' : '<'} 0 → ${fPlain(c.premWeight, 2)}` : ' < 15% → 1.0'}`;
      const nqLine = nqChg == null
        ? 'NQ=F 期货缺失 → nqDelta 退化为 0'
        : `nqDelta = NQ=F ${fPct(nqChg)} − 隔夜 QQQ ${fPct(qqq)} = ${fPct(nqDelta)}`;
      const anchorLine = out.anchor === 'spot'
        ? `liveLow = ${fPlain(p, 4)} × (${fPct(spot)}) + (1 − ${fPlain(p, 4)}) × (${fPct(c.baseLowPct)}) = ${fPct(out.liveLowPct)}；liveHigh = ${fPlain(p, 4)} × (${fPct(spot)}) + (1 − ${fPlain(p, 4)}) × (${fPct(c.baseHighPct)}) = ${fPct(out.liveHighPct)}`
        : `无场内实价锚 → 直接取修正后基准 [${fPct(c.baseLowPct)}, ${fPct(c.baseHighPct)}]`;
      return `<div class="sfc-algo-calc-card">
        <div class="sfc-algo-card-head"><span class="sfc-algo-ver sfc-algo-v1">V1</span><b>代入示例 · ${esc(r.label)} 快照（采集 ${esc(bjtClock(e.capturedAt))}）</b><span class="sfc-algo-calc-sub">${esc(pname)}</span></div>
        <ol class="sfc-algo-steps">
          <li><b>隔夜基准</b>：QQQ ${fPct(qqq)}、β = ${fPlain(c.beta, 2)}，叠加溢价 / 超跌弹性后快照收盘基准区间 = [${fPct(c.closeLowPct)}, ${fPct(c.closeHighPct)}]。</li>
          <li><b>期货增量</b>：${nqLine}。</li>
          <li><b>两档修正系数</b>：量比 ${volTxt}；高溢价阻尼：溢价 ${premTxt}。</li>
          <li><b>修正增量</b>：adjDelta = nqDelta × β × 量比系数 × 高溢价阻尼 = ${fPct(nqDelta)} × ${fPlain(c.beta, 2)} × ${fPlain(c.volWeight, 2)} × ${fPlain(c.premWeight, 2)} = ${fPct(c.adjDelta)}。</li>
          <li><b>修正后基准</b>：baseLow = ${fPct(c.closeLowPct)} + (${fPct(c.adjDelta)}) = ${fPct(c.baseLowPct)}；baseHigh = ${fPct(c.closeHighPct)} + (${fPct(c.adjDelta)}) = ${fPct(c.baseHighPct)}。</li>
          <li><b>实价进度锚定</b>：采集时刻 ${esc(bjtClock(e.capturedAt))} 对应 progress = ${fPlain(p, 4)}，场内实价 ${fPct(spot)} → ${anchorLine}。</li>
          <li><b>预判中值</b>：((${fPct(out.liveLowPct)}) + (${fPct(out.liveHighPct)})) / 2 = <b>${fPct(out.adjLivePct)}</b>。</li>
        </ol>
      </div>`;
    })();

    const v2CalcHtml = (() => {
      if (!v2Ex) return '';
      const { r, e, ec, c, out } = v2Ex;
      const qqq = ec.qqq1dPct;
      const fused = ec.fusedDeltaPct;
      const beta = c.beta;
      const prem = c.premiumPct;
      const z = c.premiumZ60;
      const vr = c.volRatio;
      const spot = out.etfChgPct;
      const mid = out.adjLivePct;
      const p = c.itemProgress;
      const w = c.spotWeight;
      const rawElapsed = ec.sessionProgress != null ? ec.sessionProgress * 240 : null;
      const haltMin = (c.resumedFromHalt && Number.isFinite(c.haltMinutesToday) && c.haltMinutesToday >= 25)
        ? Math.min(120, Math.max(0, c.haltMinutesToday)) : 0;
      const progressLine = haltMin > 0
        ? `进度 ${fPlain(ec.sessionProgress, 2)} → 已走 ${fPlain(rawElapsed, 0)} 分钟；早盘临停 ${haltMin} 分钟 → itemProgress = (${fPlain(rawElapsed, 0)} − ${haltMin}) / (240 − ${haltMin}) = ${fPlain(p, 4)}`
        : `已走进度 itemProgress = progress = ${fPlain(p, 4)}`;
      const baseTerm = (Number.isFinite(beta) && Number.isFinite(qqq) && Number.isFinite(fused))
        ? `；基础项 β × QQQ = ${fPlain(beta, 2)} × (${fPct(qqq)}) = ${fPct(beta * qqq)}，双擎项 β × 融合增量 = ${fPlain(beta, 2)} × (${fPct(fused)}) = ${fPct(beta * fused)}`
        : '';
      const fcItem = (fcV2.items || []).find((x) => x && x.code === code) || (fcV2.items || [])[0] || null;
      const curVolEntry = fcItem && fcItem.factorBreakdown && Array.isArray(fcItem.factorBreakdown.open)
        ? fcItem.factorBreakdown.open.find((x) => x && x.id === 'volume_turnover_regime')
        : null;
      const curVolFallback = curVolEntry ? {
        available: curVolEntry.available !== false,
        status: curVolEntry.status || null,
        layer: 'A',
        reason: curVolEntry.reason || '',
        signalPct: curVolEntry.signalPct ?? null,
        weightBase: curVolEntry.weightBase ?? null,
        weightEff: curVolEntry.weightEff ?? null,
        contributionPct: curVolEntry.contributionPct ?? null,
        meta: curVolEntry.meta || null,
      } : null;
      const volFromCurrent = !c.volume && curVolFallback;
      const vol = c.volume || curVolFallback;
      const vm = vol && vol.meta ? vol.meta : null;
      const volSourceTxt = volFromCurrent
        ? `当前 /api/etf 开盘因子拆解（${esc(code)}，历史快照未含量价入参时的只读回退）：`
        : '';
      let volLine;
      if (vol && vol.available && vm) {
        if (vm.layer === 'A') {
          const quadTxt = vm.quad === 'shrink_up' ? '缩量上涨'
            : vm.quad === 'scale_up' ? '放量大涨'
              : vm.quad === 'scale_down' ? '放量大跌'
                : vm.quad === 'shrink_down' ? '缩量下跌' : '量价平稳';
          volLine = `volume_turnover_regime（Layer A 昨日量价）：昨额 ${fPlain(vm.amtPrev, 2)} 亿 / 5 日均 ${fPlain(vm.ma5, 2)} / 10 日 ${fPlain(vm.ma10, 2)} / 20 日 ${fPlain(vm.ma20, 2)} → r20 = ${fPlain(vm.r20, 2)}x，${quadTxt} s_quad = ${fNum(vm.sQuad, 2)}pp${vm.sCrowd ? `，天量拥挤 ${fNum(vm.sCrowd, 2)}pp` : ''}，MA5/MA20 = ${fPlain(vm.trend5v20, 2)} → s_trend = ${fNum(vm.sTrend, 2)}pp；合成信号 ${fPct(vol.signalPct)} × 有效权重 ${fPlain(vol.weightEff, 2)} = <b>${fNum(vol.contributionPct, 4)}pp</b>。`;
        } else {
          const pctTxt = vm.paceProgress != null ? (vm.paceProgress * 100).toFixed(1) + '%' : '—';
          const branchTxt = vm.branch === 'expand_breakout' ? '未触天花板放量真突破'
            : vm.branch === 'distribute_at_ceiling' ? '触天花板放量派发预警'
              : vm.branch === 'panic_absorption' ? '急跌放量承接'
                : vm.branch === 'shrink_up_fade' ? '缩量虚涨负修'
                  : vm.branch === 'shrink_down_support' ? '缩量微跌托底' : '量价均衡';
          volLine = `volume_turnover_regime（Layer B 盘中 U 型拟合）：当前成交额 ${fPlain(vm.turnoverYi, 2)} 亿，pace 进度 ${pctTxt}（${vm.paceMode === 'resumed_180' ? '复牌 180 分钟' : '常规 240 分钟'}）→ 预计全天 ${fPlain(vm.estFullDayYi, 2)} 亿，同进度均额 ${fPlain(vm.expectedAmtNowYi, 2)} 亿，paceRatio = ${fPlain(vm.paceRatio, 2)}x${vm.burst15m != null ? `，burst15m = ${fPlain(vm.burst15m, 2)}x` : ''}（${branchTxt}，${vm.touchedCeiling ? '已触溢价天花板' : '未触天花板'}）；原始 ${fNum(vm.rawLivePp, 2)}pp → 时间收敛 ×${fPlain(vm.timeDecay, 2)} = 信号 ${fPct(vol.signalPct)} × 权重 ${fPlain(vol.weightEff, 2)} = <b>${fNum(vol.contributionPct, 4)}pp</b>。`;
        }
      } else if (vol) {
        volLine = `volume_turnover_regime：${esc(vol.reason || '不可用')}（状态 ${esc(vol.status || 'unavailable')}，贡献 0）。`;
      } else {
        volLine = 'volume_turnover_regime：该时点快照未记录量价因子输入（旧快照），贡献见实时拆解面板。';
      }
      let target = null;
      if (spot != null && mid != null && w != null && Number.isFinite(w) && w > 0 && w < 1) {
        target = (mid - w * spot) / (1 - w);
      }
      const targetR = target == null ? null : Math.round(target * 100) / 100;
      const checkMid = (targetR != null && spot != null && w != null) ? (1 - w) * targetR + w * spot : null;
      const anchorLine = targetR != null
        ? `以快照结果反推锚前因子合成目标 T ≈ ${fPct(targetR)}：liveMid = (1 − ${fPlain(w, 4)}) × (${fPct(targetR)}) + ${fPlain(w, 4)} × (${fPct(spot)}) = ${fPct(checkMid)} ≈ ${fPct(mid)}。`
        : `liveMid = 快照值 ${fPct(mid)}。`;
      const lo = out.liveLowPct;
      const hi = out.liveHighPct;
      const half = (lo != null && hi != null) ? Math.abs(hi - lo) / 2 : null;
      return `<div class="sfc-algo-calc-card">
        <div class="sfc-algo-card-head"><span class="sfc-algo-ver sfc-algo-v2">V2</span><b>代入示例 · ${esc(r.label)} 快照（采集 ${esc(bjtClock(e.capturedAt))}）</b><span class="sfc-algo-calc-sub">${esc(pname)}</span></div>
        <ol class="sfc-algo-steps">
          <li><b>双擎与因子输入</b>：隔夜 QQQ ${fPct(qqq)}；双擎融合增量 fusedDeltaPct = ${fPct(fused)}（QQQ 夜盘 + NQ00Y 融合）；β = ${fPlain(beta, 2)}；溢价 ${fPlain(prem, 2)}%（Z60 ${fNum(z, 2)}）；量比 ${fPlain(vr, 2)}；ETF 实价 ${fPct(spot)}。</li>
          <li><b>因子合计口径</b>：当前 11 个可加因子各自「贡献 = 信号 × 有效权重（状态权重 × 置信度）」后求和，再由现价锚按权重向实价收敛（微观结构组与 volume_flow 组各自贡献封顶）${baseTerm}。</li>
          <li><b>量价因子代入</b>：${volSourceTxt}${volLine}</li>
          <li><b>停牌后的有效进度</b>：${progressLine}。</li>
          <li><b>现价锚权重</b>：w = itemProgress^0.85 = ${fPlain(p, 4)}^0.85 = ${fPlain(w, 4)}。</li>
          <li><b>现价锚定</b>：${anchorLine}</li>
          <li><b>动态区间</b>：半宽随 √(1 − itemProgress) 收缩，快照区间 [${fPct(lo)}, ${fPct(hi)}]，半宽 = (high − low) / 2 = ${half == null ? '—' : fPlain(half, 3) + 'pp'}。</li>
        </ol>
      </div>`;
    })();

    const calcHtml = (v1CalcHtml || v2CalcHtml)
      ? `<div class="sfc-algo-calc">
          <div class="sfc-algo-ex-head">
            <b>计算说明 · ${esc(dateCls)} ${esc(tradeDate || '—')} 实测数据逐步代入</b>
            <span>全部入参取自对应时点冻结快照（QQQ 隔夜、双擎增量、β、溢价、量比、停牌时长、交易进度、实价与输出区间）；公式常量与上方算法步骤一致，结果与下方结果表逐项对应。</span>
          </div>
          <div class="sfc-algo-calc-grid">${v1CalcHtml}${v2CalcHtml}</div>
        </div>`
      : '';
    container.innerHTML = `
      <div class="sfc-algo-head">
        <h3>V1 / V2 实时预判算法说明</h3>
        <span>只读展示 · 不改变预判计算</span>
      </div>
      <p class="sfc-algo-lead">V1 是「隔夜 QQQ 基准 + NQ=F 增量修正 + 场内实价进度锚定」的单擎模型；V2 是「QQQ 夜盘 / NQ00Y 双擎融合 + 溢价走廊与杀溢价回归」的多因子模型。下方以 <code>/api/etf</code> 最近一次采集的整点实时预判快照做逐时点实例。</p>
      <div class="sfc-algo-grid">
        <div class="sfc-algo-card">
          <div class="sfc-algo-card-head"><span class="sfc-algo-ver sfc-algo-v1">V1</span><b>单擎 · NQ=F 增量修正</b></div>
          <ol class="sfc-algo-steps">
            <li><b>基准区间</b>：隔夜 QQQ 涨跌 q1 × Beta（159509 = 1.2，其余 = 1.0）得 rawEst，叠加前日超跌修复与高溢价 / 暂停申购弹性，生成开盘与收盘基准区间。</li>
            <li><b>实时修正</b>：<code>nqDelta = NQ=F 涨跌 − 隔夜 QQQ</code>，<code>adjDelta = nqDelta × Beta × 量比系数 × 高溢价阻尼</code>；量比 ≥ 1.2 取 1.0、< 0.85 取 0.65、其余 0.85；溢价 ≥ 15% 时上行 0.75×、下行 1.2×。</li>
            <li><b>实价进度锚定</b>：盘中按已走交易进度加权 <code>progress × ETF 实价 + (1 − progress) × 修正区间</code>，越接近收盘越以实价为准；15:00 保留收盘前最后一条盘中预判，不把实际收盘当预判；期货缺失时 nqDelta 退化为 0，转为实价驱动。</li>
          </ol>
        </div>
        <div class="sfc-algo-card">
          <div class="sfc-algo-card-head"><span class="sfc-algo-ver sfc-algo-v2">V2</span><b>溢价走廊专版 · 双擎融合</b></div>
          <ol class="sfc-algo-steps">
            <li><b>双擎融合</b>：QQQ 夜盘涨跌（qqq_regular）与 NQ00Y 当月连续增量（overseas_dual_ext）按新鲜度（滞后越短权重越高，超 2 小时归零）与流动性加权取融合增量 fusedDeltaPct；尖刺差 &gt; 0.8% 且低量时裁剪，逆势小增量噪声 × 0.55、强隔夜同向低量 × 0.60；全口径驱动 <code>D_pre = r_QQQ,reg + Δext,damped + 0.85·r_FX</code>，基准传导 <code>r_base = β_eff·D_pre</code>。</li>
            <li><b>溢价走廊因子</b>：高溢价钝化 Beta high_premium_beta（国泰/华夏警示线 18%/16%、纳指科技 35%，上涨/下跌切换非对称有效 β 0.72/0.62 等，纠正「涨不动、跌抗跌」）；溢价走廊回归 premium_corridor_reversion（硬天花板国泰 20%→18%、华夏 18%→15.8%、纳指科技 38%→35.5%，下跌日 <code>D_pre &lt; -0.5%</code> 杀溢价 ×0.35 防重复看空；警示区温和压制、健康扩张区与底部修复区温和正贡献）；国泰-华夏价差 peer_spread_100_300（中枢 2.45pp、区间 [1.50, 3.50]，&lt;1.5pp 偏多国泰/偏空华夏，&gt;3.5pp 反向，纳指科技置 0）。旧 premium_structure_ou / premium_history_regime 默认关闭避免双计。</li>
            <li><b>量价成交额因子</b>：volume_turnover_regime（独立分组 volume_flow，baseWeight 0.55，场景权重 open/close/live = 0.55/0.50/0.60，clip [-0.80,+0.75]，minHistoryDays=21）—— Layer A 昨日量价四象限（截断 T-1：<code>r20 = 昨额 / MA20</code>；缩量上涨 <code>ret&gt;+0.5% &amp;&amp; r20&lt;0.85</code> → <code>-clip(0.35+0.50×(0.85-r20),0.25,0.60)</code>；放量大涨 <code>ret&gt;+0.5% &amp;&amp; r20≥1.25</code> → <code>-clip(0.18+0.28×(r20-1.25),0.15,0.45)</code>；放量大跌 <code>ret&lt;-0.5% &amp;&amp; r20≥1.25</code> → <code>+clip(0.25+0.35×(r20-1.25),0.20,0.65)</code>；缩量下跌 <code>ret&lt;-0.5% &amp;&amp; r20&lt;0.85</code> → <code>+clip(0.22+0.40×(0.85-r20),0.18,0.55)</code>；天量拥挤 <code>r20≥1.80 &amp;&amp; ret≥-0.5%</code> 追加 <code>-0.30×min(1,(r20-1.80)/0.70+0.50)</code>；量能趋势 <code>s_trend = clip(0.25×(MA5/MA20-1),-0.18,0.22)</code>；合成 <code>s_daily = clip(s_quad+s_crowd+s_trend,-0.80,+0.75)</code>）；Layer B 盘中 U 型成交进度拟合（常规 240 分钟节点 0/0.22/0.55/0.80/1.00；早盘 10:30 临停复牌 180 分钟节点 0/0.32/0.48/0.78/1.00；<code>estFullDay = 成交额/max(0.05,F)</code>，<code>refAmt = 0.25·MA5+0.25·MA10+0.50·MA20</code>，<code>paceRatio = estFullDay/refAmt</code>，<code>burst15m = ΔAmt15m/max(0.01,refAmt·ΔF)</code>；放量 <code>paceRatio≥1.25 或 burst15m≥1.60</code> 时未触溢价天花板上涨正确认 <code>+clip(0.25×(paceRatio-1),0.10,0.45)</code> / 触天花板上涨派发负修 <code>-clip(0.28×(paceRatio-1),0.12,0.50)</code> / 急跌承接 <code>+clip(0.22×(paceRatio-1),0.08,0.40)</code>；缩量 <code>paceRatio&lt;0.72</code> 时虚涨负修 <code>-clip(0.40×(0.72-paceRatio)+0.10,0.10,0.40)</code> / 微跌托底 <code>+clip(0.30×(0.72-paceRatio)+0.08,0.08,0.30)</code>；<code>signal = clip(s_live,-0.65,+0.60)×sqrt(max(0.15,1-itemProgress))</code>；停牌、临停、非盘中、刚开盘 pace&lt;5%、零成交严格归零）；volume_flow 组 contribution 封顶 open [-0.60,0.55] / close [-0.55,0.55] / live [-0.50,0.50]。</li>
            <li><b>其余因子与约束</b>：基础 QQQ + 海外双擎 + 汇率 fx_usdcny（×β）+ 超跌修复 oversold_rebound + 161130 均价锚 lof_161130_anchor（自身 20 日均额流动性置信度，常规权重 0.34、核心早盘临停 0.45）+ 盘中海外漂移 + 盘口微倾 + 现价锚；IOPV 缺失时严格回退静态 navPremiumPct / closeIopvPremHist 末值，严禁读取 dynamicPremiumPct；微观结构组与 volume_flow 组 contribution 封顶；每项 <code>贡献 = 信号 × 有效权重(regime × 置信度)</code>，各场景合计与中值闭合。</li>
            <li><b>动态区间与锁定</b>：半宽由 20 日波动率 σ 与三标的分歧度计算，随交易进度 × √(1 − progress) 收敛；停牌锁定停牌价、09:30–10:34 临停待复牌正常预判、10:35+ 真停牌锁定；实时溢价触及天花板时输出「触 XX% 天花板·防杀溢价」警示胶囊；完整因子贡献见上方 ② 面板内「因子贡献拆解」。</li>
          </ol>
        </div>
      </div>
      ${calcHtml}
      ${exampleHtml}
      <p class="sfc-algo-take">${takeParts.join('；')}。</p>`;

    container.hidden = false;
  }

  window.SiteForecast = { render, mountTheme, themePrefix, renderAlgoDoc };
  if (document.documentElement.dataset.pack) mountTheme();
})();
