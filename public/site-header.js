// 全站共享顶部栏组件：旧页（nav.js）与五风格主题页（theme-chrome.js）共用同一品牌行 + 操作栏模板。
(function () {
  'use strict';
  const CFG = window.SITE_CONFIG || {};
  const THEMES = CFG.THEMES || [];

  const esc = (s) => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const SETTINGS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9c.14.38.4.7.74.93.3.19.65.29 1 .29H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const REFRESH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function topbarHtml(opts) {
    const o = opts || {};
    const title = o.title == null ? '' : String(o.title);
    const titleSub = o.titleSub == null ? '' : String(o.titleSub);
    const sub = o.sub == null ? '' : String(o.sub);
    const selected = o.themeSelected || 'default';
    const livePillId = o.livePillId || 'livePill';
    const liveTextId = o.liveTextId || 'liveText';
    const asofId = o.asofId || 'asof';
    const qqqId = o.qqqId || 'qqqToggle';
    const settingsId = o.settingsId || 'cfgBtn';
    const actions = [];

    if (o.showLive) {
      actions.push(`<div class="live-pill" id="${esc(livePillId)}"><span class="dot"></span><span class="live-text" id="${esc(liveTextId)}">连接中</span></div>
        <div class="asof" id="${esc(asofId)}">--</div>`);
    }
    if (o.hasQqq) {
      actions.push(`<button class="qqq-toggle" id="${esc(qqqId)}" type="button" aria-pressed="true" title="在展开图中叠加 QQQ 累计涨跌（右轴）">
          <span class="qqq-toggle-track"><span class="qqq-toggle-knob"></span></span>
          <span>QQQ 叠加</span>
        </button>`);
    }
    if (o.showSettings) {
      actions.push(`<button class="refresh-btn cfg-btn" id="${esc(settingsId)}" type="button" title="设置 API Key 与运行配置（脱敏显示，可显示/修改）" aria-label="设置">
          ${SETTINGS_ICON}
          <span class="cfg-btn-label">设置</span>
        </button>`);
    }
    if (o.refreshId) {
      actions.push(`<button class="refresh-btn" id="${esc(o.refreshId)}" type="button"${o.refreshTitle ? ` title="${esc(o.refreshTitle)}"` : ''}>
          ${REFRESH_ICON}<span class="refresh-label">刷新</span>
        </button>`);
    }
    if (o.themeSelectId) {
      const themeTitle = o.themeTitle || '界面主题（整页样式随主题切换）';
      const themeAria = o.themeAria || themeTitle;
      actions.push(`<label class="theme-select-wrap" title="${esc(themeTitle)}">
          <span class="theme-select-label" aria-hidden="true">主题</span>
          <select class="theme-select" id="${esc(o.themeSelectId)}" aria-label="${esc(themeAria)}">
            ${THEMES.map((t) => `<option value="${esc(t.id)}"${t.id === selected ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}
          </select>
        </label>`);
    }

    const tail = titleSub ? ` <span>${esc(titleSub)}</span>` : '';
    return `<div class="brand">
        <img class="brand-mark brand-logo" src="/logo.png" alt="落雨" width="46" height="46">
        <div>
          <h1><span class="brand-site">落雨</span><span class="brand-dot"></span>${esc(title)}${tail}</h1>
          <p class="brand-sub">${esc(sub)}</p>
        </div>
      </div>
      <div class="top-actions">
        ${actions.join('\n        ')}
      </div>`;
  }

  function formatAsof(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `更新 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  window.SiteHeader = { topbarHtml, formatAsof };
})();
