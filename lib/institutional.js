'use strict';

/**
 * 机构持仓、Smart Money 风格因子与最新金融/AI 动态监控：
 *   1. CFTC 官方周度 TFF（Traders in Financial Futures）机构持仓：
 *      - 纳指 100 E-Mini (209742)、标普 500 E-Mini (13874A)、美债 10Y (043602)、VIX 期货 (1170E1)
 *      - 区分 Asset Managers（资管/养老金/共同基金）与 Leveraged Funds（对冲基金/CTA）净头寸与周变化
 *   2. 机构风格与 Smart Money 因子（Yahoo Finance 2 年日线）：
 *      - XLK/XLU（科技进攻 vs 公用防御）、SPLV/SPHB（低波防御 vs 高贝塔）、MTUM/SPY（动量因子）、
 *        QUAL/SPY（高质量因子）、RSP/SPY（等权抱团度）、HYG/IEF（信用偏好）、AIQ（AI 主题资金）
 *   3. 最新 36 条金融与 AI 动态（多源 RSS / Atom 聚合）
 *
 * 30 分钟 TTL，内存 + SQLite kv('institutional') 双层缓存，失败降级旧快照。
 */

const db = require('./db');
const { curlGet, PROXY } = require('./liquidity');
const { fetchYahooOhlc } = require('./cta');
const { getContracts: getCftcContracts } = require('./cftc');
const { round, mapPool, analyzeSeries, buildRatioSeries } = require('./leading');
const { translateEnToZh, getLastError: getTranslateLastError } = require('./translate');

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
  { source: 'CNBC Top', category: '金融', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
  { source: 'CNBC Markets', category: '金融', url: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
  { source: 'CNBC Economy', category: '金融', url: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { source: 'Yahoo Finance', category: '金融', url: 'https://feeds.finance.yahoo.com/rss/2.0/headline?s=QQQ,SPY,NVDA,^GSPC,^IXIC&region=US&lang=en-US' },
  { source: 'MarketWatch Top', category: '金融', url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  { source: 'MarketWatch Markets', category: '金融', url: 'https://feeds.content.dowjones.io/public/rss/mw_marketpulse' },
  { source: 'WSJ Markets', category: '金融', url: 'https://feeds.a.dj.com/rss/RSSMarketsMain.xml' },
  { source: 'Federal Reserve', category: '金融', url: 'https://www.federalreserve.gov/feeds/press_all.xml' },
  { source: 'Seeking Alpha', category: '金融', url: 'https://seekingalpha.com/market_currents.xml' },
  { source: 'CNBC Tech', category: 'AI', url: 'https://www.cnbc.com/id/19854910/device/rss/rss.html' },
  { source: 'TechCrunch AI', category: 'AI', url: 'https://techcrunch.com/category/artificial-intelligence/feed/' },
  { source: 'Ars Technica', category: 'AI', url: 'https://feeds.arstechnica.com/arstechnica/technology-lab' },
  { source: 'MIT Tech Review AI', category: 'AI', url: 'https://www.technologyreview.com/topic/artificial-intelligence/feed/' },
  { source: 'Wired AI', category: 'AI', url: 'https://www.wired.com/feed/tag/ai/latest/rss' },
  { source: 'OpenAI News', category: 'AI', url: 'https://openai.com/news/rss.xml' },
];
const NEWS_PER_FEED = 40;
const NEWS_PER_CAT = 18;
const NEWS_TOTAL = NEWS_PER_CAT * 2;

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
  const text = String(xml || '');
  const blocks = [];
  const rssMatches = text.match(/<item\b[\s\S]*?<\/item>/gi);
  if (rssMatches && rssMatches.length) {
    for (const block of rssMatches) blocks.push({ block, atom: false });
  } else {
    const atomMatches = text.match(/<entry\b[\s\S]*?<\/entry>/gi) || [];
    for (const block of atomMatches) blocks.push({ block, atom: true });
  }
  const items = [];
  for (const { block, atom } of blocks) {
    const titleM = block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    let link = '';
    if (atom) {
      const links = block.match(/<link\b[^>]*>/gi) || [];
      const alt = links.find((l) => /rel=["']alternate["']/i.test(l)) || links[0];
      const hrefM = alt && alt.match(/href=["']([^"']+)["']/i);
      link = decodeXml(hrefM?.[1]);
    } else {
      const linkM = block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i);
      link = decodeXml(linkM?.[1]);
    }
    const dateM = block.match(/<(pubDate|published|updated)\b[^>]*>([\s\S]*?)<\/\1>/i);
    const encM = block.match(/<content:encoded\b[^>]*>([\s\S]*?)<\/content:encoded>/i);
    const contentM = block.match(/<content\b[^>]*>([\s\S]*?)<\/content>/i);
    const descM = block.match(/<(description|summary)\b[^>]*>([\s\S]*?)<\/\1>/i);
    const title = decodeXml(titleM?.[1]);
    const rawDate = decodeXml(dateM?.[2]);
    const encText = decodeXml(encM?.[1] || contentM?.[1]);
    const descText = decodeXml(descM?.[2]);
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
  items.sort((a, b) => b.ts - a.ts);
  return items.slice(0, NEWS_PER_FEED);
}

const hasZh = (s) => /[\u4e00-\u9fa5]/.test(String(s || ''));

/**
 * 翻译持久层：以「新闻链接」为键，永久保存已成功的译文。
 * 核心原则 —— 翻译只成功一次就永久复用，绝不因当日配额/限流反复打外部接口。
 * 存 kv('news-zh') = { [link]: { titleZh, contentZh, at } }
 */
const ZH_KV_KEY = 'news-zh';

function zhStoreGet() {
  try {
    const row = db.kvGet(ZH_KV_KEY);
    if (row && row.value && typeof row.value === 'object') return row.value;
  } catch { /* ignore */ }
  return {};
}

/** 只保留最近 800 条，避免无限膨胀 */
function zhStorePut(map) {
  try {
    const keys = Object.keys(map);
    if (keys.length > 800) {
      keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
      for (const k of keys.slice(0, keys.length - 800)) delete map[k];
    }
    db.kvSet(ZH_KV_KEY, map);
  } catch { /* ignore */ }
}

/**
 * 并发翻译 36 条新闻：三级数据来源，优先级
 *   1. 持久层新闻译文（按 link，永久复用）—— 命中即用，零网络
 *   2. 上一次快照里的中文译文（兜底老数据）
 *   3. 实时翻译（仅当前两者都缺失时才请求外部，走 lib/translate.js 的百度通用翻译 API）
 * 关键：实时翻译失败时，**保留已有的旧中文**，绝不把英文塞进中文位。
 */
async function translateNewsItems(items, prevNewsMap) {
  const store = zhStoreGet();
  let storeDirty = false;

  const translated = await mapPool(items, 3, async (it) => {
    // 1. 持久层命中：标题与正文各自独立判定，缺哪个补哪个
    const cached = store[it.link];
    if (cached) {
      const tOk = hasZh(cached.titleZh);
      const cOk = hasZh(cached.contentZh);
      if (tOk && cOk) return { ...it, titleZh: cached.titleZh, contentZh: cached.contentZh };
      // 部分命中：缺的字段走实时翻译，成功后合并回持久层
      const [tZh, cZh] = await Promise.all([
        tOk ? Promise.resolve(cached.titleZh) : translateEnToZh(it.title),
        cOk ? Promise.resolve(cached.contentZh) : translateEnToZh(it.contentEn),
      ]);
      if (hasZh(tZh) && hasZh(cZh)) {
        store[it.link] = { titleZh: tZh, contentZh: cZh, at: Date.now() };
        storeDirty = true;
        return { ...it, titleZh: tZh, contentZh: cZh };
      }
    }
    // 2. 上次快照命中（迁移进持久层）
    const prev = prevNewsMap?.get(it.link);
    if (prev && hasZh(prev.titleZh) && hasZh(prev.contentZh)) {
      store[it.link] = { titleZh: prev.titleZh, contentZh: prev.contentZh, at: Date.now() };
      storeDirty = true;
      return { ...it, titleZh: prev.titleZh, contentZh: prev.contentZh };
    }
    // 3. 实时翻译（标题与正文分开，任一成功即用，不因一条失败丢弃全部）
    const [tZh, cZh] = await Promise.all([
      translateEnToZh(it.title),
      translateEnToZh(it.contentEn),
    ]);
    const tGood = hasZh(tZh) ? tZh : ((prev && hasZh(prev.titleZh)) ? prev.titleZh : null);
    const cGood = hasZh(cZh) ? cZh : ((prev && hasZh(prev.contentZh)) ? prev.contentZh : null);
    if (tGood && cGood) {
      store[it.link] = { titleZh: tGood, contentZh: cGood, at: Date.now() };
      storeDirty = true;
      return { ...it, titleZh: tGood, contentZh: cGood, translated: true };
    }
    // 仍有缺失：能填的填上，缺的保留原文（translated=false 供前端区分），但绝不把英文覆盖到已成功的中文上
    const fallbackZh = hasZh(tZh) ? tZh : (hasZh(it.titleZh) ? it.titleZh : it.title);
    const fallbackCz = hasZh(cZh) ? cZh : (hasZh(it.contentZh) ? it.contentZh : it.contentEn);
    const blocked = String(getTranslateLastError() || '').includes('20003');
    return {
      ...it,
      titleZh: fallbackZh,
      contentZh: fallbackCz,
      translated: hasZh(fallbackZh) && hasZh(fallbackCz),
      ...(blocked ? { untranslatable: true } : {}),
    };
  });

  if (storeDirty) zhStorePut(store);

  return translated
    .map((r, idx) => (r.status === 'fulfilled' ? r.value : {
      ...items[idx],
      titleZh: items[idx].title,
      contentZh: items[idx].contentEn,
      translated: false,
    }))
    .filter((x) => x.contentZh && x.contentZh.length >= 15);
}

/** 抓取 CFTC TFF 单个合约最近 55 周数据（官方年度 ZIP 主源，Socrata 兜底） */
async function fetchCftcContract(spec) {
  const rows = await getCftcContracts([spec.code]);
  const raw = rows.get(spec.code);
  if (!raw || raw.length < 2) throw new Error(`CFTC ${spec.code} 官方 ZIP 无数据`);

  const chronological = raw.map((r) => ({
    d: r.d,
    amNet: r.amLong - r.amShort,
    lfNet: r.lfLong - r.lfShort,
    oi: r.oi,
  }));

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

/** 抓取并聚合最新金融与 AI 动态 */
async function fetchNews36(prevNewsMap) {
  const results = await mapPool(NEWS_FEEDS, 4, async (feed) => {
    const xml = await curlGet(feed.url, {
      timeout: 18,
      proxy: PROXY || undefined,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        Accept: 'application/rss+xml,application/atom+xml,application/xml,text/xml,*/*',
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

  // 尽量均衡：金融先拿 18 条、AI 先拿 18 条，不足 36 条用剩余补齐，最后按时间倒序
  const fin = deduped.filter((x) => x.category === '金融');
  const ai = deduped.filter((x) => x.category === 'AI');
  const picked = [...fin.slice(0, NEWS_PER_CAT), ...ai.slice(0, NEWS_PER_CAT)];
  if (picked.length < NEWS_TOTAL) {
    const pickedSet = new Set(picked);
    for (const it of deduped) {
      if (picked.length >= NEWS_TOTAL) break;
      if (!pickedSet.has(it)) { picked.push(it); pickedSet.add(it); }
    }
  }
  picked.sort((a, b) => b.ts - a.ts);
  const topNews = picked.slice(0, NEWS_TOTAL).map(({ ts, ...rest }) => rest);
  const translated = await translateNewsItems(topNews, prevNewsMap);
  return {
    news: translated,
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
    fetchNews36(prevNewsMap),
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
  // 只要结构完整即视为有效缓存（不再要求中文条数，避免翻译暂不可用时无限重采打爆外部接口）
  // 未翻译条目由 healUntranslated 增量补齐，见下
  if (!Array.isArray(row.value.news) || row.value.news.length === 0) return null;
  return { ...row.value, _at: row.updatedAt };
}

let healInflight = null;

/** 限时等待 promise，超时返回 fallback，保证请求不被拖死 */
function withTimeout(promise, ms, fallback) {
  return Promise.race([
    promise.catch(() => fallback),
    new Promise((r) => setTimeout(() => r(fallback), ms)),
  ]);
}

/**
 * 缓存自愈：缓存里若存在未译条目（翻译时撞 54003 等偶发失败），增量补译。
 * 只处理最多 3 条，避免批量重采打爆百度接口；成功才写持久层与快照。
 * 返回原快照（未改动）或补译后的新快照。
 */
function healUntranslated(snapshot) {
  if (!snapshot || !Array.isArray(snapshot.news)) return Promise.resolve(snapshot);
  // 判定只看「是否真的缺中文」，不信 translated 字段（老数据无此字段会误判）
  // 已标记 untranslatable 的（如百度 20003 敏感词）不再重试，避免每次请求白打接口
  const pending = snapshot.news.filter(
    (it) => !it.untranslatable && (!hasZh(it.titleZh) || !hasZh(it.contentZh))
  );
  if (pending.length === 0) return Promise.resolve(snapshot);
  if (healInflight) return healInflight;

  healInflight = (async () => {
    const store = zhStoreGet();
    let dirty = false;
    const healed = new Map();
    const blocked = new Map();
    for (const it of pending.slice(0, 3)) {
      try {
        const [tZh, cZh] = await Promise.all([
          hasZh(it.titleZh) ? Promise.resolve(it.titleZh) : translateEnToZh(it.title),
          hasZh(it.contentZh) ? Promise.resolve(it.contentZh) : translateEnToZh(it.contentEn),
        ]);
        // 百度 20003 敏感词：永久跳过，不打标就每次重试白打接口
        const err = String(getTranslateLastError() || '');
        if (!hasZh(tZh) || !hasZh(cZh)) {
          if (err.includes('20003')) blocked.set(it.link, true);
          continue;
        }
        store[it.link] = { titleZh: tZh, contentZh: cZh, at: Date.now() };
        dirty = true;
        healed.set(it.link, { titleZh: tZh, contentZh: cZh });
      } catch { /* 单条失败不影响其它 */ }
    }
    if (dirty || blocked.size > 0) {
      if (dirty) zhStorePut(store);
      const next = {
        ...snapshot,
        news: snapshot.news.map((it) => {
          if (healed.has(it.link)) return { ...it, ...healed.get(it.link), translated: true };
          if (blocked.has(it.link)) return { ...it, untranslatable: true };
          return it;
        }),
      };
      // 敏感词打标也要落盘，否则重启后又反复重试
      try {
        const row = db.kvGet(KV_KEY);
        if (row && row.value) { db.kvSet(KV_KEY, next); mem = next; memAt = Date.now(); }
      } catch { /* ignore */ }
      return next;
    }
    return snapshot;
  })().finally(() => { healInflight = null; });

  return healInflight;
}

let mem = null;
let memAt = 0;
let inflight = null;

async function getInstitutional({ force = false } = {}) {
  if (!force && mem && Date.now() - memAt < TTL_MS) {
    // 命中内存缓存：若存在漏译条目，限时等待补译（最多 8s），避免返回英文
    const healed = await withTimeout(healUntranslated(mem), 8000, mem);
    if (healed !== mem) { mem = healed; }
    return { ...mem, cached: true, stale: false };
  }
  if (!force) {
    const disk = readCache();
    if (disk && Date.now() - (disk._at || Date.parse(disk.generatedAt)) < TTL_MS) {
      mem = disk; memAt = disk._at || Date.parse(disk.generatedAt);
      const healed = await withTimeout(healUntranslated(disk), 8000, disk);
      if (healed !== disk) { mem = healed; }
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

module.exports = { getInstitutional, collect, KV_KEY, healUntranslated };
