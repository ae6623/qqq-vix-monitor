'use strict';

/**
 * 纳指 ETF 溢价走势相似 K 线数据服务层（IO / SQLite 持久累积 / 内存缓存）。
 * - 独立存储：kv('etf-prem-hist:' + code)，不污染价格 market_bars 底仓；
 * - 数据来源：只读 kv('etf') 的 dynPremHist / navHist / hist / kill5d，与持久化历史自动合并累积；
 * - 走廊参数：统一读取 lib/etf-v2-factors.config.js 的 premiumCorridors。
 */

const db = require('./db');
const core = require('./strategies/premium-analog-core');
const { premiumCorridors } = require('./etf-v2-factors.config');

const ETF_NAMES = {
  '513300': '华夏纳指ETF',
  '513100': '国泰纳指ETF',
  '159509': '景顺纳指科技ETF',
};

const PEER_MAP = {
  '513300': '513100',
  '513100': '513300',
};

const TTL_TRADING_MS = 15 * 60 * 1000;
const TTL_IDLE_MS = 30 * 60 * 1000;
const memCache = new Map();

function isBjtTrading() {
  const bjt = new Date(Date.now() + 8 * 3600 * 1000);
  const dow = bjt.getUTCDay();
  const min = bjt.getUTCHours() * 60 + bjt.getUTCMinutes();
  return dow >= 1 && dow <= 5 && min >= 555 && min <= 910;
}

/** 合并已持久化的 kv('etf-prem-hist:' + code) 与最新 kv('etf') 增量，形成最长有效溢价序列 */
function loadAndSyncPremRows(code, etfPayload) {
  const kvKey = `etf-prem-hist:${code}`;
  const stored = db.kvGet(kvKey)?.value;
  const byDate = new Map();

  if (stored && Array.isArray(stored.rows)) {
    for (const r of stored.rows) {
      if (r && r.d && Number.isFinite(Number(r.prem))) byDate.set(r.d, { ...r });
    }
  }

  const etfItem = etfPayload && Array.isArray(etfPayload.etfs)
    ? etfPayload.etfs.find((x) => x && x.code === code)
    : null;
  const analyticsItem = etfPayload && etfPayload.analytics && Array.isArray(etfPayload.analytics.items)
    ? etfPayload.analytics.items.find((x) => x && x.code === code)
    : null;

  const navMap = new Map();
  if (etfItem && Array.isArray(etfItem.navHist)) {
    for (const nh of etfItem.navHist) {
      if (nh && nh.d) navMap.set(nh.d, nh.sgState || 'constrained');
    }
  }
  const barMap = new Map();
  if (etfItem && Array.isArray(etfItem.hist)) {
    for (const h of etfItem.hist) {
      if (h && h.d) barMap.set(h.d, { close: h.v, amtYi: h.amtYi });
    }
  }

  const srcList = (analyticsItem && Array.isArray(analyticsItem.dynPremHist) && analyticsItem.dynPremHist.length)
    ? analyticsItem.dynPremHist
    : (etfItem && Array.isArray(etfItem.premHist) ? etfItem.premHist : []);

  let changed = false;
  for (const p of srcList) {
    if (!p || !p.d || !Number.isFinite(Number(p.v))) continue;
    const prev = byDate.get(p.d);
    const bar = barMap.get(p.d);
    const sgState = navMap.get(p.d) || (prev && prev.sgState) || (etfItem && etfItem.sgState) || 'constrained';
    const nextRow = {
      d: p.d,
      prem: Math.round(Number(p.v) * 100) / 100,
      sgState,
      amtYi: (bar && Number.isFinite(Number(bar.amtYi))) ? Number(bar.amtYi) : (prev ? prev.amtYi : null),
      close: (bar && Number.isFinite(Number(bar.close))) ? Number(bar.close) : (prev ? prev.close : null),
    };
    if (!prev || prev.prem !== nextRow.prem || prev.sgState !== nextRow.sgState) {
      byDate.set(p.d, nextRow);
      changed = true;
    }
  }

  const rows = [...byDate.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  if (changed && rows.length) {
    try {
      db.kvSet(kvKey, {
        version: 'prem-hist-1.0',
        code,
        updatedAt: new Date().toISOString(),
        rows: rows.slice(-750),
      });
    } catch { /* ignore */ }
  }
  return {
    rows,
    kill5d: analyticsItem ? analyticsItem.kill5d : null,
  };
}

async function getPremiumAnalog({ code = '513300', window = 10, horizon = 5, force = false } = {}) {
  const c = ETF_NAMES[String(code)] ? String(code) : '513300';
  const win = core.PREM_CFG.windows.includes(Number(window)) ? Number(window) : core.PREM_CFG.defaultWindow;
  const hor = core.PREM_CFG.horizons.includes(Number(horizon)) ? Number(horizon) : core.PREM_CFG.defaultHorizon;
  const key = `prem-analog:${c}:${win}:${hor}`;
  const ttl = isBjtTrading() ? TTL_TRADING_MS : TTL_IDLE_MS;

  const hit = memCache.get(key);
  if (!force && hit && (Date.now() - hit.at) < ttl) {
    return { ...hit.data, cached: true };
  }

  const etfPayload = db.kvGet('etf')?.value || null;
  const { rows, kill5d } = loadAndSyncPremRows(c, etfPayload);
  const peerCode = PEER_MAP[c] || null;
  const peerData = peerCode ? loadAndSyncPremRows(peerCode, etfPayload) : null;

  const res = core.analyzePremiumAnalog(rows, {
    code: c,
    name: ETF_NAMES[c],
    corridor: premiumCorridors[c] || {},
    kill5d,
    peerCode,
    peerRows: peerData ? peerData.rows : null,
    peerCorridor: peerCode ? (premiumCorridors[peerCode] || {}) : null,
    window: win,
    horizon: hor,
  });
  if (!res.ok) throw new Error(res.error || '溢价走势分析失败');
  res.updatedAt = new Date().toISOString();
  memCache.set(key, { at: Date.now(), data: res });
  return res;
}

module.exports = {
  ETF_NAMES,
  getPremiumAnalog,
  loadAndSyncPremRows,
};
