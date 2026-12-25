'use strict';

/* 离线单测：共享图表底部时间框桥接组件（ChartTimeBrush）区间换算与边界校验 */
const assert = require('assert');
const ctb = require('../public/core/chart-time-brush');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test('全区间 [0, n-1] 映射为 xZoom=1, xCenter=0.5', () => {
  const out = ctb.rangeToZoomState(200, 0, 199, 6);
  assert.strictEqual(out.xZoom, 1);
  assert.ok(Math.abs(out.xCenter - 0.5) < 1e-9);
  assert.strictEqual(out.startIdx, 0);
  assert.strictEqual(out.endIdx, 199);
});

test('右半区 [100, 199] 映射为 xZoom=2 且 xCenter≈0.75', () => {
  const out = ctb.rangeToZoomState(200, 100, 199, 6);
  assert.ok(Math.abs(out.xZoom - 2) < 1e-9);
  assert.ok(out.xCenter > 0.74 && out.xCenter < 0.76);
  assert.strictEqual(out.startIdx, 100);
  assert.strictEqual(out.endIdx, 199);
});

test('区间小于 minSpan 时自动钳位到 minSpan，防止越界或除零', () => {
  const out = ctb.rangeToZoomState(100, 98, 99, 6);
  assert.strictEqual(out.endIdx - out.startIdx + 1, 6);
  assert.strictEqual(out.endIdx, 99);
  assert.strictEqual(out.startIdx, 94);
  assert.ok(out.xZoom > 16);
});

test('退化单点/空数据安全兜底', () => {
  const out = ctb.rangeToZoomState(1, 0, 0, 6);
  assert.strictEqual(out.xZoom, 1);
  assert.strictEqual(out.xCenter, 0.5);
});

console.log(`\nChartTimeBrush tests: ${passed}/${passed} passed`);
