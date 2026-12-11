'use strict';

/**
 * 内存缓存 + single-flight 合并。
 *
 * 目的：
 *  - 只有进程启动后第一次读库/回源，之后全部走内存
 *  - 并发请求合并成一次，避免被刷接口时反复打上游（DDOS 防护）
 *  - 过期不阻塞：先给旧值，后台刷新
 */

class MemCache {
  /**
   * @param {string} name 缓存名，仅用于日志
   * @param {object} opts
   * @param {number} opts.ttl 新鲜期（毫秒）
   * @param {number} opts.stale 允许用旧值的延长窗口（毫秒）
   * @param {Function} opts.loader 真正的加载函数，返回 Promise
   */
  constructor(name, { ttl, stale = 0, loader }) {
    this.name = name;
    this.ttl = ttl;
    this.staleFor = stale;
    this.loader = loader;
    this.value = undefined;
    this.at = 0;
    this.inflight = null;
  }

  /** 是否已有可用的内存值（哪怕过期） */
  has() {
    return this.value !== undefined && this.value !== null;
  }

  isFresh() {
    return this.has() && Date.now() - this.at < this.ttl;
  }

  /** 同步读取内存值，不触发任何加载 */
  peek() {
    return this.has() ? this.value : null;
  }

  /**
   * 取序列化后的 JSON 字符串，避免每次请求都 JSON.stringify 大对象。
   * 只在值变化时重新序列化一次。
   */
  json() {
    if (!this.has()) return null;
    if (this._jsonAt !== this.at || this._jsonStr === undefined) {
      try {
        this._jsonStr = JSON.stringify(this.value);
        this._jsonAt = this.at;
      } catch {
        return null;
      }
    }
    return this._jsonStr;
  }

  /**
   * 取值：
   *  - 新鲜 → 直接返回
   *  - 有旧值但过期 → 立即返回旧值，后台刷新
   *  - 什么都没有 → 等待加载（single-flight）
   */
  get(opts = {}) {
    const { force = false } = opts;

    if (!force && this.isFresh()) return Promise.resolve(this.value);

    if (force) return this._run(true);

    if (this.has()) {
      // stale-while-revalidate：不阻塞，后台补
      this._run(false).catch(() => {});
      return Promise.resolve(this.value);
    }

    return this._run(false);
  }

  /** 同步取旧值，没有就 null —— 给"绝不等待"的场景用 */
  getStaleOrNull() {
    if (this.has()) {
      if (!this.isFresh()) this._run(false).catch(() => {});
      return this.value;
    }
    return null;
  }

  _run(force) {
    if (this.inflight) return this.inflight;
    this.inflight = Promise.resolve()
      .then(() => this.loader({ force }))
      .then((v) => {
        if (v !== undefined && v !== null) {
          this.value = v;
          this.at = Date.now();
        }
        return this.value;
      })
      .finally(() => { this.inflight = null; });
    return this.inflight;
  }
}

module.exports = { MemCache };

