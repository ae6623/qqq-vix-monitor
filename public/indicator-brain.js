/* 共享组件门面：AI-Native 指标大脑、华尔街 CIO 决策台、大盘预警中心与报表大脑（SiteIndicatorBrain）
 * 视图渲染已按职责拆至 public/modules/brain/brain-{shared,chains,cio,report,alerts}.js，
 * 本文件仅负责状态管理、数据拉取、标签切换与事件绑定，对外保持 window.SiteIndicatorBrain = { mount, refresh }。
 */
(function () {
  'use strict';

  const state = { data: null, activeTab: 'qqq', toast: '', mapHost: null, alertsHost: null };

  function paint() {
    if (!state.data) return;
    const { escHtml, jumpToLineageAsset } = window.BrainShared;
    const host = state.mapHost;

    if (host) {
      const sum = state.data.summary || {};
      const bodyHtml = state.activeTab === 'qqq'
        ? window.BrainChains.renderChainLanes(state.data.qqqChain)
        : state.activeTab === 'etf'
          ? window.BrainChains.renderChainLanes(state.data.etfChain)
          : state.activeTab === 'cio'
            ? window.BrainCio.renderCioDesk(state.data)
            : window.BrainReport.renderReportBrain(state.data, state.toast);

      host.innerHTML = `
        <div class="ib-root">
          <div class="ib-bar">
            <div class="ib-tabs" role="tablist">
              <button type="button" class="ib-tab${state.activeTab === 'qqq' ? ' is-active' : ''}" data-ib-tab="qqq">🧭 QQQ 大盘 5 层预警地图</button>
              <button type="button" class="ib-tab${state.activeTab === 'etf' ? ' is-active' : ''}" data-ib-tab="etf">📈 纳指三 ETF 4 层预警地图</button>
              <button type="button" class="ib-tab${state.activeTab === 'cio' ? ' is-active' : ''}" data-ib-tab="cio">🏛️ 华尔街 CIO 决策台</button>
              <button type="button" class="ib-tab${state.activeTab === 'report' ? ' is-active' : ''}" data-ib-tab="report">📊 报表大脑 · 今日投研总报</button>
            </div>
            <div class="ib-btns">
              ${sum.macroRegimeName ? `<span class="ib-line-tag">政体：${escHtml(sum.macroRegimeName)}</span>` : ''}
              ${sum.cioTargetBeta != null ? `<span class="ib-line-tag">CIO 敞口 ${escHtml(Number(sum.cioTargetBeta).toFixed(2))}x</span>` : ''}
              <span class="ib-line-tag">撤退雷达 ${escHtml(sum.retreatScore ?? '--')}/100</span>
              <span class="ib-line-tag">大盘预警 P0:${escHtml(sum.p0Alerts || 0)} · P1:${escHtml(sum.p1Alerts || 0)}</span>
            </div>
          </div>
          ${bodyHtml}
        </div>
      `;

      host.querySelectorAll('[data-ib-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.activeTab = btn.getAttribute('data-ib-tab') || 'qqq';
          state.toast = '';
          paint();
        });
      });
      host.querySelectorAll('[data-ib-lineage]').forEach((btn) => {
        btn.addEventListener('click', () => jumpToLineageAsset(btn.getAttribute('data-ib-lineage')));
      });

      const copyBtn = host.querySelector('[data-ib-copy-md]');
      if (copyBtn) {
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(state.data.executiveReport?.markdown || '');
            state.toast = '已复制 Markdown 投研总报到剪贴板！';
          } catch {
            state.toast = '浏览器限制剪贴板写入，可通过 GET /api/ai/brain/report 获取 Markdown。';
          }
          paint();
        });
      }

      const pushBtn = host.querySelector('[data-ib-push-wecom]');
      if (pushBtn) {
        pushBtn.addEventListener('click', async () => {
          pushBtn.disabled = true;
          try {
            const res = await fetch('/api/ai/brain/report/push', { method: 'POST' });
            const j = await res.json();
            state.toast = j.ok ? '已成功推送至企业微信群！' : `推送未发送：${j.pushRes?.reason || j.error || '请先在 AI 哨兵配置企微 Webhook'}`;
          } catch (e) {
            state.toast = `推送异常：${e.message}`;
          }
          paint();
        });
      }
    }

    if (state.alertsHost) {
      window.BrainAlerts.renderMarketAlerts(state.alertsHost, state.data);
    }
  }

  async function refresh() {
    try {
      const res = await fetch('/api/ai/brain/overview', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.data = await res.json();
      paint();
    } catch (e) {
      if (state.mapHost) {
        const safeEsc = window.BrainShared ? window.BrainShared.escHtml : String;
        state.mapHost.innerHTML = `<div class="ib-verdict-sub">指标大脑加载失败：${safeEsc(e.message)}</div>`;
      }
    }
  }

  function mount({ mapHost, alertsHost }) {
    state.mapHost = mapHost || null;
    state.alertsHost = alertsHost || null;
    refresh();
  }

  window.SiteIndicatorBrain = { mount, refresh };
})();
