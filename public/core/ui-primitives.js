'use strict';

/**
 * 全站通用 UI 复合原语组件（window.UiPrimitives / window.App.ui）：
 * 统一渲染状态卡（loading / empty / error）、胶囊筛选组（pillGroup）、KPI 摘要条（kpiStrip）
 * 与虚线术语悬浮提示（termTip）。样式全部走 public/styles/ui-primitives.css 语义 Token。
 */
(function initUiPrimitives(root) {
  const dom = (typeof root.AppDom === 'object' && root.AppDom)
    ? root.AppDom
    : (typeof module === 'object' && module.exports ? require('./dom-utils') : null);
  const escape = dom ? dom.esc : (s) => String(s == null ? '' : s);

  function stateBox(kind, message, opts) {
    const o = opts || {};
    const k = kind === 'error' || kind === 'empty' ? kind : 'loading';
    const text = message || (k === 'loading' ? '加载中…' : k === 'empty' ? '暂无数据' : '数据加载失败');
    const retry = k === 'error' && o.retryAttr
      ? `<button type="button" class="uip-retry" ${o.retryAttr}>${escape(o.retryLabel || '点击重试')}</button>`
      : '';
    const spin = k === 'loading' ? '<span class="uip-spin" aria-hidden="true"></span>' : '';
    return `<div class="uip-state is-${k}" role="${k === 'error' ? 'alert' : 'status'}">${spin}<span class="uip-state-text">${escape(text)}</span>${retry}</div>`;
  }

  function pillGroup(items, activeId, opts) {
    const o = opts || {};
    const attr = o.attr || 'data-uip-pill';
    const label = o.label ? `<span class="uip-pill-label">${escape(o.label)}</span>` : '';
    const btns = (Array.isArray(items) ? items : []).map((it) => {
      const id = String(it.id);
      const on = id === String(activeId);
      const cnt = it.count != null ? `<span class="uip-pill-count">(${escape(String(it.count))})</span>` : '';
      return `<button type="button" class="uip-pill${on ? ' is-active' : ''}" ${attr}="${escape(id)}" aria-pressed="${on ? 'true' : 'false'}">${escape(it.label)}${cnt}</button>`;
    }).join('');
    return `<div class="uip-pills${o.className ? ' ' + escape(o.className) : ''}" role="group"${o.ariaLabel ? ` aria-label="${escape(o.ariaLabel)}"` : ''}>${label}${btns}</div>`;
  }

  function kpiStrip(items, opts) {
    const o = opts || {};
    const cells = (Array.isArray(items) ? items : []).map((it) => {
      const tone = it.tone === 'up' || it.tone === 'down' || it.tone === 'warn' ? ` is-${it.tone}` : '';
      const sub = it.sub ? `<span class="uip-kpi-sub">${escape(it.sub)}</span>` : '';
      return `<div class="uip-kpi${tone}"><span class="uip-kpi-label">${escape(it.label)}</span><b class="uip-kpi-val">${escape(it.value)}</b>${sub}</div>`;
    }).join('');
    return `<div class="uip-kpi-strip${o.className ? ' ' + escape(o.className) : ''}">${cells}</div>`;
  }

  function termTip(label, tip) {
    if (!tip) return escape(label);
    return `<span class="uip-term" tabindex="0" data-tip="${escape(tip)}">${escape(label)}</span>`;
  }

  const api = { stateBox, pillGroup, kpiStrip, termTip };
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.UiPrimitives = api;
    if (root.App) root.App.ui = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
