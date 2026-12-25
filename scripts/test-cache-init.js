'use strict';

/**
 * 离线单测：本地历史合并/回写、共享快照缓存（SWR / single-flight / normalize 回写）、缓存登记表。
 * 运行：node scripts/test-cache-init.js
 * 全程替换 db 读写函数，不触碰 data/dashboard.db。
 */

const assert = require('node:assert/strict');
const db = require('../lib/db');

const kvStore = new Map();
const dailyStore = new Map();

db.kvGet = (key) => {
  const row = kvStore.get(key);
  return row ? { value: JSON.parse(JSON.stringify(row.value)), updatedAt: row.updatedAt } : null;
};
db.kvSet = (key, value) => {
  kvStore.set(key, { value: JSON.parse(JSON.stringify(value)), updatedAt: Date.now() });
  return true;
};
db.kvSetAt = (key, payloadJson, at) => {
  kvStore.set(key, { value: JSON.parse(payloadJson), updatedAt: Number(at) || Date.now() });
  return true;
};
db.dailyGet = (symbol) => {
  const row = dailyStore.get(symbol);
  return row ? { closes: { ...row.closes }, fetchedAt: row.fetchedAt } : { closes: {}, fetchedAt: null };
};
db.dailyPut = (symbol, closes, fetchedAt) => {
  dailyStore.set(symbol, { closes: { ...(closes || {}) }, fetchedAt: Number(fetchedAt) || Date.now() });
  return true;
};
db.kvMetaKeys = (prefix = '') => [...kvStore.entries()]
  .filter(([k]) => !prefix || k.startsWith(prefix))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([key, row]) => ({ key, updatedAt: row.updatedAt, size: JSON.stringify(row.value).length }));
db.kvMeta = (key) => {
  const row = kvStore.get(key);
  return row ? { key, updatedAt: row.updatedAt, size: JSON.stringify(row.value).length } : null;
};

const localHistory = require('../lib/local-history');
const { createSnapshotCache, renormalizeAll } = require('../lib/kv-cache');

