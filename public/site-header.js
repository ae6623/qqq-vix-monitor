// 全站共享顶部栏组件：旧页（nav.js）与五风格主题页（theme-chrome.js）共用同一品牌行 + 操作栏模板。
(function () {
  'use strict';
  const CFG = window.SITE_CONFIG || {};
  const THEMES = CFG.THEMES || [];

  const { esc } = (typeof window !== 'undefined' && window.AppDom) ? window.AppDom : require('./core/dom-utils');
  const SETTINGS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.1-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.54a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15.1 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.46 9c.14.38.4.7.74.93.3.19.65.29 1 .29H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const REFRESH_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const AI_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';

  const APP_VERSION = CFG.APP_VERSION || '';

  function shortVersion(raw) {
    const text = String(raw == null ? '' : raw).trim();
    const m = text.match(/v?\d+(?:\.\d+)+/i);
    if (!m) return text;
    return /^v/i.test(m[0]) ? m[0] : `v${m[0]}`;
  }

  function versionBadgeHtml() {
    const v = shortVersion(APP_VERSION);
    return `<span class="ver-badge" data-site-version title="版本 ${esc(v)}"><span class="ver-num">${esc(v)}</span></span>`;
  }

  function renderVersionBadge(el, info) {
    const version = shortVersion(info && info.version) || shortVersion(APP_VERSION);
    const commit = info && info.commit ? String(info.commit).trim() : '';
    const legacy = !!(info && info.legacy);
    el.textContent = '';
    const num = document.createElement('span');
    num.className = 'ver-num';
    num.textContent = version;
    el.appendChild(num);
    if (legacy || commit) {
      const suffix = document.createElement('span');
      suffix.className = legacy ? 'ver-commit ver-legacy' : 'ver-commit';
      suffix.textContent = legacy ? ' · 旧版' : ` · ${commit.slice(0, 7)}`;
      el.appendChild(suffix);
    }
    el.classList.toggle('is-legacy', legacy);
    const parts = [`版本 ${version}`];
    if (info && info.releaseId) parts.push(`发布 ${info.releaseId}`);
    if (commit) parts.push(`提交 ${commit}`);
    if (info && info.builtAt) parts.push(`构建 ${info.builtAt}`);
    if (legacy) parts.push('当前为旧版常驻进程（未使用热更新版本目录）');
    const title = parts.join('；');
    el.title = title;
    el.setAttribute('aria-label', title);
  }

  let versionLoading = null;

  function loadVersion() {
    const els = Array.from(document.querySelectorAll('[data-site-version]'));
    if (!els.length) return Promise.resolve(null);
    if (versionLoading) return versionLoading;
    let url = '/api/version';
    try {
      if (window.SiteQuery && typeof window.SiteQuery.append === 'function') url = window.SiteQuery.append(url);
    } catch (e) { /* 查询参数透传不可用时直接请求原始路径 */ }
    const request = (window.AppApi && typeof window.AppApi.getJson === 'function')
      ? window.AppApi.getJson(url, { timeoutMs: 8000 })
      : fetch(url, { cache: 'no-store' }).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      });
    versionLoading = Promise.resolve(request).then((info) => {
      if (!info || info.ok === false) throw new Error('invalid version payload');
      els.forEach((el) => renderVersionBadge(el, info));
      return info;
    }).catch(() => {
      els.forEach((el) => {
        el.title = `版本 ${shortVersion(APP_VERSION)}（运行时版本接口不可用，显示静态版本）`;
      });
      return null;
    }).finally(() => {
      versionLoading = null;
    });
    return versionLoading;
  }

  function initVersionBadges() {
    loadVersion();
  }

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
      actions.push(`<button class="refresh-btn ai-sentinel-btn" type="button" data-ai-drawer-open="1" aria-haspopup="dialog" aria-controls="aiSentinelDrawer" title="AI-Native 智能哨兵：每日定策 / 自动监控 / 故障自愈 / 盘后简报" aria-label="AI 哨兵">
          ${AI_ICON}
          <span class="ai-btn-label">AI 哨兵</span>
          <span class="ai-btn-badge" data-ai-badge hidden>0</span>
        </button>`);
      actions.push(`<button class="refresh-btn view-prefs-btn" type="button" data-view-prefs-open="1" aria-haspopup="dialog" aria-controls="siteViewPrefsPanel" title="页面显示设置：缩放 / 字体大小 / 模块间隔（Aa）" aria-label="页面显示设置 Aa">
          <span class="view-prefs-aa" aria-hidden="true">Aa</span>
        </button>`);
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
    actions.push(versionBadgeHtml());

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

  window.SiteHeader = { topbarHtml, formatAsof, loadVersion };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initVersionBadges);
  } else {
    setTimeout(initVersionBadges, 0);
  }
})();
