'use strict';

/**
 * 美联储降息 / 加息与货币政策路径监控：
 *   1. 政策利率与资金锚：EFFR (DFF)、目标区间 (DFEDTARL/DFEDTARU)、SOFR、IORB
 *   2. 市场降/加息定价：Yahoo 30天联邦基金期货 (ZQ=F)、FRED 短端曲线 (DGS1MO/3MO/6MO/1/2/10)
 *   3. 双重使命（通胀 + 就业）：T5YIE、T10YIE、T5YIFR、PCEPILFE (核心PCE同比)、ICSA (初请)、UNRATE (失业率)
 *   4. 与 QQQ 联动：2Y 美债 vs EFFR vs QQQ 历史对比
 *
 * 30 分钟 TTL，内存 + SQLite kv('fed') 双层缓存，失败降级旧快照。
 */

const { fetchFred } = require('./liquidity');
const { fetchYahooOhlc } = require('./cta');
const { getDailyBars } = require('./data/market-hub');
const { round, mapPool, analyzeSeries } = require('./leading');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');
const { SAHM_RULE } = require('./strategies/macro-thresholds');

const KV_KEY = 'fed';
const TTL_MS = 30 * 60 * 1000;

const FRED_SERIES = [
  { id: 'DFF', days: 730 },
  { id: 'DFEDTARU', days: 365 },
  { id: 'DFEDTARL', days: 365 },
  { id: 'SOFR', days: 365 },
  { id: 'IORB', days: 365 },
  { id: 'DGS1MO', days: 365 },
  { id: 'DGS3MO', days: 365 },
  { id: 'DGS6MO', days: 365 },
  { id: 'DGS1', days: 365 },
  { id: 'DGS2', days: 730 },
  { id: 'DGS10', days: 730 },
  { id: 'T5YIE', days: 730 },
  { id: 'T10YIE', days: 730 },
  { id: 'T5YIFR', days: 730 },
  { id: 'PCEPILFE', days: 900 },
  { id: 'CPIAUCSL', days: 900 },
  { id: 'CPILFESL', days: 900 },
  { id: 'PPIFIS', days: 900 },
  { id: 'PAYEMS', days: 900 },
  { id: 'CES0500000003', days: 900 },
  { id: 'ICSA', days: 730 },
  { id: 'UNRATE', days: 900 },
];

function calcYoySeries(rows) {
  if (!rows || rows.length < 13) return [];
  const out = [];
  for (let i = 12; i < rows.length; i++) {
    const prev = rows[i - 12].v;
    if (prev > 0) {
      out.push({ d: rows[i].d, v: round((rows[i].v / prev - 1) * 100, 2) });
    }
  }
  return out;
}

function calcMomDiffSeries(rows) {
  if (!rows || rows.length < 2) return [];
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    out.push({ d: rows[i].d, v: round(rows[i].v - rows[i - 1].v, 1) });
  }
  return out;
}

/** 萨姆规则（Sahm Rule）：近 3 个月失业率均值 − 过去 12 个月 3M 均值的最低点 ≥ 0.50pp 触发衰退预警 */
function calcSahmRule(unrateRows) {
  if (!Array.isArray(unrateRows) || unrateRows.length < 15) return null;
  const ma3 = [];
  for (let i = 2; i < unrateRows.length; i++) {
    const avg = (unrateRows[i].v + unrateRows[i - 1].v + unrateRows[i - 2].v) / 3;
    ma3.push({ d: unrateRows[i].d, v: avg });
  }
  if (ma3.length < 13) return null;
  const latest = ma3[ma3.length - 1];
  const prior12 = ma3.slice(-13, -1).map((x) => x.v);
  const min12 = Math.min(...prior12);
  const value = round(latest.v - min12, 2);
  return {
    asOf: latest.d,
    ma3: round(latest.v, 2),
    min12: round(min12, 2),
    value,
    threshold: SAHM_RULE.RECESSION_TRIGGER_PP,
    triggered: value >= SAHM_RULE.RECESSION_TRIGGER_PP,
  };
}

