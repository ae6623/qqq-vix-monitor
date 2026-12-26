/* AI 工厂大脑（/factory）主交互脚本：
 *   - 拉取 GET /api/ai/factory 实时 8 工位数据与决策流转时间线
 *   - 驱动 Factory3D（Three.js / 3D Canvas）↔ 横向工作流节点条 ↔ 节点输入/输出 JSON 检查器三向联动
 *   - 支持全链路自动演示巡航、立即触发 0-Token 哨兵巡检、一键打开 AI 哨兵抽屉 */
(function () {
  'use strict';

  const { esc } = window.AppDom;
  const $ = (id) => document.getElementById(id);

  const state = {
    data: null,
    activeId: 'sources',
    jsonMode: 'output',
    demoTimer: null,
    autoRotate: true,
    busyMonitor: false,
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

  function getActiveStage() {
    const stages = state.data?.stages || [];
    return stages.find((s) => s.id === state.activeId) || stages[0] || null;
  }

  function renderTopTicker() {
    const s = state.data?.summary;
    const ticker = $('factoryTicker');
    if (!ticker || !s) return;
    ticker.innerHTML = [
      `<span class="vol-tk"><b>工位</b> ${s.totalStages} 站全链路</span>`,
      `<span class="vol-tk"><b>底仓</b> ${s.freshCaches}/${s.totalCaches} 新鲜</span>`,
      `<span class="vol-tk"><b>策略</b> ${s.totalStrategies} 套</span>`,
      `<span class="vol-tk"><b>WorldState</b> ${(s.worldBytes / 1024).toFixed(2)}KB</span>`,
      `<span class="vol-tk"><b>大脑</b> ${esc(s.llmMode === 'llm' ? s.llmModel : '零 Token 规则')}</span>`,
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
    const c = s.consensus || { bullish: 0, neutral: 0, bearish: 0, conflictScore: 0 };
    const cards = [
      { label: 'L1/L2 数据底仓', value: `${s.freshCaches}/${s.totalCaches} 新鲜`, tone: s.freshCaches >= s.totalCaches ? 'down' : 'warn' },
      { label: '统一策略引擎', value: `${s.totalStrategies} 套 / 14 组`, tone: 'accent' },
      { label: 'WorldState 压缩', value: `${(s.worldBytes / 1024).toFixed(2)} KB`, tone: 'down' },
      { label: '全站多空共识', value: `多${c.bullish} / 中${c.neutral} / 空${c.bearish}`, tone: c.bullish > c.bearish ? 'up' : c.bearish > c.bullish ? 'down' : 'warn' },
      { label: '哨兵待关注 / 自愈', value: `${s.openEvents} 告警 · ${s.selfHealedToday} 自愈`, tone: s.openEvents > 0 ? 'up' : 'down' },
      { label: '大脑引擎 / 企微', value: `${s.llmMode === 'llm' ? s.llmModel : '0-Token'} · ${s.notifyChannel}`, tone: s.llmMode === 'llm' ? 'accent' : 'down' },
    ];
    el.innerHTML = cards.map((k) => `<div class="fac-kpi">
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
        <span class="fac-pill ${toneCls(st.status?.tone)}">${esc(st.status?.label || '--')}</span>
      </div>
      <p style="margin:0 0 10px;font-size:12.5px;color:var(--c-muted)">${esc(st.desc)}</p>
      <div class="fac-inspector-kpis">${kpisHtml}</div>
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
  }

  function renderTimeline() {
    const box = $('facTimeline');
    const meta = $('facTimelineMeta');
    const items = state.data?.timeline || [];
    if (meta) meta.textContent = `共 ${items.length} 条 · 融合 WorldState 帧 / 0-Token 哨兵事件 / 大脑运行留痕（点击行跳转对应 3D 工位）`;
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
    if (state.demoTimer) {
      clearInterval(state.demoTimer);
      state.demoTimer = null;
    }
    if (scene3d) scene3d.setDemoPlaying(false);
    const btn = $('facDemoBtn');
    if (btn) btn.textContent = '▶ 演示全链路流转';
  }

  function toggleDemo() {
    if (state.demoTimer) {
      stopDemo();
      return;
    }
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
          onSelect: (id) => {
            stopDemo();
            selectStage(id, true);
          },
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

  function bindEvents() {
    document.addEventListener('click', (e) => {
      const nodeBtn = e.target.closest('[data-fac-stage]');
      if (nodeBtn) {
        stopDemo();
        selectStage(nodeBtn.getAttribute('data-fac-stage'), true);
        return;
      }
      const jBtn = e.target.closest('[data-json-mode]');
      if (jBtn) {
        state.jsonMode = jBtn.getAttribute('data-json-mode') || 'output';
        renderInspector();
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

    $('facDemoBtn')?.addEventListener('click', toggleDemo);
    $('facMonitorBtn')?.addEventListener('click', triggerMonitor);
    $('facOpenAiBtn')?.addEventListener('click', () => {
      if (window.SiteAiDrawer) window.SiteAiDrawer.open('plan');
    });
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
    $('refreshBtn')?.addEventListener('click', () => loadFactory().catch(() => {}));
  }

  bindEvents();
  loadFactory().catch((e) => {
    const host = $('facInspectorBody');
    if (host) host.innerHTML = `<div class="fac-tl-detail">加载失败：${esc(String(e && (e.message || e)))}</div>`;
  });
})();
