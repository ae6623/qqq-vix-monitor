'use strict';

/**
 * 纳指 ETF V2 因子化引擎零依赖单测
 * 运行：node scripts/test-etf-v2-factors.js
 */

const assert = require('node:assert/strict');
const cfgMod = require('../lib/etf-v2-factors.config');
const factors = require('../lib/etf-v2-factors');
const engine = require('../lib/etf-v2-engine');

const NOW_SEC = Math.floor(Date.parse('2026-12-23T02:00:00Z') / 1000);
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
    { code: '513100', shortName: '国泰纳指', premiumPct: 8, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.2, volRatio: 1.2, hist: mkHist(0.5) },
    { code: '513300', shortName: '华夏纳指', premiumPct: 6, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.1, volRatio: 1.1, hist: mkHist(0.4) },
    { code: '159509', shortName: '纳指科技', premiumPct: 20, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, chgPct: 1.5, volRatio: 1.3, hist: mkHist(0.8) },
  ];
}
const LEGACY_IDS = ['premium_structure_ou', 'premium_history_regime'];
const CORRIDOR_IDS = ['high_premium_beta', 'premium_corridor_reversion', 'peer_spread_100_300'];
const legacyConfig = {
  ENGINE_VERSION: cfgMod.ENGINE_VERSION,
  BOUNDS: cfgMod.BOUNDS,
  ENGINE_PARAMS: cfgMod.ENGINE_PARAMS,
  GROUP_CAPS: cfgMod.GROUP_CAPS,
  premiumCorridors: cfgMod.premiumCorridors,
  peerSpreadCorridor: cfgMod.peerSpreadCorridor,
  FACTORS: cfgMod.FACTORS.map((f) => {
    if (LEGACY_IDS.includes(f.id)) return { ...f, enabled: true };
    if (CORRIDOR_IDS.includes(f.id)) return { ...f, enabled: false };
    return f;
  }),
};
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
      available: true, session: 'pre', extDeltaPct: 0.3, extTs: NOW_SEC - 60, extVolume: 200000,
      usTradeDate: '2026-12-22', regChgPct: 1.2, regPrice: 500,
    },
    nq00y: { available: true, postUsCloseDeltaPct: 0.28, quoteAt: NOW_SEC - 30 },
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
    bjtDate: '2026-12-23',
    nowSec: NOW_SEC,
    isWeekday: true,
    prevCnTradeDate: '2026-12-22',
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
test('配置单一来源：engineVersion/bounds/15 个内置因子与溢价走廊字段完整', () => {
  assert.equal(cfgMod.ENGINE_VERSION, 'v2-factor-engine-1.0');
  assert.ok(cfgMod.BOUNDS && cfgMod.BOUNDS.openHalfMin === 0.35 && cfgMod.BOUNDS.closeHalfMin === 0.42);
  assert.equal(cfgMod.FACTORS.length, 15);
  const ids = cfgMod.FACTORS.map((f) => f.id);
  for (const id of ['qqq_regular_base', 'overseas_dual_ext', 'fx_usdcny', 'high_premium_beta',
    'premium_corridor_reversion', 'volume_turnover_regime', 'peer_spread_100_300', 'premium_structure_ou', 'premium_history_regime', 'oversold_rebound',
    'lof_161130_anchor', 'intraday_overseas_drift', 'intraday_micro_tilt', 'spot_price_anchor', 'intraday_analog_15m']) {
    assert.ok(ids.includes(id), `缺少因子 ${id}`);
    assert.ok(typeof factors.getFactor(id) === 'function', `因子 ${id} 未注册`);
  }
  assert.equal(cfgMod.FACTORS.find((f) => f.id === 'premium_structure_ou').enabled, false, '旧溢价结构默认关闭防双计');
  assert.equal(cfgMod.FACTORS.find((f) => f.id === 'premium_history_regime').enabled, false, '旧历史因子默认关闭防双计');
  assert.deepEqual(cfgMod.premiumCorridors['513100'], {
    median: 13.6, expandLo: 14.0, warnLine: 18.0, ceiling: 20.0, targetAfterKill: 18.0,
    killStrength1d: 0.45, highPremBetaUp: 0.72, highPremBetaDown: 0.62, breachDropProbPct: 80,
  });
  assert.equal(cfgMod.premiumCorridors['513300'].ceiling, 18.0);
  assert.equal(cfgMod.premiumCorridors['513300'].targetAfterKill, 15.8);
  assert.equal(cfgMod.premiumCorridors['159509'].ceiling, 38.0);
  assert.deepEqual(cfgMod.peerSpreadCorridor, {
    pair: ['513100', '513300'], fairSpreadPp: 2.45, loBandPp: 1.50, hiBandPp: 3.50,
    reversionSpeed1d: 0.12, maxAdjPp: 0.22,
  });
  const lof = cfgMod.FACTORS.find((f) => f.id === 'lof_161130_anchor');
  assert.deepEqual(lof.betaByCode, { '513100': 1.0, '513300': 1.0, '159509': 1.15 });
  assert.equal(lof.clip.min, -2.5);
  assert.equal(lof.clip.max, 2.5);
  assert.equal(lof.minTurnoverYi, 0.01);
  assert.equal(lof.momentumWeight15m, 0.20);
  const phr = cfgMod.FACTORS.find((f) => f.id === 'premium_history_regime');
  assert.deepEqual(phr.scenes, ['open', 'close', 'live']);
  assert.equal(phr.baseWeight, 0.30);
  assert.deepEqual(phr.regimeWeights, { highPctOverheat: 0.40, intradayLive: 0.25, normal: 0.30 });
  assert.equal(phr.minHistoryDays, 20);
  assert.equal(phr.minAnalogSamples, 8);
  assert.deepEqual(phr.clip, [-1.8, 1.5]);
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
  const avg20Default = 0.15;
  const ref = Math.max(0.02, avg20Default * Math.max(0.15, elapsed / 240));
  const expectConf = Math.min(1, Math.max(0.45, Math.sqrt(1.2 / ref)));
  near(ctx.avg20AmtYi, 0.15, 1e-9, 'avg20 fallback');
  near(ctx.expectedAmtYi, ref, 1e-3, 'expectedAmt');
  near(ctx.confidence, Math.round(expectConf * 1000) / 1000, 1e-3, 'confidence');
  assert.ok(ctx.confidence <= 1 && ctx.confidence >= 0.45);
});

