'use strict';

/**
 * 全站前端运行时（window.App）：轻量事件总线 + 组件注册表 + 统一数据事件约定。
 * 现有页面通过 window.* 全局函数与自定义 DOM 事件协作；本运行时提供增量迁移目标，
 * 不破坏既有行为，旧调用与新订阅可并存。
 */
(function initAppRuntime(global) {
  if (global.App) return;

  const listeners = new Map();
  const registry = new Map();

  const bus = {
    on(event, handler) {
      if (typeof handler !== 'function') return () => {};
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      return () => bus.off(event, handler);
    },
    once(event, handler) {
      const off = bus.on(event, (payload) => {
        off();
        handler(payload);
      });
      return off;
    },
    off(event, handler) {
      const set = listeners.get(event);
      if (!set) return;
      set.delete(handler);
      if (!set.size) listeners.delete(event);
    },
    emit(event, payload) {
      const set = listeners.get(event);
      if (set) {
        for (const handler of Array.from(set)) {
          try { handler(payload); } catch (e) { console.error('[App.bus] ' + event, e); }
        }
      }
      // 兼容既有 DOM CustomEvent 监听方（如 site:moduleexpand / site:foldopen）
      if (typeof global.dispatchEvent === 'function' && typeof CustomEvent === 'function' && event.startsWith('site:')) {
        try { global.dispatchEvent(new CustomEvent(event, { detail: payload })); } catch { /* ignore */ }
      }
    },
  };

  const registryApi = {
    register(id, component) {
      if (!id) return null;
      registry.set(id, component);
      return component;
    },
    get(id) { return registry.get(id) || null; },
    has(id) { return registry.has(id); },
    list() { return Array.from(registry.keys()); },
    repaint(reason, payload) {
      for (const comp of registry.values()) {
        if (comp && typeof comp.repaint === 'function') {
          try { comp.repaint(reason, payload); } catch (e) { console.error('[App.registry] repaint ' + reason, e); }
        }
      }
    },
  };

  // 事件契约：app:refresh / data:updated / node:expanded / theme:changed / viewport:resized
  global.App = {
    version: '1.0.0',
    bus,
    registry: registryApi,
    emit: bus.emit,
    on: bus.on,
  };

  // 视口变化统一防抖派发（组件可订阅 viewport:resized 做重绘）
  let resizeTimer = null;
  global.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => bus.emit('viewport:resized', { width: global.innerWidth, height: global.innerHeight }), 120);
  });

  // 折叠节点展开后统一派发 node:expanded（既有 site:moduleexpand 继续由页面监听）
  document.addEventListener('site:moduleexpand', (e) => {
    bus.emit('node:expanded', { id: e.detail && e.detail.id });
  });
})(window);
