'use strict';

/**
 * 统一受控数据读写总线（DataBus — lib/data/data-bus.js）
 *
 * 目标：
 *  1. 终结下游“盲读其他模块私有 kv 字段”：所有资产读取统一返回受控信封
 *     { ok, assetId, data, quality, asOf, updatedAt, runId, stale, missing }；
 *  2. 启动一次性本地物理回填 backfillPhysicalCore()（零外部网络请求）：
 *     将既有本地 SQLite strategy-lab-bars-v1 / daily_closes / liquidity / fear-greed 历史
 *     回填进 market_bars 与 macro_series 物理底仓，立即消除多副本割裂；
 *  3. 提供轻量事件总线 emitAssetUpdated / onAssetUpdated，支撑 Phase 3/4 级联流转。
 */

const { EventEmitter } = require('events');
const db = require('../db');
const catalog = require('./catalog');
const lineage = require('./lineage');

const bus = new EventEmitter();
bus.setMaxListeners(50);

function readAsset(assetId) {
  const asset = catalog.getAsset(assetId);
  if (!asset) {
    return { ok: false, assetId, data: null, quality: 'missing', asOf: '', updatedAt: 0, runId: null, stale: false, missing: true };
  }
  const s = asset.storage || {};
  const st = db.assetGet(asset.id);
  let data = null;
  let updatedAt = st ? st.updatedAt : 0;

  if (s.type === 'kv' && s.key) {
    const row = db.kvGet(s.key);
    if (row && row.value !== undefined) {
      data = row.value;
      updatedAt = row.updatedAt || updatedAt;
    }
  } else if (s.type === 'table' && s.table === 'market_bars' && s.symbol) {
    const rows = db.barsGet(s.symbol, { freq: s.freq || '1d' });
    if (rows.length) {
      data = rows;
      updatedAt = rows[rows.length - 1].fetchedAt || updatedAt;
    } else {
      const daily = db.dailyGet(s.symbol);
      if (daily && daily.closes && Object.keys(daily.closes).length) {
        data = Object.keys(daily.closes).sort().map((d) => ({ date: d, close: Number(daily.closes[d]), adjClose: Number(daily.closes[d]) }));
        updatedAt = daily.fetchedAt || updatedAt;
      }
    }
  } else if (s.type === 'table' && s.table === 'market_facts') {
    const latest = db.aiFactLatest();
    if (latest) {
      data = latest.payload;
      updatedAt = latest.ts || updatedAt;
    }
  }

  const missing = data == null || (typeof data === 'object' && !Array.isArray(data) && data.available === false);
  const ageMs = updatedAt > 0 ? Math.max(0, Date.now() - updatedAt) : Infinity;
  const stale = !missing && ((data && data.stale) || (asset.ttlMs && ageMs > asset.ttlMs * 2.5));
  const quality = missing ? 'missing' : stale ? 'stale' : 'ok';
  const asOf = Array.isArray(data)
    ? (data.length ? String(data[data.length - 1].date || '') : '')
    : catalog.pickAsOf(data);

  return {
    ok: !missing,
    assetId: asset.id,
    data,
    quality,
    asOf,
    updatedAt,
    runId: st ? st.lastRunId : null,
    stale: !!stale,
    missing,
  };
}

/** 零外部网络请求：从本地既有快照一次性回填 market_bars 与 macro_series 物理底仓 */
function backfillPhysicalCore() {
  const report = { bars: {}, macro: {} };
  const now = Date.now();
  try {
    // 1. 回填 QQQ / SPY 16 年复权日线（strategy-lab-bars-v1 + daily_closes）
    const slBars = db.kvGet('strategy-lab-bars-v1')?.value?.bars || {};
    for (const [key, sym] of [['qqq', 'QQQ'], ['spy', 'SPY']]) {
      const arr = Array.isArray(slBars[key]) ? slBars[key] : [];
      const existing = db.barsGet(sym, { freq: '1d' });
      if (arr.length > existing.length) {
        report.bars[sym] = db.barsPut(sym, arr, { freq: '1d', source: 'backfill-strategy-lab', fetchedAt: now });
      }
    }
    // 2. 补充 daily_closes 中的最新收盘（QQQ / ^VIX）
    for (const sym of ['QQQ', '^VIX']) {
      const daily = db.dailyGet(sym);
      const closes = daily && daily.closes ? daily.closes : {};
      const pts = Object.keys(closes).sort().map((d) => ({ date: d, close: Number(closes[d]) })).filter((x) => Number.isFinite(x.close) && x.close > 0);
      if (pts.length) {
        const cur = db.barsGet(sym, { freq: '1d' });
        const lastCur = cur.length ? cur[cur.length - 1].date : '';
        const newer = pts.filter((p) => p.date > lastCur);
        if (newer.length || !cur.length) {
          report.bars[sym] = (report.bars[sym] || 0) + db.barsPut(sym, cur.length ? newer : pts, { freq: '1d', source: 'backfill-daily', fetchedAt: daily.fetchedAt || now });
        }
      }
    }
    // 3. 回填 macro_series（流动性曲线 + CNN Fear&Greed 历史）
    const liq = db.kvGet('liquidity')?.value || null;
    if (liq && Array.isArray(liq.rows)) {
      const net = liq.rows.find((r) => r && r.key === 'net');
      if (net && Array.isArray(net.hist) && net.hist.length) {
        const cur = db.macroGet('FRED:NET_LIQ');
        if (net.hist.length > cur.length) {
          report.macro['FRED:NET_LIQ'] = db.macroPut('FRED:NET_LIQ', net.hist, { unit: 'B', source: 'backfill-liquidity', fetchedAt: now });
        }
      }
    }
    const fg = db.kvGet('fear-greed')?.value || null;
    if (fg && Array.isArray(fg.history) && fg.history.length) {
      const pts = fg.history
        .map((p) => ({ date: new Date(Number(p.t)).toISOString().slice(0, 10), value: Number(p.v) }))
        .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && Number.isFinite(x.value));
      const cur = db.macroGet('CNN:FNG');
      if (pts.length > cur.length) {
        report.macro['CNN:FNG'] = db.macroPut('CNN:FNG', pts, { unit: 'score', source: 'backfill-cnn', fetchedAt: now });
      }
    }
    lineage.syncCatalogFromDb();
  } catch (e) {
    report.error = String((e && e.message) || e);
  }
  return report;
}

function emitAssetUpdated(event) {
  bus.emit('asset:updated', event);
}

function onAssetUpdated(listener) {
  bus.on('asset:updated', listener);
  return () => bus.off('asset:updated', listener);
}

module.exports = {
  readAsset,
  backfillPhysicalCore,
  emitAssetUpdated,
  onAssetUpdated,
};
