'use strict';

(function () {
  const { $, esc, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

  // nav.js 会把页面口径说明追加到 main 末尾；质量提示需要固定在全页最下方
  const qualityBanner = $('etfQualityBanner');
  if (qualityBanner && qualityBanner.parentElement) qualityBanner.parentElement.appendChild(qualityBanner);

  let state = null;
  let compareMonths = 6;
  let premCodes = new Set(['513100', '513300', '159509']);
  let premMonths = 6;
  let flowCodes = new Set(['513100', '513300', '159509']);
  let flowMonths = 6;
  let activeCardCode = null;
  let klineMonths = 6;
  let activeSrCode = '513100';
  let showQqq = true;

  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(3));
  const fmtYi = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}亿`);
  const premCls = (p) => (p == null ? 'ok' : p >= 10 ? 'danger' : p >= 3 ? 'warn' : 'ok');
  const sgStateCls = (s) => (s === 'paused' ? 'pause' : s === 'limited' ? 'limit' : s === 'open' ? 'open' : 'neutral');
  const SG_STATE_LABEL = { open: '开放申购', limited: '限制大额', paused: '暂停申购', secondary_only: '仅场内交易', unknown: '未知' };
  const premVal = (e) => (e.premiumPct != null ? e.premiumPct : e.navPremiumPct);
  const premTxtOf = (e) => {
    if (e.premiumPct != null) return `溢价 ${e.premiumPct >= 0 ? '+' : ''}${e.premiumPct.toFixed(2)}%`;
    if (e.navPremiumPct != null) return `净值溢价 ${e.navPremiumPct >= 0 ? '+' : ''}${e.navPremiumPct.toFixed(2)}%（IOPV 缺失）`;
    return '溢价 —';
  };

  const HIST_COLORS = { '513100': '#38bdf8', '513300': '#a78bfa', '159509': '#f5b942' };
  const HIST_PALETTE = ['#38bdf8', '#a78bfa', '#f5b942', '#f87171', '#34d399'];

  function histMidOf(it) {
    if (!it) return null;
    if (Number.isFinite(it.adjLivePct)) return it.adjLivePct;
    if (Number.isFinite(it.liveLowPct) && Number.isFinite(it.liveHighPct)) return (it.liveLowPct + it.liveHighPct) / 2;
    return null;
  }

  function buildLiveHistoryChart(ascHours, byHour, order, histRange, fmtS, fmtPrice, containerW, closeByCode, prevCloseByCode) {
    if (!ascHours.length || !order.length) return { html: '', bind: null };
    // 宽度跟随容器实际宽度，viewBox 与容器同宽，避免宽屏下高度被等比放大
    const W = Math.max(300, Math.round((containerW || 760) - 24));
    const compact = W < 520;
    const H = compact ? 220 : 310;
    const mL = 46;
    const mR = compact ? 16 : 148;
    const mT = 16;
    const mB = 30;
    const plotW = W - mL - mR;
    const plotH = H - mT - mB;
    const closeOf = (code) => {
      const v = closeByCode ? closeByCode.get(code) : null;
      return Number.isFinite(v) ? v : null;
    };
    const r3 = (v) => Math.round(v * 1000) / 1000;
    const prevCloseOf = (code) => {
      const v = prevCloseByCode ? prevCloseByCode.get(code) : null;
      return Number.isFinite(v) && v > 0 ? v : null;
    };
    const priceOf = (code, pct) => {
      const base = prevCloseOf(code);
      if (base == null || !Number.isFinite(pct)) return null;
      return r3(base * (1 + pct / 100));
    };
    const fmtPx = (v) => (v == null || !Number.isFinite(v) ? '' : `${fmtPrice(v)} `);
    const pctLabel = (v) => {
      const num = Number(v);
      const txt = Number.isFinite(num) ? `${num >= 0 ? '+' : ''}${num.toFixed(2)}%` : '—';
      return `<tspan class="etf-chart-pct ${toneCls(v) || 'flat'}">（${esc(txt)}）</tspan>`;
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
      return `<line class="etf-chart-grid" x1="${mL}" y1="${y}" x2="${W - mR}" y2="${y}"/>`
        + `<text class="etf-chart-ytick" x="${mL - 5}" y="${(Number(y) + 3.2).toFixed(1)}" text-anchor="end">${esc(fmtS(v))}</text>`;
    }).join('');
    const zeroSvg = lo < 0 && hi > 0
      ? `<line class="etf-chart-zero" x1="${mL}" y1="${yOf(0).toFixed(1)}" x2="${W - mR}" y2="${yOf(0).toFixed(1)}"/>`
      : '';
    const xTicksSvg = slots.map((slot, idx) => {
      const x = xOfIdx(idx).toFixed(1);
      const isClose = slot === '收盘';
      return `<line class="etf-chart-vgrid" x1="${x}" y1="${mT}" x2="${x}" y2="${mT + plotH}"/>`
        + `<text class="etf-chart-xtick${isClose ? ' etf-chart-xtick-close' : ''}" x="${x}" y="${H - 8}" text-anchor="middle">${esc(isClose ? '收盘' : `${slot}:00`)}</text>`;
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
        ? `<line class="etf-chart-close-line" x1="${lastPt.x.toFixed(1)}" y1="${yOf(lastPt.mid).toFixed(1)}" x2="${cx.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${s.color}" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>`
        : '';
      const labelPos = closeLabelY.get(s.it.code);
      const label = !compact && labelPos && s.closePrice != null
        ? `<text class="etf-chart-close-label" x="${labelPos.x.toFixed(1)}" y="${labelPos.y.toFixed(1)}" text-anchor="start" fill="${s.color}">${esc(fmtPrice(s.closePrice))}${pctLabel(s.close)} ${esc(s.it.shortName)}</text>`
        : '';
      const marker = `<path class="etf-chart-close-dot" d="M ${cx.toFixed(1)} ${(y - 4.6).toFixed(1)} L ${(cx + 4.6).toFixed(1)} ${y.toFixed(1)} L ${cx.toFixed(1)} ${(y + 4.6).toFixed(1)} L ${(cx - 4.6).toFixed(1)} ${y.toFixed(1)} Z" fill="${s.color}" stroke="#0b1220" stroke-width="1.3"><title>${esc(`${s.it.shortName} 实际收盘 ${fmtPx(s.closePrice)}${fmtS(s.close)}`)}</title></path>`;
      return `<g class="etf-chart-close-series" data-code="${esc(s.it.code)}">${line}${marker}${label}</g>`;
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
        ? `<polyline class="etf-chart-line" points="${coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`
        : '';
      const dots = coords.map((p) => {
        const errPp = s.close != null ? s.close - p.mid : null;
        const errPx = s.close != null && s.closePrice != null && p.price != null ? r3(s.closePrice - p.price) : null;
        const errTxt = errPp == null && errPx == null
          ? ''
          : ` · 误差 ${errPx != null ? `${errPx >= 0 ? '+' : ''}${fmtPrice(errPx)} ` : ''}(${errPp != null ? `${errPp >= 0 ? '+' : ''}${errPp.toFixed(2)}pp` : '—'})`;
        return `<circle class="etf-chart-dot" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.4" fill="${s.color}" stroke="#0b1220" stroke-width="1.4"><title>${esc(`${p.hh}:00 ${s.it.shortName} 预测 ${fmtPx(p.price)}${fmtS(p.mid)}（${p.range}）${errTxt}`)}</title></circle>`;
      }).join('');
      const firstHour = ascHours[0];
      const labels = coords.map((p) => {
        if (compact || p.price == null) return '';
        const ly = pointLabelY.get(`${s.it.code}|${p.hh}`);
        if (ly == null) return '';
        const atEdge = p.hh === firstHour;
        const lx = atEdge ? p.x + 3 : p.x;
        const anchor = atEdge ? 'start' : 'middle';
        return `<text class="etf-chart-pt-label" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${anchor}" fill="${s.color}">${esc(fmtPrice(p.price))}${pctLabel(p.mid)}</text>`;
      }).join('');
      return `<g class="etf-chart-series" data-code="${esc(s.it.code)}">${line}${dots}${labels}</g>`;
    }).join('');
    const legend = rawSeries.map((s) => {
      const latest = s.pts.length ? s.pts[s.pts.length - 1] : null;
      const hasCloseVal = s.close != null;
      const closeCls = hasCloseVal && s.close >= 0 ? 'up' : 'down';
      const off = hasCloseVal && latest ? s.close - latest.mid : null;
      const offPrice = hasCloseVal && latest && s.closePrice != null && latest.price != null ? r3(s.closePrice - latest.price) : null;
      const offCls = off == null ? '' : off >= 0 ? 'etf-err-up' : 'etf-err-down';
      const offTxt = off == null ? '' : `误差 ${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtPrice(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)`;
      return `<span class="etf-chart-legend-item"><i style="background:${s.color}"></i><span class="etf-chart-legend-name">${esc(s.it.shortName)}</span>`
        + (latest
          ? `<b class="${toneCls(latest.mid)}">预测 ${fmtPx(latest.price)}${fmtS(latest.mid)}</b><em>${esc(latest.hh)}:00</em>`
          : '<em>暂无预测</em>')
        + (hasCloseVal
          ? `<span class="etf-chart-legend-close ${closeCls}">收盘 ${fmtPx(s.closePrice)}${fmtS(s.close)}</span>`
            + (offTxt ? `<em class="etf-chart-offset ${offCls}">${offTxt}</em>` : '')
          : '')
        + '</span>';
    }).join('');
    const keyHtml = `<div class="etf-chart-key">`
      + `<span><i class="solid"></i>实线 = 预测价</span>`
      + `<span><i class="dash"></i>虚线 = 最后一段（最新预测 → 实际收盘价）</span>`
      + '<span>误差 <b style="color:#fbbf24">+ 橙</b> / <b style="color:#60a5fa">− 蓝</b></span>'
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
          const offHtml = off != null ? ` · 误差 <b class="${off >= 0 ? 'etf-err-up' : 'etf-err-down'}">${offPrice != null ? `${offPrice >= 0 ? '+' : ''}${fmtPrice(offPrice)} ` : ''}(${off >= 0 ? '+' : ''}${off.toFixed(2)}pp)</b>` : '';
          return `<div class="tt-row etf-tt-row"><i class="tt-dot" style="background:${s.color}"></i><span class="etf-tt-name">${esc(s.it.shortName)}</span><span class="etf-tt-body">收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${fmtPx(s.closePrice)}${fmtS(s.close)}</b>${offHtml}</span></div>`;
        }
        const pt = s.pts.find((p) => p.hh === slot);
        const predHtml = pt ? `预测 <b class="${toneCls(pt.mid)}">${fmtPx(pt.price)}${fmtS(pt.mid)}</b>` : '<span class="etf-tt-missing">未采集</span>';
        const closeHtml = s.close != null ? ` · 收盘 <b class="${s.close >= 0 ? 'up' : 'down'}">${fmtPx(s.closePrice)}${fmtS(s.close)}</b>` : '';
        let errHtml = '';
        if (pt && s.close != null) {
          const ePp = s.close - pt.mid;
          const ePx = s.closePrice != null && pt.price != null ? r3(s.closePrice - pt.price) : null;
          const eCls = ePp >= 0 ? 'etf-err-up' : 'etf-err-down';
          const eTxt = ePx != null
            ? `${ePx >= 0 ? '+' : ''}${fmtPrice(ePx)} (${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`
            : `(${ePp >= 0 ? '+' : ''}${ePp.toFixed(2)}pp)`;
          errHtml = ` · 误差 <b class="${eCls}">${eTxt}</b>`;
        }
        return `<div class="tt-row etf-tt-row"><i class="tt-dot" style="background:${s.color}"></i><span class="etf-tt-name">${esc(s.it.shortName)}</span><span class="etf-tt-body">${predHtml}${closeHtml}${errHtml}</span></div>`;
      }).join('');
      return `<div class="tt-date etf-tt-title">${esc(title)}</div>${rows}`;
    };
    const xs = slots.map((_, idx) => xOfIdx(idx));
    const bind = (root) => {
      if (!window.UIKit || typeof window.UIKit.bindCrosshair !== 'function') return;
      const box = root && root.querySelector('.etf-hist-chart-box');
      if (!box) return;
      window.UIKit.bindCrosshair(box, { W, xs, onIndex: tipForIndex });
    };
    const html = `
      <div class="etf-hist-chart">
        <div class="etf-hist-chart-legend">${legend}</div>
        ${keyHtml}
        <div class="etf-hist-chart-box">
          <svg class="etf-hist-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="实时预判预测价与实际收盘价折线图，实线为预测价、虚线为实际收盘价，10:00 至 15:00 正序">
            ${gridSvg}${zeroSvg}${xTicksSvg}${closeSvg}${seriesSvg}
            <line class="liq-chart-guide etf-chart-guide" x1="0" y1="${mT}" x2="0" y2="${mT + plotH}" opacity="0"/>
            <rect class="liq-hit etf-chart-hit" x="${mL - 8}" y="${mT}" width="${plotW + 16}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
          </svg>
          <div class="chart-tip"></div>
        </div>
        <div class="etf-hist-chart-note">${note}</div>
      </div>`;
    return { html, bind };
  }

  function renderTicker(etfs, live) {
    const el = $('etfTicker');
    if (!el || !Array.isArray(etfs)) return;
    const parts = [];
    if (live && live.nqPrice != null) {
      parts.push(`<span><b>纳指期货</b> $${live.nqPrice.toLocaleString('en-US')} <em class="${toneCls(live.nqChgPct)}">${pctStr(live.nqChgPct, 2)}</em></span>`);
    }
    for (const e of etfs) {
      const pTxt = premTxtOf(e);
      parts.push(`<span><b>${esc(e.shortName)}</b> ${fmtP(e.price)} <em class="${toneCls(e.chgPct)}">${pctStr(e.chgPct, 2)}</em> · ${esc(pTxt)}</span>`);
    }
    el.innerHTML = parts.join('');
  }

  function renderVerdict(v) {
    const data = v ? {
      verdict: v.label,
      tone: v.tone,
      conclusion: v.summary,
      indicators: (v.dims || []).map((d) => ({
        title: d.name,
        status: d.conclusion,
        tone: d.tone,
        metric: d.value,
        rule: d.detail,
      })),
    } : null;
    renderVerdictCard({
      badgeId: 'etfBadge',
      scoreId: 'etfScore',
      gridId: 'etfGrid',
      summaryId: 'etfSummary',
      prefix: 'ui-verdict',
      data,
      scoreText: v ? `综合得分 ${v.score >= 0 ? '+' : ''}${v.score} / 4` : '--',
    });
  }

  function renderForecast(fc, rv, etfs) {
    const strip = $('etfFcStrip');
    const meta = $('etfFcMeta');
    const grid = $('etfFcGrid');
    const rvBox = $('etfReviewBox');
    if (!fc || !grid) return;

    const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
    if (strip) {
      const qCls = fc.qqq1dPct >= 0 ? 'up' : 'down';
      const tierStyle = (c) => `color:${c};border-color:${c}66;background:${c}1f`;
      const toneColor = fc.tone === 'up' ? '#f87171' : fc.tone === 'down' ? '#34d399' : '#f5b942';
      const rangeTxt = (lo, hi) => (lo != null && hi != null
        ? (Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`)
        : fmtS(lo));
      const deltaTxt = (v, label) => (v != null
        ? `<em class="fc-delta ${toneCls(v)}">${label} ${fmtS(v)}</em>` : '');
      const mkRow = ({ sceneCls, scene, basis, dir, dirColor, items, cell }) => `
        <div class="fc-row">
          <span class="fc-scene"><span class="pin-tag ${sceneCls}">${scene}</span></span>
          <span class="fc-basis">${basis}</span>
          <span class="fc-dir"><span class="pin-tier" style="${tierStyle(dirColor)}">${esc(dir || '--')}</span></span>
          ${items.map((it) => `<span class="fc-val" data-fund="${esc(it.shortName)}">${cell(it)}</span>`).join('')}
        </div>`;
      const head = `
        <div class="fc-row fc-head">
          <span>场景</span><span>依据 / 触发</span><span>方向判断</span>
          ${(fc.items || []).map((it) => `<span>${esc(it.shortName)} <em>${esc(it.code)}</em></span>`).join('')}
        </div>`;
      const fcTradeDate = (fc.snapshot && fc.snapshot.tradeDate) || '';
      const qqqBasis = `${fcTradeDate ? `<b>${esc(fcTradeDate)}</b> 预判 · ` : ''}隔夜参考 <b>${esc(fc.qqqDate || '--')}</b> QQQ <span class="pin-num ${qCls}">${fmtS(fc.qqq1dPct)}</span>`;
      let rows = mkRow({
        scene: '开盘预判', basis: qqqBasis, dir: fc.direction, dirColor: toneColor, items: fc.items || [],
        cell: (it) => `<span class="pin-num ${toneCls(it.adjEstPct)}">${rangeTxt(it.estLowPct, it.estHighPct)}</span>`,
      });
      rows += mkRow({
        sceneCls: 'close-tag', scene: '收盘预判', basis: qqqBasis, dir: fc.closeDirection || '震荡', dirColor: '#f5b942',
        items: fc.items || [],
        cell: (it) => `<span class="pin-num ${toneCls(it.adjClosePct)}">${rangeTxt(it.closeLowPct, it.closeHighPct)}</span>`
          + deltaTxt(it.adjClosePct != null && it.adjEstPct != null ? it.adjClosePct - it.adjEstPct : null, '较开盘'),
      });
      const live = fc.live;
      if (live && Array.isArray(live.items)) {
        const nqTxt = live.nqPrice != null ? `NQ=F $${live.nqPrice.toLocaleString('en-US')}` : 'NQ=F';
        const liveBasis = (live.nqPrice != null
          ? `${nqTxt} <span class="pin-num ${toneCls(live.nqChgPct)}">${fmtS(live.nqChgPct)}</span>` + deltaTxt(live.nqDeltaPct, '较隔夜预期')
          : '<span class="pin-num">NQ=F 数据暂缺</span>')
          + (live.spotAvgChgPct != null
            ? ` · 场内${live.phaseLabel || '实时'} <span class="pin-num ${toneCls(live.spotAvgChgPct)}">${fmtS(live.spotAvgChgPct)}</span>`
            : '');
        const liveColor = live.tone === 'up' ? '#f87171' : live.tone === 'down' ? '#34d399' : '#38bdf8';
        rows += mkRow({
          sceneCls: 'live-tag', scene: '实时预判', basis: liveBasis, dir: live.direction, dirColor: liveColor,
          items: live.items,
          cell: (it) => `<span class="pin-num ${toneCls(it.adjLivePct)}">${rangeTxt(it.liveLowPct, it.liveHighPct)}</span>`
            + (it.anchor === 'spot' && it.etfChgPct != null
              ? `<em class="fc-delta" style="color:var(--muted-2)">现 ${fmtS(it.etfChgPct)}</em>` : '')
            + deltaTxt(it.deltaVsClose, live.phase === 'post' ? '预判误差' : '较收盘'),
        });
      }
      const stripHtml = `<div class="etf-fc-table">${head}${rows}</div>`;
      // 内容未变则不重绘，避免每次轮询闪烁
      if (strip.dataset.sig !== stripHtml) {
        strip.dataset.sig = stripHtml;
        strip.innerHTML = stripHtml;
      }
    }
    const histEl = $('etfLiveHistory');
    if (histEl) {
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
        for (const it of (first?.items || [])) order.push({ code: it.code, shortName: it.shortName });
      }
      const histRange = (it) => {
        if (!it) return '—';
        const lo = it.liveLowPct;
        const hi = it.liveHighPct;
        if (lo == null && hi == null) return '—';
        if (lo != null && hi != null) return Math.abs(hi - lo) < 0.02 ? fmtS(lo) : `${fmtS(lo)}~${fmtS(hi)}`;
        return fmtS(lo != null ? lo : hi);
      };
      if (!histItems.length) {
        histEl.hidden = true;
      } else {
        histEl.hidden = false;
        const countTxt = `已记录 ${histItems.length}/${ascHours.length}`;
        const closeByCode = new Map();
        for (const it of (fc.live && Array.isArray(fc.live.items) ? fc.live.items : [])) {
          if (it && it.anchor === 'close' && Number.isFinite(it.etfChgPct)) closeByCode.set(it.code, it.etfChgPct);
        }
        const prevCloseByCode = new Map();
        const histTradeDate = hist.tradeDate || '';
        for (const e of (Array.isArray(etfs) ? etfs : [])) {
          const rows = Array.isArray(e.hist) ? e.hist : [];
          let prev = null;
          for (const row of rows) {
            if (row && Number.isFinite(row.v) && (!histTradeDate || !row.d || row.d < histTradeDate)) prev = row.v;
          }
          if (prev == null && Number.isFinite(e.price) && Number.isFinite(e.chgPct)) prev = e.price / (1 + e.chgPct / 100);
          if (prev != null && Number.isFinite(prev)) prevCloseByCode.set(e.code, prev);
        }
        const chart = buildLiveHistoryChart(ascHours, byHour, order, histRange, fmtS, fmtP, histEl.clientWidth, closeByCode, prevCloseByCode);
        const histHtml = `
          <summary class="etf-hist-summary">
            <span class="etf-hist-arrow" aria-hidden="true"></span>
            <span class="etf-hist-title">实时预判历史</span>
            <span class="etf-hist-range">10点–15点</span>
            <span class="etf-hist-count">${countTxt} · <span class="etf-hist-when-closed">点击展开</span><span class="etf-hist-when-open">点击收起</span></span>
          </summary>
          ${chart.html}`;
        if (histEl.dataset.sig !== histHtml) {
          histEl.dataset.sig = histHtml;
          histEl.innerHTML = histHtml;
          if (chart.bind) chart.bind(histEl);
        }
      }
    }
    if (meta) {
      meta.textContent = `当前时段：${fc.windowLabel} · 美股 QQQ 最新收盘 $${fc.qqqLatest != null ? fc.qqqLatest.toFixed(2) : '--'}（每日 00:00 盘中映射 / 09:00 盘前定调）`;
    }
    grid.innerHTML = (fc.items || []).map((it) => {
      const openTxt = it.estLowPct != null && it.estHighPct != null ? `${fmtS(it.estLowPct)} ~ ${fmtS(it.estHighPct)}` : fmtS(it.adjEstPct);
      const closeTxt = it.closeLowPct != null && it.closeHighPct != null ? `${fmtS(it.closeLowPct)} ~ ${fmtS(it.closeHighPct)}` : fmtS(it.adjClosePct);
      return `
      <div class="etf-fc-item">
        <div class="etf-fc-top">
          <strong>${esc(it.code)} ${esc(it.shortName)}</strong>
          <span class="etf-fc-act-pill">${esc(it.action)}</span>
        </div>
        <div class="etf-fc-dual">
          <div class="etf-fc-box">
            <span class="k">开盘预判 (09:30)</span>
            <span class="v ${toneCls(it.adjEstPct)}">${openTxt}</span>
            <span class="k">预计开盘溢价 ${it.estOpenPremPct != null ? fmtS(it.estOpenPremPct) : '—'}</span>
          </div>
          <div class="etf-fc-box">
            <span class="k">收盘预判 (15:00)</span>
            <span class="v ${toneCls(it.adjClosePct)}">${closeTxt}${it.adjClosePct != null && it.adjEstPct != null ? ` <em class="${toneCls(it.adjClosePct - it.adjEstPct)}" style="font-style:normal;font-size:11px">(${fmtS(it.adjClosePct - it.adjEstPct)})</em>` : ''}</span>
            <span class="k">预计收盘溢价 ${it.estClosePremPct != null ? fmtS(it.estClosePremPct) : '—'}</span>
          </div>
        </div>
        <p class="etf-fc-note">${esc(it.note)}</p>
      </div>
    `;
    }).join('');

    if (rvBox && rv && Array.isArray(rv.items) && rv.items.length) {
      const allDir = rv.totalCount > 0 && rv.hitCount === rv.totalCount;
      const rtSum = rv.realtime || {};
      const rtOk = rtSum.available && rtSum.dirTotalCount > 0 && rtSum.dirHitCount === rtSum.dirTotalCount;
      const stateTag = (text, ok) => `<span class="etf-rv-state ${ok === true ? 'ok' : ok === false ? 'miss' : 'na'}">${esc(text)}</span>`;
      const fmtTime = (at) => {
        if (!at) return '';
        const dt = new Date(at);
        if (Number.isNaN(dt.getTime())) return '';
        return dt.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' });
      };
      const kpis = [];
      kpis.push(`<span class="etf-rv-kpi"><i>开盘预判</i><b class="${allDir ? 'ok' : 'warn'}">${rv.hitCount}/${rv.totalCount}</b></span>`);
      if (rv.rangeTotalCount > 0) kpis.push(`<span class="etf-rv-kpi"><i>盘前区间</i><b>${rv.rangeHitCount}/${rv.rangeTotalCount}</b></span>`);
      if (rv.avgAbsErr != null) kpis.push(`<span class="etf-rv-kpi"><i>开盘 MAE</i><b>${rv.avgAbsErr.toFixed(2)}pp</b></span>`);
      if (rtSum.available) {
        kpis.push(`<span class="etf-rv-kpi"><i>实时方向</i><b class="${rtOk ? 'ok' : 'warn'}">${rtSum.dirHitCount}/${rtSum.dirTotalCount}</b></span>`);
        if (rtSum.rangeTotalCount > 0) kpis.push(`<span class="etf-rv-kpi"><i>实时区间</i><b class="${rtSum.rangeHitCount === rtSum.rangeTotalCount ? 'ok' : 'warn'}">${rtSum.rangeHitCount}/${rtSum.rangeTotalCount}</b></span>`);
        if (rtSum.avgAbsErr != null) kpis.push(`<span class="etf-rv-kpi"><i>实时 MAE</i><b>${rtSum.avgAbsErr.toFixed(2)}pp</b></span>`);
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
          liveHtml = `<div class="etf-rv-live">
            <span class="rv-live-tag">实时预判</span>
            ${t ? `<span class="etf-rv-time">${esc(t)} 快照</span>` : ''}
            <span>区间 <b>${esc(loHi)}</b></span>
            ${stateTag(`方向${rt.dirHit === true ? '命中' : rt.dirHit === false ? '偏离' : '—'}`, rt.dirHit)}
            ${stateTag(`区间${rt.rangeHit === true ? '命中' : rt.rangeHit === false ? '偏离' : '—'}`, rt.rangeHit)}
            ${rt.absErr != null ? `<span class="etf-rv-err">误差 <b>${rt.absErr.toFixed(2)}pp</b></span>` : ''}
          </div>`;
        } else {
          liveHtml = `<div class="etf-rv-live"><span class="rv-live-tag">实时预判</span><span class="rv-miss">盘中快照未捕获</span></div>`;
        }
        const extra = [];
        if (x.openAbsErr != null) extra.push(`开盘误差 ${x.openAbsErr.toFixed(2)}pp`);
        if (x.predLowPct != null && x.predHighPct != null) extra.push(`盘前区间 ${fmtS(x.predLowPct)}~${fmtS(x.predHighPct)}`);
        if (x.openPremPct != null && x.closePremPct != null) extra.push(`溢价 ${x.openPremPct.toFixed(1)}%→${x.closePremPct.toFixed(1)}%（${fmtS(x.premIntradayChg)}）`);
        return `<div class="etf-rv-card">
          <div class="etf-rv-card-head">
            <span class="etf-rv-name"><b>${esc(x.shortName)}</b><em>${esc(x.code || '')}</em></span>
            ${stateTag(hitTxt, x.hit)}
          </div>
          <div class="etf-rv-metrics">
            <div class="etf-rv-m"><span>预判方向</span><b>${esc(x.predDir || '--')}${x.predSource === 'legacy_rule' ? '<small>旧规则</small>' : ''}</b></div>
            <div class="etf-rv-m"><span>实盘开盘</span><b class="${toneCls(x.actualOpenPct)}">${fmtS(x.actualOpenPct)}</b>${openPriceTxt ? `<small>${esc(openPriceTxt)}</small>` : ''}</div>
            <div class="etf-rv-m"><span>实际收盘</span><b class="${toneCls(x.actualClosePct)}">${fmtS(x.actualClosePct)}</b>${closePriceTxt ? `<small>${esc(closePriceTxt)}</small>` : ''}</div>
            <div class="etf-rv-m"><span>近5日方向</span><b>${esc(rate)}</b></div>
          </div>
          ${liveHtml}
          ${extra.length ? `<div class="etf-rv-extra">${esc(extra.join(' · '))}</div>` : ''}
        </div>`;
      }).join('');
      rvBox.innerHTML = `
        <div class="etf-rv-head">
          <div class="etf-rv-title">
            <span class="pin-tag rv-tag">每日复盘</span>
            <b class="etf-rv-date">${esc(rv.cnDate || '--')}</b>
            <span class="etf-rv-desc">依据前晚 ${esc(rv.usDate || '--')} QQQ <em class="${toneCls(rv.usChgPct)}">${fmtS(rv.usChgPct)}</em> · 实时预判取收盘前最后盘中快照 vs 实收</span>
          </div>
          <div class="etf-rv-kpis">${kpis.join('')}</div>
        </div>
        <div class="etf-rv-grid">${cards}</div>
      `;
    }
  }

  function renderKill5d(an) {
    const box = $('etfKillBody');
    if (!box || !an) return;
    const num = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));
    const pct = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}%`);
    const pp = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(d)}pp`);
    const plainPp = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(d)}pp`);
    const items = (an.items || []).map((it) => {
      const k = it.kill5d || {};
      const kp = k.killProb5d || {};
      const bp = k.backtestProb5d || {};
      const br = bp.rollingBacktest || {};
      const sim = k.similarHistoryStats || {};
      const all = k.allHistoryStats || {};
      const ps = k.pathSimilarStats || {};
      const pressure = k.pricePressureEst || {};
      const cur = k.currentPremiumPct;
      const pct120 = k.premiumPercentile120d;

      let conclusionTitle;
      let conclusionSub;
      let probHtml = '';
      if (kp.available) {
        probHtml = `
          <div class="kl-prob-label">模型概率</div>
          <div class="kl-prob-main">${num(kp.pointEst, 0)}<span>%</span></div>
          <div class="kl-prob-sub">80% 区间 <b>${num(kp.low80, 0)}% ~ ${num(kp.high80, 0)}%</b> · 置信度 <b>${esc(kp.confidence || '—')}</b></div>`;
        conclusionTitle = `未来 5 个交易日回落 ≥${num(kp.thresholdPp, 1)}pp 概率约 ${Math.round(kp.pointEst)}%`;
        conclusionSub = `模型已通过滚动样本外校验；概率由 L2 逻辑回归与历史相似样本等权融合，80% 区间反映不确定性`;
      } else if (bp.available) {
        probHtml = `
          <div class="kl-prob-label">历史回测概率</div>
          <div class="kl-prob-main">${num(bp.pointEst, 0)}<span>%</span></div>
          <div class="kl-prob-sub">80% 区间 <b>${num(bp.low80, 0)}% ~ ${num(bp.high80, 0)}%</b> · 置信度 <b>${esc(bp.confidence || '—')}</b></div>`;
        conclusionTitle = `未来 5 日回落 ≥${num(bp.thresholdPp || k.eventThresholdPp, 1)}pp 的历史回测概率约 ${Math.round(bp.pointEst)}%`;
        conclusionSub = `历史相似样本 ${bp.hitCount}/${bp.sampleCount}（当前±${num(bp.windowPp, 1)}pp · ${bp.stateFilter || '未限定'}）；逻辑回归模型未过检：${kp.reason || '样本外校准不足'}，故改以历史回测频率展示`;
      } else {
        const noPrem = String(kp.reason || '').includes('无溢价可杀');
        conclusionTitle = noPrem ? '当前无溢价可杀' : '概率暂不可用（样本不足）';
        conclusionSub = kp.reason || bp.reason || '数据不足';
        probHtml = `<div class="kl-prob-label">历史回测概率</div><div class="kl-prob-main warn">—</div><div class="kl-prob-sub">${esc(bp.reason || '相似样本不足，暂不输出概率')}</div>`;
      }

      const pathHtml = (k.recent5dPremiumPath || []).map((p) => `
        <span class="kl-path-item"><em>${esc(String(p.date || '').slice(5))}</em><b>${num(p.val)}%</b></span>`).join('');
      const driversHtml = (k.drivers || []).map((d) => {
        const tag = d.type === 'pressure' ? '压制' : d.type === 'buffer' ? '缓冲' : '信息';
        return `<li class="kl-drv ${esc(d.type || 'info')}"><span class="kl-drv-tag">${tag}</span><span>${esc(d.text)}</span></li>`;
      }).join('');
      const targetMovesHtml = (sim.targetMoves || []).map((t) => `
        <div class="kl-target ${t.key.startsWith('down') ? 'down' : 'up'}">
          <span class="kl-target-label">${esc(t.label || '')}</span>
          <b>${t.hitRatePct != null ? num(t.hitRatePct, 1) + '%' : '—'}</b>
          <em>${t.hitCount}/${t.sampleCount}</em>
        </div>`).join('');
      const pathTargets = (ps.targetMoves || []).filter((t) => ['down1pp', 'down3pp', 'up5pp'].includes(t.key))
        .map((t) => `${esc(t.key === 'up5pp' ? '上冲+5pp' : t.key === 'down3pp' ? '回落-3pp' : '下探-1pp')} ${t.hitRatePct != null ? num(t.hitRatePct, 1) + '%' : '—'}（${t.hitCount}/${t.sampleCount}）`).join(' · ');
      const simHtml = sim.sampleCount
        ? `样本 <b>${sim.sampleCount}</b> 次（${esc(sim.stateFilter || '')} · 当前±${sim.premiumWindowPp || 1.5}pp） · 回落≥${num(k.eventThresholdPp, 1)}pp <b>${sim.hitCount2pp} 次${sim.hitRate2pp != null ? `（${num(sim.hitRate2pp, 1)}%）` : ''}</b> · 强回落≥${num(k.strongThresholdPp, 1)}pp <b>${sim.hitCount35pp} 次${sim.hitRate35pp != null ? `（${num(sim.hitRate35pp, 1)}%）` : ''}</b><br>
          5 日内最大回撤：中位 <b>${plainPp(sim.medianMaxDropPp)}</b> / P90 <b>${plainPp(sim.p90MaxDropPp)}</b> / 最大 <b>${num(sim.maxDrawdownPp)}pp（占当时溢价 ${num(sim.maxDrawdownPctOfPremium)}%）</b><br>
          5 日内最大上冲：中位 <b>${pp(sim.medianMaxRisePp)}</b> / 最大 <b>+${num(sim.maxRisePp)}pp（${num(sim.maxRisePctOfPremium)}%）</b> · 5 日后溢价中位 <b>${num(sim.medianFutureEndPct)}%</b>（区间最低中位 ${num(sim.medianFutureMinPct)}% / 最高中位 ${num(sim.medianFutureMaxPct)}%）`
        : `历史相似样本不足：${esc(sim.note || '样本数为 0')}`;
      const allHtml = all.sampleCount
        ? `全部历史 ${all.sampleCount} 条已收盘样本：回落≥2pp 占比 <b>${all.hitRate2pp != null ? num(all.hitRate2pp, 1) + '%' : '—'}</b> · 最大 5 日回撤 <b>${num(all.maxDrawdownPp)}pp（${num(all.maxDrawdownPctOfPremium)}%）</b> · 最大 5 日上冲 <b>+${num(all.maxRisePp)}pp（${num(all.maxRisePctOfPremium)}%）</b>；基准占比仅供对照`
        : '';
      const pathSimHtml = ps.sampleCount
        ? `近 5 日变动 <b>${pp(ps.recentChange5dPp)}</b> 的路径相似样本 <b>${ps.sampleCount}</b> 条（${esc(ps.filter || '')}）：回落≥2pp <b>${ps.hitCount2pp} 次${ps.hitRate2pp != null ? `（${num(ps.hitRate2pp, 1)}%）` : ''}</b>${pathTargets ? ` · ${pathTargets}` : ''} · 最大回撤 <b>${num(ps.maxDrawdownPp)}pp（${num(ps.maxDrawdownPctOfPremium)}%）</b>`
        : `路径相似样本不足：${esc(ps.note || '样本数为 0')}`;
      const lr = k.lastReview5d || {};
      const srcLabel = lr.source === 'backtest_analog' ? '历史回测' : lr.source === 'model_logit' ? '逻辑回归' : '';
      const reviewHtml = lr.available
        ? `5 个交易日前（${esc(lr.date)}）${srcLabel}判断：<b>${lr.predictedEvent ? '会回落' : '不会回落'}</b>（${num(lr.predictedProbPct, 1)}%） → 实际最大回落 <b>${plainPp(lr.actualMaxDropPp)}</b> → <b class="${lr.hit ? 'kl-hit' : 'kl-miss'}">${lr.hit ? '命中' : '未命中'}</b>`
        : esc(lr.reason || '暂无可复盘判断');
      const diag = `逻辑回归门控：有效样本 ${kp.sampleCount ?? 0} · 样本外 ${kp.oosSamples ?? 0} · Brier ${num(kp.brierModel, 3)} / 基线 ${num(kp.brierBaseline, 3)} · ECE ${kp.ece != null ? num(kp.ece * 100, 1) + '%' : '—'} · 方向命中 ${kp.hitRate != null ? num(kp.hitRate, 1) + '%' : '—'} / 基线 ${kp.baselineRate != null ? num(kp.baselineRate, 1) + '%' : '—'} · 因子 ${esc((kp.features || []).join('、') || '无')}<br>历史类比回测：${br.samples ?? 0} 个交易日样本 · Brier ${num(br.brier, 3)} / 基线 ${num(br.brierBaseline, 3)} · ECE ${br.ece != null ? num(br.ece * 100, 1) + '%' : '—'} · 方向命中 ${br.hitRate != null ? num(br.hitRate, 1) + '%' : '—'} / 基线 ${br.baselineRate != null ? num(br.baselineRate, 1) + '%' : '—'} · ${br.passedValidation ? '通过回测' : '未通过回测（' + esc(br.reason || '') + '），概率仅作历史频率参考'}`;
      const warns = [...(k.warnings || [])].map((w) => `<div class="an-warn">${esc(w)}</div>`).join('');
      const asOfHtml = k.staleFrom
        ? `数据截至 ${esc(k.asOfDate || k.staleFrom)}（上次成功，K线源异常）`
        : `截至 ${esc(k.asOfDate || '--')}`;

      return `<div class="kl-item">
        <div class="kl-head">
          <strong>${esc(it.shortName)}</strong><span class="an-code">${esc(it.code)}</span>
          <span class="kl-state">${esc(k.currentState?.label || '申赎未知')}</span>
          <span class="kl-asof">${asOfHtml} · ${k.valuationSource === 'dynamic_fv' ? '动态公允价值口径' : k.valuationSource === 'iopv_snapshot' ? 'IOPV 快照口径' : '口径不可用'}</span>
        </div>
        <div class="kl-hero">
          <div class="kl-prob">${probHtml}</div>
          <div class="kl-concl">
            <div class="kl-concl-title">${esc(conclusionSub ? conclusionTitle : conclusionTitle)}</div>
            <div class="kl-concl-sub">${esc(conclusionSub)}</div>
            <div class="kl-metrics">
              <span>当前动态溢价 <b>${cur != null ? num(cur) + '%' : '—'}</b></span>
              <span>近 120 日分位 <b>${pct120 != null ? num(pct120, 0) + '%' : '—'}</b></span>
              <span>近 5 日变动 <b>${pp(k.recentChange5dPp)}</b></span>
              <span>纯溢价收敛价格压力：2.5pp → <b class="kl-neg">${pct(pressure.impliedPriceChangePct)}</b> · 3.5pp → <b class="kl-neg">${pct(pressure.strongImpliedPriceChangePct)}</b></span>
            </div>
            <div class="kl-price-note">${esc(pressure.note || '')}</div>
          </div>
        </div>
        <div class="kl-path"><span class="kl-label">近 5 日动态溢价路径</span>${pathHtml || '<span class="an-note">未获取</span>'}</div>
        <div class="kl-targets-box">
          <div class="kl-box-title">Probability to Levels · 历史相似样本未来 5 日触及各溢价水平的占比</div>
          <div class="kl-targets">${targetMovesHtml || '<span class="an-note">相似样本不足</span>'}</div>
          <div class="kl-target-note">当前 ${num(cur)}% · 相似样本 ${sim.sampleCount || 0} 条（${esc(sim.stateFilter || '')}，当前±${sim.premiumWindowPp || 1.5}pp）· 各档为样本内触及比例，不是模型概率；回撤为 5 日内最大回落幅度（pp）占当时溢价的比例。</div>
        </div>
        <div class="kl-grid">
          <div class="kl-box">
            <div class="kl-box-title">Why Now · 驱动因子</div>
            <ul class="kl-drvs">${driversHtml || '<li class="kl-drv info"><span class="kl-drv-tag">信息</span><span>因子不完整，暂无驱动摘要</span></li>'}</ul>
          </div>
          <div class="kl-box">
            <div class="kl-box-title">Historical Proof · 历史相似场景与回撤</div>
            <div class="kl-sim">${simHtml}${allHtml ? `<br><span class="kl-subtle">${allHtml}</span>` : ''}</div>
            <div class="kl-pathsim"><b>近 5 日路径相似：</b>${pathSimHtml}</div>
            <div class="kl-risk">
              <b>触发条件：</b>基准指数继续走强而 ETF 跟涨不足、场内情绪转弱或获利盘集中兑现、人民币走强压低公允价值锚、同类 QDII 额度恢复或新发产品放量。<br>
              <b>缓解条件：</b>基准指数回调、人民币走弱抬升公允价值、成交与情绪回暖、申赎继续受限。<br>
              <b>风险与失效：</b>不预测指数涨跌；价格压力仅为纯溢价收敛换算；逻辑回归未过检时概率改用历史回测频率展示，滚动回测未过检时仅作历史频率参考；样本不足不输出占比；盘中未收盘 K 线不进入标签；缺失成交额时不使用量能因子；159509 基准为代理指数时结论仅作参考。
            </div>
          </div>
        </div>
        <div class="kl-review"><span class="kl-label">上次判断复盘（5 日前）</span>${reviewHtml}</div>
        <div class="kl-diag">${diag}</div>
        ${warns}
      </div>`;
    }).join('');
    box.innerHTML = `<div class="kl-top"><div class="an-note">定义：未来 5 个交易日（t+1..t+5）任一交易日同口径动态溢价较当前下降 ≥${num(an.items?.[0]?.kill5d?.eventThresholdPp ?? 2, 1)}pp，且当前动态溢价 &gt; 1.0%。概率输出优先级：通过样本外校准的逻辑回归模型概率 → 未过检时改用历史类比回测概率（每天只用当时之前且已结束的样本，按当前溢价 ±1.5pp + 同申赎状态估比例，并附 80% 区间与滚动回测指标）；样本不足不输出。不预测指数本身涨跌，不构成买卖指令；口径为 <b>官方净值(T-1) × 基准指数变化 × 汇率变化</b> 的动态公允价值，不使用 T 日官方净值回溯历史溢价。</div></div>${items}`;
  }

  function renderAnalytics(an) {
    const box = $('etfAnalyticsBody');
    if (!box || !an) return;
    const fs = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
    const warns = Array.isArray(an.warnings) ? an.warnings : [];
    const fx = an.fx || {};
    const fxLine = `<div class="an-meta">汇率 USD/CNY：<b>${fmtP(fx.value)}</b>${fx.date ? `（${esc(fx.date)}）` : ''} · 日变动 <b class="${toneCls(fx.chg1dPct)}">${fs(fx.chg1dPct)}</b> · 来源 ${esc(fx.source || '未获取')}</div>`;
    const items = (an.items || []).map((it) => {
      const f = it.fair || {};
      let fairHtml;
      if (f.available) {
        fairHtml = `
          <div class="an-grid">
            <div class="an-box"><span class="k">动态公允价值（估算）</span><span class="v">¥${fmtP(f.fairNav)}</span><span class="k">误差带 ¥${fmtP(f.fairNavLow)} ~ ¥${fmtP(f.fairNavHigh)}</span></div>
            <div class="an-box"><span class="k">动态溢价</span><span class="v ${toneCls(f.dynamicPremiumPct)}">${fs(f.dynamicPremiumPct)}</span><span class="k">区间 ${fs(f.dynamicPremiumLowPct)} ~ ${fs(f.dynamicPremiumHighPct)}</span></div>
            <div class="an-box"><span class="k">锚定官方净值</span><span class="v">¥${fmtP(f.navValue)}</span><span class="k">${esc(f.navDate || '--')}</span></div>
          </div>
          <div class="an-meta">基准 ${esc(f.benchmarkLabel)} · ${esc(f.benchmarkSource || '未获取')}（${esc(f.benchmarkDate || '--')}）区间变化 <b>${fs(f.benchmarkChangePct)}</b> · USD/CNY ${esc(f.fxDate || '--')} 变化 <b>${fs(f.fxChangePct)}</b>（${esc(f.fxSource || '未获取')}）${f.iopvDiffPp != null ? ` · 与实时 IOPV 溢价差 <b>${f.iopvDiffPp >= 0 ? '+' : ''}${f.iopvDiffPp.toFixed(2)}pp</b>` : ''}</div>
          ${(f.warnings || []).map((w) => `<div class="an-warn${f.divergence && w.includes('口径分歧') ? ' danger' : ''}">${esc(w)}</div>`).join('')}
        `;
      } else {
        fairHtml = `<div class="an-warn">动态公允价值未获取：${esc(f.reason || '数据不足')}</div>`;
      }
      const tr = it.transmission || {};
      const ov = tr.overnight || {};
      const fu = tr.futures;
      const transHtml = `
        <div class="an-sec-title">传导模型时间对齐 <em>${esc(tr.modelVersion || '')}</em></div>
        <div class="an-meta">隔夜段 ${esc(ov.usDate || '--')} ${esc(ov.underlyingLabel || '')}（${esc(ov.underlyingSource || '未获取')}）<b class="${toneCls(ov.underlyingChgPct)}">${fs(ov.underlyingChgPct)}</b>${ov.qqqChgPct != null ? ` · QQQ ${fs(ov.qqqChgPct)}` : ''} · 期货段 ${fu ? `${esc(fu.date || '--')} ${fs(fu.chgPct)}${fu.overlapsOvernight ? '（与隔夜窗口重叠）' : ''}` : '未获取'} · beta ${tr.beta != null ? tr.beta.toFixed(2) : '—'}（${esc(tr.betaSource || '')}，样本 ${tr.betaSampleCount ?? 0}，参考 ${esc(tr.betaReference || '')}） · 对齐预期 <b class="${toneCls(tr.alignedExpectedPct)}">${fs(tr.alignedExpectedPct)}</b></div>
        ${(tr.warnings || []).map((w) => `<div class="an-warn">${esc(w)}</div>`).join('')}
      `;
      const at = it.attribution || {};
      const attrHtml = at.available ? `
        <div class="an-sec-title">每日收益归因（${esc(at.date)}）</div>
        <div class="an-meta">价格 <b class="${toneCls(at.priceChgPct)}">${fs(at.priceChgPct)}</b> = 净值 <b class="${toneCls(at.navChgPct)}">${fs(at.navChgPct)}</b> × 溢价效应 <b class="${toneCls(at.premiumEffectPct)}">${fs(at.premiumEffectPct)}</b>（溢价 ${fs(at.premStartPct)}→${fs(at.premEndPct)}）· 残差 ${at.residualPct != null ? at.residualPct.toFixed(2) + 'pp' : '—'}${at.benchChgPct != null ? ` · 基准 ${fs(at.benchChgPct)} / 汇率 ${fs(at.fxChgPct)} / 净值未解释 ${at.unexplainedNavPct != null ? at.unexplainedNavPct.toFixed(2) + 'pp' : '—'}` : ''}</div>
      ` : `<div class="an-sec-title">每日收益归因</div><div class="an-warn">${esc(at.reason || '数据不足')}</div>`;
      const pcf = it.pcfQuota || {};
      return `<div class="an-item">
        <div class="an-head"><strong>${esc(it.shortName)}</strong><span class="an-code">${esc(it.code)}</span>${pcf.available ? '' : '<span class="an-pcf">额度未获取</span>'}</div>
        ${fairHtml}
        ${transHtml}
        ${attrHtml}
      </div>`;
    }).join('');
    box.innerHTML = `<div class="an-top">${fxLine}${warns.map((w) => `<div class="an-warn">${esc(w)}</div>`).join('')}<div class="an-note">以上均为服务端派生模型估算，独立于上方开盘/收盘/实时预判；旧预判逻辑未改动。数据不足时不计算、不填 0。</div></div>${items}`;
  }

  // 轻量 SVG 分组柱状图（零依赖，原生 <title> 悬停提示；缺失值不补 0）
  function buildBarChartSvg(opts) {
    const o = opts || {};
    const series = Array.isArray(o.series) ? o.series : [];
    const groups = Array.isArray(o.groups) ? o.groups : [];
    const vals = [];
    for (const g of groups) {
      for (const v of g.values || []) if (v != null && Number.isFinite(Number(v))) vals.push(Number(v));
    }
    if (!groups.length || !series.length || !vals.length) {
      return '<div class="rs-chart-empty">暂无可绘制数据</div>';
    }
    const W = 600;
    const H = o.height || 180;
    const mL = 44, mR = 12, mT = 14, mB = 40;
    const plotW = W - mL - mR, plotH = H - mT - mB;
    let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    if (hi === lo) hi = lo + 1;
    const pad = (hi - lo) * 0.12;
    hi += pad;
    if (lo < 0) lo -= pad;
    const yOf = (v) => mT + plotH * (1 - (v - lo) / (hi - lo));
    const zeroY = yOf(0);
    const fmt = o.valueFmt || ((v) => (Number.isFinite(v) ? (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2)) : '—'));
    const ticks = Array.from({ length: 5 }, (_, i) => lo + ((hi - lo) * i) / 4);
    let svg = `<svg class="rs-chart-svg" viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc(o.title || '柱状图')}" preserveAspectRatio="xMidYMid meet">`;
    ticks.forEach((tv) => {
      const y = yOf(tv).toFixed(1);
      svg += `<line x1="${mL}" y1="${y}" x2="${W - mR}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-width="1"/>`;
      const lbl = Math.abs(tv) >= 100 ? tv.toFixed(0) : Math.abs(tv) >= 10 ? tv.toFixed(1) : tv.toFixed(2);
      svg += `<text x="${mL - 6}" y="${Number(y) + 3}" text-anchor="end" fill="#94a3b8" font-size="9.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(lbl)}</text>`;
    });
    if (lo < 0 && hi > 0) {
      svg += `<line x1="${mL}" y1="${zeroY.toFixed(1)}" x2="${W - mR}" y2="${zeroY.toFixed(1)}" stroke="rgba(148,163,184,0.45)" stroke-width="1" stroke-dasharray="3 3"/>`;
    }
    const slotW = plotW / groups.length;
    const barAreaW = Math.min(slotW * 0.74, series.length * 34);
    const barW = Math.max(4, Math.min(22, barAreaW / series.length - 3));
    const groupBarW = barW * series.length + 3 * (series.length - 1);
    groups.forEach((g, gi) => {
      const gx = mL + slotW * gi + (slotW - groupBarW) / 2;
      (g.values || []).forEach((raw, si) => {
        if (si >= series.length) return;
        if (raw == null || !Number.isFinite(Number(raw))) return;
        const v = Number(raw);
        const ser = series[si];
        const color = o.colorBySign ? (v >= 0 ? (o.upColor || '#f87171') : (o.downColor || '#34d399')) : ser.color;
        const x = gx + si * (barW + 3);
        const y = v >= 0 ? yOf(v) : zeroY;
        const h = Math.max(1.5, Math.abs(yOf(v) - zeroY));
        svg += `<g><title>${esc(`${o.title || ''} · ${g.label} · ${ser.name}: ${fmt(v)}${o.unit || ''}`)}</title>`
          + `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${color}" fill-opacity="0.86"/>`
          + (barW >= 10 ? `<text x="${(x + barW / 2).toFixed(1)}" y="${(v >= 0 ? y - 3 : y + h + 9).toFixed(1)}" text-anchor="middle" fill="${color}" font-size="9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${esc(fmt(v))}</text>` : '')
          + `</g>`;
      });
      const lx = mL + slotW * (gi + 0.5);
      const label = String(g.label == null ? '' : g.label);
      svg += `<text x="${lx.toFixed(1)}" y="${H - 22}" text-anchor="middle" fill="#cbd5e1" font-size="10.5">${esc(label.length > 12 ? label.slice(0, 11) + '…' : label)}</text>`;
      if (g.sub) {
        svg += `<text x="${lx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#94a3b8" font-size="9.5">${esc(g.sub)}</text>`;
      }
    });
    svg += '</svg>';
    const legend = series.map((ser) => `<span><i style="background:${ser.color}"></i>${esc(ser.name)}</span>`).join('');
    return `<div class="rs-chart-box"><div class="rs-chart-legend">${legend}${o.title ? `<em>${esc(o.title)}</em>` : ''}</div>${svg}</div>`;
  }

  function renderResearch(res) {
    const box = $('etfResearchBody');
    if (!box || !res) return;
    const fs = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
    const pp = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}pp`);
    const num = (v, d = 2) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(d));
    const cond = res.conditional || {};
    const items = (cond.items || []).map((it) => {
      const m = it.model || {};
      const modelHtml = m.available
        ? `<div class="rs-model ok"><b>${esc(m.label)}</b>：<span class="rs-prob">${m.probabilityPct != null ? m.probabilityPct.toFixed(1) + '%' : '当前因子缺失'}</span> · 样本外 ${m.oosSamples} 笔 · 准确率 ${num(m.oosAccuracy, 1)}% / 基线 ${num(m.baselineAccuracy, 1)}% · 因子 ${esc((m.features || []).join('、'))}</div>`
        : `<div class="rs-model warn"><b>${esc(m.label || '概率模型')}</b>：未通过检验，不展示概率（${esc(m.reason || '数据不足')}）· 有效样本 ${m.sampleCount ?? 0} · 样本外 ${m.oosSamples ?? 0}${m.oosAccuracy != null ? ` · 准确率 ${num(m.oosAccuracy, 1)}% / 基线 ${num(m.baselineAccuracy, 1)}%` : ''} · 因子 ${esc((m.features || []).join('、') || '无')}</div>`;
      const dimsHtml = (it.condStats || []).map((dim) => {
        const rows = (dim.groups || []).map((g) => `
          <tr>
            <td>${esc(g.key)}</td><td>${g.count}</td>
            <td>${g.h1.n ? `${pp(g.h1.medianPp)} <em>(${Math.round(g.h1.downRate * 100)}%降)</em>` : '—'}</td>
            <td>${g.h5.n ? `${pp(g.h5.medianPp)} <em>(${Math.round(g.h5.downRate * 100)}%降)</em>` : '—'}</td>
            <td>${g.h20.n ? `${pp(g.h20.medianPp)} <em>(${Math.round(g.h20.downRate * 100)}%降)</em>` : '—'}</td>
          </tr>`).join('');
        const med = (g, h) => (g[h] && g[h].n ? g[h].medianPp : null);
        const dimChart = buildBarChartSvg({
          title: `${it.shortName} · ${dim.label} 未来 Δ 溢价中位（pp）`,
          series: [{ name: '1日', color: '#38bdf8' }, { name: '5日', color: '#a78bfa' }, { name: '20日', color: '#f5b942' }],
          groups: (dim.groups || []).map((g) => ({ label: g.key, sub: `n=${g.count}`, values: [med(g, 'h1'), med(g, 'h5'), med(g, 'h20')] })),
          valueFmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}pp`,
        });
        return `<div class="rs-dim">
          <div class="rs-dim-title">${esc(dim.label)}</div>
          <div class="rs-chart-wrap">${dimChart}</div>
          <div class="rs-table-wrap"><table class="rs-table">
            <thead><tr><th>分组</th><th>样本</th><th>1日Δ中位</th><th>5日Δ中位</th><th>20日Δ中位</th></tr></thead>
            <tbody>${rows}</tbody>
          </table></div>
        </div>`;
      }).join('');
      const lf = it.latestFactors || {};
      return `<div class="an-item">
        <div class="an-head"><strong>${esc(it.shortName)}</strong><span class="an-code">${esc(it.code)}</span><span class="rs-muted">条件样本 ${it.rowsCount} 天${lf.d ? ` · 最新 ${esc(lf.d)}：溢价 ${num(lf.premiumPct)}% · 动量 ${num(lf.mom5Pct)}% · 前晚QQQ ${num(lf.qqqPrevPct)}% · 汇率 ${num(lf.fxPrevPct)}%` : ''}</span></div>
        ${modelHtml}
        <div class="rs-dims">${dimsHtml}</div>
      </div>`;
    }).join('');

    const bt = res.backtest || {};
    const metricRow = (label, x) => `<tr>
      <td>${label}</td><td>${x.samples ?? 0}</td>
      <td>${x.dirAccuracyPct != null ? `${num(x.dirAccuracyPct, 1)}% (${x.dirHitCount}/${x.samples})` : '—'}</td>
      <td>${x.rangeHitRatePct != null ? `${num(x.rangeHitRatePct, 1)}% (${x.rangeHitCount}/${x.rangeSamples})` : '—'}</td>
      <td>${num(x.maePp)}</td>
      <td>${num(x.baselineMaePp)}</td>
      <td>${x.maeImprovementPp != null ? `${pp(x.maeImprovementPp)}` : '—'}</td>
    </tr>`;
    const killRows = (bt.killSignals || []).map((k) => {
      const row = (name, s) => `<tr>
        <td>${name}</td><td>${s.sampleCount ?? 0}</td>
        <td>${s.avgNext5dPricePct != null ? fs(s.avgNext5dPricePct) : '—'}</td>
        <td>${s.downRateNext5d != null ? `${num(s.downRateNext5d, 1)}%` : '—'}</td>
        <td>${s.avgNext5dPremDeltaPp != null ? pp(s.avgNext5dPremDeltaPp) : '—'}</td>
      </tr>`;
      return `<div class="rs-kill"><div class="rs-dim-title">${esc(k.shortName)} <span class="an-code">${esc(k.code)}</span></div>
        <div class="rs-table-wrap"><table class="rs-table">
          <thead><tr><th>信号</th><th>样本</th><th>后5日价格均值</th><th>后5日下跌占比</th><th>后5日Δ溢价均值</th></tr></thead>
          <tbody>${row('单日溢价降≥2pp', k.drop2pp || {})}${row('溢价≥30%', k.high30 || {})}</tbody>
        </table></div><div class="an-note">${esc(k.note || '')}</div></div>`;
    }).join('');
    const backtestHtml = `
      <div class="rs-sec">
        <div class="an-sec-title">滚动回测与预测评估（快照样本 ${bt.snapshotSampleDays ?? 0} 个交易日${bt.sufficient ? '' : `，低于 ${bt.threshold ?? 20} 日`}）</div>
        ${bt.sufficient ? '' : `<div class="an-warn">${esc(bt.note || '样本不足，仅供参考')}</div>`}
        <div class="rs-table-wrap"><table class="rs-table">
          <thead><tr><th>口径</th><th>样本</th><th>方向命中</th><th>区间覆盖</th><th>MAE(pp)</th><th>基线MAE(pp)</th><th>MAE改善</th></tr></thead>
          <tbody>${metricRow('开盘预判', bt.open || {})}${metricRow('实时预判', bt.realtime || {})}</tbody>
        </table></div>
        <div class="rs-chart-grid">
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '回测命中率（%）',
            series: [{ name: '方向命中率', color: '#38bdf8' }, { name: '区间命中率', color: '#a78bfa' }],
            groups: [
              { label: '开盘预判', sub: `n=${bt.open?.samples ?? 0}`, values: [bt.open?.dirAccuracyPct ?? null, bt.open?.rangeHitRatePct ?? null] },
              { label: '实时预判', sub: `n=${bt.realtime?.samples ?? 0}`, values: [bt.realtime?.dirAccuracyPct ?? null, bt.realtime?.rangeHitRatePct ?? null] },
            ],
            valueFmt: (v) => `${v.toFixed(1)}%`, unit: '%', height: 168,
          })}</div>
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '回测 MAE（pp，越低越好）',
            series: [{ name: 'MAE', color: '#f59e0b' }, { name: '基线MAE', color: '#94a3b8' }],
            groups: [
              { label: '开盘预判', sub: `n=${bt.open?.samples ?? 0}`, values: [bt.open?.maePp ?? null, bt.open?.baselineMaePp ?? null] },
              { label: '实时预判', sub: `n=${bt.realtime?.samples ?? 0}`, values: [bt.realtime?.maePp ?? null, bt.realtime?.baselineMaePp ?? null] },
            ],
            valueFmt: (v) => v.toFixed(2), unit: 'pp', height: 168,
          })}</div>
        </div>
        <div class="an-note">基线：开盘用隔夜 QQQ 映射误差，实时用收盘预判误差；样本不足 20 个交易日时数字仅供参考，不作模型结论。</div>
        <div class="rs-kill-charts">
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '杀溢价信号后 5 日价格均值（%）',
            series: [{ name: '单日溢价降≥2pp', color: '#38bdf8' }, { name: '溢价≥30%', color: '#f5b942' }],
            groups: (bt.killSignals || []).map((k) => ({
              label: `${k.code} ${k.shortName}`,
              sub: `n=${k.drop2pp?.sampleCount ?? 0}/${k.high30?.sampleCount ?? 0}`,
              values: [k.drop2pp?.avgNext5dPricePct ?? null, k.high30?.avgNext5dPricePct ?? null],
            })),
            valueFmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, unit: '%', height: 168,
          })}</div>
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '杀溢价信号后 5 日下跌占比（%）',
            series: [{ name: '单日溢价降≥2pp', color: '#38bdf8' }, { name: '溢价≥30%', color: '#f5b942' }],
            groups: (bt.killSignals || []).map((k) => ({
              label: `${k.code} ${k.shortName}`,
              sub: `n=${k.drop2pp?.sampleCount ?? 0}/${k.high30?.sampleCount ?? 0}`,
              values: [k.drop2pp?.downRateNext5d ?? null, k.high30?.downRateNext5d ?? null],
            })),
            valueFmt: (v) => `${v.toFixed(1)}%`, unit: '%', height: 168,
          })}</div>
        </div>
        <div class="rs-kills">${killRows}</div>
      </div>`;

    const cmp = res.compare || {};
    const sw = cmp.switchCost || {};
    const cmpRows = (cmp.rows || []).map((r) => `<tr>
      <td>${esc(r.code)} ${esc(r.shortName)}</td>
      <td>${esc(r.benchmark || '—')}</td>
      <td>${r.premiumPct != null ? `${num(r.premiumPct)}%` : r.navPremiumPct != null ? `${num(r.navPremiumPct)}%（净值溢价）` : '—'}</td>
      <td>${r.turnoverYi != null ? `${num(r.turnoverYi)}亿` : '—'}</td>
      <td>${r.turnoverRate != null ? `${num(r.turnoverRate)}%` : '—'}</td>
      <td>${esc(r.sgLabel || '—')}</td>
      <td>${r.feePct != null ? `${num(r.feePct)}%` : '未获取'}</td>
    </tr>`).join('');
    const estRows = (sw.estimates || []).map((e) => {
      if (!e.estimateAvailable) return `<div class="an-warn">${esc(e.from)} → ${esc(e.to)}：${esc(e.reason || '无法估算')}</div>`;
      return `<div class="rs-switch-box">
        <b>${esc(e.from)} → ${esc(e.to)}</b>（同基准）
        <span>高溢价 ${num(e.highPremiumPct)}% vs 低溢价 ${num(e.lowPremiumPct)}% · 溢价差 <b>${num(e.premiumGapPp)}pp</b> · 假设双边成本 <b>${num(e.assumedCostPct)}%</b> · 扣成本后理论优势 <b>${pp(e.netAdvantagePp)}</b> · 盈亏平衡溢价差 ${num(e.breakevenGapPp)}pp</span>
      </div>`;
    }).join('');
    const as = sw.assumptions || {};
    const compareHtml = `
      <div class="rs-sec">
        <div class="an-sec-title">替代 ETF 对比与切换成本</div>
        <div class="rs-table-wrap"><table class="rs-table">
          <thead><tr><th>标的</th><th>基准</th><th>溢价</th><th>成交额</th><th>换手率</th><th>申赎</th><th>费率</th></tr></thead>
          <tbody>${cmpRows}</tbody>
        </table></div>
        <div class="rs-compare-charts">
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '替代 ETF 溢价对比（%）',
            series: [{ name: '溢价', color: '#f5b942' }],
            groups: (cmp.rows || []).map((r) => ({ label: `${r.code} ${r.shortName}`, sub: r.benchmark || '', values: [r.premiumPct != null ? r.premiumPct : (r.navPremiumPct != null ? r.navPremiumPct : null)] })),
            valueFmt: (v) => `${v.toFixed(2)}%`, unit: '%', height: 168,
          })}</div>
          <div class="rs-chart-wrap">${buildBarChartSvg({
            title: '替代 ETF 成交额对比（亿元）',
            series: [{ name: '成交额', color: '#38bdf8' }],
            groups: (cmp.rows || []).map((r) => ({ label: `${r.code} ${r.shortName}`, sub: r.sgLabel || '', values: [r.turnoverYi ?? null] })),
            valueFmt: (v) => `${v.toFixed(2)}`, unit: '亿', height: 168,
          })}</div>
        </div>
        <div class="an-note">费率：${esc((cmp.rows || [])[0]?.feeNote || '费率未获取')}。切换成本为假设：双边佣金 ${num(as.commissionRoundTripPct)}% + 双边滑点 ${num(as.slippageRoundTripPct)}%，合计 ${num(sw.roundTripPct)}%；非交易建议。</div>
        ${estRows}
        ${sw.crossBenchmark ? `<div class="an-warn">${esc(sw.crossBenchmark.note || '跨基准不可直接切换')}</div>` : ''}
      </div>`;

    box.innerHTML = `<div class="an-top">
        <div class="an-meta">研究模块 ${esc(res.modelVersion || '')} · 条件统计基于官方净值事后溢价未来 1/5/20 日变化（Δ 溢价，pp） · ${esc(cond.note || '')}</div>
        ${res.staleFrom ? `<div class="an-warn">K线数据源异常，研究统计沿用 ${esc(res.staleFrom)} 上次成功结果</div>` : ''}
        <div class="an-note">所有概率仅在滚动样本外检验通过后展示；未通过则只显示检验指标与原因。回测快照不足 20 个交易日时明确标注「样本不足，仅供参考」。</div>
      </div>
      ${items}
      ${backtestHtml}
      ${compareHtml}`;
  }

  function renderCards(etfs) {
    const grid = $('etfCardsGrid');
    if (!grid || !Array.isArray(etfs)) return;
    grid.innerHTML = etfs.map((e) => {
      const pv = premVal(e);
      const pCls = premCls(pv);
      const pStr = premTxtOf(e);
      const isAct = activeCardCode === e.code;
      const q = e.quality || {};
      const iopvLabel = '参考净值 IOPV';
      const iopvValue = e.iopvSource === 'eastmoney' ? `¥${fmtP(e.iopvDisplay)}` : '—';
      const warnHtml = (q.warnings || []).length
        ? `<div class="etf-q-warn" style="margin-top:8px;font-size:11px;line-height:1.5;color:#f5b942">⚠ ${esc((q.warnings || []).join('；'))}</div>`
        : '';
      return `
        <div class="card liq-card etf-card${isAct ? ' active' : ''}" data-code="${esc(e.code)}" title="点击展开/收起 K 线走势图">
          <div class="etf-card-head">
            <div>
              <div class="etf-card-title">${esc(e.name)}</div>
              <div class="etf-card-code">${esc(e.code)} · ${esc(e.benchmark)}</div>
            </div>
            <span class="etf-prem-badge ${pCls}">${esc(pStr)}</span>
          </div>
          <div class="etf-price-row">
            <span class="etf-price">¥${fmtP(e.price)}</span>
            <span class="etf-chg ${toneCls(e.chgPct)}">${pctStr(e.chgPct, 2)}</span>
            <span class="etf-kline-hint">${isAct ? '收起 K 线 ▴' : '点击看 K 线 ▾'}</span>
          </div>
          <div class="etf-meta-grid">
            <div class="etf-meta-item"><span class="k">${esc(iopvLabel)}</span><span class="v">${iopvValue}</span></div>
            <div class="etf-meta-item"><span class="k">官方净值 (${esc(e.navDate || '--')})</span><span class="v">¥${fmtP(e.nav)}${e.navPremiumPct != null && e.premiumPct == null ? ` <em style="font-size:11px;font-style:normal;color:#f5b942">净值溢价 ${e.navPremiumPct >= 0 ? '+' : ''}${e.navPremiumPct.toFixed(2)}%</em>` : ''}</span></div>
            <div class="etf-meta-item"><span class="k">成交额 / 20日均</span><span class="v">${fmtYi(e.turnoverYi)} / ${fmtYi(e.avg20AmtYi)}</span></div>
            <div class="etf-meta-item"><span class="k">换手率 / 量比</span><span class="v">${e.turnoverRate != null ? e.turnoverRate.toFixed(2) + '%' : '—'} / ${e.volRatio != null ? e.volRatio.toFixed(2) + '×' : '—'}</span></div>
          </div>
          <div class="etf-status-row">
            <span class="etf-tag ${sgStateCls(e.sgState)}" title="F10 原文：${esc(e.sgzt || '—')}">申购：${esc(e.sgLabel || SG_STATE_LABEL[e.sgState] || '—')}</span>
            <span class="etf-tag ${sgStateCls(e.shState)}" title="F10 原文：${esc(e.shzt || '—')}">赎回：${esc(e.shLabel || '—')}</span>
            <span class="etf-tag neutral">近30日暂停 ${e.paused30d} 天</span>
          </div>
          ${warnHtml}
        </div>
      `;
    }).join('');
  }

  function renderKlinePanel() {
    const panel = $('etfKlinePanel');
    const wrap = $('etfKlineWrap');
    const title = $('etfKlineTitle');
    if (!panel || !wrap) return;
    panel.hidden = !activeCardCode;
    if (!activeCardCode || !state) return;
    const target = (state.etfs || []).find((e) => e.code === activeCardCode);
    if (!target || !Array.isArray(target.hist) || target.hist.length < 2) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无 K 线历史数据</div>';
      return;
    }
    if (title) title.textContent = `${target.name}（${target.code}）日线走势与成交额`;
    // 现场补算 MA20 / MA60
    const histWithMa = target.hist.map((p, i, arr) => {
      const avg = (n) => {
        if (i + 1 < n) return null;
        let sum = 0;
        for (let k = i - n + 1; k <= i; k++) sum += arr[k].v;
        return Math.round((sum / n) * 10000) / 10000;
      };
      return { d: p.d, v: p.v, m20: avg(20), m60: avg(60) };
    });
    let volSync = null;
    const renderVolSub = (startDate, endDate) => {
      const volWrap = $('etfVolWrap');
      if (!volWrap) return;
      let vPts = target.hist;
      if (startDate && endDate) {
        const f = vPts.filter((p) => p.d >= startDate && p.d <= endDate);
        if (f.length >= 2) vPts = f;
      } else if (klineMonths > 0 && vPts.length > 2) {
        const lastMs = Date.parse(vPts[vPts.length - 1].d + 'T00:00:00Z');
        const fromMs = lastMs - klineMonths * 30.44 * 86400000;
        const f = vPts.filter((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
        if (f.length >= 2) vPts = f;
      }
      const W = Math.max(640, Math.round(volWrap.clientWidth || 1000));
      const H = 104, L = 60, R = 18, T = 14, B = 20;
      const plotW = W - L - R, plotH = H - T - B, baseY = T + plotH;
      const maxAmt = Math.max(...vPts.map((p) => p.amtYi || 0), 0.1) * 1.15;
      const step = plotW / vPts.length;
      const barW = Math.max(2, Math.min(10, step * 0.68));
      const Y = (v) => T + (1 - v / maxAmt) * plotH;
      const xs = [];
      const bars = vPts.map((p, i) => {
        const amt = p.amtYi || 0;
        const up = i > 0 ? p.v >= vPts[i - 1].v : (p.open ? p.v >= p.open : true);
        const cx = L + step * (i + 0.5);
        xs.push(cx);
        const y = Y(amt);
        const h = Math.max(1, baseY - y);
        return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${up ? 'rgba(248,113,113,0.72)' : 'rgba(52,211,153,0.72)'}"/>`;
      }).join('');
      const midAmt = maxAmt / 2;
      const midY = Y(midAmt).toFixed(1);
      volWrap.innerHTML = `<div class="etf-vol-head">每日成交额（亿元 · 红涨绿跌） · 峰值 ${maxAmt.toFixed(1)} 亿</div>
        <div class="liq-chart-box">
          <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
            <line x1="${L}" x2="${W - R}" y1="${T}" y2="${T}" stroke="rgba(148,163,184,0.1)" stroke-dasharray="3,3"/>
            <line x1="${L}" x2="${W - R}" y1="${midY}" y2="${midY}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="3,3"/>
            <line x1="${L}" x2="${W - R}" y1="${baseY}" y2="${baseY}" stroke="rgba(148,163,184,0.25)"/>
            <text x="${L - 8}" y="${T + 6}" text-anchor="end" fill="#64748b" font-size="10">${maxAmt.toFixed(1)}亿</text>
            <text x="${L - 8}" y="${Number(midY) + 3.5}" text-anchor="end" fill="#64748b" font-size="10">${midAmt.toFixed(1)}亿</text>
            <text x="${L - 8}" y="${baseY}" text-anchor="end" fill="#64748b" font-size="10">0</text>
            ${bars}
            <line class="liq-chart-guide" x1="0" x2="0" y1="${T}" y2="${baseY}" stroke="#94a3b8" stroke-dasharray="3,3" opacity="0"/>
            <rect class="liq-hit" x="${L}" y="${T}" width="${plotW}" height="${plotH}" fill="transparent"/>
          </svg>
          <div class="chart-tip"></div>
        </div>`;
      const volBox = volWrap.querySelector('.liq-chart-box');
      if (window.UIKit && UIKit.bindCrosshair) {
        UIKit.bindCrosshair(volBox, {
          W,
          xs,
          onIndex: (i) => {
            const p = vPts[i];
            if (!p) return '';
            const chg = i > 0 && vPts[i - 1].v > 0 ? ((p.v / vPts[i - 1].v) - 1) * 100 : null;
            const chgHtml = chg != null ? ` <span class="${toneCls(chg)}">${pctStr(chg, 2)}</span>` : '';
            return `<div class="tt-date">${esc(p.d)}</div><div>成交额：<b>${fmtYi(p.amtYi)}</b></div><div>收盘：¥${fmtP(p.v)}${chgHtml}</div>`;
          },
        });
      }
      volSync = {
        showAtDate: (d) => {
          const i = vPts.findIndex((p) => p.d === d);
          if (i < 0 || !volBox) return;
          const guide = volBox.querySelector('.liq-chart-guide');
          const tip = volBox.querySelector('.chart-tip');
          const svg = volBox.querySelector('svg');
          if (!guide || !tip || !svg) return;
          const sx = xs[i];
          guide.setAttribute('x1', sx.toFixed(1));
          guide.setAttribute('x2', sx.toFixed(1));
          guide.setAttribute('opacity', '0.5');
          const p = vPts[i];
          const chg = i > 0 && vPts[i - 1].v > 0 ? ((p.v / vPts[i - 1].v) - 1) * 100 : null;
          const chgHtml = chg != null ? ` <span class="${toneCls(chg)}">${pctStr(chg, 2)}</span>` : '';
          tip.innerHTML = `<div class="tt-date">${esc(p.d)}</div><div>成交额：<b>${fmtYi(p.amtYi)}</b></div><div>收盘：¥${fmtP(p.v)}${chgHtml}</div>`;
          tip.classList.add('show');
          const rectW = svg.getBoundingClientRect().width || W;
          const tipW = tip.offsetWidth || 150;
          tip.style.left = Math.max(tipW / 2 + 2, Math.min(rectW - tipW / 2 - 2, (sx / W) * rectW)) + 'px';
          tip.style.top = '18px';
        },
        hide: () => {
          if (!volBox) return;
          const guide = volBox.querySelector('.liq-chart-guide');
          const tip = volBox.querySelector('.chart-tip');
          if (guide) guide.setAttribute('opacity', '0');
          if (tip) tip.classList.remove('show');
        },
      };
    };

    const klineOpts = {
      rangeMonths: klineMonths,
      overlayQQQ: showQqq,
      qqq: showQqq ? (state.qqqHist || null) : null,
      unit: '',
      digits: 3,
      showDailyChg: true,
      height: 240,
      onBrushChange: (sd, ed) => renderVolSub(sd, ed),
      onHoverDate: (d) => { if (volSync) volSync.showAtDate(d); },
      onLeave: () => { if (volSync) volSync.hide(); },
    };
    renderDetailChart(wrap, { label: `${target.code} ${target.shortName}`, hist: histWithMa }, klineOpts);

    renderVolSub(null, null);
  }

  function renderCompare() {
    const wrap = $('etfCompareWrap');
    const titleEl = $('etfCompareTitle');
    if (titleEl) titleEl.textContent = showQqq ? '三只纳指 ETF vs QQQ 归一化累计涨跌对比' : '三只纳指 ETF 归一化累计涨跌对比';
    if (!state || !wrap) return;
    const series = [];
    if (showQqq && Array.isArray(state.qqqHist) && state.qqqHist.length >= 2) {
      series.push({ key: 'QQQ', label: 'QQQ（纳指100）', shortLabel: 'QQQ', color: '#f87171', width: 2.0, prefix: '$', hist: state.qqqHist });
    }
    for (const e of state.etfs || []) {
      if (Array.isArray(e.hist) && e.hist.length >= 2) {
        series.push({ key: e.code, label: `${e.code} ${e.shortName}`, shortLabel: e.shortName, color: e.color, width: 1.8, prefix: '¥', hist: e.hist });
      }
    }
    renderCompareChart(wrap, series, {
      rangeMonths: compareMonths,
      H: 250,
      showLegend: true,
      ariaLabel: '三只纳指ETF与QQQ归一化累计涨跌对比',
    });
  }

  function renderMultiLineChart({ wrap, seriesList, months, unit, customRange, onBrush }) {
    if (!state || !wrap) return;
    const valid = seriesList.filter((s) => Array.isArray(s.pts) && s.pts.length >= 2);
    if (!valid.length) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无足够历史数据</div>';
      return;
    }
    const refHist = valid[0].pts;
    let sIdx = 0, eIdx = refHist.length - 1;
    if (customRange) {
      sIdx = Math.max(0, Math.min(refHist.length - 2, customRange.s));
      eIdx = Math.max(sIdx + 1, Math.min(refHist.length - 1, customRange.e));
    } else if (months > 0) {
      const lastMs = Date.parse(refHist[refHist.length - 1].d + 'T00:00:00Z');
      const fromMs = lastMs - months * 30.44 * 86400000;
      const found = refHist.findIndex((p) => Date.parse(p.d + 'T00:00:00Z') >= fromMs);
      sIdx = found >= 0 ? Math.min(found, refHist.length - 2) : 0;
    }
    const startD = refHist[sIdx]?.d || '', endD = refHist[eIdx]?.d || '9999-12-31';
    const winList = valid.map((s) => ({ ...s, win: s.pts.filter((p) => p.d >= startD && p.d <= endD) })).filter((s) => s.win.length >= 2);
    if (!winList.length) return;

    const qWin = showQqq && Array.isArray(state.qqqHist) ? state.qqqHist.filter((p) => p.d >= startD && p.d <= endD) : [];
    const hasQ = qWin.length >= 2;
    const W = Math.max(640, Math.round(wrap.clientWidth || 1000));
    const H = 250, L = 56, R = hasQ ? 58 : 18, T = 16, B = 28;
    const refPts = winList[0].win;
    const t0 = Date.parse(refPts[0].d + 'T00:00:00Z'), t1 = Date.parse(refPts[refPts.length - 1].d + 'T00:00:00Z');
    const allV = winList.flatMap((s) => s.win.map((p) => p.v));
    let min = Math.min(...allV), max = Math.max(...allV);
    if (max === min) { max += 1; min -= 1; }
    const pad = (max - min) * 0.08; min -= pad; max += pad;
    const X = (t) => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
    const Y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
    const pathOf = (pts) => pts.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');

    let qLine = '', qTicks = '', qp = null;
    if (hasQ) {
      const base = qWin[0].v;
      qp = qWin.map((p) => ({ d: p.d, close: p.v, cum: base ? (p.v / base - 1) * 100 : 0 }));
      let cmin = Math.min(...qp.map((x) => x.cum)), cmax = Math.max(...qp.map((x) => x.cum));
      if (cmax === cmin) { cmax += 1; cmin -= 1; }
      const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
      const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
      qLine = qp.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
      qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
    }

    let stage = wrap.querySelector(':scope > .ui-chart-stage');
    if (!stage || !customRange) {
      wrap.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = wrap.querySelector(':scope > .ui-chart-stage');
    }
    stage.innerHTML = `<div class="liq-chart-box">
      <div class="liq-chart-legend">
        ${winList.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.label)}</span>`).join('')}
        ${hasQ ? '<span><i class="cum"></i>QQQ 累计涨跌（右轴）</span>' : ''}
      </div>
      <svg class="liq-chart" viewBox="0 0 ${W} ${H}">
        ${[max, (max + min) / 2, min].map((v) => {
          const y = Y(v).toFixed(1);
          return `<line x1="${L}" y1="${y}" x2="${W - R}" y2="${y}" class="liq-chart-grid"/>
            <text x="${L - 8}" y="${Number(y) + 3.5}" text-anchor="end" class="liq-chart-ytick">${v.toFixed(1)}${esc(unit)}</text>`;
        }).join('')}
        ${qLine ? `<path d="${qLine}" class="liq-chart-qqq-cum"/>` : ''}
        ${winList.map((s) => `<path d="${pathOf(s.win)}" fill="none" stroke="${s.color}" stroke-width="1.9" opacity="0.95"/>`).join('')}
        <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${refPts[0].d.slice(0, 7)}</text>
        <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${refPts[refPts.length - 1].d.slice(0, 7)}</text>
        ${qTicks}
        <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${H - B}" opacity="0"/>
        <rect class="liq-hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    const xs = refPts.map((p) => X(Date.parse(p.d + 'T00:00:00Z')));
    const maps = winList.map((s) => ({ name: s.shortName, color: s.color, m: new Map(s.win.map((p) => [p.d, p.v])) }));
    const qMap = qp ? new Map(qp.map((p) => [p.d, p])) : null;
    if (window.UIKit && UIKit.bindCrosshair) {
      UIKit.bindCrosshair(stage.querySelector('.liq-chart-box'), {
        W,
        xs,
        onIndex: (i) => {
          const d = refPts[i].d;
          const rows = maps.map((mp) => {
            const v = mp.m.get(d);
            return v != null ? `<div class="tt-row"><span class="tt-dot" style="background:${mp.color}"></span>${esc(mp.name)}：<b>${v >= 0 ? '+' : ''}${v.toFixed(2)}${esc(unit)}</b></div>` : '';
          }).join('');
          const qpt = qMap ? qMap.get(d) : null;
          const qHtml = qpt ? `<div class="tt-row"><span class="tt-dot" style="background:#f87171"></span>QQQ：$${qpt.close.toFixed(2)}（${qpt.cum >= 0 ? '+' : ''}${qpt.cum.toFixed(1)}%）</div>` : '';
          return `<div class="tt-date">${d}</div>${rows}${qHtml}`;
        },
      });
    }
    if (!customRange && refHist.length > 4 && window.UIKit && UIKit.mountTimeBrush) {
      UIKit.mountTimeBrush(wrap, {
        dates: refHist.map((p) => p.d),
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: onBrush,
      });
    }
  }

  function renderPremChart(customRange = null) {
    const titleEl = $('etfPremTitle');
    if (titleEl) titleEl.textContent = '官方净值溢价（事后口径）历史走势 (%)';
    if (!state) return;
    const noteEl = $('etfPremNote');
    if (noteEl) {
      const meta = state.etfs?.[0]?.premHistMeta;
      const days = Math.max(0, ...(state.etfs || []).map((e) => (e.closeIopvPremHist || []).length));
      noteEl.textContent = (meta && meta.note ? meta.note : '收盘价 ÷ 最近已知官方净值，NAV_T 含 T 日美股，存在前视偏差。')
        + ` · 真实收盘 IOPV 溢价已按交易日快照累积 ${days} 天（上线后逐日累积，不补造历史）`;
    }
    const list = (state.etfs || []).filter((e) => premCodes.has(e.code)).map((e) => ({
      shortName: e.shortName,
      label: `${e.shortName} 官方净值溢价（事后）`,
      color: e.color,
      pts: e.premHist || [],
    }));
    renderMultiLineChart({
      wrap: $('etfPremWrap'),
      seriesList: list,
      months: premMonths,
      unit: '%',
      customRange,
      onBrush: (ns, ne) => renderPremChart({ s: ns, e: ne }),
    });
  }

  function renderFlowCompareChart(customRange = null) {
    if (!state) return;
    const list = (state.etfs || []).filter((e) => flowCodes.has(e.code)).map((e) => ({
      shortName: e.shortName,
      label: `${e.shortName} 净申赎（估算）`,
      color: e.color,
      pts: (e.flowHist || []).map((f) => ({ d: f.d, v: f.netAmtYiEst })),
    }));
    renderMultiLineChart({
      wrap: $('etfFlowCompareWrap'),
      seriesList: list,
      months: flowMonths,
      unit: '亿',
      customRange,
      onBrush: (ns, ne) => renderFlowCompareChart({ s: ns, e: ne }),
    });
  }

  function renderSrPanel() {
    const panel = $('etfSrPanel');
    const wrap = $('etfSrWrap');
    const title = $('etfSrTitle');
    if (!panel || !wrap) return;
    panel.hidden = !activeSrCode;
    if (!activeSrCode || !state) return;
    const target = (state.etfs || []).find((e) => e.code === activeSrCode);
    const list = (target?.flowHist || []).slice(-60);
    if (!target || list.length < 2) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无每日申购/赎回资金流数据</div>';
      return;
    }
    const fmtFlow = (v) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}亿`);
    if (title) {
      title.innerHTML = `${esc(target.name)}（${esc(target.code)}）近 ${list.length} 日净申购 / 净赎回（亿元 · 估算）`
        + ` <span style="font-size:12px;font-weight:500;color:#94a3b8;margin-left:8px">总份额(估算) ${target.latestSharesYi != null ? target.latestSharesYi.toFixed(1) + '亿份' : '—'} · 近5日 <b class="${toneCls(target.net5dAmtYiEst)}">${target.net5dIncomplete ? '样本不完整' : fmtFlow(target.net5dAmtYiEst)}</b> · 近20日 <b class="${toneCls(target.net20dAmtYiEst)}">${target.net20dIncomplete ? '样本不完整' : fmtFlow(target.net20dAmtYiEst)}</b> · 份额由成交量÷换手率反推，金额按官方净值估算</span>`;
    }

    const W = Math.max(640, Math.round(wrap.clientWidth || 1000));
    const H = 190, L = 60, R = 18, T = 16, B = 28;
    const plotW = W - L - R, plotH = H - T - B;
    const maxAbs = Math.max(...list.map((p) => Math.abs(p.anomaly ? 0 : (p.netAmtYiEst || 0))), 0.5) * 1.15;
    const Y = (v) => T + (1 - (v + maxAbs) / (2 * maxAbs)) * plotH;
    const zeroY = Y(0);
    const step = plotW / list.length;
    const barW = Math.max(3, Math.min(14, step * 0.68));
    const xs = [];

    const bars = list.map((p, i) => {
      const v = p.anomaly ? 0 : (p.netAmtYiEst || 0);
      const cx = L + step * (i + 0.5);
      xs.push(cx);
      const y = v >= 0 ? Y(v) : zeroY;
      const h = Math.max(1, Math.abs(Y(v) - zeroY));
      const fill = p.anomaly ? 'rgba(148,163,184,0.35)' : v >= 0 ? 'rgba(248,113,113,0.78)' : 'rgba(52,211,153,0.78)';
      return `<rect x="${(cx - barW / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="1.5" fill="${fill}"/>`;
    }).join('');

    wrap.innerHTML = `<div class="liq-chart-box">
      <div class="liq-chart-legend">
        <span><i style="background:#f87171"></i>净申购流入（亿元）</span>
        <span><i style="background:#34d399"></i>净赎回流出（亿元）</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
        <line x1="${L}" x2="${W - R}" y1="${T}" y2="${T}" stroke="rgba(148,163,184,0.1)" stroke-dasharray="3,3"/>
        <line x1="${L}" x2="${W - R}" y1="${zeroY.toFixed(1)}" y2="${zeroY.toFixed(1)}" stroke="rgba(148,163,184,0.35)"/>
        <line x1="${L}" x2="${W - R}" y1="${(T + plotH).toFixed(1)}" y2="${(T + plotH).toFixed(1)}" stroke="rgba(148,163,184,0.1)" stroke-dasharray="3,3"/>
        <text x="${L - 8}" y="${T + 6}" text-anchor="end" fill="#f87171" font-size="10">+${maxAbs.toFixed(1)}亿</text>
        <text x="${L - 8}" y="${(zeroY + 3.5).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="10">0</text>
        <text x="${L - 8}" y="${(T + plotH).toFixed(1)}" text-anchor="end" fill="#34d399" font-size="10">-${maxAbs.toFixed(1)}亿</text>
        ${bars}
        <text x="${L}" y="${H - 8}" class="liq-chart-xtick">${list[0].d}</text>
        <text x="${W - R}" y="${H - 8}" text-anchor="end" class="liq-chart-xtick">${list[list.length - 1].d}</text>
        <line class="liq-chart-guide" x1="0" y1="${T}" x2="0" y2="${T + plotH}" opacity="0"/>
        <rect class="liq-hit" x="${L}" y="${T}" width="${plotW}" height="${plotH}" fill="transparent" style="cursor:crosshair"/>
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    if (window.UIKit && UIKit.bindCrosshair) {
      UIKit.bindCrosshair(wrap.querySelector('.liq-chart-box'), {
        W,
        xs,
        onIndex: (i) => {
          const p = list[i];
          if (!p) return '';
          if (p.anomaly === 'paused_but_positive') {
            return `<div class="tt-date">${esc(p.d)}</div>`
              + `<div style="color:#f5b942">估算异常·待核对：暂停申购/仅场内交易日出现正净申购估算（${p.netSharesYiEst >= 0 ? '+' : ''}${p.netSharesYiEst.toFixed(2)}亿份）</div>`
              + `<div>当日总份额(估算)：${p.sharesYiEst != null ? p.sharesYiEst.toFixed(2) + ' 亿份' : '—'}</div>`;
          }
          const type = p.netAmtYiEst >= 0 ? '净申购(估算)' : '净赎回(估算)';
          return `<div class="tt-date">${esc(p.d)}</div>`
            + `<div>${type}：<b class="${toneCls(p.netAmtYiEst)}">${fmtFlow(p.netAmtYiEst)}</b>（${p.netSharesYiEst >= 0 ? '+' : ''}${p.netSharesYiEst.toFixed(2)}亿份）</div>`
            + `<div>当日总份额(估算)：${p.sharesYiEst != null ? p.sharesYiEst.toFixed(2) + ' 亿份' : '—'}</div>`;
        },
      });
    }
  }

  function renderTable(etfs) {
    const body = $('etfTableBody');
    if (!body || !Array.isArray(etfs)) return;
    body.innerHTML = etfs.map((e) => {
      const pv = premVal(e);
      const q = e.quality || {};
      const iopvCell = e.iopvSource === 'eastmoney'
        ? `¥${fmtP(e.iopvDisplay)}<div style="font-size:11px;color:#64748b">东财 IOPV · 净值 ¥${fmtP(e.nav)} (${esc(e.navDate || '--')})</div>`
        : `—<div style="font-size:11px;color:#f5b942">IOPV 缺失 · 官方净值 ¥${fmtP(e.nav)} (${esc(e.navDate || '--')})</div>`;
      const premCell = e.premiumPct != null
        ? `<span class="etf-prem-badge ${premCls(e.premiumPct)}">${(e.premiumPct >= 0 ? '+' : '') + e.premiumPct.toFixed(2)}%</span>`
        : `<span class="etf-prem-badge ${premCls(e.navPremiumPct)}">${e.navPremiumPct != null ? '净值溢价 ' + (e.navPremiumPct >= 0 ? '+' : '') + e.navPremiumPct.toFixed(2) + '%' : '—'}</span>`;
      return `
      <tr class="etf-tr-click${activeSrCode === e.code ? ' active' : ''}" data-code="${esc(e.code)}" title="点击展开/收起每日申购赎回折线图">
        <td><strong>${esc(e.name)}</strong><div style="font-size:11px;color:#64748b">${esc(e.code)} · ${esc(e.benchmark)}</div></td>
        <td><strong>¥${fmtP(e.price)}</strong><div class="${toneCls(e.chgPct)}" style="font-size:11px">${pctStr(e.chgPct, 2)}</div></td>
        <td>${iopvCell}</td>
        <td>${premCell}${pv == null ? '' : `<div style="font-size:11px;color:#64748b">${q.usableForForecast ? '可参与预判' : '不参与预判'}</div>`}</td>
        <td><strong>${fmtYi(e.turnoverYi)}</strong><div style="font-size:11px;color:#64748b">20日均 ${fmtYi(e.avg20AmtYi)} (${e.amtMultiple != null ? e.amtMultiple.toFixed(2) + '×' : '—'})</div></td>
        <td>${e.turnoverRate != null ? e.turnoverRate.toFixed(2) + '%' : '—'}<div style="font-size:11px;color:#64748b">量比 ${e.volRatio != null ? e.volRatio.toFixed(2) + '×' : '—'}</div></td>
        <td><span class="etf-tag ${sgStateCls(e.sgState)}" title="F10 原文：${esc(e.sgzt || '—')}">${esc(e.sgLabel || SG_STATE_LABEL[e.sgState] || '—')}</span><div style="font-size:11px;color:#64748b">额度：PCF 未获取</div></td>
        <td>${esc(e.shLabel || e.shzt || '—')}<div style="font-size:11px;color:#64748b">近30日暂停 ${e.paused30d} 天 / 限购 ${e.limited30d} 天</div></td>
      </tr>
    `;
    }).join('');
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (livePill && liveText) {
      livePill.className = data.stale ? 'live-pill stale' : 'live-pill ok';
      liveText.textContent = data.stale ? '缓存回退' : 'LIVE · 15 分钟更新';
    }
    if (data.updatedAt && $('asof')) {
      $('asof').textContent = `更新 ${new Date(data.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`;
    }
    const errBanner = $('errBanner');
    if (errBanner) {
      if (Array.isArray(data.errors) && data.errors.length) {
        errBanner.hidden = false;
        errBanner.textContent = '部分数据源异常：' + data.errors.join(' | ');
      } else {
        errBanner.hidden = true;
      }
    }
    const qBanner = $('etfQualityBanner');
    if (qBanner) {
      const warns = (data.etfs || []).filter((e) => (e.quality?.warnings || []).length)
        .map((e) => `${e.code} ${e.shortName}：${e.quality.warnings.join('；')}`);
      if (warns.length) {
        qBanner.hidden = false;
        qBanner.textContent = '数据质量提示：' + warns.join(' | ');
      } else {
        qBanner.hidden = true;
      }
    }
    renderTicker(data.etfs || [], data.forecast?.live);
    renderVerdict(data.verdict);
    renderForecast(data.forecast, data.review, data.etfs || []);
    renderKill5d(data.analytics);
    renderAnalytics(data.analytics);
    renderResearch(data.research);
    renderCards(data.etfs || []);
    renderKlinePanel();
    renderCompare();
    renderPremChart();
    renderFlowCompareChart();
    renderTable(data.etfs || []);
    renderSrPanel();
    if (typeof window.refreshEtfPeers === 'function') window.refreshEtfPeers(false, data);
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/etf' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      if (!force && window.EtfPackCache && typeof window.EtfPackCache.setApi === 'function') {
        try { window.EtfPackCache.setApi(data); } catch (e) {}
      }
      renderAll(data);
      return data;
    } catch (e) {
      const errBanner = $('errBanner');
      if (errBanner) { errBanner.hidden = false; errBanner.textContent = '加载失败：' + (e.message || e); }
      return null;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  if ($('refreshBtn')) $('refreshBtn').addEventListener('click', () => load(true));
  if ($('qqqToggle')) {
    $('qqqToggle').addEventListener('click', () => {
      showQqq = !showQqq;
      $('qqqToggle').setAttribute('aria-pressed', String(showQqq));
      renderKlinePanel();
      renderCompare();
      renderPremChart();
      renderFlowCompareChart();
    });
  }
  $('etfCardsGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.etf-card[data-code]');
    if (!card) return;
    const code = card.dataset.code;
    activeCardCode = activeCardCode === code ? null : code;
    if (state) renderCards(state.etfs || []);
    renderKlinePanel();
  });
  $('etfKlineClose').addEventListener('click', () => {
    activeCardCode = null;
    if (state) renderCards(state.etfs || []);
    renderKlinePanel();
  });
  $('etfKlineRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    klineMonths = Number(b.dataset.m) || 0;
    $('etfKlineRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderKlinePanel();
  });
  $('etfCompareRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    compareMonths = Number(b.dataset.m) || 0;
    $('etfCompareRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderCompare();
  });
  const toggleMulti = (set, container, cb) => {
    container.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-code]');
      if (!b) return;
      const code = b.dataset.code;
      if (set.has(code)) {
        if (set.size <= 1) return; // 至少保留 1 个
        set.delete(code);
      } else {
        set.add(code);
      }
      container.querySelectorAll('button[data-code]').forEach((x) => {
        x.classList.toggle('active', set.has(x.dataset.code));
      });
      cb();
    });
  };
  toggleMulti(premCodes, $('etfPremCode'), () => renderPremChart());
  toggleMulti(flowCodes, $('etfFlowCode'), () => renderFlowCompareChart());
  $('etfFlowRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    flowMonths = Number(b.dataset.m) || 0;
    $('etfFlowRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderFlowCompareChart();
  });
  $('etfPremRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    premMonths = Number(b.dataset.m) || 0;
    $('etfPremRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderPremChart();
  });
  $('etfTableBody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-code]');
    if (!tr) return;
    const code = tr.dataset.code;
    activeSrCode = activeSrCode === code ? null : code;
    if (state) renderTable(state.etfs || []);
    renderSrPanel();
  });
  $('etfSrClose').addEventListener('click', () => {
    activeSrCode = null;
    if (state) renderTable(state.etfs || []);
    renderSrPanel();
  });

  // 整点对齐自动刷新：每小时 :00/:15/:30/:45 后 15 秒拉取，避开服务端采集窗口
  const REFRESH_STEP_MS = 15 * 60 * 1000;
  const REFRESH_OFFSET_MS = 15 * 1000;
  let refreshTimer = null;
  async function refreshFromSchedule(attempt = 0) {
    const data = await load(false);
    const stale = !data || data.stale || !data.updatedAt;
    if (stale && attempt < 3) {
      await new Promise((r) => setTimeout(r, 10 * 1000));
      return refreshFromSchedule(attempt + 1);
    }
    return data;
  }
  function scheduleNextRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    const now = Date.now();
    const next = (Math.floor(now / REFRESH_STEP_MS) + 1) * REFRESH_STEP_MS + REFRESH_OFFSET_MS;
    refreshTimer = setTimeout(async () => {
      await refreshFromSchedule();
      scheduleNextRefresh();
    }, Math.max(0, next - now));
  }
  refreshFromSchedule().finally(scheduleNextRefresh);
})();
