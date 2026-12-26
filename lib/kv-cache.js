'use strict';

/**
 * 共享快照缓存：L1 内存 + L2 SQLite kv + single-flight。
 * - 有旧值且过期：立即返回旧值并后台刷新（stale-while-revalidate），不阻塞首屏
 * - 无缓存：等待采集并写入 SQLite
 * - normalize：补齐空字段后回写内存与 SQLite，旧快照保留原 updated_at
 */

const db = require('./db');
const catalog = require('./data/catalog');
const lineage = require('./data/lineage');

const instances = new Map();

function createSnapshotCache({
  key,
  ttlMs,
  collect,
  validate = (v) => !!v,
  accept = null,
  normalize = null,
  isFresh = null,
  label = key,
}) {
  let mem = null;
  let memAt = 0;
  let inflight = null;
  let lastError = null;

  function normalizeSnapshot(snap) {
    if (!snap || typeof snap !== 'object' || typeof normalize !== 'function') return snap;
    try {
      return normalize(snap) || snap;
    } catch (e) {
      console.warn(`[cache] ${label} 规范化失败:`, e.message);
      return snap;
    }
  }

  function readDisk() {
    try {
      const row = db.kvGet(key);
      if (!row || !row.value || !validate(row.value)) return null;
      const parsed = Number(row.updatedAt) || Date.parse(row.value.generatedAt || row.value.updatedAt || '') || 0;
      const at = Number.isFinite(parsed) && parsed > 0 ? parsed : Date.now();
      const raw = row.value;
      const next = normalizeSnapshot(raw);
      if (next && next !== raw) {
        try {
          if (Number(row.updatedAt) > 0) db.kvSetAt(key, JSON.stringify(next), at);
          else db.kvSet(key, next);
        } catch { /* ignore */ }
      }
      return { value: next, at };
    } catch {
      return null;
    }
  }

  function isSnapshotFresh(snap, at) {
    const age = Date.now() - at;
    if (!(age < ttlMs)) return false;
    if (typeof isFresh === 'function') {
      try { return !!isFresh(snap, age); } catch { return false; }
    }
    return true;
  }

  function triggerRefresh() {
    if (inflight) return inflight;
    inflight = (async () => {
      const startedAt = Date.now();
      const catalogAsset = catalog.findByKvKey(key);
      try {
        let snap = await collect();
        if (accept && !accept(snap)) {
          const detail = snap && Array.isArray(snap.errors) && snap.errors.length ? '：' + snap.errors.join('; ') : '';
          const e = new Error('可用数据不足' + detail);
          if (snap && Array.isArray(snap.errors) && snap.errors.length) e.errors = snap.errors;
          throw e;
        }
        if (!validate(snap)) throw new Error('采集结果无效');
        snap = normalizeSnapshot(snap);
        mem = snap;
        memAt = Date.now();
        lastError = null;
        try { db.kvSet(key, snap); } catch { /* ignore */ }
        if (catalogAsset) {
          try {
            lineage.recordAssetRun({
              assetId: catalogAsset.id,
              payload: snap,
              triggerType: 'cache_refresh',
              sourceUsed: snap.source || catalogAsset.owner,
              status: snap.stale ? 'degraded' : 'ok',
              startedAt,
              finishedAt: memAt,
            });
          } catch { /* 记账异常不影响主采集 */ }
        }
        return { ...snap, cached: false, stale: false, refreshing: false };
      } catch (e) {
        lastError = String(e && e.message ? e.message : e);
        const old = mem || readDisk()?.value || null;
        if (catalogAsset) {
          try {
            lineage.recordAssetRun({
              assetId: catalogAsset.id,
              payload: old,
              triggerType: 'cache_refresh',
              sourceUsed: old ? 'sqlite-stale' : '',
              status: old ? 'degraded' : 'failed',
              startedAt,
              finishedAt: Date.now(),
              error: lastError,
            });
          } catch { /* ignore */ }
        }
        if (old) {
          const errors = Array.isArray(e.errors) && e.errors.length ? e.errors : [lastError];
          return { ...old, cached: true, stale: true, refreshing: false, errors };
        }
        throw e;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  function warmup() {
    if (mem) return true;
    const disk = readDisk();
    if (!disk) return false;
    mem = disk.value;
    memAt = disk.at;
    return true;
  }

  async function get({ force = false } = {}) {
    if (!force) {
      if (!mem) {
        const disk = readDisk();
        if (disk) {
          mem = disk.value;
          memAt = disk.at;
        }
      }
      if (mem) {
        if (isSnapshotFresh(mem, memAt)) {
          return { ...mem, cached: true, stale: false };
        }
        triggerRefresh().catch(() => {});
        return { ...mem, cached: true, stale: true, refreshing: true };
      }
    }
    return triggerRefresh();
  }

  function renormalize() {
    if (!mem) return false;
    const next = normalizeSnapshot(mem);
    if (!next || next === mem) return false;
    mem = next;
    try {
      if (memAt > 0) db.kvSetAt(key, JSON.stringify(next), memAt);
      else db.kvSet(key, next);
    } catch { /* ignore */ }
    return true;
  }

  function info() {
    return {
      key,
      loaded: !!mem,
      at: memAt || null,
      ageMs: memAt ? Date.now() - memAt : null,
      inflight: !!inflight,
      lastError,
    };
  }

  const cache = { get, triggerRefresh, warmup, renormalize, info, readDisk, key, ttlMs };
  instances.set(key, cache);
  return cache;
}

function renormalizeAll() {
  const changed = [];
  for (const [key, cache] of instances.entries()) {
    try { if (cache.renormalize()) changed.push(key); } catch { /* ignore */ }
  }
  return changed;
}

module.exports = { createSnapshotCache, renormalizeAll };
