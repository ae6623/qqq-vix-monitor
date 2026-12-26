/* 共享组件：全站数据依赖动态流转图与血缘回溯工作台（SiteDataLineageGraph）
 * 直读 /api/ai/lineage/graph、/api/ai/lineage/asset、/api/ai/lineage/runs 与 POST /api/ai/lineage/run
 */
(function () {
  'use strict';

  const escHtml = (s) => (window.App && window.App.dom ? window.App.dom.esc(s) : String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;'));

  const DOMAIN_FILTERS = [
    { id: 'all', label: '全部资产' },
    { id: 'm5', label: '策略与风控' },
    { id: 'etf', label: '纳指 ETF' },
    { id: 'liquidity', label: '流动性与利率' },
    { id: 'vol', label: '波动率与情绪' },
    { id: 'flows', label: '资金流' },
    { id: 'ai', label: 'AI 大脑' },
    { id: '__issues__', label: '仅看异常/缺数' },
  ];

  function fmtAge(sec) {
    if (sec == null || !Number.isFinite(Number(sec))) return '未落库';
    if (sec < 60) return `${sec}s 前`;
    if (sec < 3600) return `${Math.round(sec / 60)}m 前`;
    return `${(sec / 3600).toFixed(1)}h 前`;
  }

  function fmtTs(ts) {
    if (!ts) return '--';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '--';
    const p = (v) => String(v).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function cut(s, n) {
    const str = String(s == null ? '' : s);
    return str.length > n ? `${str.slice(0, n - 1)}…` : str;
  }

  function createController(host) {
    const st = {
      graph: null,
      traces: [],
      selectedId: 'derived.retreat_radar',
      detail: null,
      domainFilter: 'all',
      activeTraceId: null,
      flowPulse: false,
      running: false,
      feedback: '',
    };

    function computeHighlights() {
      const g = st.graph;
      const upSet = new Set();
      const downSet = new Set();
      const upEdges = new Set();
      const downEdges = new Set();
      const traceNodes = new Set();
      const traceEdges = new Set();

      if (st.activeTraceId && Array.isArray(st.traces)) {
        const tr = st.traces.find((t) => t.traceId === st.activeTraceId);
        if (tr && Array.isArray(tr.steps)) {
          for (const step of tr.steps) traceNodes.add(step.assetId);
          for (const e of (g && g.edges ? g.edges : [])) {
            if (traceNodes.has(e.to) && (traceNodes.has(e.from) || e.from.startsWith('src.'))) {
              traceEdges.add(`${e.from}->${e.to}`);
              traceNodes.add(e.from);
            }
          }
        }
      }

      if (g && st.selectedId) {
        const parentMap = new Map();
        const childMap = new Map();
        for (const e of g.edges) {
          if (!parentMap.has(e.to)) parentMap.set(e.to, []);
          parentMap.get(e.to).push(e.from);
          if (!childMap.has(e.from)) childMap.set(e.from, []);
          childMap.get(e.from).push(e.to);
        }
        const walkUp = (id) => {
          for (const p of (parentMap.get(id) || [])) {
            upEdges.add(`${p}->${id}`);
            if (!upSet.has(p)) { upSet.add(p); walkUp(p); }
          }
        };
        const walkDown = (id) => {
          for (const c of (childMap.get(id) || [])) {
            downEdges.add(`${id}->${c}`);
            if (!downSet.has(c)) { downSet.add(c); walkDown(c); }
          }
        };
        walkUp(st.selectedId);
        walkDown(st.selectedId);
      }

      return { upSet, downSet, upEdges, downEdges, traceNodes, traceEdges };
    }

    function filterNodesAndEdges() {
      const g = st.graph;
      if (!g) return { nodes: [], edges: [] };
      if (st.domainFilter === 'all') return { nodes: g.nodes, edges: g.edges };

      const keep = new Set();
      if (st.domainFilter === '__issues__') {
        for (const n of g.nodes) {
          if (n.qualityStatus !== 'ok') keep.add(n.id);
        }
      } else {
        for (const n of g.nodes) {
          if (n.domain === st.domainFilter) keep.add(n.id);
        }
        // 带上直接上游以保证依赖链完整可见
        for (const e of g.edges) {
          if (keep.has(e.to)) keep.add(e.from);
        }
      }
      if (!keep.size) return { nodes: g.nodes.slice(0, 12), edges: [] };
      const nodes = g.nodes.filter((n) => keep.has(n.id));
      const edges = g.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
      return { nodes, edges };
    }

    function renderSvg(container) {
      if (!container || !st.graph) return;
      const { nodes, edges } = filterNodesAndEdges();
      const layers = st.graph.layers || [];
      const hl = computeHighlights();

      const rawW = Math.max(780, Math.floor(container.clientWidth - 26));
      const laneGap = 16;
      const padX = 10;
      const laneW = Math.floor((rawW - padX * 2 - laneGap * (layers.length - 1)) / layers.length);
      const nodeH = 42;
      const nodeGap = 9;
      const headerH = 46;

      const byLayer = new Map(layers.map((l) => [l.id, []]));
      for (const n of nodes) {
        if (byLayer.has(n.layer)) byLayer.get(n.layer).push(n);
      }
      let maxRows = 1;
      for (const arr of byLayer.values()) {
        if (arr.length > maxRows) maxRows = arr.length;
      }
      const totalH = headerH + maxRows * (nodeH + nodeGap) + 18;
      const totalW = padX * 2 + layers.length * laneW + (layers.length - 1) * laneGap;

      const pos = new Map();
      const laneHtml = [];
      layers.forEach((layer, li) => {
        const lx = padX + li * (laneW + laneGap);
        const list = byLayer.get(layer.id) || [];
        laneHtml.push(`
          <g>
            <rect class="dlg-lane-bg" x="${lx}" y="6" width="${laneW}" height="${totalH - 12}" rx="10"></rect>
            <text class="dlg-lane-title" x="${lx + 10}" y="24">${escHtml(layer.id)} · ${escHtml(layer.name)}</text>
            <text class="dlg-lane-sub" x="${lx + 10}" y="38">${escHtml(list.length)} 项资产</text>
          </g>
        `);
        list.forEach((n, ni) => {
          const nx = lx + 8;
          const ny = headerH + ni * (nodeH + nodeGap);
          const nw = laneW - 16;
          pos.set(n.id, { x: nx, y: ny, w: nw, h: nodeH, cx: nx + nw / 2, cy: ny + nodeH / 2 });
        });
      });

      const hasFocus = !!(st.selectedId && pos.has(st.selectedId)) || !!st.activeTraceId;
      const edgeHtml = [];
      for (const e of edges) {
        const a = pos.get(e.from);
        const b = pos.get(e.to);
        if (!a || !b) continue;
        const ek = `${e.from}->${e.to}`;
        const x1 = a.x + a.w;
        const y1 = a.cy;
        const x2 = b.x;
        const y2 = b.cy;
        const dx = Math.max(24, Math.abs(x2 - x1) * 0.45);
        const d = `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;

        const cls = ['dlg-edge'];
        const allowPulse = st.flowPulse && (hl.upEdges.size + hl.downEdges.size <= 24);
        if (hl.traceEdges.has(ek)) cls.push('is-trace');
        else if (hl.upEdges.has(ek)) cls.push('is-upstream', ...(allowPulse ? ['is-flow'] : []));
        else if (hl.downEdges.has(ek)) cls.push('is-downstream', ...(allowPulse ? ['is-flow'] : []));
        else if (hasFocus) cls.push('is-dim');
        else if (e.active && st.flowPulse) cls.push('is-upstream', 'is-flow');

        edgeHtml.push(`<path class="${cls.join(' ')}" d="${d}"></path>`);
      }

      const maxChars = Math.max(10, Math.floor((laneW - 34) / 10));
      const nodeHtml = [];
      for (const n of nodes) {
        const p = pos.get(n.id);
        if (!p) continue;
        const cls = ['dlg-node'];
        if (hl.traceNodes.has(n.id)) cls.push('is-trace');
        else if (n.id === st.selectedId) cls.push('is-selected');
        else if (hl.upSet.has(n.id)) cls.push('is-upstream');
        else if (hl.downSet.has(n.id)) cls.push('is-downstream');
        else if (hasFocus) cls.push('is-dim');

        const statusCls = `is-${n.qualityStatus || 'missing'}`;
        const subText = n.layer === 'L0'
          ? (n.cnDirect ? '境内直连' : '海外/代理')
          : `${n.asOf ? n.asOf.slice(5, 10) : '--'} · ${fmtAge(n.ageSec)}`;
        nodeHtml.push(`
          <g class="${cls.join(' ')}" data-dlg-node="${escHtml(n.id)}">
            <rect class="dlg-node-box" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="7"></rect>
            <circle class="dlg-node-dot ${escHtml(statusCls)}" cx="${p.x + 11}" cy="${p.y + 15}" r="3.8"></circle>
            <text class="dlg-node-name" x="${p.x + 20}" y="${p.y + 19}">${escHtml(cut(n.name, maxChars))}</text>
            <text class="dlg-node-meta" x="${p.x + 10}" y="${p.y + 34}">${escHtml(cut(subText, maxChars + 4))}</text>
          </g>
        `);
      }

      container.innerHTML = `
        <svg class="dlg-svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" aria-label="全站数据依赖动态流转图">
          ${laneHtml.join('')}
          ${edgeHtml.join('')}
          ${nodeHtml.join('')}
        </svg>
      `;

      container.querySelectorAll('[data-dlg-node]').forEach((el) => {
        el.addEventListener('click', () => {
          const id = el.getAttribute('data-dlg-node');
          if (id) selectAsset(id);
        });
      });
    }

    function renderInspector() {
      const box = host.querySelector('[data-dlg-inspector]');
      if (!box) return;
      const d = st.detail;
      if (!d || !d.asset) {
        box.innerHTML = '<div class="dlg-ins-desc">点击左侧任意节点查看其资产定义（Schema）、上下游依赖与历史流转账本。</div>';
        return;
      }
      const a = d.asset;
      const cur = d.state || {};
      const upList = (d.upstream && d.upstream.ancestors) || [];
      const downList = (d.downstream && d.downstream.descendants) || [];
      const runs = Array.isArray(d.runs) ? d.runs : [];

      const relButtons = (arr) => arr.length
        ? arr.map((x) => `<button type="button" class="dlg-rel-btn" data-dlg-jump="${escHtml(x.id)}">${escHtml(x.id)}</button>`).join('')
        : '<span class="dlg-ins-desc">无（末端/起点）</span>';

      const runsHtml = runs.length
        ? runs.slice(0, 8).map((r) => {
          const diffEntries = Object.entries(r.diff || {});
          const diffStr = diffEntries.length
            ? diffEntries.map(([k, v]) => `${k}: ${JSON.stringify(v.before)} → ${JSON.stringify(v.after)}`).join(' · ')
            : '核心摘要无变化';
          return `
            <div class="dlg-run-row">
              <div class="dlg-run-top">
                <span>${escHtml(fmtTs(r.finishedAt))} · ${escHtml(r.triggerType)}</span>
                <span>${escHtml(r.status)} · ${escHtml(r.durationMs)}ms</span>
              </div>
              <div class="dlg-diff-line">${escHtml(diffStr)}</div>
            </div>
          `;
        }).join('')
        : '<div class="dlg-ins-desc">暂无运行留痕（点击右上角「局部重跑记账」或等待定时刷新即生成物理账本）。</div>';

      box.innerHTML = `
        <div class="dlg-ins-head">
          <div>
            <h3 class="dlg-ins-title">${escHtml(a.name)}</h3>
            <div class="dlg-ins-id">${escHtml(a.id)} · ${escHtml(a.layer)}</div>
          </div>
          ${a.layer !== 'L0' ? `<button type="button" class="dlg-run-btn" data-dlg-run="${escHtml(a.id)}"${st.running ? ' disabled' : ''}>${st.running ? '执行中…' : '↻ 局部重跑记账'}</button>` : ''}
        </div>
        <p class="dlg-ins-desc">${escHtml(a.description)}</p>
        ${st.feedback ? `<div class="dlg-diff-line">${escHtml(st.feedback)}</div>` : ''}
        <div class="dlg-ins-kv">
          <div class="dlg-kv-box"><div class="dlg-kv-k">物理存储位置</div><div class="dlg-kv-v" title="${escHtml(cur.storageRef || '')}">${escHtml(cur.storageRef || '--')}</div></div>
          <div class="dlg-kv-box"><div class="dlg-kv-k">唯一生产者 Owner</div><div class="dlg-kv-v" title="${escHtml(a.owner)}">${escHtml(a.owner)}</div></div>
          <div class="dlg-kv-box"><div class="dlg-kv-k">当前质量态 / 源</div><div class="dlg-kv-v">${escHtml(cur.qualityStatus || 'missing')} · ${escHtml(cur.sourceUsed || '--')}</div></div>
          <div class="dlg-kv-box"><div class="dlg-kv-k">Schema 必填字段</div><div class="dlg-kv-v" title="${escHtml((a.requiredFields || []).join(', '))}">${escHtml((a.requiredFields || []).join(', ') || '通用')}</div></div>
        </div>
        <div>
          <div class="dlg-sub-title">上游溯源链（${upList.length} 项）</div>
          <div class="dlg-rel-list">${relButtons(upList)}</div>
        </div>
        <div>
          <div class="dlg-sub-title">下游影响半径（${downList.length} 项）</div>
          <div class="dlg-rel-list">${relButtons(downList)}</div>
        </div>
        <div>
          <div class="dlg-sub-title">物理流转账本与字段 Diff（最近 ${runs.length} 次）</div>
          <div class="dlg-runs-list">${runsHtml}</div>
        </div>
      `;

      box.querySelectorAll('[data-dlg-jump]').forEach((btn) => {
        btn.addEventListener('click', () => selectAsset(btn.getAttribute('data-dlg-jump')));
      });
      const runBtn = box.querySelector('[data-dlg-run]');
      if (runBtn) {
        runBtn.addEventListener('click', () => triggerRun(runBtn.getAttribute('data-dlg-run')));
      }
    }

    function renderTraces() {
      const box = host.querySelector('[data-dlg-traces]');
      if (!box) return;
      if (!st.traces.length) {
        box.innerHTML = '<div class="dlg-ins-desc">尚无流转 Trace 记录。点击右侧任意资产的「↻ 局部重跑记账」或等待定时调度刷新即可生成可回溯瀑布流。</div>';
        return;
      }
      box.innerHTML = st.traces.slice(0, 8).map((tr) => {
        const names = (tr.steps || []).map((s) => `${s.assetName}(${s.durationMs}ms)`).join(' → ');
        return `
          <div class="dlg-trace-item${st.activeTraceId === tr.traceId ? ' is-active' : ''}" data-dlg-trace="${escHtml(tr.traceId)}">
            <div>
              <span class="dlg-trace-id">${escHtml(tr.traceId)}</span>
              <span class="dlg-trace-steps"> · ${escHtml(names)}</span>
            </div>
            <div class="dlg-trace-meta">${escHtml(fmtTs(tr.finishedAt))} · ${escHtml(tr.status)} · ${escHtml(tr.totalDurationMs)}ms</div>
          </div>
        `;
      }).join('');

      box.querySelectorAll('[data-dlg-trace]').forEach((row) => {
        row.addEventListener('click', () => {
          const tid = row.getAttribute('data-dlg-trace');
          st.activeTraceId = st.activeTraceId === tid ? null : tid;
          renderTraces();
          renderSvg(host.querySelector('[data-dlg-canvas]'));
        });
      });
    }

    function renderShell() {
      if (!st.graph) return;
      const sum = st.graph.summary || {};
      host.innerHTML = `
        <div class="dlg-root">
          <div class="dlg-kpis">
            <div class="dlg-kpi"><span class="dlg-kpi-k">受控数据资产</span><span class="dlg-kpi-v is-accent">${escHtml(sum.totalAssets)}</span></div>
            <div class="dlg-kpi"><span class="dlg-kpi-k">有向依赖边</span><span class="dlg-kpi-v">${escHtml(sum.totalEdges)}</span></div>
            <div class="dlg-kpi"><span class="dlg-kpi-k">DAG 无环门禁</span><span class="dlg-kpi-v is-ok">${sum.dagValid ? 'PASS' : 'FAIL'}</span></div>
            <div class="dlg-kpi"><span class="dlg-kpi-k">新鲜正常资产</span><span class="dlg-kpi-v is-ok">${escHtml(sum.okCount)}</span></div>
            <div class="dlg-kpi"><span class="dlg-kpi-k">降级 / 缺数</span><span class="dlg-kpi-v is-warn">${escHtml((sum.staleCount || 0) + (sum.missingCount || 0))}</span></div>
            <div class="dlg-kpi"><span class="dlg-kpi-k">近期活跃流转</span><span class="dlg-kpi-v is-accent">${escHtml(sum.recentRunCount)} 条</span></div>
          </div>

          <div class="dlg-toolbar">
            <div class="dlg-filters">
              ${DOMAIN_FILTERS.map((f) => `<button type="button" class="dlg-chip${st.domainFilter === f.id ? ' is-active' : ''}" data-dlg-filter="${escHtml(f.id)}">${escHtml(f.label)}</button>`).join('')}
            </div>
            <div class="dlg-legend">
              <span class="dlg-leg-item"><span class="dlg-dot is-ok"></span>新鲜正常</span>
              <span class="dlg-leg-item"><span class="dlg-dot is-warn"></span>陈旧/下游影响</span>
              <span class="dlg-leg-item"><span class="dlg-dot is-missing"></span>缺数/未配</span>
              <span class="dlg-leg-item"><span class="dlg-dot is-accent"></span>上游溯源</span>
              <button type="button" class="dlg-chip${st.flowPulse ? ' is-active' : ''}" data-dlg-pulse>${st.flowPulse ? '● 流转脉冲开' : '○ 流转脉冲关'}</button>
            </div>
          </div>

          <div class="dlg-main">
            <div class="dlg-canvas-wrap" data-dlg-canvas></div>
            <aside class="dlg-inspector" data-dlg-inspector></aside>
          </div>

          <div class="dlg-trace-box">
            <div class="dlg-sub-title">物理流转回溯瀑布流（点击任意 Trace 在上方 DAG 图高亮真实路径）</div>
            <div class="dlg-trace-list" data-dlg-traces></div>
          </div>
        </div>
      `;

      host.querySelectorAll('[data-dlg-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          st.domainFilter = btn.getAttribute('data-dlg-filter') || 'all';
          renderShell();
        });
      });
      const pulseBtn = host.querySelector('[data-dlg-pulse]');
      if (pulseBtn) {
        pulseBtn.addEventListener('click', () => {
          st.flowPulse = !st.flowPulse;
          renderShell();
        });
      }

      renderSvg(host.querySelector('[data-dlg-canvas]'));
      renderInspector();
      renderTraces();
    }

    async function selectAsset(id) {
      st.selectedId = id;
      st.activeTraceId = null;
      st.feedback = '';
      renderSvg(host.querySelector('[data-dlg-canvas]'));
      try {
        const res = await fetch('/api/ai/lineage/asset?id=' + encodeURIComponent(id), { cache: 'no-store' });
        if (res.ok) st.detail = await res.json();
      } catch { /* ignore */ }
      renderInspector();
    }

    async function triggerRun(assetId) {
      if (!assetId || st.running) return;
      st.running = true;
      st.feedback = '';
      renderInspector();
      try {
        const res = await fetch('/api/ai/lineage/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assetId }),
        });
        const j = await res.json();
        st.feedback = j.ok ? `已生成物理流转记账 trace: ${j.traceId}` : `执行失败: ${j.error || '未知错误'}`;
        if (j.ok && j.traceId) st.activeTraceId = j.traceId;
        await refresh();
      } catch (e) {
        st.feedback = `请求异常: ${e.message}`;
      } finally {
        st.running = false;
        renderInspector();
      }
    }

    async function refresh() {
      try {
        const [gRes, rRes] = await Promise.all([
          fetch('/api/ai/lineage/graph', { cache: 'no-store' }),
          fetch('/api/ai/lineage/runs?limit=30', { cache: 'no-store' }),
        ]);
        if (gRes.ok) st.graph = await gRes.json();
        if (rRes.ok) {
          const rj = await rRes.json();
          st.traces = Array.isArray(rj.traces) ? rj.traces : [];
        }
        renderShell();
        if (st.selectedId) {
          const dRes = await fetch('/api/ai/lineage/asset?id=' + encodeURIComponent(st.selectedId), { cache: 'no-store' });
          if (dRes.ok) st.detail = await dRes.json();
          renderInspector();
        }
      } catch (e) {
        host.innerHTML = `<div class="dlg-ins-desc">数据血缘图加载失败：${escHtml(e.message)}</div>`;
      }
    }

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        renderSvg(host.querySelector('[data-dlg-canvas]'));
      }, 180);
    });

    return { refresh, selectAsset };
  }

  let activeCtrl = null;
  function mount(host) {
    if (!host) return null;
    activeCtrl = createController(host);
    activeCtrl.refresh();
    return activeCtrl;
  }

  function refresh() {
    if (activeCtrl) return activeCtrl.refresh();
    return Promise.resolve();
  }

  window.SiteDataLineageGraph = { mount, refresh };
})();
