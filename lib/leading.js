'use strict';

/**
 * QQQ 先行与半导体（SOXX / SOXL）趋势预判引擎：
 *   1. 半导体先锋（SOXX / SOXL / SMH）：1x 与 3x 杠杆对比、相对 QQQ 强弱、5日领先相关性、3x 波动损耗
 *   2. 内部广度与风险偏好（QQQE/QQQ、XLY/XLP、IWM）
 *   3. 跨市场先行指标（HYG/LQD、铜金比 HG=F/GC=F、BTC-USD）
 *   4. 科技七巨头（Mag7）动量站位 + 估值锚（TLT、FRED DFII10 实际利率）
 *
 * 30 分钟 TTL，内存 + SQLite kv('leading') 双层缓存，失败降级旧快照。
 */

const marketHub = require('./data/market-hub');
const db = require('./db');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');

const KV_KEY = 'leading';
const TTL_MS = 30 * 60 * 1000;

const SYMBOLS = [
  'QQQ',
  'SOXX', 'SOXL', 'SMH', 'MU',
  'QQQE', 'IWM', 'XLY', 'XLP',
  'TLT', 'HYG', 'LQD', 'HG=F', 'GC=F', 'BTC-USD',
  'NVDA', 'MSFT', 'AAPL', 'AMZN', 'META', 'GOOGL', 'TSLA',
];

const MAG7 = [
  { symbol: 'NVDA', name: '英伟达' },
  { symbol: 'MSFT', name: '微软' },
  { symbol: 'AAPL', name: '苹果' },
  { symbol: 'AMZN', name: '亚马逊' },
  { symbol: 'META', name: 'Meta' },
  { symbol: 'GOOGL', name: '谷歌' },
  { symbol: 'TSLA', name: '特斯拉' },
];

function round(n, d = 2) {
  if (n == null || !Number.isFinite(n)) return null;
  const p = Math.pow(10, d);
  return Math.round(n * p) / p;
}

