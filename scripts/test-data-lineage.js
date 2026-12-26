'use strict';

/**
 * 数据底仓物理固化与血缘账本离线单元测试（Phase 1）。
 * 运行：node scripts/test-data-lineage.js
 */

const assert = require('node:assert/strict');
const db = require('../lib/db');
const catalog = require('../lib/data/catalog');
const lineage = require('../lib/data/lineage');

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`);
  }
}

(async () => {
  await test('DataCatalog 全站资产清单合法且构成严格无环 DAG', () => {
    const dag = catalog.validateDag();
    assert.equal(dag.ok, true, `DAG 校验失败: ${dag.errors.join('; ')}`);
    assert.ok(dag.nodeCount >= 40, `资产数过少: ${dag.nodeCount}`);
    assert.ok(dag.edgeCount >= 55, `依赖边过少: ${dag.edgeCount}`);
    assert.equal(dag.topoOrder.length, dag.nodeCount);
    // 验证环检测能拦截非法循环
    const badDag = catalog.validateDag([
      { id: 'a', layer: 'L1', upstream: ['b'] },
      { id: 'b', layer: 'L2', upstream: ['a'] },
    ]);
    assert.equal(badDag.ok, false);
    assert.ok(badDag.errors.some((e) => e.includes('循环依赖')));
  });

  await test('上下游血缘溯源与影响半径查询准确', () => {
    const up = catalog.getUpstreamChain('derived.retreat_radar');
    const upIds = new Set(up.ancestors.map((x) => x.id));
    assert.ok(upIds.has('derived.m5_state'));
    assert.ok(upIds.has('std.sentiment.retail_guba'));
    assert.ok(upIds.has('src.eastmoney_guba'));
    assert.ok(upIds.has('raw.bars.qqq_1d'));

    const down = catalog.getDownstreamImpact('raw.bars.qqq_1d');
    const downIds = new Set(down.descendants.map((x) => x.id));
    assert.ok(downIds.has('derived.m5_state'));
    assert.ok(downIds.has('derived.retreat_radar'));
    assert.ok(downIds.has('product.world_state'));
    assert.ok(downIds.has('product.wecom_notify'));
  });

  await test('SQLite 物理底仓表 market_bars 与 macro_series 读写闭合', () => {
    const testSym = '__TEST_BARS__';
    const n1 = db.barsPut(testSym, [
      { date: '2026-12-20', open: 100, high: 105, low: 99, close: 104, adjClose: 104, volume: 12345 },
      { date: '2026-12-21', open: 104, high: 108, low: 103, close: 107.5, adjClose: 107.5, volume: 23456 },
    ], { source: 'test' });
    assert.equal(n1, 2);
    const rows = db.barsGet(testSym);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].close, 107.5);
    assert.equal(rows[1].volume, 23456);

    const testSeries = '__TEST_MACRO__';
    const m1 = db.macroPut(testSeries, [
      { date: '2026-12-20', value: 5.02 },
      { date: '2026-12-21', value: 5.05 },
    ], { unit: '%', source: 'test' });
    assert.equal(m1, 2);
    const mRows = db.macroGet(testSeries);
    assert.equal(mRows.length, 2);
    assert.equal(mRows[1].value, 5.05);
    // 清理测试脏数据
    const rawDb = db.init();
    if (rawDb) {
      rawDb.prepare('DELETE FROM market_bars WHERE symbol = ?').run(testSym);
      rawDb.prepare('DELETE FROM macro_series WHERE series_id = ?').run(testSeries);
    }
  });

  await test('Lineage 账本自动计算字段 Diff、保存版本并支持按 traceId 回溯', () => {
    const tid = lineage.newTraceId('test');
    const r1 = lineage.recordAssetRun({
      assetId: 'std.sentiment.cnn_fng',
      payload: { score: 52, rating: 'neutral', putCall: { score: 80 }, fetchedAt: '2026-12-26T06:00:00Z' },
      triggerType: 'unit_test',
      traceId: tid,
      sourceUsed: 'cnn',
      startedAt: Date.now() - 120,
      finishedAt: Date.now(),
    });
    assert.ok(r1 && r1.runId > 0);
    const r2 = lineage.recordAssetRun({
      assetId: 'std.sentiment.cnn_fng',
      payload: { score: 66, rating: 'greed', putCall: { score: 95 }, fetchedAt: '2026-12-26T06:10:00Z' },
      triggerType: 'unit_test',
      traceId: tid,
      parentRunId: r1.runId,
      sourceUsed: 'cnn',
      startedAt: Date.now() - 80,
      finishedAt: Date.now(),
    });
    assert.ok(r2 && r2.runId > r1.runId);
    assert.deepEqual(r2.diff.score, { before: 52, after: 66 });
    assert.deepEqual(r2.diff.putCall, { before: 80, after: 95 });

    const tl = lineage.getTraceTimeline({ traceId: tid });
    assert.equal(tl.traces.length, 1);
    assert.equal(tl.traces[0].steps.length, 2);
    assert.equal(tl.traces[0].steps[1].parentRunId, r1.runId);

    // 清理本次测试留痕，不污染生产账本
    const rawDb = db.init();
    if (rawDb) {
      rawDb.prepare('DELETE FROM data_lineage_runs WHERE trace_id = ?').run(tid);
      rawDb.prepare('DELETE FROM data_asset_versions WHERE run_id IN (?, ?)').run(r1.runId, r2.runId);
    }
  });

  await test('getLiveGraph() 与 getAssetDetail() 完整同步物理库并输出拓扑与状态', () => {
    const g = lineage.getLiveGraph();
    assert.equal(g.dag.ok, true);
    assert.equal(g.layers.length, 5);
    assert.ok(g.nodes.length >= 40);
    assert.ok(g.summary.okCount > 15, `正常资产数过少: ${g.summary.okCount}`);
    const detail = lineage.getAssetDetail('derived.retreat_radar');
    assert.ok(detail && detail.asset && detail.upstream.ancestors.length >= 8);
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n共 ${results.length} 项测试：通过 ${results.length - failed.length}，失败 ${failed.length}`);
  if (failed.length) process.exit(1);
})();
