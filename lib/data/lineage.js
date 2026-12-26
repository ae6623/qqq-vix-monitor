'use strict';

/**
 * 物理数据血缘追踪与流转账本引擎（lib/data/lineage.js）
 *
 * 职责：
 *  1. newTraceId()：生成全局链路追踪 ID（tr_<ts>_<rand>）
 *  2. recordAssetRun()：每次采集/清洗/派生/自愈完成后，自动计算摘要指纹与字段 Diff，
 *     物理落盘 data_assets（最新状态）、data_lineage_runs（不可篡改账本）、data_asset_versions（摘要版本）
 *  3. syncCatalogFromDb()：启动或查询时，将既有 SQLite kv/daily_closes/market_bars 状态同步进 data_assets，
 *     确保首次打开工厂大脑即刻呈现完整真实健康度（零空白）
 *  4. getLiveGraph() / getAssetDetail(id) / getTraceTimeline()：直接为工厂大脑动态数据依赖流转图供数
 */

const crypto = require('crypto');
const db = require('../db');
const catalog = require('./catalog');

function newTraceId(prefix = 'tr') {
  const rand = crypto.randomBytes(3).toString('hex');
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function sha1Short(obj) {
  return crypto.createHash('sha1').update(JSON.stringify(obj == null ? '' : obj)).digest('hex').slice(0, 12);
}

function summarizePayload(asset, payload) {
  if (!payload || typeof payload !== 'object') return {};
  if (asset && asset.schema && typeof asset.schema.summarize === 'function') {
    try {
      const out = asset.schema.summarize(payload);
      if (out && typeof out === 'object') return out;
    } catch { /* ignore */ }
  }
  const out = {};
  const asOf = catalog.pickAsOf(payload);
  if (asOf) out.asOf = asOf;
  if (typeof payload.available === 'boolean') out.available = payload.available;
  if (typeof payload.stale === 'boolean') out.stale = payload.stale;
  if (Array.isArray(payload.items)) out.itemCount = payload.items.length;
  else if (Array.isArray(payload.rows)) out.rowCount = payload.rows.length;
  return out;
}

function computeSummaryDiff(prevSummary, nextSummary) {
  const prev = prevSummary && typeof prevSummary === 'object' ? prevSummary : {};
  const next = nextSummary && typeof nextSummary === 'object' ? nextSummary : {};
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)]);
  const diff = {};
  for (const k of keys) {
    const a = prev[k] === undefined ? null : prev[k];
    const b = next[k] === undefined ? null : next[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) {
      diff[k] = { before: a, after: b };
    }
  }
  return diff;
}

function validateSchema(asset, payload) {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, quality: 'missing', missingFields: ['payload'] };
  }
  if (payload.available === false) {
    return { ok: false, quality: 'missing', missingFields: ['available=false'] };
  }
  const reqs = (asset && asset.schema && Array.isArray(asset.schema.required)) ? asset.schema.required : [];
  const missingFields = [];
  for (const field of reqs) {
    const parts = String(field).split('.');
    let cur = payload;
    for (const p of parts) {
      cur = cur != null && typeof cur === 'object' ? cur[p] : undefined;
    }
    if (cur === undefined || cur === null) missingFields.push(field);
  }
  if (missingFields.length) {
    return { ok: false, quality: 'degraded', missingFields };
  }
  if (payload.stale) {
    return { ok: true, quality: 'stale', missingFields: [] };
  }
  return { ok: true, quality: 'ok', missingFields: [] };
}

function snapshotUpstreamRefs(asset) {
  if (!asset || !Array.isArray(asset.upstream) || !asset.upstream.length) return [];
  const refs = [];
  for (const upId of asset.upstream) {
    const st = db.assetGet(upId);
    refs.push({
      assetId: upId,
      runId: st ? st.lastRunId : null,
      asOf: st ? st.asOf : '',
      quality: st ? st.qualityStatus : 'unknown',
    });
  }
  return refs;
}

