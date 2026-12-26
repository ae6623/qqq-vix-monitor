'use strict';

const https = require('https');
const db = require('./db');
const { fetchYahooOhlc } = require('./cta');
const { curlGet, PROXY } = require('./http-client');
const { getLocalSeries } = require('./local-history');
const { createSnapshotCache } = require('./kv-cache');

const KV_KEY = 'lihuo';
const TTL_MS = 30 * 60 * 1000; // 30 分钟

// 九紫离火核心美股支柱（优先东财国内直连美股K线，其次 Yahoo，最后站内 SQLite 缓存兜底）
const LIHUO_ASSETS = [
  { symbol: 'NVDA',    emSecid: '105.NVDA',  name: '英伟达',       pillar: 'AI 算力 · 离火之核',   element: '纯火', color: '#f87171' },
  { symbol: 'SOXX',    emSecid: '105.SOXX',  name: '费城半导体',   pillar: '芯片光刻 · 离火之器', element: '火金', color: '#fb923c' },
  { symbol: 'TSLA',    emSecid: '105.TSLA',  name: '特斯拉',       pillar: '光储电车 · 离火之光', element: '木火', color: '#f5b942' },
  { symbol: 'SMH',     emSecid: '105.SMH',   name: '半导体算力ETF', pillar: '算力基建 · 离火之电', element: '火土', color: '#38bdf8' },
  { symbol: 'META',    emSecid: '105.META',  name: 'Meta 视觉传媒', pillar: 'AI 视觉 · 离为目',   element: '火木', color: '#a78bfa' },
  { symbol: 'MSFT',    emSecid: '105.MSFT',  name: '微软云算力',   pillar: '云智算 · 离火之云',   element: '火水', color: '#34d399' },
  { symbol: 'GOOGL',   emSecid: '105.GOOGL', name: '谷歌 Alphabet', pillar: '搜索云与 AI · 离火之明', element: '木火', color: '#2dd4bf' },
  { symbol: 'AVGO',    emSecid: '105.AVGO',  name: '博通 Broadcom', pillar: 'AI 定制芯片 · 离火之灵', element: '纯火', color: '#f472b6' },
];

const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
const STEM_WX = ['木', '木', '火', '火', '土', '土', '金', '金', '水', '水'];
const BRANCH_WX = ['水', '土', '木', '木', '土', '火', '火', '土', '金', '金', '土', '水'];
const JIANCHU = ['建', '除', '满', '平', '定', '执', '破', '危', '成', '收', '开', '闭'];
const HUANGDAO = new Set(['除', '危', '定', '执', '成', '开']);

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

