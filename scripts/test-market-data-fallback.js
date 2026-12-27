'use strict';

/**
 * 多源行情底座与波动率降级离线单测：
 * 覆盖字段归一、CBOE 5/2 列 CSV、拆股前复权修正、口径一致性校验、spark 降级快照构建。
 * 运行：node scripts/test-market-data-fallback.js
 */

const assert = require('node:assert/strict');
const mh = require('../lib/data/market-hub');
const volCore = require('../lib/vol-core');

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

function makeRows(closes, { start = '2026-11-01', step = 1, high = null, low = null } = {}) {
  const [y, m, d] = start.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return closes.map((close, i) => {
    const day = new Date(dt.getTime() + i * step * 86400000).toISOString().slice(0, 10);
    return {
      date: day,
      open: close,
      high: high == null ? close : high,
      low: low == null ? close : low,
      close,
      volume: 1000 + i,
    };
  });
}

(async () => {
  await test('normalizeRows 兼容历史 {d,v}、腾讯 {t,o,h,l,c,v} 与标准 OHLCV', () => {
    const rows = mh.normalizeRows([
      { d: '2026-12-22', v: 100 },
      { t: '2026-12-20', o: 90, h: 93, l: 89, c: 92, v: 1234 },
      { date: '2026-12-21', open: 92, high: 96, low: 91, close: 95, volume: 888 },
      { date: 'bad-date', close: 10 },
      { date: '2026-12-23', close: -1 },
    ]);
    assert.deepEqual(rows.map((r) => r.date), ['2026-12-20', '2026-12-21', '2026-12-22']);
    assert.equal(rows[0].close, 92);
    assert.equal(rows[0].volume, 1234, '腾讯 v 应作为成交量而非收盘价');
    assert.equal(rows[1].close, 95);
    assert.equal(rows[1].volume, 888);
    assert.equal(rows[2].close, 100);
  });

  await test('新浪 JSONP 与期货行解析正确（HG 美分/磅 → 美元/磅）', () => {
    const arr = mh.parseJsonpArray('/*<script>*/\nvar t=([{"date":"2026-12-23","open":"551.2","high":"552.0","low":"548.0","close":"551.0","volume":"10"}]);');
    const rows = mh.parseSinaFuturesRows(arr, { scale: 0.01 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].date, '2026-12-23');
    assert.ok(Math.abs(rows[0].close - 5.51) < 1e-9);
    assert.ok(Math.abs(rows[0].high - 5.52) < 1e-9);
    assert.ok(Math.abs(rows[0].low - 5.48) < 1e-9);
    assert.equal(mh.SINA_FUTURES_MAP['HG=F'].scale, 0.01);
    assert.equal(mh.SINA_FUTURES_MAP['NG=F'], undefined, '口径不一致的 NG 不应接入新浪源');
    assert.equal(mh.SINA_FUTURES_MAP['PL=F'].code, 'XPT', 'PL 使用新浪仍在更新的 XPT 历史序列');
    assert.equal(mh.SINA_FUTURES_MAP['PA=F'].code, 'XPD', 'PA 使用新浪仍在更新的 XPD 历史序列');
    assert.equal(mh.TENCENT_FUTURES_MAP['PL=F'].code, 'hf_XPT');
    assert.equal(mh.TENCENT_FUTURES_MAP['PA=F'].code, 'hf_XPD');
  });

  await test('腾讯期货 hf_XPT 行情解析：北京时间转美盘交易日、OHLC 与合并覆盖', () => {
    const quote = mh.parseTencentFuturesQuote('v_hf_XPT="1383.89,3.05,1382.50,1385.00,1398.00,1337.90,02:43:50,1342.90,1349.40,0,2,2,2026-12-25,纽约铂金";');
    assert.equal(quote.date, '2026-12-24', '北京时间周五凌晨应归属美盘周四交易日');
    assert.equal(quote.open, 1349.4);
    assert.equal(quote.high, 1398);
    assert.equal(quote.low, 1337.9);
    assert.equal(quote.close, 1383.89);
    assert.equal(mh.beijingDateTimeToNyDate('2026-07-16', '02:30:00'), '2026-07-15', '夏令时同样换算');
    assert.equal(mh.beijingDateTimeToNyDate('2026-07-15', '22:00:00'), '2026-07-15');

    const hist = [
      { date: '2026-12-23', open: 1318.2, high: 1350.4, low: 1297, close: 1349.9 },
      { date: '2026-12-24', open: 1349.4, high: 1398, low: 1337.9, close: 1382.5 },
    ];
    const merged = mh.mergeDailyRows(hist, quote);
    assert.equal(merged.length, 2, '同日腾讯实时 bar 应覆盖历史 bar 而非重复追加');
    assert.equal(merged[1].date, '2026-12-24');
    assert.equal(merged[1].close, 1383.89);
    const limited = mh.mergeDailyRows(hist, quote, 1);
    assert.equal(limited.length, 1);
    assert.equal(limited[0].close, 1383.89);

    const planPl = mh.providerPlan('PL=F');
    assert.equal(planPl[0].key, 'tencent_futures', 'PL 首选腾讯期货，避免再触发 Yahoo 告警');
    assert.equal(planPl[1].key, 'sina_futures');
    assert.equal(planPl[planPl.length - 1].key, 'yahoo');
    assert.equal(mh.providerPlan('PA=F')[0].key, 'tencent_futures');

    const ref = makeRows([1300, 1320, 1340, 1360, 1380], { start: '2026-12-18' });
    const bad = makeRows([900, 910, 920, 930, 940], { start: '2026-12-18' });
    assert.ok(mh.validateConsistency('PL=F', bad, ref)?.includes('口径偏差'), 'PL 映射同样执行口径一致性校验');
  });

  await test('CBOE 5 列与 2 列（DATE,VVIX）CSV 解析及日期转换', () => {
    const c5 = [
      'DATE,OPEN,HIGH,LOW,CLOSE',
      '12/23/2026,15.50,16.00,15.20,15.68',
      '12/24/2026,15.68,15.69,14.69,14.82',
    ].join('\r\n');
    const r5 = mh.parseCboeCsv(c5);
    assert.equal(r5.length, 2);
    assert.equal(r5[1].date, '2026-12-24');
    assert.equal(r5[1].close, 14.82);
    assert.equal(r5[1].high, 15.69);
    assert.equal(r5[1].low, 14.69);

    const c2 = ['DATE,VVIX', '03/06/2006,71.73', '12/24/2026,79.12'].join('\n');
    const r2 = mh.parseCboeCsv(c2);
    assert.equal(r2.length, 2);
    assert.equal(r2[1].date, '2026-12-24');
    assert.equal(r2[1].close, 79.12);
    assert.equal(r2[1].high, 79.12);
    assert.equal(r2[1].low, 79.12);
    assert.equal(mh.CBOE_MAP['^VVIX'], 'VVIX');
  });

  await test('腾讯外汇数组 [date,open,close,high,low,vol] 解析顺序正确', () => {
    const rows = mh.parseTencentFxRows([
      ['2026-12-23', '161.40', '161.65', '161.80', '161.10', '0'],
      ['2026-12-24', '161.65', '161.89', '162.10', '161.50', '0'],
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[1].close, 161.89);
    assert.equal(rows[1].open, 161.65);
    assert.equal(rows[1].high, 162.10);
    assert.equal(rows[1].low, 161.50);
  });

  await test('口径一致性校验：偏差 >20% 拒绝，HG 偏差 <20% 通过', () => {
    const ref = makeRows([2.9, 3.0, 3.05, 3.1, 3.125], { start: '2026-12-18' });
    const bad = makeRows([2.2, 2.25, 2.3, 2.35, 2.339], { start: '2026-12-18' });
    const msg = mh.validateConsistency('GC=F', bad, ref);
    assert.ok(msg && msg.includes('口径偏差'), `应拒绝偏差，实际: ${msg}`);
    const good = makeRows([5.4, 5.45, 5.48, 5.5, 5.51], { start: '2026-12-18' });
    const refHg = makeRows([5.4, 5.45, 5.48, 5.5, 5.514], { start: '2026-12-18' });
    assert.equal(mh.validateConsistency('HG=F', good, refHg), null);
    assert.equal(mh.validateConsistency('QQQ', bad, ref), null, '非映射标的跳过外汇/期货口径校验');
  });

  await test('拆股前复权修正：SOXX 3:1 折算历史价，NVDA 10:1 与反向合股', () => {
    const raw = [
      { date: '2026-10-30', open: 479.38, high: 483.39, low: 460.1, close: 471.51, volume: 1 },
      { date: '2026-11-02', open: 476.58, high: 479.92, low: 452.1, close: 453.65, volume: 1 },
      { date: '2026-11-04', open: 458.28, high: 469.22, low: 441.68, close: 450.41, volume: 1 },
      { date: '2026-11-05', open: 143.08, high: 143.73, low: 130.75, close: 131.9, volume: 1 },
    ];
    assert.equal(mh.detectSplitFactor(raw[2], raw[3]), 3);
    const adj = mh.adjustSplits(raw);
    assert.ok(Math.abs(adj[2].close - 150.1367) < 0.01);
    assert.ok(Math.abs(adj[2].open - 152.76) < 0.01);
    assert.equal(adj[3].close, 131.9, '拆股日及之后价格不变');

    const nvda = mh.adjustSplits([
      { date: '2024-06-07', open: 1200, high: 1210, low: 1190, close: 1208.88, volume: 1 },
      { date: '2024-06-10', open: 120.37, high: 122, low: 119, close: 121.79, volume: 1 },
    ]);
    assert.ok(Math.abs(nvda[0].close - 120.888) < 0.01);

    const reverse = mh.adjustSplits([
      { date: '2026-01-02', open: 10, high: 11, low: 9, close: 10, volume: 1 },
      { date: '2026-01-05', open: 50, high: 51, low: 49, close: 50, volume: 1 },
    ]);
    assert.ok(Math.abs(reverse[0].close - 50) < 0.01, '1:5 合股前历史价应 ×5');
  });

  await test('Yahoo spark 降级载荷可构建完整波动率快照与风控判定', () => {
    const vix = makeRows([16, 15.8, 15.68, 15.2, 14.82], { start: '2026-12-18', high: 15.69, low: 14.69 });
    vix[4].high = 15.69;
    vix[4].low = 14.69;
    const spotRows = {
      '^VIX': vix,
      '^VVIX': makeRows([80, 79.5, 79.3, 79.2, 79.12], { start: '2026-12-18' }),
      '^VXN': makeRows([22, 21.5, 21, 20.5, 20.14], { start: '2026-12-18' }),
      '^VIX9D': makeRows([13, 12.5, 12.2, 12, 11.71], { start: '2026-12-18' }),
      '^VIX3M': makeRows([20, 19.6, 19.2, 18.9, 18.71], { start: '2026-12-18' }),
      '^VIX6M': makeRows([22, 21.8, 21.6, 21.3, 21.14], { start: '2026-12-18' }),
    };
    const equityRows = {
      QQQ: makeRows([670, 675, 677.26, 678.54, 680.84], { start: '2026-12-18', high: 683.49, low: 678.54 }),
      SPY: makeRows([730, 734.44, 734.44, 738, 740.23], { start: '2026-12-18' }),
    };
    equityRows.QQQ[4].high = 683.49;
    equityRows.QQQ[4].low = 678.54;
    const raw = volCore.buildFallbackRaw({ spots: spotRows, equities: equityRows });
    assert.equal(raw.spark.result.length, 8);
    assert.equal(raw.spark.result[0].symbol, '^VIX');
    assert.equal(raw.spark.result[0].response[0].meta.previousClose, 15.2);
    assert.equal(raw.spark.result[0].response[0].meta.regularMarketPrice, 14.82);

    const snap = volCore.buildSnapshot(raw);
    assert.equal(snap.spot['^VIX'].price, 14.82);
    assert.equal(snap.spot['^VIX'].prevClose, 15.2);
    assert.equal(snap.spot['^VVIX'].price, 79.12);
    assert.equal(snap.spot['^VIX3M'].price, 18.71);
    assert.equal(snap.equity.QQQ.price, 680.84);
    assert.equal(snap.equity.QQQ.changePct, 0.34);
    assert.equal(snap.term.state, 'contango');
    assert.ok(snap.verdict && snap.verdict.answer && snap.verdict.indicators.length >= 4);
    assert.ok(snap.verdict.indicators.some((x) => x.key === 'volSpread' && x.vrpBasis.includes('VXN')));
  });

  await test('rowsToSparkRow 空序列返回 null、meta 回落最近收盘', () => {
    assert.equal(volCore.rowsToSparkRow('^VIX', []), null);
    const row = volCore.rowsToSparkRow('QQQ', makeRows([100, 101], { start: '2026-12-23' }));
    assert.equal(row.response[0].meta.previousClose, 100);
    assert.equal(row.response[0].meta.regularMarketPrice, 101);
    assert.equal(row.response[0].indicators.quote[0].close.length, 2);
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n[test-market-data-fallback] ${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exitCode = 1;
})();
