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
    const notice = CFG.FOOTER_NOTICE || '';
    const noticeHtml = notice ? `<span class="foot-notice" id="footerNotice" role="note">${esc(notice)}</span>` : '';
    const libraryHref = window.SiteQuery && typeof window.SiteQuery.append === 'function'
      ? window.SiteQuery.append('/api')
      : '/api';
    footer.innerHTML = `<div class="site-foot-inner"><span class="ver-pill" id="appVer" title="当前部署版本">${esc(text)}</span><span class="foot-guide-links"><button type="button" class="sg-entry foot-guide-btn" id="footStrategyGuide" data-strategy-guide-open aria-haspopup="dialog" aria-controls="strategyGuideModal" title="查看全站策略定义、标准、公式、示例与所在模块锚点">策略说明</button><a class="sg-entry foot-guide-link" id="footComponentLibrary" href="${esc(libraryHref)}" title="查看全站共享组件库、组件规范、调用说明与组件截图示例">组件库</a></span><span class="visit-count" id="visitCount" title="访问次数为累计 PV；访问人数按访客去重；当前在线为近 5 分钟内有访问的访客"><span class="visit-pv">访问次数：--</span> · <span class="visit-uv">访问人数：--</span> · <span class="visit-online">当前在线：--</span></span><span class="top-module" id="topModule" title="按模块点击率（模块内点击次数 / 模块曝光次数）统计最高">最受欢迎的模块：--</span><span class="top-theme" id="topTheme" title="按主题维度统计累计访问次数最高（不含默认主题）">最受欢迎的主题：--</span>${noticeHtml}</div>`;
    document.body.appendChild(footer);
    loadVisitCount();
    setTimeout(loadVisitCount, 2000);
    return footer;
  }

  function loadVisitCount() {
    const el = document.getElementById('visitCount');
    if (!el) return;
    fetch('/api/analytics/count', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.ok) {
          el.innerHTML = '<span class="visit-pv">访问次数：' + (Number(d.pv) || 0)
            + '</span> · <span class="visit-uv">访问人数：' + (Number(d.uv) || 0)
            + '</span> · <span class="visit-online">当前在线：' + (Number(d.online) || 0) + '</span>';
          const topEl = document.getElementById('topTheme');
          if (topEl) {
            const tt = d.topTheme;
            if (tt && tt.theme) {
              const meta = (CFG.THEMES || []).find((t) => t.id === tt.theme);
              topEl.textContent = '最受欢迎的主题：' + (meta ? meta.name : tt.theme);
            } else {
              topEl.textContent = '最受欢迎的主题：暂无';
            }
          }
          const modEl = document.getElementById('topModule');
          if (modEl) {
            const tm = d.topModule;
            if (tm && (tm.label || tm.target)) {
              const rate = Number(tm.ratePct);
              const code = tm.target && tm.label && tm.target !== tm.label ? ' · ' + tm.target : '';
              modEl.textContent = '最受欢迎的模块：' + (tm.label || tm.target) + code
                + '（点击率 ' + (Number.isFinite(rate) ? rate : 0) + '%）';
            } else {
              modEl.textContent = '最受欢迎的模块：暂无';
            }
          }
        }
      })
      .catch(() => {});
  }

  window.SiteFooter = { mount };
})();