function smaSeries(vals, period) {
  const out = new Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i];
    if (i >= period) sum -= vals[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcAnnVol(vals, lookback = 20) {
  if (!vals || vals.length < lookback + 1) return null;
  const slice = vals.slice(-(lookback + 1));
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    if (slice[i - 1] > 0) rets.push(slice[i] / slice[i - 1] - 1);
  }
  if (rets.length < 2) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((acc, r) => acc + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function pearson(x, y) {
  const n = Math.min(x.length, y.length);
  if (n < 5) return null;
  const mx = x.slice(0, n).reduce((a, b) => a + b, 0) / n;
  const my = y.slice(0, n).reduce((a, b) => a + b, 0) / n;
  let num = 0, dx2 = 0, dy2 = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    num += dx * dy; dx2 += dx * dx; dy2 += dy * dy;
  }
  return dx2 && dy2 ? num / Math.sqrt(dx2 * dy2) : null;
}

/** 通用并发池，避免 Yahoo 突发限流 */
async function mapPool(items, limit, worker) {
  const out = new Array(items.length);
  let cursor = 0;
  const run = async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      try {
        out[idx] = { status: 'fulfilled', value: await worker(items[idx], idx) };
      } catch (e) {
        out[idx] = { status: 'rejected', reason: e };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return out;
}

function pctChange(vals, k) {
  if (!vals || vals.length <= k) return null;
  const cur = vals[vals.length - 1];
  const prev = vals[vals.length - 1 - k];
  return prev ? round((cur / prev - 1) * 100, 2) : null;
}

/** 从日线数组构造单只标的指标与历史（供卡片与展开图使用） */
function analyzeSeries(key, label, category, rows, digits = 2, note = '', opts = {}) {
  if (!rows || rows.length < 25) return null;
  const vals = rows.map((r) => r.v);
  const ma20 = smaSeries(vals, 20);
  const ma60 = smaSeries(vals, 60);
  const ma120 = smaSeries(vals, 120);
  const extraMa = Array.isArray(opts.extraMa) ? opts.extraMa : [];
  const extraSeries = extraMa.map((p) => ({ key: 'm' + p, arr: smaSeries(vals, p) }));
  const i = vals.length - 1;
  const close = vals[i];
  const c20 = ma20[i], c60 = ma60[i], c120 = ma120[i];
  let score = 0;
  if (c20 != null) score += close > c20 ? 1 : -1;
  if (c60 != null) score += close > c60 ? 1 : -1;
  if (c120 != null) score += close > c120 ? 1 : -1;

  const hist = [];
  for (let k = Math.max(0, rows.length - 320); k < rows.length; k++) {
    hist.push({
      d: rows[k].d,
      v: round(rows[k].v, digits),
      m20: round(ma20[k], digits),
      m60: round(ma60[k], digits),
      m120: round(ma120[k], digits),
      ...Object.fromEntries(extraSeries.map((e) => [e.key, round(e.arr[k], digits)])),
    });
  }

  return {
    key,
    label,
    category,
    asOf: rows[i].d,
    close: round(close, digits),
    chg1dPct: pctChange(vals, 1),
    chg5dPct: pctChange(vals, 5),
    chg20dPct: pctChange(vals, 20),
    ma20: round(c20, digits),
    ma60: round(c60, digits),
    ma120: round(c120, digits),
    distMa20Pct: c20 ? round((close / c20 - 1) * 100, 2) : null,
    distMa60Pct: c60 ? round((close / c60 - 1) * 100, 2) : null,
    annVol20: round(calcAnnVol(vals, 20), 2),
    trendScore: score,
    bias: score >= 2 ? '趋势偏多' : score <= -2 ? '趋势偏空' : '震荡中性',
    note,
    hist,
  };
}

/** 按日期内连接两个序列并计算比值 num / den */
function buildRatioSeries(numRows, denRows, scale = 1) {
  if (!numRows || !denRows) return null;
  const denMap = new Map(denRows.map((r) => [r.d, r.v]));
  const out = [];
  for (const r of numRows) {
    const dv = denMap.get(r.d);
    if (dv && dv > 0 && Number.isFinite(r.v)) {
      out.push({ d: r.d, v: (r.v / dv) * scale });
    }
  }
  return out.length >= 25 ? out : null;
}

/** 计算两序列的领先滞后相关性：leadRows 近 lag 日累计收益领先 qqqRows 随后 lag 日累计收益 */
function calcLeadCorr(leadRows, qqqRows, lag = 5, window = 60) {
  if (!leadRows || !qqqRows || leadRows.length <= lag || qqqRows.length <= lag * 2) return null;
  const leadRet = new Map();
  for (let i = lag; i < leadRows.length; i++) {
    if (leadRows[i - lag].v > 0) {
      leadRet.set(leadRows[i].d, leadRows[i].v / leadRows[i - lag].v - 1);
    }
  }
  const pairs = [];
  for (let i = lag; i + lag < qqqRows.length; i++) {
    const qRet = qqqRows[i].v > 0 ? qqqRows[i + lag].v / qqqRows[i].v - 1 : null;
    const lRet = leadRet.get(qqqRows[i].d);
    if (qRet != null && lRet != null) pairs.push([lRet, qRet]);
  }
  const recent = pairs.slice(-window);
  if (recent.length < 15) return null;
  return round(pearson(recent.map((p) => p[0]), recent.map((p) => p[1])), 2);
}

/** 两序列同日收益率 Pearson 相关系数（联动度） */
function sameDayCorrRows(rowsA, rowsB, window = 60) {
  if (!rowsA || !rowsB) return null;
  const mapB = new Map();
  for (let i = 1; i < rowsB.length; i++) {
    if (rowsB[i - 1].v > 0) mapB.set(rowsB[i].d, rowsB[i].v / rowsB[i - 1].v - 1);
  }
  const xs = [], ys = [];
  for (let i = 1; i < rowsA.length; i++) {
    if (rowsA[i - 1].v > 0) {
      const b = mapB.get(rowsA[i].d);
      if (b != null) { xs.push(rowsA[i].v / rowsA[i - 1].v - 1); ys.push(b); }
    }
  }
  return xs.length >= 20 ? round(pearson(xs.slice(-window), ys.slice(-window)), 2) : null;
}

/** 构造半导体专项监控模块（SOXX & SOXL 单独监控） */
function buildSemiModule(map) {
  const qqq = map.QQQ;
  const soxx = map.SOXX;
  const soxl = map.SOXL;
  const smh = map.SMH;

  const qqqStat = qqq ? analyzeSeries('QQQ', 'QQQ（纳指100）', '基准', qqq, 2) : null;
  const soxxStat = soxx ? analyzeSeries('SOXX', 'SOXX（1x 费城半导体）', '半导体', soxx, 2) : null;
  const soxlStat = soxl ? analyzeSeries('SOXL', 'SOXL（3x 做多半导体）', '半导体杠杆', soxl, 2) : null;
  const smhStat = smh ? analyzeSeries('SMH', 'SMH（VanEck 半导体）', '半导体', smh, 2) : null;
  const mu = map.MU;
  const nvda = map.NVDA;
  const muStat = mu ? analyzeSeries('MU', 'MU（美光 · 存储芯片）', '半导体个股', mu, 2) : null;
  const nvdaStat = nvda ? analyzeSeries('NVDA', 'NVDA（英伟达 · AI 算力）', '半导体个股', nvda, 2) : null;

  const rel5d = soxxStat?.chg5dPct != null && qqqStat?.chg5dPct != null
    ? round(soxxStat.chg5dPct - qqqStat.chg5dPct, 2)
    : null;
  const rel20d = soxxStat?.chg20dPct != null && qqqStat?.chg20dPct != null
    ? round(soxxStat.chg20dPct - qqqStat.chg20dPct, 2)
    : null;

  const sameDayCorr60 = (() => {
    if (!soxx || !qqq) return null;
    const qMap = new Map();
    for (let i = 1; i < qqq.length; i++) {
      if (qqq[i - 1].v > 0) qMap.set(qqq[i].d, qqq[i].v / qqq[i - 1].v - 1);
    }
    const xs = [], ys = [];
    for (let i = 1; i < soxx.length; i++) {
      if (soxx[i - 1].v > 0) {
        const q = qMap.get(soxx[i].d);
        if (q != null) { xs.push(soxx[i].v / soxx[i - 1].v - 1); ys.push(q); }
      }
    }
    return xs.length >= 20 ? round(pearson(xs.slice(-60), ys.slice(-60)), 2) : null;
  })();

  const lead5dCorr = calcLeadCorr(soxx, qqq, 5, 60);

  // SOXL 3x 理论20日复合回报 ((1 + r)^3 - 1) vs 实际20日回报 + 理论日频波动率损耗 (-3·σ²·20/252)
  const r20 = soxxStat?.chg20dPct != null ? soxxStat.chg20dPct / 100 : null;
  const theoretical3x20d = r20 != null ? round((Math.pow(1 + r20, 3) - 1) * 100, 2) : null;
  const sigmaAnn = soxxStat?.annVol20 != null ? soxxStat.annVol20 / 100 : null;
  const volDrag20d = sigmaAnn != null ? round(-3 * sigmaAnn * sigmaAnn * (20 / 252) * 100, 2) : null;
  const leverageDrag20d = soxlStat?.chg20dPct != null && theoretical3x20d != null
    ? round(soxlStat.chg20dPct - theoretical3x20d, 2)
    : null;

  let signal = '信号中性';
  let tone = 'flat';
  let note = '半导体与纳指同步震荡，等待 SOXX / SOXL 放量突破均线确认方向。';
  if (soxxStat && qqqStat) {
    if (soxxStat.trendScore >= 2 && (rel20d == null || rel20d >= 0)) {
      signal = '芯片领涨 · 强顺风';
      tone = 'up';
      note = `SOXX 均线多头（趋势分 ${soxxStat.trendScore > 0 ? '+' : ''}${soxxStat.trendScore}）且 20 日跑赢 QQQ ${rel20d >= 0 ? '+' : ''}${rel20d}%，半导体领先做多信号清晰。`;
    } else if (soxxStat.trendScore <= -2 && (rel20d == null || rel20d <= 0)) {
      signal = '芯片走弱 · 预警回调';
      tone = 'down';
      note = `SOXX 跌破主要均线（趋势分 ${soxxStat.trendScore}）且 20 日跑输 QQQ ${rel20d}%，需警惕纳指随后承压补跌。`;
    } else if (soxxStat.trendScore >= 1 && qqqStat.trendScore <= 0) {
      signal = '芯片先行修复';
      tone = 'up';
      note = 'SOXX 率先企稳走强而 QQQ 仍处震荡，历史上半导体先行回暖常预示科技股即将止跌。';
    } else if (soxxStat.trendScore <= -1 && qqqStat.trendScore >= 1) {
      signal = '芯片背离预警';
      tone = 'warn';
      note = 'QQQ 尚在强势区，但 SOXX 趋势已率先转弱，警惕纳指高位滞涨或见顶风险。';
    }
  }

  const buildLinkage = (key, name, rows, stat) => {
    if (!stat) return null;
    const corrSoxx60 = sameDayCorrRows(rows, soxx, 60);
    const corrSoxl60 = sameDayCorrRows(rows, soxl, 60);
    const rel5d = stat.chg5dPct != null && soxxStat?.chg5dPct != null ? round(stat.chg5dPct - soxxStat.chg5dPct, 2) : null;
    const rel20d = stat.chg20dPct != null && soxxStat?.chg20dPct != null ? round(stat.chg20dPct - soxxStat.chg20dPct, 2) : null;
    const level = corrSoxx60 == null ? '联动未知' : corrSoxx60 >= 0.7 ? '高联动' : corrSoxx60 >= 0.4 ? '中联动' : '低联动';
    return { key, name, level, corrSoxx60, corrSoxl60, rel5d, rel20d };
  };
  const linkage = [
    buildLinkage('MU', '美光', mu, muStat),
    buildLinkage('NVDA', '英伟达', nvda, nvdaStat),
  ].filter(Boolean);

  return {
    signal,
    tone,
    note,
    linkage,
    rel5d,
    rel20d,
    sameDayCorr60,
    lead5dCorr,
    theoretical3x20d,
    volDrag20d,
    leverageDrag20d,
    cards: [soxxStat, soxlStat, smhStat, muStat, nvdaStat, qqqStat].filter(Boolean),
  };
}

/** 四维综合预判 QQQ 未来 1-4 周趋势 */
function buildLeadingVerdict({ semi, indicators, mag7, dfii10 }) {
  const soxx = semi.cards.find((c) => c.key === 'SOXX');
  const soxl = semi.cards.find((c) => c.key === 'SOXL');

  // 1. 半导体先锋
  let v1 = 0, s1 = '震荡中性', t1 = 'flat';
  if (soxx) {
    if (soxx.trendScore >= 2 && (semi.rel20d == null || semi.rel20d >= -1)) {
      v1 = 1; s1 = '芯片领涨'; t1 = 'up';
    } else if (soxx.trendScore <= -2 || (semi.rel20d != null && semi.rel20d <= -4)) {
      v1 = -1; s1 = '芯片转弱'; t1 = 'down';
    }
  }
  const c1 = {
    key: 'semi',
    title: '1. 半导体先锋（SOXX/SOXL）',
    status: s1,
    tone: t1,
    vote: v1,
    metric: `SOXX 20日 ${soxx?.chg20dPct ?? '--'}% · 相对QQQ ${semi.rel20d == null ? '--' : (semi.rel20d > 0 ? '+' : '') + semi.rel20d + '%'} · SOXL ${soxl?.chg20dPct ?? '--'}%`,
    rule: 'SOXX 趋势 ≥ +2 且未明显跑输 QQQ 判偏多；≤ −2 或跑输 ≥ 4% 判预警',
  };

  // 2. 内部广度与风险偏好
  const qqqeRatio = indicators.find((x) => x.key === 'QQQE_QQQ');
  const xlyRatio = indicators.find((x) => x.key === 'XLY_XLP');
  const iwm = indicators.find((x) => x.key === 'IWM');
  let bScore = 0;
  if (qqqeRatio?.chg20dPct != null) bScore += qqqeRatio.chg20dPct > 0.5 ? 1 : qqqeRatio.chg20dPct < -1 ? -1 : 0;
  if (xlyRatio?.chg20dPct != null) bScore += xlyRatio.chg20dPct > 0.5 ? 1 : xlyRatio.chg20dPct < -0.5 ? -1 : 0;
  if (iwm?.trendScore != null) bScore += iwm.trendScore >= 2 ? 1 : iwm.trendScore <= -2 ? -1 : 0;
  const v2 = bScore >= 1 ? 1 : bScore <= -1 ? -1 : 0;
  const s2 = v2 > 0 ? '广度扩散' : v2 < 0 ? '广度收窄' : '广度中性';
  const t2 = v2 > 0 ? 'up' : v2 < 0 ? 'down' : 'flat';
  const c2 = {
    key: 'breadth',
    title: '2. 内部广度与风险偏好',
    status: s2,
    tone: t2,
    vote: v2,
    metric: `等权比 ${qqqeRatio?.chg20dPct == null ? '--' : (qqqeRatio.chg20dPct > 0 ? '+' : '') + qqqeRatio.chg20dPct + '%'} · 消费比 ${xlyRatio?.chg20dPct == null ? '--' : (xlyRatio.chg20dPct > 0 ? '+' : '') + xlyRatio.chg20dPct + '%'} · IWM ${iwm?.trendScore ?? '--'}`,
    rule: 'QQQE/QQQ、XLY/XLP 20日走强与 IWM 多头共振判广度扩散',
  };

  // 3. 跨市场先行指标
  const hygRatio = indicators.find((x) => x.key === 'HYG_LQD');
  const cuAu = indicators.find((x) => x.key === 'HG_GC');
  const btc = indicators.find((x) => x.key === 'BTC');
  let mScore = 0;
  if (hygRatio?.chg20dPct != null) mScore += hygRatio.chg20dPct > 0.2 ? 1 : hygRatio.chg20dPct < -0.3 ? -1 : 0;
  if (cuAu?.chg20dPct != null) mScore += cuAu.chg20dPct > 0.5 ? 1 : cuAu.chg20dPct < -1 ? -1 : 0;
  if (btc?.trendScore != null) mScore += btc.trendScore >= 2 ? 1 : btc.trendScore <= -2 ? -1 : 0;
  const v3 = mScore >= 1 ? 1 : mScore <= -1 ? -1 : 0;
  const s3 = v3 > 0 ? '先行偏多' : v3 < 0 ? '先行避险' : '先行分化';
  const t3 = v3 > 0 ? 'up' : v3 < 0 ? 'down' : 'flat';
  const c3 = {
    key: 'crossMarket',
    title: '3. 跨市场先行指标',
    status: s3,
    tone: t3,
    vote: v3,
    metric: `HYG/LQD ${hygRatio?.chg20dPct ?? '--'}% · 铜金比 ${cuAu?.chg20dPct ?? '--'}% · BTC ${btc?.chg20dPct ?? '--'}%`,
    rule: '信用偏好、铜金比与 BTC 同步走强为风险顺风，同步走弱判避险',
  };

  // 4. 科技权重与估值环境
  const magAbove20 = mag7.filter((x) => x.distMa20Pct != null && x.distMa20Pct > 0).length;
  const magAbove60 = mag7.filter((x) => x.distMa60Pct != null && x.distMa60Pct > 0).length;
  const magN = mag7.length || 7;
  const magNeed20 = Math.ceil(magN * 0.7);
  const magLow = Math.floor(magN * 0.3);
  const realChgBp = dfii10?.chg20dBp ?? null;
  let v4 = 0, s4 = '中性分化', t4 = 'flat';
  if (magAbove20 >= magNeed20 && (realChgBp == null || realChgBp <= 15)) {
    v4 = 1; s4 = '权重共振'; t4 = 'up';
  } else if (magAbove20 <= magLow || (realChgBp != null && realChgBp >= 20)) {
    v4 = -1; s4 = realChgBp != null && realChgBp >= 20 ? '实际利率压制' : '权重掉队'; t4 = 'down';
  }
  const c4 = {
    key: 'valuation',
    title: '4. 权重动量与实际利率',
    status: s4,
    tone: t4,
    vote: v4,
    metric: `Mag7 站上MA20 ${magAbove20}/${magN} · MA60 ${magAbove60}/${magN} · 实际利率20日 ${realChgBp == null ? '--' : (realChgBp > 0 ? '+' : '') + realChgBp + 'bp'}`,
    rule: `≥${magNeed20} 只站上 MA20 且实际利率未飙升判共振；≤${magLow} 只或实际利率 +20bp 判压制`,
  };

  const score = v1 + v2 + v3 + v4;
  let verdict = '信号分化 · 震荡整理';
  let tone = 'warn';
  if (score >= 3) { verdict = '强偏多先行 · 顺风看涨'; tone = 'up'; }
  else if (score >= 1) { verdict = '温和偏多 · 结构尚可'; tone = 'up'; }
  else if (score <= -3) { verdict = '全面预警 · 谨防深调'; tone = 'down'; }
  else if (score <= -1) { verdict = '偏空预警 · 注意防守'; tone = 'down'; }

  const conclusion = `半导体（${s1}）、内部广度（${s2}）、跨市场先行（${s3}）、权重与估值（${s4}） → 综合先行得分 ${score > 0 ? '+' : ''}${score} / 4，预判 QQQ 处于「${verdict}」。`;

  // 5. 华尔街微结构反哺：Mag7 两两相关性/离散度 + O'Neil 25日机构派发日
  const verdictIndicators = [c1, c2, c3, c4];
  let microStructure = null;
  try {
    const { computeMag7Dispersion, computeDistributionMicro } = require('./ai/brain/quant-indicators');
    const disp = computeMag7Dispersion();
    const dist = computeDistributionMicro();
    if (disp.status !== 'missing' || dist.status !== 'missing') {
      microStructure = { dispersion: disp, distribution: dist };
      const isHit = disp.status === 'hit' || dist.status === 'hit';
      const isWarn = disp.status === 'warn' || dist.status === 'warn';
      verdictIndicators.push({
        key: 'microStructure',
        title: '5. Mag7 离散度与机构派发日',
        status: isHit ? '派发/共振警戒' : isWarn ? '剧烈分化' : '结构健康',
        tone: isHit ? 'down' : isWarn ? 'warn' : 'up',
        vote: 0,
        metric: `Mag7均相关 ${disp.corr20 ?? '--'} · 离散 ${disp.dispersion20Pct ?? '--'}% · O'Neil派发 ${dist.distDays25 ?? '--'}天/25日`,
        rule: 'Mag7 相关 ≥0.65 警惕宏观一刀切；O\'Neil 25日放量派发 ≥6 天提示机构暗中出货',
      });
    }
  } catch { /* ignore */ }

  return { verdict, tone, score, conclusion, microStructure, indicators: verdictIndicators };
}

function readLeadingFallback() {
  const map = {};
  let dfii = [];
  const snap = db.kvGet(KV_KEY)?.value;
  if (!snap || typeof snap !== 'object') return { map, dfii };
  const put = (sym, hist) => {
    if (!sym || map[sym] || !Array.isArray(hist) || !hist.length) return;
    const rows = hist.map((r) => ({ d: r.d, v: Number(r.v) })).filter((r) => r.d && Number.isFinite(r.v) && r.v > 0);
    if (rows.length) map[sym] = rows;
  };
  put('QQQ', snap.qqq);
  for (const c of snap.semi?.cards || []) put(c.key, c.hist);
  for (const m of snap.mag7 || []) put(m.key || m.symbol, m.hist);
  for (const ind of snap.indicators || []) {
    if (ind.key === 'IWM' || ind.key === 'TLT') put(ind.key, ind.hist);
    else if (ind.key === 'BTC') put('BTC-USD', ind.hist);
    else if (ind.key === 'DFII10') {
      dfii = (ind.hist || []).map((r) => ({ d: r.d, v: Number(r.v) })).filter((r) => r.d && Number.isFinite(r.v));
    }
  }
  return { map, dfii };
}

async function collect() {
  const fallback = readLeadingFallback();
  const tasks = [
    ...SYMBOLS.map((sym) => ({ type: 'daily', sym })),
    { type: 'fred', id: 'DFII10' },
  ];

  const results = await mapPool(tasks, 6, async (t) => {
    if (t.type === 'daily') {
      const res = await marketHub.getDailyBars(t.sym, { minRows: 130, fallbackRows: fallback.map[t.sym] || null });
      return {
        sym: t.sym,
        rows: res.rows.map((r) => ({ d: r.date, v: r.close })),
        warning: res.stale ? `${t.sym}: ${res.error || '沿用本地历史'}` : '',
      };
    }
    try {
      const res = await marketHub.getMacroSeries(t.id, { days: 365 });
      return {
        fred: t.id,
        rows: res.rows.map((r) => ({ d: r.date, v: r.value })),
        warning: res.stale ? `${t.id}: ${res.error || '沿用本地历史'}` : '',
      };
    } catch (e) {
      if (fallback.dfii.length) {
        return { fred: t.id, rows: fallback.dfii, warning: `${t.id}: 沿用旧快照历史（${e.message}）` };
      }
      throw e;
    }
  });

  const map = {};
  const errors = [];
  let dfiiRows = null;

  results.forEach((r, idx) => {
    const task = tasks[idx];
    if (r.status === 'rejected') {
      errors.push(`${task.sym || task.id}: ${r.reason?.message || r.reason}`);
      return;
    }
    const v = r.value;
    if (v.warning) errors.push(v.warning);
    if (v.sym) map[v.sym] = v.rows;
    else if (v.fred === 'DFII10') dfiiRows = v.rows;
  });

  if (!map.QQQ?.length || !map.SOXX?.length || !map.SOXL?.length) {
    throw new Error('QQQ 先行核心序列缺失：' + errors.join('; '));
  }

  const semi = buildSemiModule(map);

  const qqqeRatio = buildRatioSeries(map.QQQE, map.QQQ, 1);
  const xlyRatio = buildRatioSeries(map.XLY, map.XLP, 1);
  const hygRatio = buildRatioSeries(map.HYG, map.LQD, 1);
  const cuAuRatio = buildRatioSeries(map['HG=F'], map['GC=F'], 1000);

  let dfii10Info = null;
  if (dfiiRows && dfiiRows.length >= 21) {
    const cur = dfiiRows[dfiiRows.length - 1];
    const prev20 = dfiiRows[Math.max(0, dfiiRows.length - 21)];
    const stat = analyzeSeries('DFII10', '10Y 实际利率（TIPS）', '估值压制', dfiiRows, 2, '实际利率上行压制高估值科技股折现率');
    if (stat) {
      stat.chg20dBp = Math.round((cur.v - prev20.v) * 100);
      dfii10Info = stat;
    }
  }

  const indicators = [
    analyzeSeries('QQQE_QQQ', 'QQQE / QQQ（等权比）', '内部广度', qqqeRatio, 4, '上行=涨势扩散至中小成分股；下行=仅少数权重抱团'),
    analyzeSeries('XLY_XLP', 'XLY / XLP（可选/必选）', '风险偏好', xlyRatio, 4, '上行=资金进攻消费成长；下行=资金切向防御必选'),
    analyzeSeries('IWM', 'IWM（罗素2000小盘）', '内部广度', map.IWM, 2, '小盘股对流动性最敏感，常领先大盘见顶或见底'),
    analyzeSeries('HYG_LQD', 'HYG / LQD（信用偏好）', '跨市场先行', hygRatio, 4, '上行=高收益债跑赢投资级，信用环境友好'),
    analyzeSeries('HG_GC', '铜金比（HG/GC ×1000）', '跨市场先行', cuAuRatio, 3, '工业需求 vs 避险需求，反映全球景气预期'),
    analyzeSeries('BTC', 'BTC-USD（BTC）', '跨市场先行', map['BTC-USD'], 1, '高贝塔全球美元流动性温度计'),
    analyzeSeries('TLT', 'TLT（20Y+ 长债 ETF）', '估值压制', map.TLT, 2, '长债止跌反弹通常缓解长久期科技股估值压力'),
    dfii10Info,
  ].filter(Boolean);

  const mag7 = MAG7.map((m) => analyzeSeries(m.symbol, `${m.name}（${m.symbol}）`, 'Mag7', map[m.symbol], 2, '', { extraMa: [5, 200] })).filter(Boolean);
  const verdict = buildLeadingVerdict({ semi, indicators, mag7, dfii10: dfii10Info });

  const qqqHist = (map.QQQ || []).slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const asOf = map.QQQ[map.QQQ.length - 1]?.d || null;

  return {
    schema: 3,
    generatedAt: new Date().toISOString(),
    asOf,
    verdict,
    semi,
    indicators,
    mag7,
    qqq: qqqHist,
    errors,
  };
}

function normalizeLeadingSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  if (Array.isArray(snap.qqq) && snap.qqq.length) return snap;
  const qqq = getLocalSeries('QQQ', { limit: 320 });
  if (!qqq.length) return snap;
  return { ...snap, qqq };
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: '纳指先行',
  collect,
  validate: (v) => !!(v && v.semi && Number(v.schema) >= 3),
  normalize: normalizeLeadingSnapshot,
});

function warmupLeading() {
  return cache.warmup();
}

async function getLeading({ force = false } = {}) {
  return cache.get({ force });
}

module.exports = {
  getLeading, warmupLeading, collect, KV_KEY, TTL_MS,
  round, smaSeries, calcAnnVol, pearson, mapPool, pctChange, analyzeSeries, buildRatioSeries,
  calcLeadCorr, buildSemiModule, buildLeadingVerdict,
};
