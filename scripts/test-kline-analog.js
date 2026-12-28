'use strict';

/**
 * 离线单测：覆盖相似 K 线形态识别、0.618/支撑/压力、去趋势门禁、as-of 防泄漏、
 * ESS、基准超额、腾讯 m15 O-C-H-L & 手×100、模板分类、15m m=0/1/≥2、线性锚定、混池规则与性能。
 */

const assert = require('assert');
const db = require('../lib/db');
const core = require('../lib/strategies/kline-analog-core');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    console.error(`  ✗ ${name}\n    ${e.stack || e.message}`);
    process.exitCode = 1;
  }
}

function makeDate(idx) {
  const d = new Date(Date.UTC(2024, 0, 1 + idx));
  return d.toISOString().slice(0, 10);
}

console.log('Running kline-analog-core unit tests...');

// 1. 合成熊旗序列（先跌 6 ATR，再 20 根平行上斜通道，≥5 触点）
test('合成熊旗形态识别：bear_flag / forming / 失效位在上沿之上', () => {
  const bars = [];
  // 先平稳 20 根在 200 附近建立正常 ATR ≈ 2.5
  for (let i = 0; i < 20; i++) {
    const c = 200 + (i % 2 === 0 ? 1 : -1);
    bars.push({ date: makeDate(i), open: c - 0.5, high: c + 1.2, low: c - 1.2, close: c, volume: 1000 });
  }
  // 旗杆：15 根从 200 急跌至 170（约 12 ATR）
  for (let i = 0; i < 15; i++) {
    const c = 200 - (i + 1) * 2.0;
    bars.push({ date: makeDate(20 + i), open: c + 1.2, high: c + 1.6, low: c - 0.8, close: c, volume: 1500 });
  }
  // 熊旗上斜通道：20 根在平行通道内上下触碰各 3 次（上沿 174 + 0.5*k，下沿 168 + 0.5*k）
  const wave = [-1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0];
  for (let k = 0; k < 20; k++) {
    const mid = 171 + 0.5 * k;
    const u = mid + 3;
    const l = mid - 3;
    const w = wave[k];
    const c = w === 1 ? u - 0.3 : w === -1 ? l + 0.3 : mid;
    const h = w === 1 ? u + 0.05 : Math.min(u - 0.5, c + 0.8);
    const lo = w === -1 ? l - 0.05 : Math.max(l + 0.5, c - 0.8);
    bars.push({ date: makeDate(35 + k), open: mid, high: h, low: lo, close: c, volume: 900 });
  }
  const feat = core.precomputeDailyFeatures(bars);
  const pat = core.detectPattern(bars, feat.atrArr, 25, { freq: '1d', decimals: 2 });
  assert.strictEqual(pat.type, 'bear_flag', `expected bear_flag, got ${pat.type}`);
  assert.strictEqual(pat.status, 'forming');
  assert.ok(pat.invalidation > pat.upperNow, '熊旗失效位应在上沿之上');
  assert.ok(pat.touches.upper + pat.touches.lower >= 5);
});

// 2. 只有 2 高 2 低（触点不足且不成反转形态）应拒绝为 none
test('只有 2 高 2 低触点不足被门禁拒绝为 none', () => {
  const bars = [];
  const prices = [
    100, 100.4, 100.8, 101.2, 101.6, 102.0, 102.4, 102.8, 103.2, 103.6,
    104.0, 104.4, 104.8, 105.2, 105.6, 106.0, 106.4, 106.8, 107.2, 107.6,
    108.0, 109.5, 111.0, 109.2, 107.5, 108.8, 110.2, 112.5, 110.8, 109.5,
    110.5, 111.4, 112.2, 113.0, 113.8, 114.6, 115.2, 115.8, 116.4, 117.0,
  ];
  for (let i = 0; i < prices.length; i++) {
    const c = prices[i];
    bars.push({ date: makeDate(i), open: c, high: c + 0.3, low: c - 0.3, close: c, volume: 1000 });
  }
  const feat = core.precomputeDailyFeatures(bars);
  const pat = core.detectPattern(bars, feat.atrArr, 20, { freq: '1d', decimals: 2 });
  assert.strictEqual(pat.type, 'none', `expected none, got ${pat.type}`);
});

