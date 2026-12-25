'use strict';

/* 离线单测：腾讯美股日 K smartbox 后缀解析与 K 线行解析 */
const assert = require('assert');
const tk = require('../lib/tencent-kline');

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push({ name, error: e });
    console.log(`FAIL  ${name}: ${e.message}`);
  }
}

test('smartbox 精确匹配 ticker 并保留交易所后缀', () => {
  const spy = 'v_hint="us~spy.am~标普500指数ETFSPDR~bp500zsetfspdr~GP^us~sgp.oq~spyglass pharma, inc~*~GP"';
  assert.strictEqual(tk._internal.parseTencentUsHint(spy, 'SPY'), 'usSPY.AM');
  const qqq = 'v_hint="us~qqq.oq~纳指100ETFInvesco~nz100etfinvesco~GP^us~qqqd.am~做空美股七巨头ETFDirexion~*~GP"';
  assert.strictEqual(tk._internal.parseTencentUsHint(qqq, 'QQQ'), 'usQQQ.OQ');
});

test('smartbox 不把非精确 ticker 或空搜索结果当作匹配', () => {
  assert.strictEqual(tk._internal.parseTencentUsHint('v_hint="us~btc.am~比特币迷你ETFGrayscale~btbmnetfgrayscale~GP"', 'BTC-USD'), null);
  assert.strictEqual(tk._internal.parseTencentUsHint('v_hint="N"', 'BTC-USD'), null);
  assert.strictEqual(tk._internal.parseTencentUsHint('', 'QQQ'), null);
});

test('newfqkline 美股行解析为 OHLCV 且升序去重', () => {
  const payload = JSON.stringify({
    code: 0,
    data: {
      'usQQQ.OQ': {
        qfqday: [
          ['2025-09-18', '594.91', '595.32', '598.14', '592.96', '61069294.00', {}, '0.00', '36407176853.00', '0.00', '0.00'],
          ['2025-09-19', '596.00', '590.50', '597.10', '589.80', '51000000.00'],
          ['2025-09-19', '596.00', '591.00', '597.20', '589.90', '52000000.00'],
        ],
      },
    },
  });
  const bars = tk.parseTencentUsBars(payload, 'usQQQ.OQ');
  assert.strictEqual(bars.length, 2);
  assert.deepStrictEqual(bars[0], { t: '2025-09-18', o: 594.91, h: 598.14, l: 592.96, c: 595.32, v: 61069294 });
  assert.strictEqual(bars[1].t, '2025-09-19');
  assert.strictEqual(bars[1].c, 591);
  assert.strictEqual(bars[1].v, 52000000);
});

test('无效日期/价格行丢弃，全无效或非 JSON 抛错', () => {
  const payload = JSON.stringify({
    code: 0,
    data: {
      'usSPY.AM': {
        day: [
          ['bad', '1', '1', '1', '1', '1'],
          ['2025-09-18', '0', '0', '0', '0', '0'],
          ['2025-09-19', '740', '741', '742', '739', '-5'],
        ],
      },
    },
  });
  const bars = tk.parseTencentUsBars(payload, 'usSPY.AM');
  assert.strictEqual(bars.length, 1);
  assert.deepStrictEqual(bars[0], { t: '2025-09-19', o: 740, h: 742, l: 739, c: 741, v: 0 });
  assert.throws(() => tk.parseTencentUsBars('{}', 'usSPY.AM'), /无数据/);
  assert.throws(() => tk.parseTencentUsBars('<html>', 'usSPY.AM'), /非 JSON/);
  assert.throws(() => tk.parseTencentUsBars(JSON.stringify({ data: { 'usQQQ.OQ': { day: [['bad']] } } }), 'usQQQ.OQ'), /无有效数据/);
});

console.log(`\nTencent US kline tests: ${passed}/${passed + failures.length} passed`);
if (failures.length) {
  console.error(failures.map((f) => `${f.name}: ${f.error.stack}`).join('\n'));
  process.exit(1);
}