/** 计算指定北京时间日期的农历、干支、建除十二神与水命专属吉凶 */
function calcAlmanac(dateObj) {
  // 转北京时间年月日
  const bjt = new Date(dateObj.getTime() + 8 * 3600 * 1000);
  const y = bjt.getUTCFullYear();
  const m = bjt.getUTCMonth() + 1;
  const d = bjt.getUTCDate();
  const solarStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  // Node 原生农历（zh-CN-u-ca-chinese）
  let lunarText = '';
  try {
    lunarText = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
      year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Shanghai',
    }).format(dateObj);
  } catch {
    lunarText = `${y}年农历`;
  }

  // 年干支（1984 = 甲子）
  const yIdx = ((y - 1984) % 60 + 60) % 60;
  const yearGz = STEMS[yIdx % 10] + BRANCHES[yIdx % 12];
  const yearWx = STEM_WX[yIdx % 10] + BRANCH_WX[yIdx % 12];

  // 日干支：基准 2000-01-01 为 戊午日（stem=4, branch=6, index=54）
  const baseUtc = Date.UTC(2000, 0, 1);
  const curUtc = Date.UTC(y, m - 1, d);
  const diffDays = Math.round((curUtc - baseUtc) / 86400000);
  const dayIdx = ((54 + diffDays) % 60 + 60) % 60;
  const dayStem = dayIdx % 10;
  const dayBranch = dayIdx % 12;
  const dayGz = STEMS[dayStem] + BRANCHES[dayBranch];
  const dayWx = STEM_WX[dayStem];
  const branchWx = BRANCH_WX[dayBranch];

  // 建除十二神（按月支与日支差值推演）
  const monthBranch = (m + 1) % 12;
  const jcIdx = ((dayBranch - monthBranch) % 12 + 12) % 12;
  const jianchu = JIANCHU[jcIdx];
  const isHuangdao = HUANGDAO.has(jianchu);

  // 水命（坎水 ☵）专属五行生克判定
  let waterRelation = '';
  let luckLevel = '平';
  let luckTone = 'warn';
  let yi = [];
  let ji = [];
  let advice = '';

  if (dayWx === '金' || branchWx === '金') {
    waterRelation = '金生水 · 印星护身';
    luckLevel = isHuangdao ? '大吉（黄道印旺）' : '吉（金水相生）';
    luckTone = 'up';
    yi = ['低吸离火核心', '分批布局', '复盘调仓'];
    ji = ['犹豫踏空', '情绪化割肉'];
    advice = '今日金气生水，印星护身，水命身旺可胜离火大财，最宜从容低吸 AI/半导体核心标的。';
  } else if (dayWx === '水' || branchWx === '水') {
    waterRelation = '水助水 · 比劫帮身';
    luckLevel = isHuangdao ? '吉（水旺济火）' : '小吉（水火既济）';
    luckTone = 'up';
    yi = ['顺势持股', '水火既济配置', '美股亥时操作'];
    ji = ['过度杠杆', '频繁换手'];
    advice = '今日比劫助水，坎水得力与九紫离火成「既济」之象，利于稳健持有与顺势交易。';
  } else if (dayWx === '火') {
    waterRelation = '火旺耗水 · 财多身弱';
    luckLevel = isHuangdao ? '平（防财多身弱）' : '慎（火燥耗水）';
    luckTone = 'down';
    yi = ['保留现金/SGOV(金水)', '高抛止盈', '严守止损'];
    ji = ['满仓追高离火', '重仓3x杠杆'];
    advice = '流年火旺叠今日火日，火气过燥易熬干坎水；切忌追高离火妖股，宜留足现金（金生水）稳控回撤。';
  } else if (dayWx === '土') {
    waterRelation = '土克水 · 官杀压身';
    luckLevel = isHuangdao ? '平（以守为攻）' : '慎（官杀克身）';
    luckTone = 'warn';
    yi = ['观察等待', '严控仓位', '轻仓试探'];
    ji = ['逆势抄底', '重仓博弈'];
    advice = '今日土气克水，盘面易现反复震荡与情绪压制，水命宜以守为攻，等待金水旺时再动。';
  } else {
    waterRelation = '水生木 · 食伤生财';
    luckLevel = isHuangdao ? '小吉（食伤生财）' : '平（轻仓博弈）';
    luckTone = 'warn';
    yi = ['波段高抛低吸', '关注光伏/传媒(木火)'];
    ji = ['恋战贪多', '无止损硬扛'];
    advice = '今日水生木、木生火，食伤通关联动离火，适合轻仓波段快进快出，见好就收。';
  }

  return {
    solarStr,
    lunarText,
    yearGz,
    yearWx,
    dayGz,
    dayWx,
    branchWx,
    jianchu: `${jianchu}日`,
    isHuangdao,
    waterRelation,
    luckLevel,
    luckTone,
    yi,
    ji,
    advice,
    auspiciousHours: [
      { name: '申时 (15:00–17:00)', wx: '申金生水', note: 'A股收盘复盘、制定晚间美股计划最宜' },
      { name: '酉时 (17:00–19:00)', wx: '酉金生水', note: '美股盘前观察期指与宏观数据，印星护身' },
      { name: '亥时 (21:00–23:00)', wx: '亥水当令', note: '恰逢美股开盘！坎水得令，最利水命出手交易' },
    ],
  };
}

