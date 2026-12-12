'use strict';

/**
 * 专业大宗商品、贵金属与纳指（QQQ）监控引擎：
 *   - 能源：WTI 原油（CL=F）、布伦特原油（BZ=F）、RBOB 汽油（RB=F）、取暖油（HO=F）、天然气（NG=F）
 *   - 贵金属：黄金（GC=F）、白银（SI=F）、铂金（PL=F）、钯金（PA=F）
 *   - 工业金属：COMEX 铜（HG=F）
 *   - 专业指标：1D/5D/20D/YTD、14日 RSI、52周高低与区间位置、20D年化波动、QQQ 20D/60D 相关性
 *   - 跨市场价差与比值（含2年分位 & Z-Score）：金银比、金油比、铜金比、Brent-WTI 价差、3-2-1 裂解价差
 *
 * 30 分钟 TTL，内存 + SQLite kv('commodities') 双层缓存，失败降级旧快照。
 */

const db = require('./db');
const { fetchFred } = require('./liquidity');
const { fetchYahooOhlc } = require('./cta');
const {
  round, pearson, mapPool, analyzeSeries, buildRatioSeries,
} = require('./leading');

const KV_KEY = 'commodities';
const TTL_MS = 30 * 60 * 1000;

const ASSETS = [
  { key: 'CL', symbol: 'CL=F', name: 'WTI 原油', category: '能源', unit: '$/桶', note: '美国原油基准，通胀预期与能源成本核心锚' },
  { key: 'BZ', symbol: 'BZ=F', name: '布伦特原油', category: '能源', unit: '$/桶', note: '全球海运原油定价基准，反映地缘与供给溢价' },
  { key: 'RB', symbol: 'RB=F', name: 'RBOB 汽油', category: '能源', unit: '$/加仑', note: '美国成品汽油期货，用于合成 3-2-1 炼油裂解价差' },
  { key: 'HO', symbol: 'HO=F', name: '取暖油/柴油', category: '能源', unit: '$/加仑', note: '工业货运与取暖柴油基准，反映实体运输需求' },
  { key: 'NG', symbol: 'NG=F', name: '天然气', category: '能源', unit: '$/MMBtu', note: '发电与化工原料成本，高波动周期品' },
  { key: 'GC', symbol: 'GC=F', name: '黄金期货', category: '贵金属', unit: '$/盎司', note: '主权信用、实际利率反向锚与地缘避险核心资产' },
  { key: 'SI', symbol: 'SI=F', name: '白银期货', category: '贵金属', unit: '$/盎司', note: '兼具贵金属避险与光伏/AI 硬件工业属性的高弹性品种' },
  { key: 'PL', symbol: 'PL=F', name: '铂金期货', category: '贵金属', unit: '$/盎司', note: '贵金属工业端与催化需求风向标' },
  { key: 'PA', symbol: 'PA=F', name: '钯金期货', category: '贵金属', unit: '$/盎司', note: '工业制造周期敏感度极高的稀缺贵金属' },
  { key: 'HG', symbol: 'HG=F', name: 'COMEX 铜', category: '工业金属', unit: '$/磅', note: '「铜博士」：全球制造业、电网与 AI 数据中心资本开支温度计' },
];

/** 14 日 Wilder RSI */
function calcRsi14(rows) {
  if (!rows || rows.length < 16) return null;
  const vals = rows.map((r) => r.v);
  let gains = 0, losses = 0;
  for (let i = 1; i <= 14; i++) {
    const diff = vals[i] - vals[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / 14;
  let avgLoss = losses / 14;
  for (let i = 15; i < vals.length; i++) {
    const diff = vals[i] - vals[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * 13 + g) / 14;
    avgLoss = (avgLoss * 13 + l) / 14;
  }
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return round(100 - 100 / (1 + rs), 1);
}

/** YTD 涨跌幅（相对去年最后一个交易日收盘） */
function calcYtdPct(rows) {
  if (!rows || rows.length < 2) return null;
  const last = rows[rows.length - 1];
  const curYear = last.d.slice(0, 4);
  let base = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].d.slice(0, 4) < curYear) {
      base = rows[i].v;
      break;
    }
  }
  if (!base) base = rows[0].v;
  return base ? round((last.v / base - 1) * 100, 2) : null;
}