/** 低频宏观序列（月度/周度）分析：不套用日频 sqrt(252) 年化波动率 */
function analyzeMacroSeries(key, label, category, rows, digits = 2, note = '', freq = 'monthly') {
  const stat = analyzeSeries(key, label, category, rows, digits, note);
  if (!stat) return null;
  return { ...stat, freq, annVol20: null };
}

function buildFedVerdict({ effr, zqImplied, spread1yBp, spread2yBp, t5yie, corePceYoy, cpiYoy, coreCpiYoy, icsa4w, unrate, nfpMom, sahm }) {
  // 1. 市场期货与短端定价（综合 1Y/2Y − EFFR 与 ZQ 隐含利率）
  let s1 = '按兵不动定价', t1 = 'flat', cutBias = 0;
  const zqDiffBp = zqImplied != null && effr != null ? Math.round((zqImplied - effr) * 100) : null;
  const curveBp = spread2yBp != null ? spread2yBp : spread1yBp;
  if ((curveBp != null && curveBp <= -35) || (zqDiffBp != null && zqDiffBp <= -20)) {
    s1 = '强降息定价'; t1 = 'up'; cutBias += 2;
  } else if ((curveBp != null && curveBp <= -12) || (spread1yBp != null && spread1yBp <= -15) || (zqDiffBp != null && zqDiffBp <= -8)) {
    s1 = '温和降息预期'; t1 = 'up'; cutBias += 1;
  } else if ((curveBp != null && curveBp >= 20) || (zqDiffBp != null && zqDiffBp >= 15)) {
    s1 = '加息 / 再紧缩定价'; t1 = 'down'; cutBias -= 2;
  }
  const sp1Text = spread1yBp == null ? '' : ` · 1Y−EFFR ${spread1yBp > 0 ? '+' : ''}${spread1yBp}bp`;
  const c1 = {
    key: 'pricing',
    title: '1. 期货与 1Y/2Y 政策定价',
    status: s1,
    tone: t1,
    metric: `ZQ隐含 ${zqImplied == null ? '--' : zqImplied.toFixed(2) + '%'}（${zqDiffBp == null ? '--' : (zqDiffBp > 0 ? '+' : '') + zqDiffBp + 'bp'}） · 2Y−EFFR ${spread2yBp == null ? '--' : (spread2yBp > 0 ? '+' : '') + spread2yBp + 'bp'}${sp1Text}`,
    rule: '2Y−EFFR ≤ −12bp / 1Y−EFFR ≤ −15bp 或期货隐含降息 ≥ 8bp 定价降息；≥ +20bp 定价加息',
  };

  // 2. 通胀约束
  let s2 = '通胀可控', t2 = 'up';
  const pceVal = corePceYoy?.latest ?? null;
  const cpiVal = cpiYoy?.latest ?? null;
  const coreCpiVal = coreCpiYoy?.latest ?? null;
  const t5Val = t5yie?.close ?? null;
  if ((pceVal != null && pceVal >= 2.8) || (coreCpiVal != null && coreCpiVal >= 3.0) || (t5Val != null && t5Val >= 2.6)) {
    s2 = '通胀粘性偏高'; t2 = 'down'; cutBias -= 1;
  } else if ((pceVal != null && pceVal <= 2.2) && (coreCpiVal == null || coreCpiVal <= 2.4) && (t5Val == null || t5Val <= 2.3)) {
    s2 = '通胀达标回落'; t2 = 'up'; cutBias += 1;
  } else {
    s2 = '温和去通胀'; t2 = 'warn';
  }
  const c2 = {
    key: 'inflation',
    title: '2. 通胀与预期（双使命 I）',
    status: s2,
    tone: t2,
    metric: `CPI ${cpiVal == null ? '--' : cpiVal.toFixed(2) + '%'} · 核心CPI ${coreCpiVal == null ? '--' : coreCpiVal.toFixed(2) + '%'} · 核心PCE ${pceVal == null ? '--' : pceVal.toFixed(2) + '%'}`,
    rule: '核心PCE ≥ 2.8% 或 核心CPI ≥ 3.0% 约束降息空间；回落至 ≤ 2.2% 打开宽松窗口',
  };

  // 3. 就业降温信号 + 萨姆规则衰退识别（区分「预防性降息」vs「衰退式降息」）
  let s3 = '就业稳健', t3 = 'flat';
  const icsaVal = icsa4w?.latestK ?? null;
  const urVal = unrate?.latest ?? null;
  const nfpVal = nfpMom?.latest ?? null;
  const sahmTriggered = !!(sahm && sahm.triggered);
  const sahmText = sahm && sahm.value != null ? ` · Sahm ${sahm.value >= 0 ? '+' : ''}${sahm.value.toFixed(2)}pp` : '';
  if (sahmTriggered) {
    s3 = '萨姆规则触发 · 衰退预警'; t3 = 'down'; cutBias += 1;
  } else if ((icsaVal != null && icsaVal >= 240) || (urVal != null && urVal >= 4.4) || (nfpVal != null && nfpVal < 80)) {
    s3 = '就业温和降温'; t3 = 'warn'; cutBias += 1;
  } else if (icsaVal != null && icsaVal <= 210 && (urVal == null || urVal <= 4.0)) {
    s3 = '就业韧性强'; t3 = 'warn';
  }
  const c3 = {
    key: 'labor',
    title: '3. 就业与萨姆规则（双使命 II）',
    status: s3,
    tone: t3,
    metric: `非农 ${nfpVal == null ? '--' : (nfpVal > 0 ? '+' : '') + nfpVal.toFixed(0) + 'K'} · 失业率 ${urVal == null ? '--' : urVal.toFixed(1) + '%'} · 初请 ${icsaVal == null ? '--' : icsaVal.toFixed(1) + 'K'}${sahmText}`,
    rule: `Sahm ≥ +${SAHM_RULE.RECESSION_TRIGGER_PP.toFixed(2)}pp 触发衰退式降息预警（防盈利杀）；非农 < 80K / 初请 ≥ 240K / 失业率 ≥ 4.4% 倒逼降息`,
  };

  // 4. 政策利率与资金锚
  const dgs2Val = spread2yBp != null && effr != null ? round(effr + spread2yBp / 100, 2) : null;
  let s4 = '限制性高位', t4 = 'warn';
  if (effr != null && effr <= 3.0) { s4 = '中性偏宽松'; t4 = 'up'; }
  else if (effr != null && effr >= 4.5) { s4 = '高利率限制区'; t4 = 'warn'; }
  const c4 = {
    key: 'stance',
    title: '4. 当前政策利率水位',
    status: s4,
    tone: t4,
    metric: `EFFR ${effr == null ? '--' : effr.toFixed(2) + '%'} · 2Y美债 ${dgs2Val == null ? '--' : dgs2Val.toFixed(2) + '%'}`,
    rule: '对比 EFFR 与 2Y 美债，评估当前处于紧缩尾部还是宽松初期',
  };

  let verdict = '按兵不动 · 观望数据';
  let tone = 'warn';
  if (sahmTriggered) {
    verdict = '衰退式降息预警 · 警惕盈利杀';
    tone = 'down';
  } else if (cutBias >= 2) { verdict = '明确降息周期定价'; tone = 'up'; }
  else if (cutBias === 1) { verdict = '温和偏鸽 · 降息预期'; tone = 'up'; }
  else if (cutBias <= -2) { verdict = '鹰派紧缩 · 加息预警'; tone = 'down'; }
  else if (cutBias === -1) { verdict = '偏鹰维稳 · 推迟降息'; tone = 'warn'; }

  const conclusion = `市场定价（${s1}）、通胀约束（${s2}）、就业端（${s3}）、政策水位（${s4}） → 美联储政策路径判定为「${verdict}」。`;
  return { verdict, tone, cutBias, sahmTriggered, sahm: sahm || null, conclusion, indicators: [c1, c2, c3, c4] };
}