function calcAssetScore(rows, qqq20d) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const last = rows[rows.length - 1];
  const prev1 = rows[rows.length - 2];
  const prev20 = rows.length >= 21 ? rows[rows.length - 21] : null;
  const avg = (n) => (rows.length < n ? null : rows.slice(-n).reduce((s, x) => s + x.close, 0) / n);
  const ma20 = avg(20);
  const ma60 = avg(60);
  const chg1d = prev1.close > 0 ? ((last.close / prev1.close) - 1) * 100 : null;
  const chg20d = prev20 && prev20.close > 0 ? ((last.close / prev20.close) - 1) * 100 : null;
  const relQqq20d = chg20d != null && qqq20d != null ? chg20d - qqq20d : null;

  let score = 50;
  if (ma20 != null) score += last.close > ma20 ? 15 : -12;
  if (ma60 != null) score += last.close > ma60 ? 15 : -12;
  if (chg20d != null) score += Math.max(-15, Math.min(15, chg20d * 1.1));
  if (relQqq20d != null) score += Math.max(-10, Math.min(10, relQqq20d * 0.8));
  score = Math.max(5, Math.min(98, Math.round(score)));

  const status = score >= 68 ? '离火当令 · 强势' : score >= 45 ? '离火平稳 · 震荡' : '离火休囚 · 偏弱';
  const tone = score >= 68 ? 'up' : score >= 45 ? 'warn' : 'down';

  return {
    price: r2(last.close),
    date: last.date,
    chg1dPct: r2(chg1d),
    chg20dPct: r2(chg20d),
    relQqq20dPct: r2(relQqq20d),
    ma20: r2(ma20),
    ma60: r2(ma60),
    score,
    status,
    tone,
  };
}

