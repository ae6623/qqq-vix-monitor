'use strict';

/**
 * 机构持仓、Smart Money 风格因子与最新 20 条金融/AI 动态监控：
 *   1. CFTC 官方周度 TFF（Traders in Financial Futures）机构持仓：
 *      - 纳指 100 E-Mini (209742)、标普 500 E-Mini (13874A)、美债 10Y (043602)、VIX 期货 (1170E1)
 *      - 区分 Asset Managers（资管/养老金/共同基金）与 Leveraged Funds（对冲基金/CTA）净头寸与周变化
 *   2. 机构风格与 Smart Money 因子（Yahoo Finance 2 年日线）：
 *      - XLK/XLU（科技进攻 vs 公用防御）、SPLV/SPHB（低波防御 vs 高贝塔）、MTUM/SPY（动量因子）、
 *        QUAL/SPY（高质量因子）、RSP/SPY（等权抱团度）、HYG/IEF（信用偏好）、AIQ（AI 主题资金）
 *   3. 最新 20 条金融与 AI 动态（Yahoo Finance / CNBC / TechCrunch AI / VentureBeat AI RSS 聚合）
 *
 * 30 分钟 TTL，内存 + SQLite kv('institutional') 双层缓存，失败降级旧快照。
 */

const db = require('./db');
const { curlGet, PROXY } = require('./liquidity');
const { fetchYahooOhlc } = require('./cta');
const { round, mapPool, analyzeSeries, buildRatioSeries } = require('./leading');

const KV_KEY = 'institutional';
const TTL_MS = 30 * 60 * 1000;

const CFTC_CONTRACTS = [
  { code: '209742', key: 'NQ_COT', name: '纳指 100 E-Mini', note: '直接映射机构对纳指/QQQ 的真实期货多空仓位' },
  { code: '13874A', key: 'ES_COT', name: '标普 500 E-Mini', note: '反映资管与对冲基金对美股核心大盘的净风险敞口' },
  { code: '043602', key: 'ZN_COT', name: '美债 10Y 期货', note: '机构对长端利率与久期配置的真实押注（净空=看涨收益率）' },
  { code: '1170E1', key: 'VIX_COT', name: 'VIX 波动率期货', note: '对冲基金净空=做空波动率（Risk-On）；净多=买入尾部保护' },
];

const YAHOO_SYMBOLS = [
  'QQQ', 'SPY', 'XLK', 'XLU', 'SPLV', 'SPHB', 'MTUM', 'QUAL', 'RSP', 'HYG', 'IEF', 'AIQ',
];