function storageRefOf(asset) {
  const s = asset && asset.storage;
  if (!s) return '';
  if (s.type === 'kv') return `kv:${s.key}`;
  if (s.type === 'kv_prefix') return `kv:${s.prefix}*`;
  if (s.type === 'table') return `table:${s.table}${s.symbol ? `:${s.symbol}` : ''}`;
  return `${s.type}:${s.ref || ''}`;
}

/** 记录一次数据资产运行（自动算摘要 Diff + 写入 data_lineage_runs / data_assets / data_asset_versions） */
function recordAssetRun({
  assetId,
  payload = null,
  triggerType = 'cache_refresh',
  traceId = '',
  parentRunId = null,
  sourceUsed = '',
  status = 'ok',
  startedAt = Date.now(),
  finishedAt = Date.now(),
  rowsIn = 0,
  rowsOut = 0,
  error = '',
}) {
  const asset = catalog.getAsset(assetId);
  if (!asset) return null;

  const tid = traceId || newTraceId();
  const start = Number(startedAt) || Date.now();
  const finish = Math.max(start, Number(finishedAt) || Date.now());
  const durationMs = finish - start;

  const prevVers = db.assetVersionList(asset.id, 1);
  const prevSummary = prevVers.length ? prevVers[0].summary : {};
  const nextSummary = payload ? summarizePayload(asset, payload) : {};
  const diff = payload ? computeSummaryDiff(prevSummary, nextSummary) : {};
  const digest = payload ? sha1Short(nextSummary) : '';
  const schemaCheck = payload ? validateSchema(asset, payload) : { ok: false, quality: status === 'failed' ? 'error' : 'missing' };

  let finalStatus = status;
  if (status === 'ok' && !schemaCheck.ok && schemaCheck.quality === 'degraded') {
    finalStatus = 'degraded';
  }
  const qualityStatus = status === 'failed'
    ? (db.assetGet(asset.id)?.qualityStatus === 'ok' ? 'stale' : 'error')
    : schemaCheck.quality;

  const asOf = payload ? catalog.pickAsOf(payload) : (db.assetGet(asset.id)?.asOf || '');
  const payloadBytes = payload ? Buffer.byteLength(JSON.stringify(payload), 'utf8') : 0;
  const upstreamRefs = snapshotUpstreamRefs(asset);

  const runId = db.lineageRunInsert({
    traceId: tid,
    parentRunId,
    assetId: asset.id,
    layer: asset.layer,
    triggerType,
    sourceUsed: sourceUsed || (payload && payload.source) || asset.owner,
    status: finalStatus,
    startedAt: start,
    finishedAt: finish,
    durationMs,
    rowsIn,
    rowsOut,
    upstreamRefs,
    diff,
    error,
  });

  db.assetUpsert({
    assetId: asset.id,
    layer: asset.layer,
    storageRef: storageRefOf(asset),
    schemaVersion: asset.schema?.version || 1,
    qualityStatus,
    sourceUsed: sourceUsed || (payload && payload.source) || '',
    asOf,
    payloadBytes,
    recordCount: rowsOut || (Array.isArray(payload?.items) ? payload.items.length : Array.isArray(payload?.rows) ? payload.rows.length : 0),
    digest,
    lastRunId: runId || null,
    updatedAt: finish,
    lastError: error || '',
  });

  // 仅当首次落库或关键指标摘要发生变化时记录新版本快照，防止无意义膨胀
  const prevDigest = prevVers.length ? prevVers[0].digest : '';
  if (payload && runId && (digest !== prevDigest || !prevVers.length)) {
    db.assetVersionSave({
      assetId: asset.id,
      runId,
      asOf,
      digest,
      summary: nextSummary,
      createdAt: finish,
    });
  }

  return { runId, traceId: tid, assetId: asset.id, qualityStatus, diff, digest };
}