test('161130 边界：停牌/零成交/非交易/低成交额/陈旧日期 全部 available:false 且权重 0', () => {
  const q = makeQuote();
  const cfg = factors.findLofFactorCfg();
  const cases = [
    ['halted', { quote: { ...q.quote, halted: true } }, 'halted'],
    ['zero_volume', { quote: { ...q.quote, volumeLots: 0 } }, 'zero_volume'],
    ['zero_turnover', { quote: { ...q.quote, turnoverYi: 0 } }, 'zero_volume'],
    ['low_turnover', { quote: { ...q.quote, turnoverYi: 0.005 } }, 'low_turnover'],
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
test('161130 权重边界：常规 0.34、核心早盘临停 0.45（×置信度），跨标的 β 1.0/1.0/1.15', () => {
  const r = engine.computeForecastV2Model(baseInput());
  const lofCfg = cfgMod.FACTORS.find((f) => f.id === 'lof_161130_anchor');
  for (const it of r.items) {
    const e = it.factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
    assert.equal(e.weightBase, 0.34);
    near(e.weightEff, 0.34 * 0.8, 1e-4, 'normal weightEff');
    const beta = lofCfg.betaByCode[it.code];
    const expectSig = (r.sources.lof161130.chgPct - r.driverPrePct + 0.20 * r.sources.lof161130.delta15mPct) * beta;
    near(e.signalPct, Math.round(expectSig * 10000) / 10000, 1e-3, `signal beta ${it.code}`);
  }
  // 核心三只全部 09:30-10:30 临停 pendingResume → 权重 0.45
  const tr = engine.computeForecastV2Model(baseInput({
    phase: 'am', phaseLabel: '盘中', progress: 0.125,
    haltMap: {
      '513100': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '513300': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '159509': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
    },
  }));
  const eP = tr.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(eP.weightBase, 0.45);
  near(eP.weightEff, 0.45 * 0.8, 1e-4, 'pendingResume weightEff');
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
    nq00y: { available: true, postUsCloseDeltaPct: -0.30, quoteAt: NOW_SEC - 30 },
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

// ===== 溢价历史轨迹与条件回归因子 =====
function dateSeq(n, end = '2026-12-22') {
  const base = Date.parse(end + 'T00:00:00Z');
  return Array.from({ length: n }, (_, i) => new Date(base - (n - 1 - i) * 86400000).toISOString().slice(0, 10));
}
function mkPremHist(n, valFn) {
  return dateSeq(n).map((d, i) => ({ d, v: valFn(i, n) }));
}
function mkPricedInput({ hist, etfOver = {}, analyticsOver = {}, inputOver = {} } = {}) {
  const etf = {
    ...mkEtfs()[0],
    premiumPct: 18,
    sgState: 'open',
    navHist: hist.map((r) => ({ d: r.d, sgState: 'open' })),
    ...etfOver,
  };
  const an = {
    code: etf.code,
    dynPremHist: hist,
    kill5d: { asOfDate: '2026-12-23', premiumPercentile120d: 100 },
    ...analyticsOver,
  };
  const input = baseInput({
    etfs: [etf, ...mkEtfs().slice(1)],
    analytics: { fx: { chg1dPct: 0.1 }, items: [an] },
    ...inputOver,
  });
  if (!inputOver.factorConfig) input.factorConfig = legacyConfig;
  return input;
}
const negDriver = {
  qqqExtended: { available: false },
  qqq1dPct: -2,
  nq00y: { available: true, postUsCloseDeltaPct: -3, quoteAt: NOW_SEC - 30 },
};
const phrEntry = (entries) => entries.find((x) => x.id === 'premium_history_regime');

test('溢价历史因子：5日急扩+高分位过热 → 负修正，权重 highPctOverheat 0.40', () => {
  const hist = mkPremHist(40, (i) => (i < 35 ? 12 : 12 + (i - 34)));
  const r = engine.computeForecastV2Model(mkPricedInput({ hist }));
  const it = r.items[0];
  const e = phrEntry(it.factorBreakdown.open);
  assert.ok(e && phrEntry(it.factorBreakdown.close), 'open/close 均应有独立因子行');
  assert.ok(it.factorBreakdown.open.some((x) => x.id === 'premium_structure_ou'), '与静态溢价因子分行共存');
  assert.equal(e.available, true);
  assert.equal(e.weightBase, 0.40);
  near(e.signalPct, -0.6, 1e-4, '5日Δ=5pp → -0.12*5=-0.6');
  assert.equal(e.meta.overheat, true);
  near(e.meta.delta5Pp, 5, 1e-4);
  near(e.confidence, 1, 1e-4);
  // 微结构组超上限时等比缩放并保持闭环
  assert.equal(e.status, 'capped');
  assert.ok(e.meta.groupCap && e.meta.groupCap.group === 'microstructure');
  near(e.contributionPct, e.signalPct * e.weightEff, 1e-3);
  near(sumContrib(it.factorBreakdown.open), it.adjEstPct, 0.011, 'open closure');
});

test('溢价历史因子：5日急杀+驱动为正 → 正修复；驱动为负不修复', () => {
  const hist = mkPremHist(40, (i) => (i < 35 ? 24 : 22 - (i - 35) * 0.5));
  const r = engine.computeForecastV2Model(mkPricedInput({ hist }));
  const e = phrEntry(r.items[0].factorBreakdown.open);
  assert.equal(e.meta.oversold, true);
  assert.equal(e.meta.overheat, false);
  near(e.meta.delta5Pp, -4, 1e-4);
  near(e.meta.sSlope, 0.48, 1e-4, '-0.12 * -4 = +0.48');
  near(e.signalPct, 0.48, 1e-4);
  assert.equal(e.weightBase, 0.30);

  const rNeg = engine.computeForecastV2Model(mkPricedInput({ hist, inputOver: negDriver }));
  const eNeg = phrEntry(rNeg.items[0].factorBreakdown.open);
  assert.equal(eNeg.meta.oversold, false);
  near(eNeg.meta.sSlope, 0, 1e-9);
  assert.equal(eNeg.status, 'inactive');
});

test('溢价历史因子：同类次日中位漂移×0.45收缩，N<8 线性衰减 + 历史不足降置信度', () => {
  const cycle = [17.6, 17.8, 18.0];
  const fullHist = mkPremHist(40, (i) => cycle[i % cycle.length]);
  const rFull = engine.computeForecastV2Model(mkPricedInput({ hist: fullHist }));
  const eFull = phrEntry(rFull.items[0].factorBreakdown.open);
  assert.equal(eFull.meta.analogSamples, 39);
  near(eFull.meta.analogMedian1dPp, 0.2, 1e-9);
  near(eFull.meta.analogDecay, 1, 1e-9);
  near(eFull.meta.sAnalog, 0.45 * 0.2, 1e-6);
  near(eFull.signalPct, 0.09, 1e-4);
  assert.equal(eFull.weightBase, 0.30);
  near(eFull.confidence, 1, 1e-4);

  const shortHist = mkPremHist(8, (i) => cycle[i % cycle.length]);
  const rShort = engine.computeForecastV2Model(mkPricedInput({ hist: shortHist }));
  const eShort = phrEntry(rShort.items[0].factorBreakdown.open);
  assert.equal(eShort.meta.analogSamples, 7);
  near(eShort.meta.analogDecay, 7 / 8, 1e-9);
  near(eShort.meta.sAnalog, 0.45 * 0.2 * (7 / 8), 1e-6);
  near(eShort.confidence, 8 / 20, 1e-4, '有效历史 8<20 日线性降权');
  assert.equal(eShort.weightBase, 0.30);
  assert.equal(eShort.status, 'capped');
  assert.ok(eShort.meta.groupCap && eShort.meta.groupCap.scale > 0 && eShort.meta.groupCap.scale < 1);
  near(eShort.weightEff, 0.30 * (8 / 20) * eShort.meta.groupCap.scale, 1e-3);
  near(eShort.contributionPct, eShort.signalPct * eShort.weightEff, 1e-3);
});

test('溢价历史因子：严格无前视，过滤当日与未来点', () => {
  const cycle = [17.6, 17.8, 18.0];
  const hist = mkPremHist(40, (i) => cycle[i % cycle.length]);
  const withFuture = hist.concat([{ d: '2026-12-23', v: 99 }, { d: '2026-12-24', v: -50 }]);
  const r = engine.computeForecastV2Model(mkPricedInput({
    hist: hist,
    analyticsOver: { dynPremHist: withFuture, kill5d: { asOfDate: '2026-12-23', premiumPercentile120d: 90 } },
  }));
  const e = phrEntry(r.items[0].factorBreakdown.open);
  assert.equal(e.meta.historyDays, 40);
  assert.equal(e.meta.analogSamples, 39);
  near(e.meta.sAnalog, 0.09, 1e-6);
  assert.ok(withFuture.length > 40);
});

test('溢价历史因子：live 盘中 IOPV 冲高防回吐 / 急跌承接，缺失不伪造并降权', () => {
  const hist = mkPremHist(40, () => 17.5);
  const etfBase = {
    premiumPct: 20,
    iopvSource: 'eastmoney',
    quality: { iopvSource: 'eastmoney' },
    closeIopvPremHist: [{ d: '2026-12-22', v: 18 }],
  };
  const rUp = engine.computeForecastV2Model(mkPricedInput({ hist, etfOver: etfBase, inputOver: { phase: 'pm' } }));
  const liveUp = phrEntry(rUp.live.items[0].factorBreakdown);
  assert.equal(liveUp.meta.deltaIntradayPp, 2);
  assert.equal(liveUp.meta.intradayMissing, false);
  near(liveUp.meta.sIntraday, -0.22 * (2 - 1.5), 1e-6);
  near(liveUp.signalPct, -0.11, 1e-4);
  assert.equal(liveUp.weightBase, 0.25, 'live 常规 intradayLive 权重');
  assert.equal(phrEntry(rUp.items[0].factorBreakdown.open).weightBase, 0.30);
  near(phrEntry(rUp.items[0].factorBreakdown.open).meta.sIntraday, 0, 1e-9);

  const rDn = engine.computeForecastV2Model(mkPricedInput({
    hist,
    etfOver: { ...etfBase, premiumPct: 16.5, closeIopvPremHist: [{ d: '2026-12-22', v: 18.5 }] },
    inputOver: { phase: 'pm' },
  }));
  const liveDn = phrEntry(rDn.live.items[0].factorBreakdown);
  assert.equal(liveDn.meta.deltaIntradayPp, -2);
  near(liveDn.meta.sIntraday, 0.15 * (2 - 1.5), 1e-6);
  near(liveDn.signalPct, 0.075, 1e-4);

  const rNoSupport = engine.computeForecastV2Model(mkPricedInput({
    hist,
    etfOver: { ...etfBase, premiumPct: 16.5, closeIopvPremHist: [{ d: '2026-12-22', v: 18.5 }] },
    inputOver: { phase: 'pm', ...negDriver },
  }));
  near(phrEntry(rNoSupport.live.items[0].factorBreakdown).meta.sIntraday, 0, 1e-9, '驱动为负不承接');

  const rMiss = engine.computeForecastV2Model(mkPricedInput({
    hist,
    etfOver: {
      premiumPct: null,
      navPremiumPct: 19.5,
      iopvSource: 'nav_fallback',
      quality: { iopvSource: 'nav_fallback' },
      closeIopvPremHist: [{ d: '2026-12-22', v: 18 }],
    },
    inputOver: { phase: 'pm' },
  }));
  const liveMiss = phrEntry(rMiss.live.items[0].factorBreakdown);
  assert.equal(liveMiss.meta.intradayMissing, true);
  assert.equal(liveMiss.meta.deltaIntradayPp, null);
  near(liveMiss.meta.sIntraday, 0, 1e-9);
  near(liveMiss.confidence, 0.40, 1e-4, 'IOPV 缺失不造假并降权至 0.40 上限');
  assert.ok(liveMiss.weightEff <= 0.25 * 0.40 + 1e-4);
});

test('溢价历史因子：数组 clip [-1.8,1.5] 生效并输出 clipBounds', () => {
  const pair = [17.5, 24];
  const histUp = mkPremHist(40, (i) => pair[i % 2]);
  const rUp = engine.computeForecastV2Model(mkPricedInput({
    hist: histUp,
    analyticsOver: { kill5d: { asOfDate: '2026-12-23', premiumPercentile120d: 50 } },
    inputOver: negDriver,
  }));
  const eUp = phrEntry(rUp.items[0].factorBreakdown.open);
  near(eUp.meta.sAnalog, 0.45 * 6.5, 1e-4);
  assert.equal(eUp.clipped, true);
  assert.deepEqual(eUp.clipBounds, { min: -1.8, max: 1.5 });
  near(eUp.signalPct, 1.5, 1e-4);

  const pairDn = [18, 11];
  const histDn = mkPremHist(40, (i) => pairDn[i % 2]);
  const rDn = engine.computeForecastV2Model(mkPricedInput({
    hist: histDn,
    analyticsOver: { kill5d: { asOfDate: '2026-12-23', premiumPercentile120d: 50 } },
    inputOver: negDriver,
  }));
  const eDn = phrEntry(rDn.items[0].factorBreakdown.open);
  near(eDn.meta.sAnalog, 0.45 * -7, 1e-4);
  assert.equal(eDn.clipped, true);
  assert.deepEqual(eDn.clipBounds, { min: -1.8, max: 1.5 });
  near(eDn.signalPct, -1.8, 1e-4);
});

test('腾讯兜底实时 IOPV（tencent）等效东财盘中口径，不降级为静态溢价', () => {
  const hist = mkPremHist(40, () => 17.5);
  const r = engine.computeForecastV2Model(mkPricedInput({
    hist,
    etfOver: {
      premiumPct: 20,
      iopvSource: 'tencent',
      quality: { iopvSource: 'tencent' },
      closeIopvPremHist: [{ d: '2026-12-22', v: 18 }],
    },
    inputOver: { phase: 'pm' },
  }));
  const it = r.items[0];
  assert.equal(it.iopvAvailable, true);
  assert.equal(it.premiumSource, 'tencent');
  near(it.premiumPct, 20, 1e-9);
  const live = phrEntry(r.live.items[0].factorBreakdown);
  assert.equal(live.meta.iopvAvailable, true);
  assert.equal(live.meta.intradayMissing, false);
  assert.equal(live.meta.deltaIntradayPp, 2);
  near(live.meta.sIntraday, -0.22 * (2 - 1.5), 1e-6);
});

// ===== 修复回归：P0 正交溢价输入 / P1 结构、组上限、双擎、161130 / P2 停牌边界 =====
test('P0 引擎：IOPV 缺失时 effPrem 不读 dynamicPremiumPct，仅作展示并回退静态溢价', () => {
  const hist = mkPremHist(40, () => 12);
  const etfs = mkEtfs().map((e, i) => (i === 0 ? {
    ...e,
    premiumPct: null,
    navPremiumPct: 12.3,
    iopvSource: 'nav_fallback',
    quality: { iopvSource: 'nav_fallback' },
    closeIopvPremHist: [{ d: '2026-12-22', v: 11.8 }],
  } : e));
  const input = baseInput({
    etfs,
    analytics: { fx: { chg1dPct: 0.1 }, items: [{ code: '513100', dynPremHist: hist, fair: { dynamicPremiumPct: 19.58 } }] },
  });
  const r = engine.computeForecastV2Model(input);
  const it = r.items.find((x) => x.code === '513100');
  assert.equal(it.iopvAvailable, false);
  assert.equal(it.premiumSource, 'nav_static');
  near(it.premiumPct, 12.3, 1e-9);
  assert.notEqual(it.premiumPct, 19.58);
  near(it.fairDynamicPremiumPct, 19.58, 1e-9, 'dynamicPremiumPct 仅作诊断展示');

  // 盘前待复牌优先使用 T-1 收盘静态溢价
  const rPre = engine.computeForecastV2Model({ ...input, phase: 'pre', phaseLabel: '盘前', progress: 0, spotAnchored: false });
  const preIt = rPre.items.find((x) => x.code === '513100');
  assert.equal(preIt.premiumSource, 'prev_close_iopv');
  near(preIt.premiumPct, 11.8, 1e-9);

  // 无 navPremiumPct 时继续回退 T-1 closeIopvPremHist
  const etfs2 = mkEtfs().map((e, i) => (i === 0 ? {
    ...e, premiumPct: null, navPremiumPct: null, iopvSource: 'nav_fallback',
    closeIopvPremHist: [{ d: '2026-12-21', v: 10.5 }, { d: '2026-12-22', v: 11.2 }],
  } : e));
  const r2 = engine.computeForecastV2Model(baseInput({ etfs: etfs2, analytics: { fx: { chg1dPct: 0.1 }, items: [] } }));
  const it2 = r2.items.find((x) => x.code === '513100');
  assert.equal(it2.premiumSource, 'prev_close_iopv');
  near(it2.premiumPct, 11.2, 1e-9);
});

test('P0 历史因子：IOPV 缺失时盘中项强制 0 且置信度封顶 0.40，不信任当日动态点', () => {
  const hist = mkPremHist(40, () => 17.5);
  const histWithToday = hist.concat([{ d: '2026-12-23', v: 99 }]);
  const etf = {
    ...mkEtfs()[0],
    premiumPct: 20,
    navPremiumPct: 17.5,
    iopvSource: 'nav_fallback',
    quality: { iopvSource: 'nav_fallback' },
    closeIopvPremHist: [{ d: '2026-12-22', v: 18 }],
  };
  const r = engine.computeForecastV2Model(mkPricedInput({
    hist: histWithToday,
    etfOver: etf,
    analyticsOver: { dynPremHist: histWithToday, kill5d: { asOfDate: '2026-12-23', premiumPercentile120d: 10 } },
    inputOver: { phase: 'pm' },
  }));
  const it = r.items[0];
  assert.equal(it.iopvAvailable, false);
  near(it.premiumPct, 17.5, 1e-9, 'effPrem 回退 navPremiumPct');
  const live = phrEntry(r.live.items[0].factorBreakdown);
  assert.equal(live.meta.iopvAvailable, false);
  assert.equal(live.meta.intradayMissing, true);
  near(live.meta.sIntraday, 0, 1e-9, '盘中超调项强制归零');
  near(live.confidence, 0.40, 1e-4, '置信度封顶 0.40');
  assert.equal(live.meta.historyCutoff, '2026-12-23');
  assert.equal(live.meta.historyDays, 40, '当日动态点不计入历史');
  const open = phrEntry(it.factorBreakdown.open);
  near(open.confidence, 0.40, 1e-4, 'open 同样受 IOPV 缺失封顶');
  assert.equal(open.meta.percentile120d, 100, '分位由 T-1 历史 + 正交当前溢价重算');
});

test('P1 结构因子：暂停申购下跌不再加罚，downAmp 钳位上限 0.72pp，收盘 OU 尾盘支撑 ×0.90', () => {
  const mk = (sgState) => {
    const etfs = mkEtfs().map((e, i) => (i === 0 ? { ...e, premiumPct: 25, sgState, iopvSource: 'eastmoney' } : e));
    const r = engine.computeForecastV2Model(baseInput({
      etfs,
      analytics: { fx: { chg1dPct: 0 }, items: [{ code: '513100' }] },
      qqq1dPct: -2,
      qqqExtended: { available: false },
      nq00y: { available: true, postUsCloseDeltaPct: -3, quoteAt: NOW_SEC - 30 },
      factorConfig: legacyConfig,
    }));
    return r.items[0].factorBreakdown;
  };
  const paused = mk('paused').open.find((x) => x.id === 'premium_structure_ou');
  const normal = mk('open').open.find((x) => x.id === 'premium_structure_ou');
  near(paused.signalPct, normal.signalPct, 1e-9, '暂停申购与普通状态下跌信号一致');
  assert.ok(paused.meta.downAmp <= 0.72 + 1e-9, `downAmp ${paused.meta.downAmp} <= 0.72`);
  assert.equal(paused.meta.downAmp, Math.round(Math.min(0.72, Math.max(0.18,
    paused.meta.premBoost * 0.72 + Math.max(-0.12, 0.14 * paused.meta.zPrem))) * 1e9) / 1e9, 'downAmp 公式');
  assert.equal(paused.meta.ouSupportCloseMult, 0.90);

  const closeE = mk('paused').close.find((x) => x.id === 'premium_structure_ou');
  near(closeE.signalPct, closeE.meta.openSignal + closeE.meta.ouSupport * 0.90, 1e-6, '收盘 OU 支撑加强');
});

test('P1 结构因子：开盘趋势弹性带 0.50pp 死区，弱驱动不误触发弹性', () => {
  const mk = (qqq1dPct) => engine.computeForecastV2Model(baseInput({
    qqq1dPct,
    qqqExtended: { available: false },
    nq00y: { available: false },
    factorConfig: legacyConfig,
  })).items[0].factorBreakdown.open.find((x) => x.id === 'premium_structure_ou');
  const a = mk(0.2);
  const b = mk(0.45);
  near(a.signalPct, b.signalPct, 1e-9, '驱动 <= 0.5 时开盘弹性为零');
  const c = mk(1.45);
  assert.ok(c.signalPct !== a.signalPct, '强驱动恢复开盘弹性');
});

test('P1 组上限：microstructure 超限等比缩放 contributionPct/weightEff 且合计闭合', () => {
  const hist = mkPremHist(40, (i) => (i < 35 ? 24 : 22 - (i - 35) * 0.5));
  const baseCfg = cfgMod;
  const custom = {
    ENGINE_VERSION: baseCfg.ENGINE_VERSION,
    BOUNDS: baseCfg.BOUNDS,
    ENGINE_PARAMS: baseCfg.ENGINE_PARAMS,
    premiumCorridors: baseCfg.premiumCorridors,
    peerSpreadCorridor: baseCfg.peerSpreadCorridor,
    FACTORS: legacyConfig.FACTORS,
    GROUP_CAPS: {
      ...baseCfg.GROUP_CAPS,
      microstructure: { open: [-0.2, 0.2], close: [-0.2, 0.2], live: [-0.2, 0.2] },
    },
  };
  const r = engine.computeForecastV2Model(mkPricedInput({ hist, inputOver: { factorConfig: custom } }));
  const it = r.items[0];
  const micro = it.factorBreakdown.open.filter((e) => e.meta && e.meta.groupCap && e.meta.groupCap.group === 'microstructure');
  assert.ok(micro.length >= 2, '结构+历史两个因子均受组上限约束');
  const rawSum = micro[0].meta.groupCap.rawSum;
  const scale = micro[0].meta.groupCap.scale;
  assert.ok(rawSum > 0.2 && scale > 0 && scale < 1);
  for (const e of micro) {
    assert.equal(e.status, 'capped');
    near(e.meta.groupCap.scale, scale, 1e-9);
    near(e.contributionPct, e.signalPct * e.weightEff, 1e-3);
  }
  near(sumContrib(micro), 0.2, 1e-3, '组贡献总额压到上限');
  near(sumContrib(it.factorBreakdown.open), it.adjEstPct, 0.011, '缩放后仍与锚定前合计闭合');
});

test('P1 双擎：强隔夜同向低量衰减 0.60，弱驱动/放量日不衰减', () => {
  const strong = engine.computeForecastV2Model(baseInput({
    qqq1dPct: -1.3,
    qqqExtended: { available: true, session: 'after', extDeltaPct: -0.37, extTs: NOW_SEC - 60, extVolume: 0, usTradeDate: '2026-12-22', regChgPct: -1.3, regPrice: 500 },
    nq00y: { available: true, postUsCloseDeltaPct: -0.30, quoteAt: NOW_SEC - 30 },
  }));
  assert.equal(strong.sources.strongTrendSameDirDamped, true);
  near(strong.sources.fusedPostDeltaPct, Math.round(strong.sources.fusedRawPostDeltaPct * 0.60 * 100) / 100, 1e-9);
  const e = strong.items[0].factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
  assert.equal(e.weightBase, 0.60);
  assert.equal(e.status, 'damped');
  assert.equal(e.meta.dampedBy, 'same_dir_strong');

  const mild = engine.computeForecastV2Model(baseInput({
    qqq1dPct: 0.3,
    qqqExtended: { available: true, session: 'after', extDeltaPct: 0.10, extTs: NOW_SEC - 60, extVolume: 0, usTradeDate: '2026-12-22', regChgPct: 0.3, regPrice: 500 },
    nq00y: { available: true, postUsCloseDeltaPct: 0.08, quoteAt: NOW_SEC - 30 },
  }));
  assert.equal(mild.sources.strongTrendSameDirDamped, false);
  assert.equal(mild.items[0].factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext').weightBase, 1.0);

  const liquid = engine.computeForecastV2Model(baseInput({
    qqq1dPct: -1.3,
    qqqExtended: { available: true, session: 'after', extDeltaPct: -0.37, extTs: NOW_SEC - 60, extVolume: 200000, usTradeDate: '2026-12-22', regChgPct: -1.3, regPrice: 500 },
    nq00y: { available: true, postUsCloseDeltaPct: -0.30, quoteAt: NOW_SEC - 30 },
  }));
  assert.equal(liquid.sources.strongTrendSameDirDamped, false);
  assert.equal(liquid.items[0].factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext').weightBase, 1.0);
});

test('P1 历史因子：弱驱动关闭同类漂移与超跌修复，强驱动恢复', () => {
  const histAnalog = mkPremHist(40, (i) => [17.6, 17.8, 18.0][i % 3]);
  const weak = engine.computeForecastV2Model(mkPricedInput({
    hist: histAnalog,
    inputOver: { qqq1dPct: 0.2, qqqExtended: { available: false }, nq00y: { available: false } },
  }));
  const eWeak = phrEntry(weak.items[0].factorBreakdown.open);
  near(eWeak.meta.analogDriverMult, 0, 1e-9);
  near(eWeak.meta.sAnalog, 0, 1e-9);
  assert.equal(eWeak.status, 'inactive');
  const strong = engine.computeForecastV2Model(mkPricedInput({ hist: histAnalog }));
  const eStrong = phrEntry(strong.items[0].factorBreakdown.open);
  near(eStrong.meta.analogDriverMult, 1, 1e-9);
  near(eStrong.meta.sAnalog, 0.09, 1e-6);

  const histOversold = mkPremHist(40, (i) => (i < 35 ? 24 : 22 - (i - 35) * 0.5));
  const weakOs = engine.computeForecastV2Model(mkPricedInput({
    hist: histOversold,
    inputOver: { qqq1dPct: 0.3, qqqExtended: { available: false }, nq00y: { available: false } },
  }));
  const eOs = phrEntry(weakOs.items[0].factorBreakdown.open);
  assert.equal(eOs.meta.oversold, false);
  near(eOs.meta.sSlope, 0, 1e-9);
  const strongOs = engine.computeForecastV2Model(mkPricedInput({ hist: histOversold }));
  assert.equal(phrEntry(strongOs.items[0].factorBreakdown.open).meta.oversold, true);
});

test('P1 161130：按自身 20 日均额与进度计算预期成交额和置信度 [0.45, 1.0]', () => {
  const q = makeQuote({ turnoverYi: 0.06 });
  const cfg = factors.findLofFactorCfg();
  const ctx = factors.resolveLof161130Context({
    quote: q.quote, samples: [], bjtDate: q.bjtDate, bjtMin: 720, phase: 'am', tradedToday: true,
    nowMs: q.nowMs, avg20AmtYi: 0.3, factorCfg: cfg,
  });
  const expected = Math.max(0.02, 0.3 * Math.max(0.15, factors.elapsedTradingMin(720) / 240));
  const conf = Math.min(1, Math.max(0.45, Math.sqrt(0.06 / expected)));
  near(ctx.expectedAmtYi, Math.round(expected * 1000) / 1000, 1e-3);
  near(ctx.avg20AmtYi, 0.3, 1e-9);
  near(ctx.confidence, Math.round(conf * 1000) / 1000, 1e-3);

  const low = factors.resolveLof161130Context({
    quote: { ...q.quote, turnoverYi: 0.05 }, samples: [], bjtDate: q.bjtDate, bjtMin: 600, phase: 'am', tradedToday: true,
    nowMs: q.nowMs, avg20AmtYi: 2.0, factorCfg: cfg,
  });
  assert.equal(low.confidence, 0.45, '置信度下限 0.45');
});

test('P2 停牌边界：10:30（bjtMin=630）三只核心 ETF 均判 pendingResume，10:35 才判全天停牌', () => {
  const etfMod = require('../lib/etf');
  const input = (bjtMin) => ({
    sp: { tradeStatus: 6, prevClose: 1.5, price: 1.5, volLots: 0 },
    kline: [{ d: '2026-12-22', v: 1.5, volLots: 1000, amtYi: 1.2 }],
    trends: null,
    tickHist: [],
    peerLatestTradedDate: '2026-12-22',
    bjtDate: '2026-12-23',
    bjtMin,
    isWeekday: true,
  });
  for (const bjtMin of [630, 634]) {
    const h = etfMod.detectEtfHalt(input(bjtMin));
    assert.equal(h.halted, false, `bjtMin ${bjtMin} 不锁 0%`);
    assert.equal(h.pendingResume, true, `bjtMin ${bjtMin} pendingResume`);
    assert.equal(h.haltType, 'morning_halt');
  }
  const late = etfMod.detectEtfHalt(input(635));
  assert.equal(late.halted, true);
  assert.equal(late.pendingResume, false);
});

// ===== 溢价走廊与杀溢价回归专版 =====
const corridorEntry = (entries) => entries.find((x) => x.id === 'premium_corridor_reversion');
const highBetaEntry = (entries) => entries.find((x) => x.id === 'high_premium_beta');
const peerEntry = (entries) => entries.find((x) => x.id === 'peer_spread_100_300');
function mkEtfPrem(code, prem, over = {}) {
  const base = mkEtfs().find((e) => e.code === code);
  return { ...base, premiumPct: prem, iopvSource: 'eastmoney', quality: { iopvSource: 'eastmoney' }, ...over };
}
function corridorInput({ p513100, p513300, p159509 = 27.5, driver = 1.0, fx = 0, etfOver513100 = {}, etfOver513300 = {}, ...inputOver } = {}) {
  return baseInput({
    etfs: [
      mkEtfPrem('513100', p513100, etfOver513100),
      mkEtfPrem('513300', p513300, etfOver513300),
      mkEtfPrem('159509', p159509),
    ],
    analytics: { fx: { chg1dPct: fx }, items: [] },
    qqqDate: '2026-12-22',
    qqq1dPct: driver,
    qqqExtended: { available: false },
    nq00y: { available: false },
    ...inputOver,
  });
}

test('走廊因子：国泰 20.5% 触天花板向 18% 杀回，华夏 18.6% 触天花板向 15.8% 杀回', () => {
  const r = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.6 }));
  const e100 = corridorEntry(r.items.find((x) => x.code === '513100').factorBreakdown.open);
  assert.equal(e100.meta.zone, 'ceiling');
  near(e100.signalPct, -0.45 * (20.5 - 18.0), 1e-4, '国泰 kill');
  near(e100.meta.rawKillPp, -1.125, 1e-4);
  assert.equal(e100.meta.downDayDampMult, 1);
  const e300 = corridorEntry(r.items.find((x) => x.code === '513300').factorBreakdown.open);
  assert.equal(e300.meta.zone, 'ceiling');
  near(e300.signalPct, -0.50 * (18.6 - 15.8), 1e-4, '华夏 kill');
  near(e300.signalPct, -1.4, 1e-4);
  assert.equal(e300.meta.targetPremiumPct, 15.8);
  const e159 = corridorEntry(r.items.find((x) => x.code === '159509').factorBreakdown.open);
  assert.equal(e159.meta.zone, 'neutral');
  // 天花板杀溢价下限/上限裁剪
  const rExtreme = engine.computeForecastV2Model(corridorInput({ p513100: 25, p513300: 20 }));
  const eMax = corridorEntry(rExtreme.items.find((x) => x.code === '513100').factorBreakdown.open);
  near(eMax.signalPct, -1.6, 1e-4, 'kill clip max 1.60');
  near(eMax.meta.rawKillPp, -1.6, 1e-4);
});

test('走廊因子：高溢价钝化 Beta 上涨滞涨、下跌抗跌，天板杀溢价在下跌日 ×0.35 不双杀', () => {
  const up = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.05, driver: 1.2 }));
  const itUp = up.items.find((x) => x.code === '513100');
  assert.equal(itUp.effectiveBeta, 0.72);
  near(highBetaEntry(itUp.factorBreakdown.open).signalPct, (0.72 - 1.0) * 1.2, 1e-4, '上涨滞涨负超额');
  assert.equal(highBetaEntry(itUp.factorBreakdown.open).meta.highPremium, true);
  near(corridorEntry(itUp.factorBreakdown.open).signalPct, -0.45 * (20.5 - 18.0), 1e-4, '上涨日满权重杀溢价');

  const down = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.05, driver: -1.3 }));
  const itDown = down.items.find((x) => x.code === '513100');
  assert.equal(itDown.effectiveBeta, 0.62);
  near(highBetaEntry(itDown.factorBreakdown.open).signalPct, (0.62 - 1.0) * -1.3, 1e-4, '下跌抗跌正超额');
  const eKill = corridorEntry(itDown.factorBreakdown.open);
  near(eKill.meta.downDayDampMult, 0.35, 1e-9, '下跌日防重复看空阻尼');
  near(eKill.signalPct, -0.45 * (20.5 - 18.0) * 0.35, 1e-4);
  assert.ok(itDown.rawEstPct > -1.3, '高溢价下跌主基准抗跌，不叠加成暴跌');
  assert.ok(itDown.note.includes('不再叠加双杀看空'), '文案不得再提示双杀');

  const mid = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.05, driver: -0.2 }));
  near(corridorEntry(mid.items.find((x) => x.code === '513100').factorBreakdown.open).meta.downDayDampMult, 1, 1e-9, '平盘/上涨日满权重');
  const trans = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.05, driver: -0.4 }));
  const transMul = corridorEntry(trans.items.find((x) => x.code === '513100').factorBreakdown.open).meta.downDayDampMult;
  assert.ok(transMul > 0.35 && transMul < 1, '下跌阻尼在 -0.3~-0.5 区间连续过渡');
});