function buildLihuoVerdict(almanac, assets, fireIndex, qqq20d) {
  const strongCnt = assets.filter((a) => a.score >= 65).length;
  const weakCnt = assets.filter((a) => a.score < 45).length;

  // 卦象判定（水命坎水 vs 九紫离火强弱）
  let hexagram = '䷾ 水火既济';
  let label = '水火既济 · 稳中求财';
  let tone = 'up';
  if (fireIndex >= 68 && almanac.luckTone === 'down') {
    hexagram = '䷿ 火水未济';
    label = '火旺耗水 · 防追高过燥';
    tone = 'down';
  } else if (fireIndex < 45) {
    hexagram = '䷜ 坎为水（离火休囚）';
    label = '离火暂歇 · 坎水蓄势待发';
    tone = 'warn';
  } else if (almanac.luckTone === 'up' && fireIndex >= 55) {
    hexagram = '䷾ 水火既济（金水助身）';
    label = '既济大吉 · 顺势布局离火';
    tone = 'up';
  }

  const dims = [
    {
      name: '九紫离火强弱总指数',
      value: `${fireIndex} / 100`,
      tone: fireIndex >= 65 ? 'up' : fireIndex < 45 ? 'down' : 'warn',
      conclusion: fireIndex >= 65 ? '火运当令' : fireIndex < 45 ? '火气休囚' : '温和震荡',
      detail: `${assets.length} 大离火支柱 ${strongCnt} 强 / ${weakCnt} 弱（基准 QQQ 20日 ${qqq20d != null ? (qqq20d >= 0 ? '+' : '') + qqq20d + '%' : '—'}）`,
    },
    {
      name: '水命今日五行生克',
      value: `${almanac.dayGz}日 (${almanac.dayWx}${almanac.branchWx})`,
      tone: almanac.luckTone,
      conclusion: almanac.waterRelation,
      detail: `${almanac.jianchu} · ${almanac.isHuangdao ? '黄道吉日' : '黑道平守'} · ${almanac.luckLevel}`,
    },
    {
      name: '今日易经卦象',
      value: hexagram,
      tone,
      conclusion: label,
      detail: '水克火为财，身旺有金水相生则胜财，火过燥则留现金（金）润局',
    },
    {
      name: '美股开盘吉时共振',
      value: '亥时 21:00–23:00',
      tone: 'up',
      conclusion: '亥水当令助水命',
      detail: '申酉金时（15–19点）宜复盘定策，亥水时恰逢美股开盘利从容出手',
    },
  ];

  // 今日水命命盘操盘建议 + 命理/量化分析原因
  let tradeAdvice = '';
  let tradeReason = '';
  if (fireIndex < 45 && almanac.luckTone === 'up') {
    tradeAdvice = '【水命操盘建议】轻仓试探（20%–30%），分批低吸离火核心（NVDA/SOXX），其余留 SGOV 吃息；优选亥时（21:00–23:00）美股开盘分批下单。';
    tradeReason = `原因：${almanac.dayGz}日（${almanac.waterRelation}）水命身旺能担财，但当前离火总指数仅 ${fireIndex}/100（离火休囚、板块普遍低于均线），宜「水火既济、以小博大」，切忌一次性满仓。`;
  } else if (fireIndex >= 68 && almanac.luckTone === 'down') {
    tradeAdvice = '【水命操盘建议】逢高减仓止盈，严禁追高与 3x 杠杆，保留 50%+ 现金/SGOV（金水护身）。';
    tradeReason = `原因：离火指数高达 ${fireIndex}/100 且遇${almanac.dayGz}日（${almanac.waterRelation}），火势过燥易成「火水未济、财多身弱」，防高位剧烈回撤熬干坎水。`;
  } else if (fireIndex >= 65 && almanac.luckTone === 'up') {
    tradeAdvice = '【水命操盘建议】顺势持股或加仓至 50%–70%，重点配置木火/纯火强势龙头，申酉时复盘、亥时顺势跟进。';
    tradeReason = `原因：${almanac.dayGz}日（${almanac.waterRelation}）得金水护身，叠加离火当令（${fireIndex}/100，${strongCnt} 强），构成「水火既济大吉」，正是水克火取财主升窗口。`;
  } else {
    tradeAdvice = '【水命操盘建议】中性控仓（30%–40%），多看少动、高抛低吸波段为主，重点观察木（META）等强势分支轮动。';
    tradeReason = `原因：今日${almanac.dayGz}日（${almanac.jianchu} · ${almanac.waterRelation}），离火指数 ${fireIndex}/100 处于 ${strongCnt} 强 ${weakCnt} 弱分化格局，宜守纪律等金水旺日共振。`;
  }

  // 克制风控对照：大盘撤退雷达亮红/黑灯（≥60）时附注理性提示，避免娱乐卦象与实战风控冲突
  let riskNotice = '';
  try {
    const { buildRetreatRadar } = require('./strategies/retreat-radar');
    const rr = buildRetreatRadar();
    if (rr && Number.isFinite(rr.totalScore) && rr.totalScore >= 60) {
      riskNotice = `大盘风控红灯对照：当前撤退雷达 ${rr.totalScore}/100（${rr.tier?.pill || '红灯'}），命理卦象仅作节奏趣味参考，实战请严格遵守清零融资纪律。`;
      dims.push({
        name: '大盘量化风控对照',
        value: `${rr.totalScore} / 100`,
        tone: 'down',
        conclusion: rr.tier?.pill || '红灯警戒',
        detail: '策略与风控页已亮红灯：娱乐卦象仅供参考，严禁在红灯区借卦象重仓追高或加杠杆',
      });
    }
  } catch { /* ignore */ }

  return {
    hexagram,
    label,
    tone,
    fireIndex,
    riskNotice,
    summary: `【${almanac.lunarText} · ${almanac.yearGz}年 ${almanac.dayGz}日】${tradeAdvice} ${tradeReason}`,
    dims,
  };
}

