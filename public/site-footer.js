/* 全站统一页脚组件（旧页与五风格主题页唯一实现）：版本号与免责声明均读 SITE_CONFIG。 */
(function () {
  'use strict';

  const CFG = window.SITE_CONFIG || {};
  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');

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
    const sourcesHtml = '<span class="foot-sources" id="footSources" aria-label="数据源连通状态"><span class="foot-src-lbl">数据源：</span><span class="foot-src-list" id="footSourcesList"><span class="foot-src-item"><i class="foot-src-dot is-loading" aria-hidden="true"></i>检测中…</span></span><button type="button" class="foot-src-retry" id="footSourcesRetry" title="重新检测服务器各数据源连通性">重测</button></span>';
    footer.innerHTML = `<div class="site-foot-inner"><span class="ver-pill" id="appVer" title="当前部署版本">${esc(text)}</span><span class="foot-guide-links"><button type="button" class="sg-entry foot-guide-btn" id="footStrategyGuide" data-strategy-guide-open aria-haspopup="dialog" aria-controls="strategyGuideModal" title="查看全站策略定义、标准、公式、示例与所在模块锚点">策略说明</button><a class="sg-entry foot-guide-link" id="footComponentLibrary" href="${esc(libraryHref)}" title="查看全站共享组件库、组件规范、调用说明与组件截图示例">组件库</a></span><span class="visit-count" id="visitCount" title="访问次数为累计 PV；访问人数按访客去重；当前在线为近 5 分钟内有访问的访客"><span class="visit-pv">访问次数：--</span> · <span class="visit-uv">访问人数：--</span> · <span class="visit-online">当前在线：--</span></span><span class="top-module" id="topModule" title="按模块点击率（模块内点击次数 / 模块曝光次数）统计最高">最受欢迎的模块：--</span><span class="top-theme" id="topTheme" title="按主题维度统计累计访问次数最高（不含默认主题）">最受欢迎的主题：--</span>${sourcesHtml}${noticeHtml}</div>`;
    document.body.appendChild(footer);
    const retryBtn = document.getElementById('footSourcesRetry');
    if (retryBtn) retryBtn.addEventListener('click', () => loadSourceStatus(true));
    loadVisitCount();
    loadSourceStatus(false);
    setTimeout(loadVisitCount, 2000);
    return footer;
  }

  function loadSourceStatus(refresh) {
    const listEl = document.getElementById('footSourcesList');
    const retryBtn = document.getElementById('footSourcesRetry');
    if (!listEl) return;
    if (retryBtn) retryBtn.disabled = true;
    const url = refresh ? '/api/sources/status?refresh=1' : '/api/sources/status';
    fetch(url, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !d.ok || !Array.isArray(d.sources)) return;
        listEl.innerHTML = d.sources.map((s) => {
          const cls = s.ok ? 'is-ok' : 'is-fail';
          const tip = `${s.label}（${s.role || ''}）：${s.detail || (s.ok ? '正常' : '不可达')}`;
          return `<span class="foot-src-item" title="${esc(tip)}"><i class="foot-src-dot ${cls}" aria-hidden="true"></i>${esc(s.label)}</span>`;
        }).join('');
      })
      .catch(() => {})
      .finally(() => {
        if (retryBtn) retryBtn.disabled = false;
      });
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