/** 包装异步资产采集/计算函数，自动记录耗时、成功/降级/失败与账本 */
async function runAsset(assetId, executor, { triggerType = 'scheduler', traceId = '', parentRunId = null, sourceUsed = '' } = {}) {
  const tid = traceId || newTraceId();
  const startedAt = Date.now();
  try {
    const result = await executor({ traceId: tid, parentRunId });
    const finishedAt = Date.now();
    const isStale = !!(result && result.stale);
    const meta = recordAssetRun({
      assetId,
      payload: result,
      triggerType,
      traceId: tid,
      parentRunId,
      sourceUsed: (result && result.source) || sourceUsed,
      status: isStale ? 'degraded' : 'ok',
      startedAt,
      finishedAt,
    });
    return { result, meta };
  } catch (e) {
    const finishedAt = Date.now();
    recordAssetRun({
      assetId,
      payload: null,
      triggerType,
      traceId: tid,
      parentRunId,
      sourceUsed,
      status: 'failed',
      startedAt,
      finishedAt,
      error: String((e && e.message) || e),
    });
    throw e;
  }
}

/** 根据既有 SQLite 物理状态同步 data_assets（零网络请求，毫秒级） */
function syncCatalogFromDb() {
  const now = Date.now();
  const kvMetaList = db.kvMetaKeys();
  const kvByKey = new Map(kvMetaList.map((m) => [m.key, m]));
  const barStats = new Map(db.barsStats().map((b) => [`${b.symbol}:${b.freq}`, b]));

  let synced = 0;
  for (const asset of catalog.ASSETS) {
    const existing = db.assetGet(asset.id);
    const s = asset.storage || {};

    if (asset.layer === 'L0') {
      if (!existing) {
        db.assetUpsert({
          assetId: asset.id,
          layer: 'L0',
          storageRef: storageRefOf(asset),
          schemaVersion: 1,
          qualityStatus: 'ok',
          sourceUsed: asset.name,
          asOf: '',
          updatedAt: now,
        });
        synced += 1;
      }
      continue;
    }

    if (s.type === 'kv' && s.key) {
      const m = kvByKey.get(s.key);
      if (m) {
        const ageMs = now - m.updatedAt;
        const qualityStatus = asset.ttlMs && ageMs > asset.ttlMs * 2.5 ? 'stale' : 'ok';
        if (!existing || existing.updatedAt < m.updatedAt || existing.qualityStatus !== qualityStatus) {
          const row = db.kvGet(s.key);
          const val = row && row.value;
          const summary = summarizePayload(asset, val);
          db.assetUpsert({
            assetId: asset.id,
            layer: asset.layer,
            storageRef: storageRefOf(asset),
            schemaVersion: asset.schema?.version || 1,
            qualityStatus: val && val.available === false ? 'missing' : qualityStatus,
            sourceUsed: (val && val.source) || asset.owner,
            asOf: catalog.pickAsOf(val),
            payloadBytes: m.size,
            recordCount: Array.isArray(val?.items) ? val.items.length : Array.isArray(val?.rows) ? val.rows.length : 0,
            digest: sha1Short(summary),
            updatedAt: m.updatedAt,
          });
          synced += 1;
        }
      } else if (!existing) {
        db.assetUpsert({
          assetId: asset.id,
          layer: asset.layer,
          storageRef: storageRefOf(asset),
          schemaVersion: asset.schema?.version || 1,
          qualityStatus: 'missing',
          updatedAt: 0,
        });
        synced += 1;
      }
      continue;
    }

    if (s.type === 'kv_prefix' && s.prefix) {
      const matches = kvMetaList.filter((m) => m.key.startsWith(s.prefix));
      const latestAt = matches.reduce((mx, m) => Math.max(mx, m.updatedAt || 0), 0);
      const totalBytes = matches.reduce((sum, m) => sum + (m.size || 0), 0);
      const qualityStatus = !matches.length ? 'missing' : (asset.ttlMs && now - latestAt > asset.ttlMs * 2.5 ? 'stale' : 'ok');
      if (!existing || existing.updatedAt < latestAt || existing.recordCount !== matches.length) {
        db.assetUpsert({
          assetId: asset.id,
          layer: asset.layer,
          storageRef: storageRefOf(asset),
          schemaVersion: asset.schema?.version || 1,
          qualityStatus,
          sourceUsed: asset.owner,
          payloadBytes: totalBytes,
          recordCount: matches.length,
          updatedAt: latestAt,
        });
        synced += 1;
      }
      continue;
    }

    if (s.type === 'table' && s.table === 'market_bars' && s.symbol) {
      const b = barStats.get(`${s.symbol}:${s.freq || '1d'}`);
      const daily = db.dailyGet(s.symbol);
      const dailyCnt = daily && daily.closes ? Object.keys(daily.closes).length : 0;
      const count = b ? b.count : dailyCnt;
      const updatedAt = b ? b.fetchedAt : (daily?.fetchedAt || 0);
      const asOf = b ? b.lastDate : (dailyCnt ? Object.keys(daily.closes).sort().slice(-1)[0] : '');
      const qualityStatus = count > 0 ? (asset.ttlMs && updatedAt > 0 && now - updatedAt > asset.ttlMs * 2.5 ? 'stale' : 'ok') : 'missing';
      if (!existing || existing.recordCount !== count || existing.updatedAt < updatedAt) {
        db.assetUpsert({
          assetId: asset.id,
          layer: asset.layer,
          storageRef: storageRefOf(asset),
          schemaVersion: 1,
          qualityStatus,
          sourceUsed: b ? 'market_bars' : 'daily_closes',
          asOf,
          recordCount: count,
          updatedAt,
        });
        synced += 1;
      }
      continue;
    }

    if (s.type === 'table' && s.table === 'market_facts') {
      const latest = db.aiFactLatest();
      const qualityStatus = latest ? 'ok' : 'missing';
      if (!existing || (latest && existing.updatedAt < latest.ts)) {
        db.assetUpsert({
          assetId: asset.id,
          layer: asset.layer,
          storageRef: 'table:market_facts',
          schemaVersion: 1,
          qualityStatus,
          sourceUsed: 'fact-snapshot',
          asOf: latest?.day || '',
          updatedAt: latest?.ts || 0,
        });
        synced += 1;
      }
      continue;
    }

    if (!existing) {
      db.assetUpsert({
        assetId: asset.id,
        layer: asset.layer,
        storageRef: storageRefOf(asset),
        schemaVersion: asset.schema?.version || 1,
        qualityStatus: asset.storage?.type === 'computed' ? 'ok' : 'missing',
        sourceUsed: asset.owner,
        updatedAt: asset.storage?.type === 'computed' ? now : 0,
      });
      synced += 1;
    }
  }
  return synced;
}

