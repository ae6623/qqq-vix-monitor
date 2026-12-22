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
  const killOpenCodes = new Set();
  let lastKillAn = null;
  let killResizeTimer = 0;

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

  function renderForecast(fc, rv, etfs, fcV2, updatedAt) {
    const main = $('etfForecastMain');
    const rvBox = $('etfReviewBox');
    if (!fc) return;

    const fmtS = (v) => (v == null || !Number.isFinite(v) ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);
    if (main && window.SiteForecast) {
      window.SiteForecast.render(main, { forecast: fc, forecastV2: fcV2, etfs: etfs || [] }, {
        nodes: { v1: { idx: '①' }, v2: { idx: '②' } },
      });
    }
    const v2ByCode = new Map(((fcV2 && fcV2.items) || []).map((x) => [x.code, x]));
    const subCardsHtml = `<div class="etf-sub-block etf-sub-cards etf-rv-subcards">
      <div class="etf-sub-label">分标的开盘 / 收盘区间预判（V1 / V2 对照）</div>
      <div class="etf-fc-grid" id="etfFcGrid">${(fc.items || []).map((it) => {
      const openTxt = it.estLowPct != null && it.estHighPct != null ? `${fmtS(it.estLowPct)} ~ ${fmtS(it.estHighPct)}` : fmtS(it.adjEstPct);
      const closeTxt = it.closeLowPct != null && it.closeHighPct != null ? `${fmtS(it.closeLowPct)} ~ ${fmtS(it.closeHighPct)}` : fmtS(it.adjClosePct);
      const v2 = v2ByCode.get(it.code);
      let v2Line = '';
      if (v2) {
        if (v2.halted) {
          const pxTxt = v2.haltPrice != null ? ` ¥${Number(v2.haltPrice).toFixed(3)}` : '';
          v2Line = `<p class="etf-fc-note"><b>V2 夜盘双擎：</b>${esc(`${v2.haltLabel || '停牌锁定'}${pxTxt}`)}（${fmtS(v2.adjClosePct)}，理论参考 ${fmtS(v2.shadowClosePct)}）</p>`;
        } else {
          const v2Open = v2.estLowPct != null && v2.estHighPct != null ? `${fmtS(v2.estLowPct)}~${fmtS(v2.estHighPct)}` : fmtS(v2.adjEstPct);
          const v2Close = v2.closeLowPct != null && v2.closeHighPct != null ? `${fmtS(v2.closeLowPct)}~${fmtS(v2.closeHighPct)}` : fmtS(v2.adjClosePct);
          const pendingHint = v2.pendingResume ? ' · 10:30复牌' : '';
          v2Line = `<p class="etf-fc-note"><b>V2 夜盘双擎：</b>开 <span class="${toneCls(v2.adjEstPct)}">${esc(v2Open)}</span> · 收 <span class="${toneCls(v2.adjClosePct)}">${esc(v2Close)}</span>（β=${esc(v2.beta)}${esc(pendingHint)}）</p>`;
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
          <span class="etf-rv-v2-tag">V2 夜盘双擎${v2 && v2.tot5 > 0 ? ` · 近5日 ${v2.win5}/${v2.tot5}` : ''}</span>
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
      const wasOpen = !!rvBox.querySelector('.etf-rv-collapse[open]');
      const reviewSummary = window.EtfNode ? window.EtfNode.summaryHtml('⑤', '每日复盘', {

        pillHtml: `<span class="etf-rv-date">${esc(rv.cnDate || '--')}</span>`,
        subHtml: `<div class="etp-node-sub etf-rv-meta"><span class="etf-rv-kpis">${kpis.join('')}</span><span class="etf-rv-desc">依据前晚 ${esc(rv.usDate || '--')} QQQ <em class="${toneCls(rv.usChgPct)}">${fmtS(rv.usChgPct)}</em> · 实时预判取收盘前最后盘中快照 vs 实收</span><span class="etf-rv-kpis etf-rv-v2kpis">${v2MetaHtml}</span></div>`,
      }) : '每日复盘';
      rvBox.innerHTML = `
        <details class="etp-fold etp-node-fold etf-page-node etf-rv-collapse" id="etfReviewFold"${wasOpen ? ' open' : ''}>
          <summary class="etp-fold-summary">${reviewSummary}</summary>
          <div class="etp-fold-body etf-page-node-body">
            <div class="etf-rv-grid">${cards}</div>
            ${subCardsHtml}
          </div>
        </details>
      `;
    } else if (rvBox) {
      const wasOpen = !!rvBox.querySelector('.etf-rv-collapse[open]');
      const reviewSummary = window.EtfNode ? window.EtfNode.summaryHtml('⑤', '每日复盘', {

        pillHtml: '<span class="etf-rv-date">--</span>',
        subHtml: '<div class="etp-node-sub etf-rv-meta"><span class="etf-rv-desc">暂无复盘数据</span></div>',
      }) : '每日复盘';
      rvBox.innerHTML = `
        <details class="etp-fold etp-node-fold etf-page-node etf-rv-collapse" id="etfReviewFold"${wasOpen ? ' open' : ''}>
          <summary class="etp-fold-summary">${reviewSummary}</summary>
          <div class="etp-fold-body etf-page-node-body">${subCardsHtml}</div>
        </details>
      `;
    }
    const diffBox = $('etfDiffBox');
    if (diffBox && window.EtfDiff) {
      window.EtfDiff.render(diffBox, {
        forecast: fc,
        forecastV2: fcV2,
        etfs: etfs || [],
        review: rv || null,
        updatedAt,
      });
    }
  }

  function renderKill5d(an) {
    const box = $('etfKillBody');
    if (!box || !an) return;
    lastKillAn = an;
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
      const thrRaw = kp.available ? kp.thresholdPp : (bp.thresholdPp || k.eventThresholdPp);
      const thr = thrRaw != null && Number.isFinite(Number(thrRaw)) ? Number(thrRaw) : 2;
      const targetPrem = cur != null && Number.isFinite(Number(cur)) ? Number(cur) - thr : null;
      const targetTxt = targetPrem != null ? `≤${targetPrem.toFixed(2)}%` : '—';
      const fallToTxt = targetPrem != null ? `回落至 ${targetTxt}（当前 ${Number(cur).toFixed(2)}% − ${thr.toFixed(1)}pp）` : `回落 ≥${thr.toFixed(1)}pp`;

      let conclusionTitle;
      let conclusionSub;
      let probHtml = '';
      if (kp.available) {
        probHtml = `
          <div class="kl-prob-label">模型概率（目标溢价 ${esc(targetTxt)}）</div>
          <div class="kl-prob-main">${num(kp.pointEst, 0)}<span>%</span></div>
          <div class="kl-prob-sub">80% 区间 <b>${num(kp.low80, 0)}% ~ ${num(kp.high80, 0)}%</b> · 置信度 <b>${esc(kp.confidence || '—')}</b></div>`;
        conclusionTitle = `未来 5 个交易日溢价${fallToTxt}概率约 ${Math.round(kp.pointEst)}%`;
        conclusionSub = `模型已通过滚动样本外校验；概率由 L2 逻辑回归与历史相似样本等权融合，80% 区间反映不确定性`;
      } else if (bp.available) {
        probHtml = `
          <div class="kl-prob-label">历史回测概率（目标溢价 ${esc(targetTxt)}）</div>
          <div class="kl-prob-main">${num(bp.pointEst, 0)}<span>%</span></div>
          <div class="kl-prob-sub">80% 区间 <b>${num(bp.low80, 0)}% ~ ${num(bp.high80, 0)}%</b> · 置信度 <b>${esc(bp.confidence || '—')}</b></div>`;
        conclusionTitle = `未来 5 个交易日溢价${fallToTxt}的历史回测概率约 ${Math.round(bp.pointEst)}%`;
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

      return `<div class="kl-item kl-detail" data-code="${esc(it.code)}"${killOpenCodes.has(String(it.code)) ? '' : ' hidden'}>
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
    box.innerHTML = `<div class="kl-top"><div class="an-note">定义：未来 5 个交易日（t+1..t+5）任一交易日同口径动态溢价较当前下降 ≥${num(an.items?.[0]?.kill5d?.eventThresholdPp ?? 2, 1)}pp，且当前动态溢价 &gt; 1.0%。概率输出优先级：通过样本外校准的逻辑回归模型概率 → 未过检时改用历史类比回测概率（每天只用当时之前且已结束的样本，按当前溢价 ±1.5pp + 同申赎状态估比例，并附 80% 区间与滚动回测指标）；样本不足不输出。不预测指数本身涨跌，不构成买卖指令；口径为 <b>官方净值(T-1) × 基准指数变化 × 汇率变化</b> 的动态公允价值，不使用 T 日官方净值回溯历史溢价。</div></div>
    <div class="kl-ov etp-chart-scope">
      <div class="kl-ov-chart" id="etfKillPremiumChart"></div>
      <div class="kl-ov-hint">点击图中任意标的行展开 / 收起该标的明细（图1） · 实线 = 过去 5 日实际动态溢价 · 粗虚线 = 未来 5 日预测中位（q50） · 淡虚线 = 历史预测保留并逐日追加实际</div>
      <div class="kl-ov-details">${items}</div>
    </div>`;
    paintKillChart(an);
  }

  const isPremNum = (v) => v != null && Number.isFinite(Number(v));
  const premDateMs = (d) => Date.parse(`${d}T00:00:00Z`);

  function buildKill5dChartModel(an, hostWidth) {
    const items = (an && Array.isArray(an.items))
      ? an.items.filter((it) => it && it.kill5d && it.kill5d.premiumForecast5d) : [];
    if (!items.length) return null;
    const primaryPf = items[0].kill5d.premiumForecast5d;
    const baseDate = String(primaryPf.baseDate || '');
    if (!baseDate) return null;
    const datesWf = (Array.isArray(primaryPf.dates) ? primaryPf.dates : []).slice(0, 5).map(String);
    const baseMs = premDateMs(baseDate);
    const histEntries = primaryPf.history && Array.isArray(primaryPf.history.entries) ? primaryPf.history.entries : [];
    const archived = histEntries.filter((e) => {
      if (!e || !e.baseDate || String(e.baseDate) >= baseDate || !e.series) return false;
      const dt = premDateMs(String(e.baseDate));
      return Number.isFinite(dt) && Number.isFinite(baseMs) && baseMs - dt <= 21 * 86400000;
    }).sort((a, b) => String(a.baseDate).localeCompare(String(b.baseDate))).slice(-2);

    const actualMaps = {};
    const recentDates = [];
    items.forEach((it) => {
      const k = it.kill5d || {};
      const pf = k.premiumForecast5d || {};
      const m = new Map();
      for (const p of (it.dynPremHist || [])) {
        if (p && p.d && isPremNum(p.v)) m.set(String(p.d), Number(p.v));
      }
      for (const p of (k.recent5dPremiumPath || [])) {
        if (p && p.date && isPremNum(p.val)) m.set(String(p.date), Number(p.val));
      }
      if (isPremNum(k.currentPremiumPct)) m.set(baseDate, Number(k.currentPremiumPct));
      if (!m.has(baseDate) && isPremNum(pf.anchorPremiumPct)) m.set(baseDate, Number(pf.anchorPremiumPct));
      actualMaps[it.code] = m;
      for (const p of (k.recent5dPremiumPath || [])) {
        if (p && p.date) recentDates.push(String(p.date));
      }
    });

    const past = [...new Set([...recentDates, baseDate].filter((d) => d && d <= baseDate))].sort().slice(-5);
    const tlSet = new Set(past);
    tlSet.add(baseDate);
    datesWf.forEach((d) => tlSet.add(d));
    for (const e of archived) {
      tlSet.add(String(e.baseDate));
      for (const code of Object.keys(e.series || {})) {
        const s = e.series[code];
        for (const p of (Array.isArray(s && s.points) ? s.points : [])) {
          if (p && p.date) tlSet.add(String(p.date));
        }
      }
    }
    let timeline = [...tlSet].sort();
    if (Number.isFinite(baseMs)) {
      const minMs = baseMs - 14 * 86400000;
      const lastFc = datesWf.length ? premDateMs(datesWf[datesWf.length - 1]) : baseMs;
      const maxMs = (Number.isFinite(lastFc) ? Math.max(lastFc, baseMs) : baseMs) + 2 * 86400000;
      timeline = timeline.filter((d) => {
        const t = premDateMs(d);
        return Number.isFinite(t) && t >= minMs && t <= maxMs;
      });
    }
    if (timeline.length < 2) return null;
    const anchorDate = baseDate;
    const anchorIdx = Math.max(0, timeline.indexOf(anchorDate));
    const coreColors = (window.EtfStackChart && window.EtfStackChart.coreColors) || {};

    const codesInfo = items.map((it, idx) => {
      const code = String(it.code);
      const color = coreColors[code] || ['#3b82f6', '#10b981', '#ec4899'][idx % 3];
      const shortName = String(it.shortName || code).replace(/ETF/gi, '').trim() || code;
      return { code, name: it.shortName || code, shortName, color };
    });

    const byCode = {};
    items.forEach((it) => {
      const code = String(it.code);
      const k = it.kill5d || {};
      const pf = k.premiumForecast5d || {};
      const info = codesInfo.find((x) => x.code === code);
      const m = actualMaps[code] || new Map();
      const actualByDate = {};
      for (const d of timeline) {
        if (d <= baseDate && m.has(d)) actualByDate[d] = Math.round(Number(m.get(d)) * 100) / 100;
      }
      if (actualByDate[baseDate] == null && isPremNum(pf.anchorPremiumPct)) {
        actualByDate[baseDate] = Math.round(Number(pf.anchorPremiumPct) * 100) / 100;
      }
      const actualChgByDate = {};
      const allDates = [...m.keys()].sort();
      for (const d of timeline) {
        if (actualByDate[d] == null) continue;
        const pos = allDates.indexOf(d);
        let prev = null;
        for (let i = pos - 1; i >= 0; i--) {
          if (isPremNum(m.get(allDates[i]))) { prev = Number(m.get(allDates[i])); break; }
        }
        actualChgByDate[d] = prev != null ? Math.round((actualByDate[d] - prev) * 100) / 100 : null;
      }
      const pts = Array.isArray(pf.points) ? pf.points : [];
      const ok = !!(pf.available && pts.some((p) => p && isPremNum(p.q50)));
      const currentByDate = {};
      if (ok) {
        pts.slice(0, 5).forEach((p, i) => {
          const d = String((p && p.date) || datesWf[i] || '');
          if (!d || !timeline.includes(d) || !isPremNum(p.q50)) return;
          currentByDate[d] = {
            val: Math.round(Number(p.q50) * 100) / 100,
            chg: isPremNum(p.chgPp) ? Number(p.chgPp) : null,
            low: isPremNum(p.q10) ? Number(p.q10) : null,
            high: isPremNum(p.q90) ? Number(p.q90) : null,
          };
        });
      }
      const archives = archived.map((e) => {
        const s = e.series && e.series[code];
        if (!s) return { baseDate: String(e.baseDate), anchor: null, points: [] };
        const ad = String(e.baseDate);
        const ap = isPremNum(s.anchor && s.anchor.premium) ? Number(s.anchor.premium) : null;
        const anchorPt = timeline.includes(ad) && ap != null
          ? { date: ad, val: Math.round(ap * 100) / 100 } : null;
        const points = [];
        for (const p of (Array.isArray(s.points) ? s.points : [])) {
          const d = String(p && p.date || '');
          if (!d || !timeline.includes(d) || !isPremNum(p.q50)) continue;
          points.push({
            date: d,
            val: Math.round(Number(p.q50) * 100) / 100,
            chg: isPremNum(p.chgPp) ? Number(p.chgPp) : null,
          });
        }
        return { baseDate: String(e.baseDate), anchor: anchorPt, points };
      }).filter((a) => a.anchor || a.points.length);
      const anchorP = actualByDate[baseDate] != null
        ? actualByDate[baseDate]
        : (isPremNum(pf.anchorPremiumPct) ? Number(pf.anchorPremiumPct) : null);
      byCode[code] = { ...info, ok, anchorP, actualByDate, actualChgByDate, currentByDate, archives };
    });

    return {
      mode: 'premium',
      domId: 'etfKillPremiumChartBox',
      title: '核心 3 只 5 日杀溢价对照：过去 5 日实际 + 未来 5 日预测 · 历史预测保留并逐日追加实际',
      legend: ['实际溢价', '本周预测', '历史周预测'],
      ariaLabel: '核心 3 只 ETF 过去 5 日实际动态溢价与未来 5 日预测溢价对照图',
      rowHit: true,
      rowHint: '点击本行展开/收起明细',
      onRowClick: (code) => toggleKillDetail(code),
      timeline, anchorDate, anchorIdx, baseDate, datesWf, byCode, codesInfo,
      width: Math.max(280, Math.round(hostWidth || 720)),
    };
  }

  function paintKillChart(an) {
    const host = $('etfKillPremiumChart');
    if (!host) return;
    const Chart = window.EtfStackChart;
    if (!Chart) {
      host.innerHTML = '<div class="wk-pt-empty">折线图组件未加载</div>';
      return;
    }
    const hostW = host.clientWidth || (host.parentElement && host.parentElement.clientWidth) || 720;
    const model = buildKill5dChartModel(an, hostW);
    if (!model) {
      host.innerHTML = '<div class="wk-pt-empty">暂无足够溢价数据绘制实际 / 预测对照图</div>';
      return;
    }
    host.innerHTML = Chart.render(model);
    Chart.bindHover(host, model);
    host.querySelectorAll('.etp-stack-panel').forEach((panel) => {
      if (killOpenCodes.has(String(panel.getAttribute('data-panel') || ''))) panel.classList.add('is-open');
    });
  }

  function setKillOpen(code, open) {
    const box = $('etfKillBody');
    if (!box) return;
    const c = String(code || '');
    if (!c) return;
    if (open) killOpenCodes.add(c); else killOpenCodes.delete(c);
    let detail = null;
    box.querySelectorAll('.kl-detail').forEach((el) => {
      if (el.getAttribute('data-code') === c) { el.hidden = !open; detail = el; }
    });
    const host = $('etfKillPremiumChart');
    if (host) {
      host.querySelectorAll('.etp-stack-panel').forEach((panel) => {
        if (String(panel.getAttribute('data-panel') || '') === c) panel.classList.toggle('is-open', open);
      });
    }
    if (open && detail && typeof detail.scrollIntoView === 'function') {
      try { detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { try { detail.scrollIntoView(false); } catch { /* ignore */ } }
    }
  }

  function toggleKillDetail(code) {
    const c = String(code || '');
    if (!c) return;
    setKillOpen(c, !killOpenCodes.has(c));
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

  // 轻量 SVG 横向条形图（零依赖，条末直标数值，0 轴分正负；缺失值不补 0）
  function buildHBarChartSvg(opts) {
    const o = opts || {};
    const series = Array.isArray(o.series) ? o.series : [];
    const groups = Array.isArray(o.groups) ? o.groups : [];
    const valid = (v) => v != null && Number.isFinite(Number(v));
    const vals = [];
    for (const g of groups) {
      for (const v of g.values || []) if (valid(v)) vals.push(Number(v));
    }
    if (!groups.length || !series.length || !vals.length) {
      return '<div class="rs-chart-empty">暂无可绘制数据</div>';
    }
    const fmt = o.valueFmt || ((v) => (Number.isFinite(v) ? (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2)) : '—'));
    const W = Math.max(260, Math.round(o.width || 480));
    const multi = series.length > 1;
    const fsLbl = 11.5, fsSub = 9.5, fsSer = 10.5, fsVal = 10.5;
    const tw = (s, fs) => {
      let w = 0;
      for (const ch of String(s == null ? '' : s)) w += ch.charCodeAt(0) > 255 ? fs : fs * 0.6;
      return w;
    };
    const fit = (s, maxW, fs) => {
      s = String(s == null ? '' : s);
      if (tw(s, fs) <= maxW) return s;
      let out = '';
      for (const ch of s) {
        if (tw(out + ch + '…', fs) > maxW) break;
        out += ch;
      }
      return out + '…';
    };
    const maxValW = Math.max(...vals.map((v) => tw(fmt(v), fsVal)));
    let needLbl = 0;
    for (const g of groups) needLbl = Math.max(needLbl, 6 + tw(g.label, fsLbl));
    if (multi) {
      for (const s of series) needLbl = Math.max(needLbl, 18 + tw(s.name, fsSer));
    }
    const labelW = Math.min(Math.ceil(needLbl) + 4, Math.round(W * 0.58));
    const hasNeg = vals.some((v) => v < 0);
    const hasPos = vals.some((v) => v >= 0);
    const plotL = labelW + 6 + (hasNeg ? maxValW + 4 : 0);
    const plotR = Math.max(plotL + 40, W - 4 - (hasPos ? maxValW + 4 : 0));
    let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
    if (hi === lo) hi = lo + 1;
    const pad = (hi - lo) * 0.05;
    hi += pad;
    if (lo < 0) lo -= pad;
    const xOf = (v) => plotL + (plotR - plotL) * ((v - lo) / (hi - lo));
    const zeroX = xOf(0);
    const barH = 9;
    const drawBar = (v, ser, rowTop, rowLabel, serName) => {
      const n = Number(v);
      const xv = xOf(n);
      const cls = o.colorBySign ? (n >= 0 ? 'is-up' : 'is-down') : `rs-c-${ser.tone || 'sky'}`;
      const vt = o.colorBySign ? (n >= 0 ? ' is-up' : ' is-down') : '';
      const txt = fmt(n);
      const baseY = (rowTop + 12).toFixed(1);
      let out = `<g><title>${esc(`${o.title || ''} · ${rowLabel}${multi ? ' · ' + serName : ''}: ${txt}${o.unit || ''}`)}</title>`
        + `<rect class="rs-hbar-bar ${cls}" x="${Math.min(zeroX, xv).toFixed(1)}" y="${(rowTop + 4).toFixed(1)}" width="${Math.max(1.5, Math.abs(xv - zeroX)).toFixed(1)}" height="${barH}" rx="2"/>`;
      if (n >= 0) out += `<text class="rs-hbar-val${vt}" x="${(xv + 4).toFixed(1)}" y="${baseY}" font-size="${fsVal}">${esc(txt)}</text>`;
      else out += `<text class="rs-hbar-val${vt}" x="${(xv - 4).toFixed(1)}" y="${baseY}" text-anchor="end" font-size="${fsVal}">${esc(txt)}</text>`;
      return out + '</g>';
    };
    let body = '';
    let y = 5;
    for (const g of groups) {
      const gvals = g.values || [];
      const lblTxt = fit(g.label, Math.max(40, labelW - 8), fsLbl);
      const lblW = tw(lblTxt, fsLbl);
      const subTxt = g.sub ? fit(g.sub, Math.max(20, labelW - 8), fsSub) : '';
      const subBelow = !!subTxt && labelW < 3 + lblW + 5 + tw(subTxt, fsSub);
      if (multi) {
        body += `<text class="rs-hbar-lbl" x="3" y="${(y + 10.5).toFixed(1)}" font-size="${fsLbl}">${esc(lblTxt)}</text>`;
        if (subTxt) {
          if (subBelow) {
            body += `<text class="rs-hbar-sub" x="3" y="${(y + 21.5).toFixed(1)}" font-size="${fsSub}">${esc(subTxt)}</text>`;
            y += 25;
          } else {
            body += `<text class="rs-hbar-sub" x="${(3 + lblW + 5).toFixed(1)}" y="${(y + 10).toFixed(1)}" font-size="${fsSub}">${esc(subTxt)}</text>`;
            y += 15;
          }
        } else {
          y += 15;
        }
        series.forEach((ser, si) => {
          const raw = gvals[si];
          if (!valid(raw)) return;
          body += `<rect class="rs-hbar-chip rs-c-${ser.tone || 'sky'}" x="3" y="${(y + 6).toFixed(1)}" width="6" height="6" rx="1.5"/>`;
          body += `<text class="rs-hbar-ser" x="12" y="${(y + 12).toFixed(1)}" font-size="${fsSer}">${esc(fit(ser.name, Math.max(16, labelW - 12), fsSer))}</text>`;
          body += drawBar(raw, ser, y, lblTxt, ser.name);
          y += 17;
        });
        y += 5;
      } else {
        const ser = series[0];
        body += `<text class="rs-hbar-lbl" x="3" y="${(y + 12).toFixed(1)}" font-size="${fsLbl}">${esc(lblTxt)}</text>`;
        if (subTxt) {
          if (subBelow) {
            body += `<text class="rs-hbar-sub" x="3" y="${(y + 23).toFixed(1)}" font-size="${fsSub}">${esc(subTxt)}</text>`;
          } else {
            body += `<text class="rs-hbar-sub" x="${(3 + lblW + 5).toFixed(1)}" y="${(y + 11.5).toFixed(1)}" font-size="${fsSub}">${esc(subTxt)}</text>`;
          }
        }
        const raw = gvals[0];
        if (valid(raw)) {
          body += drawBar(raw, ser, y, lblTxt, ser.name);
        } else {
          body += `<text class="rs-hbar-val" x="${(zeroX + 4).toFixed(1)}" y="${(y + 12).toFixed(1)}" font-size="${fsVal}">—</text>`;
        }
        y += subBelow ? 31 : 19;
      }
    }
    const H = Math.round(y + 4);
    let svg = `<svg class="rs-chart-svg rs-hbar-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(o.title || '横向条形图')}" preserveAspectRatio="xMinYMin meet">`;
    if (hasNeg && hasPos) {
      svg += `<line class="rs-hbar-zero" x1="${zeroX.toFixed(1)}" y1="2" x2="${zeroX.toFixed(1)}" y2="${H - 2}"/>`;
    } else {
      svg += `<line class="rs-hbar-zero" x1="${zeroX.toFixed(1)}" y1="2" x2="${zeroX.toFixed(1)}" y2="${H - 2}" stroke-dasharray="3 3"/>`;
    }
    svg += body + '</svg>';
    const legend = o.colorBySign
      ? '<span><i class="rs-chart-chip is-up"></i>正值（红）</span><span><i class="rs-chart-chip is-down"></i>负值（绿）</span>'
      : series.map((ser) => `<span><i class="rs-chart-chip rs-c-${ser.tone || 'sky'}"></i>${esc(ser.name)}</span>`).join('');
    return `<div class="rs-chart-box"><div class="rs-chart-legend">${legend}${o.title ? `<em>${esc(o.title)}</em>` : ''}</div>${svg}</div>`;
  }

  function renderResearch(res) {
    const box = $('etfResearchBody');
    if (!box || !res) return;
    const hostW = Math.max(300, Math.round(box.clientWidth || 720));
    const secChartW = hostW >= 760 ? Math.floor((hostW - 8) / 2) - 18 : hostW - 18;
    const dimChartW = hostW >= 760 ? Math.floor((hostW - 8) / 2) - 38 : hostW - 38;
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
        const dimChart = buildHBarChartSvg({
          title: `${it.shortName} · ${dim.label} 未来 Δ 溢价中位（pp）`,
          width: dimChartW,
          series: [{ name: '1日', tone: 'sky' }, { name: '5日', tone: 'violet' }, { name: '20日', tone: 'amber' }],
          groups: (dim.groups || []).map((g) => ({ label: g.key, sub: `n=${g.count}`, values: [med(g, 'h1'), med(g, 'h5'), med(g, 'h20')] })),
          valueFmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}pp`, unit: 'pp', colorBySign: true,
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
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '回测命中率（%）',
            width: secChartW,
            series: [{ name: '方向命中率', tone: 'sky' }, { name: '区间命中率', tone: 'violet' }],
            groups: [
              { label: '开盘预判', sub: `n=${bt.open?.samples ?? 0}`, values: [bt.open?.dirAccuracyPct ?? null, bt.open?.rangeHitRatePct ?? null] },
              { label: '实时预判', sub: `n=${bt.realtime?.samples ?? 0}`, values: [bt.realtime?.dirAccuracyPct ?? null, bt.realtime?.rangeHitRatePct ?? null] },
            ],
            valueFmt: (v) => `${v.toFixed(1)}%`, unit: '%',
          })}</div>
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '回测 MAE（pp，越低越好）',
            width: secChartW,
            series: [{ name: 'MAE', tone: 'amber' }, { name: '基线MAE', tone: 'muted' }],
            groups: [
              { label: '开盘预判', sub: `n=${bt.open?.samples ?? 0}`, values: [bt.open?.maePp ?? null, bt.open?.baselineMaePp ?? null] },
              { label: '实时预判', sub: `n=${bt.realtime?.samples ?? 0}`, values: [bt.realtime?.maePp ?? null, bt.realtime?.baselineMaePp ?? null] },
            ],
            valueFmt: (v) => v.toFixed(2), unit: 'pp',
          })}</div>
        </div>
        <div class="an-note">基线：开盘用隔夜 QQQ 映射误差，实时用收盘预判误差；样本不足 20 个交易日时数字仅供参考，不作模型结论。</div>
        <div class="rs-kill-charts">
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '杀溢价信号后 5 日价格均值（%）',
            width: secChartW,
            series: [{ name: '单日溢价降≥2pp', tone: 'sky' }, { name: '溢价≥30%', tone: 'amber' }],
            groups: (bt.killSignals || []).map((k) => ({
              label: `${k.code} ${k.shortName}`,
              sub: `n=${k.drop2pp?.sampleCount ?? 0}/${k.high30?.sampleCount ?? 0}`,
              values: [k.drop2pp?.avgNext5dPricePct ?? null, k.high30?.avgNext5dPricePct ?? null],
            })),
            valueFmt: (v) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`, unit: '%',
          })}</div>
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '杀溢价信号后 5 日下跌占比（%）',
            width: secChartW,
            series: [{ name: '单日溢价降≥2pp', tone: 'sky' }, { name: '溢价≥30%', tone: 'amber' }],
            groups: (bt.killSignals || []).map((k) => ({
              label: `${k.code} ${k.shortName}`,
              sub: `n=${k.drop2pp?.sampleCount ?? 0}/${k.high30?.sampleCount ?? 0}`,
              values: [k.drop2pp?.downRateNext5d ?? null, k.high30?.downRateNext5d ?? null],
            })),
            valueFmt: (v) => `${v.toFixed(1)}%`, unit: '%',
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
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '替代 ETF 溢价对比（%）',
            width: secChartW,
            series: [{ name: '溢价', tone: 'amber' }],
            groups: (cmp.rows || []).map((r) => ({ label: `${r.code} ${r.shortName}`, sub: r.benchmark || '', values: [r.premiumPct != null ? r.premiumPct : (r.navPremiumPct != null ? r.navPremiumPct : null)] })),
            valueFmt: (v) => `${v.toFixed(2)}%`, unit: '%', colorBySign: true,
          })}</div>
          <div class="rs-chart-wrap">${buildHBarChartSvg({
            title: '替代 ETF 成交额对比（亿元）',
            width: secChartW,
            series: [{ name: '成交额', tone: 'sky' }],
            groups: (cmp.rows || []).map((r) => ({ label: `${r.code} ${r.shortName}`, sub: r.sgLabel || '', values: [r.turnoverYi ?? null] })),
            valueFmt: (v) => `${v.toFixed(2)}`, unit: '亿',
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

    const qWin = showQqq && Array.isArray(state.qqqHist) ? state.qqqHist.filter((p) => p.d >= startD && p.d <= endD) : [];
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
        onChange: () => renderMultiLineChart({ wrap, seriesList, months, unit, customRange, onBrush }),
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
      $('asof').textContent = window.SiteHeader.formatAsof(new Date(data.updatedAt));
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
    renderForecast(data.forecast, data.review, data.etfs || [], data.forecastV2, data.updatedAt);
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
      if (force && window.EtfMidterm && typeof window.EtfMidterm.refresh === 'function') {
        try { await window.EtfMidterm.refresh(true); } catch (e) {}
      }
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

  document.addEventListener('toggle', (ev) => {
    const t = ev.target;
    if (!t || t.tagName !== 'DETAILS' || !t.id || !t.open) return;
    if (t.id === 'etfKillCard') {
      if (lastKillAn) requestAnimationFrame(() => paintKillChart(lastKillAn));
    } else if (t.id === 'etfAnalyticsCard') {
      if (state && state.analytics) renderAnalytics(state.analytics);
    } else if (t.id === 'etfResearchCard') {
      if (state && state.research) renderResearch(state.research);
    } else if (t.id === 'etfCompareSection') {
      renderCompare();
    } else if (t.id === 'etfPremCard') {
      renderPremChart();
    } else if (t.id === 'etfFlowCard') {
      renderFlowCompareChart();
    } else if (t.id === 'etfVolumeCard') {
      if (state) renderTable(state.etfs || []);
      renderSrPanel();
    } else if (t.id === 'etfPeersCard') {
      if (typeof window.repaintEtfPeers === 'function') window.repaintEtfPeers();
    } else if (t.id === 'etfMidtermCard') {
      if (window.EtfMidterm && typeof window.EtfMidterm.repaint === 'function') window.EtfMidterm.repaint();
    }
  }, true);

  window.addEventListener('resize', () => {
    clearTimeout(killResizeTimer);
    killResizeTimer = setTimeout(() => {
      if (lastKillAn && $('etfKillBody') && $('etfKillPremiumChart')) paintKillChart(lastKillAn);
    }, 160);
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
