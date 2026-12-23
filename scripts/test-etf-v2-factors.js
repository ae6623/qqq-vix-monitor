'use strict';

/**
 * 纳指 ETF V2 因子化引擎零依赖单测
 * 运行：node scripts/test-etf-v2-factors.js
 */

const assert = require('node:assert/strict');
const cfgMod = require('../lib/etf-v2-factors.config');
const factors = require('../lib/etf-v2-factors');
const engine = require('../lib/etf-v2-engine');

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log(`FAIL  ${name}\n      ${e && e.stack ? e.stack.split('\n').slice(0, 4).join('\n      ') : e}`);
  }
}
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} expected ${b} ± ${eps}, got ${a}`);
const sumContrib = (entries) => (entries || []).reduce((s, e) => s + (Number.isFinite(e.contributionPct) ? e.contributionPct : 0), 0);

function mkHist(step) {
  return Array.from({ length: 21 }, (_, i) => ({ v: 100 + i * (step == null ? 0.5 : step) }));
}
function mkEtfs() {
  return [
    { code: '513100', shortName: '国泰纳指', premiumPct: 8, chgPct: 1.2, volRatio: 1.2, hist: mkHist(0.5) },
    { code: '513300', shortName: '华夏纳指', premiumPct: 6, chgPct: 1.1, volRatio: 1.1, hist: mkHist(0.4) },
    { code: '159509', shortName: '纳指科技', premiumPct: 20, chgPct: 1.5, volRatio: 1.3, hist: mkHist(0.8) },
  ];
}
function mkLof(over = {}) {
  return {
    available: true,
    status: 'active',
    price: 1.5,
    chgPct: 1.8,
    delta15mPct: 0.2,
    momentumAvailable: true,
    turnoverYi: 1.5,
    confidence: 0.8,
    halted: false,
    reason: 'ok',
    momentumWeight15m: 0.20,
    ...over,
  };
}
function baseInput(over = {}) {
  return {
    etfs: mkEtfs(),
    analytics: { fx: { chg1dPct: 0.1 }, items: [] },
    qqqDate: '2026-12-22',
    qqqLatest: 500,
    qqq1dPct: 1.2,
    qqqExtended: {
      available: true, session: 'pre', extDeltaPct: 0.3, extTs: 1000, extVolume: 200000,
      usTradeDate: '2026-12-22', regChgPct: 1.2, regPrice: 500,
    },
    nq00y: { available: true, postUsCloseDeltaPct: 0.28, quoteAt: 2000 },
    haltMap: {},
    preAnchorDeltaPct: null,
    preAnchorDamped: false,
    lockPreAnchor: false,
    windowLabel: 'test',
    phase: 'pm',
    phaseLabel: '盘中',
    progress: 0.5,
    spotAnchored: true,
    lof161130: mkLof(),
    ...over,
  };
}
function makeQuote(over = {}) {
  const quoteAtMs = Date.parse('2026-12-23T02:00:00Z'); // 北京 10:00
  return {
    quoteAtMs,
    nowMs: quoteAtMs + 60000,
    bjtDate: '2026-12-23',
    bjtMin: 600,
    quote: {
      code: '161130', name: '纳斯达克100LOF', price: 1.52, chgPct: 1.6,
      volumeLots: 120000, turnoverYi: 1.2, quoteAtMs, halted: false,
      ...over,
    },
  };
}

// ===== 配置与注册表 =====
test('配置单一来源：engineVersion/bounds/9 个内置因子字段完整', () => {
  assert.equal(cfgMod.ENGINE_VERSION, 'v2-factor-engine-1.0');
  assert.ok(cfgMod.BOUNDS && cfgMod.BOUNDS.openHalfMin === 0.35 && cfgMod.BOUNDS.closeHalfMin === 0.42);
  assert.equal(cfgMod.FACTORS.length, 9);
  const ids = cfgMod.FACTORS.map((f) => f.id);
  for (const id of ['qqq_regular_base', 'overseas_dual_ext', 'fx_usdcny', 'premium_structure_ou', 'oversold_rebound',
    'lof_161130_anchor', 'intraday_overseas_drift', 'intraday_micro_tilt', 'spot_price_anchor']) {
    assert.ok(ids.includes(id), `缺少因子 ${id}`);
    assert.ok(typeof factors.getFactor(id) === 'function', `因子 ${id} 未注册`);
  }
  const lof = cfgMod.FACTORS.find((f) => f.id === 'lof_161130_anchor');
  assert.deepEqual(lof.betaByCode, { '513100': 1.0, '513300': 1.0, '159509': 1.15 });
  assert.equal(lof.clip.min, -2.5);
  assert.equal(lof.clip.max, 2.5);
  assert.equal(lof.minTurnoverYi, 0.05);
  assert.equal(lof.momentumWeight15m, 0.20);
});

test('注册表：register/get/list/unregister 与非法参数防护', () => {
  assert.throws(() => factors.registerFactor('', () => ({})));
  assert.throws(() => factors.registerFactor('x', 'not-fn'));
  const fn = () => ({ available: true, signalPct: 1, confidence: 1, reason: 'x' });
  factors.registerFactor('__tmp_factor__', fn);
  assert.equal(factors.getFactor('__tmp_factor__'), fn);
  assert.ok(factors.listFactors().includes('__tmp_factor__'));
  assert.equal(factors.unregisterFactor('__tmp_factor__'), true);
  assert.equal(factors.getFactor('__tmp_factor__'), null);
});

// ===== 161130 可用性 / 采样 / 置信度 / 动量 =====
test('161130 可用性：正常交易可用 + 15 分钟动量 + 流动性置信度', () => {
  const q = makeQuote();
  const samples = [
    { bjtMin: 570, chgPct: 0.8, price: 1.5 },
    { bjtMin: 585, chgPct: 1.2, price: 1.51 },
  ];
  const ctx = factors.resolveLof161130Context({
    quote: q.quote, samples, bjtDate: q.bjtDate, bjtMin: q.bjtMin, phase: 'am', tradedToday: true,
    nowMs: q.nowMs, factorCfg: factors.findLofFactorCfg(),
  });
  assert.equal(ctx.available, true);
  assert.equal(ctx.status, 'active');
  assert.equal(ctx.momentumAvailable, true);
  near(ctx.delta15mPct, 0.4, 1e-9, 'delta15mPct');
  const elapsed = factors.elapsedTradingMin(600); // 30min
  const ref = Math.max(0.15, 2.0 * Math.max(0.15, elapsed / 240));
  const expectConf = Math.min(1, Math.max(0.25, Math.sqrt(1.2 / ref)));
  near(ctx.confidence, Math.round(expectConf * 1000) / 1000, 1e-3, 'confidence');
  assert.ok(ctx.confidence <= 1 && ctx.confidence >= 0.25);
});

test('161130 边界：停牌/零成交/非交易/低成交额/陈旧日期 全部 available:false 且权重 0', () => {
  const q = makeQuote();
  const cfg = factors.findLofFactorCfg();
  const cases = [
    ['halted', { quote: { ...q.quote, halted: true } }, 'halted'],
    ['zero_volume', { quote: { ...q.quote, volumeLots: 0 } }, 'zero_volume'],
    ['zero_turnover', { quote: { ...q.quote, turnoverYi: 0 } }, 'zero_volume'],
    ['low_turnover', { quote: { ...q.quote, turnoverYi: 0.01 } }, 'low_turnover'],
    ['off_session_phase', { phase: 'pre' }, 'off_session'],
    ['off_session_not_traded', { tradedToday: false }, 'off_session'],
    ['stale_date', { bjtDate: '2026-12-24' }, 'stale'],
    ['stale_quote_time', { nowMs: q.quoteAtMs + 2000 * 1000 }, 'stale'],
    ['missing_quote', { quote: null }, 'missing'],
  ];
  for (const [label, ov, expectStatus] of cases) {
    const phase = ov.phase || 'am';
    const ctx = factors.resolveLof161130Context({
      quote: ov.quote === undefined ? q.quote : ov.quote,
      samples: [],
      bjtDate: ov.bjtDate || q.bjtDate,
      bjtMin: q.bjtMin,
      phase,
      tradedToday: ov.tradedToday === undefined ? true : ov.tradedToday,
      nowMs: ov.nowMs || q.nowMs,
      factorCfg: cfg,
    });
    assert.equal(ctx.available, false, label);
    assert.equal(ctx.status, expectStatus, label);
    assert.equal(ctx.confidence, 0, `${label} confidence`);
  }
  // 引擎层：停牌 / 零成交 / 非交易时段 权重严格 0
  const haltedLof = mkLof({ available: false, status: 'halted', confidence: 0, reason: '停牌' });
  const rHalt = engine.computeForecastV2Model(baseInput({ lof161130: haltedLof }));
  for (const e of rHalt.items[0].factorBreakdown.open.filter((x) => x.id === 'lof_161130_anchor')) {
    assert.equal(e.weightEff, 0, 'halted weightEff');
    assert.equal(e.contributionPct, 0, 'halted contribution');
  }
  const zeroLof = mkLof({ available: false, status: 'zero_volume', confidence: 0, reason: '零成交' });
  const rZero = engine.computeForecastV2Model(baseInput({ lof161130: zeroLof }));
  assert.equal(rZero.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor').weightEff, 0);
  const rPre = engine.computeForecastV2Model(baseInput({
    phase: 'pre', phaseLabel: '盘前', progress: 0, spotAnchored: false,
    lof161130: mkLof({ available: false, status: 'off_session', confidence: 0, reason: '非交易时段' }),
  }));
  assert.equal(rPre.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor').weightEff, 0);
});

test('appendLof161130Sample：同日追加去重、trim 与保留 3 天', () => {
  let m = {};
  m = factors.appendLof161130Sample(m, '2026-12-23', { bjtMin: 570, ts: 1, price: 1.5, chgPct: 1.0 }, { keepDays: 3, maxSamplesPerDay: 2 });
  m = factors.appendLof161130Sample(m, '2026-12-23', { bjtMin: 570, ts: 2, price: 1.51, chgPct: 1.1 }, { keepDays: 3, maxSamplesPerDay: 2 });
  assert.equal(m['2026-12-23'].length, 1);
  assert.equal(m['2026-12-23'][0].chgPct, 1.1);
  m = factors.appendLof161130Sample(m, '2026-12-23', { bjtMin: 585, ts: 3, price: 1.52, chgPct: 1.2 }, { keepDays: 3, maxSamplesPerDay: 2 });
  m = factors.appendLof161130Sample(m, '2026-12-23', { bjtMin: 600, ts: 4, price: 1.53, chgPct: 1.3 }, { keepDays: 3, maxSamplesPerDay: 2 });
  assert.equal(m['2026-12-23'].length, 2);
  assert.equal(m['2026-12-23'][0].bjtMin, 585);
  m = factors.appendLof161130Sample(m, '2026-12-19', { bjtMin: 570, ts: 5, price: 1.5, chgPct: 0.5 }, { keepDays: 3, maxSamplesPerDay: 2 });
  m = factors.appendLof161130Sample(m, '2026-12-23', { bjtMin: 615, ts: 6, price: 1.54, chgPct: 1.4 }, { keepDays: 3, maxSamplesPerDay: 2 });
  assert.equal(m['2026-12-19'], undefined);
  assert.deepEqual(Object.keys(m), ['2026-12-23']);
});

// ===== 权重与跨标的 Beta / 裁剪 =====
test('161130 权重边界：常规 0.22、核心早盘临停 0.35（×置信度），跨标的 β 1.0/1.0/1.15', () => {
  const r = engine.computeForecastV2Model(baseInput());
  const lofCfg = cfgMod.FACTORS.find((f) => f.id === 'lof_161130_anchor');
  for (const it of r.items) {
    const e = it.factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
    assert.equal(e.weightBase, 0.22);
    near(e.weightEff, 0.22 * 0.8, 1e-4, 'normal weightEff');
    const beta = lofCfg.betaByCode[it.code];
    const expectSig = (r.sources.lof161130.chgPct - r.driverPrePct + 0.20 * r.sources.lof161130.delta15mPct) * beta;
    near(e.signalPct, Math.round(expectSig * 10000) / 10000, 1e-3, `signal beta ${it.code}`);
  }
  // 核心三只全部 09:30-10:30 临停 pendingResume → 权重 0.35
  const tr = engine.computeForecastV2Model(baseInput({
    phase: 'am', phaseLabel: '盘中', progress: 0.125,
    haltMap: {
      '513100': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '513300': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '159509': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
    },
  }));
  const eP = tr.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(eP.weightBase, 0.35);
  near(eP.weightEff, 0.35 * 0.8, 1e-4, 'pendingResume weightEff');
  assert.equal(tr.live.items[0].anchor, 'pending_resume');
  assert.equal(tr.live.items[0].etfChgPct, null, '临停不得用 0% 伪现价');
});

test('161130 裁剪 ±2.5% + 跨标的 β + 15 分钟动量权重 0.20', () => {
  // chgPct 8% - driver 1.49% + 0.2*0.2=0.04 => 6.55% → clip 2.5
  const rUp = engine.computeForecastV2Model(baseInput({ lof161130: mkLof({ chgPct: 8, delta15mPct: 0.2 }) }));
  const eUp513 = rUp.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  const eUp159 = rUp.items[2].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(eUp513.clipped, true);
  near(eUp513.signalPct, 2.5, 1e-4, '513100 clip +2.5');
  near(eUp159.signalPct, 2.5 * 1.15, 1e-4, '159509 clip 2.5 * beta1.15');
  const rDn = engine.computeForecastV2Model(baseInput({ lof161130: mkLof({ chgPct: -8, delta15mPct: -0.2 }) }));
  const eDn = rDn.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(eDn.clipped, true);
  near(eDn.signalPct, -2.5, 1e-4, 'clip -2.5');
  // 动量差异：delta15m 0.5 vs 0.0 应带来 0.1pp 信号差（weight 0.20）
  const a = engine.computeForecastV2Model(baseInput({ lof161130: mkLof({ chgPct: 1.5, delta15mPct: 0.5 }) }));
  const b = engine.computeForecastV2Model(baseInput({ lof161130: mkLof({ chgPct: 1.5, delta15mPct: 0 }) }));
  const sa = a.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor').signalPct;
  const sb = b.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor').signalPct;
  near(sa - sb, 0.20 * 0.5, 1e-3, 'momentum 15m weight');
});

// ===== 因子注册扩展：仅追加配置 + 注册纯函数 =====
test('动态因子：配置追加 + 注册纯函数即可进入引擎合成与 factorBreakdown（无需改引擎）', () => {
  const base = engine.computeForecastV2Model(baseInput());
  const baseAdj = base.items[0].adjEstPct;
  const def = {
    id: 'test_mock_momentum', name: '测试动量因子', group: 'test', enabled: true,
    scenes: ['open', 'close'], mode: 'additive', baseWeight: 0.5, clip: { min: -1, max: 1 },
  };
  cfgMod.FACTORS.push(def);
  factors.registerFactor('test_mock_momentum', () => ({
    available: true, status: 'active', rawValue: 2, signalPct: 2, confidence: 0.8, reason: 'mock 2 → clip 1 × 0.5 × 0.8',
  }));
  try {
    const r = engine.computeForecastV2Model(baseInput());
    const e = r.items[0].factorBreakdown.open.find((x) => x.id === 'test_mock_momentum');
    assert.ok(e, '拆解应包含动态因子');
    assert.equal(e.clipped, true);
    assert.equal(e.signalPct, 1);
    assert.equal(e.weightBase, 0.5);
    near(e.weightEff, 0.4, 1e-4);
    near(e.contributionPct, 0.4, 1e-4);
    near(r.items[0].adjEstPct - baseAdj, 0.4, 0.011, '合成中枢应抬升 0.4');
    assert.ok(r.activeFactors.some((f) => f.id === 'test_mock_momentum'));
  } finally {
    const idx = cfgMod.FACTORS.indexOf(def);
    if (idx >= 0) cfgMod.FACTORS.splice(idx, 1);
    factors.unregisterFactor('test_mock_momentum');
  }
});

// ===== 合成闭合 / 拆分场景 / 兼容字段 =====
test('引擎输出：schemaVersion 4、旧字段/存储兼容字段完整、三场景贡献合计闭合', () => {
  const r = engine.computeForecastV2Model(baseInput());
  assert.equal(r.version, 'v2');
  assert.equal(r.schemaVersion, 4);
  assert.equal(r.engineVersion, 'v2-factor-engine-1.0');
  assert.ok(r.sources.qqqExtended && r.sources.nq00y && r.sources.lof161130);
  assert.ok('fusedPostDeltaPct' in r.sources && 'fusedRawPostDeltaPct' in r.sources && 'preLockedDeltaPct' in r.sources && 'intradayDeltaPct' in r.sources);
  for (const it of r.items) {
    for (const f of ['beta', 'premiumPct', 'rawEstPct', 'estLowPct', 'estHighPct', 'adjEstPct', 'closeLowPct', 'closeHighPct', 'adjClosePct', 'sigma20Pct', 'action', 'note']) {
      assert.ok(f in it, `item 缺字段 ${f}`);
    }
    const openSum = sumContrib(it.factorBreakdown.open);
    const closeSum = sumContrib(it.factorBreakdown.close);
    near(openSum, it.adjEstPct, 0.011, `${it.code} open closure`);
    near(closeSum, it.adjClosePct, 0.011, `${it.code} close closure`);
    assert.ok(it.closeHighPct >= it.closeLowPct, 'close high>=low');
    assert.ok(it.estHighPct >= it.estLowPct, 'open high>=low');
  }
  for (const li of r.live.items) {
    assert.ok(Array.isArray(li.factorBreakdown) && li.factorBreakdown.length > 0);
    const liveSum = sumContrib(li.factorBreakdown);
    near(liveSum, li.adjLivePct, 0.011, `${li.code} live closure`);
    assert.ok(li.liveHighPct >= li.liveLowPct);
  }
});

test('停牌锁定与 pendingResume：保留既有口径', () => {
  const r = engine.computeForecastV2Model(baseInput({
    haltMap: {
      '513100': { halted: true, haltType: 'full_day', haltLabel: '全天停牌', haltChgPct: 0, haltPrice: 1.5 },
      '513300': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌', haltPrice: 1.6 },
    },
  }));
  const h = r.items.find((x) => x.code === '513100');
  assert.equal(h.halted, true);
  assert.equal(h.adjEstPct, 0);
  assert.equal(h.adjClosePct, 0);
  assert.ok(h.factorBreakdown.open.every((e) => e.locked === true));
  const lh = r.live.items.find((x) => x.code === '513100');
  assert.equal(lh.anchor, 'halted');
  assert.equal(lh.adjLivePct, 0);
  const p = r.items.find((x) => x.code === '513300');
  assert.equal(p.pendingResume, true);
  const lp = r.live.items.find((x) => x.code === '513300');
  assert.equal(lp.anchor, 'pending_resume');
  assert.equal(lp.etfChgPct, null);
  assert.ok(r.haltedCodes.includes('513100'));
  assert.ok(r.pendingResumeCodes.includes('513300'));
});

test('海外双擎：逆势微扰强趋势阻尼权重 0.55（替代原三段分支内硬编码）', () => {
  const r = engine.computeForecastV2Model(baseInput({
    qqqExtended: { available: false },
    qqq1dPct: 1.2,
    nq00y: { available: true, postUsCloseDeltaPct: -0.30, quoteAt: 2000 },
  }));
  assert.equal(r.sources.counterNoiseDamped, true);
  near(r.sources.fusedPostDeltaPct, -0.16, 1e-9, 'damped fused r2(-0.3*0.55)');
  const e = r.items[0].factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
  assert.equal(e.weightBase, 0.55);
  assert.equal(e.status, 'damped');
  near(e.signalPct, Math.round(1.0 * -0.3 * 10000) / 10000, 1e-4);
});

// ===== 动态区间：sigma / 分歧度 / 剩余时间 / 钳制 =====
test('动态区间：sigma20 越大半宽越宽，且受 min/max 钳制', () => {
  const zigzag = (amp) => {
    const out = [{ v: 100 }];
    for (let i = 1; i <= 20; i++) out.push({ v: Math.round((out[i - 1].v * (1 + (i % 2 ? amp : -amp) / 100)) * 100) / 100 });
    return out;
  };
  const lowVol = engine.computeForecastV2Model(baseInput({
    etfs: mkEtfs().map((e) => ({ ...e, hist: zigzag(0.2) })),
  }));
  const highVol = engine.computeForecastV2Model(baseInput({
    etfs: mkEtfs().map((e) => ({ ...e, hist: zigzag(3.0) })),
  }));
  const wLow = lowVol.items[0].estHighPct - lowVol.items[0].estLowPct;
  const wHigh = highVol.items[0].estHighPct - highVol.items[0].estLowPct;
  assert.ok(wHigh > wLow, `高波动区间应更宽: ${wHigh} vs ${wLow}`);
  assert.ok(wLow >= cfgMod.BOUNDS.openHalfMin * 2 - 0.02, '不小于 min 半宽');
  assert.ok(wHigh <= cfgMod.BOUNDS.openHalfMax * 2 + 0.02, '不大于 max 半宽');
});

test('动态区间：随时间推进 close/live 区间按 sqrt(1-progress) 收敛', () => {
  const early = engine.computeForecastV2Model(baseInput({ progress: 0.1 }));
  const late = engine.computeForecastV2Model(baseInput({ progress: 0.9 }));
  const wcEarly = early.items[0].closeHighPct - early.items[0].closeLowPct;
  const wcLate = late.items[0].closeHighPct - late.items[0].closeLowPct;
  assert.ok(wcLate < wcEarly, `临近收盘区间应收敛: ${wcLate} vs ${wcEarly}`);
  const wlEarly = early.live.items[0].liveHighPct - early.live.items[0].liveLowPct;
  const wlLate = late.live.items[0].liveHighPct - late.live.items[0].liveLowPct;
  assert.ok(wlLate < wlEarly, `live 区间应收敛: ${wlLate} vs ${wlEarly}`);
});

test('模块导出：lib/etf.js 仍导出 computeForecastV2Model 且旧 KV 常量未变', () => {
  const etf = require('../lib/etf');
  assert.equal(typeof etf.computeForecastV2Model, 'function');
  assert.equal(etf.KV_KEY, 'etf');
  assert.equal(etf.TTL_MS, 15 * 60 * 1000);
});

// ===== 汇总 =====
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