test('走廊因子：警示区温和压制且上涨日收盘较开盘回吐；下跌日防重复看空 ×0.45 不倒挂；扩张区与底部修复区温和正贡献', () => {
  const warn = engine.computeForecastV2Model(corridorInput({ p513100: 19.0, p513300: 16.55, driver: 1.0 }));
  const it = warn.items.find((x) => x.code === '513100');
  const eOpen = corridorEntry(it.factorBreakdown.open);
  const eClose = corridorEntry(it.factorBreakdown.close);
  assert.equal(eOpen.meta.zone, 'warn');
  near(eOpen.signalPct, -(0.20 + 0.30 * 0.5) * 0.4, 1e-4, '开盘仅释放 40%');
  near(eClose.signalPct, -(0.20 + 0.30 * 0.5), 1e-4, '收盘完整回吐');
  assert.ok(eClose.signalPct < eOpen.signalPct, '收盘较开盘多回吐');
  assert.ok(eOpen.signalPct < 0 && eOpen.signalPct >= -0.50 - 1e-9);
  assert.ok(eClose.signalPct >= -0.50 - 1e-9 && eClose.signalPct <= -0.20 + 1e-9);

  // 下跌日警示区 ×0.45 阻尼且不比触天花板更重（消除 17.99% 重于 18.01% 的边界倒挂）
  const warnDown = engine.computeForecastV2Model(corridorInput({ p513100: 18.2, p513300: 17.99, driver: -0.72 }));
  const ceilDown = engine.computeForecastV2Model(corridorInput({ p513100: 18.2, p513300: 18.01, driver: -0.72 }));
  const eWarn300 = corridorEntry(warnDown.items.find((x) => x.code === '513300').factorBreakdown.close);
  const eCeil300 = corridorEntry(ceilDown.items.find((x) => x.code === '513300').factorBreakdown.close);
  assert.equal(eWarn300.status, 'damped');
  near(eWarn300.meta.downDayDampMult, 0.45, 1e-9, '下跌日警示区阻尼 0.45');
  assert.ok(eWarn300.signalPct > eCeil300.signalPct, `下跌日警示区不应比天花板扣更重: warn=${eWarn300.signalPct} vs ceil=${eCeil300.signalPct}`);

  const expand = engine.computeForecastV2Model(corridorInput({ p513100: 15.5, p513300: 13.05, driver: 1.2 }));
  const eExpand = corridorEntry(expand.items.find((x) => x.code === '513100').factorBreakdown.open);
  assert.equal(eExpand.meta.zone, 'expand');
  near(eExpand.signalPct, 0.55, 1e-4, '强驱动扩张上限');
  assert.ok(eExpand.signalPct >= 0.25 - 1e-9 && eExpand.signalPct <= 0.55 + 1e-9);

  const repair = engine.computeForecastV2Model(corridorInput({ p513100: 9.0, p513300: 6.5, driver: 0.2 }));
  const eRepair = corridorEntry(repair.items.find((x) => x.code === '513100').factorBreakdown.open);
  assert.equal(eRepair.meta.zone, 'repair');
  assert.ok(eRepair.signalPct >= 0.20 - 1e-9 && eRepair.signalPct <= 0.40 + 1e-9);
});

