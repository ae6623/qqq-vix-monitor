'use strict';

/* 资金流与仓位 Tab：CTA 动量（cta.js）+ CFTC 机构持仓（market-panels.js）+ CFTC 投机持仓（cftc-speculative.js）。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const cftcPanel = window.MarketPanels ? window.MarketPanels.mountCftc('cftc') : null;
  const cftcSpecRoot = $('cftcSpecRoot');
  let lastCftcSpec = null;

  async function loadCftc(force) {
    if (!cftcPanel) return;
    try {
      const r = await fetch('/api/institutional' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
      const s = await r.json();
      if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
      cftcPanel.render(s);
    } catch { /* CFTC 面板失败不影响 CTA 主视图 */ }
  }

  function renderCftcSpec(data) {
    if (!cftcSpecRoot || !window.SiteCftcSpeculative) return;
    window.SiteCftcSpeculative.render(cftcSpecRoot, data);
  }

  async function loadCftcSpec(force) {
    if (!cftcSpecRoot || !window.SiteCftcSpeculative) return;
    try {
      const r = await fetch('/api/cftc-speculative' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
      const s = await r.json();
      if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
      lastCftcSpec = s;
      renderCftcSpec(s);
    } catch (e) {
      const msg = String(e.message || e);
      if (lastCftcSpec) {
        renderCftcSpec({ ...lastCftcSpec, stale: true, errors: [...(lastCftcSpec.errors || []), msg] });
      } else {
        renderCftcSpec({
          asOf: null,
          prevDate: null,
          scope: 'Leveraged Funds · TFF Futures Only + Managed Money · Disaggregated Futures Only',
          stale: true,
          groups: [],
          items: [],
          errors: [msg],
        });
      }
    }
  }

  const refreshBtn = $('refreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', () => {
      loadCftc(true);
      loadCftcSpec(true);
    });
  }

  const qqqToggle = $('qqqToggle');
  if (qqqToggle) {
    qqqToggle.addEventListener('click', () => {
      let on = true;
      try { on = localStorage.getItem('ctaOverlayQQQ') !== '0'; } catch { /* ignore */ }
      cftcPanel?.setOverlay(on);
    });
  }

  loadCftc(false);
  loadCftcSpec(false);
  setInterval(() => {
    loadCftc(false);
    loadCftcSpec(false);
  }, 10 * 60 * 1000);
})();
