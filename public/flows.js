'use strict';

/* 资金流与仓位 Tab：CTA 动量（cta.js）+ CFTC 机构持仓面板（market-panels.js）。 */
(function () {
  const $ = (id) => document.getElementById(id);
  const cftcPanel = window.MarketPanels ? window.MarketPanels.mountCftc('cftc') : null;

  async function loadCftc(force) {
    if (!cftcPanel) return;
    try {
      const r = await fetch('/api/institutional' + (force ? '?refresh=1' : ''), { cache: 'no-store' });
      const s = await r.json();
      if (!r.ok || s.error) throw new Error(s.error || 'HTTP ' + r.status);
      cftcPanel.render(s);
    } catch { /* CFTC 面板失败不影响 CTA 主视图 */ }
  }

  const refreshBtn = $('refreshBtn');
  if (refreshBtn) refreshBtn.addEventListener('click', () => loadCftc(true));

  const qqqToggle = $('qqqToggle');
  if (qqqToggle) {
    qqqToggle.addEventListener('click', () => {
      let on = true;
      try { on = localStorage.getItem('ctaOverlayQQQ') !== '0'; } catch { /* ignore */ }
      cftcPanel?.setOverlay(on);
    });
  }

  loadCftc(false);
  setInterval(() => loadCftc(false), 10 * 60 * 1000);
})();
