'use strict';

(function (global) {
  const { $, esc, pctStr, toneCls, renderVerdictCard } = global.UIKit;
  const { fmtP, fmtYi, premCls, sgStateCls, SG_STATE_LABEL, premVal, premTxtOf } = global.EtfFormat;

  function liveIopvSourceLabel(source) {
    if (source === 'eastmoney') return '东财 IOPV';
    if (source === 'tencent') return '腾讯 IOPV';
    return '';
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

  function renderCards(etfs, activeCardCode) {
    const grid = $('etfCardsGrid');
    if (!grid || !Array.isArray(etfs)) return;
    grid.innerHTML = etfs.map((e) => {
      const pv = premVal(e);
      const pCls = premCls(pv);
      const pStr = premTxtOf(e);
      const isAct = activeCardCode === e.code;
      const q = e.quality || {};
      const iopvLabel = '参考净值 IOPV';
      const iopvValue = liveIopvSourceLabel(e.iopvSource) ? `¥${fmtP(e.iopvDisplay)}` : '—';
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

  function renderTable(etfs, activeSrCode) {
    const body = $('etfTableBody');
    if (!body || !Array.isArray(etfs)) return;
    body.innerHTML = etfs.map((e) => {
      const pv = premVal(e);
      const q = e.quality || {};
      const iopvLabel = liveIopvSourceLabel(e.iopvSource);
      const iopvCell = iopvLabel
        ? `¥${fmtP(e.iopvDisplay)}<div style="font-size:11px;color:#64748b">${iopvLabel} · 净值 ¥${fmtP(e.nav)} (${esc(e.navDate || '--')})</div>`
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

  global.EtfRender = {
    renderTicker,
    renderVerdict,
    renderAnalytics,
    renderResearch,
    renderCards,
    renderTable,
    buildHBarChartSvg,
  };
})(window);