async function collect() {
  const fredResults = await mapPool(FRED_SERIES, 3, async (s) => {
    const rows = await fetchFred(s.id, s.days);
    return { id: s.id, rows: rows.map((r) => ({ d: r.date, v: r.value })) };
  });
  const [zqRes, qqqRes] = await Promise.allSettled([
    fetchYahooOhlc('ZQ=F', '2y').then((candles) => candles.map((c) => ({ d: c.date, v: c.close }))),
    getDailyBars('QQQ', { minRows: 130, range: '2y' }).then((r) => (r.rows || []).map((c) => ({ d: c.date, v: c.close }))),
  ]);

  const fmap = {};
  const errors = [];
  fredResults.forEach((r, idx) => {
    if (r.status === 'fulfilled') fmap[r.value.id] = r.value.rows;
    else errors.push(`FRED ${FRED_SERIES[idx].id}: ${r.reason?.message || r.reason}`);
  });

  const ymap = {};
  if (zqRes.status === 'fulfilled') {
    ymap['ZQ=F'] = zqRes.value;
  } else if (Array.isArray(fmap.DGS3MO) && fmap.DGS3MO.length) {
    // Yahoo ZQ=F 被拦截时以官方 FRED 3M 国债合成隐含期货价格（100 - DGS3MO）无感兜底
    ymap['ZQ=F'] = fmap.DGS3MO.map((r) => ({ d: r.d, v: round(100 - r.v, 3) }));
  } else {
    errors.push(`Yahoo ZQ=F: ${zqRes.reason?.message || zqRes.reason}`);
  }
  if (qqqRes.status === 'fulfilled') ymap.QQQ = qqqRes.value;
  else errors.push(`QQQ: ${qqqRes.reason?.message || qqqRes.reason}`);

  const lastVal = (arr) => (arr && arr.length ? arr[arr.length - 1] : null);
  const effrLast = lastVal(fmap.DFF);
  const effr = effrLast ? round(effrLast.v, 2) : null;
  const tarL = lastVal(fmap.DFEDTARL)?.v ?? null;
  const tarU = lastVal(fmap.DFEDTARU)?.v ?? null;
  const sofr = lastVal(fmap.SOFR)?.v ?? null;
  const iorb = lastVal(fmap.IORB)?.v ?? null;

  const zqRows = ymap['ZQ=F'] || null;
  const zqLast = lastVal(zqRows);
  const zqImplied = zqLast ? round(100 - zqLast.v, 3) : null;
  const zqDiffBp = zqImplied != null && effr != null ? Math.round((zqImplied - effr) * 100) : null;
  const zqCuts25 = zqDiffBp != null ? round(zqDiffBp / 25, 2) : null;

  const dgs1Last = lastVal(fmap.DGS1);
  const dgs2Last = lastVal(fmap.DGS2);
  const spread1yBp = dgs1Last && effr != null ? Math.round((dgs1Last.v - effr) * 100) : null;
  const spread2yBp = dgs2Last && effr != null ? Math.round((dgs2Last.v - effr) * 100) : null;

  // 短端预期曲线
  const curveSpecs = [
    { label: 'EFFR', val: effr },
    { label: '1M', val: lastVal(fmap.DGS1MO)?.v ?? null },
    { label: '3M', val: lastVal(fmap.DGS3MO)?.v ?? null },
    { label: '6M', val: lastVal(fmap.DGS6MO)?.v ?? null },
    { label: '1Y', val: lastVal(fmap.DGS1)?.v ?? null },
    { label: '2Y', val: dgs2Last?.v ?? null },
    { label: '10Y', val: lastVal(fmap.DGS10)?.v ?? null },
  ].map((p) => ({ label: p.label, v: round(p.val, 2) }));

  // 核心 PCE / CPI / 核心 CPI / PPI 同比与非农/时薪/失业率/初请
  const pceYoyRows = calcYoySeries(fmap.PCEPILFE);
  const pceYoyLast = lastVal(pceYoyRows);
  const cpiYoyRows = calcYoySeries(fmap.CPIAUCSL);
  const cpiYoyLast = lastVal(cpiYoyRows);
  const coreCpiYoyRows = calcYoySeries(fmap.CPILFESL);
  const coreCpiYoyLast = lastVal(coreCpiYoyRows);
  const ppiYoyRows = calcYoySeries(fmap.PPIFIS);
  const aheYoyRows = calcYoySeries(fmap.CES0500000003);
  const nfpMomRows = calcMomDiffSeries(fmap.PAYEMS);
  const nfpMomLast = lastVal(nfpMomRows);
  const icsaRows = (fmap.ICSA || []).map((r) => ({ d: r.d, v: round(r.v / 1000, 1) }));
  const icsa4wLatest = icsaRows.length >= 4
    ? round(icsaRows.slice(-4).reduce((a, b) => a + b.v, 0) / 4, 1)
    : lastVal(icsaRows)?.v ?? null;
  const unrateLast = lastVal(fmap.UNRATE);
  const sahm = calcSahmRule(fmap.UNRATE);

  const zqImpliedRows = zqRows ? zqRows.map((r) => ({ d: r.d, v: round(100 - r.v, 3) })) : null;
  const indicators = [
    analyzeSeries('DFF', 'EFFR（有效联邦基金利率）', '政策基准', fmap.DFF, 2, '隔夜政策利率实际成交水平'),
    zqImpliedRows ? analyzeSeries('ZQ_IMPLIED', '联邦基金期货隐含利率（ZQ=F）', '降/加息定价', zqImpliedRows, 3, '100 − 期货价，反映市场对近期 FOMC 会议的利率定价') : null,
    analyzeSeries('DGS2', '2Y 美债收益率（DGS2）', '政策路径锚', fmap.DGS2, 2, '最敏锐反映未来 1–2 年美联储降/加息周期预期的利率锚'),
    analyzeSeries('DGS10', '10Y 美债收益率（DGS10）', '长端折现锚', fmap.DGS10, 2, '科技股估值核心折现率，受政策利率与通胀预期共同驱动'),
    cpiYoyRows.length >= 25 ? analyzeMacroSeries('CPI', '美国 CPI 同比（%）', '通胀实测', cpiYoyRows, 2, '总体消费者物价指数同比（含能源食品），直接影响市场降息预期', 'monthly') : null,
    coreCpiYoyRows.length >= 25 ? analyzeMacroSeries('CORE_CPI', '核心 CPI 同比（%）', '通胀实测', coreCpiYoyRows, 2, '剔除食品与能源的核心 CPI 同比，衡量粘性服务通胀', 'monthly') : null,
    pceYoyRows.length >= 25 ? analyzeMacroSeries('CORE_PCE', '核心 PCE 同比（%）', '通胀实测', pceYoyRows, 2, '美联储官方 2% 通胀目标的法定考核指标', 'monthly') : null,
    ppiYoyRows.length >= 25 ? analyzeMacroSeries('PPI', '美国 PPI 同比（%）', '上游通胀', ppiYoyRows, 2, '生产者出厂价格同比，领先 CPI 反映上游成本传导', 'monthly') : null,
    analyzeSeries('T5YIE', '5Y 盈亏平衡通胀预期（T5YIE）', '通胀预期', fmap.T5YIE, 2, '国债与 TIPS 利差隐含的未来 5 年平均通胀预期'),
    analyzeSeries('T5YIFR', '5Y5Y 远期通胀预期（T5YIFR）', '通胀预期', fmap.T5YIFR, 2, '美联储最关注的长期通胀锚定度指标（目标 ~2.0–2.5%）'),
    nfpMomRows.length >= 25 ? analyzeMacroSeries('NFP', '非农就业新增（千人/月）', '就业月度', nfpMomRows, 0, '每月新增非农就业人数，最重磅的月度就业强弱指标', 'monthly') : null,
    aheYoyRows.length >= 25 ? analyzeMacroSeries('AHE', '平均时薪同比（%）', '薪资通胀', aheYoyRows, 2, '非农私营部门时薪同比，反映工资-物价螺旋压力', 'monthly') : null,
    icsaRows.length >= 25 ? analyzeMacroSeries('ICSA', '初请失业金人数（千人）', '就业高频', icsaRows, 1, '每周就业降温/裁员高频风向标，突破 240K–250K 显著偏鸽', 'weekly') : null,
    fmap.UNRATE?.length >= 25 ? analyzeMacroSeries('UNRATE', '美国失业率（%）', '就业月度', fmap.UNRATE, 1, '萨姆规则与美联储就业使命核心月度指针', 'monthly') : null,
  ].filter(Boolean);

  const t5yieStat = indicators.find((x) => x.key === 'T5YIE');
  const verdict = buildFedVerdict({
    effr,
    zqImplied,
    spread1yBp,
    spread2yBp,
    t5yie: t5yieStat,
    corePceYoy: pceYoyLast ? { latest: pceYoyLast.v } : null,
    cpiYoy: cpiYoyLast ? { latest: cpiYoyLast.v } : null,
    coreCpiYoy: coreCpiYoyLast ? { latest: coreCpiYoyLast.v } : null,
    icsa4w: { latestK: icsa4wLatest },
    unrate: unrateLast ? { latest: round(unrateLast.v, 1) } : null,
    nfpMom: nfpMomLast ? { latest: nfpMomLast.v } : null,
    sahm,
  });

  const qqqHist = (ymap.QQQ || []).slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const effrHist = (fmap.DFF || []).slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const dgs2Hist = (fmap.DGS2 || []).slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const asOf = effrLast?.d || lastVal(fmap.DGS2)?.d || null;

  return {
    generatedAt: new Date().toISOString(),
    asOf,
    verdict,
    policy: {
      effr,
      targetLow: round(tarL, 2),
      targetHigh: round(tarU, 2),
      sofr: round(sofr, 2),
      iorb: round(iorb, 2),
      zqImplied,
      zqDiffBp,
      zqCuts25,
      dgs1: dgs1Last ? round(dgs1Last.v, 2) : null,
      spread1yBp,
      dgs2: dgs2Last ? round(dgs2Last.v, 2) : null,
      spread2yBp,
      sahm,
      corePceYoy: pceYoyLast?.v ?? null,
      cpiYoy: cpiYoyLast?.v ?? null,
      coreCpiYoy: coreCpiYoyLast?.v ?? null,
      nfpMom: nfpMomLast?.v ?? null,
      icsa4wLatest,
      unrate: unrateLast ? round(unrateLast.v, 1) : null,
    },
    curve: curveSpecs,
    compare: { effr: effrHist, dgs2: dgs2Hist },
    indicators,
    qqq: qqqHist,
    errors,
  };
}

function normalizeFedSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  if (Array.isArray(snap.qqq) && snap.qqq.length) return snap;
  const qqq = getLocalSeries('QQQ', { limit: 320 });
  if (!qqq.length) return snap;
  return { ...snap, qqq };
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: '美联储',
  collect,
  validate: (v) => !!(v && v.policy && v.indicators?.some((x) => x.key === 'CORE_CPI')),
  normalize: normalizeFedSnapshot,
});

function warmupFed() {
  return cache.warmup();
}

async function getFed({ force = false } = {}) {
  return cache.get({ force });
}

module.exports = { getFed, warmupFed, collect, buildFedVerdict, calcSahmRule, KV_KEY, TTL_MS };