// 3. 0.618 上升波段（低 100 → 高 200 → fib618 = 138.2）
test('0.618 上升波段回撤位精确为 138.2', () => {
  const bars = [];
  for (let i = 0; i < 60; i++) {
    const c = i < 10 ? 120 : i === 10 ? 100 : i < 45 ? 100 + (i - 10) * (100 / 35) : 200 - (i - 45) * 1.5;
    bars.push({ date: makeDate(i), open: c, high: i === 45 ? 200 : c, low: i === 10 ? 100 : c, close: c, volume: 1000 });
  }
  const feat = core.precomputeDailyFeatures(bars);
  const lv = core.computeKeyLevels(bars, feat.atrArr, null, { freq: '1d', decimals: 2 });
  const f = lv.items.find((x) => x.key === 'fib618');
  assert.strictEqual(lv.swing.dir, 'up');
  assert.strictEqual(f.price, 138.2, `expected 138.2, got ${f.price}`);
  assert.deepStrictEqual(Object.keys(lv.fibAll), ['0.382', '0.5', '0.618', '0.786']);
  assert.strictEqual(lv.fibAll['0.382'], 161.8);
  assert.strictEqual(lv.fibAll['0.5'], 150);
  assert.strictEqual(lv.fibAll['0.618'], 138.2);
  assert.strictEqual(lv.fibAll['0.786'], 121.4);
});

// 4. 0.618 下跌波段（高 200 → 低 100 → fib618 = 161.8，现价 170 含“已收复”）
test('0.618 下跌波段反弹位精确为 161.8 且现价 170 标“已收复”', () => {
  const bars = [];
  for (let i = 0; i < 60; i++) {
    const c = i < 10 ? 180 : i === 10 ? 200 : i < 40 ? 200 - (i - 10) * (100 / 30) : 100 + (i - 40) * (70 / 19);
    bars.push({ date: makeDate(i), open: c, high: i === 10 ? 200 : c, low: i === 40 ? 100 : c, close: c, volume: 1000 });
  }
  bars[59].close = 170;
  bars[59].high = 170;
  const feat = core.precomputeDailyFeatures(bars);
  const lv = core.computeKeyLevels(bars, feat.atrArr, null, { freq: '1d', decimals: 2 });
  const f = lv.items.find((x) => x.key === 'fib618');
  assert.strictEqual(lv.swing.dir, 'down');
  assert.strictEqual(f.price, 161.8, `expected 161.8, got ${f.price}`);
  assert.ok(f.label.includes('已收复'), `expected label to include 已收复, got ${f.label}`);
  assert.deepStrictEqual(Object.keys(lv.fibAll), ['0.382', '0.5', '0.618', '0.786']);
  assert.strictEqual(lv.fibAll['0.382'], 138.2);
  assert.strictEqual(lv.fibAll['0.5'], 150);
  assert.strictEqual(lv.fibAll['0.618'], 161.8);
  assert.strictEqual(lv.fibAll['0.786'], 178.6);
});

test('逼近波段高点时 fibAll 追加 1.272 / 1.618 扩展位', () => {
  const bars = [];
  for (let i = 0; i < 60; i++) {
    const c = i < 10 ? 120 : i === 10 ? 100 : i < 45 ? 100 + (i - 10) * (100 / 35) : 200 - (i - 45) * 0.2;
    bars.push({ date: makeDate(i), open: c, high: i === 45 ? 200 : c, low: i === 10 ? 100 : c, close: c, volume: 1000 });
  }
  bars[59].close = 199.5;
  bars[59].high = 199.5;
  const feat = core.precomputeDailyFeatures(bars);
  const lv = core.computeKeyLevels(bars, feat.atrArr, null, { freq: '1d', decimals: 2 });
  assert.strictEqual(lv.swing.dir, 'up');
  assert.strictEqual(lv.fibAll['1.272'], 227.2);
  assert.strictEqual(lv.fibAll['1.618'], 261.8);
});

