/* 全站共享 AI-Native 智能哨兵抽屉（SiteAiDrawer，唯一实现）：
 *   - 入口由共享顶栏 [data-ai-drawer-open] 触发（事件委托，兼容全部旧页与五主题页）
 *   - 展示：Plan 今日定策 / Monitor & Resolve 事件与自愈流 / Digest 复盘简报 / Ask 实时追问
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
  const state = { tab: 'plan', data: null, loading: false, busyAction: '', askResult: null, askBusy: false, notifyMsg: '', error: '' };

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
            <h2 id="aiDrawerTitle">智能盯盘 · Plan / 监控 / 自愈 / 简报</h2>
            <p class="ai-drawer-sub">26 套确定性策略算账 + 0 Token 哨兵 Diff + 按需智能体裁决与工程自愈</p>
          </div>
          <button type="button" class="ai-drawer-close" data-ai-close="1" aria-label="关闭 AI 哨兵">✕</button>
        </div>
        <div class="ai-drawer-status" id="aiDrawerStatus"></div>
        <div class="ai-drawer-tabs" id="aiDrawerTabs" role="tablist">
          <button type="button" class="ai-tab is-active" data-ai-tab="plan" role="tab">1. 今日定策 Plan</button>
          <button type="button" class="ai-tab" data-ai-tab="events" role="tab">2. 监控与自愈</button>
          <button type="button" class="ai-tab" data-ai-tab="digest" role="tab">3. 复盘简报</button>
          <button type="button" class="ai-tab" data-ai-tab="ask" role="tab">4. 追问 AI</button>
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
      const form = e.target.closest('#aiAskForm');
      if (!form) return;
      e.preventDefault();
      const input = form.querySelector('#aiAskInput');
      if (input && input.value.trim()) ask(input.value.trim());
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

  function renderPlanTab() {
    const d = state.data;
    const w = d?.world;
    const cons = w?.consensus || { bullish: 0, neutral: 0, bearish: 0, total: 1, conflictScore: 0 };
    const tot = Math.max(1, cons.total || (cons.bullish + cons.neutral + cons.bearish));
    const pUp = Math.round((cons.bullish / tot) * 100);
    const pFlat = Math.round((cons.neutral / tot) * 100);
    const pDown = Math.max(0, 100 - pUp - pFlat);
    const plan = d?.plan;

    const actionsBar = `<div class="ai-actions-bar">
      <button type="button" class="ai-act-btn" data-ai-run="monitor"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'monitor' ? '巡检中…' : '立即哨兵巡检'}</button>
      <button type="button" class="ai-act-btn" data-ai-run="plan"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'plan' ? '定策中…' : '生成今日 Plan'}</button>
      <button type="button" class="ai-act-btn" data-ai-run="digest"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'digest' ? '汇总中…' : '生成最新简报'}</button>
      <button type="button" class="ai-act-btn" data-ai-notify-test="1"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'notify' ? '发送中…' : '测试企微推送'}</button>
      <button type="button" class="ai-act-btn" data-ai-llm-test="1"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'llm' ? '测试中…' : '测试 DeepSeek'}</button>
    </div>${state.notifyMsg ? `<div class="ai-card"><div class="ai-evt-res">${esc(state.notifyMsg)}</div></div>` : ''}`;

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
      <div class="ai-card-meta">偏多 ${cons.bullish} · 中性 ${cons.neutral} · 偏空/防守 ${cons.bearish}（数据层已压缩为标准 WorldState 事实）</div>
    </div>`;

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

    return actionsBar + consensusCard + planCard;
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

  function renderDigestTab() {
    const dg = state.data?.digest;
    const bar = `<div class="ai-actions-bar">
      <button type="button" class="ai-act-btn" data-ai-run="digest"${state.busyAction ? ' disabled' : ''}>${state.busyAction === 'digest' ? '生成中…' : '立即生成复盘简报'}</button>
    </div>`;
    if (!dg) {
      return bar + '<div class="ai-card"><div class="ai-empty">尚未生成简报，点击上方按钮即可基于最新全站 26 策略汇总生成。</div></div>';
    }
    const bullets = Array.isArray(dg.bullets) ? dg.bullets : [];
    const actions = Array.isArray(dg.actions) ? dg.actions : [];
    return `${bar}
      <div class="ai-card">
        <div class="ai-card-head">
          <h3 class="ai-card-title">最新复盘简报 · ${esc(dg.verdict || '')}</h3>
          <span class="ai-card-meta">${esc(dg.day || '')} · ${esc(dg.slot || '')} · ${esc(dg.model || '')}</span>
        </div>
        <p class="ai-summary">${esc(dg.summary || '')}</p>
        ${bullets.length ? `<ul class="ai-list">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
      </div>
      ${actions.length ? `<div class="ai-card">
        <div class="ai-card-head"><h3 class="ai-card-title">下一步纪律清单</h3></div>
        <ul class="ai-list">${actions.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
      </div>` : ''}`;
  }

  function renderAskTab() {
    const presets = [
      '现在全站 26 套策略总体偏多还是防守？',
      '纳指 ETF 溢价高不高，现在能买吗？',
      'M5+ 和 QQQ 三策略仓位怎么配合？',
      '宏观流动性、美联储与美债基差有什么风险？',
      '全站数据源和缓存现在有没有故障？',
    ];
    let answerHtml = '';
    if (state.askBusy) {
      answerHtml = '<div class="ai-card"><div class="ai-empty">正在读取最新 WorldState 并推理回答…</div></div>';
    } else if (state.askResult) {
      const r = state.askResult;
      const ans = r.answer || {};
      const bullets = Array.isArray(ans.bullets) ? ans.bullets : [];
      const actions = Array.isArray(ans.actions) ? ans.actions : [];
      answerHtml = `<div class="ai-card">
        <div class="ai-card-head">
          <h3 class="ai-card-title">问：${esc(r.question || '')}</h3>
          <span class="ai-card-meta">${esc(r.model || '')} · ${r.durationMs || 0}ms</span>
        </div>
        <p class="ai-summary">${esc(ans.summary || '')}</p>
        ${bullets.length ? `<ul class="ai-list">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
        ${actions.length ? `<div class="ai-evt-res" style="margin-top:8px">纪律参考：${esc(actions.join('；'))}</div>` : ''}
      </div>`;
    }
    return `<div class="ai-card">
        <div class="ai-card-head"><h3 class="ai-card-title">基于实时 WorldState 追问</h3></div>
        <div class="ai-ask-chips">${presets.map((q) => `<button type="button" class="ai-ask-chip" data-ai-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      </div>
      <form class="ai-ask-form" id="aiAskForm">
        <input class="ai-ask-input" id="aiAskInput" type="text" placeholder="输入你想问的盘面、溢价、仓位或数据源问题…" autocomplete="off" />
        <button type="submit" class="ai-act-btn"${state.askBusy ? ' disabled' : ''}>发送</button>
      </form>
      ${answerHtml}`;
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
    state.notifyMsg = '';
    render();
    try {
      const res = await apiJson('/api/ai/notify/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        state.notifyMsg = `推送成功（通道：${res.channel || 'wecom'}），请查收企业微信群消息。`;
      } else if (res.skipped) {
        state.notifyMsg = res.reason || '未配置企业微信 Webhook，请点击顶栏「设置」填写 WECOM_WEBHOOK_URL。';
      } else {
        state.notifyMsg = `推送失败：${res.error || `HTTP ${res.status || '--'}`}`;
      }
    } catch (e) {
      state.notifyMsg = `推送请求异常：${String(e && (e.message || e))}`;
    } finally {
      state.busyAction = '';
      render();
    }
  }

  async function triggerLlmTest() {
    if (state.busyAction) return;
    state.busyAction = 'llm';
    state.notifyMsg = '';
    render();
    try {
      const res = await apiJson('/api/ai/llm/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        state.notifyMsg = `LLM 连通成功（${res.provider} · ${res.model} · ${res.durationMs || 0}ms · 消耗 ${(res.tokensIn || 0) + (res.tokensOut || 0)} tokens）：${res.reply || 'OK'}`;
      } else if (res.skipped) {
        state.notifyMsg = res.reason || '未配置 AI_API_KEY，当前处于零 Token 规则模式。';
      } else {
        state.notifyMsg = `LLM 连通失败（${res.model || '--'}）：${res.error || '请检查 API Key 或网络'}`;
      }
    } catch (e) {
      state.notifyMsg = `LLM 测试请求异常：${String(e && (e.message || e))}`;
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
      state.askResult = await apiJson('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question }),
      });
    } catch (e) {
      state.askResult = { question, model: 'error', answer: { summary: `追问失败：${e.message}`, bullets: [] } };
    } finally {
      state.askBusy = false;
      render();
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

  // 首屏静默更新顶栏角标（不阻塞主业务渲染）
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
