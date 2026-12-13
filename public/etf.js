'use strict';

(function () {
  const { $, esc, pctStr, toneCls, renderVerdictCard, renderCompareChart, renderDetailChart } = window.UIKit;

  let state = null;
  let compareMonths = 6;
  let premCode = '513100';
  let premMonths = 6;
  let activeCardCode = null;
  let klineMonths = 6;
  let showQqq = true;

  const fmtP = (v) => (v == null || !Number.isFinite(v) ? '—' : v.toFixed(3));
  const fmtYi = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}亿`);
  const premCls = (p) => (p == null ? 'ok' : p >= 10 ? 'danger' : p >= 3 ? 'warn' : 'ok');
  const sgztCls = (s) => (/暂停|封闭/.test(s || '') ? 'pause' : /限制/.test(s || '') ? 'limit' : /开放/.test(s || '') ? 'open' : 'neutral');

  function renderTicker(etfs) {
    const el = $('etfTicker');
    if (!el || !Array.isArray(etfs)) return;
    el.innerHTML = etfs.map((e) => {
      const pTxt = e.premiumPct != null ? `溢价 ${e.premiumPct >= 0 ? '+' : ''}${e.premiumPct.toFixed(2)}%` : '溢价 --';
      return `<span><b>${esc(e.shortName)}</b> ${fmtP(e.price)} <em class="${toneCls(e.chgPct)}">${pctStr(e.chgPct, 2)}</em> · ${esc(pTxt)}</span>`;
    }).join('');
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

  function renderForecast(fc, rv) {
    const strip = $('etfFcStrip');
    const meta = $('etfFcMeta');
    const grid = $('etfFcGrid');
    const rvBox = $('etfReviewBox');
    if (!fc || !grid) return;

    const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
    if (strip) {
      const qCls = fc.qqq1dPct >= 0 ? 'up' : 'down';
      const toneColor = fc.tone === 'up' ? '#f87171' : fc.tone === 'down' ? '#34d399' : '#f5b942';
      const openList = (fc.items || []).map((it) =>
        `${esc(it.shortName)} <span class="pin-num ${toneCls(it.adjEstPct)}">${fmtS(it.estLowPct)}~${fmtS(it.estHighPct)}</span>`
      ).join(' · ');
      const closeList = (fc.items || []).map((it) => {
        const diff = (it.adjClosePct != null && it.adjEstPct != null) ? (it.adjClosePct - it.adjEstPct) : null;
        const diffHtml = diff != null ? ` <span class="${toneCls(diff)}" style="font-size:11.5px;font-weight:700">(${fmtS(diff)})</span>` : '';
        return `${esc(it.shortName)} <span class="pin-num ${toneCls(it.adjClosePct)}">${fmtS(it.closeLowPct)}~${fmtS(it.closeHighPct)}</span>${diffHtml}`;
      }).join(' · ');
      const live = fc.live;
      let liveRowHtml = '';
      if (live && Array.isArray(live.items)) {
        const lToneColor = live.tone === 'up' ? '#f87171' : live.tone === 'down' ? '#34d399' : '#38bdf8';
        const nqTxt = live.nqPrice != null ? `$${live.nqPrice.toLocaleString('en-US')}` : '--';
        const liveList = live.items.map((it) => {
          const dHtml = it.deltaVsClose != null ? ` <span class="${toneCls(it.deltaVsClose)}" style="font-size:11.5px;font-weight:700">(${fmtS(it.deltaVsClose)})</span>` : '';
          return `${esc(it.shortName)} <span class="pin-num ${toneCls(it.adjLivePct)}">${fmtS(it.liveLowPct)}~${fmtS(it.liveHighPct)}</span>${dHtml}`;
        }).join(' · ');
        const nqDeltaTxt = live.nqDeltaPct != null ? `，较隔夜预期差 <span class="pin-num ${toneCls(live.nqDeltaPct)}">${fmtS(live.nqDeltaPct)}</span>` : '';
        liveRowHtml = `
        <div class="etf-pin-row">
          <span class="pin-tag live-tag">实时预判</span>
          <div class="pin-text">纳指期货 <b>NQ=F</b> ${nqTxt} <span class="pin-num ${toneCls(live.nqChgPct)}">${fmtS(live.nqChgPct)}</span>${nqDeltaTxt} → <span class="pin-tier" style="color:${lToneColor};border-color:${lToneColor}66;background:${lToneColor}1f">${esc(live.direction)}</span> ｜ ${liveList}</div>
        </div>`;
      }
      strip.innerHTML = `
        <div class="etf-pin-row">
          <span class="pin-tag">开盘预判</span>
          <div class="pin-text"><b>${esc(fc.qqqDate || '--')}</b> 隔夜 QQQ <span class="pin-num ${qCls}">${fmtS(fc.qqq1dPct)}</span> → <span class="pin-tier" style="color:${toneColor};border-color:${toneColor}66;background:${toneColor}1f">${esc(fc.direction)}</span> ｜ ${openList}</div>
        </div>
        <div class="etf-pin-row">
          <span class="pin-tag close-tag">收盘预判</span>
          <div class="pin-text"><b>${esc(fc.qqqDate || '--')}</b> 隔夜 QQQ <span class="pin-num ${qCls}">${fmtS(fc.qqq1dPct)}</span> → <span class="pin-tier" style="color:#f5b942;border-color:rgba(245,185,66,0.45);background:rgba(245,185,66,0.14)">${esc(fc.closeDirection || '震荡')}</span> ｜ ${closeList}</div>
        </div>
        ${liveRowHtml}
      `;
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
      const badgeCls = rv.allHit ? 'ok' : 'warn';
      const badgeTxt = rv.allHit ? `✅ 昨日预判全命中 (${rv.hitCount}/${rv.totalCount})` : `复盘命中 ${rv.hitCount}/${rv.totalCount}`;
      const rowsHtml = rv.items.map((x) => {
        const hitIcon = x.hit === true ? '<span class="rv-ok">✅ 命中</span>' : x.hit === false ? '<span class="rv-miss">❌ 偏差</span>' : '—';
        const rate = x.tot5 > 0 ? `${x.win5}/${x.tot5}` : '--';
        const premTxt = x.openPremPct != null && x.closePremPct != null
          ? ` ｜ 溢价 ${x.openPremPct.toFixed(1)}%→${x.closePremPct.toFixed(1)}% (<em class="${toneCls(x.premIntradayChg)}">${fmtS(x.premIntradayChg)}</em>)`
          : '';
        return `<span class="rv-chip"><b>${esc(x.shortName)}</b> 预判${esc(x.predDir)} → 实盘开 <em class="${toneCls(x.actualOpenPct)}">${fmtS(x.actualOpenPct)}</em> / 收 <em class="${toneCls(x.actualClosePct)}">${fmtS(x.actualClosePct)}</em>${premTxt} · ${hitIcon}（近5日 ${rate}）</span>`;
      }).join('');
      rvBox.innerHTML = `
        <div class="etf-rv-head">
          <span class="pin-tag rv-tag">每日复盘</span>
          <span class="etf-rv-desc">校验 <b>${esc(rv.cnDate)}</b> A 股实盘（依据前晚 ${esc(rv.usDate)} QQQ ${fmtS(rv.usChgPct)}）</span>
          <span class="etf-rv-badge ${badgeCls}">${badgeTxt}</span>
        </div>
        <div class="etf-rv-list">${rowsHtml}</div>
      `;
    }
  }

  function renderCards(etfs) {
    const grid = $('etfCardsGrid');
    if (!grid || !Array.isArray(etfs)) return;
    grid.innerHTML = etfs.map((e) => {
      const pCls = premCls(e.premiumPct);
      const pStr = e.premiumPct != null ? `溢价 ${e.premiumPct >= 0 ? '+' : ''}${e.premiumPct.toFixed(2)}%` : '溢价 —';
      const isAct = activeCardCode === e.code;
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
            <div class="etf-meta-item"><span class="k">参考净值 IOPV</span><span class="v">¥${fmtP(e.iopv)}</span></div>
            <div class="etf-meta-item"><span class="k">官方净值 (${esc(e.navDate || '--')})</span><span class="v">¥${fmtP(e.nav)}</span></div>
            <div class="etf-meta-item"><span class="k">成交额 / 20日均</span><span class="v">${fmtYi(e.turnoverYi)} / ${fmtYi(e.avg20AmtYi)}</span></div>
            <div class="etf-meta-item"><span class="k">换手率 / 量比</span><span class="v">${e.turnoverRate != null ? e.turnoverRate.toFixed(2) + '%' : '—'} / ${e.volRatio != null ? e.volRatio.toFixed(2) + '×' : '—'}</span></div>
          </div>
          <div class="etf-status-row">
            <span class="etf-tag ${sgztCls(e.sgzt)}">申购：${esc(e.sgzt || '—')}</span>
            <span class="etf-tag neutral">赎回：${esc(e.shzt || '—')}</span>
            <span class="etf-tag neutral">近30日暂停 ${e.paused30d} 天</span>
          </div>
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
    if (title) title.textContent = `${target.name}（${target.code}）日线走势与成交额${showQqq ? '（叠加 QQQ）' : ''}`;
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

  function renderPremChart() {
    const wrap = $('etfPremWrap');
    const titleEl = $('etfPremTitle');
    if (titleEl) titleEl.textContent = showQqq ? '场内溢价率 (%) 走势（叠加 QQQ）' : '场内溢价率 (%) 历史走势';
    if (!state || !wrap) return;
    const target = (state.etfs || []).find((e) => e.code === premCode) || (state.etfs || [])[0];
    if (!target || !Array.isArray(target.premHist) || target.premHist.length < 2) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无历史溢价率数据</div>';
      return;
    }
    renderDetailChart(
      wrap,
      { label: `${target.code} ${target.shortName} 溢价率`, hist: target.premHist },
      {
        rangeMonths: premMonths,
        overlayQQQ: showQqq,
        qqq: state.qqqHist || null,
        unit: '%',
        digits: 2,
        height: 250,
      }
    );
  }

  function renderTable(etfs) {
    const body = $('etfTableBody');
    if (!body || !Array.isArray(etfs)) return;
    body.innerHTML = etfs.map((e) => `
      <tr>
        <td><strong>${esc(e.name)}</strong><div style="font-size:11px;color:#64748b">${esc(e.code)} · ${esc(e.benchmark)}</div></td>
        <td><strong>¥${fmtP(e.price)}</strong><div class="${toneCls(e.chgPct)}" style="font-size:11px">${pctStr(e.chgPct, 2)}</div></td>
        <td>¥${fmtP(e.iopv)}<div style="font-size:11px;color:#64748b">净值 ¥${fmtP(e.nav)}</div></td>
        <td><span class="etf-prem-badge ${premCls(e.premiumPct)}">${e.premiumPct != null ? (e.premiumPct >= 0 ? '+' : '') + e.premiumPct.toFixed(2) + '%' : '—'}</span></td>
        <td><strong>${fmtYi(e.turnoverYi)}</strong><div style="font-size:11px;color:#64748b">20日均 ${fmtYi(e.avg20AmtYi)} (${e.amtMultiple != null ? e.amtMultiple.toFixed(2) + '×' : '—'})</div></td>
        <td>${e.turnoverRate != null ? e.turnoverRate.toFixed(2) + '%' : '—'}<div style="font-size:11px;color:#64748b">量比 ${e.volRatio != null ? e.volRatio.toFixed(2) + '×' : '—'}</div></td>
        <td><span class="etf-tag ${sgztCls(e.sgzt)}">${esc(e.sgzt || '—')}</span></td>
        <td>${esc(e.shzt || '—')}<div style="font-size:11px;color:#64748b">近30日暂停 ${e.paused30d} 天 / 限购 ${e.limited30d} 天</div></td>
      </tr>
    `).join('');
  }

  function renderAll(data) {
    state = data;
    const livePill = $('livePill');
    const liveText = $('liveText');
    if (livePill && liveText) {
      livePill.className = data.stale ? 'live-pill stale' : 'live-pill ok';
      liveText.textContent = data.stale ? '缓存回退' : (data.cached ? '缓存命中' : '实时');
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
    renderTicker(data.etfs || []);
    renderVerdict(data.verdict);
    renderForecast(data.forecast, data.review);
    renderCards(data.etfs || []);
    renderKlinePanel();
    renderCompare();
    renderPremChart();
    renderTable(data.etfs || []);
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    if (btn) btn.disabled = true;
    try {
      const res = await fetch('/api/etf' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderAll(data);
    } catch (e) {
      const errBanner = $('errBanner');
      if (errBanner) { errBanner.hidden = false; errBanner.textContent = '加载失败：' + (e.message || e); }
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
  $('etfPremCode').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-code]');
    if (!b) return;
    premCode = b.dataset.code;
    $('etfPremCode').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderPremChart();
  });
  $('etfPremRange').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-m]');
    if (!b) return;
    premMonths = Number(b.dataset.m) || 0;
    $('etfPremRange').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    renderPremChart();
  });

  load(false);
})();
