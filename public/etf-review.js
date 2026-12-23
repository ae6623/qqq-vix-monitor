// 纳指 ETF 每日复盘共享组件（唯一实现）：旧页 /etf 编号 ⑤，五次主题页嵌套 ① 内渲染为 ①-4。
// 数据来自 /api/etf 的 forecast / forecastV2 / review；配色只走 etf-review.css 的 --etp-* token。
(function (global) {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const toneCls = (v) => {
    if (v == null) return '';
    const n = Number(v);
    if (!Number.isFinite(n) || n === 0) return '';
    return n > 0 ? 'up' : 'down';
  };
  const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
  const fmtTime = (at) => {
    if (!at) return '';
    const dt = new Date(at);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Shanghai' });
  };

  function buildSubCardsHtml(fc, fcV2) {
    const v2ByCode = new Map(((fcV2 && fcV2.items) || []).map((x) => [x.code, x]));
    return `<div class="etf-sub-block etf-sub-cards etf-rv-subcards">
      <div class="etf-sub-label">分标的开盘 / 收盘区间预判（V1 / V2 对照）</div>
      <div class="etf-fc-grid" id="etfFcGrid">${(fc.items || []).map((it) => {
      const openTxt = it.estLowPct != null && it.estHighPct != null ? `${fmtS(it.estLowPct)} ~ ${fmtS(it.estHighPct)}` : fmtS(it.adjEstPct);
      const closeTxt = it.closeLowPct != null && it.closeHighPct != null ? `${fmtS(it.closeLowPct)} ~ ${fmtS(it.closeHighPct)}` : fmtS(it.adjClosePct);
      const v2 = v2ByCode.get(it.code);
      let v2Line = '';
      if (v2) {
        if (v2.halted) {
          const pxTxt = v2.haltPrice != null ? ` ¥${Number(v2.haltPrice).toFixed(3)}` : '';
          v2Line = `<p class="etf-fc-note"><b>V2 溢价走廊：</b>${esc(`${v2.haltLabel || '停牌锁定'}${pxTxt}`)}（${fmtS(v2.adjClosePct)}，理论参考 ${fmtS(v2.shadowClosePct)}）</p>`;
        } else {
          const v2Open = v2.estLowPct != null && v2.estHighPct != null ? `${fmtS(v2.estLowPct)}~${fmtS(v2.estHighPct)}` : fmtS(v2.adjEstPct);
          const v2Close = v2.closeLowPct != null && v2.closeHighPct != null ? `${fmtS(v2.closeLowPct)}~${fmtS(v2.closeHighPct)}` : fmtS(v2.adjClosePct);
          const pendingHint = v2.pendingResume ? ' · 10:30复牌' : '';
          const alertHint = v2.premiumAlert && v2.premiumAlert.level === 'ceiling' ? ` · ${v2.premiumAlert.label}` : '';
          v2Line = `<p class="etf-fc-note"><b>V2 溢价走廊：</b>开 <span class="${toneCls(v2.adjEstPct)}">${esc(v2Open)}</span> · 收 <span class="${toneCls(v2.adjClosePct)}">${esc(v2Close)}</span>（β_eff=${esc(v2.effectiveBeta ?? v2.beta)}${esc(pendingHint)}${esc(alertHint)}）</p>`;
        }
      }
      return `
      <div class="etf-fc-item">
        <div class="etf-fc-top">
          <strong>${esc(it.code)} ${esc(it.shortName)}</strong>
          <span class="etf-fc-act-pill">${esc(v2 && v2.halted ? v2.action : it.action)}</span>
        </div>
        <div class="etf-fc-dual">
          <div class="etf-fc-box">
            <span class="k">V1 开盘预判 (09:30)</span>
            <span class="v ${toneCls(it.adjEstPct)}">${openTxt}</span>
            <span class="k">预计开盘溢价 ${it.estOpenPremPct != null ? fmtS(it.estOpenPremPct) : '—'}</span>
          </div>
          <div class="etf-fc-box">
            <span class="k">V1 收盘预判 (15:00)</span>
            <span class="v ${toneCls(it.adjClosePct)}">${closeTxt}${it.adjClosePct != null && it.adjEstPct != null ? ` <em class="${toneCls(it.adjClosePct - it.adjEstPct)}" style="font-style:normal;font-size:11px">(${fmtS(it.adjClosePct - it.adjEstPct)})</em>` : ''}</span>
            <span class="k">预计收盘溢价 ${it.estClosePremPct != null ? fmtS(it.estClosePremPct) : '—'}</span>
          </div>
        </div>
        ${v2Line}
        <p class="etf-fc-note">${esc(it.note)}</p>
      </div>
    `;
    }).join('')}</div>
    </div>`;
  }

  function buildReviewHtml(rv, subCardsHtml, idx, wasOpen) {
    const allDir = rv.totalCount > 0 && rv.hitCount === rv.totalCount;
    const rtSum = rv.realtime || {};
    const rtOk = rtSum.available && rtSum.dirTotalCount > 0 && rtSum.dirHitCount === rtSum.dirTotalCount;
    const stateTag = (text, ok) => `<span class="etf-rv-state ${ok === true ? 'ok' : ok === false ? 'miss' : 'na'}">${esc(text)}</span>`;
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
      const v2 = x.v2 || null;
      const t = rt ? fmtTime(rt.capturedAt) : '';
      const closePriceTxt = x.actualClosePrice != null ? `¥${Number(x.actualClosePrice).toFixed(3)}` : '';
      const openPriceTxt = x.actualOpenPrice != null ? `¥${Number(x.actualOpenPrice).toFixed(3)}` : '';
      const rate = x.tot5 > 0 ? `${x.win5}/${x.tot5}` : '--';
      const hitTxt = x.hit === true ? '开盘命中' : x.hit === false ? '开盘偏离' : '开盘—';
      const v2OpenErr = v2 && v2.open ? v2.open.absErr : null;
      const v2RtErr = v2 && v2.realtime ? v2.realtime.absErr : null;
      const cmpBadge = (v1Err, v2Err) => {
        if (v1Err == null || v2Err == null) return '';
        const a = Math.round(v1Err * 100), b = Math.round(v2Err * 100);
        const winner = a < b ? 'v1' : b < a ? 'v2' : 'tie';
        const text = winner === 'v1' ? 'V1 更准' : winner === 'v2' ? 'V2 更准' : '持平';
        return `<span class="etf-rv-win etf-rv-win-${winner}">${text}</span>`;
      };
      const v2OpenTxt = v2 && v2.open
        ? `<span class="etf-rv-v2-m"><i>V2 开盘</i><b>${v2.open.absErr != null ? `${v2.open.absErr.toFixed(2)}pp` : '—'}</b>${stateTag(`方向${v2.open.dirHit === true ? '命中' : v2.open.dirHit === false ? '偏离' : '—'}`, v2.open.dirHit)}${stateTag(`区间${v2.open.rangeHit === true ? '命中' : v2.open.rangeHit === false ? '偏离' : '—'}`, v2.open.rangeHit)}${cmpBadge(x.openAbsErr, v2OpenErr)}</span>`
        : `<span class="etf-rv-v2-m is-empty"><i>V2 开盘</i><span class="rv-miss">${v2 ? '无 V2 盘前快照' : '无 V2 快照'}</span></span>`;
      const v2CloseTxt = v2 && v2.close
        ? `<span class="etf-rv-v2-m"><i>V2 收盘</i><b>${v2.close.absErr != null ? `${v2.close.absErr.toFixed(2)}pp` : '—'}</b>${stateTag(`方向${v2.close.dirHit === true ? '命中' : v2.close.dirHit === false ? '偏离' : '—'}`, v2.close.dirHit)}</span>`
        : `<span class="etf-rv-v2-m is-empty"><i>V2 收盘</i><span class="rv-miss">${v2 ? '无 V2 盘前快照' : '无 V2 快照'}</span></span>`;
      const v2RtTxt = v2 && v2.realtime
        ? `<span class="etf-rv-v2-m"><i>V2 实时</i><b>${v2.realtime.absErr != null ? `${v2.realtime.absErr.toFixed(2)}pp` : '—'}</b>${stateTag(`方向${v2.realtime.dirHit === true ? '命中' : v2.realtime.dirHit === false ? '偏离' : '—'}`, v2.realtime.dirHit)}${cmpBadge(rt && rt.absErr, v2RtErr)}</span>`
        : `<span class="etf-rv-v2-m is-empty"><i>V2 实时</i><span class="rv-miss">${v2 ? '无 V2 实时快照' : '无 V2 快照'}</span></span>`;
      const v2Row = `<div class="etf-rv-v2-row${v2 && v2.available ? '' : ' is-empty'}">
        <span class="etf-rv-v2-tag">V2 溢价走廊${v2 && v2.tot5 > 0 ? ` · 近5日 ${v2.win5}/${v2.tot5}` : ''}</span>
        ${v2OpenTxt}${v2CloseTxt}${v2RtTxt}
      </div>`;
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
        ${v2Row}
        ${extra.length ? `<div class="etf-rv-extra">${esc(extra.join(' · '))}</div>` : ''}
      </div>`;
    }).join('');
    const v2Sum = rv.v2 || null;
    const v2SumKpis = [];
    if (v2Sum && v2Sum.available) {
      const vo = v2Sum.open || {}, vc = v2Sum.close || {}, vr = v2Sum.realtime || {};
      if (vo.available) v2SumKpis.push(`开盘 ${vo.dirHitCount}/${vo.dirTotalCount}${vo.avgAbsErr != null ? ` · MAE ${vo.avgAbsErr.toFixed(2)}pp` : ''}`);
      if (vc.available) v2SumKpis.push(`收盘 ${vc.dirHitCount}/${vc.dirTotalCount}${vc.avgAbsErr != null ? ` · MAE ${vc.avgAbsErr.toFixed(2)}pp` : ''}`);
      if (vr.available) v2SumKpis.push(`实时 ${vr.dirHitCount}/${vr.dirTotalCount}${vr.avgAbsErr != null ? ` · MAE ${vr.avgAbsErr.toFixed(2)}pp` : ''}`);
      if (v2Sum.win5 && v2Sum.win5.totalCount > 0) v2SumKpis.push(`近5日方向 ${v2Sum.win5.hitCount}/${v2Sum.win5.totalCount}`);
    }
    const v2MetaHtml = v2Sum && v2Sum.available
      ? `<span class="etf-rv-v2desc">V2 对照：${esc(v2SumKpis.join(' · ') || '同口径样本累积中')}</span>`
      : '<span class="etf-rv-v2desc is-empty">V2 对照：暂无同口径快照</span>';
    const summary = window.EtfNode ? window.EtfNode.summaryHtml(idx, '每日复盘', {
      pillHtml: `<span class="etf-rv-date">${esc(rv.cnDate || '--')}</span>`,
      subHtml: `<div class="etp-node-sub etf-rv-meta"><span class="etf-rv-kpis">${kpis.join('')}</span><span class="etf-rv-desc">依据前晚 ${esc(rv.usDate || '--')} QQQ <em class="${toneCls(rv.usChgPct)}">${fmtS(rv.usChgPct)}</em> · 实时预判取收盘前最后盘中快照 vs 实收</span><span class="etf-rv-kpis etf-rv-v2kpis">${v2MetaHtml}</span></div>`,
    }) : '每日复盘';
    return `<details class="etp-fold etp-node-fold etf-page-node etf-rv-collapse" id="etfReviewFold"${wasOpen ? ' open' : ''}>
      <summary class="etp-fold-summary">${summary}</summary>
      <div class="etp-fold-body etf-page-node-body">
        <div class="etf-rv-grid">${cards}</div>
        ${subCardsHtml}
      </div>
    </details>`;
  }

  function buildFallbackHtml(subCardsHtml, idx, wasOpen) {
    const summary = window.EtfNode ? window.EtfNode.summaryHtml(idx, '每日复盘', {
      pillHtml: '<span class="etf-rv-date">--</span>',
      subHtml: '<div class="etp-node-sub etf-rv-meta"><span class="etf-rv-desc">暂无复盘数据</span></div>',
    }) : '每日复盘';
    return `<details class="etp-fold etp-node-fold etf-page-node etf-rv-collapse" id="etfReviewFold"${wasOpen ? ' open' : ''}>
      <summary class="etp-fold-summary">${summary}</summary>
      <div class="etp-fold-body etf-page-node-body">${subCardsHtml}</div>
    </details>`;
  }

  function render(host, payload, opts) {
    if (!host) return;
    const data = payload || {};
    const fc = data.forecast;
    if (!fc || !Array.isArray(fc.items)) return;
    const rv = data.review || null;
    const idx = (opts && opts.idx) || '⑤';
    const subCardsHtml = buildSubCardsHtml(fc, data.forecastV2);
    const wasOpen = !!host.querySelector('.etf-rv-collapse[open]');
    host.innerHTML = rv && Array.isArray(rv.items) && rv.items.length
      ? buildReviewHtml(rv, subCardsHtml, idx, wasOpen)
      : buildFallbackHtml(subCardsHtml, idx, wasOpen);
  }

  function themeIdx() {
    const fn = global.SiteForecast && global.SiteForecast.themePrefix;
    const prefix = typeof fn === 'function' ? fn() : '';
    if (!prefix) return '⑤';
    return window.EtfNode ? window.EtfNode.formatIdx('4', prefix) : `${prefix}-4`;
  }

  function renderTheme(payload) {
    if (!document.documentElement.dataset.pack) return;
    let host = document.getElementById('etfReviewThemeBox');
    if (!host) {
      const root = document.getElementById('etfForecastModule');
      if (!root) return;
      host = document.createElement('div');
      host.id = 'etfReviewThemeBox';
      host.className = 'etf-review-box etf-review-theme-box';
      const diff = document.getElementById('etfDiffThemeBox');
      if (diff && diff.parentNode === root) root.insertBefore(host, diff.nextSibling);
      else root.appendChild(host);
    }
    render(host, payload || window.__etfApiData, { idx: themeIdx() });
  }

  window.addEventListener('etf-api-data', (ev) => {
    if (!document.documentElement.dataset.pack) return;
    renderTheme(ev.detail || window.__etfApiData);
  });

  global.EtfReview = { render, renderTheme };
})(window);