test('走廊因子：beta 贡献闭合（基础因子 = β_eff·D_pre，高溢价钝化 Beta 独立列示）', () => {
  const r = engine.computeForecastV2Model(corridorInput({ p513100: 19.0, p513300: 16.55, driver: 1.0 }));
  const it = r.items.find((x) => x.code === '513100');
  const entries = it.factorBreakdown.open;
  const baseIds = ['qqq_regular_base', 'overseas_dual_ext', 'fx_usdcny'];
  const baseSum = entries.filter((e) => baseIds.includes(e.id)).reduce((s, e) => s + e.contributionPct, 0);
  const hb = highBetaEntry(entries);
  near(baseSum + hb.contributionPct, it.effectiveBeta * 1.0, 0.011, '基础 + 钝化 Beta = β_eff·D_pre');
  near(sumContrib(entries), it.adjEstPct, 0.011, 'open 合计闭合');
  assert.ok(highBetaEntry(it.factorBreakdown.open) && corridorEntry(it.factorBreakdown.open));
  assert.equal(cfgMod.FACTORS.find((f) => f.id === 'peer_spread_100_300').enabled, false, '静态价差默认关闭防同指数割裂');
});

test('价差因子：默认关闭防同指数割裂；显式启用时国泰-华夏价差 <1.5pp 偏多国泰/偏空华夏，>3.5pp 反向，159509 置 0', () => {
  const peerEnabledCfg = {
    ...cfgMod,
    FACTORS: cfgMod.FACTORS.map((f) => (f.id === 'peer_spread_100_300' ? { ...f, enabled: true } : f)),
  };
  const low = engine.computeForecastV2Model(corridorInput({ p513100: 11.5, p513300: 10.5, factorConfig: peerEnabledCfg }));
  const e100 = peerEntry(low.items.find((x) => x.code === '513100').factorBreakdown.open);
  const e300 = peerEntry(low.items.find((x) => x.code === '513300').factorBreakdown.open);
  const e159 = peerEntry(low.items.find((x) => x.code === '159509').factorBreakdown.open);
  near(e100.meta.spreadPp, 1.0, 1e-9);
  near(e100.signalPct, Math.min(0.22, 0.12 * (2.45 - 1.0)), 1e-4, '国泰 +δ');
  near(e300.signalPct, -Math.min(0.22, 0.12 * (2.45 - 1.0)), 1e-4, '华夏 -δ');
  assert.equal(e159.signalPct, 0);
  assert.equal(e159.meta.excluded, true);

  const high = engine.computeForecastV2Model(corridorInput({ p513100: 17.0, p513300: 12.0, factorConfig: peerEnabledCfg }));
  const h100 = peerEntry(high.items.find((x) => x.code === '513100').factorBreakdown.open);
  const h300 = peerEntry(high.items.find((x) => x.code === '513300').factorBreakdown.open);
  near(h100.signalPct, -0.22, 1e-4, '高价差上限 -0.22');
  near(h300.signalPct, 0.22, 1e-4, '华夏补涨 +0.22');
  assert.equal(h100.meta.zone, 'highSpread');
});