/** 返回给工厂大脑的实时全站数据依赖流转图（含每节点物理状态与近期活跃流转边） */
function getLiveGraph() {
  syncCatalogFromDb();
  const base = catalog.getCatalogGraph();
  const now = Date.now();
  const stateMap = new Map(db.assetList().map((a) => [a.assetId, a]));
  const recentRuns = db.lineageRunList({ limit: 120 });

  const lastRunByAsset = new Map();
  const activeEdges = new Map();
  for (const r of recentRuns) {
    if (!lastRunByAsset.has(r.assetId)) lastRunByAsset.set(r.assetId, r);
    const isRecent = now - r.finishedAt < 30 * 60 * 1000;
    const asset = catalog.getAsset(r.assetId);
    if (isRecent && asset && Array.isArray(asset.upstream)) {
      for (const up of asset.upstream) {
        const ek = `${up}->${r.assetId}`;
        if (!activeEdges.has(ek)) {
          activeEdges.set(ek, { traceId: r.traceId, finishedAt: r.finishedAt, durationMs: r.durationMs, status: r.status });
        }
      }
    }
  }

  const nodes = base.nodes.map((n) => {
    const st = stateMap.get(n.id);
    const lr = lastRunByAsset.get(n.id);
    const updatedAt = st ? st.updatedAt : 0;
    const ageSec = updatedAt > 0 ? Math.max(0, Math.round((now - updatedAt) / 1000)) : null;
    return {
      ...n,
      qualityStatus: st ? st.qualityStatus : 'missing',
      sourceUsed: st ? st.sourceUsed : '',
      asOf: st ? st.asOf : '',
      payloadBytes: st ? st.payloadBytes : 0,
      recordCount: st ? st.recordCount : 0,
      digest: st ? st.digest : '',
      updatedAt,
      ageSec,
      lastError: st ? st.lastError : '',
      lastRun: lr ? {
        id: lr.id,
        traceId: lr.traceId,
        status: lr.status,
        triggerType: lr.triggerType,
        durationMs: lr.durationMs,
        finishedAt: lr.finishedAt,
        diffKeys: Object.keys(lr.diff || {}),
      } : null,
    };
  });

  const edges = base.edges.map((e) => {
    const act = activeEdges.get(`${e.from}->${e.to}`);
    return {
      ...e,
      active: !!act,
      lastTraceId: act ? act.traceId : null,
      lastFlowAt: act ? act.finishedAt : null,
      lastDurationMs: act ? act.durationMs : null,
      lastStatus: act ? act.status : null,
    };
  });

  const summary = {
    totalAssets: nodes.length,
    totalEdges: edges.length,
    dagValid: base.dag.ok,
    okCount: nodes.filter((n) => n.qualityStatus === 'ok').length,
    staleCount: nodes.filter((n) => n.qualityStatus === 'stale' || n.qualityStatus === 'degraded').length,
    missingCount: nodes.filter((n) => n.qualityStatus === 'missing').length,
    errorCount: nodes.filter((n) => n.qualityStatus === 'error').length,
    activeEdgeCount: edges.filter((e) => e.active).length,
    recentRunCount: recentRuns.length,
  };

  return {
    generatedAt: new Date(now).toISOString(),
    summary,
    layers: base.layers,
    domains: base.domains,
    nodes,
    edges,
    dag: base.dag,
  };
}

