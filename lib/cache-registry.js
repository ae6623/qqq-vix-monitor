'use strict';

/**
 * 全 Tab 模块缓存登记表（单一来源）：
 * 只读 kv 元信息，不解析 payload；供 GET /api/cache/stats 输出 modules 字段。
 * 新增缓存 key 必须先在模块导出常量并在此登记。
 */

const db = require('./db');
const apiCache = require('./api-cache');
const fed = require('./fed');
const institutional = require('./institutional');
const cta = require('./cta');
const leading = require('./leading');
const commodities = require('./commodities');
const liquidity = require('./liquidity');
const buybacks = require('./buybacks');
const lihuo = require('./lihuo');
const etf = require('./etf');
const etfMidterm = require('./etf-midterm');
const etfPeers = require('./etf-peers');
const qqqTop3 = require('./qqq-top3-strategy');
const rallyDriver = require('./rally-driver');
const strategyLab = require('./strategy-lab');
const cftcSpec = require('./cftc-speculative');
const chandong = require('./chandong');
const chandongBreadth = require('./chandong-breadth');
const volAlerts = require('./vol-alerts');
const m5State = require('./m5-state');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const ENTRIES = [
  // 波动率与情绪
  { key: 'vol-snapshot', label: '波动率快照', tabs: ['/vol', '/m5'], ttlMs: apiCache.VOL_SNAPSHOT_TTL },
  { key: 'fear-greed', label: '恐惧贪婪指数', tabs: ['/vol', '/m5'], ttlMs: apiCache.FEAR_GREED_TTL },
  { key: volAlerts.KV_KEY, label: '波动率告警记录', tabs: ['/vol'], ttlMs: null },
  { key: 'news-zh', label: '机构新闻译文', tabs: ['/vol', '/flows'], ttlMs: null },

  // 纳指 ETF
  { key: etf.KV_KEY, label: '纳指ETF主快照', tabs: ['/etf'], ttlMs: etf.TTL_MS },
  { key: etf.AUX_KEYS.dailySnapshots, label: 'ETF 日快照归档', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.forecastSnapshots, label: 'ETF 预判快照 V1', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.forecastSnapshotsV2, label: 'ETF 预判快照 V2', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.liveHourly, label: 'ETF 整点实时 V1', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.liveHourlyV2, label: 'ETF 整点实时 V2', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.intradayTicksV2, label: 'ETF 盘中切片 V2', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.nq00yAnchor, label: 'ETF 美股收盘锚', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.lof161130Samples, label: 'ETF 161130 均价样本', tabs: ['/etf'], ttlMs: null },
  { key: etf.AUX_KEYS.premiumArchive, label: 'ETF 溢价预判归档', tabs: ['/etf'], ttlMs: null },
  { key: etfPeers.UNIVERSE_KEY, label: '全市场纳指ETF名单', tabs: ['/etf'], ttlMs: etfPeers.UNIVERSE_TTL_MS },
  { key: etfPeers.PERIOD_KEY, label: '全市场纳指ETF走势', tabs: ['/etf'], ttlMs: 12 * HOUR },
  { key: etfPeers.IOPV_CLOSE_KEY, label: '全市场ETF IOPV收盘', tabs: ['/etf'], ttlMs: null },
  { key: etfPeers.WEEK_ARCHIVE_KEY, label: 'ETF 周预判归档', tabs: ['/etf'], ttlMs: null },
  { key: etfMidterm.KV_KEY, label: '中期选举走势对比', tabs: ['/etf'], ttlMs: etfMidterm.TTL_MS },
  { key: qqqTop3.KV_KEY, label: 'QQQ 三大稳健策略', tabs: ['/etf'], ttlMs: qqqTop3.TTL_MS },

  // 策略与风控
  { key: m5State.KV_KEY, label: 'M5+ 决策状态', tabs: ['/m5'], ttlMs: m5State.CACHE_TTL_MS },
  { key: rallyDriver.KV_KEY, label: '上涨驱动力拆解', tabs: ['/m5'], ttlMs: rallyDriver.TTL_MS },
  { key: strategyLab.KV_KEY, label: '多策略回测快照', tabs: ['/m5'], ttlMs: strategyLab.TTL_MS },
  { key: strategyLab.BARS_KEY, label: '多策略回测日线', tabs: ['/m5'], ttlMs: strategyLab.BARS_TTL_MS },
  { prefix: chandong.KV_PREFIX, label: '量化买卖点单票快照', tabs: ['/m5'], ttlMs: chandong.TTL_MS },
  { key: chandong.SCAN_KEY, label: '量化买卖点全池扫描', tabs: ['/m5'], ttlMs: chandong.TTL_MS },
  { key: chandongBreadth.KV_KEY, label: '大盘广度定锚', tabs: ['/m5'], ttlMs: chandongBreadth.TTL_MS },

  // 纳指先行与结构
  { key: leading.KV_KEY, label: '纳指先行与结构', tabs: ['/leading'], ttlMs: leading.TTL_MS },

  // 资金流与仓位
  { key: cta.KV_KEY, label: 'CTA 趋势与仓位', tabs: ['/flows'], ttlMs: cta.TTL_MS },
  { key: cftcSpec.KV_KEY, label: 'CFTC 投机资金持仓', tabs: ['/flows'], ttlMs: cftcSpec.TTL_MS },
  { prefix: 'cftc-tff-year-', label: 'CFTC 金融 TFF 年度分片', tabs: ['/flows'], ttlMs: 30 * DAY },
  { prefix: 'cftc-disagg-year-', label: 'CFTC 大宗 Disaggregated 年度分片', tabs: ['/flows'], ttlMs: 30 * DAY },

  // 美元流动性与利率
  { key: fed.KV_KEY, label: '美联储路径监控', tabs: ['/liquidity'], ttlMs: fed.TTL_MS },
  { key: institutional.KV_KEY, label: '机构持仓与新闻', tabs: ['/vol', '/flows'], ttlMs: institutional.TTL_MS },
  { key: liquidity.KV_KEY, label: '全球美元流动性', tabs: ['/liquidity'], ttlMs: liquidity.TTL_MS },
  { key: buybacks.KV_KEY, label: '美债回购监控', tabs: ['/liquidity'], ttlMs: buybacks.TTL_MS },

  // 宏观大宗定价
  { key: commodities.KV_KEY, label: '大宗商品宏观定价', tabs: ['/commodities'], ttlMs: commodities.TTL_MS },

  // 九紫离火
  { key: lihuo.KV_KEY, label: '九紫离火监控', tabs: ['/lihuo'], ttlMs: lihuo.TTL_MS },
];

