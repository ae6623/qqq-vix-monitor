'use strict';

/**
 * 资金流与仓位 · CFTC 全球资产投机资金持仓离线单测
 * 运行：node scripts/test-cftc-speculative.js
 */

const assert = require('node:assert/strict');
const cs = require('../lib/cftc-speculative');
const cftc = require('../lib/cftc');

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
const PREV = '2026-12-14';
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

function rawRowC(code, d, long, short, oi) {
  return { code, d, long, short, oi };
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

function rawRowsForCodeC(code, count, spec) {
  return assetRows(count, spec).map((r) => rawRowC(code, r.d, r.long, r.short, r.oi));
}

function byYear(rows, year) {
  return rows.filter((r) => r.d.slice(0, 4) === String(year));
}

function assetById(id) {
  return cs.CFTC_ASSETS.find((a) => a.id === id);
}

function netRows(spec, count = 260) {
  return assetRows(count, (i) => {
    const net = spec(i);
    return {
      long: net >= 0 ? 1000 + net : 1000,
      short: net >= 0 ? 1000 : 1000 - net,
      oi: 10000,
    };
  });
}

function commodityZipRows(count = 255) {
  return [
    ...rawRowsForCodeC('067651', count, (i) => ({ long: 150000 + i, short: 140000, oi: 1800000 })),
    ...rawRowsForCodeC('023651', count, (i) => ({ long: 200000, short: 160000 + i, oi: 1500000 })),
    ...rawRowsForCodeC('075651', count, (i) => ({ long: 3500, short: 15000 - i, oi: 20000 })),
    ...rawRowsForCodeC('002602', count, (i) => ({ long: 390000 + i, short: 98000, oi: 1800000 })),
  ];
}

function financialZipRows(count = 255) {
  return [
    ...rawRowsForCode('20974+', count, (i) => ({ long: 50000 + i, short: 45000, oi: 300000 })),
    ...rawRowsForCode('13874+', count, (i) => ({ long: 100000 + i, short: 80000, oi: 500000 })),
    ...rawRowsForCode('133741', count, (i) => ({ long: 4000 + i, short: 9000, oi: 20000 })),
    ...rawRowsForCode('043602', count, (i) => ({ long: 30000, short: 60000, oi: 90000 })),
  ];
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

  await test('parseFuturesTxt 解析 Disaggregated M_Money 字段，parseFinFutTxt 保持 TFF 兼容', () => {
    const disaggCsv = [
      'Report_Date_as_YYYY-MM-DD,CFTC_Contract_Market_Code,Open_Interest_All,M_Money_Positions_Long_All,M_Money_Positions_Short_All',
      '2026-12-21,067651,"1,826,935","150,200","140,520"',
      '2026-12-14,023651,1000,400,600',
      'bad-row,XXXX,1,2,3',
    ].join('\n');
    const rows = cftc.parseFuturesTxt(disaggCsv, 'disagg');
    assert.equal(rows.length, 2);
    assert.deepEqual(rows[0], {
      code: '067651',
      d: '2026-12-21',
      long: 150200,
      short: 140520,
      amLong: 0,
      amShort: 0,
      oi: 1826935,
    });
    assert.equal(rows[1].long, 400);
    assert.equal(rows[1].short, 600);
    assert.equal(rows[1].oi, 1000);

    const tffCsv = [
      'Report_Date_as_YYYY-MM-DD,CFTC_Contract_Market_Code,Open_Interest_All,Asset_Mgr_Positions_Long_All,Asset_Mgr_Positions_Short_All,Lev_Money_Positions_Long_All,Lev_Money_Positions_Short_All',
      '2026-12-21,20974+,347808,55000,47000,48238,62015',
    ].join('\n');
    const tff = cftc.parseFinFutTxt(tffCsv);
    assert.deepEqual(tff[0], {
      code: '20974+',
      d: '2026-12-21',
      amLong: 55000,
      amShort: 47000,
      lfLong: 48238,
      lfShort: 62015,
      oi: 347808,
    });
    assert.throws(() => cftc.parseFuturesTxt('foo,bar\n1,2', 'disagg'), /缺少关键列/);
  });

  await test('纳斯达克100 示例数值闭合：Δ净 = Δ多 − Δ空、OI 下降 22.55%、股指屏蔽 5 年分位', () => {
    const rows = assetRows(260, (i) => {
      if (i === 258) return { long: 55003, short: 47001, oi: 347808 };
      if (i === 259) return { long: 48238, short: 62015, oi: 269390 };
      return { long: 50000, short: 50000, oi: 300000 };
    });
    const { item, curDate, prevDate } = cs.computeAsset(assetById('ndx'), '20974+', rows);
    assert.equal(curDate, END);
    assert.equal(prevDate, PREV);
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
    const { item } = cs.computeAsset(assetById('btc'), '133741', rows);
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
    const low = cs.computeAsset(assetById('btc'), '133741', lowRows).item;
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
    const mid = cs.computeAsset(assetById('btc'), '133741', midRows).item;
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
    const small = cs.computeAsset(assetById('btc'), '133741', smallOiRows).item;
    assert.equal(small.subNote, '上期净头寸 +129 手');
  });

  await test('10 年期美债 5 年分位独立计算并与净头寸一致', () => {
    const rows = assetRows(260, (i) => {
      const net = (i % 20) - 10;
      return { long: 200 + net, short: 200, oi: 10000 + i };
    });
    const { item } = cs.computeAsset(assetById('ust10y'), '043602', rows);
    assert.equal(item.id, 'ust10y');
    assert.equal(item.hasFiveYearPct, true);
    assert.equal(item.net, 259 % 20 - 10);
    assert.equal(item.pct5y.net, cs.pct5y(item.net, rows.slice(-260).map((r) => r.long - r.short)));
    assert.equal(item.dNet, item.dLong - item.dShort);
  });

  await test('4 个大宗商品 5 年分位、恒等式与极值排名', () => {
    const wtiRows = netRows((i) => 1 + i);
    const wti = cs.computeAsset(assetById('wti'), '067651', wtiRows).item;
    assert.equal(wti.id, 'wti');
    assert.equal(wti.contractCode, '067651');
    assert.equal(wti.hasFiveYearPct, true);
    assert.equal(wti.pct5y.net, 100);
    assert.equal(wti.subNote, '净头寸近5年第1高');
    assert.equal(wti.dNet, wti.dLong - wti.dShort);

    const natRows = netRows((i) => 260 - i);
    const nat = cs.computeAsset(assetById('natgas'), '023651', natRows).item;
    assert.equal(nat.id, 'natgas');
    assert.equal(nat.hasFiveYearPct, true);
    assert.equal(nat.pct5y.net, 0.4);
    assert.equal(nat.subNote, '净头寸近5年第1低');
    assert.equal(nat.dNet, nat.dLong - nat.dShort);

    const pallRows = assetRows(260, (i) => {
      const net = i === 259 ? 0 : i - 129;
      return {
        long: net >= 0 ? 1000 + net : 1000,
        short: net >= 0 ? 1000 : 1000 - net,
        oi: 10000,
      };
    });
    const pall = cs.computeAsset(assetById('palladium'), '075651', pallRows).item;
    assert.equal(pall.id, 'palladium');
    assert.equal(pall.hasFiveYearPct, true);
    assert.equal(pall.pct5y.net, cs.pct5y(0, pallRows.map((r) => r.long - r.short)));
    assert.ok(pall.pct5y.net > 40 && pall.pct5y.net < 60);
    assert.equal(pall.subNote, '上期净头寸 +129 手');
    assert.equal(pall.dNet, pall.dLong - pall.dShort);

    const cornRows = assetRows(260, (i) => {
      const net = i === 259 ? 50 : (i === 10 || i === 20 ? 100 : 0);
      return {
        long: net >= 0 ? 1000 + net : 1000,
        short: net >= 0 ? 1000 : 1000 - net,
        oi: 10000,
      };
    });
    const corn = cs.computeAsset(assetById('corn'), '002602', cornRows).item;
    assert.equal(corn.id, 'corn');
    assert.equal(corn.hasFiveYearPct, true);
    assert.equal(corn.pct5y.net, 99.2);
    assert.equal(corn.subNote, '净头寸近5年第3高');
    assert.equal(corn.dNet, corn.dLong - corn.dShort);

    for (const asset of [assetById('wti'), assetById('natgas'), assetById('palladium'), assetById('corn')]) {
      const rows = { wti: wtiRows, natgas: natRows, palladium: pallRows, corn: cornRows }[asset.id];
      const item = cs.computeAsset(asset, asset.codes[0], rows).item;
      assert.equal(item.net, item.long - item.short);
      assert.equal(item.dNet, item.dLong - item.dShort);
      assert.equal(item.pct5y.long, cs.pct5y(item.long, rows.slice(-260).map((r) => r.long)));
      assert.equal(item.pct5y.short, cs.pct5y(item.short, rows.slice(-260).map((r) => r.short)));
      assert.equal(item.pct5y.net, cs.pct5y(item.net, rows.slice(-260).map((r) => r.long - r.short)));
      assert.equal(item.hist52.length, 52);
      assert.ok(item.hist52.every((p) => p.net === p.long - p.short));
    }
  });

  await test('computeAsset 样本不足时抛错', () => {
    assert.throws(() => cs.computeAsset(assetById('ndx'), '20974+', []), /周度样本不足/);
    assert.throws(() => cs.computeAsset(assetById('ndx'), '20974+', [{ d: END, long: 1, short: 1, oi: 1 }]), /周度样本不足/);
  });

  await test('collect：两组 8 标的、Socrata 仅兜底、ZIP 优先且数值闭合', async () => {
    const ndxZip = rawRowsForCode('20974+', 255, (i) => {
      if (i === 253) return { long: 55003, short: 47001, oi: 347808 };
      if (i === 254) return { long: 48238, short: 62015, oi: 269390 };
      return { long: 50000, short: 50000, oi: 300000 };
    });
    const spxZip = rawRowsForCode('13874+', 255, (i) => ({ long: 100000 + i, short: 80000, oi: 500000 }));
    const tffZipRows = [...ndxZip, ...spxZip];
    const commZipRows = commodityZipRows();
    const socrataRows = {
      133741: rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i * 3, short: 9000, oi: 20000 })),
      '043602': rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000 - i, oi: 90000 })),
    };
    const socrataCalls = [];
    const zipCalls = new Set();
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year, reportType) => {
        zipCalls.add(reportType);
        return byYear(reportType === 'tff' ? tffZipRows : commZipRows, year);
      },
      fetchSocrataFn: async (code, limit, reportType) => {
        socrataCalls.push({ code, limit, reportType });
        return socrataRows[code] || [];
      },
    });
    assert.deepEqual([...zipCalls].sort(), ['disagg', 'tff']);
    assert.deepEqual(snap.groups.map((g) => g.id), ['financial', 'commodity']);
    assert.equal(snap.groups[0].label, '金融资产');
    assert.equal(snap.groups[1].label, '大宗商品');
    assert.equal(snap.groups[0].scopeNote, '口径：Leveraged Funds；股指跨 2023 口径调整不报五年分位；来源：U.S. CFTC · TFF Futures Only');
    assert.equal(snap.groups[1].scopeNote, '口径：WTI原油、天然气、钯金、玉米均采用 Managed Money；来源：U.S. CFTC · Disaggregated Futures Only');
    assert.deepEqual(snap.groups[0].items.map((it) => it.id), ['ndx', 'spx', 'btc', 'ust10y']);
    assert.deepEqual(snap.groups[1].items.map((it) => it.id), ['wti', 'natgas', 'palladium', 'corn']);
    assert.deepEqual(snap.items.map((it) => it.id), ['ndx', 'spx', 'btc', 'ust10y', 'wti', 'natgas', 'palladium', 'corn']);
    assert.equal(snap.asOf, END);
    assert.equal(snap.prevDate, PREV);
    assert.equal(snap.scope, cs.SCOPE);
    assert.equal(snap.stale, false);
    assert.equal(snap.errors, undefined);
    assert.deepEqual(socrataCalls.map((c) => c.code).sort(), ['043602', '133741']);
    assert.ok(socrataCalls.every((c) => c.limit === 260 && c.reportType === 'tff'));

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
    for (const id of ['wti', 'natgas', 'palladium', 'corn']) {
      const it = snap.items.find((x) => x.id === id);
      assert.equal(it.hasFiveYearPct, true);
      assert.ok(it.pct5y.long != null && it.pct5y.short != null && it.pct5y.net != null);
      assert.equal(it.subName, assetById(id).subName);
    }
    assert.equal(snap.items.find((it) => it.id === 'wti').contractCode, '067651');
    assert.equal(snap.items.find((it) => it.id === 'natgas').contractCode, '023651');
    assert.equal(snap.items.find((it) => it.id === 'palladium').contractCode, '075651');
    assert.equal(snap.items.find((it) => it.id === 'corn').contractCode, '002602');
    for (const it of snap.items) {
      assert.equal(it.net, it.long - it.short);
      assert.equal(it.dNet, it.dLong - it.dShort);
      assert.equal(it.hist52.length, 52);
    }
  });

  await test('collect：年度行数不足时 Socrata 补足且同日期以 ZIP 优先（含 Disaggregated 兜底）', async () => {
    const tffNdx = rawRowsForCode('20974+', 255, (i) => ({ long: 50000 + i, short: 40000, oi: 100000 }));
    const tffSpx = rawRowsForCode('13874+', 255, (i) => ({ long: 60000 + i, short: 50000, oi: 120000 }));
    const tffBtcRows = rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i, short: 9000, oi: 20000 }));
    const tffBtcZip = tffBtcRows.slice(-10).map((r, idx) => (
      idx === 9 ? { ...r, lfLong: 1111, lfShort: 2222, oi: 3333 } : r
    ));
    const tffUstRows = rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000, oi: 90000 }));
    const tffSocrataBtc = tffBtcRows.map((r, idx) => (
      idx === 254 ? { ...r, lfLong: 9999, lfShort: 8888, oi: 7777 } : r
    ));
    const tffZipRows = [...tffNdx, ...tffSpx, ...tffBtcZip];

    const wtiRows = rawRowsForCodeC('067651', 255, (i) => ({ long: 150000 + i, short: 140000, oi: 1800000 }));
    const wtiZip = wtiRows.slice(-10).map((r, idx) => (
      idx === 9 ? { ...r, long: 1111, short: 2222, oi: 3333 } : r
    ));
    const wtiSocrata = wtiRows.map((r, idx) => (
      idx === 254 ? { ...r, long: 9999, short: 8888, oi: 7777 } : r
    ));
    const commZipRows = [
      ...wtiZip,
      ...rawRowsForCodeC('023651', 255, (i) => ({ long: 200000, short: 160000 + i, oi: 1500000 })),
      ...rawRowsForCodeC('075651', 255, (i) => ({ long: 3500, short: 15000 - i, oi: 20000 })),
      ...rawRowsForCodeC('002602', 255, (i) => ({ long: 390000 + i, short: 98000, oi: 1800000 })),
    ];
    const calls = [];
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year, reportType) => byYear(reportType === 'tff' ? tffZipRows : commZipRows, year),
      fetchSocrataFn: async (code, limit, reportType) => {
        calls.push({ code, limit, reportType });
        if (reportType === 'tff') {
          if (code === '133741') return tffSocrataBtc;
          if (code === '043602') return tffUstRows;
          return [];
        }
        if (code === '067651') return wtiSocrata;
        return [];
      },
    });
    assert.ok(calls.some((c) => c.code === '133741' && c.reportType === 'tff'));
    assert.ok(calls.some((c) => c.code === '067651' && c.reportType === 'disagg' && c.limit === 260));
    const btc = snap.items.find((it) => it.id === 'btc');
    assert.equal(btc.long, 1111);
    assert.equal(btc.short, 2222);
    assert.equal(btc.net, -1111);
    assert.equal(btc.hist52.length, 52);
    assert.equal(btc.hist52[51].long, 1111);
    const ust = snap.items.find((it) => it.id === 'ust10y');
    assert.equal(ust.hist52.length, 52);
    const wti = snap.items.find((it) => it.id === 'wti');
    assert.equal(wti.long, 1111);
    assert.equal(wti.short, 2222);
    assert.equal(wti.net, -1111);
    assert.equal(wti.hist52.length, 52);
    assert.equal(snap.stale, false);
    assert.equal(snap.errors, undefined);
  });

  await test('collect：单年 ZIP 失败沿用其余年份/Socrata 兜底并标 stale:true', async () => {
    const tffRows = [
      ...rawRowsForCode('20974+', 255, (i) => ({ long: 50000 + i, short: 40000, oi: 100000 })),
      ...rawRowsForCode('13874+', 255, (i) => ({ long: 60000 + i, short: 50000, oi: 120000 })),
    ];
    const socrataBtc = rawRowsForCode('133741', 255, (i) => ({ long: 4000 + i, short: 9000, oi: 20000 }));
    const socrataUst = rawRowsForCode('043602', 255, (i) => ({ long: 30000, short: 60000, oi: 90000 }));
    const commRows = commodityZipRows();
    const socrataComm = {
      '067651': rawRowsForCodeC('067651', 255, (i) => ({ long: 150000 + i, short: 140000, oi: 1800000 })),
      '023651': rawRowsForCodeC('023651', 255, (i) => ({ long: 200000, short: 160000 + i, oi: 1500000 })),
      '075651': rawRowsForCodeC('075651', 255, (i) => ({ long: 3500, short: 15000 - i, oi: 20000 })),
      '002602': rawRowsForCodeC('002602', 255, (i) => ({ long: 390000 + i, short: 98000, oi: 1800000 })),
    };
    const snap = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year, reportType) => {
        if (year === 2026) throw new Error('HTTP 503');
        return byYear(reportType === 'tff' ? tffRows : commRows, year);
      },
      fetchSocrataFn: async (code, limit, reportType) => {
        if (reportType === 'tff') return code === '133741' ? socrataBtc : code === '043602' ? socrataUst : [];
        return socrataComm[code] || [];
      },
    });
    assert.equal(snap.stale, true);
    assert.equal(snap.items.length, 8);
    assert.ok(Array.isArray(snap.errors) && snap.errors.some((e) => /2026 年 ZIP/.test(e)));
    assert.ok(snap.errors.some((e) => /HTTP 503/.test(e)));
    const ndx = snap.items.find((it) => it.id === 'ndx');
    assert.ok(ndx.hist52.length >= 40);
    for (const id of ['wti', 'natgas', 'palladium', 'corn']) {
      assert.equal(snap.items.find((it) => it.id === id).hist52.length, 52);
    }
  });

  await test('collect：单组失败容错隔离（大宗商品失败不影响金融组，反之亦然）', async () => {
    const tffZipRows = financialZipRows();
    const commRows = commodityZipRows();

    const oldWti = {
      id: 'wti',
      name: 'WTI原油',
      subName: 'WTI-PHYSICAL · NYMEX',
      contractCode: '067651',
      net: 12345,
      hasFiveYearPct: true,
      pct5y: { long: 10, short: 20, net: 30 },
      hist52: [],
    };
    const prev = {
      asOf: END,
      prevDate: PREV,
      scope: cs.SCOPE,
      stale: false,
      updatedAt: '2026-12-21T00:00:00.000Z',
      groups: [{ id: 'commodity', label: '大宗商品', scopeNote: '', items: [oldWti] }],
      items: [oldWti],
    };
    const snap1 = await cs.collect({
      now: NOW,
      persist: false,
      prevSnapshot: prev,
      fetchYearFn: async (year, reportType) => {
        if (reportType === 'disagg') throw new Error('disagg down');
        return byYear(tffZipRows, year);
      },
      fetchSocrataFn: async () => [],
    });
    assert.equal(snap1.stale, true);
    assert.deepEqual(snap1.groups.map((g) => g.id), ['financial', 'commodity']);
    assert.equal(snap1.groups[0].items.length, 4);
    assert.equal(snap1.groups[1].items.length, 1);
    assert.equal(snap1.groups[1].items[0].id, 'wti');
    assert.equal(snap1.groups[1].items[0].net, 12345);
    assert.equal(snap1.items.length, 5);
    assert.ok(snap1.errors.some((e) => /disagg down/.test(e)));

    const snap2 = await cs.collect({
      now: NOW,
      persist: false,
      fetchYearFn: async (year, reportType) => {
        if (reportType === 'tff') throw new Error('tff down');
        return byYear(commRows, year);
      },
      fetchSocrataFn: async () => [],
    });
    assert.equal(snap2.stale, true);
    assert.equal(snap2.groups[0].items.length, 0);
    assert.equal(snap2.groups[1].items.length, 4);
    assert.equal(snap2.items.length, 4);
    assert.deepEqual(snap2.items.map((it) => it.id), ['wti', 'natgas', 'palladium', 'corn']);
    assert.ok(snap2.errors.some((e) => /tff down/.test(e)));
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
      asOf: PREV,
      prevDate: '2026-12-07',
      scope: cs.SCOPE,
      stale: false,
      updatedAt: '2026-12-18T00:00:00.000Z',
      groups: [
        { id: 'financial', label: '金融资产', scopeNote: '', items: [{ id: 'ndx', name: '纳斯达克100', net: -13777 }] },
        { id: 'commodity', label: '大宗商品', scopeNote: '', items: [{ id: 'wti', name: 'WTI原油', net: 12345 }] },
      ],
      items: [{ id: 'ndx', name: '纳斯达克100', net: -13777 }, { id: 'wti', name: 'WTI原油', net: 12345 }],
    };
    const kept = cs.staleWithPrev(prev, new Error('upstream boom'));
    assert.equal(kept.stale, true);
    assert.equal(kept.items.length, 2);
    assert.equal(kept.groups.length, 2);
    assert.equal(kept.groups[0].items[0].net, -13777);
    assert.ok(kept.errors.some((e) => /沿用上次缓存/.test(e)));

    const empty = cs.emptySnapshot(new Error('upstream boom'));
    assert.equal(empty.stale, true);
    assert.deepEqual(empty.items, []);
    assert.deepEqual(empty.groups, []);
    assert.equal(empty.scope, cs.SCOPE);
    assert.ok(empty.errors[0].includes('CFTC 投机持仓'));

    const emptyFromPrev = cs.staleWithPrev(null, new Error('upstream boom'));
    assert.equal(emptyFromPrev.stale, true);
    assert.deepEqual(emptyFromPrev.items, []);
    assert.ok(emptyFromPrev.errors.length >= 1);
  });

  await test('模块导出与契约常量完整（TTL/历史 TTL/双组资产顺序/代码）', () => {
    assert.equal(cs.TTL_MS, 6 * 60 * 60 * 1000);
    assert.equal(cs.HISTORY_TTL_MS, 30 * 24 * 60 * 60 * 1000);
    assert.equal(cs.KV_KEY, 'cftc-speculative-v1');
    assert.equal(cs.TFF_SCOPE, 'Leveraged Funds · TFF Futures Only');
    assert.equal(cs.DISAGG_SCOPE, 'Managed Money · Disaggregated Futures Only');
    assert.equal(cs.SCOPE, `${cs.TFF_SCOPE} + ${cs.DISAGG_SCOPE}`);
    assert.deepEqual(cs.CFTC_GROUPS.map((g) => g.id), ['financial', 'commodity']);
    assert.deepEqual(cs.CFTC_GROUPS.map((g) => g.reportType), ['tff', 'disagg']);
    assert.deepEqual(cs.CFTC_GROUPS.map((g) => g.yearKeyPrefix), ['cftc-tff-year-', 'cftc-disagg-year-']);
    assert.deepEqual(cs.CFTC_ASSETS.map((a) => a.id), ['ndx', 'spx', 'btc', 'ust10y', 'wti', 'natgas', 'palladium', 'corn']);
    assert.equal(cs.ASSETS, cs.CFTC_ASSETS);
    assert.deepEqual(assetById('ndx').codes, ['20974+', '209742']);
    assert.deepEqual(assetById('spx').codes, ['13874+', '13874A']);
    assert.deepEqual(assetById('btc').codes, ['133741']);
    assert.deepEqual(assetById('ust10y').codes, ['043602']);
    assert.deepEqual(assetById('wti').codes, ['067651']);
    assert.deepEqual(assetById('natgas').codes, ['023651']);
    assert.deepEqual(assetById('palladium').codes, ['075651']);
    assert.deepEqual(assetById('corn').codes, ['002602']);
    for (const id of ['wti', 'natgas', 'palladium', 'corn']) {
      assert.equal(assetById(id).group, 'commodity');
      assert.equal(assetById(id).hasFiveYearPct, true);
    }
    for (const id of ['ndx', 'spx', 'btc', 'ust10y']) {
      assert.equal(assetById(id).group, 'financial');
    }
    assert.equal(typeof cs.getCftcSpeculative, 'function');
    assert.equal(typeof cs.warmupCftcSpeculative, 'function');
    assert.equal(typeof cftc.parseFuturesTxt, 'function');
    assert.equal(cs.fmtSigned(-13777), '-13,777');
    assert.equal(cs.fmtSigned(1200), '+1,200');
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  if (failed.length) process.exit(1);
})();