function readFallbackHist(symbol) {
  try {
    const lead = db.kvGet('leading')?.value;
    if (!lead) return [];
    const toOhlc = (arr) => (Array.isArray(arr) ? arr.filter((p) => p && p.d && Number.isFinite(p.v)).map((p) => ({ date: p.d, close: p.v })) : []);
    if (symbol === 'QQQ') return toOhlc(lead.qqq);
    const semiCard = (lead.semi?.cards || []).find((c) => c.key === symbol);
    if (semiCard?.hist?.length) return toOhlc(semiCard.hist);
    const mag = (lead.mag7 || []).find((m) => m.key === symbol);
    if (mag?.hist?.length) return toOhlc(mag.hist);
    for (const g of lead.groups || []) {
      const it = (g.items || []).find((x) => x.key === symbol || x.symbol === symbol);
      if (it?.hist?.length) return toOhlc(it.hist);
    }
  } catch { /* ignore */ }
  return [];
}

function fetchEastmoneyUsKline(secid) {
  return new Promise((resolve, reject) => {
    if (!secid) return reject(new Error('no secid'));
    const url = `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid=${secid}&fields1=f1,f2,f3&fields2=f51,f53&klt=101&fqt=1&beg=20240101&end=20500101&lmt=260`;
    const req = https.get(url, { family: 4, timeout: 12000, headers: { 'User-Agent': 'Mozilla/5.0' } }, (res) => {
      let raw = '';
      res.on('data', (c) => { raw += c; });
      res.on('end', () => {
        try {
          const j = JSON.parse(raw);
          const lines = j?.data?.klines;
          if (!Array.isArray(lines) || lines.length < 2) return reject(new Error('东财美股K线不足'));
          const rows = lines.map((l) => {
            const [date, close] = String(l).split(',');
            return { date, close: Number(close) };
          }).filter((x) => x.date && Number.isFinite(x.close));
          resolve(rows);
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
  });
}

async function fetchYahooViaCurl(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`;
  const headers = { Accept: 'application/json,text/plain,*/*', Referer: 'https://finance.yahoo.com/' };
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    let text;
    try {
      text = await curlGet(url, { timeout: 20, proxy: PROXY || undefined, headers });
    } catch (e) {
      lastErr = e;
      continue;
    }
    try {
      const json = JSON.parse(text);
      const r = json.chart?.result?.[0];
      if (!r) throw new Error(`Yahoo ${symbol} 无数据`);
      const q = r.indicators?.quote?.[0] || {};
      const rows = (r.timestamp || []).map((t, i) => ({ date: new Date(t * 1000).toISOString().slice(0, 10), close: q.close?.[i] }))
        .filter((x) => x.date && Number.isFinite(x.close));
      if (rows.length >= 2) return rows;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error(`Yahoo ${symbol} 无数据`);
}

async function fetchSinaUsDaily(symbol) {
  const url = `https://stock.finance.sina.com.cn/usstock/api/jsonp.php/var%20_x=/US_MinKService.getDailyK?symbol=${encodeURIComponent(symbol)}&___qn=3`;
  const text = await curlGet(url, { timeout: 20, proxy: PROXY || undefined, headers: { Accept: '*/*', Referer: 'https://finance.sina.com.cn' } });
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) throw new Error('新浪日线非 JSON');
  const arr = JSON.parse(text.slice(start, end + 1));
  if (!Array.isArray(arr) || !arr.length) throw new Error('新浪日线无数据');
  const rows = arr.map((x) => ({ date: String(x.d || ''), close: Number(x.c) }))
    .filter((x) => x.date && Number.isFinite(x.close) && x.close > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  return rows.slice(-260);
}

async function fetchEastmoneyQuote(secid) {
  const url = `https://push2.eastmoney.com/api/qt/stock/get?fltt=2&invt=2&secid=${secid}&fields=f43,f57,f58,f60,f86,f170`;
  const text = await curlGet(url, { timeout: 12, proxy: PROXY || undefined });
  const j = JSON.parse(text);
  const d = j && j.data;
  if (!d || !Number.isFinite(Number(d.f43)) || Number(d.f43) <= 0) throw new Error('东财无报价');
  const date = d.f86 ? new Date(Number(d.f86) * 1000).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
  return { date, close: Number(d.f43) };
}

async function fetchWithFallback(symbol, emSecid, errors) {
  if (emSecid) {
    try {
      const rows = await fetchEastmoneyUsKline(emSecid);
      if (rows.length >= 2) return rows;
    } catch { /* fallback to Sina */ }
  }
  try {
    const rows = await fetchSinaUsDaily(symbol);
    if (rows.length >= 2) return rows;
  } catch { /* fallback to Yahoo */ }
  try {
    const rows = await fetchYahooOhlc(symbol, '1y');
    if (Array.isArray(rows) && rows.length >= 2) return rows;
  } catch { /* try curl + realtime quote */ }
  try {
    const rows = await fetchYahooViaCurl(symbol);
    if (rows.length >= 2) return rows;
  } catch { /* try realtime quote */ }
  if (emSecid) {
    try {
      const q = await fetchEastmoneyQuote(emSecid);
      if (q) return [q, q];
    } catch { /* fall through */ }
  }
  const fb = readFallbackHist(symbol);
  if (fb.length >= 2) return fb;
  errors.push(`${symbol}: 日线行情暂不可用`);
  return [];
}

async function collect() {
  const errors = [];
  const now = new Date();
  const almanac = calcAlmanac(now);
  const next5Days = [0, 1, 2, 3, 4].map((offset) => {
    const dt = new Date(now.getTime() + offset * 86400000);
    const a = calcAlmanac(dt);
    return {
      solarStr: a.solarStr,
      dayGz: a.dayGz,
      dayWx: a.dayWx + a.branchWx,
      jianchu: a.jianchu,
      isHuangdao: a.isHuangdao,
      waterRelation: a.waterRelation,
      luckLevel: a.luckLevel,
      luckTone: a.luckTone,
    };
  });

  const [qqqRes, ...assetResults] = await Promise.all([
    fetchWithFallback('QQQ', '105.QQQ', errors),
    ...LIHUO_ASSETS.map((meta) =>
      fetchWithFallback(meta.symbol, meta.emSecid, errors).then((rows) => ({ meta, rows }))
    ),
  ]);

  const qqqHist = Array.isArray(qqqRes)
    ? qqqRes.map((b) => ({ d: b.date, v: r2(b.close) })).filter((b) => b.d && b.v != null)
    : [];
  let qqq20d = null;
  if (qqqHist.length >= 21) {
    const last = qqqHist[qqqHist.length - 1].v;
    const prev20 = qqqHist[qqqHist.length - 21].v;
    if (prev20 > 0) qqq20d = r2(((last - prev20) / prev20) * 100);
  }

  const assets = assetResults.map(({ meta, rows }) => {
    const stat = calcAssetScore(rows, qqq20d);
    const hist = rows.map((b, i, arr) => {
      const avg = (n) => {
        if (i + 1 < n) return null;
        let s = 0;
        for (let k = i - n + 1; k <= i; k++) s += arr[k].close;
        return r2(s / n);
      };
      return { d: b.date, v: r2(b.close), m20: avg(20), m60: avg(60) };
    });
    return {
      symbol: meta.symbol,
      name: meta.name,
      pillar: meta.pillar,
      element: meta.element,
      color: meta.color,
      ...(stat || { price: null, date: null, chg1dPct: null, chg20dPct: null, relQqq20dPct: null, ma20: null, ma60: null, score: 50, status: '数据暂缺', tone: 'warn' }),
      hist,
    };
  });

  const validScores = assets.map((a) => a.score).filter((x) => Number.isFinite(x));
  const fireIndex = validScores.length ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : 50;
  const verdict = buildLihuoVerdict(almanac, assets, fireIndex, qqq20d);

  // 五行（水木金火土）强弱趋势：映射到离火实盘支柱 + QQQ（坎水基准，与其余四行统一 calcAssetScore 量纲）
  const bySym = new Map(assets.map((a) => [a.symbol, a]));
  const qqqStat = calcAssetScore(qqqRes, qqq20d);
  const wuxingSeries = [
    { key: '火', label: '火（离火·NVDA）', shortLabel: '火', color: '#f87171', hist: bySym.get('NVDA')?.hist || [], score: bySym.get('NVDA')?.score ?? 50 },
    { key: '木', label: '木（生火·META）', shortLabel: '木', color: '#34d399', hist: bySym.get('META')?.hist || [], score: bySym.get('META')?.score ?? 50 },
    { key: '金', label: '金（硬件·SMH）',  shortLabel: '金', color: '#f5b942', hist: bySym.get('SMH')?.hist || [],  score: bySym.get('SMH')?.score ?? 50 },
    { key: '土', label: '土（实业·TSLA）', shortLabel: '土', color: '#fb923c', hist: bySym.get('TSLA')?.hist || [], score: bySym.get('TSLA')?.score ?? 50 },
    { key: '水', label: '水（坎水·QQQ）',  shortLabel: '水', color: '#38bdf8', hist: qqqHist, score: qqqStat?.score ?? 50 },
  ];

  return {
    updatedAt: now.toISOString(),
    almanac,
    next5Days,
    fireIndex,
    verdict,
    wuxingSeries,
    assets,
    qqqHist,
    qqq20d,
    errors,
  };
}

function normalizeLihuoSnapshot(snap) {
  if (!snap || typeof snap !== 'object') return snap;
  if (Array.isArray(snap.qqqHist) && snap.qqqHist.length) return snap;
  const qqqHist = getLocalSeries('QQQ', { limit: 320 });
  if (!qqqHist.length) return snap;
  let qqq20d = snap.qqq20d;
  if (qqq20d == null && qqqHist.length >= 21) {
    const last = qqqHist[qqqHist.length - 1].v;
    const prev20 = qqqHist[qqqHist.length - 21].v;
    if (prev20 > 0) qqq20d = r2(((last - prev20) / prev20) * 100);
  }
  let wuxingSeries = snap.wuxingSeries;
  if (Array.isArray(wuxingSeries)) {
    let changed = false;
    wuxingSeries = wuxingSeries.map((s) => {
      if (!s || s.key !== '水' || (Array.isArray(s.hist) && s.hist.length)) return s;
      changed = true;
      const qqqRowsLocal = qqqHist.map((p) => ({ date: p.d, close: p.v }));
      const score = calcAssetScore(qqqRowsLocal, qqq20d)?.score ?? 50;
      return { ...s, hist: qqqHist, score };
    });
    if (!changed) wuxingSeries = snap.wuxingSeries;
  }
  return { ...snap, qqqHist, qqq20d, ...(wuxingSeries ? { wuxingSeries } : {}) };
}

const cache = createSnapshotCache({
  key: KV_KEY,
  ttlMs: TTL_MS,
  label: '九紫离火',
  collect,
  validate: (v) => !!(v && Array.isArray(v.assets)),
  normalize: normalizeLihuoSnapshot,
});

function warmupLihuo() {
  return cache.warmup();
}

async function getLihuo({ force = false } = {}) {
  return cache.get({ force });
}

module.exports = { getLihuo, warmupLihuo, collect, calcAlmanac, calcAssetScore, buildLihuoVerdict, LIHUO_ASSETS, KV_KEY, TTL_MS };