/** 52 周（约 252 个交易日）高低点及当前位置百分比 0~100 */
function calc52Week(rows, digits = 2) {
  if (!rows || rows.length < 20) return null;
  const win = rows.slice(-252).map((r) => r.v);
  const cur = win[win.length - 1];
  const low52 = Math.min(...win);
  const high52 = Math.max(...win);
  const pos52 = high52 > low52 ? Math.round(((cur - low52) / (high52 - low52)) * 100) : 50;
  return {
    low52: round(low52, digits),
    high52: round(high52, digits),
    pos52,
  };
}

/** 计算某日线序列与 QQQ 的滚动日收益相关性（近 n 个交易日） */
function rollingCorrWithQqq(rows, qqqRows, n = 20) {
  if (!rows || !qqqRows) return null;
  const qMap = new Map();
  for (let i = 1; i < qqqRows.length; i++) {
    if (qqqRows[i - 1].v > 0) qMap.set(qqqRows[i].d, qqqRows[i].v / qqqRows[i - 1].v - 1);
  }
  const xs = [], ys = [];
  for (let i = 1; i < rows.length; i++) {
    if (rows[i - 1].v > 0) {
      const q = qMap.get(rows[i].d);
      if (q != null) { xs.push(rows[i].v / rows[i - 1].v - 1); ys.push(q); }
    }
  }
  return xs.length >= Math.min(10, n) ? round(pearson(xs.slice(-n), ys.slice(-n)), 2) : null;
}

/** 计算序列在近 2 年（最多 500 点）中的分位数 0~100 与 Z-score */
function calcStats2y(rows, window = 500, digits = 2) {
  if (!rows || rows.length < 20) return null;
  const vals = rows.slice(-window).map((r) => r.v);
  const cur = vals[vals.length - 1];
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const below = vals.filter((v) => v <= cur).length;
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const sd = Math.sqrt(vals.reduce((a, v) => a + (v - mean) ** 2, 0) / (vals.length - 1));
  return {
    pctRank: Math.round((below / vals.length) * 100),
    zScore: sd > 0 ? round((cur - mean) / sd, 2) : 0,
    min2y: round(min, digits),
    max2y: round(max, digits),
  };
}

/** 按日期配对构建价差序列（如 Brent - WTI、3-2-1 裂解价差） */
function buildSpreadSeries(fn, reqKeys, map) {
  const baseRows = map[reqKeys[0]];
  if (!baseRows) return null;
  const maps = reqKeys.map((k) => new Map((map[k] || []).map((r) => [r.d, r.v])));
  const out = [];
  for (const r of baseRows) {
    const vals = maps.map((m) => m.get(r.d));
    if (vals.every((v) => v != null && Number.isFinite(v))) {
      out.push({ d: r.d, v: fn(...vals) });
    }
  }
  return out.length >= 25 ? out : null;
}

