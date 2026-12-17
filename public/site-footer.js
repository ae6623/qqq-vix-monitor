/* 全站统一页脚组件（旧页与五风格主题页唯一实现）：版本号与免责声明均读 SITE_CONFIG。 */
(function () {
  'use strict';

  const CFG = window.SITE_CONFIG || {};
  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  function mount() {
    const old = document.querySelector('footer.site-foot');
    if (old) old.remove();
    const footer = document.createElement('footer');
    footer.className = 'site-foot';
    footer.id = 'tcFooter';
    const version = CFG.APP_VERSION || '';
    const disclaimer = CFG.FOOTER_DISCLAIMER || '';
    const text = disclaimer ? `${version}（${disclaimer}）` : version;
    footer.innerHTML = `<div class="site-foot-inner"><span class="ver-pill" id="appVer" title="当前部署版本">${esc(text)}</span></div>`;
    document.body.appendChild(footer);
    return footer;
  }

  window.SiteFooter = { mount };
})();
