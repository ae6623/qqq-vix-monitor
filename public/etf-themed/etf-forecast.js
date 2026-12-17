// 五风格主题页统一实时预判模块：从 /api/etf 读取 forecast / review / etfs，
// 渲染「开盘/收盘/实时预判矩阵 + 10:00–15:00 实时预判历史折线图 + 每日复盘条」。
// 逻辑与旧版 public/etf.js 的 renderForecast/buildLiveHistoryChart 保持一致，类名以 efc- 隔离。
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
  const HIST_COLORS = { '513100': '#38bdf8', '513300': '#a78bfa', '159509': '#f5b942' };
  const HIST_PALETTE = ['#38bdf8', '#a78bfa', '#f5b942', '#f87171', '#34d399'];

  function histMidOf(it) {
    if (!it) return null;
    if (Number.isFinite(it.adjLivePct)) return it.adjLivePct;
    if (Number.isFinite(it.liveLowPct) && Number.isFinite(it.liveHighPct)) return (it.liveLowPct + it.liveHighPct) / 2;
    return null;
  }

  function histRangeOf(it) {
    if (!it) return '—';
    const lo = it.liveLowPct;
    const hi = it.liveHighPct;
    if (lo == null && hi == null) return '—';
    if (lo != null && hi != null) return Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`;
    return fmtS(lo != null ? lo : hi);
  }

  function buildLiveHistoryChart(ascHours, byHour, order, histRange, containerW, closeByCode, prevCloseByCode) {
    if (!ascHours.length || !order.length) return { html: '', bind: null };
    // 宽度必须跟随容器实际宽度，不能设上限：viewBox 变窄而 SVG 被 CSS 拉到 100% 会等比放大高度
    const W = Math.max(300, Math.round((containerW || 760) - 24));
    const compact = W < 560;
    const H = compact ? 230 : 310;
    const mL = 46;
    const mR = compact ? 14 : 150;
    const mT = 16;
    const mB = 30;
    const plotW = W - mL - mR;
    const plotH = H - mT - mB;
    const r3 = (v) => Math.round(v * 1000) / 1000;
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
      return `<tspan class="efc-chart-pct ${toneCls(v) || 'flat'}">（${esc(txt)}）</tspan>`;
    };
    const hasClose = order.some((it) => closeOf(it.code) != null);
    const slots = hasClose ? ascHours.concat(['收盘']) : ascHours;
    const xOfIdx = (idx) => (slots.length === 1 ? mL + plotW / 2 : mL + (plotW * idx) / (slots.length - 1));
    const rawSeries = order.map((it, idx) => {
      const color = HIST_COLORS[it.code] || HIST_PALETTE[idx % HIST_PALETTE.length];
      const pts = [];
      ascHours.forEach((hh, idxH) => {
        const x = byHour.get(hh);
        if (!x) return;
        const v = (x.items || []).find((row) => row.code === it.code);
        const mid = histMidOf(v);
        if (mid == null) return;
        pts.push({ hh, mid, price: priceOf(it.code, mid), range: histRange(v), x: xOfIdx(idxH) });
      });
      const close = closeOf(it.code);
      return { it, color, pts, close, closePrice: close != null ? priceOf(it.code, close) : null };
    });
    const allVals = rawSeries.flatMap((s) => s.pts.map((p) => p.mid));
    for (const s of rawSeries) if (s.close != null) allVals.push(s.close);
    if (!allVals.length) return { html: '', bind: null };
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
      return `<line class="efc-chart-grid" x1="${mL}" y1="${y}" x2="${W - mR}" y2="${y}"/>`
        + `<text class="efc-chart-ytick" x="${mL - 5}" y="${(Number(y) + 3.2).toFixed(1)}" text-anchor="end">${esc(fmtS(v))}</text>`;
    }).join('');
    const zeroSvg = lo < 0 && hi > 0
      ? `<line class="efc-chart-zero" x1="${mL}" y1="${yOf(0).toFixed(1)}" x2="${W - mR}" y2="${yOf(0).toFixed(1)}"/>`
      : '';
    const xTicksSvg = slots.map((slot, idx) => {
      const x = xOfIdx(idx).toFixed(1);
      const isClose = slot === '收盘';
      return `<line class="efc-chart-vgrid" x1="${x}" y1="${mT}" x2="${x}" y2="${mT + plotH}"/>`
        + `<text class="efc-chart-xtick${isClose ? ' efc-chart-xtick-close' : ''}" x="${x}" y="${H - 8}" text-anchor="middle">${esc(isClose ? '收盘' : `${slot}:00`)}</text>`;
    }).join('');
    const closeLabelY = new Map();
    {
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
    const closeSvg = rawSeries.map((s) => {
      if (s.close == null) return '';
      const y = yOf(s.close);
      const cx = xOfIdx(slots.length - 1);
      const lastPt = s.pts.length ? s.pts[s.pts.length - 1] : null;
      const line = lastPt
        ? `<line class="efc-chart-close-line" x1="${lastPt.x.toFixed(1)}" y1="${yOf(lastPt.mid).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${s.color}" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`
        : '';
      const labelPos = closeLabelY.get(s.it.code);
      const label = !compact && labelPos && s.closePrice != null
        ? `<text class="efc-chart-close-label" x="${labelPos.x.toFixed(1)}" y="${labelPos.y.toFixed(1)}" text-anchor="start" fill="${s.color}">${esc(fmtP(s.closePrice))}${pctLabel(s.close)} ${esc(s.it.shortName)}</text>`
        : '';
      const marker = `<path class="efc-chart-close-dot" d="M ${cx.toFixed(1)} ${(y - 4.6).toFixed(1)} L ${(cx + 4.6).toFixed(1)} ${y.toFixed(1)} L ${cx.toFixed(1)} ${(y + 4.6).toFixed(1)} L ${(cx - 4.6).toFixed(1)} ${y.toFixed(1)} Z" fill="${s.color}" stroke="var(--efc-dot-stroke)" stroke-width="1.3"><title>${esc(`${s.it.shortName} 实际收盘 ${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</title></path>`;
      return `<g class="efc-chart-close-series" data-code="${esc(s.it.code)}">${line}${marker}${label}</g>`;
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
      const coords = s.pts.map((p) => ({ ...p, y: yOf(p.mid) }));
      const line = coords.length >= 2
        ? `<polyline class="efc-chart-line" points="${coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
        : '';
      const dots = coords.map((p) => {
        const errPp = s.close != null ? s.close - p.mid : null;
        const errPx = s.close != null && s.closePrice != null && p.price != null ? r3(s.closePrice - p.price) : null;
        const errTxt = errPp == null && errPx == null
          ? ''
          : ` · 误差 ${errPx != null ? `${errPx >= 0 ? '+' : ''}${fmtP(errPx)} ` : ''}(${errPp != null ? `${errPp >= 0 ? '+' : ''}${errPp.toFixed(2)}pp` : '—'})`;
        return `<circle class="efc-chart-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${s.color}" stroke="var(--efc-dot-stroke)" stroke-width="1.4"><title>${esc(`${p.hh}:00 ${s.it.shortName} 预测 ${fmtPx(p.price)}${fmtS(p.mid)}（${p.range}）${errTxt}`)}</title></circle>`;
      }).join('');
      const firstHour = ascHours[0];
      const labels = coords.map((p) => {
        if (compact || p.price == null) return '';
        const ly = pointLabelY.get(`${s.it.code}|${p.hh}`);
        if (ly == null) return '';
        const atEdge = p.hh === firstHour;
        const lx = atEdge ? p.x + 3 : p.x;
        const anchor = atEdge ? 'start' : 'middle';
        return `<text class="efc-chart-pt-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="${s.color}">${esc(fmtP(p.price))}${pctLabel(p.mid)}</text>`;
      }).join('');
      return `<g class="efc-chart-series" data-code="${esc(s.it.code)}">${line}${dots}${labels}</g>`;
    }).join('');
    const legend = rawSeries.map((s) => {
      const latest = s.pts.length ? s.pts[s.pts.length - 1] : null;
      const hasCloseVal = s.close != null;
      const closeCls = hasCloseVal && s.close >= 0 ? 'up' : 'down';
      const off = hasCloseVal && latest ? s.close - latest.mid : null;
      const offPrice = hasCloseVal && latest && s.closePrice != null && latest.price != null ? r3(s.closePrice - latest.price) : null;
      const offCls = off == null ? '' : off >= 0 ? 'efc-err-up' : 'efc-err-down';
      const offTxt = off == null ? '' : `误差 ${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtP(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)`;
      return `<span class="efc-legend-item"><i style="background:${s.color}"></i><span class="efc-legend-name">${esc(s.it.shortName)}</span>`
        + (latest
          ? `<b class="${toneCls(latest.mid)}">预测 ${esc(`${fmtPx(latest.price)}${fmtS(latest.mid)}`)}</b><em>${esc(latest.hh)}:00</em>`
          : '<em>暂无预测</em>')
        + (hasCloseVal
          ? `<span class="efc-legend-close ${closeCls}">收盘 ${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</span>`
            + (offTxt ? `<em class="${offCls}">${esc(offTxt)}</em>` : '')
          : '')
        + '</span>';
    }).join('');
    const keyHtml = `<div class="efc-key">`
      + '<span><i class="solid"></i>实线 = 预测价</span>'
      + '<span><i class="dash"></i>虚线 = 最后一段（最新预测 → 实际收盘价）</span>'
      + '<span>误差 <b style="color:var(--efc-err-up)">+ 橙</b> / <b style="color:var(--efc-err-down)">− 蓝</b></span>'
      + '<span>线色区分 ETF · 价格旁括号为涨跌幅（红涨绿跌） · 悬停查看预测 / 收盘 / 误差</span></div>';
    const note = hasClose
      ? '实线/圆点 = 每小时实时预判中枢（预测价）；最后一小段虚线与菱形 = 当日实际收盘价（从最新预测点连到收盘）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；涨跌数值红涨绿跌，误差 = 收盘 − 预测（价差与 pp，正值橙 / 负值蓝）；横轴按 10:00 → 15:00 正序，缺失小时不补点。'
      : '实线/圆点 = 实时预判中枢（预测价）；价格 = 前收盘 ×（1 + 涨跌幅），预测涨跌取区间低点与高点均值；横轴按 10:00 → 15:00 正序，缺失小时不补点，折线仅连接已采集时点。';
    const tipForIndex = (i) => {
      const slot = slots[i] || '';
      const isClose = slot === '收盘';
      const hourItem = isClose ? null : byHour.get(slot);
      const title = isClose ? '收盘 · 各 ETF 实际收盘与误差' : `${slot}:00${hourItem ? ' · 实时预判中枢 vs 收盘' : ' · 未采集'}`;
      const rows = rawSeries.map((s) => {
        if (isClose) {
          if (s.close == null) return '';
          const latest = s.pts.length ? s.pts[s.pts.length - 1] : null;
          const off = latest ? s.close - latest.mid : null;
          const offPrice = latest && s.closePrice != null && latest.price != null ? r3(s.closePrice - latest.price) : null;
          const offHtml = off != null ? ` · 误差 <b class="${off >= 0 ? 'efc-err-up' : 'efc-err-down'}">${esc(`${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtP(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)`)}</b>` : '';
          return `<div class="efc-tip-row"><i class="efc-tip-dot" style="background:${s.color}"></i><span class="efc-tip-name">${esc(s.it.shortName)}</span><span class="efc-tip-body">收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</b>${offHtml}</span></div>`;
        }
        const pt = s.pts.find((p) => p.hh === slot);
        const predHtml = pt ? `预测 <b class="${toneCls(pt.mid)}">${esc(`${fmtPx(pt.price)}${fmtS(pt.mid)}`)}</b>` : '<span class="efc-tip-missing">未采集</span>';
        const closeHtml = s.close != null ? ` · 收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${esc(`${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</b>` : '';
        let errHtml = '';
        if (pt && s.close != null) {
          const ePp = s.close - pt.mid;
          const ePx = s.closePrice != null && pt.price != null ? r3(s.closePrice - pt.price) : null;
          const eCls = ePp >= 0 ? 'efc-err-up' : 'efc-err-down';
          const eTxt = ePx != null
            ? `${ePx >= 0 ? '+' : ''}${fmtP(ePx)} (${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`
            : `(${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`;
          errHtml = ` · 误差 <b class="${eCls}">${esc(eTxt)}</b>`;
        }
        return `<div class="efc-tip-row"><i class="efc-tip-dot" style="background:${s.color}"></i><span class="efc-tip-name">${esc(s.it.shortName)}</span><span class="efc-tip-body">${predHtml}${closeHtml}${errHtml}</span></div>`;
      }).join('');
      return `<div class="efc-tip-title">${esc(title)}</div>${rows}`;
    };
    const xs = slots.map((_, idx) => xOfIdx(idx));
    const bind = (root) => {
      const box = root && root.querySelector('.efc-chart-box');
      if (!box) return;
      const svg = box.querySelector('.efc-chart-svg');
      const guide = box.querySelector('.efc-chart-guide');
      const tip = box.querySelector('.efc-tip');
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
        tip.innerHTML = tipForIndex(idx);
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
      window.addEventListener('resize', () => { if (rect) updateRect(); }, { passive: true });
    };
    const html = `
      <div class="efc-chart">
        <div class="efc-legend">${legend}</div>
        ${keyHtml}
        <div class="efc-chart-box">
          <svg class="efc-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="实时预判预测价与实际收盘价折线图，实线为预测价、虚线为实际收盘价，10:00 至 15:00 正序">
            ${gridSvg}${zeroSvg}${xTicksSvg}${closeSvg}${seriesSvg}
            <line class="efc-chart-guide" x1="0" y1="${mT}" x2="0" y2="${mT + plotH}" opacity="0"/>
            <rect class="efc-chart-hit" x="${mL - 8}" y="${mT}" width="${plotW + 16}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
          </svg>
          <div class="efc-tip"></div>
        </div>
        <div class="efc-note">${esc(note)}</div>
      </div>`;
    return { html, bind };
  }

  function buildMatrixHtml(fc) {
    const rangeTxt = (lo, hi) => (lo != null && hi != null
      ? (Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`)
      : fmtS(lo));
    const deltaTxt = (v, label) => (v != null
      ? `<em class="efc-delta ${toneCls(v)}">${esc(label)} ${esc(fmtS(v))}</em>` : '');
    const mkRow = ({ tagCls, scene, basis, dir, dirCls, items, cell }) => `
      <div class="efc-row">
        <span class="efc-scene"><span class="efc-tag ${tagCls}">${esc(scene)}</span></span>
        <span class="efc-basis">${basis}</span>
        <span class="efc-dir ${dirCls}">${esc(dir || '--')}</span>
        ${items.map((it) => `<span class="efc-val" data-fund="${esc(it.shortName || '')}">${cell(it)}</span>`).join('')}
      </div>`;
    const head = `
      <div class="efc-row head">
        <span>场景</span><span>依据 / 触发</span><span>方向判断</span>
        ${(fc.items || []).map((it) => `<span>${esc(it.shortName || it.code)} <em>${esc(it.code || '')}</em></span>`).join('')}
      </div>`;
    const fcTradeDate = (fc.snapshot && fc.snapshot.tradeDate) || '';
    const qQqCls = toneCls(fc.qqq1dPct);
    const qqqBasis = `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}隔夜参考 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="efc-num ${qQqCls}">${esc(fmtS(fc.qqq1dPct))}</span>`;
    let rows = mkRow({
      tagCls: 'open',
      scene: '开盘预判',
      basis: qqqBasis,
      dir: fc.direction,
      dirCls: toneDirCls(fc.tone),
      items: fc.items || [],
      cell: (it) => `<span class="efc-num ${toneCls(it.adjEstPct)}">${esc(rangeTxt(it.estLowPct, it.estHighPct))}</span>`,
    });
    rows += mkRow({
      tagCls: 'close',
      scene: '收盘预判',
      basis: qqqBasis,
      dir: fc.closeDirection || '震荡',
      dirCls: 'warn',
      items: fc.items || [],
      cell: (it) => `<span class="efc-num ${toneCls(it.adjClosePct)}">${esc(rangeTxt(it.closeLowPct, it.closeHighPct))}</span>`
        + deltaTxt(it.adjClosePct != null && it.adjEstPct != null ? it.adjClosePct - it.adjEstPct : null, '较开盘'),
    });
    const live = fc.live;
    let liveDir = '--';
    let liveCls = 'sky';
    if (live && Array.isArray(live.items)) {
      const nqTxt = live.nqPrice != null ? `NQ=F $${live.nqPrice.toLocaleString('en-US')}` : 'NQ=F';
      const liveBasis = (live.nqPrice != null
        ? `${esc(nqTxt)} <span class="efc-num ${toneCls(live.nqChgPct)}">${esc(fmtS(live.nqChgPct))}</span>` + deltaTxt(live.nqDeltaPct, '较隔夜预期')
        : '<span class="efc-num">NQ=F 数据暂缺</span>')
        + (live.spotAvgChgPct != null
          ? ` · 场内${esc(live.phaseLabel || '实时')} <span class="efc-num ${toneCls(live.spotAvgChgPct)}">${esc(fmtS(live.spotAvgChgPct))}</span>`
          : '');
      liveDir = live.direction || '--';
      liveCls = toneDirCls(live.tone);
      rows += mkRow({
        tagCls: 'live',
        scene: '实时预判',
        basis: liveBasis,
        dir: liveDir,
        dirCls: liveCls,
        items: live.items,
        cell: (it) => `<span class="efc-num ${toneCls(it.adjLivePct)}">${esc(rangeTxt(it.liveLowPct, it.liveHighPct))}</span>`
          + (it.anchor === 'spot' && it.etfChgPct != null
            ? `<em class="efc-delta">现 ${esc(fmtS(it.etfChgPct))}</em>` : '')
          + deltaTxt(it.deltaVsClose, live.phase === 'post' ? '预判误差' : '较收盘'),
      });
    }
    return `<div class="efc-table-scroll"><div class="efc-table">${head}${rows}</div></div>`;
  }

  function buildReviewHtml(rv) {
    if (!rv || !Array.isArray(rv.items) || !rv.items.length) return '';
    const allDir = rv.totalCount > 0 && rv.hitCount === rv.totalCount;
    const rtSum = rv.realtime || {};
    const rtOk = rtSum.available && rtSum.dirTotalCount > 0 && rtSum.dirHitCount === rtSum.dirTotalCount;
    const stateTag = (text, ok) => `<span class="efc-rv-state ${ok === true ? 'ok' : ok === false ? 'miss' : 'na'}">${esc(text)}</span>`;
    const fmtTime = (at) => {
      if (!at) return '';
      const dt = new Date(at);
      if (Number.isNaN(dt.getTime())) return '';
      return dt.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' });
    };
    const kpis = [];
    kpis.push(`<span class="efc-rv-kpi"><i>开盘预判</i><b class="${allDir ? 'ok' : 'warn'}">${rv.hitCount}/${rv.totalCount}</b></span>`);
    if (rv.rangeTotalCount > 0) {
      kpis.push(`<span class="efc-rv-kpi"><i>盘前区间</i><b>${rv.rangeHitCount}/${rv.rangeTotalCount}</b></span>`);
    }
    if (rv.avgAbsErr != null) {
      kpis.push(`<span class="efc-rv-kpi"><i>开盘 MAE</i><b>${rv.avgAbsErr.toFixed(2)}pp</b></span>`);
    }
    if (rtSum.available) {
      kpis.push(`<span class="efc-rv-kpi"><i>实时方向</i><b class="${rtOk ? 'ok' : 'warn'}">${rtSum.dirHitCount}/${rtSum.dirTotalCount}</b></span>`);
      if (rtSum.rangeTotalCount > 0) {
        kpis.push(`<span class="efc-rv-kpi"><i>实时区间</i><b class="${rtSum.rangeHitCount === rtSum.rangeTotalCount ? 'ok' : 'warn'}">${rtSum.rangeHitCount}/${rtSum.rangeTotalCount}</b></span>`);
      }
      if (rtSum.avgAbsErr != null) {
        kpis.push(`<span class="efc-rv-kpi"><i>实时 MAE</i><b>${rtSum.avgAbsErr.toFixed(2)}pp</b></span>`);
      }
    }
    const cards = rv.items.map((x) => {
      const rt = x.realtime || null;
      const t = rt ? fmtTime(rt.capturedAt) : '';
      const closePriceTxt = x.actualClosePrice != null ? `¥${Number(x.actualClosePrice).toFixed(3)}` : '';
      const openPriceTxt = x.actualOpenPrice != null ? `¥${Number(x.actualOpenPrice).toFixed(3)}` : '';
      const rate = x.tot5 > 0 ? `${x.win5}/${x.tot5}` : '--';
      const hitTxt = x.hit === true ? '开盘命中' : x.hit === false ? '开盘偏离' : '开盘—';
      let liveHtml;
      if (rt) {
        const loHi = rt.predLowPct === rt.predHighPct ? fmtS(rt.predLowPct) : `${fmtS(rt.predLowPct)}~${fmtS(rt.predHighPct)}`;
        liveHtml = `<div class="efc-rv-live">
          <span class="efc-live-tag">实时预判</span>
          ${t ? `<span class="efc-rv-time">${esc(t)} 快照</span>` : ''}
          <span>区间 <b>${esc(loHi)}</b></span>
          ${stateTag(`方向${rt.dirHit === true ? '命中' : rt.dirHit === false ? '偏离' : '—'}`, rt.dirHit)}
          ${stateTag(`区间${rt.rangeHit === true ? '命中' : rt.rangeHit === false ? '偏离' : '—'}`, rt.rangeHit)}
          ${rt.absErr != null ? `<span class="efc-rv-err">误差 <b>${rt.absErr.toFixed(2)}pp</b></span>` : ''}
        </div>`;
      } else {
        liveHtml = `<div class="efc-rv-live"><span class="efc-live-tag">实时预判</span><span class="efc-rv-miss">盘中快照未捕获</span></div>`;
      }
      const extra = [];
      if (x.openAbsErr != null) extra.push(`开盘误差 ${x.openAbsErr.toFixed(2)}pp`);
      if (x.predLowPct != null && x.predHighPct != null) extra.push(`盘前区间 ${fmtS(x.predLowPct)}~${fmtS(x.predHighPct)}`);
      if (x.openPremPct != null && x.closePremPct != null) {
        extra.push(`溢价 ${x.openPremPct.toFixed(1)}%→${x.closePremPct.toFixed(1)}%（${fmtS(x.premIntradayChg)}）`);
      }
      return `<div class="efc-rv-card">
        <div class="efc-rv-card-head">
          <span class="efc-rv-name"><b>${esc(x.shortName || x.code || '')}</b><em>${esc(x.code || '')}</em></span>
          ${stateTag(hitTxt, x.hit)}
        </div>
        <div class="efc-rv-metrics">
          <div class="efc-rv-m"><span>预判方向</span><b>${esc(x.predDir || '--')}${x.predSource === 'legacy_rule' ? '<small>旧规则</small>' : ''}</b></div>
          <div class="efc-rv-m"><span>实盘开盘</span><b class="${toneCls(x.actualOpenPct)}">${esc(fmtS(x.actualOpenPct))}</b>${openPriceTxt ? `<small>${esc(openPriceTxt)}</small>` : ''}</div>
          <div class="efc-rv-m"><span>实际收盘</span><b class="${toneCls(x.actualClosePct)}">${esc(fmtS(x.actualClosePct))}</b>${closePriceTxt ? `<small>${esc(closePriceTxt)}</small>` : ''}</div>
          <div class="efc-rv-m"><span>近5日方向</span><b>${esc(rate)}</b></div>
        </div>
        ${liveHtml}
        ${extra.length ? `<div class="efc-rv-extra">${esc(extra.join(' · '))}</div>` : ''}
      </div>`;
    }).join('');
    return `
      <div class="efc-review">
        <div class="efc-rv-head">
          <div class="efc-rv-title">
            <span class="efc-tag live">每日复盘</span>
            <b class="efc-rv-date">${esc(rv.cnDate || '--')}</b>
            <span class="efc-rv-desc">依据前晚 ${esc(rv.usDate || '--')} QQQ <em class="${toneCls(rv.usChgPct)}">${esc(fmtS(rv.usChgPct))}</em> · 实时预判取收盘前最后盘中快照 vs 实收</span>
          </div>
          <div class="efc-rv-kpis">${kpis.join('')}</div>
        </div>
        <div class="efc-rv-grid">${cards}</div>
      </div>`;
  }

  // ===== 挂载位置（各风格主内容顶部附近） =====
  function findHost() {
    const pack = document.documentElement.dataset.pack;
    if (pack === 'v1') {
      const a = $('sec-verdict');
      if (a && a.parentElement) return { parent: a.parentElement, before: a };
    } else if (pack === 'v2') {
      const a = $('watchlistBlock');
      if (a && a.parentElement) return { parent: a.parentElement, before: a };
    } else if (pack === 'v3') {
      const a = $('matrix');
      if (a && a.parentElement) return { parent: a.parentElement, before: a };
    } else if (pack === 'v4') {
      const table = $('v4ForecastTable');
      const sec = table && table.closest ? table.closest('section') : null;
      if (sec && sec.parentElement) return { parent: sec.parentElement, before: sec };
    } else if (pack === 'v5') {
      const a = $('sec-verdict');
      if (a && a.parentElement) return { parent: a.parentElement, before: a };
    }
    const a = document.querySelector('main > section:nth-of-type(2)');
    if (a && a.parentElement) return { parent: a.parentElement, before: a };
    return null;
  }

  let root = $('etfForecastModule');
  if (!root) {
    root = document.createElement('section');
    root.id = 'etfForecastModule';
    root.className = 'efc-module';
    root.setAttribute('aria-label', '今日预判与申赎决策矩阵');
    const host = findHost();
    if (host) host.parent.insertBefore(root, host.before);
    else (document.querySelector('main') || document.body).appendChild(root);
  }
  root.innerHTML = '<div class="efc-loading">正在加载实时预判数据…</div>';

  let lastData = null;
  let lastSig = '';
  let lastWidth = root.clientWidth || 0;
  let resizeRaf = 0;

  function render(data, widthOverride) {
    lastData = data;
    window.__etfApiData = data;
    try { window.dispatchEvent(new CustomEvent('etf-api-data', { detail: data })); } catch (e) {}
    const fc = data && data.forecast;
    const rv = data && data.review;
    const etfs = Array.isArray(data && data.etfs) ? data.etfs : [];
    if (!fc || !Array.isArray(fc.items)) {
      root.innerHTML = '<div class="efc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
      return;
    }
    const width = widthOverride || root.clientWidth || 760;
    lastWidth = root.clientWidth || width;
    const metaTxt = `当前时段：${fc.windowLabel || '--'} · 美股 QQQ 最新收盘 $${fc.qqqLatest != null ? fc.qqqLatest.toFixed(2) : '--'}（每日 00:00 盘中映射 / 09:00 盘前定调）`;
    const headBadges = [];
    if (fc.direction) headBadges.push(`<span class="efc-head-badge">开盘 <b>${esc(fc.direction)}</b></span>`);
    if (fc.closeDirection) headBadges.push(`<span class="efc-head-badge">收盘 <b>${esc(fc.closeDirection)}</b></span>`);
    if (fc.live && fc.live.direction) headBadges.push(`<span class="efc-head-badge">实时 <b>${esc(fc.live.direction)}</b></span>`);
    const headerHtml = `
      <div class="efc-head">
        <div class="efc-title-wrap">
          <div class="efc-kicker">ETF FORECAST · LIVE</div>
          <h2 class="efc-title">今日预判与申赎决策矩阵</h2>
          <div class="efc-meta">${esc(metaTxt)}</div>
        </div>
        <div class="efc-head-badges">${headBadges.join('')}</div>
      </div>`;

    const matrixHtml = buildMatrixHtml(fc);

    // 实时预判历史
    const hist = fc.liveHistory || {};
    const ascHours = (Array.isArray(hist.hours) && hist.hours.length ? hist.hours : ['10', '11', '12', '13', '14', '15'])
      .slice()
      .sort((a, b) => Number(a) - Number(b))
      .filter((h) => h !== '09');
    const histItems = Array.isArray(hist.items) ? hist.items : [];
    const byHour = new Map(histItems.map((x) => [x.hour, x]));
    const order = (fc.items || []).map((x) => ({ code: x.code, shortName: x.shortName }));
    if (!order.length) {
      const first = histItems.find((x) => Array.isArray(x.items) && x.items.length);
      for (const it of (first && first.items) || []) order.push({ code: it.code, shortName: it.shortName });
    }
    let historyHtml = '';
    let bindChart = null;
    if (histItems.length) {
      const closeByCode = new Map();
      for (const it of (fc.live && Array.isArray(fc.live.items) ? fc.live.items : [])) {
        if (it && it.anchor === 'close' && Number.isFinite(it.etfChgPct)) closeByCode.set(it.code, it.etfChgPct);
      }
      const prevCloseByCode = new Map();
      const histTradeDate = hist.tradeDate || '';
      for (const e of etfs) {
        const rows = Array.isArray(e.hist) ? e.hist : [];
        let prev = null;
        for (const row of rows) {
          if (row && Number.isFinite(row.v) && (!histTradeDate || !row.d || row.d < histTradeDate)) prev = row.v;
        }
        if (prev == null && Number.isFinite(e.price) && Number.isFinite(e.chgPct)) prev = e.price / (1 + e.chgPct / 100);
        if (prev != null && Number.isFinite(prev)) prevCloseByCode.set(e.code, prev);
      }
      const chart = buildLiveHistoryChart(ascHours, byHour, order, histRangeOf, Math.max(300, width - 24), closeByCode, prevCloseByCode);
      if (chart.html) {
        bindChart = chart.bind;
        const countTxt = `已记录 ${histItems.length}/${ascHours.length}`;
        historyHtml = `
          <details class="efc-history" open>
            <summary>
              <span class="efc-arrow" aria-hidden="true"></span>
              <span class="efc-hist-title">实时预判历史</span>
              <span class="efc-hist-range">10点–15点</span>
              <span class="efc-hist-count">${esc(countTxt)} · <span class="efc-when-closed">点击展开</span><span class="efc-when-open">点击收起</span></span>
            </summary>
            ${chart.html}
          </details>`;
      }
    }

    const reviewHtml = buildReviewHtml(rv);
    root.innerHTML = headerHtml + matrixHtml + historyHtml + reviewHtml;
    if (bindChart) bindChart(root);
  }

  async function refreshEtfForecast(force) {
    try {
      const cache = window.EtfPackCache;
      const data = cache && typeof cache.fetchApi === 'function'
        ? await cache.fetchApi({ force: !!force })
        : await fetch('/api/etf', { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
      const sig = JSON.stringify([
        data.updatedAt,
        data.forecast,
        data.review,
        (data.etfs || []).map((e) => [e.code, e.price, e.chgPct, (e.hist || []).slice(-1)]),
      ]);
      if (!force && sig === lastSig) return;
      lastSig = sig;
      render(data);
    } catch (e) {
      if (!lastData) root.innerHTML = '<div class="efc-empty">实时预判数据暂不可用，请稍后刷新。</div>';
    }
  }
  window.refreshEtfForecast = refreshEtfForecast;

  refreshEtfForecast(false);
  window.setInterval(() => {
    if (document.visibilityState === 'visible') refreshEtfForecast(false);
  }, 60000);
  window.addEventListener('resize', () => {
    if (!lastData) return;
    cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(() => {
      const w = root.clientWidth || 0;
      if (w && Math.abs(w - lastWidth) > 40) render(lastData, w);
    });
  }, { passive: true });
})();
