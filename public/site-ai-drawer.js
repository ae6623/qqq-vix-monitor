/* 全站共享 AI-Native 智能哨兵抽屉（SiteAiDrawer，唯一实现）：
 *   - 入口由共享顶栏 [data-ai-drawer-open] 触发（事件委托，兼容全部旧页与五主题页）
 *   - 五大页签：1. 今日定策 Plan（含纳指国泰/华夏/纳指科技三标的监控） / 2. 监控与自愈 / 3. 复盘简报（含纯 SVG 图表） / 4. 追问 AI（问/答对话气泡） / 5. 配置（不落库 .env + 企微/DeepSeek 连通测试）
 *   - 复用 window.AppDom.esc，零新增依赖 */
(function () {
  'use strict';
  if (window.__siteAiDrawerReady) return;
  window.__siteAiDrawerReady = true;

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');

  let drawer = null;
  let statusEl = null;
  let bodyEl = null;
  let tabsEl = null;
  let closeTimer = null;
  let lastFocus = null;
  const state = {
    tab: 'plan',
    data: null,
    loading: false,
    busyAction: '',
    askHistory: [],
    askBusy: false,
    configItems: null,
    configLoading: false,
    configFeedback: '',
    error: '',
  };

  async function apiJson(url, opts) {
    if (!opts && window.AppApi && typeof window.AppApi.getJson === 'function') {
      return window.AppApi.getJson(url, { timeoutMs: 25000 });
    }
    const res = await fetch(url, opts);
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
    return json;
  }

  function updateTopBadges(count) {
    const n = Number(count) || 0;
    document.querySelectorAll('[data-ai-badge]').forEach((el) => {
      el.textContent = n > 99 ? '99+' : String(n);
      el.hidden = n <= 0;
    });
  }

  function fmtTime(ts) {
    if (!ts) return '--';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
    const p = (v) => String(v).padStart(2, '0');
    return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function fmtPct(v) {
    if (v == null || !Number.isFinite(Number(v))) return '--';
    const n = Number(v);
    return `${n > 0 ? '+' : ''}${n.toFixed(2)}%`;
  }

  function ensureDrawer() {
    if (drawer) return drawer;
    drawer = document.createElement('div');
    drawer.className = 'ai-drawer';
    drawer.id = 'aiSentinelDrawer';
    drawer.hidden = true;
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-labelledby', 'aiDrawerTitle');
    drawer.innerHTML = `
      <div class="ai-drawer-mask" data-ai-close="1"></div>
      <div class="ai-drawer-panel" role="document">
        <div class="ai-drawer-head">
          <div>
            <div class="ai-drawer-eyebrow">AI-NATIVE AUTOPILOT · 全链路智能哨兵</div>
            <h2 id="aiDrawerTitle">智能盯盘 · Plan / 监控 / 简报 / 问答</h2>
            <p class="ai-drawer-sub">26 套策略算账 + 国泰/华夏/纳指科技专项盯盘 + 0 Token 哨兵 + DeepSeek/企微</p>
          </div>
          <button type="button" class="ai-drawer-close" data-ai-close="1" aria-label="关闭 AI 哨兵">✕</button>
        </div>
        <div class="ai-drawer-status" id="aiDrawerStatus"></div>
        <div class="ai-drawer-tabs" id="aiDrawerTabs" role="tablist">
          <button type="button" class="ai-tab is-active" data-ai-tab="plan" role="tab">1. 今日定策 Plan</button>
          <button type="button" class="ai-tab" data-ai-tab="events" role="tab">2. 监控与自愈</button>
          <button type="button" class="ai-tab" data-ai-tab="digest" role="tab">3. 复盘简报</button>
          <button type="button" class="ai-tab" data-ai-tab="ask" role="tab">4. 追问 AI</button>
          <button type="button" class="ai-tab" data-ai-tab="config" role="tab">5. 配置</button>
        </div>
        <div class="ai-drawer-body" id="aiDrawerBody"><div class="ai-empty">正在读取 AI 哨兵状态…</div></div>
      </div>`;
    document.body.appendChild(drawer);
    statusEl = drawer.querySelector('#aiDrawerStatus');
    tabsEl = drawer.querySelector('#aiDrawerTabs');
    bodyEl = drawer.querySelector('#aiDrawerBody');

    drawer.addEventListener('click', (e) => {
      if (e.target.closest('[data-ai-close]')) { close(); return; }
      const tab = e.target.closest('[data-ai-tab]');
      if (tab) {
        state.tab = tab.getAttribute('data-ai-tab') || 'plan';
        if (state.tab === 'config' && !state.configItems) loadConfig();
        render();
        return;
      }
      const runBtn = e.target.closest('[data-ai-run]');
      if (runBtn) {
        triggerRun(runBtn.getAttribute('data-ai-run'));
        return;
      }
      const notifyBtn = e.target.closest('[data-ai-notify-test]');
      if (notifyBtn) {
        triggerNotifyTest();
        return;
      }
      const llmBtn = e.target.closest('[data-ai-llm-test]');
      if (llmBtn) {
        triggerLlmTest();
        return;
      }
      const clearChat = e.target.closest('[data-ai-clear-chat]');
      if (clearChat) {
        state.askHistory = [];
        render();
        return;
      }
      const dismissBtn = e.target.closest('[data-ai-dismiss]');
      if (dismissBtn) {
        dismissEvent(Number(dismissBtn.getAttribute('data-ai-dismiss')));
        return;
      }
      const chip = e.target.closest('[data-ai-q]');
      if (chip) {
        ask(chip.getAttribute('data-ai-q'));
      }
    });

    drawer.addEventListener('submit', (e) => {
      const askForm = e.target.closest('#aiAskForm');
      if (askForm) {
        e.preventDefault();
        const input = askForm.querySelector('#aiAskInput');
        if (input && input.value.trim()) {
          const val = input.value.trim();
          input.value = '';
          ask(val);
        }
        return;
      }
      const cfgForm = e.target.closest('#aiConfigForm');
      if (cfgForm) {
        e.preventDefault();
        saveAiConfig(cfgForm);
      }
    });

    return drawer;
  }

  function renderStatus() {
    if (!statusEl) return;
    const st = state.data?.status;
    if (!st) {
      statusEl.innerHTML = '<span class="ai-pill">状态加载中…</span>';
      return;
    }
    const modeLabel = st.mode === 'llm'
      ? `${st.provider === 'deepseek' ? 'DeepSeek' : 'LLM'} · ${st.model}`
      : (st.capReached ? '规则模式（今日 Token 达上限）' : '零 Token 规则哨兵（未配 LLM）');
    const modeCls = st.mode === 'llm' ? 'is-accent' : '';
    const notifySt = st.notify || {};
    const notifyLabel = notifySt.configured ? `IM推送 · ${notifySt.channelLabel || notifySt.channel}` : '企微推送 · 未配置';
    const notifyCls = notifySt.configured ? 'is-down' : '';
    const cacheCls = st.freshCaches >= st.totalCaches ? 'is-down' : 'is-warn';
    const openCls = st.openEvents > 0 ? 'is-up' : '';
    statusEl.innerHTML = [
      `<span class="ai-pill ${modeCls}">${esc(modeLabel)}</span>`,
      `<span class="ai-pill ${notifyCls}">${esc(notifyLabel)}</span>`,
      `<span class="ai-pill ${cacheCls}">缓存 ${st.freshCaches}/${st.totalCaches}</span>`,
      `<span class="ai-pill ${openCls}">待关注 ${st.openEvents} · 自愈 ${st.selfHealedToday}</span>`,
    ].join('');
  }

  function renderEtfWatchCard(etfWatchPlan) {
    if (!etfWatchPlan || !Array.isArray(etfWatchPlan.items) || !etfWatchPlan.items.length) return '';
    const cards = etfWatchPlan.items.map((x) => {
      const cls = x.status === 'ceiling' ? 'is-up' : x.status === 'high' ? 'is-warn' : x.status === 'prefer' ? 'is-down' : '';
      const pctRatio = x.premPct != null && x.warnLine > 0
        ? Math.max(4, Math.min(100, Math.round((Math.max(0, x.premPct) / x.warnLine) * 100)))
        : 0;
      return `<div class="ai-etf-item">
        <div class="ai-etf-head">
          <span class="ai-etf-name">${esc(x.name)}</span>
          <span class="ai-etf-code">${esc(x.code)}</span>
        </div>
        <div class="ai-etf-nums">
          <span class="ai-etf-prem ${cls}">${x.premPct != null ? `${x.premPct}%` : '--'}</span>
          <span class="ai-card-meta">警戒 ${x.warnLine}%</span>
        </div>
        <div class="ai-meter"><div class="ai-meter-fill ${cls}" style="width:${pctRatio}%"></div></div>
        <div class="ai-card-meta">现价 ${x.price != null ? x.price : '--'} · V2 ${fmtPct(x.v2ClosePct)}</div>
        <span class="ai-pill ${cls}">${esc(x.statusLabel)}</span>
        <div class="ai-etf-stance">${esc(x.stance)}</div>
      </div>`;
    }).join('');

    return `<div class="ai-card">
      <div class="ai-card-head">
        <h3 class="ai-card-title">纳指三 ETF 专项监控 Plan（国泰 / 华夏 / 纳指科技）</h3>
        <span class="ai-card-meta">${esc(etfWatchPlan.spreadHint || '')}</span>
      </div>
      <div class="ai-etf-grid">${cards}</div>
    </div>`;
  }

  function renderPlanTab() {
    const d = state.data;
    const w = d?.world;
    const cons = w?.consensus || { bullish: 0, neutral: 0, bearish: 0, total: 1, conflictScore: 0 };
    const tot = Math.max(1, cons.total || (cons.bullish + cons.neutral + cons.bearish));
    const pUp = Math.round((cons.bullish / tot) * 100);
    const pFlat = Math.round((cons.neutral / tot) * 100);
    const pDown = Math.max(0, 100 - pUp - pFlat);
    const plan = d?.plan;
    const etfPlan = plan?.etfWatchPlan || d?.etfWatchPlan;

    const actionsBar = `<div class="ai-actions-bar">
      <button type="button" class="ai-act-btn" data-ai-run="monitor"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'monitor' ? '巡检中…' : '立即哨兵巡检'}</button>
      <button type="button" class="ai-act-btn" data-ai-run="plan"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'plan' ? '定策中…' : '生成今日 Plan'}</button>
      <button type="button" class="ai-act-btn" data-ai-run="digest"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'digest' ? '汇总中…' : '生成最新简报'}</button>
    </div>`;

    const consensusCard = `<div class="ai-card">
      <div class="ai-card-head">
        <h3 class="ai-card-title">全站策略共识温度计</h3>
        <span class="ai-card-meta">${esc(w?.asOf ? w.asOf.slice(0, 16).replace('T', ' ') : '--')} · 冲突度 ${cons.conflictScore ?? 0}</span>
      </div>
      <div class="ai-consensus-bar">
        <div class="ai-bar-up" style="width:${pUp}%"></div>
        <div class="ai-bar-flat" style="width:${pFlat}%"></div>
        <div class="ai-bar-down" style="width:${pDown}%"></div>
      </div>
      <div class="ai-card-meta">偏多 ${cons.bullish} · 中性 ${cons.neutral} · 偏空/防守 ${cons.bearish}（已压缩为标准 WorldState 事实）</div>
    </div>`;

    const etfCard = renderEtfWatchCard(etfPlan);

    let planCard = '';
    if (!plan) {
      planCard = '<div class="ai-card"><div class="ai-empty">尚未生成今日盯盘 Plan，点击上方「生成今日 Plan」即可立即生成。</div></div>';
    } else {
      const focus = Array.isArray(plan.focusPoints) ? plan.focusPoints : (plan.bullets || []);
      const rules = Array.isArray(plan.watchRules) ? plan.watchRules : [];
      const avoid = Array.isArray(plan.avoid) ? plan.avoid : [];
      planCard = `<div class="ai-card">
        <div class="ai-card-head">
          <h3 class="ai-card-title">今日盯盘计划 · ${esc(plan.verdict || '观察')}</h3>
          <span class="ai-card-meta">${esc(plan.day || '')} · ${esc(plan.model || '')}</span>
        </div>
        <p class="ai-summary">${esc(plan.summary || '')}</p>
        ${focus.length ? `<ul class="ai-list">${focus.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      </div>
      ${rules.length ? `<div class="ai-card">
        <div class="ai-card-head"><h3 class="ai-card-title">哨兵机读触发规则（0 Token 自动盯盘）</h3><span class="ai-card-meta">${rules.length} 条生效</span></div>
        <ul class="ai-list">${rules.map((r) => `<li>[${esc(r.severity || 'P1')}] ${esc(r.label || r.path)}（<code>${esc(r.path)} ${esc(r.op)} ${esc(r.value)}</code>）</li>`).join('')}</ul>
      </div>` : ''}
      ${avoid.length ? `<div class="ai-card">
        <div class="ai-card-head"><h3 class="ai-card-title">今日纪律与禁忌</h3></div>
        <ul class="ai-list">${avoid.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      </div>` : ''}`;
    }

    return actionsBar + consensusCard + etfCard + planCard;
  }

  function renderEventsTab() {
    const events = Array.isArray(state.data?.events) ? state.data.events : [];
    const bar = `<div class="ai-actions-bar">
      <button type="button" class="ai-act-btn" data-ai-run="monitor"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'monitor' ? '巡检中…' : '立即执行 0-Token Diff 巡检'}</button>
    </div>`;
    if (!events.length) {
      return bar + '<div class="ai-card"><div class="ai-empty">暂无告警或异常事件，全站策略与数据源运行平稳。</div></div>';
    }
    const items = events.map((e) => {
      const sevCls = e.severity === 'P0' ? 'is-up' : e.severity === 'P1' ? 'is-warn' : '';
      const stLabel = e.status === 'self_healed' ? '已自动自愈' : e.status === 'escalated' ? '已升级提醒' : e.status === 'dismissed' ? '已忽略' : '待关注';
      const stCls = e.status === 'self_healed' ? 'is-down' : e.status === 'escalated' ? 'is-up' : '';
      const resText = e.resolution?.summary || '';
      const acts = Array.isArray(e.resolution?.actions) ? e.resolution.actions : [];
      return `<div class="ai-evt">
        <div class="ai-evt-top">
          <span class="ai-pill ${sevCls}">${esc(e.severity)}</span>
          <span class="ai-pill ${stCls}">${esc(stLabel)}</span>
          <span class="ai-card-meta">${esc(e.kind)} · ${esc(fmtTime(e.ts))}</span>
          ${e.status === 'open' || e.status === 'escalated' ? `<button type="button" class="ai-act-btn" data-ai-dismiss="${e.id}">忽略</button>` : ''}
        </div>
        <div class="ai-evt-title">${esc(e.title)}</div>
        ${resText ? `<div class="ai-evt-res">${esc(resText)}</div>` : ''}
        ${acts.length ? `<ul class="ai-list">${acts.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
      </div>`;
    }).join('');
    return bar + items;
  }

  function buildEtfPremSvg(etfPremiums) {
    if (!Array.isArray(etfPremiums) || !etfPremiums.length) return '';
    const W = 480;
    const H = 132;
    const padL = 86;
    const padR = 54;
    const plotW = W - padL - padR;
    const maxVal = Math.max(24, ...etfPremiums.map((x) => Math.max(Number(x.warnLine) || 0, Number(x.premPct) || 0))) * 1.1;
    const xAt = (v) => padL + Math.max(0, Math.min(1, Number(v) / maxVal)) * plotW;

    const rows = etfPremiums.map((x, idx) => {
      const y = 20 + idx * 36;
      const prem = x.premPct != null ? Number(x.premPct) : 0;
      const barW = Math.max(2, xAt(Math.max(0, prem)) - padL);
      const wx = xAt(x.warnLine);
      const barCls = x.status === 'ceiling' ? 'ai-svg-bar-up' : x.status === 'high' ? 'ai-svg-bar-warn' : 'ai-svg-bar-down';
      return `<g>
        <text x="${padL - 8}" y="${y + 13}" text-anchor="end" class="ai-svg-label">${esc(x.name)} ${esc(x.code)}</text>
        <rect x="${padL}" y="${y}" width="${plotW}" height="18" rx="4" fill="none" class="ai-svg-grid"></rect>
        ${x.premPct != null ? `<rect x="${padL}" y="${y + 2}" width="${barW.toFixed(1)}" height="14" rx="3" class="${barCls}"></rect>` : ''}
        <line x1="${wx.toFixed(1)}" y1="${y - 3}" x2="${wx.toFixed(1)}" y2="${y + 21}" class="ai-svg-warnline"></line>
        <text x="${W - 4}" y="${y + 13}" text-anchor="end" class="ai-svg-val">${x.premPct != null ? `${x.premPct}%` : '--'}</text>
      </g>`;
    }).join('');

    return `<div class="ai-svg-wrap"><svg class="ai-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="纳指三ETF溢价对比图">
      ${rows}
      <text x="${padL}" y="${H - 4}" class="ai-svg-label">0%</text>
      <text x="${xAt(maxVal / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="ai-svg-label">${(maxVal / 2).toFixed(0)}%</text>
      <text x="${padL + plotW}" y="${H - 4}" text-anchor="end" class="ai-svg-label">虚线=溢价警戒线</text>
    </svg></div>`;
  }

  function buildTrend20dSvg(trend) {
    if (!trend || !Array.isArray(trend.dates) || trend.dates.length < 2) return '';
    const W = 480;
    const H = 148;
    const padL = 42;
    const padR = 38;
    const padT = 16;
    const padB = 24;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const n = trend.dates.length;
    const xAt = (i) => padL + (i / (n - 1)) * plotW;

    const qMin = Math.min(...trend.qqq);
    const qMax = Math.max(...trend.qqq);
    const qSpan = Math.max(0.01, qMax - qMin);
    const yQ = (v) => padT + (1 - (v - qMin) / qSpan) * plotH;

    const vMin = Math.min(...trend.vix);
    const vMax = Math.max(...trend.vix);
    const vSpan = Math.max(0.01, vMax - vMin);
    const yV = (v) => padT + (1 - (v - vMin) / vSpan) * plotH;

    const qPts = trend.qqq.map((v, i) => `${xAt(i).toFixed(1)},${yQ(v).toFixed(1)}`).join(' ');
    const vPts = trend.vix.map((v, i) => `${xAt(i).toFixed(1)},${yV(v).toFixed(1)}`).join(' ');
    const qFirst = trend.qqq[0];
    const qLast = trend.qqq[n - 1];
    const qChg = qFirst > 0 ? ((qLast - qFirst) / qFirst) * 100 : 0;
    const vLast = trend.vix[n - 1];

    return `<div class="ai-svg-wrap"><svg class="ai-svg-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="近20日QQQ与VIX双线走势">
      <line x1="${padL}" y1="${padT}" x2="${padL + plotW}" y2="${padT}" class="ai-svg-grid"></line>
      <line x1="${padL}" y1="${padT + plotH / 2}" x2="${padL + plotW}" y2="${padT + plotH / 2}" class="ai-svg-grid"></line>
      <line x1="${padL}" y1="${padT + plotH}" x2="${padL + plotW}" y2="${padT + plotH}" class="ai-svg-grid"></line>
      <polyline points="${vPts}" class="ai-svg-line-vix"></polyline>
      <polyline points="${qPts}" class="ai-svg-line-qqq"></polyline>
      <text x="${padL - 5}" y="${padT + 4}" text-anchor="end" class="ai-svg-label">${qMax.toFixed(0)}</text>
      <text x="${padL - 5}" y="${padT + plotH + 3}" text-anchor="end" class="ai-svg-label">${qMin.toFixed(0)}</text>
      <text x="${padL + plotW + 5}" y="${padT + 4}" class="ai-svg-label">${vMax.toFixed(1)}</text>
      <text x="${padL + plotW + 5}" y="${padT + plotH + 3}" class="ai-svg-label">${vMin.toFixed(1)}</text>
      <text x="${padL}" y="${H - 5}" class="ai-svg-label">${esc(trend.dates[0].slice(5))}</text>
      <text x="${padL + plotW}" y="${H - 5}" text-anchor="end" class="ai-svg-label">${esc(trend.dates[n - 1].slice(5))}</text>
    </svg></div>
    <div class="ai-legend">
      <span><i class="ai-legend-dot ai-bar-up"></i>QQQ 实线：$${qLast.toFixed(2)}（20日 ${fmtPct(qChg)}）</span>
      <span><i class="ai-legend-dot" style="background:var(--tc-accent,var(--c-accent))"></i>VIX 虚线：${vLast.toFixed(2)}</span>
    </div>`;
  }

  function renderDigestTab() {
    const d = state.data;
    const dg = d?.digest;
    const w = d?.world;
    const charts = dg?.charts || d?.digestCharts || {};
    const bar = `<div class="ai-actions-bar">
      <button type="button" class="ai-act-btn" data-ai-run="digest"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'digest' ? '生成中…' : '立即生成复盘简报'}</button>
    </div>`;

    const cons = w?.consensus || { bullish: 0, neutral: 0, bearish: 0 };
    const m5 = w?.coreSignals?.m5_tier;
    const vol = w?.coreSignals?.vol_regime;
    const st = d?.status || {};
    const vCls = (dg?.verdict || '').includes('多') ? 'is-up' : (dg?.verdict || '').includes('防') || (dg?.verdict || '').includes('空') ? 'is-down' : 'is-warn';

    const kpiStrip = `<div class="ai-kpi-grid">
      <div class="ai-kpi-box">
        <div class="ai-kpi-label">全站共识定调</div>
        <div class="ai-kpi-val ${vCls}">${esc(dg?.verdict || (cons.bullish > cons.bearish ? '偏多' : '中性震荡'))}（多${cons.bullish}/中${cons.neutral}/空${cons.bearish}）</div>
      </div>
      <div class="ai-kpi-box">
        <div class="ai-kpi-label">M5+ 策略目标仓位</div>
        <div class="ai-kpi-val">${m5 ? `第 ${m5.tier} 档 · ${esc(m5.target || '--')}` : '暂无快照'}</div>
      </div>
      <div class="ai-kpi-box">
        <div class="ai-kpi-label">波动率体制（VIX）</div>
        <div class="ai-kpi-val">${vol ? `${vol.vix ?? '--'} · ${esc(vol.termState || '--')}` : '暂无快照'}</div>
      </div>
      <div class="ai-kpi-box">
        <div class="ai-kpi-label">缓存健康与自动自愈</div>
        <div class="ai-kpi-val">${st.freshCaches ?? '--'}/${st.totalCaches ?? '--'} 新鲜 · 自愈 ${st.selfHealedToday ?? 0}</div>
      </div>
    </div>`;

    const matrixHtml = Array.isArray(charts.strategyMatrix) && charts.strategyMatrix.length
      ? `<div class="ai-card">
          <div class="ai-card-head">
            <h3 class="ai-card-title">图表 1 · 全站核心策略多空矩阵</h3>
            <span class="ai-card-meta">红多 / 黄中 / 绿空</span>
          </div>
          <div class="ai-matrix">${charts.strategyMatrix.map((m) => {
            const dc = m.signal === 'bullish' ? 'is-up' : m.signal === 'bearish' ? 'is-down' : '';
            return `<div class="ai-matrix-row">
              <span class="ai-matrix-name"><i class="ai-matrix-dot ${dc}"></i>${esc(m.label)}</span>
              <span class="ai-matrix-metric" title="${esc(m.metric)}">${esc(m.metric)}</span>
            </div>`;
          }).join('')}</div>
        </div>`
      : '';

    const etfSvg = buildEtfPremSvg(charts.etfPremiums);
    const etfChartCard = etfSvg
      ? `<div class="ai-card">
          <div class="ai-card-head">
            <h3 class="ai-card-title">图表 2 · 纳指三 ETF 溢价 vs 走廊警戒线</h3>
            <span class="ai-card-meta">513100 / 513300 / 159509</span>
          </div>
          ${etfSvg}
        </div>`
      : '';

    const trendSvg = buildTrend20dSvg(charts.trend20d);
    const trendChartCard = trendSvg
      ? `<div class="ai-card">
          <div class="ai-card-head">
            <h3 class="ai-card-title">图表 3 · 近 20 交易日 QQQ × VIX 双线演化</h3>
            <span class="ai-card-meta">本地 SQLite 日线 · 零网络</span>
          </div>
          ${trendSvg}
        </div>`
      : '';

    if (!dg) {
      return bar + kpiStrip + matrixHtml + etfChartCard + trendChartCard + '<div class="ai-card"><div class="ai-empty">尚未生成文字简报，点击上方按钮即可基于 26 策略汇总生成。</div></div>';
    }
    const bullets = Array.isArray(dg.bullets) ? dg.bullets : [];
    const actions = Array.isArray(dg.actions) ? dg.actions : [];
    return `${bar}${kpiStrip}
      <div class="ai-card">
        <div class="ai-card-head">
          <h3 class="ai-card-title">最新复盘结论 · ${esc(dg.verdict || '')}</h3>
          <span class="ai-card-meta">${esc(dg.day || '')} · ${esc(dg.slot || '')} · ${esc(dg.model || '')}</span>
        </div>
        <p class="ai-summary">${esc(dg.summary || '')}</p>
        ${dg.planAlignment ? `<div class="ai-evt-res" style="margin-bottom:6px">Plan 对照：${esc(dg.planAlignment)}</div>` : ''}
        ${bullets.length ? `<ul class="ai-list">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      </div>
      ${matrixHtml}${etfChartCard}${trendChartCard}
      ${actions.length ? `<div class="ai-card">
        <div class="ai-card-head"><h3 class="ai-card-title">下一交易时段纪律清单</h3></div>
        <ul class="ai-list">${actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
      </div>` : ''}`;
  }

  function renderAskTab() {
    const presets = [
      '国泰 513100、华夏 513300、纳指科技 159509 怎么选？',
      '现在全站 26 套策略总体偏多还是防守？',
      'M5+ 和 QQQ 三策略仓位怎么配合？',
      '宏观流动性、美联储与美债基差有什么风险？',
      '全站数据源和缓存现在有没有故障？',
    ];
    let feedHtml = '';
    if (!state.askHistory.length && !state.askBusy) {
      feedHtml = '<div class="ai-card"><div class="ai-empty">点击上方快捷问题或直接输入提问，将以清晰「问 / 答」对话呈现。</div></div>';
    } else {
      const turns = state.askHistory.map((item) => {
        const ans = item.answer || {};
        const bullets = Array.isArray(ans.bullets) ? ans.bullets : [];
        const actions = Array.isArray(ans.actions) ? ans.actions : [];
        const vText = ans.verdict || '';
        const vCls = vText.includes('多') ? 'is-up' : vText.includes('防') || vText.includes('空') ? 'is-down' : '';
        return `<div class="ai-turn">
          <div class="ai-msg-q">
            <div class="ai-bubble-q">${esc(item.question || '')}</div>
            <span class="ai-badge-q" aria-label="提问">问</span>
          </div>
          <div class="ai-msg-a">
            <span class="ai-badge-a" aria-label="回答">答</span>
            <div class="ai-bubble-a">
              <div class="ai-ans-head">
                <div>
                  ${vText ? `<span class="ai-pill ${vCls}">${esc(vText)}</span>` : '<span class="ai-pill">智能回答</span>'}
                </div>
                <span class="ai-card-meta">${esc(item.model || 'rule-engine')} · ${item.durationMs || 0}ms</span>
              </div>
              <div class="ai-ans-lead">${esc(ans.summary || '已完成分析')}</div>
              ${bullets.length ? `<ul class="ai-list">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
              ${actions.length ? `<div class="ai-ans-foot">纪律参考：${esc(actions.join('；'))}</div>` : ''}
            </div>
          </div>
        </div>`;
      }).join('');
      const loadingBubble = state.askBusy
        ? `<div class="ai-turn"><div class="ai-msg-a"><span class="ai-badge-a">答</span><div class="ai-bubble-a"><div class="ai-evt-res">正在读取最新 WorldState 并推理回答…</div></div></div></div>`
        : '';
      feedHtml = `<div class="ai-chat-feed">${turns}${loadingBubble}</div>`;
    }

    return `<div class="ai-card">
        <div class="ai-card-head">
          <h3 class="ai-card-title">基于实时 WorldState 追问</h3>
          ${state.askHistory.length ? '<button type="button" class="ai-act-btn" data-ai-clear-chat="1">清空对话</button>' : ''}
        </div>
        <div class="ai-ask-chips">${presets.map((q) => `<button type="button" class="ai-ask-chip" data-ai-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      </div>
      ${feedHtml}
      <form class="ai-ask-form" id="aiAskForm">
        <input class="ai-ask-input" id="aiAskInput" type="text" placeholder="输入你想问的国泰/华夏/纳指科技溢价、仓位或宏观问题…" autocomplete="off" />
        <button type="submit" class="ai-act-btn is-primary"${state.askBusy ? ' disabled' : ''}>发送</button>
      </form>`;
  }

  function renderConfigTab() {
    const items = state.configItems;
    if (state.configLoading && !items) {
      return '<div class="ai-card"><div class="ai-empty">正在读取本机 .env 配置…</div></div>';
    }
    const map = new Map((items || []).map((x) => [x.key, x]));
    const field = (key, extraBtnHtml = '', isTextarea = false) => {
      const it = map.get(key) || { key, label: key, value: '', hint: '', defaultHint: '', secret: false, hasValue: false, source: 'unset' };
      const srcBadge = it.hasValue ? `已配置（${it.source}）` : '未配置';
      const srcCls = it.hasValue ? 'is-down' : '';
      const placeholder = it.secret && it.hasValue
        ? `${it.value}（留原样不改，清空后保存可删除）`
        : (it.defaultHint ? `默认 ${it.defaultHint}` : '留空');
      const control = isTextarea
        ? `<textarea class="ai-cfg-textarea" name="${esc(key)}" placeholder="例：我偏稳健，重点关注 513100/513300 溢价差与 M5+ 档位变化">${esc(it.value || '')}</textarea>`
        : `<input class="ai-cfg-input" type="text" name="${esc(key)}" value="${esc(it.value || '')}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false" />`;
      return `<div class="ai-cfg-field">
        <div class="ai-cfg-label-row">
          <label class="ai-cfg-label">${esc(it.label)}</label>
          <div style="display:flex;align-items:center;gap:6px">
            <span class="ai-pill ${srcCls}">${esc(srcBadge)}</span>
            ${extraBtnHtml}
          </div>
        </div>
        ${control}
        ${it.hint ? `<div class="ai-cfg-hint">${esc(it.hint)}</div>` : ''}
      </div>`;
    };

    const wecomTestBtn = `<button type="button" class="ai-act-btn" data-ai-notify-test="1"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'notify' ? '发送中…' : '测试企微推送'}</button>`;
    const llmTestBtn = `<button type="button" class="ai-act-btn" data-ai-llm-test="1"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'llm' ? '测试中…' : '测试 DeepSeek'}</button>`;

    return `<div class="ai-sec-banner">
        <strong>🔒 安全隔离（防开源 Fork 泄漏）</strong>：本面板所有敏感配置（企微 Webhook、DeepSeek API Key 等）<strong>仅写入本机 <code>.env</code>（已 <code>.gitignore</code> 忽略，0600 权限）与进程环境变量</strong>，绝不写入 SQLite 数据库，也不会被 DB 备份或浏览器备份带出。
      </div>
      ${state.configFeedback ? `<div class="ai-cfg-feedback">${esc(state.configFeedback)}</div>` : ''}
      <form class="ai-card ai-cfg-form" id="aiConfigForm">
        ${field('WECOM_WEBHOOK_URL', wecomTestBtn)}
        ${field('NOTIFY_WEBHOOK_URL')}
        ${field('AI_API_KEY', llmTestBtn)}
        ${field('AI_BASE_URL')}
        ${field('AI_MODEL')}
        ${field('AI_DAILY_TOKEN_CAP')}
        ${field('AI_CUSTOM_PROMPT', '', true)}
        <div class="ai-actions-bar">
          <button type="submit" class="ai-act-btn is-primary"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'save-cfg' ? '保存中…' : '保存配置（仅写 .env 不入库）'}</button>
        </div>
      </form>`;
  }

  function render() {
    if (!drawer) return;
    renderStatus();
    if (tabsEl) {
      tabsEl.querySelectorAll('.ai-tab').forEach((btn) => {
        const active = btn.getAttribute('data-ai-tab') === state.tab;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });
    }
    if (!bodyEl) return;
    if (state.tab === 'config') {
      bodyEl.innerHTML = renderConfigTab();
      return;
    }
    if (state.loading && !state.data) {
      bodyEl.innerHTML = '<div class="ai-empty">正在读取 AI 哨兵状态…</div>';
      return;
    }
    if (state.error && !state.data) {
      bodyEl.innerHTML = `<div class="ai-empty">读取失败：${esc(state.error)}</div>`;
      return;
    }
    if (state.tab === 'plan') bodyEl.innerHTML = renderPlanTab();
    else if (state.tab === 'events') bodyEl.innerHTML = renderEventsTab();
    else if (state.tab === 'digest') bodyEl.innerHTML = renderDigestTab();
    else bodyEl.innerHTML = renderAskTab();
  }

  async function refreshOverview() {
    state.loading = true;
    state.error = '';
    if (drawer && !drawer.hidden) render();
    try {
      const data = await apiJson('/api/ai/overview');
      state.data = data;
      updateTopBadges(data?.status?.openEvents || 0);
    } catch (e) {
      state.error = String(e && (e.message || e));
    } finally {
      state.loading = false;
      if (drawer && !drawer.hidden) render();
    }
  }

  async function loadConfig() {
    state.configLoading = true;
    if (drawer && !drawer.hidden && state.tab === 'config') render();
    try {
      const res = await apiJson('/api/ai/config');
      state.configItems = Array.isArray(res.items) ? res.items : [];
    } catch (e) {
      state.configFeedback = `读取配置失败：${String(e && (e.message || e))}`;
    } finally {
      state.configLoading = false;
      if (drawer && !drawer.hidden && state.tab === 'config') render();
    }
  }

  async function saveAiConfig(form) {
    if (state.busyAction) return;
    state.busyAction = 'save-cfg';
    state.configFeedback = '';
    const fd = new FormData(form);
    const values = {};
    for (const [k, v] of fd.entries()) values[k] = String(v);
    render();
    try {
      const res = await apiJson('/api/ai/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values }),
      });
      if (Array.isArray(res.items)) state.configItems = res.items;
      state.configFeedback = res.unchanged
        ? '配置无变化（已确认未写入 SQLite 数据库）。'
        : `已保存 ${res.saved.length} 项至本机 .env（严禁入库）：${res.saved.join('、')}`;
      await refreshOverview();
    } catch (e) {
      state.configFeedback = `保存失败：${String(e && (e.message || e))}`;
    } finally {
      state.busyAction = '';
      render();
    }
  }

  async function triggerRun(action) {
    if (state.busyAction) return;
    state.busyAction = action;
    render();
    try {
      await apiJson('/api/ai/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      await refreshOverview();
    } catch (e) {
      state.error = String(e && (e.message || e));
    } finally {
      state.busyAction = '';
      render();
    }
  }

  async function triggerNotifyTest() {
    if (state.busyAction) return;
    state.busyAction = 'notify';
    state.configFeedback = '';
    render();
    try {
      const res = await apiJson('/api/ai/notify/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        state.configFeedback = `✅ 企业微信推送成功（通道：${res.channel || 'wecom'}），请查收群消息。`;
      } else if (res.skipped) {
        state.configFeedback = res.reason || '尚未配置企业微信 Webhook，请先填写并保存 WECOM_WEBHOOK_URL。';
      } else {
        state.configFeedback = `❌ 推送失败：${res.error || `HTTP ${res.status || '--'}`}`;
      }
    } catch (e) {
      state.configFeedback = `❌ 推送请求异常：${String(e && (e.message || e))}`;
    } finally {
      state.busyAction = '';
      render();
    }
  }

  async function triggerLlmTest() {
    if (state.busyAction) return;
    state.busyAction = 'llm';
    state.configFeedback = '';
    render();
    try {
      const res = await apiJson('/api/ai/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        state.configFeedback = `✅ LLM 连通成功（${res.provider} · ${res.model} · ${res.durationMs || 0}ms · 消耗 ${(res.tokensIn || 0) + (res.tokensOut || 0)} tokens）：${res.reply || 'OK'}`;
      } else if (res.skipped) {
        state.configFeedback = res.reason || '尚未配置 AI_API_KEY，当前处于零 Token 规则模式。';
      } else {
        state.configFeedback = `❌ LLM 连通失败（${res.model || '--'}）：${res.error || '请检查 API Key 或网络'}`;
      }
    } catch (e) {
      state.configFeedback = `❌ LLM 测试请求异常：${String(e && (e.message || e))}`;
    } finally {
      state.busyAction = '';
      render();
    }
  }

  async function dismissEvent(id) {
    try {
      await apiJson('/api/ai/events/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      await refreshOverview();
    } catch {}
  }

  async function ask(question) {
    if (state.askBusy) return;
    state.tab = 'ask';
    state.askBusy = true;
    render();
    try {
      const res = await apiJson('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      state.askHistory.push(res);
      if (state.askHistory.length > 12) state.askHistory.shift();
    } catch (e) {
      state.askHistory.push({
        question,
        model: 'error',
        durationMs: 0,
        answer: { summary: `追问失败：${e.message}`, verdict: '异常', bullets: [] },
      });
    } finally {
      state.askBusy = false;
      render();
      if (bodyEl) bodyEl.scrollTop = bodyEl.scrollHeight;
    }
  }

  function open(tab) {
    ensureDrawer();
    if (tab) state.tab = tab;
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
    lastFocus = document.activeElement;
    drawer.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('ai-drawer-open');
    requestAnimationFrame(() => drawer.classList.add('is-open'));
    refreshOverview();
    if (state.tab === 'config') loadConfig();
  }

  function close() {
    if (!drawer || drawer.hidden) return;
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('ai-drawer-open');
    closeTimer = setTimeout(() => {
      if (drawer) drawer.hidden = true;
      if (lastFocus && typeof lastFocus.focus === 'function') {
        try { lastFocus.focus(); } catch {}
      }
    }, 220);
  }

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ai-drawer-open]');
    if (btn) {
      e.preventDefault();
      open();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drawer && !drawer.hidden) close();
  });

  setTimeout(() => {
    apiJson('/api/ai/overview')
      .then((d) => {
        state.data = d;
        updateTopBadges(d?.status?.openEvents || 0);
      })
      .catch(() => {});
  }, 2500);

  window.SiteAiDrawer = { open, close, refresh: refreshOverview, ask };
})();
