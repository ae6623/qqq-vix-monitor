'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const MERGED = !!document.getElementById('liqLens');
  let state = null;
  let tfDays = 365;
  let showQqq = true;
  let opsFilter = 'all';
  let activeKpiIdx = null;
  let periodicMode = 'monthly';

  function fmtB(v) {
    return v == null || !Number.isFinite(v) ? '—' : `$${v.toFixed(2)}B`;
  }

  function fmtPct(v) {
    return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(1)}%`;
  }

  function fmtX(v) {
    return v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(2)}×`;
  }

  function renderTicker(s) {
    const el = $('bbTicker');
    if (!el) return;
    const tone = (v) => (v == null || v === 0 ? '' : v > 0 ? 'tkr-up' : 'tkr-down');
    const d30 = s.dgs30;
    const y30Val = d30 && d30.latest != null ? `${d30.latest.toFixed(2)}%` : '—';
    const y30Chg = d30 && d30.d20bp != null
      ? `<span class="tkr-chg ${tone(d30.d20bp)}">(${d30.d20bp >= 0 ? '+' : ''}${d30.d20bp}bp)</span>`
      : '';
    const paceDiff = s.last30dB != null && s.prev30dB != null ? s.last30dB - s.prev30dB : null;
    el.innerHTML = [
      `<span class="tkr-item">累计买回 <b>${esc(fmtB(s.totalAcceptedB))}</b></span>`,
      `<span class="tkr-item">近30日 <b class="${tone(paceDiff)}">${esc(fmtB(s.last30dB))}</b> <span class="tkr-chg">(${s.last30dOps || 0}次)</span></span>`,
      `<span class="tkr-item">长端占比 <b>${esc(fmtPct(s.longEndSharePct))}</b></span>`,
      `<span class="tkr-item">30Y美债 <b>${esc(y30Val)}</b> ${y30Chg}</span>`,
    ].join('');
  }

  function renderVerdict(v) {
    if (!window.UIKit || !UIKit.renderVerdictCard) return;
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
    UIKit.renderVerdictCard({
      badgeId: 'bbBadge',
      scoreId: 'bbScore',
      gridId: 'bbGrid',
      summaryId: 'bbSummary',
      prefix: 'ui-verdict',
      data,
      scoreText: v ? `综合得分 ${v.score >= 0 ? '+' : ''}${v.score} / 4` : '--',
    });
  }

  function renderBasisTrade(bt) {
    const badge = $('bbBasisBadge');
    const grid = $('bbBasisGrid');
    const note = $('bbBasisNote');
    if (!bt || !grid) return;
    if (badge) {
      badge.className = `ui-verdict-badge ${bt.tone || 'warn'}`;
      badge.textContent = bt.label || '--';
    }
    grid.innerHTML = (bt.items || []).map((it) => `
      <div class="bb-basis-item">
        <div class="bb-basis-k">${esc(it.name)}</div>
        <div class="bb-basis-v ${it.tone === 'up' ? 'bb-up' : it.tone === 'down' ? 'bb-down' : 'bb-warn'}">${esc(it.value)}</div>
        <div class="bb-basis-s">${esc(it.sub)}</div>
      </div>
    `).join('');
    if (note) note.textContent = bt.note || '';
    const concl = $('bbBasisConclusion');
    const c = bt.conclusion;
    if (concl && c) {
      concl.hidden = false;
      concl.className = `bb-basis-conclusion ${c.tone || 'warn'}`;
      const tag = $('bbBasisConclusionTag');
      const head = $('bbBasisConclusionHead');
      const detail = $('bbBasisConclusionDetail');
      if (tag) tag.textContent = c.signal || '观察';
      if (head) head.textContent = c.headline || '';
      if (detail) detail.textContent = c.detail || '';
    }
  }

  function renderKpis(s) {
    const cards = [
      {
        label: '近2年累计买回总额',
        val: fmtB(s.totalAcceptedB),
        sub: `共 ${s.totalOps} 次 · 流动性支持 ${fmtB(s.liqSupportB)} (${s.liqSupportOps}次) · 现金管理 ${fmtB(s.cashMgmtB)} (${s.cashMgmtOps}次)`,
      },
      {
        label: '近30日买回金额',
        val: fmtB(s.last30dB),
        sub: `${s.last30dOps} 次操作 · 前30日 ${fmtB(s.prev30dB)}`,
      },
      {
        label: '长端 (10Y–30Y) 买回占比',
        val: fmtPct(s.longEndSharePct),
        sub: `长端累计 ${fmtB(s.longEndB)} · 最新操作日 ${s.latestDate || '—'}`,
      },
      {
        label: '近10次均 Offer/Max',
        val: fmtX(s.avgOfferToMax),
        sub: `平均成交率 ${fmtPct(s.avgFillPct)} · 10Y ${s.dgs10?.latest != null ? s.dgs10.latest.toFixed(2) + '%' : '—'} / 30Y ${s.dgs30?.latest != null ? s.dgs30.latest.toFixed(2) + '%' : '—'}`,
      },
    ];
    $('kpiGrid').innerHTML = cards.map((c, idx) => {
      const isAct = activeKpiIdx === idx;
      return `
      <div class="bb-kpi-card${isAct ? ' active' : ''}" data-kpi="${idx}" title="点击展开/收起 日/月/年 同比环比对比图">
        <div class="bb-kpi-top">
          <div class="bb-kpi-label">${esc(c.label)}</div>
          <span class="bb-kpi-hint">${isAct ? '收起对比 ▴' : '同比/环比 ▾'}</span>
        </div>
        <div class="bb-kpi-val">${esc(c.val)}</div>
        <div class="bb-kpi-sub">${esc(c.sub)}</div>
      </div>
    `;
    }).join('');
  }

  function fmtSignedPct(v) {
    if (v == null || !Number.isFinite(v)) return '—';
    const cls = v > 0 ? 'bb-up' : v < 0 ? 'bb-down' : '';
    return `<span class="${cls}">${v > 0 ? '+' : ''}${v.toFixed(1)}%</span>`;
  }

  function buildFallbackPeriodic(st) {
    // 兜底：若命中旧缓存缺少 periodic 字段，直接从 operations 现场聚合，绝不空白
    const ops = Array.isArray(st?.operations) ? st.operations : [];
    if (!ops.length) return null;
    const r2 = (n) => Math.round(n * 100) / 100;
    const pct = (c, p) => (p && p > 0 ? r2(((c - p) / p) * 100) : null);
    const agg = (fn) => {
      const m = new Map();
      for (const o of ops) {
        if (!o.date) continue;
        const k = fn(o.date);
        if (!m.has(k)) m.set(k, { key: k, totalB: 0, longB: 0, ops: 0 });
        const r = m.get(k);
        r.totalB += o.acceptedB || 0;
        if (o.isLongEnd) r.longB += o.acceptedB || 0;
        r.ops += 1;
      }
      return [...m.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
    };
    const mk = (arr, isMonth) => {
      const mp = new Map(arr.map((x) => [x.key, x]));
      return arr.map((r, i) => {
        const prev = i > 0 ? arr[i - 1] : null;
        let yoy = null;
        if (isMonth) {
          const [y, mo] = r.key.split('-');
          const yr = mp.get(`${Number(y) - 1}-${mo}`);
          if (yr) yoy = pct(r.totalB, yr.totalB);
        } else if (r.key.length === 4 && prev) {
          yoy = pct(r.totalB, prev.totalB);
        }
        return {
          key: r.key,
          totalB: r2(r.totalB),
          longB: r2(r.longB),
          longPct: r.totalB > 0 ? r2((r.longB / r.totalB) * 100) : 0,
          ops: r.ops,
          momPct: prev ? pct(r.totalB, prev.totalB) : null,
          yoyPct: yoy,
        };
      });
    };
    return {
      daily: mk(agg((d) => d), false),
      monthly: mk(agg((d) => d.slice(0, 7)), true),
      yearly: mk(agg((d) => d.slice(0, 4)), false),
    };
  }

  function renderPeriodicChart(customRange = null) {
    const panel = $('periodicPanel');
    const wrap = $('periodicChartWrap');
    const statsEl = $('periodicStats');
    const titleSpan = panel?.querySelector('.bb-periodic-title > span:first-child');
    if (!panel || !wrap) return;
    const isOpen = activeKpiIdx !== null;
    panel.hidden = !isOpen;
    if (!isOpen || !state) return;

    const periodic = state.periodic || buildFallbackPeriodic(state);
    const fullList = periodic?.[periodicMode] || [];
    if (!fullList.length) {
      wrap.innerHTML = '<div class="liq-chart-empty">暂无周期对比数据</div>';
      if (statsEl) statsEl.innerHTML = '';
      return;
    }

    let sIdx = 0;
    let eIdx = fullList.length - 1;
    if (customRange) {
      sIdx = Math.max(0, Math.min(fullList.length - 2, customRange.s));
      eIdx = Math.max(sIdx + 1, Math.min(fullList.length - 1, customRange.e));
    } else if (periodicMode === 'daily' && fullList.length > 24) {
      sIdx = fullList.length - 24;
    }
    const list = fullList.slice(sIdx, eIdx + 1);

    let stage = wrap.querySelector(':scope > .ui-chart-stage');
    if (!stage) {
      wrap.innerHTML = '<div class="ui-chart-stage"></div>';
      stage = wrap.querySelector(':scope > .ui-chart-stage');
    }

    const W = Math.max(640, Math.round(wrap.clientWidth || 1000));
    const L = 54, R = 18, T = 24, B = 28;
    const latest = list[list.length - 1];

    // 卡 2（长端占比）→ 面积折线图；卡 3（Offer/Max）→ 抛压折线图；卡 0/1 → 堆叠柱状图
    const isLongLine = activeKpiIdx === 2;
    const isOtmLine = activeKpiIdx === 3;
    const CZ = window.ChartZoom;
    const baseKey = `buybacks:${activeKpiIdx}:${periodicMode}:${fullList.length}:${fullList[0]?.key || ''}:${fullList[fullList.length - 1]?.key || ''}:${sIdx}:${eIdx}`;
    const czState = CZ ? CZ.state(wrap) : { xZoom: 1, xCenter: 0.5, yZoom: 1 };
    if (CZ) CZ.ensureBase(wrap, baseKey);
    const baseList = list;

    if (isLongLine || isOtmLine) {
      const mp = 3;
      const xView = CZ ? CZ.view(baseList.length, czState, mp) : { vs: 0, ve: baseList.length - 1, span: baseList.length, zoom: 1 };
      const vs = xView.vs;
      const ve = xView.ve;
      const list = baseList.slice(vs, ve + 1);
      const yZoom = CZ ? Math.max(1, Math.min(CZ.MAX_ZOOM, Number(czState.yZoom) || 1)) : 1;
      const H = Math.round(T + B + Math.max(60, 228 - T - B) * yZoom);
      const plotW = W - L - R;
      const plotH = H - T - B;
      const baseY = T + plotH;
      const vals = list.map((d) => (isLongLine ? (d.longPct ?? 0) : (d.avgOtm ?? 0)));
      const maxV = isLongLine ? 100 : Math.max(5, Math.ceil(Math.max(...vals, 4) * 1.15));
      const Y = (v) => T + (1 - v / maxV) * plotH;
      const step = list.length > 1 ? plotW / (list.length - 1) : plotW;
      const xs = list.map((_, i) => (list.length > 1 ? L + step * i : L + plotW / 2));
      const strokeColor = isLongLine ? '#fb7185' : '#f5b942';
      const gradId = isLongLine ? 'bbAreaLong' : 'bbAreaOtm';

      if (titleSpan) {
        titleSpan.textContent = isLongLine
          ? '长端 (10Y–30Y) 买回占比走势（面积折线）'
          : '一级交易商抛压 Offer/Max 走势（折线）';
      }
      if (statsEl) {
        if (isLongLine) {
          statsEl.innerHTML = `<span>最新(${esc(latest.key)}): <b>${fmtPct(latest.longPct)}</b></span> · <span>长端 ${fmtB(latest.longB)} / 总计 ${fmtB(latest.totalB)}</span>`;
        } else {
          statsEl.innerHTML = `<span>最新(${esc(latest.key)}): <b>${fmtX(latest.avgOtm)}</b></span> · <span>平均成交率 ${fmtPct(latest.avgFill)}</span>`;
        }
      }

      const linePath = xs.map((x, i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${Y(vals[i]).toFixed(1)}`).join(' ');
      const areaPath = `${linePath} L${xs[xs.length - 1].toFixed(1)},${baseY} L${xs[0].toFixed(1)},${baseY} Z`;

      // 参考警戒线
      const refVal = isLongLine ? 40 : 4.0;
      const refLabel = isLongLine ? '40% 积极托底线' : '4.0× 抛压警戒线';
      const refY = Y(refVal);
      const refLine = `<line x1="${L}" x2="${W - R}" y1="${refY.toFixed(1)}" y2="${refY.toFixed(1)}" stroke="${strokeColor}" stroke-opacity="0.45" stroke-dasharray="4,4"/>`
        + `<text x="${W - R - 4}" y="${(refY - 5).toFixed(1)}" text-anchor="end" fill="${strokeColor}" font-size="10">${refLabel}</text>`;

      const dots = xs.map((x, i) => {
        const y = Y(vals[i]);
        const lbl = isLongLine ? `${vals[i].toFixed(0)}%` : `${vals[i].toFixed(1)}×`;
        const showLbl = list.length <= 15 || i === list.length - 1 || i % 3 === 0;
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3" fill="${strokeColor}" stroke="#0b1220" stroke-width="1.2"/>`
          + (showLbl ? `<text x="${x.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="9.5">${lbl}</text>` : '');
      }).join('');

      const yTicks = [maxV, maxV / 2, 0].map((v, idx) =>
        `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${idx === 2 ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.1)'}" ${idx === 2 ? '' : 'stroke-dasharray="3,3"'}/>`
        + `<text x="${L - 8}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11">${isLongLine ? v.toFixed(0) + '%' : v.toFixed(1) + '×'}</text>`
      ).join('');

      const labelStep = Math.max(1, Math.ceil(list.length / 8));
      const xTicks = list.map((d, i) => {
        if (i % labelStep !== 0 && i !== list.length - 1) return '';
        const txt = periodicMode === 'daily' ? d.key.slice(5) : d.key;
        return `<text x="${xs[i].toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="11">${esc(txt)}</text>`;
      }).join('');

      const toolbarHtml = CZ ? CZ.toolbar({ showX: true, showY: true }) : '';
      stage.innerHTML = `${toolbarHtml}<div class="liq-chart-box">
        <div class="liq-chart-legend">
          <span><i style="background:${strokeColor}"></i>${isLongLine ? '长端 10Y–30Y 占比 (%)' : '一级交易商报价倍数 Offer/Max (×)'}</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.32"/>
              <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          ${yTicks}
          ${refLine}
          <path d="${areaPath}" fill="url(#${gradId})"/>
          <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linejoin="round"/>
          ${dots}
          ${xTicks}
          <line class="liq-chart-guide" x1="0" x2="0" y1="${T}" y2="${baseY}" stroke="#94a3b8" stroke-dasharray="3,3" opacity="0"/>
          <rect class="liq-hit" x="${L}" y="${T}" width="${plotW}" height="${plotH}" fill="transparent"/>
        </svg>
        <div class="chart-tip"></div>
      </div>`;

      if (window.UIKit && UIKit.bindCrosshair) {
        UIKit.bindCrosshair(stage.querySelector('.liq-chart-box'), {
          W,
          xs,
          onIndex: (i) => {
            const d = list[i];
            if (!d) return '';
            return `<div><b>${esc(d.key)}</b> (${d.ops}次)</div>`
              + `<div>长端占比：<b>${fmtPct(d.longPct)}</b> (${fmtB(d.longB)} / ${fmtB(d.totalB)})</div>`
              + `<div>Offer/Max：<b>${fmtX(d.avgOtm)}</b> · 成交率 ${fmtPct(d.avgFill)}</div>`
              + `<div>环比 MoM：${fmtSignedPct(d.momPct)} · 同比 YoY：${fmtSignedPct(d.yoyPct)}</div>`;
          },
        });
      }
      if (CZ) {
        CZ.bind(wrap, {
          svgSelector: 'svg',
          hitSelector: '.liq-hit',
          getTotal: () => baseList.length,
          minPoints: mp,
          onChange: () => renderPeriodicChart(customRange),
        });
      }
      if (!customRange && fullList.length > 3 && window.UIKit && UIKit.mountTimeBrush) {
        const oldBrush = wrap.querySelector(':scope > .ui-brush');
        if (oldBrush) oldBrush.remove();
        UIKit.mountTimeBrush(wrap, {
          dates: fullList.map((d) => d.key),
          startIdx: sIdx,
          endIdx: eIdx,
          minSpan: 3,
          onChange: (ns, ne) => renderPeriodicChart({ s: ns, e: ne }),
        });
      }
      return;
    }

    if (CZ) CZ.destroy(wrap);
    const H = 228;
    const plotW = W - L - R;
    const plotH = H - T - B;
    const baseY = T + plotH;

    // 卡 0 / 卡 1：周期买回规模堆叠柱状图（每根柱子都标数字）
    if (titleSpan) {
      titleSpan.textContent = '周期买回规模对比（总买回 vs 长端 10Y–30Y）';
    }
    if (statsEl) {
      statsEl.innerHTML = [
        `<span>最新(${esc(latest.key)}): <b>${fmtB(latest.totalB)}</b></span>`,
        `<span>环比 ${fmtSignedPct(latest.momPct)}</span>`,
        `<span>同比 ${fmtSignedPct(latest.yoyPct)}</span>`,
      ].join(' · ');
    }

    const maxV = Math.max(...list.map((d) => d.totalB), 1) * 1.18;
    const step = plotW / list.length;
    const barW = Math.max(8, Math.min(36, step * 0.52));
    const Y = (v) => T + (1 - v / maxV) * plotH;

    const defs = `<defs>
      <linearGradient id="bbGradShort" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.88"/>
        <stop offset="100%" stop-color="#0284c7" stop-opacity="0.35"/>
      </linearGradient>
      <linearGradient id="bbGradLong" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fb7185" stop-opacity="0.92"/>
        <stop offset="100%" stop-color="#e11d48" stop-opacity="0.38"/>
      </linearGradient>
    </defs>`;

    const xs = [];
    const dense = list.length > 14;
    const bars = list.map((d, i) => {
      const cx = L + step * (i + 0.5);
      xs.push(cx);
      const x = cx - barW / 2;
      const yTot = Y(d.totalB);
      const yLong = Y(d.longB);
      const hLong = Math.max(0, baseY - yLong);
      const nonLongB = Math.max(0, d.totalB - d.longB);
      const hShort = nonLongB > 0 ? Math.max(1, yLong - yTot) : 0;

      let g = '';
      if (hLong > 0.5) {
        g += `<rect x="${x.toFixed(1)}" y="${yLong.toFixed(1)}" width="${barW.toFixed(1)}" height="${hLong.toFixed(1)}" rx="3" fill="url(#bbGradLong)"/>`;
      }
      if (hShort > 0.5) {
        g += `<rect x="${x.toFixed(1)}" y="${yTot.toFixed(1)}" width="${barW.toFixed(1)}" height="${hShort.toFixed(1)}" rx="3" fill="url(#bbGradShort)"/>`;
      }
      if (d.totalB > 0) {
        const lbl = dense ? `${d.totalB.toFixed(1)}B` : `$${d.totalB.toFixed(1)}B`;
        g += `<text x="${cx.toFixed(1)}" y="${(yTot - 5).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="${dense ? '9' : '10.5'}" font-weight="500">${lbl}</text>`;
      }
      return g;
    }).join('');

    const yTicks = [maxV, maxV / 2, 0].map((v, idx) =>
      `<line x1="${L}" x2="${W - R}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${idx === 2 ? 'rgba(148,163,184,0.28)' : 'rgba(148,163,184,0.1)'}" ${idx === 2 ? '' : 'stroke-dasharray="3,3"'}/>`
      + `<text x="${L - 8}" y="${(Y(v) + 3.5).toFixed(1)}" text-anchor="end" fill="#64748b" font-size="11">$${v.toFixed(0)}B</text>`
    ).join('');

    const labelStep = Math.max(1, Math.ceil(list.length / 8));
    const xTicks = list.map((d, i) => {
      if (i % labelStep !== 0 && i !== list.length - 1) return '';
      const cx = L + step * (i + 0.5);
      const txt = periodicMode === 'daily' ? d.key.slice(5) : d.key;
      return `<text x="${cx.toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#64748b" font-size="11">${esc(txt)}</text>`;
    }).join('');

    stage.innerHTML = `<div class="liq-chart-box">
      <div class="liq-chart-legend">
        <span><i style="background:#38bdf8"></i>短/中端买回 ($B)</span>
        <span><i style="background:#fb7185"></i>长端 10Y–30Y ($B)</span>
      </div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}">
        ${defs}
        ${yTicks}
        ${bars}
        ${xTicks}
        <line class="liq-chart-guide" x1="0" x2="0" y1="${T}" y2="${baseY}" stroke="#94a3b8" stroke-dasharray="3,3" opacity="0"/>
        <rect class="liq-hit" x="${L}" y="${T}" width="${plotW}" height="${plotH}" fill="transparent"/>
      </svg>
      <div class="chart-tip"></div>
    </div>`;

    if (window.UIKit && UIKit.bindCrosshair) {
      UIKit.bindCrosshair(stage.querySelector('.liq-chart-box'), {
        W,
        xs,
        onIndex: (i) => {
          const d = list[i];
          if (!d) return '';
          return `<div><b>${esc(d.key)}</b> (${d.ops}次)</div>`
            + `<div>总买回：<b>${fmtB(d.totalB)}</b></div>`
            + `<div>长端 10Y–30Y：${fmtB(d.longB)} (${fmtPct(d.longPct)})</div>`
            + `<div>环比 MoM：${fmtSignedPct(d.momPct)}</div>`
            + `<div>同比 YoY：${fmtSignedPct(d.yoyPct)}</div>`;
        },
      });
    }
    if (!customRange && fullList.length > 3 && window.UIKit && UIKit.mountTimeBrush) {
      const oldBrush = wrap.querySelector(':scope > .ui-brush');
      if (oldBrush) oldBrush.remove();
      UIKit.mountTimeBrush(wrap, {
        dates: fullList.map((d) => d.key),
        startIdx: sIdx,
        endIdx: eIdx,
        minSpan: 3,
        onChange: (ns, ne) => renderPeriodicChart({ s: ns, e: ne }),
      });
    }
  }

  function renderChart() {
    const wrap = $('cumChartWrap');
    if (!state || !Array.isArray(state.cumHist) || !state.cumHist.length) {
      wrap.innerHTML = '<p style="color:#94a3b8;padding:24px 0;">暂无累计买回历史数据</p>';
      return;
    }
    const rangeMonths = tfDays === 90 ? 3 : tfDays === 180 ? 6 : tfDays === 365 ? 12 : 0;

    if (window.UIKit && UIKit.renderDetailChart) {
      const boxW = Math.max(640, Math.round(wrap.clientWidth || 1000));
      UIKit.renderDetailChart(
        wrap,
        { label: '累计买回 ($B)', hist: state.cumHist },
        {
          rangeMonths,
          overlayQQQ: showQqq,
          qqq: state.qqqHist || null,
          unit: 'B',
          digits: 2,
          width: boxW,
          height: 260,
        }
      );
    }
  }

  function renderBuckets(buckets) {
    const body = $('bucketsBody');
    if (!Array.isArray(buckets) || !buckets.length) {
      body.innerHTML = '<tr><td colspan="7" style="text-align:center;color:#94a3b8;">暂无期限桶数据</td></tr>';
      return;
    }
    body.innerHTML = buckets.map((b) => {
      const tag = b.isLongEnd ? ' <span class="bb-tag bb-tag-long">长端</span>' : '';
      const otmCls = b.avgOfferToMax != null ? (b.avgOfferToMax >= 4 ? 'bb-down' : b.avgOfferToMax <= 2.5 ? 'bb-up' : '') : '';
      return `
        <tr>
          <td><strong>${esc(b.bucket)}</strong>${tag}</td>
          <td>${esc(b.securityType)}</td>
          <td>${b.ops}</td>
          <td><strong>${fmtB(b.totalB)}</strong></td>
          <td>${fmtPct(b.sharePct)}</td>
          <td>${fmtPct(b.avgFillPct)}</td>
          <td class="${otmCls}">${fmtX(b.avgOfferToMax)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderOps() {
    const body = $('opsBody');
    if (!state || !Array.isArray(state.operations)) return;
    const rows = state.operations.filter((o) => {
      if (opsFilter === 'liq') return /Liquidity/i.test(o.type);
      if (opsFilter === 'cash') return /Cash/i.test(o.type);
      if (opsFilter === 'long') return o.isLongEnd;
      return true;
    });
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="8" style="text-align:center;color:#94a3b8;">当前筛选条件下无记录</td></tr>';
      return;
    }
    body.innerHTML = rows.map((o) => {
      const isLiq = /Liquidity/i.test(o.type);
      const typeTag = isLiq
        ? '<span class="bb-tag bb-tag-liq">流动性支持</span>'
        : '<span class="bb-tag bb-tag-cash">现金管理</span>';
      const longTag = o.isLongEnd ? ' <span class="bb-tag bb-tag-long">长端</span>' : '';
      const otmCls = o.offerToMax != null ? (o.offerToMax >= 4 ? 'bb-down' : o.offerToMax <= 2.5 ? 'bb-up' : '') : '';
      return `
        <tr>
          <td>${esc(o.date)}</td>
          <td>${typeTag}</td>
          <td>${esc(o.bucket)}${longTag}</td>
          <td>${fmtB(o.maxB)}</td>
          <td>${fmtB(o.offeredB)}</td>
          <td><strong>${fmtB(o.acceptedB)}</strong></td>
          <td>${fmtPct(o.fillPct)}</td>
          <td class="${otmCls}">${fmtX(o.offerToMax)}</td>
        </tr>
      `;
    }).join('');
  }

  function renderAll(data) {
    state = data;
    if (!MERGED) {
      const livePill = $('livePill');
      const liveText = $('liveText');
      if (data.stale) {
        livePill.className = 'live-pill stale';
        liveText.textContent = '缓存回退';
      } else {
        livePill.className = 'live-pill ok';
        liveText.textContent = data.cached ? '缓存命中' : '实时';
      }
      if (data.updatedAt) {
        const d = new Date(data.updatedAt);
        $('asof').textContent = window.SiteHeader.formatAsof(d);
      }
    }
    const errBanner = $('errBanner');
    if (Array.isArray(data.errors) && data.errors.length) {
      errBanner.hidden = false;
      errBanner.textContent = '部分数据源异常：' + data.errors.join(' | ');
    } else {
      errBanner.hidden = true;
    }

    renderTicker(data.summary || {});
    renderVerdict(data.verdict);
    renderBasisTrade(data.basisTrade);
    renderKpis(data.summary || {});
    renderPeriodicChart();
    renderChart();
    renderBuckets(data.buckets || []);
    renderOps();
  }

  async function load(force = false) {
    const btn = $('refreshBtn');
    btn.disabled = true;
    try {
      const res = await fetch('/api/buybacks' + (force ? '?refresh=1' : ''));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderAll(data);
    } catch (e) {
      const errBanner = $('errBanner');
      errBanner.hidden = false;
      errBanner.textContent = '加载失败：' + (e.message || e);
      if (!MERGED) $('liveText').textContent = '异常';
    } finally {
      btn.disabled = false;
    }
  }

  // 事件绑定
  $('refreshBtn').addEventListener('click', () => load(true));

  $('kpiGrid').addEventListener('click', (e) => {
    const card = e.target.closest('.bb-kpi-card');
    if (!card) return;
    const idx = Number(card.dataset.kpi);
    if (activeKpiIdx === idx) {
      activeKpiIdx = null;
    } else {
      activeKpiIdx = idx;
      // 按所点卡片自动切换最匹配的默认周期
      periodicMode = idx === 0 ? 'yearly' : idx === 3 ? 'daily' : 'monthly';
      $('periodicRange').querySelectorAll('button').forEach((b) => {
        b.classList.toggle('active', b.dataset.mode === periodicMode);
      });
    }
    if (state) renderKpis(state.summary || {});
    renderPeriodicChart();
  });

  $('periodicClose').addEventListener('click', () => {
    activeKpiIdx = null;
    if (state) renderKpis(state.summary || {});
    renderPeriodicChart();
  });

  $('periodicRange').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-mode]');
    if (!btn) return;
    periodicMode = btn.dataset.mode || 'monthly';
    $('periodicRange').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    renderPeriodicChart();
  });

  const qqqToggle = $('qqqToggle');
  qqqToggle.addEventListener('click', () => {
    showQqq = !showQqq;
    qqqToggle.setAttribute('aria-pressed', String(showQqq));
    renderChart();
  });

  $('tfGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-days]');
    if (!btn) return;
    tfDays = Number(btn.dataset.days) || 0;
    $('tfGroup').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    renderChart();
  });

  $('opsFilterGroup').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    opsFilter = btn.dataset.filter || 'all';
    $('opsFilterGroup').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    renderOps();
  });

  document.addEventListener('site:moduleexpand', (e) => {
    const id = e.detail && e.detail.id;
    if (!state || id !== 'bbCum') return;
    renderPeriodicChart();
    renderChart();
  });

  load(false);
})();