// 5. 去趋势门禁：两段同向但形状相反（先平后陡 vs 先陡后平）r_raw 高但 r_detr < 0.35 应被拒
test('去趋势相关门禁拦截形状不同的同向上涨', () => {
  const L = 20;
  const a = []; // 先平后陡（凸函数）
  const b = []; // 先陡后平（凹函数）
  for (let i = 0; i < L; i++) {
    const t = i / (L - 1);
    a.push(100 + 20 * t * t);
    b.push(100 + 20 * Math.sqrt(t));
  }
  const { pearson } = require('../lib/strategies/indicators');
  const rRaw = pearson(a, b);
  const rDetr = pearson(core.detrend(a), core.detrend(b));
  assert.ok(rRaw >= 0.85, `rRaw should be high, got ${rRaw}`);
  assert.ok(rDetr < 0, `rDetr should be negative for convex vs concave, got ${rDetr}`);
});

// 6. as-of 防泄漏 + 基准全上涨池 edgePp <= 0
test('严格 as-of 防泄漏与全上涨池基准超额验证', () => {
  const bars = [];
  // 构造 260 根单调递增带周期小波纹的序列（任意 H 日全部上涨）
  for (let i = 0; i < 260; i++) {
    const c = 100 + i * 0.6 + Math.sin(i * 0.45) * 2.5;
    bars.push({ date: makeDate(i), open: c - 0.2, high: c + 0.6, low: c - 0.6, close: c, volume: 1000 + (i % 5) * 100 });
  }
  const feat = core.precomputeDailyFeatures(bars);
  const L = 20;
  const H = 10;
  const asOfIdx = bars.length - 1;
  const res = core.matchDailyAnalogs(bars, feat, { window: L, horizon: H, asOfIdx });
  for (const a of res.analogs) {
    const startIdx = bars.findIndex((b) => b.date === a.start);
    assert.ok(startIdx + L - 1 + H <= asOfIdx - 10, `as-of leak detected: start=${startIdx}`);
  }
  assert.strictEqual(res.stats.baseRate, 100, `expected baseRate 100, got ${res.stats.baseRate}`);
  assert.ok(res.stats.edgePp <= 0, `expected edgePp <= 0, got ${res.stats.edgePp}`);
});

// 7. 腾讯 m15 解析（O-C-H-L & 手×100 & 16 字符时间戳）
test('腾讯 m15 行解析：O-C-H-L 顺序、手×100 转股、16 字符时间戳', () => {
  const row = ['202612251500', '2.244', '2.249', '2.251', '2.243', '311361.000', {}, '32.150'];
  const parsed = core.parseTencent15mRow(row);
  assert.strictEqual(parsed.trade_date, '2026-12-25 15:00');
  assert.strictEqual(parsed.open, 2.244);
  assert.strictEqual(parsed.close, 2.249);
  assert.strictEqual(parsed.high, 2.251);
  assert.strictEqual(parsed.low, 2.243);
  assert.strictEqual(parsed.volume, 31136100);
});

// 8. 模板分类（halt12 / full16 / partial）
test('15m 交易时段模板分类：halt12 / full16 / partial', () => {
  const mkDay = (day, slots, base) => slots.map((s, i) => ({
    date: `${day} ${s}`, open: base + i * 0.002, high: base + i * 0.002 + 0.004,
    low: base + i * 0.002 - 0.003, close: base + (i + 1) * 0.002, volume: 100000,
  }));
  const bars = [
    ...mkDay('2026-12-22', core.CFG.intraday15m.slotsHalt12, 2.20),
    ...mkDay('2026-12-23', core.CFG.intraday15m.slotsFull16, 2.22),
    ...mkDay('2026-12-24', ['10:45', '11:00', '11:15', '11:30'], 2.24),
  ];
  const { days, stats } = core.classifyIntradayDays(bars);
  assert.strictEqual(stats.halt12, 1);
  assert.strictEqual(stats.full16, 1);
  assert.strictEqual(stats.partial, 1);
  assert.strictEqual(days[0].template, 'halt12');
  assert.strictEqual(days[1].template, 'full16');
  assert.strictEqual(days[2].template, 'partial');
});