const NEWS_FEEDS = [
  { source: 'CNBC Markets', category: '金融', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
  { source: 'CNBC Economy', category: '金融', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { source: 'Yahoo Finance', category: '金融', url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=QQQ,SPY,NVDA,^GSPC,^IXIC&region=US&lang=en-US' },
  { source: 'TechCrunch AI', category: 'AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  { source: 'VentureBeat AI', category: 'AI', url: 'https://venturebeat.com/category/ai/feed/' },
];

function decodeXml(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#8217;|&#x2019;/gi, '’')
    .replace(/&#8216;|&#x2018;/gi, '‘')
    .replace(/&#8220;|&#x201C;/gi, '“')
    .replace(/&#8221;|&#x201D;/gi, '”')
    .replace(/&#8211;/g, '–')
    .replace(/&#8212;/g, '—')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseRss(xml, source, category) {
  const items = [];
  const matches = String(xml || '').match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of matches) {
    const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const linkM = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
    const dateM = block.match(/<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i);
    const encM = block.match(/<content:encoded\b[^>]*>([\s\S]*?)<\/content:encoded>/i);
    const descM = block.match(/<description\b[^>]*>([\s\S]*?)<\/description>/i);
    const title = decodeXml(titleM?.[1]);
    const link = decodeXml(linkM?.[1]);
    const rawDate = decodeXml(dateM?.[1]);
    const encText = decodeXml(encM?.[1]);
    const descText = decodeXml(descM?.[1]);
    let contentEn = encText.length > descText.length ? encText : descText;
    // 过滤掉无实质内容或与标题完全重复的空壳新闻，自动让位
    if (!contentEn || contentEn.length < 35) continue;
    const normTitle = title.toLowerCase().replace(/[^a-z0-9]/g, '');
    const normContent = contentEn.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normContent === normTitle || (normTitle.length > 20 && normContent.length <= normTitle.length + 12)) continue;
    if (contentEn.length > 360) contentEn = contentEn.slice(0, 357).trim() + '…';

    const ts = rawDate ? Date.parse(rawDate) : NaN;
    if (!title || !link || !/^https?:\/\//i.test(link)) continue;
    items.push({
      title,
      contentEn,
      link,
      source,
      category,
      publishedAt: Number.isFinite(ts) ? new Date(ts).toISOString() : null,
      ts: Number.isFinite(ts) ? ts : 0,
    });
  }
  return items;
}

const hasZh = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));

/** 国内直连免费翻译（MyMemory，单次 ≤ 480 字符，不依赖代理；失败时若有代理再兜底 Google） */
async function translateEnToZh(text) {
  if (!text || !text.trim()) return null;
  const clipped = text.length > 460 ? text.slice(0, 457).trim() + '…' : text;
  const mmUrl = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(clipped) + '&langpair=en|zh-CN';
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // 优先直连（国内线上无代理环境可用）
      const raw = await curlGet(mmUrl, { timeout: 12 });
      const json = JSON.parse(raw);
      const out = String(json?.responseData?.translatedText || '').trim();
      if (out && !/MYMEMORY WARNING/i.test(out) && hasZh(out)) return out;
    } catch { /* 重试 */ }
    if (attempt < 1) await new Promise((r) => setTimeout(r, 500));
  }
  // 若本机配置了代理，兜底 Google Translate
  if (PROXY) {
    try {
      const gUrl = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' + encodeURIComponent(clipped);
      const raw = await curlGet(gUrl, { timeout: 10, proxy: PROXY });
      const json = JSON.parse(raw);
      if (Array.isArray(json?.[0])) {
        const out = json[0].map((seg) => seg?.[0] || '').join('').trim();
        if (hasZh(out)) return out;
      }
    } catch { /* 忽略 */ }
  }
  return null;
}

/** 并发翻译 20 条新闻的标题与正文（复用旧缓存已有中文翻译，3 路并发防限流） */
async function translateNewsItems(items, prevNewsMap) {
  const translated = await mapPool(items, 3, async (it) => {
    const cached = prevNewsMap?.get(it.link);
    if (cached && hasZh(cached.titleZh) && hasZh(cached.contentZh)) {
      return { ...it, titleZh: cached.titleZh, contentZh: cached.contentZh };
    }
    const [tZh, cZh] = await Promise.all([
      translateEnToZh(it.title),
      translateEnToZh(it.contentEn),
    ]);
    return {
      ...it,
      titleZh: tZh || it.title,
      contentZh: cZh || it.contentEn,
    };
  });
  return translated
    .map((r, idx) => (r.status === 'fulfilled' ? r.value : {
      ...items[idx],
      titleZh: items[idx].title,
      contentZh: items[idx].contentEn,
    }))
    .filter((x) => x.contentZh && x.contentZh.length >= 15);
}

/** 抓取 CFTC TFF 单个合约最近 55 周数据（内置 3 次退避重试） */
async function fetchCftcContract(spec) {
  const url = `https://publicreporting.cftc.gov/resource/gpe5-46if.json?%24limit=55&%24order=report_date_as_yyyy_mm_dd%20DESC&cftc_contract_market_code=${encodeURIComponent(spec.code)}`;
  let lastErr = null;
  let rows = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const text = await curlGet(url, {
        timeout: 18,
        proxy: PROXY || undefined,
        headers: { Accept: 'application/json' },
      });
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed) && parsed.length >= 2) {
        rows = parsed;
        break;
      }
      lastErr = new Error(`CFTC ${spec.code} 数据不足`);
    } catch (e) {
      lastErr = e;
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  if (!rows) throw lastErr || new Error(`CFTC ${spec.code} 请求失败`);

  const chronological = rows
    .map((r) => {
      const d = String(r.report_date_as_yyyy_mm_dd || '').slice(0, 10);
      const amL = Number(r.asset_mgr_positions_long || 0);
      const amS = Number(r.asset_mgr_positions_short || 0);
      const lfL = Number(r.lev_money_positions_long || 0);
      const lfS = Number(r.lev_money_positions_short || 0);
      const oi = Number(r.open_interest_all || 0);
      return { d, amNet: amL - amS, lfNet: lfL - lfS, oi };
    })
    .filter((r) => r.d)
    .reverse();

  const last = chronological[chronological.length - 1];
  const prev = chronological[chronological.length - 2];
  const amNets = chronological.map((x) => x.amNet);
  const lfNets = chronological.map((x) => x.lfNet);
  const amPct = Math.round((amNets.filter((v) => v <= last.amNet).length / amNets.length) * 100);
  const lfPct = Math.round((lfNets.filter((v) => v <= last.lfNet).length / lfNets.length) * 100);

  // 构造用于 UIKit.renderDetailChart 的历史序列（以杠杆基金净头寸千手为单位，便于叠加 QQQ）
  const hist = chronological.map((p) => ({
    d: p.d,
    v: round(p.lfNet / 1000, 2),
    m20: null,
    m60: null,
  }));

  return {
    key: spec.key,
    code: spec.code,
    label: spec.name,
    category: 'CFTC TFF',
    asOf: last.d,
    amNet: last.amNet,
    amChg1w: last.amNet - prev.amNet,
    amPct1y: amPct,
    lfNet: last.lfNet,
    lfChg1w: last.lfNet - prev.lfNet,
    lfPct1y: lfPct,
    openInterest: last.oi,
    note: spec.note,
    hist,
  };
}

/** 抓取并聚合 20 条最新金融与 AI 动态 */
async function fetchNews20(prevNewsMap) {
  const results = await mapPool(NEWS_FEEDS, 4, async (feed) => {
    const xml = await curlGet(feed.url, {
      timeout: 15,
      proxy: PROXY || undefined,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        Accept: 'application/rss+xml,application/xml,text/xml,*/*',
      },
    });
    return parseRss(xml, feed.source, feed.category);
  });

  const all = [];
  const newsErrors = [];
  results.forEach((r, idx) => {
    if (r.status === 'fulfilled') all.push(...r.value);
    else newsErrors.push(`RSS ${NEWS_FEEDS[idx].source}: ${r.reason?.message || r.reason}`);
  });

  // 按标题去重 + 按时间倒序
  const seen = new Set();
  const deduped = [];
  all.sort((a, b) => b.ts - a.ts);
  for (const it of all) {
    const norm = it.title.toLowerCase().slice(0, 60);
    if (seen.has(norm)) continue;
    seen.add(norm);
    deduped.push(it);
  }

  // 尽量均衡：金融最多先拿 10 条、AI 最多先拿 10 条，不足 20 条则用剩余补齐，最后按时间倒序
  const fin = deduped.filter((x) => x.category === '金融');
  const ai = deduped.filter((x) => x.category === 'AI');
  const picked = [...fin.slice(0, 10), ...ai.slice(0, 10)];
  if (picked.length < 20) {
    const pickedSet = new Set(picked);
    for (const it of deduped) {
      if (picked.length >= 20) break;
      if (!pickedSet.has(it)) { picked.push(it); pickedSet.add(it); }
    }
  }
  picked.sort((a, b) => b.ts - a.ts);
  const top20 = picked.slice(0, 20).map(({ ts, ...rest }) => rest);
  const translated20 = await translateNewsItems(top20, prevNewsMap);
  return {
    news: translated20,
    newsErrors,
  };
}

function buildInstVerdict(cotList, factors) {
  const nq = cotList.find((c) => c.key === 'NQ_COT') || cotList.find((c) => c.key === 'ES_COT');
  const cotName = nq?.key === 'ES_COT' ? '标普' : '纳指';
  const xlkXlu = factors.find((f) => f.key === 'XLK_XLU');
  const splvSphb = factors.find((f) => f.key === 'SPLV_SPHB');
  const mtumSpy = factors.find((f) => f.key === 'MTUM_SPY');
  const qualSpy = factors.find((f) => f.key === 'QUAL_SPY');
  const hygIef = factors.find((f) => f.key === 'HYG_IEF');
  const aiq = factors.find((f) => f.key === 'AIQ');

  let score = 0;

  // 1. CFTC 资管仓位（缺失时以高质量因子 QUAL/SPY 代理补位）
  let s1 = '资管中性持仓', t1 = 'warn', m1 = '';
  if (nq) {
    if (nq.amNet > 0 && nq.amPct1y >= 55) { s1 = '资管净多偏高'; t1 = 'up'; score += 1; }
    else if (nq.amNet < 0 || nq.amPct1y <= 30) { s1 = '资管减仓防御'; t1 = 'down'; score -= 1; }
    m1 = `净多 ${(nq.amNet / 1000).toFixed(1)}K 手（周变 ${nq.amChg1w >= 0 ? '+' : ''}${(nq.amChg1w / 1000).toFixed(1)}K · 1Y分位 ${nq.amPct1y}%）`;
  } else if (qualSpy) {
    if (qualSpy.trendScore >= 2) { s1 = '高质量龙头占优'; t1 = 'up'; score += 1; }
    else if (qualSpy.trendScore <= -2) { s1 = '高质量因子走弱'; t1 = 'down'; score -= 1; }
    m1 = `QUAL/SPY 20日 ${qualSpy.chg20dPct > 0 ? '+' : ''}${qualSpy.chg20dPct ?? '--'}%（分 ${qualSpy.trendScore}）`;
  }
  const c1 = {
    key: 'cftcAm',
    title: `1. CFTC ${cotName}资管仓位`,
    status: s1,
    tone: t1,
    metric: m1 || '等待数据刷新',
    rule: 'Asset Managers 反映养老金/共同基金长线配置方向',
  };

  // 2. CFTC 对冲基金动向（缺失时以动量因子 MTUM/SPY 代理补位）
  let s2 = '杠杆基金观望', t2 = 'flat', m2 = '';
  if (nq) {
    if (nq.lfChg1w >= 3000) { s2 = '对冲基金加多/回补'; t2 = 'up'; score += 1; }
    else if (nq.lfChg1w <= -3000) { s2 = '对冲基金加空/减仓'; t2 = 'down'; score -= 1; }
    m2 = `净头寸 ${(nq.lfNet / 1000).toFixed(1)}K 手（周变 ${nq.lfChg1w >= 0 ? '+' : ''}${(nq.lfChg1w / 1000).toFixed(1)}K · 1Y分位 ${nq.lfPct1y}%）`;
  } else if (mtumSpy) {
    if (mtumSpy.trendScore >= 2) { s2 = '动量资金加仓'; t2 = 'up'; score += 1; }
    else if (mtumSpy.trendScore <= -2) { s2 = '动量资金撤离'; t2 = 'down'; score -= 1; }
    m2 = `MTUM/SPY 20日 ${mtumSpy.chg20dPct > 0 ? '+' : ''}${mtumSpy.chg20dPct ?? '--'}%（分 ${mtumSpy.trendScore}）`;
  }
  const c2 = {
    key: 'cftcLf',
    title: '2. CFTC 对冲基金动向',
    status: s2,
    tone: t2,
    metric: m2 || '等待数据刷新',
    rule: 'Leveraged Funds 单周净增 ≥ +3K 手偏多，≤ −3K 手偏空',
  };

  // 3. 机构进攻/防御切换
  let s3 = '风格中性', t3 = 'flat';
  const atk = xlkXlu?.chg20dPct;
  const def = splvSphb?.chg20dPct;
  if ((atk != null && atk >= 1.5) && (def == null || def <= 0)) {
    s3 = '机构切向进攻'; t3 = 'up'; score += 1;
  } else if ((atk != null && atk <= -1.5) || (def != null && def >= 2.0)) {
    s3 = '机构切向防御'; t3 = 'down'; score -= 1;
  }
  const c3 = {
    key: 'style',
    title: '3. 进攻 / 防御风格切换',
    status: s3,
    tone: t3,
    metric: `XLK/XLU 20日 ${atk == null ? '--' : (atk > 0 ? '+' : '') + atk + '%'} · 低波/高贝塔 ${def == null ? '--' : (def > 0 ? '+' : '') + def + '%'}`,
    rule: '科技跑赢公用且低波跑输高贝塔为进攻；反向为机构抱团防御',
  };

  // 4. 信用与 AI 主题资金
  let s4 = '资金分化', t4 = 'flat';
  if ((hygIef?.chg20dPct ?? 0) >= 0.3 && (aiq?.trendScore ?? 0) >= 1) {
    s4 = '信用+AI 资金共振'; t4 = 'up'; score += 1;
  } else if ((hygIef?.chg20dPct ?? 0) <= -0.5 || (aiq?.trendScore ?? 0) <= -2) {
    s4 = '风险资金退潮'; t4 = 'down'; score -= 1;
  }
  const c4 = {
    key: 'creditAi',
    title: '4. 信用与 AI 主题资金',
    status: s4,
    tone: t4,
    metric: `HYG/IEF 20日 ${hygIef?.chg20dPct ?? '--'}% · AIQ 20日 ${aiq?.chg20dPct ?? '--'}%（分 ${aiq?.trendScore ?? '--'}）`,
    rule: '信用偏好与 AI 主题 ETF 同步走强确认机构风险偏好回升',
  };

  let verdict = '机构多空分歧 · 谨慎观望';
  let tone = 'warn';
  if (score >= 3) { verdict = '机构全面偏多 · 顺风加仓'; tone = 'up'; }
  else if (score >= 1) { verdict = '机构温和偏多 · 结构做多'; tone = 'up'; }
  else if (score <= -3) { verdict = '机构全面防御 · 规避风险'; tone = 'down'; }
  else if (score <= -1) { verdict = '机构偏防御 · 逢高减仓'; tone = 'down'; }

  const conclusion = `CFTC 纳指资管（${s1}）、对冲基金（${s2}）、风格切换（${s3}）、信用与 AI 资金（${s4}） → 综合机构得分 ${score > 0 ? '+' : ''}${score} / 4，判定机构资金态度为「${verdict}」。`;
  return { verdict, tone, score, conclusion, indicators: [c1, c2, c3, c4] };
}

async function collect() {
  const prevRow = db.kvGet(KV_KEY)?.value || mem || null;
  const prevCotMap = new Map((prevRow?.cot || []).map((c) => [c.key, c]));
  const prevFacMap = new Map((prevRow?.factors || []).map((f) => [f.key, f]));
  const prevNewsMap = new Map((prevRow?.news || []).map((n) => [n.link, n]));

  const [cotRes, yahooRes, newsPack] = await Promise.all([
    mapPool(CFTC_CONTRACTS, 2, (c) => fetchCftcContract(c)),
    mapPool(YAHOO_SYMBOLS, 4, async (sym) => {
      const candles = await fetchYahooOhlc(sym, '2y');
      return { sym, rows: candles.map((c) => ({ d: c.date, v: c.close })) };
    }),
    fetchNews20(prevNewsMap),
  ]);

  const errors = [...(newsPack.newsErrors || [])];
  const cot = [];
  cotRes.forEach((r, idx) => {
    const spec = CFTC_CONTRACTS[idx];
    if (r.status === 'fulfilled') cot.push(r.value);
    else {
      errors.push(`CFTC ${spec.code}: ${r.reason?.message || r.reason}`);
      if (prevCotMap.has(spec.key)) cot.push(prevCotMap.get(spec.key));
    }
  });

  const ymap = {};
  yahooRes.forEach((r, idx) => {
    if (r.status === 'fulfilled') ymap[r.value.sym] = r.value.rows;
    else errors.push(`Yahoo ${YAHOO_SYMBOLS[idx]}: ${r.reason?.message || r.reason}`);
  });

  const factorDefs = [
    ['XLK_XLU', analyzeSeries('XLK_XLU', 'XLK / XLU（科技 vs 公用事业）', '进攻/防御', buildRatioSeries(ymap.XLK, ymap.XLU, 1), 4, '上行=机构增配科技进攻；下行=机构切向公用事业避险')],
    ['SPLV_SPHB', analyzeSeries('SPLV_SPHB', 'SPLV / SPHB（低波 vs 高贝塔）', '进攻/防御', buildRatioSeries(ymap.SPLV, ymap.SPHB, 1), 4, '上行=机构买低波防御；下行=机构追高弹性成长')],
    ['MTUM_SPY', analyzeSeries('MTUM_SPY', 'MTUM / SPY（动量因子相对强度）', '因子风格', buildRatioSeries(ymap.MTUM, ymap.SPY, 1), 4, '衡量趋势抱团因子是否持续跑赢大盘')],
    ['QUAL_SPY', analyzeSeries('QUAL_SPY', 'QUAL / SPY（高质量因子）', '因子风格', buildRatioSeries(ymap.QUAL, ymap.SPY, 1), 4, '机构在震荡期偏爱高 ROE、低杠杆龙头资产')],
    ['RSP_SPY', analyzeSeries('RSP_SPY', 'RSP / SPY（标普等权 vs 市值加权）', '抱团度', buildRatioSeries(ymap.RSP, ymap.SPY, 1), 4, '下行=机构高度抱团超大盘权重；上行=资金向中小盘扩散')],
    ['HYG_IEF', analyzeSeries('HYG_IEF', 'HYG / IEF（高收益债 vs 7-10Y国债）', '信用偏好', buildRatioSeries(ymap.HYG, ymap.IEF, 1), 4, '机构信贷市场风险偏好高频温度计')],
    ['AIQ', analyzeSeries('AIQ', 'AIQ（全球 AI 与大数据 ETF）', 'AI 主题资金', ymap.AIQ, 2, '机构配置 AI 产业链软硬件的资金动量代表')],
  ];
  const factors = factorDefs.map(([k, val]) => val || prevFacMap.get(k)).filter(Boolean);

  const verdict = buildInstVerdict(cot, factors);
  const qqqHist = (ymap.QQQ || []).slice(-320).map((r) => ({ d: r.d, v: round(r.v, 2) }));
  const asOf = ymap.QQQ?.[ymap.QQQ.length - 1]?.d || cot[0]?.asOf || null;

  return {
    generatedAt: new Date().toISOString(),
    asOf,
    cotAsOf: cot[0]?.asOf || null,
    verdict,
    cot,
    factors,
    news: newsPack.news || [],
    qqq: qqqHist,
    errors,
  };
}

function readCache() {
  const row = db.kvGet(KV_KEY);
  if (!row || !row.value || !Array.isArray(row.value.factors)) return null;
  const zhCount = (row.value.news || []).filter((n) => hasZh(n.titleZh) && hasZh(n.contentZh)).length;
  if (zhCount < 5) return null;
  return { ...row.value, _at: row.updatedAt };
}

let mem = null;
let memAt = 0;
let inflight = null;

async function getInstitutional({ force = false } = {}) {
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

module.exports = { getInstitutional, collect, KV_KEY };