test('走廊因子：严格正交 IOPV 缺失不读 dynamicPremiumPct，不触发高溢价双计；实时天花板警示胶囊', () => {
  const input = corridorInput({
    p513100: 12.0,
    p513300: 10.0,
    etfOver513100: {
      premiumPct: null,
      iopvSource: 'nav_fallback',
      quality: { iopvSource: 'nav_fallback' },
      navPremiumPct: 12.0,
    },
  });
  input.analytics.items = [{ code: '513100', fair: { dynamicPremiumPct: 25.0 } }];
  const r = engine.computeForecastV2Model(input);
  const it = r.items.find((x) => x.code === '513100');
  assert.equal(it.iopvAvailable, false);
  near(it.premiumPct, 12.0, 1e-9);
  near(it.fairDynamicPremiumPct, 25.0, 1e-9);
  near(highBetaEntry(it.factorBreakdown.open).signalPct, 0, 1e-9);
  assert.equal(highBetaEntry(it.factorBreakdown.open).status, 'inactive');
  assert.equal(corridorEntry(it.factorBreakdown.open).meta.zone, 'neutral');

  const breach = engine.computeForecastV2Model(corridorInput({ p513100: 20.5, p513300: 18.6, p159509: 38.5 }));
  const b100 = breach.items.find((x) => x.code === '513100');
  assert.equal(b100.premiumAlert.level, 'ceiling');
  assert.equal(b100.premiumAlert.label, '触20%天花板·防杀溢价');
  assert.ok(b100.premiumAlert.message.includes('历史回落概率 80%'));
  const b300 = breach.items.find((x) => x.code === '513300');
  assert.equal(b300.premiumAlert.label, '触18%天花板·防杀溢价');
  assert.ok(b300.premiumAlert.message.includes('历史回落概率 100%'));
  const b159 = breach.items.find((x) => x.code === '159509');
  assert.equal(b159.premiumAlert.label, '触38%天花板·防杀溢价');
  assert.ok(b159.premiumAlert.message.includes('历史回落概率 63%'));
  const live100 = breach.live.items.find((x) => x.code === '513100');
  assert.equal(live100.premiumAlert.level, 'ceiling');
  assert.equal(live100.effectiveBeta, 0.72);
});

// ===== 成交额区间与盘中 U 型量价拟合因子 =====
test('配置：volume_flow 组上限与 volume_turnover_regime 字段完整', () => {
  assert.deepEqual(cfgMod.GROUP_CAPS.volume_flow, {
    open: [-0.60, 0.55], close: [-0.55, 0.55], live: [-0.50, 0.50],
  });
  const f = cfgMod.FACTORS.find((x) => x.id === 'volume_turnover_regime');
  assert.ok(f, '因子已注册到配置');
  assert.equal(f.group, 'volume_flow');
  assert.equal(f.capGroup, 'volume_flow');
  assert.equal(f.enabled, true);
  assert.deepEqual(f.scenes, ['open', 'close', 'live']);
  assert.equal(f.baseWeight, 0.55);
  assert.deepEqual(f.regimeWeights, { open: 0.55, close: 0.50, live: 0.60 });
  assert.deepEqual(f.thresholds, {
    shrinkRatio: 0.85, expandRatio: 1.25, crowdRatio: 1.80, liveShrinkRatio: 0.72, liveBurst15m: 1.60,
  });
  assert.deepEqual(f.clip, [-0.80, 0.75]);
  assert.equal(f.minHistoryDays, 21);
  assert.ok(typeof factors.getFactor('volume_turnover_regime') === 'function');
});

function mkVolDate(i) {
  const ms = Date.parse('2026-09-01T00:00:00Z') + i * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}
function mkVolHist({ days = 30, baseAmt = 3, lastAmt = 3, lastRetPct = 0 } = {}) {
  const out = [];
  let v = 100;
  for (let i = 0; i < days; i++) {
    if (i > 0) v *= 1 + (i === days - 1 ? lastRetPct / 100 : 0);
    out.push({ d: mkVolDate(i), v: Math.round(v * 1000) / 1000, amtYi: i === days - 1 ? lastAmt : baseAmt });
  }
  return out;
}