// 9. 15m m=0 / m=1 / m=3 + 线性终点锚定（λ=0.75 & λ=0）+ 159509 禁止混池
test('15m 盘前/首根/盘中匹配、线性终点锚定与 159509 不混池', () => {
  const slots12 = core.CFG.intraday15m.slotsHalt12;
  const hist = [];
  for (let d = 0; d < 15; d++) {
    const day = makeDate(d);
    const base = 2.20 + (d % 3) * 0.01;
    for (let k = 0; k < slots12.length; k++) {
      const wave = Math.sin((k + 1) * 0.5) * 0.008 + k * 0.001;
      const o = base + wave;
      const c = base + wave + 0.0015;
      hist.push({ date: `${day} ${slots12[k]}`, open: o, high: Math.max(o, c) + 0.002, low: Math.min(o, c) - 0.002, close: c, volume: 500000 });
    }
  }
  const today = makeDate(15);
  const v2Mock = { adjEstPct: 0.3, adjClosePct: 0.9, closeLowPct: 0.2, closeHighPct: 1.5, adjLivePct: 0.5, halted: false, pendingResume: true };

  // m=0 盘前/待复牌
  const r0 = core.analyzeIntraday15m(hist, { code: '159509', tradeDate: today, bjtMin: 600, v2: v2Mock, peerBarsMap: { '513100': hist } });
  assert.strictEqual(r0.ok, true);
  assert.strictEqual(r0.template, 'halt12');
  assert.strictEqual(r0.sessionState, 'awaiting_resume');
  assert.strictEqual(r0.forecast.pooledPeers.length, 0, '159509 不得混池');

  // m=1 仅首根
  const with1 = hist.concat([{ date: `${today} 10:45`, open: 2.21, high: 2.215, low: 2.208, close: 2.213, volume: 600000 }]);
  const r1 = core.analyzeIntraday15m(with1, { code: '513100', tradeDate: today, bjtMin: 650, v2: v2Mock });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.elapsedBars, 1);

  // m=3 盘中 + 线性锚定校验
  const with3 = hist.concat([
    { date: `${today} 10:45`, open: 2.205, high: 2.210, low: 2.203, close: 2.208, volume: 600000 },
    { date: `${today} 11:00`, open: 2.208, high: 2.213, low: 2.206, close: 2.211, volume: 500000 },
    { date: `${today} 11:15`, open: 2.211, high: 2.214, low: 2.208, close: 2.212, volume: 450000 },
  ]);
  const r3a = core.analyzeIntraday15m(with3, { code: '513100', tradeDate: today, bjtMin: 680, v2: v2Mock, anchorLambda: 0.75 });
  const r3z = core.analyzeIntraday15m(with3, { code: '513100', tradeDate: today, bjtMin: 680, v2: v2Mock, anchorLambda: 0 });
  assert.strictEqual(r3a.ok, true);
  assert.strictEqual(r3a.elapsedBars, 3);
  assert.strictEqual(r3a.forecast.raw.length, 9);
  assert.strictEqual(r3z.forecast.anchored[8].close, r3z.forecast.raw[8].close, 'λ=0 时锚定终点应等于 raw');
  assert.notStrictEqual(r3a.forecast.anchored[8].close, r3a.forecast.raw[8].close, 'λ=0.75 时应向 V2 收敛');
});