function buildMacroRatios(map) {
  const ratioCards = [];

  const addRatio = (key, name, rows, digits, interpFn) => {
    if (!rows) return;
    const stat = analyzeSeries(key, name, '宏观价差', rows, digits);
    if (!stat) return;
    const st = calcStats2y(rows, 500, digits);
    ratioCards.push({
      key,
      name,
      value: stat.close,
      chg5dPct: stat.chg5dPct,
      chg20dPct: stat.chg20dPct,
      pctRank: st?.pctRank ?? null,
      zScore: st?.zScore ?? null,
      min2y: st?.min2y ?? null,
      max2y: st?.max2y ?? null,
      interpretation: interpFn(stat, st),
    });
  };

  addRatio('GC_SI', '金银比（Gold / Silver）', buildRatioSeries(map['GC=F'], map['SI=F'], 1), 2, (stat, p) => {
    if ((stat.chg20dPct || 0) >= 2) return `20日走高 +${stat.chg20dPct}%（Z=${p?.zScore ?? '--'}）：黄金跑赢白银，避险占优`;
    if ((stat.chg20dPct || 0) <= -2) return `20日回落 ${stat.chg20dPct}%（Z=${p?.zScore ?? '--'}）：白银跑赢黄金，风险偏好修复`;
    return `处于近2年 ${p?.pctRank ?? '--'}% 分位（Z=${p?.zScore ?? '--'}），贵金属内部相对均衡`;
  });

  addRatio('GC_CL', '金油比（Gold / WTI）', buildRatioSeries(map['GC=F'], map['CL=F'], 1), 2, (stat, p) => {
    if ((p?.pctRank ?? 50) >= 80) return `处于 ${p.pctRank}% 高分位（Z=${p?.zScore ?? '--'}）：市场定价衰退/通缩避险`;
    if ((p?.pctRank ?? 50) <= 20) return `处于 ${p.pctRank}% 低分位（Z=${p?.zScore ?? '--'}）：油价偏强，警惕通胀压力`;
    return `处于近2年 ${p?.pctRank ?? '--'}% 分位（20日 ${stat.chg20dPct > 0 ? '+' : ''}${stat.chg20dPct ?? '--'}%），通胀与避险平衡`;
  });

  addRatio('HG_GC', '铜金比（Copper / Gold ×1000）', buildRatioSeries(map['HG=F'], map['GC=F'], 1000), 3, (stat, p) => {
    if ((stat.chg20dPct || 0) >= 2) return `20日走强 +${stat.chg20dPct}%：全球景气与工业需求回升`;
    if ((stat.chg20dPct || 0) <= -2) return `20日走弱 ${stat.chg20dPct}%（分位 ${p?.pctRank ?? '--'}%）：增长预期降温`;
    return `处于近2年 ${p?.pctRank ?? '--'}% 分位（Z=${p?.zScore ?? '--'}），景气预期震荡`;
  });

  const brentWti = buildSpreadSeries((bz, cl) => bz - cl, ['BZ=F', 'CL=F'], map);
  addRatio('BZ_CL', 'Brent − WTI 价差（$/桶）', brentWti, 2, (stat, p) => {
    if (stat.close >= 6) return `海运溢价扩大至 $${stat.close}/桶（分位 ${p?.pctRank ?? '--'}%）：地缘或非美供给偏紧`;
    if (stat.close <= 2) return `价差收窄至 $${stat.close}/桶（分位 ${p?.pctRank ?? '--'}%）：跨区套利平衡`;
    return `处于 $${stat.close}/桶（近2年 ${p?.pctRank ?? '--'}% 分位），海运供需正常`;
  });

  // 3-2-1 裂解价差 = (2*RB*42 + 1*HO*42 - 3*CL) / 3
  const crack321 = buildSpreadSeries((rb, ho, cl) => (2 * rb * 42 + ho * 42 - 3 * cl) / 3, ['RB=F', 'HO=F', 'CL=F'], map);
  addRatio('CRACK_321', '3-2-1 炼油裂解价差（$/桶）', crack321, 2, (stat, p) => {
    if ((p?.pctRank ?? 50) >= 70) return `炼油利润处于 ${p.pctRank}% 高分位（$${stat.close}/桶）：成品油终端需求强劲`;
    if ((p?.pctRank ?? 50) <= 30) return `炼油利润回落至 ${p.pctRank}% 低分位（$${stat.close}/桶）：成品油需求疲软`;
    return `炼油利润 $${stat.close}/桶（近2年 ${p?.pctRank ?? '--'}% 分位），下游需求平稳`;
  });

  return ratioCards;
}