test('Layer A 日度场景：缩量上涨/放量大跌/缩量下跌/天量拥挤方向符合 321 日实证', () => {
  const sharpe = (lastAmt, lastRetPct, baseAmt = 2.5) => {
    const hist = mkVolHist({ days: 30, baseAmt, lastAmt, lastRetPct });
    const daily = factors.resolveVolumeDailyHistory(hist, '2026-12-23', 21);
    assert.equal(daily.available, true);
    return factors.computeVolumeDailySignal(daily, cfgMod.FACTORS.find((f) => f.id === 'volume_turnover_regime').thresholds, cfgMod.FACTORS.find((f) => f.id === 'volume_turnover_regime').params);
  };
  // 缩量上涨：ret>0.5%, r20<0.85 → 负修正
  const shrinkUp = sharpe(1.2, 1.0, 2.5);
  assert.equal(shrinkUp.quad, 'shrink_up');
  assert.ok(shrinkUp.sQuad <= -0.25 && shrinkUp.sQuad >= -0.60, `shrink_up ${shrinkUp.sQuad}`);
  assert.ok(shrinkUp.signalPct < 0);
  // 放量大跌：ret<-0.5%, r20>=1.25 → 强正修正
  const scaleDown = sharpe(6, -1.5, 2.5);
  assert.equal(scaleDown.quad, 'scale_down');
  assert.ok(scaleDown.sQuad >= 0.20 && scaleDown.sQuad <= 0.65);
  assert.ok(scaleDown.signalPct > 0.25);
  // 缩量下跌：ret<-0.5%, r20<0.85 → 正修正
  const shrinkDown = sharpe(1.2, -1.0, 2.5);
  assert.equal(shrinkDown.quad, 'shrink_down');
  assert.ok(shrinkDown.sQuad >= 0.18 && shrinkDown.sQuad <= 0.55);
  assert.ok(shrinkDown.signalPct > 0);
  // 天量拥挤：r20>=1.8 且非恐慌跌 → 追加负惩罚
  const crowd = sharpe(5.5, 0.2, 2.5);
  assert.ok(crowd.sCrowd < -0.14, `sCrowd ${crowd.sCrowd}`);
  // 放量大涨：ret>0.5%, r20>=1.25 → 微负
  const scaleUp = sharpe(5.2, 1.0, 2.5);
  assert.equal(scaleUp.quad, 'scale_up');
  assert.ok(scaleUp.sQuad <= -0.15 && scaleUp.sQuad >= -0.45);
});

test('Layer A 引擎：传入历史即产生 volume_turnover_regime 拆解行与白话依据，不改 V1', () => {
  // 30 日历史，前 29 日成交额 2.5 亿，昨日（尾部）1.2 亿且较前日 +1.5% → 缩量上涨
  const hist = mkVolHist({ days: 30, baseAmt: 2.5, lastAmt: 1.2, lastRetPct: 1.5 });
  const etfs = mkEtfs().map((e, i) => (i === 0 ? { ...e, hist } : e));
  const r = engine.computeForecastV2Model(baseInput({ etfs }));
  const e = r.items.find((x) => x.code === '513100').factorBreakdown.open.find((x) => x.id === 'volume_turnover_regime');
  assert.ok(e, 'volume_turnover_regime 行存在');
  assert.equal(e.available, true);
  assert.equal(e.status, 'active');
  assert.equal(e.meta.layer, 'A');
  assert.equal(e.meta.quad, 'shrink_up');
  assert.ok(e.reason.includes('昨额') && e.reason.includes('缩量上涨'), e.reason);
  assert.equal(e.weightBase, 0.55);
  near(e.weightEff, 0.55, 1e-4);
  assert.ok(e.contributionPct < 0);
  // 历史不足 21 日 → 不可用
  const short = mkVolHist({ days: 12, baseAmt: 2.5, lastAmt: 1.2, lastRetPct: 1.5 });
  const rShort = engine.computeForecastV2Model(baseInput({ etfs: mkEtfs().map((e2, i) => (i === 0 ? { ...e2, hist: short } : e2)) }));
  const es = rShort.items.find((x) => x.code === '513100').factorBreakdown.open.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(es.available, false);
  assert.equal(es.signalPct, 0);
});

test('Layer B paceCurve：常规 240 分钟与早盘临停复牌 180 分钟节点与单调性', () => {
  // 常规日：09:30=0, 10:00=0.22, 11:30=0.55, 13:00=0.55（午休）, 14:30=0.80, 15:00=1.00
  near(factors.paceCurve(570, false).progress, 0, 1e-9);
  near(factors.paceCurve(600, false).progress, 0.22, 1e-9);
  near(factors.paceCurve(690, false).progress, 0.55, 1e-9);
  near(factors.paceCurve(780, false).progress, 0.55, 1e-9);
  near(factors.paceCurve(870, false).progress, 0.80, 1e-9);
  near(factors.paceCurve(900, false).progress, 1.00, 1e-9);
  assert.equal(factors.paceCurve(600, false).mode, 'normal_240');
  // 复牌日：10:30=0, 10:35 约 0.0533, 11:00=0.32, 11:30=0.48, 13:30 约 0.6167, 14:30=0.78, 15:00=1
  near(factors.paceCurve(630, true).progress, 0, 1e-9);
  near(factors.paceCurve(660, true).progress, 0.32, 1e-9);
  near(factors.paceCurve(690, true).progress, 0.48, 1e-9);
  near(factors.paceCurve(810, true).progress, 0.48 + 0.30 * 30 / 90, 1e-9);
  near(factors.paceCurve(870, true).progress, 0.78, 1e-9);
  near(factors.paceCurve(900, true).progress, 1.00, 1e-9);
  assert.equal(factors.paceCurve(660, true).mode, 'resumed_180');
  // 单调不减
  for (let m = 570; m <= 900; m += 5) {
    assert.ok(factors.paceCurve(m + 5, false).progress >= factors.paceCurve(m, false).progress);
    if (m >= 630) assert.ok(factors.paceCurve(m + 5, true).progress >= factors.paceCurve(m, true).progress);
  }
});

function mkVolEtfs(histOverride) {
  return mkEtfs().map((e, i) => {
    const hist = histOverride || Array.from({ length: 30 }, (_, k) => ({
      d: '2026-11-' + String((k % 28) + 1).padStart(2, '0'), v: 100 + k * 0.4, amtYi: 3,
    })).map((r, k, arr) => ({ ...r, d: '2026-11-' + String(k + 1).padStart(2, '0') })).slice(0, 30).map((r, k) => ({ ...r, d: k === 29 ? '2026-12-22' : (k === 28 ? '2026-12-21' : r.d), amtYi: k === 29 ? 2.5 : 3 }));
    return { ...e, hist };
  });
}

function mkVolInput({ code = '513100', prem = 8, spot = 0.8, turnoverYi = 4.0, prev15mTurnoverYi = null, bjtMin = 600, phase = 'am', progress = 0.125, extraVolume = {} } = {}) {
  const hist = mkVolHist({ days: 30, baseAmt: 3, lastAmt: 3, lastRetPct: 0.2 });
  const etfs = mkEtfs().map((e) => ({
    ...e,
    premiumPct: prem,
    iopvSource: 'eastmoney',
    quality: { iopvSource: 'eastmoney' },
    chgPct: spot,
    turnoverYi,
    hist,
  }));
  const volumeByCode = {};
  for (const e of etfs) {
    volumeByCode[e.code] = {
      turnoverYi, prev15mTurnoverYi, prev15mBjtMin: prev15mTurnoverYi != null ? bjtMin - 15 : null,
      pendingResume: false, halted: false, resumedFromHalt: false, haltMinutesToday: null, bjtMin,
      ...(e.code === code ? extraVolume : {}),
    };
  }
  return baseInput({
    etfs, volumeByCode, phase, phaseLabel: phase, progress, bjtMin,
    qqq1dPct: 0.2, qqqExtended: { available: false }, nq00y: { available: false },
    preAnchorDeltaPct: 0, lockPreAnchor: false, spotAnchored: true,
  });
}

test('Layer B 引擎：盘中触天花板放量派发负修 vs 未触天花板放量突破正确认（同量额反方向）', () => {
  // 未触天花板（513100 prem 8% < 20%），放量上涨 → 正
  const rNormal = engine.computeForecastV2Model(mkVolInput({ prem: 8, spot: 0.8, turnoverYi: 4.5, bjtMin: 600, progress: 0.125 }));
  const eNormal = rNormal.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(eNormal.available, true);
  assert.equal(eNormal.meta.layer, 'B');
  assert.equal(eNormal.meta.branch, 'expand_breakout');
  assert.ok(eNormal.signalPct > 0.10, `un-ceiling breakout should be positive: ${eNormal.signalPct}`);
  assert.equal(eNormal.meta.touchedCeiling, false);
  assert.ok(eNormal.reason.includes('放量真突破'), eNormal.reason);
  // 同量额但已触天花板（prem 20.5% ≥ 20%）→ 派发负修
  const rCeil = engine.computeForecastV2Model(mkVolInput({ prem: 20.5, spot: 0.8, turnoverYi: 4.5, bjtMin: 600, progress: 0.125 }));
  assert.equal(rCeil.items.find((x) => x.code === '513100').premiumPct, 20.5, 'fixture 溢价应保留 20.5%');
  const eCeil = rCeil.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(eCeil.meta.branch, 'distribute_at_ceiling');
  assert.equal(eCeil.meta.touchedCeiling, true);
  assert.ok(eCeil.signalPct < -0.10, `ceiling distribution should be negative: ${eCeil.signalPct}`);
  assert.ok(eCeil.reason.includes('放量派发'), eCeil.reason);
  assert.ok(eNormal.signalPct * eCeil.signalPct < 0, '同量额在触/未触天花板必须反号');
  // 缩量虚涨（paceRatio < 0.72，上涨）→ 负修
  const rShrinkUp = engine.computeForecastV2Model(mkVolInput({ prem: 8, spot: 1.0, turnoverYi: 0.25, bjtMin: 600, progress: 0.125 }));
  const eShrinkUp = rShrinkUp.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(eShrinkUp.meta.branch, 'shrink_up_fade');
  assert.ok(eShrinkUp.signalPct < -0.08);
  // 缩量微跌 → 正托底
  const rShrinkDn = engine.computeForecastV2Model(mkVolInput({ prem: 8, spot: -0.6, turnoverYi: 0.25, bjtMin: 600, progress: 0.125 }));
  const eShrinkDn = rShrinkDn.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(eShrinkDn.meta.branch, 'shrink_down_support');
  assert.ok(eShrinkDn.signalPct > 0.05);
  // 15m 边际加速度触发放量分支（paceRatio < 1.25 但 burst15m >= 1.60）
  const rBurst = engine.computeForecastV2Model(mkVolInput({ prem: 8, spot: 0.8, turnoverYi: 0.8, prev15mTurnoverYi: 0.1, bjtMin: 600, progress: 0.125 }));
  const eBurst = rBurst.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.ok(eBurst.meta.burst15m > 1.6, `burst15m ${eBurst.meta.burst15m}`);
  assert.equal(eBurst.meta.branch, 'expand_breakout');
});