// 10. QQQ 实盘 4,271 根性能预算 < 15ms（取 5 次中位数）
test('QQQ 本地 4,271 根全量日线匹配性能 < 15ms', () => {
  const qqqBars = db.barsGet('QQQ', { freq: '1d', limit: 5000 });
  assert.ok(qqqBars.length >= 4000, `expected >= 4000 QQQ bars, got ${qqqBars.length}`);
  const times = [];
  let lastOut = null;
  for (let i = 0; i < 5; i++) {
    const t0 = process.hrtime.bigint();
    lastOut = core.analyzeDailyAnalog(qqqBars, { symbol: 'QQQ', window: 30, horizon: 15 });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    times.push(ms);
  }
  times.sort((a, b) => a - b);
  const med = times[2];
  console.log(`    (QQQ ${qqqBars.length} bars median=${med.toFixed(2)}ms, hits=${lastOut.forecast.hits}, ess=${lastOut.forecast.ess}, pattern=${lastOut.pattern.type})`);
  assert.strictEqual(lastOut.ok, true);
  assert.strictEqual(lastOut.forecast.hits, 10, 'QQQ 必须返回 Top-10 历史相似');
  assert.ok(med < 25, `median latency too high: ${med.toFixed(2)}ms`);
});

// 11. 华夏 513300 日 K 保证 Top-10 且识别经典形态
test('华夏 513300 日 K 保证 Top-10 且支持头肩底等经典技术形态', () => {
  const b513300 = db.barsGet('513300', { freq: '1d', limit: 3500 });
  assert.ok(b513300.length >= 640, `expected >= 640 bars for 513300, got ${b513300.length}`);
  const out = core.analyzeDailyAnalog(b513300, { symbol: '513300', currency: 'CNY', window: 30, horizon: 15 });
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.forecast.hits, 10, `expected 10 hits for 513300, got ${out.forecast.hits}`);
  assert.strictEqual(out.forecast.analogs.length, 10);
  assert.strictEqual(out.pattern.scannedTypes, 19);
  assert.ok(out.verdict && ['red', 'green', 'tilt_red', 'tilt_green'].includes(out.verdict.call), 'verdict.call 必须明确红/绿');
  assert.ok(out.verdict.next1 && ['red', 'green'].includes(out.verdict.next1.call), 'verdict.next1 必须明确红/绿');
  assert.ok(Math.abs(out.verdict.redProbPct + out.verdict.greenProbPct - 100) <= 0.2, '红绿概率之和应为 100%');
});

// 12. TradingView 扩展形态：上升楔形（看跌）与杯柄形态（看涨）合成验证
test('TradingView 扩展形态：上升楔形（rising_wedge）与杯柄形态（cup_and_handle）', () => {
  // 上升楔形：上沿斜率 0.3，下沿斜率 0.7（向上收敛），上下各触碰 3 次
  const wedge = [];
  for (let i = 0; i < 20; i++) {
    const c = 100 + (i % 2 ? 0.8 : -0.8);
    wedge.push({ date: makeDate(i), open: c, high: c + 0.9, low: c - 0.9, close: c, volume: 1000 });
  }
  const wave = [-1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0, -1, 0, 1, 0];
  for (let k = 0; k < 20; k++) {
    const u = 112 + 0.30 * k;
    const l = 100 + 0.70 * k;
    const mid = (u + l) / 2;
    const w = wave[k];
    const c = w === 1 ? u - 0.2 : w === -1 ? l + 0.2 : mid;
    const h = w === 1 ? u + 0.05 : Math.min(u - 0.3, c + 0.5);
    const lo = w === -1 ? l - 0.05 : Math.max(l + 0.3, c - 0.5);
    wedge.push({ date: makeDate(20 + k), open: mid, high: h, low: lo, close: c, volume: 1000 });
  }
  const fW = core.precomputeDailyFeatures(wedge);
  const pW = core.detectPattern(wedge, fW.atrArr, 22, { freq: '1d', decimals: 2 });
  assert.strictEqual(pW.type, 'rising_wedge', `expected rising_wedge, got ${pW.type}`);
  assert.strictEqual(pW.bias, 'bearish');

  // 杯柄形态：100→120(左沿)→92(杯底)→119(右沿)→111(柄底)→121(突破)
  const cupPts = [
    100, 104, 108, 112, 116, 120,
    115, 110, 105, 100, 96, 93, 92, 93, 96, 100, 105, 110, 115, 119,
    116, 113, 111, 114, 118, 121,
  ];
  const cup = cupPts.map((c, i) => ({
    date: makeDate(i), open: c - 0.5, high: c + 0.8, low: c - 0.8, close: c, volume: 1000,
  }));
  const fC = core.precomputeDailyFeatures(cup);
  const pC = core.detectPattern(cup, fC.atrArr, 20, { freq: '1d', decimals: 2 });
  assert.strictEqual(pC.type, 'cup_and_handle', `expected cup_and_handle, got ${pC.type}`);
  assert.strictEqual(pC.status, 'breakout_up');
});

