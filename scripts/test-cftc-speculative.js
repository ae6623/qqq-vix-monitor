'use strict';

/**
 * 资金流与仓位 · CFTC 全球资产投机资金持仓离线单测
 * 运行：node scripts/test-cftc-speculative.js
 */

const assert = require('node:assert/strict');
const cs = require('../lib/cftc-speculative');

const results = [];
async function test(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 6).join('\n      ') : e}`);
  }
}

const END = '2026-12-21';
const NOW = Date.parse('2026-12-25T00:00:00Z');

function weeklyDates(count, end = END) {
  const endMs = Date.parse(`${end}T00:00:00Z`);
  const out = [];
  for (let i = 0; i < count; i++) {
    const ms = endMs - (count - 1 - i) * 7 * 24 * 60 * 60 * 1000;
    out.push(new Date(ms).toISOString().slice(0, 10));
  }
  return out;
}

function rawRow(code, d, lfLong, lfShort, oi) {
  return { code, d, lfLong, lfShort, oi };
}

function assetRows(count, spec) {
  const dates = weeklyDates(count);
  return dates.map((d, i) => {
    const v = spec(i, d);
    return { d, long: v.long, short: v.short, oi: v.oi };
  });
}

function rawRowsForCode(code, count, spec) {
  return assetRows(count, spec).map((r) => rawRow(code, r.d, r.long, r.short, r.oi));
}

function byYear(rows, year) {
  return rows.filter((r) => r.d.slice(0, 4) === String(year));
}

function ndxAsset() {
  return cs.ASSETS.find((a) => a.id === 'ndx');
}
function spxAsset() {
  return cs.ASSETS.find((a) => a.id === 'spx');
}
function btcAsset() {
  return cs.ASSETS.find((a) => a.id === 'btc');
}
function ustAsset() {
  return cs.ASSETS.find((a) => a.id === 'ust10y');
}

(async () => {
  await test('pct5y 按近 5 年样本计算分位（四舍五入 1 位）', () => {
    assert.equal(cs.pct5y(3, [1, 2, 3, 4, 5]), 60);
    assert.equal(cs.pct5y(0, [1, 2, 3, 4, 5]), 0);
    assert.equal(cs.pct5y(10, [1, 2, 3, 4, 5]), 100);
    assert.equal(cs.pct5y(-1, []), null);
    assert.equal(cs.pct5y(null, [1, 2]), null);
    assert.equal(cs.pct5y(2, [1, 2, 2, 4]), 75);
  });

  await test('纳斯达克100 示例数值闭合：Δ净 = Δ多 − Δ空、OI 下降 22.55%、股指屏蔽 5 年分位', () => {
    const rows = assetRows(260, (i) => {
      if (i === 258) return { long: 55003, short: 47001, oi: 347808 };
      if (i === 259) return { long: 48238, short: 62015, oi: 269390 };
      return { long: 50000, short: 50000, oi: 300000 };
    });
    const { item, curDate, prevDate } = cs.computeAsset(ndxAsset(), '20974+', rows);
    assert.equal(curDate, END);
    assert.equal(prevDate, '2026-12-14');
    assert.equal(item.id, 'ndx');
    assert.equal(item.contractCode, '20974+');
    assert.equal(item.long, 48238);
    assert.equal(item.short, 62015);
    assert.equal(item.net, -13777);
    assert.equal(item.dLong, -6765);
    assert.equal(item.dShort, 15014);
    assert.equal(item.dNet, -21779);
    assert.equal(item.dNet, item.dLong - item.dShort);
    assert.equal(item.net, item.long - item.short);
    assert.equal(item.verdict, '多头减仓、空头增仓；净多转净空');
    assert.equal(item.subNote, '未平仓量下降22.55%');
    assert.equal(item.hasFiveYearPct, false);
    assert.deepEqual(item.pct5y, { long: null, short: null, net: null });
    assert.equal(item.hist52.length, 52);
    assert.equal(item.hist52[51].d, END);
    assert.equal(item.hist52[51].net, -13777);
    assert.ok(item.hist52.every((p) => p.net === p.long - p.short));
  });

  await test('BTC 5 年分位与极值排名：净头寸第 1 高文案', () => {
    const rows = assetRows(260, (i) => {
      const net = 1 + i;
      return { long: 1000 + net, short: 1000, oi: 50000 };
    });
    const { item } = cs.computeAsset(btcAsset(), '133741', rows);
    assert.equal(item.hasFiveYearPct, true);
    assert.equal(item.net, 260);
    assert.equal(item.subNote, '净头寸近5年第1高');
    assert.equal(item.pct5y.net, 100);
    assert.equal(item.pct5y.long, 100);
    assert.equal(item.pct5y.short, 100);
    assert.equal(item.dNet, item.dLong - item.dShort);
    assert.equal(item.hist52.length, 52);
  });

  await test('BTC 极值排名：净头寸第 1 低与 OI 阈值 / 上期净头寸回退', () => {
    const lowRows = assetRows(260, (i) => {
      if (i === 258) return { long: 1000, short: 0, oi: 1000 };
      if (i === 259) return { long: 100, short: 5100, oi: 1000 };
      return { long: 1000 + (i - 130), short: 1000, oi: 1000 };
    });
    const low = cs.computeAsset(btcAsset(), '133741', lowRows).item;
    assert.equal(low.net, -5000);
    assert.equal(low.subNote, '净头寸近5年第1低');
    assert.ok(low.pct5y.net >= 0 && low.pct5y.net <= 100);

    const midRows = assetRows(260, (i) => {
      let net;
      if (i === 258) net = 129;
      else if (i === 259) net = 5;
      else net = i - 129;
      const long = net >= 0 ? 100 + net : 100;
      const short = net >= 0 ? 100 : 100 - net;
      const oi = i === 258 ? 1000 : i === 259 ? 1200 : 1000;
      return { long, short, oi };
    });
    const mid = cs.computeAsset(btcAsset(), '133741', midRows).item;
    assert.equal(mid.net, 5);
    assert.equal(mid.subNote, '未平仓量上升20.00%');
    assert.ok(mid.pct5y.net > 0 && mid.pct5y.net < 100);

    const smallOiRows = assetRows(260, (i) => {
      let net;
      if (i === 258) net = 129;
      else if (i === 259) net = 5;
      else net = i - 129;
      const long = net >= 0 ? 100 + net : 100;
      const short = net >= 0 ? 100 : 100 - net;
      const oi = i === 258 ? 1000 : i === 259 ? 1050 : 1000;
      return { long, short, oi };
    });
    const small = cs.computeAsset(btcAsset(), '133741', smallOiRows).item;
    assert.equal(small.subNote, '上期净头寸 +129 手');
  });

  await test('10 年期美债 5 年分位独立计算并与净头寸一致', () => {
    const rows = assetRows(260, (i) => {
      const net = (i % 20) - 10;
      return { long: 200 + net, short: 200, oi: 10000 + i };
    });
    const { item } = cs.computeAsset(ustAsset(), '043602', rows);
    assert.equal(item.id, 'ust10y');
    assert.equal(item.hasFiveYearPct, true);
    assert.equal(item.net, 259 % 20 - 10);
    assert.equal(item.pct5y.net, cs.pct5y(item.net, rows.slice(-260).map((r) => r.long - r.short)));
    assert.equal(item.dNet, item.dLong - item.dShort);
  });

  await test('computeAsset 样本不足时抛错', () => {
    assert.throws(() => cs.computeAsset(ndxAsset(), '20974+', []), /周度样本不足/);
    assert.throws(() => cs.computeAsset(ndxAsset(), '20974+', [{ d: END, long: 1, short: 1, oi: 1 }]), /周度样本不足/);
  });

  await test('collect：四标的输出、Socrata 仅兜底、ZIP 优先且数值闭合', async () => {
    const ndxZip = rawRowsForCode('20974+', 255, (i) => {
      if (i === 253) return { long: 55003, short: 47001, oi: 347808 };
      if (i === 254) return { long: 48238, short: 62015, oi: 269390 };
      return { long: 50000, short: 50000, oi: 300000 };
    });
    const spxZip = rawRowsForCode('13874+', 255, (i) => ({ long: 100000 + i, short: 80000, oi: 500000 }));
    const zipRows = [...ndxZip, ...spxZip];
    const socrataRows = {
      133741: rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i * 3, short: 9000, oi: 20000 })),
      '043602': rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000 - i, oi: 90000 })),
    };
    const calls = [];
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year) => byYear(zipRows, year),
      fetchSocrataFn: async (code, limit) => {
        calls.push({ code, limit });
        return socrataRows[code] || [];
      },
    });
    assert.deepEqual(snap.items.map((it) => it.id), ['ndx', 'spx', 'btc', 'ust10y']);
    assert.equal(snap.asOf, END);
    assert.equal(snap.prevDate, '2026-12-14');
    assert.equal(snap.scope, 'Leveraged Funds · TFF Futures Only');
    assert.equal(snap.stale, false);
    assert.equal(snap.errors, undefined);
    assert.deepEqual(calls.map((c) => c.code).sort(), ['043602', '133741']);
    assert.ok(calls.every((c) => c.limit === 260));
    const ndx = snap.items.find((it) => it.id === 'ndx');
    assert.equal(ndx.contractCode, '20974+');
    assert.equal(ndx.dNet, -21779);
    assert.equal(ndx.subNote, '未平仓量下降22.55%');
    assert.deepEqual(ndx.pct5y, { long: null, short: null, net: null });
    assert.equal(ndx.hasFiveYearPct, false);
    const spx = snap.items.find((it) => it.id === 'spx');
    assert.equal(spx.contractCode, '13874+');
    assert.equal(spx.hasFiveYearPct, false);
    const btc = snap.items.find((it) => it.id === 'btc');
    assert.equal(btc.contractCode, '133741');
    assert.equal(btc.hasFiveYearPct, true);
    assert.ok(btc.pct5y.net != null);
    assert.equal(btc.hist52.length, 52);
    const ust = snap.items.find((it) => it.id === 'ust10y');
    assert.equal(ust.contractCode, '043602');
    assert.ok(ust.pct5y.long != null && ust.pct5y.short != null && ust.pct5y.net != null);
    for (const it of snap.items) {
      assert.equal(it.net, it.long - it.short);
      assert.equal(it.dNet, it.dLong - it.dShort);
      assert.equal(it.dNet, it.net - (it.net - it.dNet));
      assert.equal(it.hist52.length, 52);
    }
  });

  await test('collect：年度行数不足时 Socrata 补足且同日期以 ZIP 优先', async () => {
    const ndxZip = rawRowsForCode('20974+', 255, (i) => ({ long: 50000 + i, short: 40000, oi: 100000 }));
    const spxZip = rawRowsForCode('13874+', 255, (i) => ({ long: 60000 + i, short: 50000, oi: 120000 }));
    const btcRows = rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i, short: 9000, oi: 20000 }));
    const btcZip = btcRows.slice(-10).map((r, idx) => (
      idx === 9 ? { ...r, lfLong: 1111, lfShort: 2222, oi: 3333 } : r
    ));
    const zipRows = [...ndxZip, ...spxZip, ...btcZip];
    const socrataBtc = btcRows.map((r, idx) => (
      idx === 254 ? { ...r, lfLong: 9999, lfShort: 8888, oi: 7777 } : r
    ));
    const socrataUst = rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000, oi: 90000 }));
    const calls = [];
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year) => byYear(zipRows, year),
      fetchSocrataFn: async (code) => {
        calls.push(code);
        if (code === '133741') return socrataBtc;
        if (code === '043602') return socrataUst;
        return [];
      },
    });
    assert.ok(calls.includes('133741'));
    const btc = snap.items.find((it) => it.id === 'btc');
    assert.equal(btc.long, 1111);
    assert.equal(btc.short, 2222);
    assert.equal(btc.net, -1111);
    assert.equal(btc.hist52.length, 52);
    assert.equal(btc.hist52[51].long, 1111);
    const ust = snap.items.find((it) => it.id === 'ust10y');
    assert.equal(ust.hist52.length, 52);
  });

  await test('collect：单年 ZIP 失败沿用其余年份/Socrata 兜底并标 stale:true', async () => {
    const zipRows = [
      ...rawRowsForCode('20974+', 255, (i) => ({ long: 50000 + i, short: 40000, oi: 100000 })),
      ...rawRowsForCode('13874+', 255, (i) => ({ long: 60000 + i, short: 50000, oi: 120000 })),
    ];
    const socrataBtc = rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i, short: 9000, oi: 20000 }));
    const socrataUst = rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000, oi: 90000 }));
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year) => {
        if (year === 2026) throw new Error('HTTP 503');
        return byYear(zipRows, year);
      },
      fetchSocrataFn: async (code) => (code === '133741' ? socrataBtc : code === '043602' ? socrataUst : []),
    });
    assert.equal(snap.stale, true);
    assert.equal(snap.items.length, 4);
    assert.ok(Array.isArray(snap.errors) && snap.errors.some((e) => /2026 年 ZIP/.test(e)));
    assert.ok(snap.errors.some((e) => /HTTP 503/.test(e)));
    const ndx = snap.items.find((it) => it.id === 'ndx');
    assert.ok(ndx.hist52.length >= 40);
  });

  await test('collect：全部年份与 Socrata 失败时抛错；staleWithPrev / emptySnapshot 绝不返回无 stale 空结构', async () => {
    let caught = null;
    try {
      await cs.collect({
        now: NOW,
        persist: false,
        fetchYearFn: async () => { throw new Error('zip down'); },
        fetchSocrataFn: async () => { throw new Error('socrata 403'); },
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught, '全部上游失败应抛错');
    assert.ok(Array.isArray(caught.errors) && caught.errors.length >= 5);
    assert.ok(caught.errors.some((e) => /ZIP/.test(e)));
    assert.ok(caught.errors.some((e) => /Socrata/.test(e)));

    const prev = {
      asOf: '2026-12-14',
      prevDate: '2026-12-07',
      scope: cs.SCOPE,
      stale: false,
      updatedAt: '2026-12-18T00:00:00.000Z',
      items: [{ id: 'ndx', name: '纳斯达克100', net: -13777 }],
    };
    const kept = cs.staleWithPrev(prev, new Error('upstream boom'));
    assert.equal(kept.stale, true);
    assert.equal(kept.items.length, 1);
    assert.equal(kept.items[0].net, -13777);
    assert.ok(kept.errors.some((e) => /沿用上次缓存/.test(e)));

    const empty = cs.emptySnapshot(new Error('upstream boom'));
    assert.equal(empty.stale, true);
    assert.deepEqual(empty.items, []);
    assert.equal(empty.scope, cs.SCOPE);
    assert.ok(empty.errors[0].includes('CFTC 投机持仓'));

    const emptyFromPrev = cs.staleWithPrev(null, new Error('upstream boom'));
    assert.equal(emptyFromPrev.stale, true);
    assert.deepEqual(emptyFromPrev.items, []);
    assert.ok(emptyFromPrev.errors.length >= 1);
  });

  await test('模块导出与契约常量完整（TTL/历史 TTL/资产顺序）', () => {
    assert.equal(cs.TTL_MS, 6 * 60 * 60 * 1000);
    assert.equal(cs.HISTORY_TTL_MS, 30 * 24 * 60 * 60 * 1000);
    assert.equal(cs.KV_KEY, 'cftc-speculative-v1');
    assert.equal(cs.SCOPE, 'Leveraged Funds · TFF Futures Only');
    assert.deepEqual(cs.ASSETS.map((a) => a.id), ['ndx', 'spx', 'btc', 'ust10y']);
    assert.deepEqual(cs.ASSETS.find((a) => a.id === 'ndx').codes, ['20974+', '209742']);
    assert.deepEqual(cs.ASSETS.find((a) => a.id === 'spx').codes, ['13874+', '13874A']);
    assert.deepEqual(cs.ASSETS.find((a) => a.id === 'btc').codes, ['133741']);
    assert.deepEqual(cs.ASSETS.find((a) => a.id === 'ust10y').codes, ['043602']);
    assert.equal(typeof cs.getCftcSpeculative, 'function');
    assert.equal(typeof cs.warmupCftcSpeculative, 'function');
    assert.equal(cs.fmtSigned(-13777), '-13,777');
    assert.equal(cs.fmtSigned(1200), '+1,200');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