function getAssetDetail(assetId) {
  const asset = catalog.getAsset(assetId);
  if (!asset) return null;
  syncCatalogFromDb();
  const state = db.assetGet(asset.id);
  const upstream = catalog.getUpstreamChain(asset.id);
  const downstream = catalog.getDownstreamImpact(asset.id);
  const runs = db.lineageRunList({ assetId: asset.id, limit: 20 });
  const versions = db.assetVersionList(asset.id, 20);
  return {
    asset: {
      id: asset.id,
      name: asset.name,
      layer: asset.layer,
      domain: asset.domain,
      owner: asset.owner,
      storage: asset.storage,
      ttlMs: asset.ttlMs,
      cnDirect: asset.cnDirect ?? null,
      upstream: asset.upstream || [],
      consumers: asset.consumers || [],
      fallbackPolicy: asset.fallbackPolicy || 'sqlite_stale',
      schemaVersion: asset.schema?.version || 1,
      requiredFields: asset.schema?.required || [],
      fields: asset.schema?.fields || [],
      description: asset.description || '',
    },
    state,
    upstream,
    downstream,
    runs,
    versions,
  };
}

function getTraceTimeline({ traceId = '', assetId = '', status = '', limit = 50 } = {}) {
  const runs = db.lineageRunList({ traceId, assetId, status, limit });
  // 按 traceId 分组聚合瀑布流
  const groupMap = new Map();
  for (const r of runs) {
    const tid = r.traceId || `single_${r.id}`;
    if (!groupMap.has(tid)) {
      groupMap.set(tid, {
        traceId: tid,
        startedAt: r.startedAt,
        finishedAt: r.finishedAt,
        totalDurationMs: 0,
        status: r.status,
        steps: [],
      });
    }
    const g = groupMap.get(tid);
    g.startedAt = Math.min(g.startedAt, r.startedAt);
    g.finishedAt = Math.max(g.finishedAt, r.finishedAt);
    g.totalDurationMs += r.durationMs;
    if (r.status === 'failed') g.status = 'failed';
    else if (r.status === 'degraded' && g.status === 'ok') g.status = 'degraded';
    const meta = catalog.getAsset(r.assetId);
    g.steps.push({ ...r, assetName: meta ? meta.name : r.assetId });
  }
  const traces = Array.from(groupMap.values()).sort((a, b) => b.startedAt - a.startedAt);
  for (const t of traces) t.steps.sort((a, b) => a.startedAt - b.startedAt || a.id - b.id);
  return { runs, traces };
}

module.exports = {
  newTraceId,
  summarizePayload,
  computeSummaryDiff,
  validateSchema,
  recordAssetRun,
  runAsset,
  syncCatalogFromDb,
  getLiveGraph,
  getAssetDetail,
  getTraceTimeline,
};
