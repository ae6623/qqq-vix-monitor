'use strict';

/* 五风格主题页：同步主题选择（localStorage）并接管底部风格切换条 */
(function () {
  const THEME_KEY = '__dashboard_theme';
  const PATH_THEME = {
    '/etf/editorial': 'editorial',
    '/etf/terminal': 'terminal',
    '/etf/briefing': 'briefing',
    '/etf/tqqq': 'tqqq',
    '/etf/cyberhud': 'cyberhud',
  };
  const path = location.pathname.replace(/\/+$/, '');
  const cur = PATH_THEME[path];
  // 只有主题页写入自身主题；其他页面沿用已保存主题（未保存时由 nav.js 缺省回落 V5）
  if (cur) {
    try { localStorage.setItem(THEME_KEY, cur); } catch { /* ignore */ }
  }

  const dock = document.getElementById('styleDock');
  if (!dock) return;
  dock.addEventListener('click', (ev) => {
    const a = ev.target && ev.target.closest ? ev.target.closest('a[data-theme]') : null;
    if (!a) return;
    const t = a.getAttribute('data-theme');
    if (!t || t === 'keep') return;
    try { localStorage.setItem(THEME_KEY, t); } catch { /* ignore */ }
  }, true);
})();
