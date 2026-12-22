'use strict';

(function (global) {
  const { $, esc, pctStr, toneCls, renderCompareChart, renderDetailChart } = global.UIKit;
  const UIKit = global.UIKit || {};
  const { fmtP, fmtYi } = global.EtfFormat;

  function renderKlinePanel({ state, activeCardCode, klineMonths, showQqq }) {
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

  function renderCompare(state, showQqq, compareMonths) {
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

  function renderMultiLineChart({ wrap, seriesList, months, unit, customRange, onBrush, showQqq, qqqHist }) {
    if (!wrap) return;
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

    const CZ = window.ChartZoom;
    const baseWin = winList[0].win;
    const baseKey = `etfmulti:${refHist.length}:${startD}:${endD}:${valid.map((s) => s.code || s.label).join(',')}`;
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const baseCount = baseWin.length;
    const xView = CZ ? CZ.view(baseCount, czState, 6) : { vs: 0, ve: baseCount - 1, span: baseCount, zoom: 1 };
    const viewStartD = baseWin[xView.vs]?.d || startD;
    const viewEndD = baseWin[xView.ve]?.d || endD;
    const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
    const clipPts = (pts) => {
      let a = pts.findIndex((p) => p.d >= viewStartD);
      if (a < 0) a = Math.max(0, pts.length - 1);
      else if (a > 0) a -= 1;
      let b = pts.length - 1;
      for (let k = pts.length - 1; k >= 0; k--) {
        if (pts[k].d <= viewEndD) { b = k; break; }
      }
      if (b < pts.length - 1) b += 1;
      return pts.slice(a, b + 1);
    };
    const visList = winList.map((s) => ({ ...s, vis: clipPts(s.win) }));

    const qWin = showQqq && Array.isArray(qqqHist) ? qqqHist.filter((p) => p.d >= startD && p.d <= endD) : [];
    const hasQ = qWin.length >= 2;
    const W = Math.max(640, Math.round(wrap.clientWidth || 1000));
    let stage = wrap.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      wrap.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = wrap.querySelector(':scope > .ui-chart-stage');
    }
    const H = Math.round(16 + 28 + Math.max(40, 250 - 16 - 28) * yZoom);
    const L = 56, R = hasQ ? 58 : 18, T = 16, B = 28;
    const refBase = baseWin;
    const refPts = refBase.slice(xView.vs, xView.ve + 1);
    const t0 = Date.parse(refPts[0].d + 'T00:00:00Z'), t1 = Date.parse(refPts[refPts.length - 1].d + 'T00:00:00Z');
    const allV = [];
    for (const s of winList) {
      for (const p of s.win) {
        if (p.d >= viewStartD && p.d <= viewEndD) allV.push(p.v);
      }
    }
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
      const qVis = clipPts(qp);
      const qStrict = qp.filter((p) => p.d >= viewStartD && p.d <= viewEndD);
      const qRange = qStrict.length ? qStrict : qVis;
      let cmin = Math.min(...qRange.map((x) => x.cum)), cmax = Math.max(...qRange.map((x) => x.cum));
      if (cmax === cmin) { cmax += 1; cmin -= 1; }
      const cp = (cmax - cmin) * 0.08; cmin -= cp; cmax += cp;
      const CY = (v) => T + (1 - (v - cmin) / (cmax - cmin)) * (H - T - B);
      qLine = qVis.map((p, i) => `${i ? 'L' : 'M'}${X(Date.parse(p.d + 'T00:00:00Z')).toFixed(1)},${CY(p.cum).toFixed(1)}`).join(' ');
      qTicks = [cmax, cmin].map((v) => `<text x="${W - 4}" y="${(CY(v) + 3.5).toFixed(1)}" text-anchor="end" class="liq-chart-cytick">${v > 0 ? '+' : ''}${v.toFixed(1)}%</text>`).join('');
    }

    const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
    stage.innerHTML = toolbarHtml + `<div class="liq-chart-box">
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
        ${visList.map((s) => `<path d="${pathOf(s.vis)}" fill="none" stroke="${s.color}" stroke-width="1.9" opacity="0.95"/>`).join('')}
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
    if (CZ) {
      CZ.bind(wrap, {
        svgSelector: 'svg.liq-chart',
        hitSelector: '.liq-hit',
        getTotal: () => baseCount,
        minPoints: 6,
        onChange: () => renderMultiLineChart({ wrap, seriesList, months, unit, customRange, onBrush, showQqq, qqqHist }),
      });
    }
    if (!customRange && refHist.length > 4 && window.UIKit && UIKit.mountTimeBrush) {
      const oldBrush = wrap.querySelector(':scope > .ui-brush');
      if (oldBrush) oldBrush.remove();
      UIKit.mountTimeBrush(wrap, {
        dates: refHist.map((p) => p.d),
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: onBrush,
      });
    }
  }

  function renderPremChart({ state, premCodes, premMonths, customRange = null, showQqq, qqqHist }) {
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
      onBrush: (ns, ne) => renderPremChart({ state, premCodes, premMonths, customRange: { s: ns, e: ne }, showQqq, qqqHist }),
      showQqq,
      qqqHist,
    });
  }

  function renderFlowCompareChart({ state, flowCodes, flowMonths, customRange = null, showQqq, qqqHist }) {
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
      onBrush: (ns, ne) => renderFlowCompareChart({ state, flowCodes, flowMonths, customRange: { s: ns, e: ne }, showQqq, qqqHist }),
      showQqq,
      qqqHist,
    });
  }

  function renderSrPanel(state, activeSrCode) {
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

  global.EtfCharts = {
    renderKlinePanel,
    renderCompare,
    renderMultiLineChart,
    renderPremChart,
    renderFlowCompareChart,
    renderSrPanel,
  };
})(window);