test('Layer B 安全门控：halted/零成交强制归零；pendingResume/非盘中/刚开盘禁用 Layer B 并平滑回退 Layer A（盘前 live 与 close 零跳变）', () => {
  const getLive = (input, code = '513100') => engine.computeForecastV2Model(input).live.items.find((x) => x.code === code).factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  const zeroCases = [
    ['halted', mkVolInput({ extraVolume: { halted: true } }), 'halted'],
    ['zero_turnover', mkVolInput({ turnoverYi: 0 }), 'zero_turnover'],
    ['missing_turnover', mkVolInput({ turnoverYi: null }), 'zero_turnover'],
  ];
  for (const [label, input, expectStatus] of zeroCases) {
    const e = getLive(input);
    assert.equal(e.available, false, label);
    assert.equal(e.status, expectStatus, label);
    assert.equal(e.signalPct, 0, `${label} signalPct`);
    assert.equal(e.weightEff, 0, `${label} weightEff`);
    assert.equal(e.contributionPct, 0, `${label} contribution`);
  }
  // 构造昨日缩量下跌（Layer A 为正修复），验证 pendingResume / off_session / early_session 平滑沿用 Layer A 且不触发 Layer B
  const shrinkDownHist = mkVolHist({ days: 30, baseAmt: 3.2, lastAmt: 2.5, lastRetPct: -1.5 });
  const mkFallbackInput = (ov) => {
    const inp = mkVolInput(ov);
    inp.etfs = inp.etfs.map((e) => ({ ...e, hist: shrinkDownHist }));
    return inp;
  };
  const fbCases = [
    ['pendingResume', mkFallbackInput({ extraVolume: { pendingResume: true } }), 'pending_resume'],
    ['off_session', mkFallbackInput({ phase: 'pre', progress: 0, bjtMin: 510, spotAnchored: false }), 'off_session'],
    ['early_session', mkFallbackInput({ bjtMin: 575, progress: 5 / 240 }), 'early_session'],
  ];
  for (const [label, input, expectGate] of fbCases) {
    const res = engine.computeForecastV2Model(input);
    const closeE = res.items.find((x) => x.code === '513100').factorBreakdown.close.find((x) => x.id === 'volume_turnover_regime');
    const liveE = res.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
    assert.equal(liveE.available, true, `${label} fallback available`);
    assert.equal(liveE.meta.layer, 'A_fallback', `${label} layer`);
    assert.equal(liveE.meta.gatedLayerB, expectGate, `${label} gatedLayerB`);
    near(liveE.signalPct, closeE.signalPct, 1e-6, `${label} signal matches Layer A`);
    near(liveE.contributionPct, closeE.contributionPct, 1e-6, `${label} contribution matches close`);
    assert.ok(liveE.contributionPct > 0.05, `${label} retains yesterday shrink-down rebound`);
  }
  // 盘前海外增量为 0、无实盘价时：live 应与 close 严格一致（deltaVsClose === 0）
  const preRes = engine.computeForecastV2Model(mkFallbackInput({
    phase: 'pre', phaseLabel: '盘前', progress: 0, bjtMin: 510, spotAnchored: false,
    lof161130: mkLof({ available: false, status: 'off_session', confidence: 0 }),
  }));
  for (const it of preRes.items) {
    const li = preRes.live.items.find((x) => x.code === it.code);
    near(li.adjLivePct, it.adjClosePct, 0.011, `${it.code} pre-open live === close`);
    near(li.deltaVsClose, 0, 0.011, `${it.code} pre-open deltaVsClose === 0`);
  }
});

test('Layer B 复牌日引擎：resumedFromHalt 走 180 分钟 U 型曲线（10:35 进度约 5.3%）', () => {
  const input = mkVolInput({
    prem: 8, spot: 0.8, turnoverYi: 1.8, bjtMin: 635, progress: 65 / 180,
    extraVolume: { resumedFromHalt: true, haltMinutesToday: 60 },
  });
  const r = engine.computeForecastV2Model(input);
  const e = r.live.items.find((x) => x.code === '513100').factorBreakdown.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(e.available, true);
  assert.equal(e.meta.resumeMode, true);
  assert.equal(e.meta.paceMode, 'resumed_180');
  near(e.meta.paceProgress, 0.0533, 0.002);
  assert.ok(e.meta.paceRatio > 1.25);
});

test('groupCaps.volume_flow：封顶生效且 scaled 后仍与贡献闭合', () => {
  const baseCfg = cfgMod;
  const custom = {
    ENGINE_VERSION: baseCfg.ENGINE_VERSION,
    BOUNDS: baseCfg.BOUNDS,
    ENGINE_PARAMS: baseCfg.ENGINE_PARAMS,
    premiumCorridors: baseCfg.premiumCorridors,
    peerSpreadCorridor: baseCfg.peerSpreadCorridor,
    FACTORS: baseCfg.FACTORS,
    GROUP_CAPS: {
      ...baseCfg.GROUP_CAPS,
      volume_flow: { open: [-0.30, 0.30], close: [-0.30, 0.30], live: [-0.30, 0.30] },
    },
  };
  const hist = mkVolHist({ days: 30, baseAmt: 2.5, lastAmt: 6, lastRetPct: -1.5 });
  const etfs = mkEtfs().map((e, i) => (i === 0 ? { ...e, hist } : e));
  const r = engine.computeForecastV2Model(baseInput({ etfs, factorConfig: custom }));
  const e = r.items.find((x) => x.code === '513100').factorBreakdown.open.find((x) => x.id === 'volume_turnover_regime');
  assert.equal(e.status, 'capped');
  assert.ok(e.meta.groupCap && e.meta.groupCap.group === 'volume_flow');
  assert.ok(e.meta.groupCap.rawSum > 0.30, `rawSum ${e.meta.groupCap.rawSum}`);
  assert.ok(e.meta.groupCap.scale > 0 && e.meta.groupCap.scale < 1);
  near(e.contributionPct, 0.30, 1e-3);
  near(e.contributionPct, e.signalPct * e.weightEff, 1e-3);
  assert.ok(e.contributionPct <= 0.30 + 0.001);
});

// ===== 美股休市日境内独立定价模式 =====
const XMAS_NOW_SEC = Math.floor(Date.parse('2026-12-25T02:00:00Z') / 1000); // 北京 12-25 10:00

function staleUsSources(nowSec, over = {}) {
  return {
    qqqExtended: {
      available: true, session: 'after', extDeltaPct: -0.37, extTs: nowSec - 12 * 3600 - 60, extVolume: 0,
      usTradeDate: '2026-12-24', regChgPct: 1.2, regPrice: 500,
    },
    nq00y: { available: true, postUsCloseDeltaPct: 0.28, quoteAt: nowSec - 12 * 3600 - 30, price: 21000, chgPct: 0.3 },
    ...over,
  };
}

test('休市模式配置：staleThresholdSec 7200 / 权重覆写 / progress^0.70 / 半宽 0.85 单一来源', () => {
  const h = cfgMod.usHolidayMode;
  assert.equal(h.staleThresholdSec, 7200);
  assert.deepEqual(h.factorWeightOverrides, {
    overseas_dual_ext: 0,
    lof_161130_anchor: { corePendingResume: 0.55, intradayNormal: 0.45 },
    premium_corridor_reversion: 1.0,
    peer_spread_100_300: 1.0,
    volume_turnover_regime: 0.75,
  });
  assert.equal(h.liveSpotExponent, 0.70);
  assert.equal(h.closeHalfWidthScale, 0.85);
});

test('圣诞 12-25：半日市刚收盘 + 双源 >12h 无新报价 → 休市模式，夜盘/NQ00Y 权重 0，161130 提权', () => {
  const src = staleUsSources(XMAS_NOW_SEC);
  const r = engine.computeForecastV2Model(baseInput({
    bjtDate: '2026-12-25',
    prevCnTradeDate: '2026-12-24',
    qqqDate: '2026-12-24',
    qqq1dPct: 1.2,
    nowSec: XMAS_NOW_SEC,
    isWeekday: true,
    ...src,
  }));
  assert.equal(r.usHolidayClosed, true);
  assert.equal(r.pricingMode, 'us_holiday_onshore_solo');
  assert.equal(r.regBasePricedIn, false);
  assert.ok(r.sources.qqqExtended.absAgeSec > 12 * 3600, `qqq absAge ${r.sources.qqqExtended.absAgeSec}`);
  assert.ok(r.sources.nq00y.absAgeSec > 12 * 3600, `nq absAge ${r.sources.nq00y.absAgeSec}`);
  assert.equal(r.sources.qqqExtended.active, false);
  assert.equal(r.sources.qqqExtended.status, 'holiday_closed');
  assert.equal(r.sources.qqqExtended.weight, 0);
  assert.equal(r.sources.nq00y.active, false);
  assert.equal(r.sources.nq00y.status, 'holiday_closed');
  assert.equal(r.sources.nq00y.weight, 0);
  assert.equal(r.sources.fusedPostDeltaPct, 0);
  near(r.driverPrePct, 1.2, 1e-4, '常规收盘基准保留');

  const it = r.items[0];
  const baseOpen = it.factorBreakdown.open.find((x) => x.id === 'qqq_regular_base');
  assert.equal(baseOpen.status, 'active');
  assert.equal(baseOpen.weightBase, 1);
  assert.equal(baseOpen.weightEff, 1);
  near(baseOpen.signalPct, it.beta * 1.2, 1e-4);
  const extOpen = it.factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
  assert.equal(extOpen.status, 'holiday_closed');
  assert.equal(extOpen.weightBase, 0);
  assert.equal(extOpen.weightEff, 0);
  assert.equal(extOpen.signalPct, 0);
  assert.equal(extOpen.contributionPct, 0);
  const lofOpen = it.factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(lofOpen.status, 'holiday_boosted');
  assert.equal(lofOpen.weightBase, 0.45);
  near(lofOpen.weightEff, 0.45 * 0.8, 1e-4, '休市 161130 提权 weightEff');
  assert.ok(/休市提权/.test(lofOpen.reason), lofOpen.reason);
  near(r.sources.lof161130.weightEff, lofOpen.weightEff, 1e-4);
  assert.equal(it.factorBreakdown.close.find((x) => x.id === 'overseas_dual_ext').status, 'holiday_closed');
  assert.equal(it.factorBreakdown.close.find((x) => x.id === 'qqq_regular_base').status, 'active');
  near(sumContrib(it.factorBreakdown.open), it.adjEstPct, 0.011, '休市 open closure');
  near(sumContrib(it.factorBreakdown.close), it.adjClosePct, 0.011, '休市 close closure');
});

