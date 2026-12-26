/* AI 工厂大脑（/factory）云脑驾驶舱主脚本：
 *   - 3D 工厂 ↔ 8 工位横向工作流 ↔ 每工位原生 SVG 三列数据血缘链路图（输入→加工公式→输出）
 *   - 工位 4 纳指三 ETF 专线全因子拆解（V1/V2 对照、溢价走廊、8 因子逐项贡献）
 *   - 云脑沙盘推演台（任选起点工位 + 调参 → POST /api/ai/factory/simulate 真实逐步公式计算追踪）
 *   - 预警归因与一键处置中心（为何预警 + 影响 + 一键 heal_module 自愈 / 追问 AI / 忽略） */
(function () {
  'use strict';

  const { esc } = window.AppDom;
  const $ = (id) => document.getElementById(id);

  const state = {
    data: null,
    activeId: 'etf_line',
    jsonMode: 'output',
    demoTimer: null,
    autoRotate: true,
    busyMonitor: false,
    busySim: false,
    busyHealId: null,
    alertFeedback: '',
    simResult: null,
    simStart: 'etf_line',
    simInitialized: false,
    engineName: '初始化中…',
  };

  let scene3d = null;

  function toneCls(tone) {
    if (tone === 'up') return 'is-up';
    if (tone === 'down') return 'is-down';
    if (tone === 'warn') return 'is-warn';
    if (tone === 'accent') return 'is-accent';
    return '';
  }

  function fmtTime(ts) {
    if (!ts) return '--';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
    const p = (v) => String(v).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function fmtPct(v) {
    if (v == null || !Number.isFinite(Number(v))) return '--';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function cut(s, maxLen) {
    const str = String(s == null ? '' : s);
    return str.length > maxLen ? `${str.slice(0, maxLen - 1)}…` : str;
  }

  function getActiveStage() {
    const stages = state.data?.stages || [];
    return stages.find((s) => s.id === state.activeId) || stages[0] || null;
  }

  /* ---------------- 原生 SVG 三列动态数据血缘链路图（1:1 像素容器宽度 + 流动脉冲光球 + 悬停高亮） ---------------- */
  function buildLineageSvg(lineage, stageName, containerWidth) {
    if (!lineage) return '';
    const ins = Array.isArray(lineage.inputs) ? lineage.inputs : [];
    const ops = Array.isArray(lineage.transforms) ? lineage.transforms : [];
    const outs = Array.isArray(lineage.outputs) ? lineage.outputs : [];
    const maxRows = Math.max(ins.length, ops.length, outs.length, 1);

    // 严格按容器实际宽度 1:1 构图（绝不固定 920px 后靠 CSS 拉伸成巨人字号），高恒定 ~270px、超宽屏自然铺满不截断
    const W = Math.max(760, Math.min(2200, Math.round(containerWidth || 1040)));
    const padX = 12;
    const gapX = Math.max(66, Math.min(150, Math.round(W * 0.08)));
    const colW = Math.floor((W - padX * 2 - gapX * 2) / 3);
    const colX = [padX, padX + colW + gapX, padX + (colW + gapX) * 2];

    const cardH = 68;
    const gapY = 12;
    const topY = 30;
    const H = topY + maxRows * cardH + Math.max(0, maxRows - 1) * gapY + 12;

    // 按实际列宽动态算字数截断上限（中文按 ~11.5px/字，宽屏几乎完全不截断）
    const maxChTitle = Math.max(16, Math.floor((colW - 24) / 13));
    const maxChVal = Math.max(20, Math.floor((colW - 24) / 10.5));
    const maxChSub = Math.max(22, Math.floor((colW - 24) / 9.8));

    const layoutCol = (list, x, prefix) => {
      const totalH = list.length * cardH + Math.max(0, list.length - 1) * gapY;
      const startY = topY + Math.max(0, ((H - topY - 10) - totalH) / 2);
      return list.map((item, idx) => ({
        id: `${prefix}_${idx}`,
        item,
        x,
        y: startY + idx * (cardH + gapY),
        cy: startY + idx * (cardH + gapY) + cardH / 2,
      }));
    };

    const inNodes = layoutCol(ins, colX[0], 'in');
    const opNodes = layoutCol(ops, colX[1], 'op');
    const outNodes = layoutCol(outs, colX[2], 'out');

    const edges = [];
    const pulses = [];
    let edgeSeq = 0;
    const addEdge = (a, b, isOut) => {
      edgeSeq += 1;
      const x1 = a.x + colW;
      const y1 = a.cy;
      const x2 = b.x;
      const y2 = b.cy;
      const mx = (x1 + x2) / 2;
      const d = `M ${x1} ${y1.toFixed(1)} C ${mx.toFixed(1)} ${y1.toFixed(1)}, ${mx.toFixed(1)} ${y2.toFixed(1)}, ${x2} ${y2.toFixed(1)}`;
      const pid = `linPath_${edgeSeq}`;
      const dur = (isOut ? 2.1 : 2.4) + (edgeSeq % 3) * 0.35;
      const begin = ((edgeSeq * 0.37) % 1.8).toFixed(2);
      const attrs = `data-from="${a.id}" data-to="${b.id}"`;
      edges.push(`<path id="${pid}" d="${d}" class="fac-lin-edge-bg" ${attrs}></path>`);
      edges.push(`<path d="${d}" class="${isOut ? 'fac-lin-edge-out' : 'fac-lin-edge'}" ${attrs}></path>`);
      pulses.push(`<g class="fac-lin-pulse-wrap" ${attrs}>
        <circle r="3.4" class="${isOut ? 'fac-lin-pulse-out' : 'fac-lin-pulse-in'}">
          <animateMotion dur="${dur.toFixed(2)}s" begin="${begin}s" repeatCount="indefinite" path="${d}" />
        </circle>
        <circle r="6.5" class="${isOut ? 'fac-lin-pulse-out' : 'fac-lin-pulse-in'}" opacity="0.24">
          <animateMotion dur="${dur.toFixed(2)}s" begin="${begin}s" repeatCount="indefinite" path="${d}" />
        </circle>
      </g>`);
    };

    for (const a of inNodes) {
      for (const b of opNodes) addEdge(a, b, false);
    }
    for (const a of opNodes) {
      for (const b of outNodes) addEdge(a, b, true);
    }

    const renderBox = (n, boxCls, line1, line2, line3, fullTip) => `<g class="fac-lin-node" data-lin-id="${n.id}" data-lin-tip="${esc(fullTip)}">
      <rect x="${n.x}" y="${n.y.toFixed(1)}" width="${colW}" height="${cardH}" rx="8" class="${boxCls}"></rect>
      <text x="${n.x + 12}" y="${(n.y + 21).toFixed(1)}" class="fac-lin-name">${esc(cut(line1, maxChTitle))}</text>
      <text x="${n.x + 12}" y="${(n.y + 40).toFixed(1)}" class="fac-lin-val">${esc(cut(line2, maxChVal))}</text>
      <text x="${n.x + 12}" y="${(n.y + 57).toFixed(1)}" class="fac-lin-sub">${esc(cut(line3, maxChSub))}</text>
    </g>`;

    return `<div class="fac-lineage-box" id="facLineageBox">
      <div class="fac-lineage-head">
        <span class="fac-panel-title" style="margin:0">动态数据血缘链路图 · ${esc(stageName)}（实时流动光脉 · 悬停或点击节点追踪上下游）</span>
        <span class="fac-tl-meta">1:1 自适应 ${W}×${H}px · 零拉伸</span>
      </div>
      <div class="fac-lineage-stage">
        <svg class="fac-lineage-svg" id="facLineageSvg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(stageName)} 输入加工输出动态血缘链路图">
          <text x="${colX[0]}" y="16" class="fac-lin-col-title">① 原始抽取输入 (INPUTS)</text>
          <text x="${colX[1]}" y="16" class="fac-lin-col-title">② 加工算子与公式 (TRANSFORMS)</text>
          <text x="${colX[2]}" y="16" class="fac-lin-col-title">③ 产出指标与去向 (OUTPUTS)</text>
          ${edges.join('')}
          ${pulses.join('')}
          ${inNodes.map((n) => renderBox(n, 'fac-lin-box-in', n.item.name, n.item.sample, `字段：${n.item.field || '--'}`, `【输入】${n.item.name}｜实时值：${n.item.sample}｜字段：${n.item.field || '--'}`)).join('')}
          ${opNodes.map((n) => renderBox(n, 'fac-lin-box-op', `${n.item.step}. ${n.item.op}`, n.item.formula, `入口：${n.item.codeRef || '--'}`, `【加工算子】${n.item.op}｜公式/逻辑：${n.item.formula}｜代码入口：${n.item.codeRef || '--'}`)).join('')}
          ${outNodes.map((n) => renderBox(n, 'fac-lin-box-out', n.item.name, n.item.sample, `流向：${n.item.consumer || '--'}`, `【产出】${n.item.name}｜实时结果：${n.item.sample}｜下游消费：${n.item.consumer || '--'}`)).join('')}
        </svg>
      </div>
      <div class="fac-lin-detail-bar" id="facLinDetailBar">悬停或点击上方任意血缘节点，查看完整不截断的字段数值、公式说明并高亮关联上下游链路。</div>
    </div>`;
  }

  function bindLineageInteractions() {
    const svg = $('facLineageSvg');
    const detailBar = $('facLinDetailBar');
    if (!svg) return;
    let lockedId = null;

    const applyFocus = (focusId) => {
      if (!focusId) {
        svg.classList.remove('has-focus');
        svg.querySelectorAll('.is-hi').forEach((el) => el.classList.remove('is-hi'));
        if (detailBar) detailBar.textContent = '悬停或点击上方任意血缘节点，查看完整不截断的字段数值、公式说明并高亮关联上下游链路。';
        return;
      }
      svg.classList.add('has-focus');
      svg.querySelectorAll('.is-hi').forEach((el) => el.classList.remove('is-hi'));
      const relatedNodes = new Set([focusId]);
      svg.querySelectorAll('[data-from][data-to]').forEach((el) => {
        const f = el.getAttribute('data-from');
        const t = el.getAttribute('data-to');
        if (f === focusId || t === focusId) {
          el.classList.add('is-hi');
          relatedNodes.add(f);
          relatedNodes.add(t);
        }
      });
      relatedNodes.forEach((nid) => {
        const nd = svg.querySelector(`[data-lin-id="${nid}"]`);
        if (nd) nd.classList.add('is-hi');
      });
      const focusNode = svg.querySelector(`[data-lin-id="${focusId}"]`);
      if (focusNode && detailBar) {
        detailBar.innerHTML = `<strong>链路追踪：</strong>${esc(focusNode.getAttribute('data-lin-tip') || '')}`;
      }
    };

    svg.addEventListener('pointerover', (e) => {
      if (lockedId) return;
      const nd = e.target.closest('[data-lin-id]');
      if (nd) applyFocus(nd.getAttribute('data-lin-id'));
    });
    svg.addEventListener('pointerleave', () => {
      if (!lockedId) applyFocus(null);
    });
    svg.addEventListener('click', (e) => {
      const nd = e.target.closest('[data-lin-id]');
      if (!nd) { lockedId = null; applyFocus(null); return; }
      const nid = nd.getAttribute('data-lin-id');
      lockedId = lockedId === nid ? null : nid;
      applyFocus(lockedId);
    });
  }

  /* ---------------- 工位 4 专属：纳指三 ETF 全因子拆解面板 ---------------- */
  function renderEtfDeepPanel(deep) {
    if (!deep || !Array.isArray(deep.items)) return '';
    const b = deep.benchmarks || {};
    const benchPills = [
      `<span class="fac-pill is-accent">定价模式：${esc(b.usHolidayClosed ? '美股休市·境内独立定价' : b.pricingMode)}</span>`,
      `<span class="fac-pill">QQQ 现货：$${b.qqqLatest ?? '--'}（${fmtPct(b.qqq1dPct)} · ${esc(b.qqqDate)}）</span>`,
      `<span class="fac-pill">QQQ 夜盘：$${b.qqqExtPrice ?? '--'}（${fmtPct(b.qqqExtDeltaPct)} · ${esc(b.qqqExtStatus)}）</span>`,
      `<span class="fac-pill">NQ00Y 期货：${b.nq00yPrice ?? '--'}（${fmtPct(b.nq00yChgPct)}）</span>`,
      `<span class="fac-pill">161130 广发均价：${b.lof161130Price ?? '--'}（${fmtPct(b.lof161130ChgPct)}）</span>`,
      `<span class="fac-pill">USD/CNY：${fmtPct(b.fxChg1dPct)}</span>`,
    ].join('');

    const cards = deep.items.map((x) => {
      const stCls = x.status === 'ceiling' ? 'is-up' : x.status === 'high' ? 'is-warn' : 'is-down';
      const factorsHtml = (x.factors || []).length
        ? `<div class="fac-factor-list">
            <div class="fac-kpi-label" style="margin-bottom:2px">V2 收盘预判因子逐项贡献（合计 ${fmtPct(x.v2ClosePct)}）</div>
            ${x.factors.map((f) => {
              const fc = f.contributionPct > 0 ? 'is-up' : f.contributionPct < 0 ? 'is-down' : '';
              return `<div class="fac-factor-row" title="${esc(f.reason)}">
                <span class="fac-factor-name">${esc(f.name)}</span>
                <span class="fac-factor-val ${fc}">${fmtPct(f.contributionPct)} (${esc(f.status)})</span>
              </div>`;
            }).join('')}
          </div>`
        : '<div class="fac-tl-detail">当前暂无 V2 因子拆解明细</div>';

      return `<div class="fac-etf-card">
        <div class="fac-etf-card-head">
          <strong>${esc(x.name)} (${esc(x.code)})</strong>
          <span class="fac-pill ${stCls}">${esc(x.v2Action || x.statusLabel)}</span>
        </div>
        <div class="fac-tl-detail">
          现价 <b>${x.price ?? '--'}</b>（${fmtPct(x.chgPct)}）· 净值 ${x.nav ?? '--'}（${esc(x.navDate)}）· 申赎：<b>${esc(x.sgzt)}</b>
        </div>
        <div class="fac-tl-detail">
          溢价 <b class="${stCls === 'is-up' ? 'fac-factor-val is-up' : ''}">${x.premPct != null ? `${x.premPct}%` : '--'}</b>（${esc(x.premSource)}）· 警戒 ${x.warnLine}% / 天花板 ${x.ceiling}%${x.breachDropProbPct ? ` · 回落率 ${x.breachDropProbPct}%` : ''}
        </div>
        <div class="fac-tl-detail">
          V1 收盘 <b>${fmtPct(x.v1ClosePct)}</b> vs V2 收盘 <b>${fmtPct(x.v2ClosePct)}</b> · β ${x.beta ?? '--'} → 钝化 β_eff ${x.effectiveBeta ?? '--'} · 额 ${x.turnoverYi ?? '--'}亿（${x.amtMultiple ?? '--'}x）
        </div>
        ${factorsHtml}
      </div>`;
    }).join('');

    return `<div class="fac-panel-box" style="margin-bottom:12px">
      <div class="fac-lineage-head">
        <h4 class="fac-panel-title" style="margin:0">纳指三 ETF 全因子加工拆解（国泰 513100 · 华夏 513300 · 纳指科技 159509）</h4>
        <span class="fac-tl-meta">综合判定：${esc(deep.verdictLabel)} · 国泰−华夏价差：${deep.cathayHuaxiaSpread != null ? `${deep.cathayHuaxiaSpread > 0 ? '+' : ''}${deep.cathayHuaxiaSpread}%` : '--'}</span>
      </div>
      <div class="fac-etf-bench">${benchPills}</div>
      <div class="fac-etf-deep-grid">${cards}</div>
    </div>`;
  }

  /* ---------------- 顶栏 / KPI / 工作流 / 检查器 ---------------- */

  function renderTopTicker() {
    const s = state.data?.summary;
    const ticker = $('factoryTicker');
    if (!ticker || !s) return;
    ticker.innerHTML = [
      `<span class="vol-tk"><b>工位</b> ${s.totalStages} 站全链路</span>`,
      `<span class="vol-tk"><b>底仓</b> ${s.freshCaches}/${s.totalCaches} 新鲜</span>`,
      `<span class="vol-tk"><b>策略</b> ${s.totalStrategies} 套</span>`,
      `<span class="vol-tk"><b>WorldState</b> ${(s.worldBytes / 1024).toFixed(2)}KB</span>`,
      `<span class="vol-tk"><b>预警</b> ${s.openEvents} 待处理</span>`,
      `<span class="vol-tk"><b>IM</b> ${esc(s.notifyChannel)}</span>`,
    ].join('');
    const asof = $('asof');
    if (asof && state.data?.asOf) asof.textContent = `更新 ${state.data.asOf.slice(0, 16).replace('T', ' ')}`;
    const live = $('liveText');
    if (live) live.textContent = '工厂运转中';
  }

  function renderKpis() {
    const el = $('facKpiStrip');
    const s = state.data?.summary;
    if (!el || !s) return;
    const c = s.consensus || { bullish: 0, neutral: 0, bearish: 0 };
    const cards = [
      { label: 'L1/L2 数据底仓', value: `${s.freshCaches}/${s.totalCaches} 新鲜`, tone: s.freshCaches >= s.totalCaches ? 'down' : 'warn', jump: 'stage:warehouse' },
      { label: '统一策略引擎', value: `${s.totalStrategies} 套 / 14 组`, tone: 'accent', jump: 'stage:strategies' },
      { label: 'WorldState 压缩', value: `${(s.worldBytes / 1024).toFixed(2)} KB`, tone: 'down', jump: 'stage:world_state' },
      { label: '全站多空共识', value: `多${c.bullish} / 中${c.neutral} / 空${c.bearish}`, tone: c.bullish > c.bearish ? 'up' : c.bearish > c.bullish ? 'down' : 'warn', jump: 'stage:world_state' },
      { label: '哨兵待关注（点此处置）', value: `${s.openEvents} 告警 · ${s.selfHealedToday} 自愈`, tone: s.openEvents > 0 ? 'up' : 'down', jump: 'alerts' },
      { label: '大脑引擎 / 企微', value: `${s.llmMode === 'llm' ? s.llmModel : '0-Token'} · ${s.notifyChannel}`, tone: s.llmMode === 'llm' ? 'accent' : 'down', jump: 'stage:brain' },
    ];
    el.innerHTML = cards.map((k) => `<div class="fac-kpi is-clickable" data-kpi-jump="${esc(k.jump)}">
      <div class="fac-kpi-label">${esc(k.label)}</div>
      <div class="fac-kpi-val ${toneCls(k.tone)}">${esc(k.value)}</div>
    </div>`).join('');
  }

  function renderFlowRail() {
    const rail = $('facFlowRail');
    const stages = state.data?.stages || [];
    if (!rail) return;
    rail.innerHTML = stages.map((st, idx) => {
      const active = st.id === state.activeId ? ' is-active' : '';
      const arrow = idx < stages.length - 1 ? '<div class="fac-flow-arrow" aria-hidden="true">→</div>' : '';
      return `<button type="button" class="fac-node-card${active}" data-fac-stage="${esc(st.id)}">
        <div class="fac-node-top">
          <span class="fac-node-title">${esc(st.icon)} ${st.idx}. ${esc(st.shortName || st.name)}</span>
        </div>
        <div><span class="fac-pill ${toneCls(st.status?.tone)}">${esc(st.status?.label || '--')}</span></div>
        <div class="fac-node-desc">${esc(st.desc)}</div>
      </button>${arrow}`;
    }).join('');

    const activeSt = getActiveStage();
    const hint = $('facStepHint');
    if (hint && activeSt) {
      hint.textContent = `当前选中：工位 ${activeSt.idx}/${stages.length} · ${activeSt.name}（${activeSt.zone}）`;
    }
    const curIdx = stages.findIndex((s) => s.id === state.activeId);
    const prevBtn = $('facPrevBtn');
    const nextBtn = $('facNextBtn');
    if (prevBtn) prevBtn.disabled = curIdx <= 0;
    if (nextBtn) nextBtn.disabled = curIdx < 0 || curIdx >= stages.length - 1;
  }

  function renderInspector() {
    const host = $('facInspectorBody');
    const st = getActiveStage();
    if (!host || !st) return;

    const kpisHtml = (st.kpis || []).map((k) => `<div class="fac-kpi">
      <div class="fac-kpi-label">${esc(k.label)}</div>
      <div class="fac-kpi-val ${toneCls(k.tone)}">${esc(k.value)}</div>
    </div>`).join('');

    const availW = Math.max(760, Math.round((host.clientWidth || 1040) - 32));
    const lineageHtml = buildLineageSvg(st.lineage, st.name, availW);
    const etfDeepHtml = st.id === 'etf_line' && st.etfDeepDetail ? renderEtfDeepPanel(st.etfDeepDetail) : '';

    const cols = st.tableCols || [];
    const rows = st.tableRows || [];
    const tableHtml = rows.length
      ? `<div class="fac-table-wrap"><table class="fac-table">
          <thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${rows.map((r) => `<tr>${r.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>`
      : '<div class="fac-tl-detail">当前工位暂无表格记录</div>';

    const jsonObj = state.jsonMode === 'input' ? st.inputJson : st.outputJson;
    const jsonText = JSON.stringify(jsonObj || {}, null, 2);

    host.innerHTML = `<div class="fac-inspector-head">
        <div>
          <div class="eyebrow">工位 ${st.idx} · ${esc(st.zone)}</div>
          <h3 style="margin:2px 0 0;font-size:16px">${esc(st.icon)} ${esc(st.name)}</h3>
        </div>
        <div class="fac-hero-actions">
          <span class="fac-pill ${toneCls(st.status?.tone)}">${esc(st.status?.label || '--')}</span>
          <button type="button" class="fac-btn is-primary" data-sim-from="${esc(st.id)}">▶ 从此工位推演计算过程</button>
        </div>
      </div>
      <p style="margin:0 0 10px;font-size:12.5px;color:var(--c-muted)">${esc(st.desc)}</p>
      <div class="fac-inspector-kpis">${kpisHtml}</div>
      ${lineageHtml}
      ${etfDeepHtml}
      <div class="fac-inspector-grid">
        <div class="fac-panel-box">
          <h4 class="fac-panel-title">${esc(st.tableTitle || '结构化产物明细')}</h4>
          ${tableHtml}
        </div>
        <div class="fac-panel-box">
          <div class="fac-json-tabs">
            <button type="button" class="fac-btn${state.jsonMode === 'output' ? ' is-primary' : ''}" data-json-mode="output">输出产物 JSON</button>
            <button type="button" class="fac-btn${state.jsonMode === 'input' ? ' is-primary' : ''}" data-json-mode="input">输入定义 JSON</button>
          </div>
          <pre class="fac-json-pre">${esc(jsonText)}</pre>
        </div>
      </div>`;
    bindLineageInteractions();
  }

  /* ---------------- 云脑沙盘推演台 ---------------- */

  function renderSimControls() {
    const box = $('facSimControls');
    if (!box || !state.data) return;
    if (state.simInitialized && box.querySelector('#simStartStage')) return;
    const d = state.data.summary?.simDefaults || {};
    const stages = state.data.stages || [];
    box.innerHTML = `<form class="fac-sim-form" id="facSimForm">
      <div class="fac-sim-field">
        <label for="simStartStage">起点出发模块</label>
        <select class="fac-sim-select" id="simStartStage" name="startStage">
          ${stages.map((s) => `<option value="${esc(s.id)}"${s.id === state.simStart ? ' selected' : ''}>${s.idx}. ${esc(s.name)}</option>`).join('')}
        </select>
      </div>
      <div class="fac-sim-field">
        <label for="simQqqChg">模拟 QQQ 涨跌幅 (%)</label>
        <input class="fac-sim-input" id="simQqqChg" name="qqqChgPct" type="number" step="0.5" value="${esc(d.qqqChgPct ?? 0)}" />
      </div>
      <div class="fac-sim-field">
        <label for="simVix">模拟 VIX 指数</label>
        <input class="fac-sim-input" id="simVix" name="vix" type="number" step="0.5" value="${esc(d.vix ?? 18.5)}" />
      </div>
      <div class="fac-sim-field">
        <label for="simStale">模拟故障陈旧模块</label>
        <select class="fac-sim-select" id="simStale" name="staleModule">
          <option value="">无（正常）</option>
          <option value="cta">CTA 趋势与仓位 (cta)</option>
          <option value="liquidity">美元流动性 (liquidity)</option>
          <option value="etf">纳指 ETF 快照 (etf)</option>
        </select>
      </div>
      <div class="fac-sim-field">
        <label for="simP100">国泰 513100 溢价 (%)</label>
        <input class="fac-sim-input" id="simP100" name="prem513100" type="number" step="0.5" value="${esc(d.prem513100 ?? 20.33)}" />
      </div>
      <div class="fac-sim-field">
        <label for="simP300">华夏 513300 溢价 (%)</label>
        <input class="fac-sim-input" id="simP300" name="prem513300" type="number" step="0.5" value="${esc(d.prem513300 ?? 18.83)}" />
      </div>
      <div class="fac-sim-field">
        <label for="simP509">纳指科技 159509 溢价 (%)</label>
        <input class="fac-sim-input" id="simP509" name="prem159509" type="number" step="0.5" value="${esc(d.prem159509 ?? 40.67)}" />
      </div>
      <div class="fac-sim-field" style="justify-content:flex-end">
        <label>&nbsp;</label>
        <button type="submit" class="fac-btn is-primary" id="facRunSimBtn">${state.busySim ? '推演中…' : '▶ 从此模块推演计算过程'}</button>
      </div>
    </form>`;
    state.simInitialized = true;
  }

  function renderSimOutput() {
    const out = $('facSimOutput');
    if (!out) return;
    const r = state.simResult;
    if (!r) return;
    const b = r.consensusDiff?.before || {};
    const a = r.consensusDiff?.after || {};
    const head = `<div class="fac-feedback-bar">
      <strong>Dry-Run 沙盘推演完成（起点：${esc(r.startStage)}，未修改真实 DB）</strong>：
      共识 多${b.bullish}→<b>${a.bullish}</b> / 中${b.neutral}→<b>${a.neutral}</b> / 空${b.bearish}→<b>${a.bearish}</b> ·
      新增触发哨兵事件 <b>${(r.triggeredEvents || []).length}</b> 条
    </div>`;
    const stepsHtml = (r.steps || []).map((st) => `<div class="fac-trace-step">
      <div class="fac-trace-head">
        <strong>${esc(st.stageName)}</strong>
        <span class="fac-pill is-accent">${esc(st.outputSummary)}</span>
      </div>
      <div class="fac-trace-formula">加工公式：${esc(st.formula)}</div>
      <ul class="fac-trace-list">${(st.calcSteps || []).map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
    </div>`).join('');
    out.innerHTML = head + `<div class="fac-sim-trace">${stepsHtml}</div>`;
  }

  async function runSimulation(overrideStart) {
    const form = $('facSimForm');
    if (!form || state.busySim) return;
    if (overrideStart) {
      const sel = $('simStartStage');
      if (sel) sel.value = overrideStart;
      state.simStart = overrideStart;
    }
    state.busySim = true;
    const btn = $('facRunSimBtn');
    if (btn) { btn.disabled = true; btn.textContent = '推演计算中…'; }
    try {
      const fd = new FormData(form);
      const startStage = String(fd.get('startStage') || 'sources');
      const overrides = {
        qqqChgPct: Number(fd.get('qqqChgPct')),
        vix: Number(fd.get('vix')),
        prem513100: Number(fd.get('prem513100')),
        prem513300: Number(fd.get('prem513300')),
        prem159509: Number(fd.get('prem159509')),
        staleModule: String(fd.get('staleModule') || ''),
      };
      const res = await fetch('/api/ai/factory/simulate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startStage, overrides }),
      }).then((x) => x.json());
      if (!res.ok) throw new Error(res.error || '推演失败');
      state.simResult = res;
      renderSimOutput();
      // 同步在 3D 工厂聚焦到起点工位
      selectStage(startStage, true);
    } catch (e) {
      const out = $('facSimOutput');
      if (out) out.innerHTML = `<div class="fac-feedback-bar">推演异常：${esc(String(e && (e.message || e)))}</div>`;
    } finally {
      state.busySim = false;
      if (btn) { btn.disabled = false; btn.textContent = '▶ 从此模块推演计算过程'; }
    }
  }

  /* ---------------- 独立模块 1（指标预警）与独立模块 2（纯技术全自动自愈） ---------------- */

  let opsAutoRefreshTimer = null;

  function renderEventCard(a) {
    const isOpen = a.status === 'open' || a.status === 'escalated';
    const isHealed = a.status === 'self_healed';
    const sevCls = a.severity === 'P0' ? 'is-up' : a.severity === 'P1' ? 'is-warn' : '';
    const stText = isHealed ? '已自动自愈' : a.status === 'escalated' ? '待关注' : '待处理';
    const stCls = isHealed ? 'is-down' : 'is-up';
    const healBusy = state.busyHealId === a.id;
    return `<div class="fac-alert-card${isOpen ? ' is-open' : ''}${isHealed ? ' is-healed' : ''}">
      <div class="fac-alert-top">
        <div class="fac-hud-pills">
          <span class="fac-pill ${sevCls}">${esc(a.severity)}</span>
          <span class="fac-pill ${stCls}">${esc(stText)}</span>
          <span class="fac-pill">${esc(a.kind)}</span>
        </div>
        <span class="fac-tl-time">${esc(fmtTime(a.ts))}</span>
      </div>
      <div class="fac-alert-title">${esc(a.title)}</div>
      <div class="fac-alert-formula">${esc(a.formula)}</div>
      <div class="fac-alert-sec"><strong>为何触发：</strong>${esc(a.why)}</div>
      <div class="fac-alert-sec"><strong>影响范围：</strong>${esc(a.impact)}</div>
      ${a.resolutionSummary ? `<div class="fac-alert-sec"><strong>自动处置记录：</strong>${esc(a.resolutionSummary)}</div>` : ''}
      <div class="fac-alert-actions">
        ${a.canHeal ? `<button type="button" class="fac-btn is-heal" data-heal-event="${a.id}" data-heal-mod="${esc(a.healModuleKey || '')}"${healBusy ? ' disabled' : ''}>${healBusy ? '拉新自愈中…' : '⚡ 立即重拉此模块'}</button>` : ''}
        <button type="button" class="fac-btn is-primary" data-ask-alert="${esc(a.askPrompt)}">🧠 唤起大脑裁决</button>
        <button type="button" class="fac-btn" data-tl-stage="${esc(a.stageId)}">定位 3D 工位</button>
        ${isOpen ? `<button type="button" class="fac-btn" data-dismiss-alert="${a.id}">✓ 忽略</button>` : ''}
      </div>
    </div>`;
  }

  function renderAlerts() {
    const fb = $('facAlertFeedback');
    if (fb) fb.innerHTML = state.alertFeedback ? `<div class="fac-feedback-bar">${esc(state.alertFeedback)}</div>` : '';

    // 1. 业务指标预警模块（只放非 ops 的业务异动历史，彻底与技术问题隔离）
    const allAlerts = state.data?.alerts || [];
    const bizAlerts = Array.isArray(state.data?.marketEventAlerts)
      ? state.data.marketEventAlerts
      : allAlerts.filter((a) => a.kind !== 'ops');
    const bizOpen = bizAlerts.filter((a) => a.status === 'open' || a.status === 'escalated').length;
    const alertsMeta = $('facAlertsMeta');
    if (alertsMeta) alertsMeta.textContent = `纯业务指标预警 · 哨兵活跃异动 ${bizOpen} 条 / 近 ${bizAlerts.length} 条（已隔离技术运维）`;
    const bizSum = $('facBizEventsSummary');
    if (bizSum) bizSum.textContent = `哨兵历史业务异动事件：共 ${bizAlerts.length} 条（活跃 ${bizOpen} 条 · 点击展开，已隔离全部技术问题）`;
    const bizBox = $('facBizAlertsList');
    if (bizBox) {
      bizBox.innerHTML = bizAlerts.length
        ? bizAlerts.map(renderEventCard).join('')
        : '<div class="fac-tl-detail">暂无哨兵历史业务异动记录。</div>';
    }

    // 2. 纯技术链路与全自动自愈模块（只放 kind === 'ops'，且自动后台拉新，历史已自愈默认折叠）
    const opsActive = Array.isArray(state.data?.opsActiveAlerts)
      ? state.data.opsActiveAlerts
      : allAlerts.filter((a) => a.kind === 'ops' && (a.status === 'open' || a.status === 'escalated'));
    const opsHealed = Array.isArray(state.data?.opsHealedAlerts)
      ? state.data.opsHealedAlerts
      : allAlerts.filter((a) => a.kind === 'ops' && a.status === 'self_healed');
    const staleMods = Array.isArray(state.data?.staleCoreModules) ? state.data.staleCoreModules : [];
    const autoHeal = state.data?.opsAutoHeal || { runningModules: [], runningCount: 0, recentResults: [] };
    const sum = state.data?.summary || {};

    const opsMeta = $('facOpsMeta');
    if (opsMeta) {
      opsMeta.textContent = `底仓新鲜 ${sum.freshCaches ?? '--'}/${sum.totalCaches ?? '--'} · 陈旧 ${staleMods.length} · 后台拉新中 ${autoHeal.runningCount || 0} · 已自愈 ${opsHealed.length}`;
    }

    const banner = $('facOpsStatusBanner');
    if (banner) {
      if (autoHeal.runningCount > 0) {
        banner.innerHTML = `<div class="fac-ops-banner is-healing">
          <strong>🔄 后台全自动自愈引擎正在拉取新数据（无需人工处理）：</strong>
          正在后台静默刷新 ${autoHeal.runningCount} 个陈旧模块（<code>${esc(autoHeal.runningModules.join(', '))}</code>），拉取完成后将自动更新底仓并归档旧告警（页面 8 秒后自动复刷）。
        </div>`;
        if (!opsAutoRefreshTimer) {
          opsAutoRefreshTimer = setTimeout(() => {
            opsAutoRefreshTimer = null;
            loadFactory().catch(() => {});
          }, 8000);
        }
      } else if (opsActive.length > 0 || staleMods.length > 0) {
        const names = staleMods.map((m) => `${m.label}(${m.ageMin ?? '--'}m)`).join('、');
        banner.innerHTML = `<div class="fac-ops-banner is-warn">
          <strong>⚙️ 后台保鲜守护检测：</strong>
          当前有 ${staleMods.length} 个模块待刷新${names ? `（${esc(names)}）` : ''}，哨兵按 5 分钟防抖周期自动拉新；如遇休市/上游限流将自动保留旧值不崩页。
        </div>`;
      } else {
        banner.innerHTML = `<div class="fac-ops-banner is-ok">
          <strong>✅ 全站技术链路与缓存底仓健康（${esc(sum.freshCaches ?? '--')}/${esc(sum.totalCaches ?? '--')} 新鲜）：</strong>
          后台全自动自愈保鲜运行中，当前无未恢复的技术故障，无需任何人工处理。
        </div>`;
      }
    }

    const activeBox = $('facOpsActiveList');
    if (activeBox) {
      activeBox.innerHTML = opsActive.length
        ? opsActive.map(renderEventCard).join('')
        : '';
    }

    const healedFold = $('facOpsHealedFold');
    const healedSum = $('facOpsHealedSummary');
    const healedBox = $('facOpsHealedList');
    if (healedSum) healedSum.textContent = `历史后台已全自动自愈记录：共 ${opsHealed.length} 条（默认折叠，不干扰大盘监控）`;
    if (healedBox) {
      healedBox.innerHTML = opsHealed.length
        ? opsHealed.map(renderEventCard).join('')
        : '<div class="fac-tl-detail">近期暂无历史技术自愈记录。</div>';
    }
    if (healedFold && !opsHealed.length) healedFold.open = false;
  }

  async function handleHealAll() {
    const btn = $('facHealAllBtn');
    if (btn) { btn.disabled = true; btn.textContent = '后台拉新中…'; }
    try {
      const res = await fetch('/api/ai/factory/heal-all', { method: 'POST' }).then((r) => r.json());
      const started = Array.isArray(res.started) ? res.started : [];
      state.alertFeedback = started.length
        ? `🔄 已在后台并发触发 ${started.length} 个陈旧模块拉新（${started.join(', ')}），页面将在 8 秒后自动刷新最新状态。`
        : '✅ 当前所有核心缓存均为新鲜状态或已在后台拉新队列中，无需额外操作。';
      await loadFactory();
    } catch (e) {
      state.alertFeedback = `全量自愈请求异常：${String(e && (e.message || e))}`;
      renderAlerts();
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = '⚡ 立即全量自愈'; }
    }
  }

  async function handleHeal(eventId, moduleKey) {
    state.busyHealId = eventId;
    state.alertFeedback = '';
    renderAlerts();
    try {
      const res = await fetch('/api/ai/factory/heal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId, moduleKey }),
      }).then((r) => r.json());
      state.alertFeedback = res.ok
        ? `✅ 已成功执行 heal_module 刷新模块「${res.moduleKey}」并标记自愈。`
        : `⚠️ 刷新模块「${moduleKey}」未完全恢复：${res.error || res.healRes?.error || '上游降级，已保留旧缓存'}`;
      await loadFactory();
    } catch (e) {
      state.alertFeedback = `自愈请求失败：${String(e && (e.message || e))}`;
    } finally {
      state.busyHealId = null;
      renderAlerts();
    }
  }

  async function handleDismiss(eventId) {
    try {
      await fetch('/api/ai/events/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: eventId }),
      });
      state.alertFeedback = `已忽略并归档预警 #${eventId}。`;
      await loadFactory();
    } catch {}
  }

  function renderTimeline() {
    const box = $('facTimeline');
    const meta = $('facTimelineMeta');
    const items = state.data?.timeline || [];
    if (meta) meta.textContent = `共 ${items.length} 条 · 融合 WorldState 帧 / 0-Token 哨兵事件 / 大脑运行留痕（点击跳转对应 3D 工位）`;
    if (!box) return;
    if (!items.length) {
      box.innerHTML = '<div class="fac-tl-detail">暂无流转事件，点击上方「立即触发哨兵巡检」即可生成首帧流转记录。</div>';
      return;
    }
    box.innerHTML = items.map((it) => `<div class="fac-tl-row" data-tl-stage="${esc(it.stageId)}">
      <div class="fac-tl-main">
        <div><span class="fac-pill ${toneCls(it.tone)}">${esc(it.badge)}</span></div>
        <div class="fac-tl-title">${esc(it.title)}</div>
        <div class="fac-tl-detail">${esc(it.detail)}</div>
      </div>
      <div class="fac-tl-time">${esc(fmtTime(it.ts))}</div>
    </div>`).join('');
  }

  function selectStage(id, focus3d = true) {
    state.activeId = id;
    renderFlowRail();
    renderInspector();
    if (scene3d) scene3d.setActive(id, focus3d);
  }

  function stopDemo() {
    if (state.demoTimer) { clearInterval(state.demoTimer); state.demoTimer = null; }
    if (scene3d) scene3d.setDemoPlaying(false);
    const btn = $('facDemoBtn');
    if (btn) btn.textContent = '▶ 演示全链路流转';
  }

  function toggleDemo() {
    if (state.demoTimer) { stopDemo(); return; }
    const stages = state.data?.stages || [];
    if (!stages.length) return;
    const btn = $('facDemoBtn');
    if (btn) btn.textContent = '⏹ 停止全链路演示';
    if (scene3d) scene3d.setDemoPlaying(true);
    let idx = 0;
    selectStage(stages[0].id, true);
    state.demoTimer = setInterval(() => {
      idx = (idx + 1) % stages.length;
      selectStage(stages[idx].id, true);
    }, 2400);
  }

  async function loadFactory() {
    const url = '/api/ai/factory';
    const data = window.AppApi && typeof window.AppApi.getJson === 'function'
      ? await window.AppApi.getJson(url, { timeoutMs: 15000 })
      : await fetch(url).then((r) => r.json());
    if (!data || !data.ok) throw new Error(data?.error || '工厂状态加载失败');
    state.data = data;

    if (!scene3d && window.Factory3D) {
      const host = $('fac3dHost');
      if (host) {
        scene3d = window.Factory3D.mount(host, {
          stages: data.stages,
          activeId: state.activeId,
          autoRotate: state.autoRotate,
          onSelect: (id) => { stopDemo(); selectStage(id, true); },
          onEngineReady: (name) => {
            state.engineName = name;
            const pill = $('facEnginePill');
            if (pill) pill.textContent = `渲染引擎：${name}`;
          },
        });
      }
    } else if (scene3d) {
      scene3d.setStages(data.stages);
    }

    renderTopTicker();
    renderKpis();
    renderFlowRail();
    renderInspector();
    renderSimControls();
    renderAlerts();
    renderTimeline();
  }

  async function triggerMonitor() {
    if (state.busyMonitor) return;
    state.busyMonitor = true;
    const btn = $('facMonitorBtn');
    if (btn) { btn.disabled = true; btn.textContent = '哨兵巡检中…'; }
    try {
      await fetch('/api/ai/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'monitor' }),
      });
      await loadFactory();
    } finally {
      state.busyMonitor = false;
      if (btn) { btn.disabled = false; btn.textContent = '立即触发哨兵巡检'; }
    }
  }

  function applySimPreset(preset) {
    const d = state.data?.summary?.simDefaults || {};
    const set = (id, v) => { const el = $(id); if (el) el.value = v; };
    if (preset === 'crash') {
      set('simStartStage', 'sources'); set('simQqqChg', '-4.5'); set('simVix', '31'); set('simStale', '');
    } else if (preset === 'etf_hot') {
      set('simStartStage', 'etf_line'); set('simP100', '22.5'); set('simP300', '16.8'); set('simP509', '43.0'); set('simStale', '');
    } else if (preset === 'stale_ops') {
      set('simStartStage', 'warehouse'); set('simStale', 'cta');
    } else {
      set('simStartStage', 'sources'); set('simQqqChg', d.qqqChgPct ?? 0); set('simVix', d.vix ?? 18.5);
      set('simP100', d.prem513100 ?? 20.33); set('simP300', d.prem513300 ?? 18.83); set('simP509', d.prem159509 ?? 40.67); set('simStale', '');
    }
    runSimulation();
  }

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const nodeBtn = e.target.closest('[data-fac-stage]');
      if (nodeBtn) {
        stopDemo();
        selectStage(nodeBtn.getAttribute('data-fac-stage'), true);
        return;
      }
      const kpiJump = e.target.closest('[data-kpi-jump]');
      if (kpiJump) {
        const target = kpiJump.getAttribute('data-kpi-jump') || '';
        if (target === 'alerts') {
          $('facAlertsSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (target.startsWith('stage:')) {
          stopDemo();
          selectStage(target.slice(6), true);
          $('facInspectorSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }
      const jBtn = e.target.closest('[data-json-mode]');
      if (jBtn) {
        state.jsonMode = jBtn.getAttribute('data-json-mode') || 'output';
        renderInspector();
        return;
      }
      const simFrom = e.target.closest('[data-sim-from]');
      if (simFrom) {
        const sid = simFrom.getAttribute('data-sim-from');
        $('facSimSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        runSimulation(sid);
        return;
      }
      const simPreset = e.target.closest('[data-sim-preset]');
      if (simPreset) {
        applySimPreset(simPreset.getAttribute('data-sim-preset'));
        return;
      }
      const healBtn = e.target.closest('[data-heal-event]');
      if (healBtn) {
        handleHeal(Number(healBtn.getAttribute('data-heal-event')), healBtn.getAttribute('data-heal-mod'));
        return;
      }
      const askAlert = e.target.closest('[data-ask-alert]');
      if (askAlert) {
        if (window.SiteAiDrawer) window.SiteAiDrawer.ask(askAlert.getAttribute('data-ask-alert'));
        return;
      }
      const disBtn = e.target.closest('[data-dismiss-alert]');
      if (disBtn) {
        handleDismiss(Number(disBtn.getAttribute('data-dismiss-alert')));
        return;
      }
      const preset = e.target.closest('[data-fac-preset]');
      if (preset && scene3d) {
        stopDemo();
        scene3d.setPreset(preset.getAttribute('data-fac-preset'));
        return;
      }
      const tlRow = e.target.closest('[data-tl-stage]');
      if (tlRow) {
        stopDemo();
        selectStage(tlRow.getAttribute('data-tl-stage'), true);
        $('fac3dSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });

    document.addEventListener('submit', (e) => {
      if (e.target.closest('#facSimForm')) {
        e.preventDefault();
        runSimulation();
      }
    });

    $('facDemoBtn')?.addEventListener('click', toggleDemo);
    $('facMonitorBtn')?.addEventListener('click', triggerMonitor);
    $('facHealAllBtn')?.addEventListener('click', handleHealAll);
    $('facOpenAiBtn')?.addEventListener('click', () => { if (window.SiteAiDrawer) window.SiteAiDrawer.open('plan'); });
    $('facRotateBtn')?.addEventListener('click', (e) => {
      state.autoRotate = !state.autoRotate;
      if (scene3d) scene3d.setAutoRotate(state.autoRotate);
      e.currentTarget.textContent = state.autoRotate ? '暂停环绕' : '开启环绕';
    });
    $('facPrevBtn')?.addEventListener('click', () => {
      stopDemo();
      const stages = state.data?.stages || [];
      const idx = stages.findIndex((s) => s.id === state.activeId);
      if (idx > 0) selectStage(stages[idx - 1].id, true);
    });
    $('facNextBtn')?.addEventListener('click', () => {
      stopDemo();
      const stages = state.data?.stages || [];
      const idx = stages.findIndex((s) => s.id === state.activeId);
      if (idx >= 0 && idx < stages.length - 1) selectStage(stages[idx + 1].id, true);
    });
    $('refreshBtn')?.addEventListener('click', () => {
      loadFactory().catch(() => {});
      if (window.SiteDataLineageGraph) window.SiteDataLineageGraph.refresh();
      if (window.SiteIndicatorBrain) window.SiteIndicatorBrain.refresh();
    });

    // 窗口宽度变化时 1:1 重绘血缘图，防止比例缩放变形
    const inspSec = $('facInspectorSection');
    if (inspSec && typeof ResizeObserver === 'function') {
      let lastW = 0;
      const ro = new ResizeObserver(() => {
        const w = Math.round(inspSec.clientWidth || 0);
        if (w > 0 && Math.abs(w - lastW) > 24 && state.data) {
          lastW = w;
          renderInspector();
        }
      });
      ro.observe(inspSec);
    }
  }

  bindEvents();
  if (window.SiteIndicatorBrain) {
    window.SiteIndicatorBrain.mount({ mapHost: $('facBrainMapBody'), alertsHost: $('facMarketAlertsBody') });
  }
  if (window.SiteDataLineageGraph) window.SiteDataLineageGraph.mount($('facLineageBody'));
  loadFactory().catch((e) => {
    const host = $('facInspectorBody');
    if (host) host.innerHTML = `<div class="fac-tl-detail">加载失败：${esc(String(e && (e.message || e)))}</div>`;
  });
})();
