/* 全站统一页脚组件（旧页与五风格主题页唯一实现）：版本号读 SITE_CONFIG.APP_VERSION。 */
(function () {
  'use strict';

  const CFG = window.SITE_CONFIG || {};
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function mount(opts) {
    const o = opts || {};
    const old = document.querySelector('footer.site-foot');
    if (old) old.remove();
    const footer = document.createElement('footer');
    footer.className = 'site-foot';
    footer.id = 'tcFooter';
    footer.innerHTML = `<div class="site-foot-inner"><span class="ver-pill" id="appVer" title="当前部署版本">${esc(CFG.APP_VERSION || '')}</span>${o.note ? `<span class="site-foot-note">${esc(o.note)}</span>` : ''}</div>`;
    document.body.appendChild(footer);
    return footer;
  }

  window.SiteFooter = { mount };
})();