test('圣诞临停 09:30-10:30：核心三只 pendingResume → 161130 权重 0.45 + 临停提权 0.55', () => {
  const r = engine.computeForecastV2Model(baseInput({
    bjtDate: '2026-12-25',
    prevCnTradeDate: '2026-12-24',
    qqqDate: '2026-12-24',
    qqq1dPct: 1.2,
    nowSec: XMAS_NOW_SEC,
    isWeekday: true,
    phase: 'am',
    phaseLabel: '盘中',
    progress: 0.125,
    haltMap: {
      '513100': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '513300': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
      '159509': { halted: false, pendingResume: true, haltType: 'morning_halt', haltLabel: '10:30复牌' },
    },
    ...staleUsSources(XMAS_NOW_SEC),
  }));
  assert.equal(r.usHolidayClosed, true);
  for (const scene of ['open']) {
    for (const it of r.items) {
      const e = it.factorBreakdown[scene].find((x) => x.id === 'lof_161130_anchor');
      assert.equal(e.status, 'holiday_boosted', `${it.code} ${scene}`);
      assert.equal(e.weightBase, 0.55);
      near(e.weightEff, 0.55 * 0.8, 1e-4, `${it.code} 临停提权 weightEff`);
    }
  }
  for (const it of r.live.items) {
    const e = it.factorBreakdown.find((x) => x.id === 'lof_161130_anchor');
    assert.equal(e.weightBase, 0.55);
    near(e.weightEff, 0.55 * 0.8, 1e-4);
  }
});

test('美股连休：effQqqDate < prevCnTradeDate → qqq_regular_base 已定价权重 0，纯境内因子定价', () => {
  const nowSec = Math.floor(Date.parse('2026-12-28T02:00:00Z') / 1000); // 北京 12-28 10:00
  const r = engine.computeForecastV2Model(baseInput({
    bjtDate: '2026-12-28',
    prevCnTradeDate: '2026-12-25',
    qqqDate: '2026-12-24',
    qqq1dPct: 1.2,
    nowSec,
    isWeekday: true,
    ...staleUsSources(nowSec),
  }));
  assert.equal(r.usHolidayClosed, true);
  assert.equal(r.pricingMode, 'us_holiday_onshore_solo');
  assert.equal(r.regBasePricedIn, true);
  assert.equal(r.driverPrePct, 0);
  assert.equal(r.qqq1dPct, 1.2, '原始 QQQ 隔夜展示值保留');
  for (const it of r.items) {
    const baseOpen = it.factorBreakdown.open.find((x) => x.id === 'qqq_regular_base');
    assert.equal(baseOpen.status, 'priced_in');
    assert.equal(baseOpen.weightBase, 0);
    assert.equal(baseOpen.weightEff, 0);
    assert.equal(baseOpen.signalPct, 0);
    assert.equal(baseOpen.contributionPct, 0);
    const extOpen = it.factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
    assert.equal(extOpen.status, 'holiday_closed');
    assert.equal(extOpen.weightBase, 0);
    assert.equal(extOpen.contributionPct, 0);
    assert.equal(it.factorBreakdown.open.find((x) => x.id === 'premium_corridor_reversion').weightBase, 1);
    const peerOpen = it.factorBreakdown.open.find((x) => x.id === 'peer_spread_100_300');
    if (peerOpen) assert.equal(peerOpen.weightBase, 1);
    const volOpen = it.factorBreakdown.open.find((x) => x.id === 'volume_turnover_regime');
    if (volOpen) assert.equal(volOpen.weightBase, 0.75);
    const lofOpen = it.factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
    assert.equal(lofOpen.status, 'holiday_boosted');
    assert.equal(lofOpen.weightBase, 0.45);
    assert.ok(lofOpen.contributionPct > 0, '境内 161130 主导正贡献');
    near(sumContrib(it.factorBreakdown.open), it.adjEstPct, 0.011, '连休 open closure');
    near(sumContrib(it.factorBreakdown.close), it.adjClosePct, 0.011, '连休 close closure');
  }
});

test('常规美股交易日双源新鲜 <2h：dual_engine 零回归，权重与新鲜度保持原逻辑', () => {
  const r = engine.computeForecastV2Model(baseInput());
  assert.equal(r.usHolidayClosed, false);
  assert.equal(r.pricingMode, 'dual_engine');
  assert.equal(r.regBasePricedIn, false);
  assert.equal(r.sources.qqqExtended.active, true);
  assert.equal(r.sources.nq00y.active, true);
  assert.ok(r.sources.qqqExtended.absAgeSec <= 7200);
  assert.ok(r.sources.nq00y.absAgeSec <= 7200);
  assert.ok(r.sources.qqqExtended.weight > 0);
  assert.ok(r.sources.nq00y.weight > 0);
  assert.equal(r.items[0].factorBreakdown.open.find((x) => x.id === 'qqq_regular_base').weightBase, 1);
  const lofOpen = r.items[0].factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(lofOpen.weightBase, 0.34);
  assert.notEqual(lofOpen.status, 'holiday_boosted');
  const extOpen = r.items[0].factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
  assert.notEqual(extOpen.status, 'holiday_closed');
  assert.equal(extOpen.weightBase, 1);
});

test('周末边界：不激活休市模式、不抹掉周五常规收盘；超 2h 夜盘/期货按休市冻结', () => {
  const weekendNow = Math.floor(Date.parse('2026-12-26T02:00:00Z') / 1000); // 北京周六 10:00
  const r = engine.computeForecastV2Model(baseInput({
    bjtDate: '2026-12-26',
    prevCnTradeDate: '2026-12-25',
    qqqDate: '2026-12-25',
    qqq1dPct: -0.8,
    nowSec: weekendNow,
    isWeekday: false,
    ...staleUsSources(weekendNow, {
      qqqExtended: {
        available: true, session: 'after', extDeltaPct: -0.37, extTs: weekendNow - 12 * 3600 - 60, extVolume: 0,
        usTradeDate: '2026-12-25', regChgPct: -0.8, regPrice: 500,
      },
    }),
  }));
  assert.equal(r.usHolidayClosed, false);
  assert.equal(r.pricingMode, 'dual_engine');
  assert.equal(r.regBasePricedIn, false);
  assert.equal(r.sources.qqqExtended.active, false);
  assert.equal(r.sources.qqqExtended.weight, 0);
  assert.equal(r.sources.qqqExtended.status, 'holiday_closed');
  assert.equal(r.sources.nq00y.active, false);
  assert.equal(r.sources.nq00y.weight, 0);
  assert.equal(r.sources.nq00y.status, 'holiday_closed');
  near(r.driverPrePct, -0.8, 1e-4, '周五常规收盘保留');
  const it = r.items[0];
  const baseOpen = it.factorBreakdown.open.find((x) => x.id === 'qqq_regular_base');
  assert.equal(baseOpen.status, 'active');
  assert.equal(baseOpen.weightBase, 1);
  near(baseOpen.signalPct, it.beta * -0.8, 1e-4);
  const lofOpen = it.factorBreakdown.open.find((x) => x.id === 'lof_161130_anchor');
  assert.equal(lofOpen.weightBase, 0.34, '周末不触发休市提权');
  const extOpen = it.factorBreakdown.open.find((x) => x.id === 'overseas_dual_ext');
  assert.notEqual(extOpen.status, 'holiday_closed');
  assert.equal(extOpen.signalPct, 0);
  assert.equal(extOpen.contributionPct, 0);
});

test('时间戳缺失判冻结：extTs/quoteAt 为 null → 休市且权重 0（修复 lagSec≈0 误判新鲜）', () => {
  const r = engine.computeForecastV2Model(baseInput({
    bjtDate: '2026-12-25',
    prevCnTradeDate: '2026-12-24',
    qqqDate: '2026-12-24',
    nowSec: XMAS_NOW_SEC,
    isWeekday: true,
    qqqExtended: { available: true, session: 'after', extDeltaPct: -0.37, extTs: null, extVolume: 0, usTradeDate: '2026-12-24', regChgPct: 1.2, regPrice: 500 },
    nq00y: { available: true, postUsCloseDeltaPct: 0.28, quoteAt: null, price: 21000, chgPct: 0.3 },
  }));
  assert.equal(r.usHolidayClosed, true);
  assert.equal(r.sources.qqqExtended.absAgeSec, null);
  assert.equal(r.sources.nq00y.absAgeSec, null);
  assert.equal(r.sources.qqqExtended.active, false);
  assert.equal(r.sources.nq00y.active, false);
  assert.equal(r.sources.qqqExtended.weight, 0);
  assert.equal(r.sources.nq00y.weight, 0);
});

test('休市参数：实价锚 progress^0.70、收盘半宽较常规日 -15%', () => {
  const holidayInput = baseInput({
    bjtDate: '2026-12-25',
    prevCnTradeDate: '2026-12-24',
    qqqDate: '2026-12-24',
    qqq1dPct: 1.2,
    nowSec: XMAS_NOW_SEC,
    isWeekday: true,
    progress: 0.5,
    spotAnchored: true,
    ...staleUsSources(XMAS_NOW_SEC),
  });
  const rHoliday = engine.computeForecastV2Model(holidayInput);
  const spotH = rHoliday.live.items[0].factorBreakdown.find((x) => x.id === 'spot_price_anchor');
  near(spotH.weightEff, Math.pow(0.5, 0.70), 1e-4, '休市 progress^0.70');
  assert.ok(/progress\^0.7/.test(spotH.reason), spotH.reason);

  const normalInput = baseInput({ progress: 0.5, spotAnchored: true });
  const rNormal = engine.computeForecastV2Model(normalInput);
  const spotN = rNormal.live.items[0].factorBreakdown.find((x) => x.id === 'spot_price_anchor');
  near(spotN.weightEff, Math.pow(0.5, 0.85), 1e-4, '常规 progress^0.85');

  const noOverridesCfg = { ...cfgMod, usHolidayMode: { ...cfgMod.usHolidayMode, factorWeightOverrides: {} } };
  const rH = engine.computeForecastV2Model(baseInput({ ...holidayInput, factorConfig: noOverridesCfg }));
  const rW = engine.computeForecastV2Model(baseInput({ ...holidayInput, factorConfig: noOverridesCfg, isWeekday: false }));
  assert.equal(rH.usHolidayClosed, true);
  assert.equal(rW.usHolidayClosed, false);
  for (let i = 0; i < rH.items.length; i++) {
    near(rH.items[i].closeHalfPct, rW.items[i].closeHalfPct * 0.85, 0.02, `${rH.items[i].code} closeHalf -15%`);
  }
});

// ===== 汇总 =====
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