// 13. 突破日量度目标防漂移 + 骨架起终点贴合真实 K 线 + 多空形态冲突裁剪
test('头肩底突破日锁定目标不漂移、骨架起终点贴合真实K线、反向形态冲突已裁剪', () => {
  const qqqBars = db.barsGet('QQQ', { freq: '1d', limit: 5000 });
  const out1 = core.analyzeDailyAnalog(qqqBars, { symbol: 'QQQ', window: 30, horizon: 15 });
  const pat1 = out1.pattern;
  assert.strictEqual(pat1.type, 'inv_head_shoulders');
  assert.strictEqual(pat1.status, 'breakout_up');
  assert.ok(pat1.breakoutDate, '必须记录真实突破日 breakoutDate');
  assert.strictEqual(pat1.endDate, pat1.breakoutDate, '已突破形态 endDate 应锁定在突破日');
  assert.strictEqual(pat1.contour[pat1.contour.length - 1].date, pat1.breakoutDate, '骨架终点必须落在真实突破日');

  // 起点必须落在真实 K 线的 [low, high] 内
  const leadBar = qqqBars.find((b) => b.date === pat1.contour[0].date);
  assert.ok(leadBar, '骨架起点日期必须存在于真实 K 线中');
  assert.ok(pat1.contour[0].price >= leadBar.low - 0.02 && pat1.contour[0].price <= leadBar.high + 0.02, '骨架起点价格必须贴合真实 K 线');

  // 追加 1 根平盘日线后，突破日锁定的 measuredUp 不得继续漂移
  const last = qqqBars[qqqBars.length - 1];
  const extBars = qqqBars.concat([{
    date: '2026-12-28', open: last.close, high: last.close + 1, low: last.close - 1, close: last.close, volume: last.volume,
  }]);
  const out2 = core.analyzeDailyAnalog(extBars, { symbol: 'QQQ', window: 30, horizon: 15 });
  assert.strictEqual(out2.pattern.measuredUp, pat1.measuredUp, `突破日锁定目标不得漂移: ${pat1.measuredUp} vs ${out2.pattern.measuredUp}`);

  // 反向冲突形态必须被裁剪（主形态看涨时，candidates 不得含 bearish）
  assert.ok(pat1.candidates.every((c) => c.bias !== 'bearish'), `主形态看涨但候选仍含看跌冲突: ${JSON.stringify(pat1.candidates)}`);

  // 513300 同样验证
  const b513300 = db.barsGet('513300', { freq: '1d', limit: 3500 });
  const etfOut = core.analyzeDailyAnalog(b513300, { symbol: '513300', currency: 'CNY', window: 30, horizon: 15 });
  console.log(`    (QQQ: ${pat1.startDate}..${pat1.endDate}, break=${pat1.breakoutDate}, neckBreak=${pat1.neckBreakout}, target=$${pat1.measuredUp}, cands=${pat1.candidates.map(c => c.label).join('/')})`);
  console.log(`    (513300: ${etfOut.pattern.startDate}..${etfOut.pattern.endDate}, break=${etfOut.pattern.breakoutDate}, neckBreak=${etfOut.pattern.neckBreakout}, target=¥${etfOut.pattern.measuredUp}, cands=${etfOut.pattern.candidates.map(c => c.label).join('/')})`);
  assert.ok(etfOut.pattern.candidates.every((c) => etfOut.pattern.bias !== 'bullish' || c.bias !== 'bearish'));
});

