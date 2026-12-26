'use strict';

/**
 * 散户社群情绪反指采集器（中国境内直连优先）
 *
 * 主源：东方财富股吧（https://guba.eastmoney.com/list,usQQQ,f.html & list,usTQQQ,f.html）
 *      中国境内免代理、免登录、免 API Key 直连，确定性统计近 14 日真实发帖量与亢奋/恐慌词频比。
 * 降级源：ApeWisdom（Reddit WSB/stocks 免费公开 JSON，仅在东财不可用时尝试）。
 * 均失败：返回 { available: false, stale: true }，前端如实标「数据欠缺」，绝不伪造数据。
 * 缓存：SQLite kv('retail-sentiment-v1') + 内存 30 分钟 TTL（SWR）。
 */

const https = require('https');
const db = require('./db');
const lineage = require('./data/lineage');

const KV_KEY = 'retail-sentiment-v1';
const TTL_MS = 30 * 60 * 1000;
const GUBA_BARS = ['usQQQ', 'usTQQQ'];

// 公开可审计的中文散户亢奋/FOMO 关键词与恐慌/割肉关键词词典
const EUPHORIA_RE = /暴涨|新高|翻倍|稳赚|起飞|梭哈|全仓|踏空|卖飞|感恩|发财|永远涨|牛市|冲啊|闭眼买|暴富|爽|哈哈哈|给力|上天|起爆|躺赢|无脑买|必涨/;
const PANIC_RE = /暴跌|崩盘|割肉|腰斩|清仓|完了|跑路|股灾|熔断|熊市|套牢|亏麻|归零|跳水|完蛋|大跌|闪崩|爆仓|绝望|惨|要命/;

function httpGetDirect(url, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        if (res.statusCode && res.statusCode >= 400) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => { body += chunk; });
        res.on('end', () => resolve(body));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('timeout'));
    });
  });
}

function parseGubaArticleList(html) {
  if (typeof html !== 'string' || !html.length) return [];
  const match = html.match(/var\s+article_list\s*=\s*(\{[\s\S]*?\});/);
  if (!match) return [];
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed && parsed.re) ? parsed.re : [];
  } catch {
    return [];
  }
}

function analyzeGubaPosts(posts, nowMs = Date.now()) {
  const cutoff14d = nowMs - 14 * 24 * 3600 * 1000;
  const cutoff7d = nowMs - 7 * 24 * 3600 * 1000;
  const dedup = new Map();

  for (const p of posts || []) {
    const title = String((p && p.post_title) || '').trim();
    if (!title) continue;
    const rawTime = String((p && (p.post_publish_time || p.post_last_time)) || '').trim();
    const ts = rawTime ? Date.parse(rawTime.replace(' ', 'T') + '+08:00') : NaN;
    const key = (p && p.post_id) ? String(p.post_id) : `${rawTime}|${title}`;
    if (!dedup.has(key)) {
      dedup.set(key, {
        title,
        ts: Number.isFinite(ts) ? ts : null,
        time: rawTime || null,
        clicks: Number(p && p.post_click_count) || 0,
      });
    }
  }

  const all = Array.from(dedup.values());
  const recent14 = all.filter((x) => x.ts !== null && x.ts >= cutoff14d);
  // 若节假日休市导致近 14 日帖数过少，则取最新 40 条作为统计窗口并注明
  const sample = recent14.length >= 10 ? recent14 : all.slice(0, 40);
  const recent7Count = all.filter((x) => x.ts !== null && x.ts >= cutoff7d).length;

  let euphoriaCount = 0;
  let panicCount = 0;
  for (const item of sample) {
    const isEup = EUPHORIA_RE.test(item.title);
    const isPan = PANIC_RE.test(item.title);
    if (isEup && !isPan) euphoriaCount += 1;
    else if (isPan && !isEup) panicCount += 1;
  }

  const sampleSize = sample.length;
  const euphoriaPct = sampleSize ? Math.round((euphoriaCount / sampleSize) * 1000) / 10 : null;
  const panicPct = sampleSize ? Math.round((panicCount / sampleSize) * 1000) / 10 : null;
  const netEuphoriaPct = euphoriaPct !== null && panicPct !== null
    ? Math.round((euphoriaPct - panicPct) * 10) / 10
    : null;

  return {
    totalFetched: all.length,
    sampleSize,
    windowLabel: recent14.length >= 10 ? '近14日' : `最新${sampleSize}帖`,
    recent7Count,
    euphoriaCount,
    panicCount,
    euphoriaPct,
    panicPct,
    netEuphoriaPct,
    latestTime: all[0] ? all[0].time : null,
  };
}