/** 四维评估大宗商品与贵金属对 QQQ 的宏观定价影响 */
function buildCommoditiesVerdict(items, ratios, dxyStat, dfii10Stat) {
  const cl = items.find((x) => x.key === 'CL');
  const gc = items.find((x) => x.key === 'GC');
  const hg = items.find((x) => x.key === 'HG');
  const gcSi = ratios.find((r) => r.key === 'GC_SI');
  const hgGc = ratios.find((r) => r.key === 'HG_GC');

  let s1 = '通胀温和', t1 = 'up', pressure = 0;
  if (cl) {
    if (cl.chg20dPct != null && cl.chg20dPct >= 8 && cl.trendScore >= 1) {
      s1 = '油价急涨 · 通胀承压'; t1 = 'down'; pressure += 1;
    } else if (cl.chg20dPct != null && cl.chg20dPct <= -6) {
      s1 = '油价回落 · 通胀缓和'; t1 = 'up';
    } else {
      s1 = '能源区间震荡'; t1 = 'flat';
    }
  }
  const c1 = {
    key: 'energy',
    title: '1. 能源通胀压力（WTI）',
    status: s1,
    tone: t1,
    metric: `WTI $${cl?.close ?? '--'} · 20日 ${cl?.chg20dPct == null ? '--' : (cl.chg20dPct > 0 ? '+' : '') + cl.chg20dPct + '%'} · RSI ${cl?.rsi14 ?? '--'}`,
    rule: 'WTI 20日急涨 ≥ +8% 且站上均线警惕二次通胀；回落 ≥ 6% 缓解估值压力',
  };

  let s2 = '避险中性', t2 = 'flat';
  if (gc) {
    if (gc.trendScore >= 2 && (gcSi?.chg20dPct ?? 0) >= 2) {
      s2 = '买金避险占优'; t2 = 'warn'; pressure += 1;
    } else if (gc.trendScore >= 2) {
      s2 = '贵金属多头共振'; t2 = 'up';
    } else if (gc.trendScore <= -2) {
      s2 = '避险溢价回吐'; t2 = 'flat';
    }
  }
  const c2 = {
    key: 'metals',
    title: '2. 黄金与贵金属情绪',
    status: s2,
    tone: t2,
    metric: `黄金 $${gc?.close ?? '--'}（RSI ${gc?.rsi14 ?? '--'}） · 金银比 ${gcSi?.value ?? '--'}`,
    rule: '黄金走强且金银比飙升反映避险主导；黄金回落或白银跑赢偏风险友好',
  };

  let s3 = '景气震荡', t3 = 'flat';
  if (hgGc && hg) {
    if ((hgGc.chg20dPct ?? 0) >= 2 && hg.trendScore >= 1) { s3 = '景气复苏顺风'; t3 = 'up'; }
    else if ((hgGc.chg20dPct ?? 0) <= -2) { s3 = '需求预期降温'; t3 = 'down'; pressure += 1; }
  }
  const c3 = {
    key: 'growth',
    title: '3. 铜金比与景气周期',
    status: s3,
    tone: t3,
    metric: `铜金比 ${hgGc?.value ?? '--'}（20日 ${hgGc?.chg20dPct ?? '--'}%） · 铜 $${hg?.close ?? '--'}`,
    rule: '铜金比走高反映工业与AI基建景气；走低反映增长放缓预期',
  };

  const dxy20 = dxyStat?.chg20dPct ?? null;
  const real20 = dfii10Stat?.chg20dBp ?? null;
  let s4 = '货币环境平稳', t4 = 'flat';
  if ((dxy20 != null && dxy20 >= 1.5) || (real20 != null && real20 >= 15)) {
    s4 = '美元/实际利率压制'; t4 = 'down'; pressure += 1;
  } else if ((dxy20 != null && dxy20 <= -1.0) && (real20 == null || real20 <= 5)) {
    s4 = '美元回落 · 利好大宗与科技'; t4 = 'up';
  }
  const c4 = {
    key: 'macro',
    title: '4. 美元与实际利率锚',
    status: s4,
    tone: t4,
    metric: `DXY ${dxyStat?.close ?? '--'}（20日 ${dxy20 == null ? '--' : (dxy20 > 0 ? '+' : '') + dxy20 + '%'}） · 10Y实际利率 ${real20 == null ? '--' : (real20 > 0 ? '+' : '') + real20 + 'bp'}`,
    rule: 'DXY ≥ +1.5% 或实际利率 ≥ +15bp 构成估值双压制',
  };

  let verdict = '大宗温和平稳 · 中性偏友';
  let tone = 'up';
  if (pressure >= 3) { verdict = '通胀 / 避险双压制 · 纳指承压'; tone = 'down'; }
  else if (pressure >= 2) { verdict = '大宗信号偏谨慎 · 留意压制'; tone = 'warn'; }
  else if (s1.includes('缓和') && s3.includes('顺风')) { verdict = '低油价 + 景气复苏 · 顺风利好'; tone = 'up'; }

  const conclusion = `能源（${s1}）、贵金属（${s2}）、铜金比（${s3}）、美元/利率（${s4}） → 大宗市场对纳指的宏观定价结论为「${verdict}」。`;
  return { verdict, tone, conclusion, indicators: [c1, c2, c3, c4] };
}

