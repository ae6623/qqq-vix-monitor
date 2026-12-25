'use strict';

/* 离线单测：共享 SVG 图表原语引擎（niceTicks / scaleLinear / polylinePath）与独立 HTTP 客户端 */
const assert = require('assert');
const kit = require('../public/core/svg-chart-kit');
const httpClient = require('../lib/http-client');
const liquidity = require('../lib/liquidity');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
}

test('niceTicks 生成覆盖区间的漂亮等距刻度', () => {
  const ticks = kit.niceTicks(582.3, 748.9, 5);
  assert.ok(ticks.length >= 4 && ticks.length <= 10);
  assert.ok(ticks[0] <= 582.3);
  assert.ok(ticks[ticks.length - 1] >= 748.9);
  const step = ticks[1] - ticks[0];
  for (let i = 2; i < ticks.length; i++) {
    assert.ok(Math.abs((ticks[i] - ticks[i - 1]) - step) < 1e-6);
  }
});

test('niceTicks 处理单值零跨度退化区间', () => {
  const ticks = kit.niceTicks(100, 100, 4);
  assert.ok(ticks.length >= 2);
  assert.ok(ticks[0] < 100 && ticks[ticks.length - 1] > 100);
});

test('scaleLinear 线性映射与零跨度安全兜底', () => {
  const sc = kit.scaleLinear(0, 100, 10, 210);
  assert.strictEqual(sc(0), 10);
  assert.strictEqual(sc(50), 110);
  assert.strictEqual(sc(100), 210);
  const flat = kit.scaleLinear(5, 5, 10, 210);
  assert.strictEqual(flat(5), 110);
});

test('polylinePath 跳过空洞并正确分段生成 M/L 路径', () => {
  const d = kit.polylinePath([10, 20, null, 30, 40], (i) => i * 10, (v) => 100 - v);
  assert.strictEqual(d, 'M0.0 90.0L10.0 80.0M30.0 70.0L40.0 60.0');
});

test('lib/http-client 独立导出且与 lib/liquidity 完全一致', () => {
  assert.strictEqual(typeof httpClient.curlGet, 'function');
  assert.strictEqual(typeof httpClient.fetchGet, 'function');
  assert.strictEqual(httpClient.curlGet, liquidity.curlGet);
  assert.strictEqual(httpClient.PROXY, liquidity.PROXY);
  assert.strictEqual(httpClient.hostOf('https://quote.eastmoney.com/test'), 'quote.eastmoney.com');
  const args = httpClient.buildCurlArgs('https://example.com', { timeout: 10, proxy: 'http://127.0.0.1:7890', headers: { Accept: 'application/json' } });
  assert.ok(args.includes('-4') && args.includes('-x') && args.includes('http://127.0.0.1:7890'));
});

console.log(`\nSVG chart kit & http-client tests: ${passed}/${passed} passed`);