async function fetchEastmoneyGuba() {
  const posts = [];
  const okBars = [];
  const errors = [];
  for (const bar of GUBA_BARS) {
    try {
      const html = await httpGetDirect(`https://guba.eastmoney.com/list,${bar},f.html`, 8000);
      const list = parseGubaArticleList(html);
      if (list.length) {
        posts.push(...list);
        okBars.push(bar);
      } else {
        errors.push(`${bar}: 空列表`);
      }
    } catch (e) {
      errors.push(`${bar}: ${String((e && e.message) || e)}`);
    }
  }
  if (!posts.length) {
    throw new Error(`东财股吧采集失败(${errors.join('; ')})`);
  }
  const stats = analyzeGubaPosts(posts);
  return {
    available: true,
    source: 'eastmoney_guba',
    sourceName: '东财股吧(境内直连)',
    bars: okBars,
    ...stats,
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchApeWisdomFallback() {
  const raw = await httpGetDirect('https://apewisdom.io/api/v1.0/filter/all-stocks/page/1', 7000);
  const json = JSON.parse(raw);
  const rows = Array.isArray(json && json.results) ? json.results : [];
  const targets = rows.filter((r) => r && ['QQQ', 'TQQQ', 'NVDA', 'SOXL'].includes(r.ticker));
  if (!targets.length) throw new Error('ApeWisdom 无纳指相关标的');
  const mentionsNow = targets.reduce((a, b) => a + (Number(b.mentions) || 0), 0);
  const mentionsPrev = targets.reduce((a, b) => a + (Number(b.mentions_24h_ago) || 0), 0);
  const surgeRatio = mentionsPrev > 0 ? Math.round((mentionsNow / mentionsPrev) * 100) / 100 : 1;
  const qqqRank = (targets.find((t) => t.ticker === 'QQQ') || {}).rank || null;
  return {
    available: true,
    source: 'apewisdom_wsb',
    sourceName: 'Reddit/WSB(降级)',
    mentionsNow,
    mentionsPrev,
    surgeRatio,
    qqqRank,
    fetchedAt: new Date().toISOString(),
  };
}

function readCachedSentiment() {
  const row = db.kvGet(KV_KEY);
  if (!row || !row.value) return null;
  const at = Number(row.value._at) || row.updatedAt || 0;
  return { at, data: row.value };
}

function writeCachedSentiment(data) {
  db.kvSet(KV_KEY, { ...data, _at: Date.now() });
}

let inflight = null;

async function collectRetailSentiment() {
  const startedAt = Date.now();
  try {
    const guba = await fetchEastmoneyGuba();
    writeCachedSentiment(guba);
    try {
      lineage.recordAssetRun({
        assetId: 'std.sentiment.retail_guba',
        payload: guba,
        triggerType: 'cache_refresh',
        sourceUsed: guba.source,
        status: 'ok',
        startedAt,
        finishedAt: Date.now(),
        rowsOut: guba.sampleSize || 0,
      });
    } catch { /* ignore */ }
    return { ...guba, cached: false, stale: false };
  } catch (gubaErr) {
    try {
      const wsb = await fetchApeWisdomFallback();
      writeCachedSentiment(wsb);
      try {
        lineage.recordAssetRun({
          assetId: 'std.sentiment.retail_guba',
          payload: wsb,
          triggerType: 'cache_refresh',
          sourceUsed: wsb.source,
          status: 'degraded',
          startedAt,
          finishedAt: Date.now(),
          rowsOut: wsb.mentionsNow || 0,
          error: String(gubaErr.message || gubaErr),
        });
      } catch { /* ignore */ }
      return { ...wsb, cached: false, stale: false, primaryError: String(gubaErr.message || gubaErr) };
    } catch (wsbErr) {
      const prev = readCachedSentiment();
      try {
        lineage.recordAssetRun({
          assetId: 'std.sentiment.retail_guba',
          payload: prev && prev.data ? prev.data : null,
          triggerType: 'cache_refresh',
          sourceUsed: prev && prev.data ? 'sqlite-stale' : '',
          status: prev && prev.data ? 'degraded' : 'failed',
          startedAt,
          finishedAt: Date.now(),
          error: `${gubaErr.message}; ${wsbErr.message}`,
        });
      } catch { /* ignore */ }
      if (prev && prev.data && prev.data.available) {
        return {
          ...prev.data,
          cached: true,
          stale: true,
          error: `${gubaErr.message}; ${wsbErr.message}`,
        };
      }
      return {
        available: false,
        stale: true,
        source: null,
        error: `${gubaErr.message}; ${wsbErr.message}`,
        fetchedAt: new Date().toISOString(),
      };
    }
  }
}

async function getRetailSentiment({ force = false } = {}) {
  const cached = readCachedSentiment();
  const fresh = cached && cached.data && cached.data.available && (Date.now() - cached.at < TTL_MS);
  if (!force && fresh) {
    return { ...cached.data, cached: true, stale: false };
  }
  if (!force && cached && cached.data && cached.data.available) {
    if (!inflight) {
      inflight = collectRetailSentiment().finally(() => { inflight = null; });
    }
    return { ...cached.data, cached: true, stale: true, refreshing: true };
  }
  if (!inflight) {
    inflight = collectRetailSentiment().finally(() => { inflight = null; });
  }
  return inflight;
}

function peekRetailSentiment() {
  const cached = readCachedSentiment();
  return cached && cached.data ? cached.data : null;
}

module.exports = {
  KV_KEY,
  TTL_MS,
  EUPHORIA_RE,
  PANIC_RE,
  parseGubaArticleList,
  analyzeGubaPosts,
  getRetailSentiment,
  peekRetailSentiment,
};
