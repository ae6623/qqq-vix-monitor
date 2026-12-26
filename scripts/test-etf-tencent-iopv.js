'use strict';

/* 离线单测：腾讯实时行情共享解析（IOPV / 时间 / 空值过滤）、实时 IOPV 来源判定与四维判定恢复 */
const assert = require('assert');
const { parseTencentQuoteFields, parseTencentQuoteText, parseTencentTime } = require('../lib/tencent-quote');
const { isLiveIopvSource } = require('../lib/etf-iopv');
const { buildEtfVerdict } = require('../lib/etf');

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

function mkFields(over = {}) {
  const f = new Array(88).fill('');
  f[1] = '国泰纳指ETF';
  f[2] = '513100';
  f[3] = '2.249';
  f[4] = '2.239';
  f[5] = '2.252';
  f[6] = '2375197';
  f[30] = '20261225161500';
  f[32] = '0.45';
  f[33] = '2.262';
  f[34] = '2.229';
  f[37] = '53234';
  f[38] = '2.45';
  f[49] = '1.47';
  f[57] = '53233.5920';
  f[72] = '9684610600';
  f[77] = '20.33';
  f[78] = '1.8691';
  for (const [k, v] of Object.entries(over)) f[Number(k)] = v;
  return f;
}

function mkLine(f) {
  return `v_${f[2] ? (String(f[2]).startsWith('5') ? 'sh' : 'sz') + f[2] : 'bad'}="${f.join('~')}";`;
}

test('腾讯行情字段解析：f[78] IOPV、f[30] 时间、f[57] 成交额与份额', () => {
  const q = parseTencentQuoteFields(mkFields());
  assert.strictEqual(q.code, '513100');
  assert.strictEqual(q.price, 2.249);
  assert.strictEqual(q.chgPct, 0.45);
  assert.strictEqual(q.volLots, 2375197);
  assert.strictEqual(q.iopv, 1.8691);
  assert.ok(Math.abs(q.premiumPct - ((2.249 / 1.8691 - 1) * 100)) < 1e-9);
  assert.strictEqual(q.quoteAtMs, Date.UTC(2026, 11, 25, 8, 15, 0));
  assert.ok(Math.abs(q.turnoverYi - 5.3233592) < 1e-9);
  assert.strictEqual(q.sharesRaw, 9684610600);
  assert.strictEqual(q.high, 2.262);
  assert.strictEqual(q.low, 2.229);
  assert.strictEqual(q.open, 2.252);
  assert.strictEqual(q.prevClose, 2.239);
});

test('成交额 f[57] 缺失回退 f[37]；空串 / 0 / - 不当成有效 IOPV 或时间', () => {
  const q37 = parseTencentQuoteFields(mkFields({ 57: '', 78: '0', 30: '' }));
  assert.strictEqual(q37.turnoverYi, 5.3234);
  assert.strictEqual(q37.iopv, null);
  assert.strictEqual(q37.premiumPct, 20.33, '无 IOPV 时回退 f[77] 溢价率');
  assert.strictEqual(q37.quoteAtMs, null);

  const qDash = parseTencentQuoteFields(mkFields({ 78: '-', 30: '-' }));
  assert.strictEqual(qDash.iopv, null);
  assert.strictEqual(qDash.quoteAtMs, null);
  assert.strictEqual(parseTencentTime('bad'), null);
  assert.strictEqual(parseTencentTime(''), null);
});

test('parseTencentQuoteText 跳过无代码项并按代码建 Map', () => {
  const text = [
    mkLine(mkFields()),
    mkLine(mkFields({ 2: '', 3: '1' })),
    mkLine(mkFields({ 2: '513300', 3: '2.765', 77: '18.84', 78: '2.3267' })),
  ].join('\n');
  const map = parseTencentQuoteText(text);
  assert.strictEqual(map.size, 2);
  assert.strictEqual(map.get('513100').iopv, 1.8691);
  assert.strictEqual(map.get('513300').iopv, 2.3267);
  assert.strictEqual(parseTencentQuoteText('<html>').size, 0);
});

test('实时 IOPV 来源判定接受东财/腾讯，净值回退与缺失不算实时', () => {
  assert.strictEqual(isLiveIopvSource('eastmoney'), true);
  assert.strictEqual(isLiveIopvSource('tencent'), true);
  assert.strictEqual(isLiveIopvSource('nav_fallback'), false);
  assert.strictEqual(isLiveIopvSource('none'), false);
  assert.strictEqual(isLiveIopvSource(null), false);
  assert.strictEqual(isLiveIopvSource(''), false);
});

test('腾讯兜底 IOPV 恢复四维判定首维数值与 summary', () => {
  const text = [
    mkLine(mkFields()),
    mkLine(mkFields({ 2: '513300', 3: '2.765', 77: '18.84', 78: '2.3267' })),
    mkLine(mkFields({ 2: '159509', 3: '2.873', 77: '40.56', 78: '2.0439' })),
  ].join('\n');
  const quotes = parseTencentQuoteText(text);
  const meta = {
    513100: { sgState: 'paused', volRatio: 1.2, turnoverYi: 5.32 },
    513300: { sgState: 'secondary_only', volRatio: 1.1, turnoverYi: 3.66 },
    159509: { sgState: 'secondary_only', volRatio: 1.3, turnoverYi: 7.1 },
  };
  const etfs = Array.from(quotes.values()).map((q) => ({
    code: q.code,
    premiumPct: Math.round(q.premiumPct * 100) / 100,
    iopv: q.iopv,
    iopvSource: 'tencent',
    ...meta[q.code],
    chg20dPct: 1,
  }));
  const v = buildEtfVerdict(etfs, 2);
  assert.strictEqual(v.dims[0].name, '场内溢价风险');
  assert.ok(v.dims[0].value.startsWith('均值 '), v.dims[0].value);
  assert.ok(!v.dims[0].conclusion.includes('不可用'), v.dims[0].conclusion);
  assert.ok(!v.dims[0].detail.includes('IOPV 缺失'), v.dims[0].detail);
  assert.ok(v.summary.includes('场内平均溢价率'), v.summary);
  assert.ok(!v.summary.includes('0/'), v.summary);
});

console.log(`\nETF Tencent IOPV tests: ${passed}/${passed + failures.length} passed`);
if (failures.length) {
  console.error(failures.map((f) => `${f.name}: ${f.error.stack}`).join('\n'));
  process.exit(1);
}