function ageOf(updatedAt, now) {
  return updatedAt > 0 ? Math.max(0, now - updatedAt) : null;
}

function freshOf(has, updatedAt, ttlMs, now) {
  if (!has) return false;
  if (!ttlMs) return true;
  if (!(updatedAt > 0)) return false;
  return now - updatedAt < ttlMs;
}

function listModuleCaches() {
  const now = Date.now();
  let all = [];
  try { all = db.kvMetaKeys(); } catch { all = []; }
  const byKey = new Map(all.map((m) => [m.key, m]));

  return ENTRIES.map((entry) => {
    if (entry.prefix) {
      const rows = all.filter((m) => m.key.startsWith(entry.prefix));
      const latest = rows.reduce((mx, r) => Math.max(mx, r.updatedAt || 0), 0);
      const size = rows.reduce((sum, r) => sum + (r.size || 0), 0);
      const has = rows.length > 0;
      return {
        key: entry.prefix + '*',
        label: entry.label,
        tabs: entry.tabs,
        ttlMs: entry.ttlMs,
        has,
        fresh: freshOf(has, latest, entry.ttlMs, now),
        updatedAt: latest || null,
        ageMs: ageOf(latest, now),
        count: rows.length,
        size,
        keys: rows.map((r) => r.key),
      };
    }
    const row = byKey.get(entry.key);
    const updatedAt = row ? row.updatedAt : 0;
    const has = !!row;
    return {
      key: entry.key,
      label: entry.label,
      tabs: entry.tabs,
      ttlMs: entry.ttlMs,
      has,
      fresh: freshOf(has, updatedAt, entry.ttlMs, now),
      updatedAt: updatedAt || null,
      ageMs: ageOf(updatedAt, now),
      size: row ? row.size : 0,
    };
  });
}

function summary() {
  const modules = listModuleCaches();
  return {
    modules,
    total: modules.length,
    present: modules.filter((m) => m.has).length,
    fresh: modules.filter((m) => m.fresh).length,
    missing: modules.filter((m) => !m.has).map((m) => m.key),
  };
}

module.exports = { ENTRIES, listModuleCaches, summary };
