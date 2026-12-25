'use strict';

/**
 * 全站 DOM/格式化工具单一实现（window.AppDom），并挂回 window.UIKit 兼容。
 * 现有页面脚本中的同名工具与此处语义完全一致，禁止再复制第二份。
 */
(function initAppDom(global) {
  const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmtNum(n, d = 2) {
    if (n == null || Number.isNaN(n)) return '--';
    return Number(n).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function pctStr(v, d = 2) {
    if (v == null || Number.isNaN(v)) return '--';
    return `${v > 0 ? '+' : ''}${fmtNum(v, d)}%`;
  }

  function signedStr(v, d = 2) {
    if (v == null || Number.isNaN(v)) return '--';
    const p = Math.pow(10, d);
    const r = Math.round(v * p) / p;
    if (r === 0) return fmtNum(0, d);
    return `${r > 0 ? '+' : ''}${fmtNum(r, d)}`;
  }

  function toneCls(v) {
    if (v == null || v === 0) return '';
    return v > 0 ? 'up' : 'down';
  }

  function pad2(n) { return String(n).padStart(2, '0'); }

  function fmtDate(d) {
    if (!d) return '--';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return String(d);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }

  function fmtTime(d) {
    if (!d) return '--';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '--';
    return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
  }

  function fmtDateTime(d) {
    if (!d) return '--';
    const dt = d instanceof Date ? d : new Date(d);
    if (Number.isNaN(dt.getTime())) return '--';
    return `${fmtDate(dt)} ${fmtTime(dt)}`;
  }

  function debounce(fn, ms = 100) {
    let timer = null;
    return function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), ms);
    };
  }

  function rafThrottle(fn) {
    let pending = false;
    let lastArgs = null;
    return function throttled(...args) {
      lastArgs = args;
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        fn.apply(this, lastArgs);
      });
    };
  }

  const AppDom = {
    $, esc, fmtNum, pctStr, signedStr, toneCls,
    fmtDate, fmtTime, fmtDateTime, debounce, rafThrottle,
  };

  if (typeof module === 'object' && module.exports) {
    module.exports = AppDom;
  } else {
    global.AppDom = AppDom;
    if (global.App) {
      global.App.dom = { $, esc, debounce, rafThrottle };
      global.App.fmt = { fmtNum, pctStr, signedStr, toneCls, fmtDate, fmtTime, fmtDateTime };
    }
    if (global.UIKit) {
      for (const k of Object.keys(AppDom)) {
        if (global.UIKit[k] == null) global.UIKit[k] = AppDom[k];
      }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
