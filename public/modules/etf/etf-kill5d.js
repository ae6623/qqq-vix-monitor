'use strict';

(function (global) {
  const { $, esc } = global.UIKit;
  const { isPremNum, premDateMs } = global.EtfFormat;
  const killOpenCodes = new Set();
  let lastKillAn = null;
  let killResizeTimer = 0;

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

  function repaint() {
    if (lastKillAn && $('etfKillBody') && $('etfKillPremiumChart')) paintKillChart(lastKillAn);
  }
  function schedulePaint() {
    requestAnimationFrame(() => {
      if (lastKillAn) paintKillChart(lastKillAn);
    });
  }

  window.addEventListener('resize', () => {
    clearTimeout(killResizeTimer);
    killResizeTimer = setTimeout(repaint, 160);
  });

  global.EtfKill5d = {
    render: renderKill5d,
    repaint,
    schedulePaint,
    toggleDetail: toggleKillDetail,
    setOpen: setKillOpen,
  };
})(window);