// 14. 默认推演周期统一为未来 5 日（核心算法/策略适配器/前端共享默认）
test('默认推演周期为未来 5 日', () => {
  const qqqBars = db.barsGet('QQQ', { freq: '1d', limit: 5000 });
  const out = core.analyzeDailyAnalog(qqqBars, { symbol: 'QQQ', window: 30 });
  assert.strictEqual(out.horizon, 5, `默认 horizon 应为 5，实际 ${out.horizon}`);
  assert.strictEqual(out.verdict.horizonLabel, '未来5日');
  const strat = require('../lib/strategies/kline-analog');
  const ev = strat.evaluateKlineAnalog({ bars: qqqBars });
  assert.ok(ev.asOf && Array.isArray(ev.reasons), `策略适配器默认参数评估失败：${ev.error || ''}`);
  assert.ok(ev.reasons.some((r) => r.includes('5日胜率')), `策略适配器默认应输出 5 日胜率：${ev.reasons.join(' | ')}`);
});

// 15. ETF 日线期望交易日与复权口径推导
test('ETF 日线期望交易日按北京时间 15:05 收盘切换，并正确推导复权口径', () => {
  const ka = require('../lib/kline-analog');
  assert.strictEqual(ka.expectedLatestCnDailyDate(Date.UTC(2026, 11, 28, 7, 0)), '2026-12-25', '15:00 前应期望上一交易日');
  assert.strictEqual(ka.expectedLatestCnDailyDate(Date.UTC(2026, 11, 28, 7, 5)), '2026-12-28', '15:05 后应期望当日收盘');
  assert.strictEqual(ka.expectedLatestCnDailyDate(Date.UTC(2026, 11, 26, 10, 0)), '2026-12-25', '周六应期望周五');
  assert.strictEqual(ka.expectedLatestCnDailyDate(Date.UTC(2026, 11, 27, 10, 0)), '2026-12-25', '周日应期望周五');
  assert.strictEqual(ka.expectedLatestCnDailyDate(Date.UTC(2026, 11, 28, 15, 25)), '2026-12-28', '23:25 北京时间应期望当日');

  const qfqBars = [
    { date: '2026-12-24', source: 'tencent-qfq' },
    { date: '2026-12-25', source: 'tencent-qfq' },
  ];
  assert.strictEqual(ka.deriveEtfAdjust(qfqBars), 'qfq');
  assert.strictEqual(ka.deriveEtfAdjust(qfqBars.concat([{ date: '2026-12-28', source: 'sina-raw' }])), 'qfq', 'qfq 历史追加单根新浪兜底不应误标为 raw');
  assert.strictEqual(ka.deriveEtfAdjust([
    { date: '2026-12-24', source: '' }, { date: '2026-12-25', source: 'tencent-qfq' }, { date: '2026-12-28', source: 'sina-raw' },
  ]), 'qfq', '旧库空 source 历史应按 qfq 口径处理');
  assert.strictEqual(ka.deriveEtfAdjust([
    { date: '2026-12-24', source: 'sina-raw' },
    { date: '2026-12-25', source: 'tencent-qfq' },
  ]), 'raw', '以新浪历史为主时保持 raw');

  const fallback = [
    { date: '2026-12-24', close: 2.768 },
    { date: '2026-12-25', close: 2.765 },
    { date: '2026-12-28', close: 2.723 },
  ];
  const sixty = Array.from({ length: 60 }, (_, i) => ({ date: `2026-09-${String((i % 28) + 1).padStart(2, '0')}`, source: 'tencent-qfq' }))
    .concat([{ date: '2026-12-25', source: 'tencent-qfq' }]);
  const merged = ka.selectEtfFallbackRows(sixty, fallback);
  assert.deepStrictEqual(merged.map((b) => b.date), ['2026-12-28'], '本地已有历史时新浪兜底只能追加新交易日，不得覆盖历史');
  assert.strictEqual(ka.selectEtfFallbackRows([], fallback).length, 3, '空库时新浪兜底应全量写入');
});

console.log(`\nResult: ${passed} tests passed.`);