async function collect() {
  const ySymbols = ['QQQ', 'DX-Y.NYB', ...ASSETS.map((a) => a.symbol)];
  const tasks = [
    ...ySymbols.map((sym) => ({ type: 'yahoo', sym })),
    { type: 'fred', id: 'DFII10' },
  ];

  const results = await mapPool(tasks, 4, async (t) => {
    if (t.type === 'yahoo') {
      const candles = await fetchYahooOhlc(t.sym, '2y');
      return { sym: t.sym, rows: candles.map((c) => ({ d: c.date, v: c.close })) };
    }
    const series = await fetchFred(t.id, 365);
    return { fred: t.id, rows: series.map((r) => ({ d: r.date, v: r.value })) };
  });

  const map = {};
  const errors = [];
  let dfiiRows = null;

  results.forEach((r, idx) => {
    const t = tasks[idx];
    if (r.status === 'rejected') {
      errors.push(`${t.sym || t.id}: ${r.reason?.message || r.reason}`);
      return;
    }
    if (r.value.sym) map[r.value.sym] = r.value.rows;
    else if (r.value.fred === 'DFII10') dfiiRows = r.value.rows;
  });

  if (!map.QQQ || !map['CL=F'] || !map['GC=F']) {
    throw new Error('大宗核心序列（QQQ / CL=F / GC=F）缺失：' + errors.join('; '));
  }

  const qqqRows = map.QQQ;
  const items = ASSETS.map((a) => {
    const rows = map[a.symbol];
    const digits = a.key === 'NG' || a.key === 'HG' || a.key === 'RB' || a.key === 'HO' ? 3 : 2;
    const stat = analyzeSeries(a.key, a.name, a.category, rows, digits, a.note);
    if (!stat) return null;
    stat.symbol = a.symbol;
    stat.unit = a.unit;
    stat.digits = digits;
    stat.rsi14 = calcRsi14(rows);
    stat.ytdPct = calcYtdPct(rows);
    const w52 = calc52Week(rows, digits);
    stat.low52 = w52?.low52 ?? null;
    stat.high52 = w52?.high52 ?? null;
    stat.pos52 = w52?.pos52 ?? null;
    stat.corrQqq20d = rollingCorrWithQqq(rows, qqqRows, 20);
    stat.corrQqq60d = rollingCorrWithQqq(rows, qqqRows, 60);
    return stat;
  }).filter(Boolean);

  const dxyStat = map['DX-Y.NYB'] ? analyzeSeries('DXY', '美元指数', '外汇', map['DX-Y.NYB'], 2) : null;
  let dfii10Stat = null;
  if (dfiiRows && dfiiRows.length >= 21) {
    const cur = dfiiRows[dfiiRows.length - 1];
    const prev20 = dfiiRows[Math.max(0, dfiiRows.length - 21)];
    dfii10Stat = {
      latest: round(cur.v, 2),
      chg20dBp: Math.round((cur.v - prev20.v) * 100),
    };
  }

  const ratios = buildMacroRatios(map);
  const verdict = buildCommoditiesVerdict(items, ratios, dxyStat, dfii10Stat);

  const qqqHist = qqqRows.slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const asOf = qqqRows[qqqRows.length - 1]?.d || null;

  return {
    generatedAt: new Date().toISOString(),
    asOf,
    verdict,
    ratios,
    items,
    qqq: qqqHist,
    errors,
  };
}

function readCache() {
  const row = db.kvGet(KV_KEY);
  if (row && row.value && Array.isArray(row.value.items) && row.value.items[0]?.rsi14 !== undefined) {
    return { ...row.value, _at: row.updatedAt };
  }
  return null;
}

let mem = null;
let memAt = 0;
let inflight = null;

async function getCommodities({ force = false } = {}) {
  if (!force && mem && Date.now() - memAt < TTL_MS) {
    return { ...mem, cached: true, stale: false };
  }
  if (!force) {
    const disk = readCache();
    if (disk && Date.now() - (disk._at || Date.parse(disk.generatedAt)) < TTL_MS) {
      mem = disk; memAt = disk._at || Date.parse(disk.generatedAt);
      return { ...mem, cached: true, stale: false };
    }
  }
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const snap = await collect();
      mem = snap; memAt = Date.now();
      db.kvSet(KV_KEY, snap);
      return { ...snap, cached: false, stale: false };
    } catch (e) {
      const old = mem || readCache();
      if (old) return { ...old, cached: true, stale: true, errors: [String(e.message || e)] };
      throw e;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

module.exports = { getCommodities, collect, KV_KEY };