const results = [];
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 5).join('\n      ') : e}`);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const day = (n) => {
  const d = new Date(Date.UTC(2026, 0, 1 + n));
  return d.toISOString().slice(0, 10);
};

(async () => {
  await test('parseSeries 兼容 d/v、date/close、t/c、对象映射并丢弃非法项', () => {
    assert.deepEqual(localHistory.parseSeries([{ d: '2026-01-02', v: 100 }, { d: 'bad', v: 1 }, { d: '2026-01-03', v: 0 }]), [{ d: '2026-01-02', v: 100 }]);
    assert.deepEqual(localHistory.parseSeries([{ date: '2026-01-05', close: 101.5 }]), [{ d: '2026-01-05', v: 101.5 }]);
    assert.deepEqual(localHistory.parseSeries([{ t: '2026-01-06', c: '102.5' }]), [{ d: '2026-01-06', v: 102.5 }]);
    assert.deepEqual(localHistory.parseSeries({ '2026-01-07': 103, bad: 1 }), [{ d: '2026-01-07', v: 103 }]);
  });

  await test('QQQ 历史合并多源快照、同日 DB 覆盖其它快照并按日排序', () => {
    kvStore.clear();
    dailyStore.clear();
    kvStore.set('etf', { value: { qqqHist: [{ d: '2026-01-02', v: 100 }, { d: '2026-01-05', v: 101 }] }, updatedAt: 111 });
    kvStore.set('cta', { value: { qqq: [{ d: '2026-01-05', v: 999 }, { d: '2026-01-06', v: 102 }] }, updatedAt: 222 });
    kvStore.set('lihuo', { value: { qqqHist: [{ d: '2026-01-06', v: 888 }] }, updatedAt: 333 });
    dailyStore.set('QQQ', { closes: { '2026-01-05': 555 }, fetchedAt: 1700000000000 });
    const { series, dailyCount, dailyFetchedAt } = localHistory.collectLocalSeries('QQQ');
    assert.deepEqual(series, [
      { d: '2026-01-02', v: 100 },
      { d: '2026-01-05', v: 555 },
      { d: '2026-01-06', v: 888 },
    ]);
    assert.equal(dailyCount, 1);
    assert.equal(dailyFetchedAt, 1700000000000);
  });

  await test('getLocalSeries 回写缺失日期到 daily_closes 且保留已有收盘与 fetchedAt', () => {
    const series = localHistory.getLocalSeries('QQQ', { limit: 2, persist: true });
    assert.deepEqual(series, [{ d: '2026-01-05', v: 555 }, { d: '2026-01-06', v: 888 }]);
    const saved = dailyStore.get('QQQ');
    assert.deepEqual(saved.closes, { '2026-01-02': 100, '2026-01-05': 555, '2026-01-06': 888 });
    assert.equal(saved.fetchedAt, 1700000000000);
  });

  await test('个股历史从 chandong 快照与 liquidity.stocks 合并并补入 daily_closes', () => {
    kvStore.set('chandong-sym-NVDA', { value: { payload: { charts: { daily: { bars: [{ t: '2026-01-02', c: 120 }, { t: '2026-01-05', c: 121 }] } } } }, updatedAt: 1 });
    kvStore.set('liquidity', { value: { stocks: { googl: { label: 'GOOGL', hist: [{ d: '2026-01-02', v: 190 }] }, orcl: { label: 'ORCL', hist: [{ d: '2026-01-02', v: 170 }] } } }, updatedAt: 1 });
    assert.deepEqual(localHistory.getLocalSeries('NVDA'), [{ d: '2026-01-02', v: 120 }, { d: '2026-01-05', v: 121 }]);
    assert.deepEqual(localHistory.getLocalSeries('GOOGL'), [{ d: '2026-01-02', v: 190 }]);
    assert.deepEqual(localHistory.getLocalSeries('ORCL'), [{ d: '2026-01-02', v: 170 }]);
    assert.deepEqual(dailyStore.get('NVDA').closes, { '2026-01-02': 120, '2026-01-05': 121 });
    assert.deepEqual(dailyStore.get('ORCL').closes, { '2026-01-02': 170 });
  });

  await test('本地历史已达 200 根时 warmLocalHistories 全部走本地、不触发上游', async () => {
    for (const sym of localHistory.LOCAL_SYMBOLS) {
      const closes = {};
      for (let i = 0; i < 210; i++) closes[day(i)] = 100 + i;
      dailyStore.set(sym, { closes, fetchedAt: 1700000000000 });
    }
    const report = await localHistory.warmLocalHistories();
    for (const sym of localHistory.LOCAL_SYMBOLS) {
      assert.equal(report[sym].source, 'local');
      assert.equal(report[sym].count, 210);
      assert.equal(report[sym].error, undefined);
    }
  });

  await test('kv-cache 首次采集写库入内存，TTL 内命中不再采集', async () => {
    let calls = 0;
    const cache = createSnapshotCache({
      key: 'test-basic',
      ttlMs: 60000,
      collect: async () => ({ generatedAt: new Date().toISOString(), calls: ++calls, value: 1 }),
      validate: (v) => v && v.value === 1,
      label: '基础测试',
    });
    const first = await cache.get();
    assert.equal(first.calls, 1);
    assert.equal(first.cached, false);
    assert.equal(first.stale, false);
    assert.ok(kvStore.get('test-basic'));
    const second = await cache.get();
    assert.equal(second.calls, 1);
    assert.equal(second.cached, true);
    assert.equal(second.stale, false);
    assert.equal(calls, 1);
    assert.equal(cache.info().loaded, true);
  });

  await test('kv-cache 过期旧值立即返回 stale + refreshing，并后台刷新', async () => {
    let resolveCollect;
    let calls = 0;
    kvStore.set('test-swr', { value: { value: 'old', generatedAt: '2026-01-01T00:00:00Z' }, updatedAt: Date.now() - 5000 });
    const cache = createSnapshotCache({
      key: 'test-swr',
      ttlMs: 100,
      collect: () => {
        calls += 1;
        return new Promise((resolve) => { resolveCollect = () => resolve({ value: 'new', generatedAt: new Date().toISOString() }); });
      },
      label: 'SWR测试',
    });
    assert.equal(cache.warmup(), true);
    const t0 = Date.now();
    const r1 = await cache.get();
    assert.ok(Date.now() - t0 < 50, '过期缓存应立即返回');
    assert.equal(r1.value, 'old');
    assert.equal(r1.stale, true);
    assert.equal(r1.refreshing, true);
    assert.equal(calls, 1);
    assert.equal(cache.info().inflight, true);
    resolveCollect();
    await sleep(10);
    const r2 = await cache.get();
    assert.equal(r2.value, 'new');
    assert.equal(r2.stale, false);
    assert.equal(r2.refreshing, undefined);
    assert.equal(kvStore.get('test-swr').value.value, 'new');
  });

  await test('kv-cache 强制刷新失败沿用旧值并标记 stale + errors，不抛错', async () => {
    kvStore.set('test-fail', { value: { value: 'keep', generatedAt: '2026-01-01T00:00:00Z' }, updatedAt: Date.now() });
    const cache = createSnapshotCache({
      key: 'test-fail',
      ttlMs: 60000,
      collect: async () => { throw new Error('上游爆炸'); },
      label: '失败测试',
    });
    assert.equal(cache.warmup(), true);
    const r = await cache.get({ force: true });
    assert.equal(r.value, 'keep');
    assert.equal(r.cached, true);
    assert.equal(r.stale, true);
    assert.deepEqual(r.errors, ['上游爆炸']);
    assert.equal(cache.info().lastError, '上游爆炸');
  });

  await test('kv-cache accept 拒绝：无旧缓存抛“可用数据不足”，有旧缓存降级 stale', async () => {
    const rejectCache = createSnapshotCache({
      key: 'test-accept',
      ttlMs: 60000,
      collect: async () => ({ rows: [], errors: ['FRED 超时', 'Yahoo 429'] }),
      accept: (snap) => Array.isArray(snap.rows) && snap.rows.length >= 5,
      label: '校验测试',
    });
    await assert.rejects(() => rejectCache.get(), (e) => {
      assert.match(e.message, /可用数据不足：FRED 超时; Yahoo 429/);
      assert.deepEqual(e.errors, ['FRED 超时', 'Yahoo 429']);
      return true;
    });
    kvStore.set('test-accept', { value: { rows: [1, 2, 3, 4, 5], generatedAt: '2026-01-01T00:00:00Z' }, updatedAt: Date.now() });
    const warmCache = createSnapshotCache({
      key: 'test-accept',
      ttlMs: 1,
      collect: async () => ({ rows: [], errors: ['FRED 超时'] }),
      accept: (snap) => Array.isArray(snap.rows) && snap.rows.length >= 5,
      label: '校验测试',
    });
    assert.equal(warmCache.warmup(), true);
    const r = await warmCache.get({ force: true });
    assert.equal(r.rows.length, 5);
    assert.equal(r.stale, true);
    assert.deepEqual(r.errors, ['FRED 超时']);
  });

  await test('kv-cache normalize 回写 SQLite 时保留原 updated_at', async () => {
    kvStore.set('test-norm', { value: { value: 1, generatedAt: '2026-01-01T00:00:00Z' }, updatedAt: 1700000000000 });
    const cache = createSnapshotCache({
      key: 'test-norm',
      ttlMs: 60000,
      collect: async () => ({ value: 1 }),
      normalize: (snap) => (snap.filled ? snap : { ...snap, filled: true }),
      label: '规范化测试',
    });
    assert.equal(cache.warmup(), true);
    const stored = kvStore.get('test-norm');
    assert.equal(stored.value.filled, true);
    assert.equal(stored.updatedAt, 1700000000000);
    const r = await cache.get();
    assert.equal(r.filled, true);
  });

  await test('kv-cache renormalizeAll 在本地历史就绪后修补内存快照并回写', async () => {
    const origAt = Date.now() - 10;
    kvStore.set('test-renorm', { value: { qqq: [], generatedAt: '2026-01-01T00:00:00Z' }, updatedAt: origAt });
    let available = false;
    const cache = createSnapshotCache({
      key: 'test-renorm',
      ttlMs: 60000,
      collect: async () => ({ qqq: [] }),
      normalize: (snap) => (snap.qqq && snap.qqq.length ? snap : (available ? { ...snap, qqq: [{ d: '2026-01-02', v: 100 }] } : snap)),
      label: '重规范化测试',
    });
    assert.equal(cache.warmup(), true);
    assert.deepEqual((await cache.get()).qqq, []);
    available = true;
    const changed = renormalizeAll();
    assert.ok(changed.includes('test-renorm'));
    assert.deepEqual(kvStore.get('test-renorm').value.qqq, [{ d: '2026-01-02', v: 100 }]);
    assert.equal(kvStore.get('test-renorm').updatedAt, origAt);
    assert.deepEqual((await cache.get()).qqq, [{ d: '2026-01-02', v: 100 }]);
  });

  await test('kv-cache single-flight：并发未命中只采集一次', async () => {
    let calls = 0;
    let resolveCollect;
    const cache = createSnapshotCache({
      key: 'test-single',
      ttlMs: 60000,
      collect: () => {
        calls += 1;
        return new Promise((resolve) => { resolveCollect = () => resolve({ value: 'x', generatedAt: new Date().toISOString() }); });
      },
      label: '单飞测试',
    });
    const p1 = cache.get();
    const p2 = cache.get();
    await sleep(5);
    assert.equal(calls, 1);
    resolveCollect();
    const [a, b] = await Promise.all([p1, p2]);
    assert.equal(a.value, 'x');
    assert.equal(b.value, 'x');
    assert.equal(calls, 1);
  });

  await test('kv-cache 磁盘无效快照触发重新采集（validate 拦截）', async () => {
    let calls = 0;
    kvStore.set('test-invalid', { value: { broken: true }, updatedAt: Date.now() });
    const cache = createSnapshotCache({
      key: 'test-invalid',
      ttlMs: 60000,
      collect: async () => ({ good: true, calls: ++calls }),
      validate: (v) => !!(v && v.good),
      label: '校验拦截',
    });
    assert.equal(cache.warmup(), false);
    const r = await cache.get();
    assert.equal(r.good, true);
    assert.equal(calls, 1);
  });

  await test('cache-registry 输出全 Tab 模块缓存清单与缺失统计', () => {
    const registry = require('../lib/cache-registry');
    const s = registry.summary();
    assert.ok(s.total >= 30, `应登记全部 Tab 模块缓存，实际 ${s.total}`);
    assert.equal(s.modules.length, s.total);
    assert.ok(s.modules.some((m) => m.key === 'etf' && m.tabs.includes('/etf')));
    assert.ok(s.modules.some((m) => m.key === 'chandong-sym-*' && m.count >= 0));
    assert.ok(s.modules.some((m) => m.key === 'vol-alerts'));
    assert.ok(s.modules.some((m) => m.key === 'm5-state'));
    assert.ok(Array.isArray(s.missing));
    assert.equal(s.present + s.missing.length, s.total);
  });

  console.log(`\nCache init tests: ${passed}/${passed + results.filter((r) => !r.ok).length} passed`);
  if (results.some((r) => !r.ok)) {
    console.error(results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.err && r.err.stack}`).join('\n'));
    process.exit(1);
  }
})();
