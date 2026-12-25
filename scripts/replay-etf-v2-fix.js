'use strict';

/**
 * 离线三日回放：读取 data/backup-live/dashboard-online-20261223.db，对比 V2 修复前快照与修复后模型。
 * 运行：node scripts/replay-etf-v2-fix.js
 */

const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { computeForecastV2Model } = require('../lib/etf-v2-engine');
const { resolveLof161130Context } = require('../lib/etf-v2-factors');
const { findLofFactorCfg } = require('../lib/etf-v2-factors');

const DB_PATH = path.join(__dirname, '..', 'data', 'backup-live', 'dashboard-online-20261223.db');
const CODES = ['513100', '513300', '159509'];

function r2(n) {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}
function avg(arr) {
  const vals = arr.filter(Number.isFinite);
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
}
function mae(preds, actuals) {
  const errs = CODES.map((c) => Math.abs(preds[c] - actuals[c])).filter(Number.isFinite);
  return r2(avg(errs));
}
function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function loadBackup() {
  const db = new DatabaseSync(DB_PATH, { readOnly: true });
  const read = (key) => JSON.parse(db.prepare('select payload from kv where key=?').get(key).payload);
  const out = {
    etf: read('etf'),
    snaps: read('etf-forecast-snapshots-v2'),
    hourly: read('etf-live-hourly-v2'),
  };
  db.close();
  return out;
}

function actualsFromHist(etfs, date) {
  const out = {};
  for (const code of CODES) {
    const e = etfs.find((x) => x.code === code);
    const hist = (e && e.hist) || [];
    const idx = hist.findIndex((h) => h && h.d === date);
    if (idx < 1) continue;
    const cur = hist[idx];
    const prev = hist[idx - 1];
    if (!(prev.v > 0)) continue;
    out[code] = {
      open: r2(((cur.open / prev.v) - 1) * 100),
      close: r2(((cur.v / prev.v) - 1) * 100),
    };
  }
  return out;
}

function preview165(etfs, date) {
  const out = {};
  for (const e of etfs) {
    const rows = Array.isArray(e.premHist) ? e.premHist : [];
    let best = null;
    for (const r of rows) {
      if (!r || !Number.isFinite(Number(r.v))) continue;
      if (r.d && !(r.d < date)) continue;
      if (!best || r.d > best.d) best = { d: r.d, v: Number(r.v) };
    }
    out[e.code] = best ? best.v : null;
  }
  return out;
}

function prevCloseIopv(etfs, date) {
  const out = {};
  for (const e of etfs) {
    const rows = Array.isArray(e.closeIopvPremHist) ? e.closeIopvPremHist : [];
    let best = null;
    for (const r of rows) {
      if (!r || !Number.isFinite(Number(r.v))) continue;
      if (r.d && !(r.d < date)) continue;
      if (!best || r.d > best.d) best = { d: r.d, v: Number(r.v) };
    }
    out[e.code] = best ? best.v : null;
  }
  return out;
}

function buildEtfs(baseEtfs, { date, overrides = {}, mode = 'eastmoney', actualClose = {} }) {
  const etfs = clone(baseEtfs);
  const prevNav = preview165(baseEtfs, date);
  const prevIopv = prevCloseIopv(baseEtfs, date);
  for (const e of etfs) {
    const ov = overrides[e.code] || {};
    if (Number.isFinite(actualClose[e.code])) e.chgPct = actualClose[e.code];
    if (mode === 'missing_iopv') {
      e.premiumPct = null;
      e.iopvSource = 'nav_fallback';
      if (e.quality) e.quality.iopvSource = 'nav_fallback';
      e.navPremiumPct = Number.isFinite(prevNav[e.code]) ? prevNav[e.code] : (Number.isFinite(prevIopv[e.code]) ? prevIopv[e.code] : e.navPremiumPct);
    } else {
      if (Number.isFinite(ov.premiumPct)) e.premiumPct = ov.premiumPct;
      if (e.premiumPct != null) {
        e.iopvSource = 'eastmoney';
        if (e.quality) e.quality.iopvSource = 'eastmoney';
      }
    }
    if (ov.navPremiumPct != null) e.navPremiumPct = ov.navPremiumPct;
  }
  return etfs;
}

function buildLof(basePayload, date, bjtMin, phase, tradedToday) {
  if (date !== '2026-12-23') {
    return { available: false, status: 'missing', reason: '回放近似：历史日无 161130 盘中快照', confidence: 0, delta15mPct: 0 };
  }
  const item = (basePayload.nasdaqEtfs?.items || []).find((x) => x && x.code === '161130') || null;
  if (!item) return { available: false, status: 'missing', reason: '161130 行情缺失', confidence: 0 };
  const dates = basePayload.nasdaqEtfs?.hist?.dates || [];
  const amts = basePayload.nasdaqEtfs?.hist?.byCode?.['161130']?.amt || [];
  const vals = [];
  for (let i = amts.length - 1; i >= 0 && vals.length < 20; i--) {
    const d = dates[i];
    if (d && !(d < date)) continue;
    const v = Number(amts[i]);
    if (Number.isFinite(v) && v > 0) vals.push(v);
  }
  const avg20 = vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  const src = basePayload.forecastV2?.sources?.lof161130 || {};
  const quote = { ...item, halted: false };
  const samples = Number.isFinite(src.delta15mPct)
    ? [{ bjtMin: bjtMin - 15, chgPct: item.chgPct - src.delta15mPct }]
    : [];
  const cfg = findLofFactorCfg();
  return resolveLof161130Context({
    quote,
    samples,
    bjtDate: date,
    bjtMin,
    phase,
    tradedToday,
    nowMs: Number.isFinite(item.quoteAtMs) ? item.quoteAtMs + 30000 : Date.now(),
    avg20AmtYi: avg20,
    factorCfg: cfg,
  });
}

/**
 * 回放用盘中量额上下文：备份无逐 15m 成交额采样，按快照成交额倍率近似（仅 live 场景生效）；
 * open/close 仅使用 T-1 日线成交额（etf.hist[].amtYi），严格无前视。
 */
function buildReplayVolumeByCode(etfs, date, phase, bjtMin, progress, snapshot) {
  const out = {};
  for (const e of etfs) {
    const snapItem = snapshot && Array.isArray(snapshot.items)
      ? snapshot.items.find((x) => x && x.code === e.code)
      : null;
    const hist = Array.isArray(e.hist) ? e.hist : [];
    let ma20 = 0;
    let n = 0;
    for (let i = hist.length - 1; i >= 0 && n < 20; i--) {
      const h = hist[i];
      if (!h || h.d >= date || !(Number(h.amtYi) > 0)) continue;
      ma20 += Number(h.amtYi);
      n++;
    }
    ma20 = n ? ma20 / n : 0;
    const liveWindow = phase === 'am' || phase === 'pm';
    const snapPace = liveWindow && snapshot && Array.isArray(snapshot.live?.items)
      ? null
      : null;
    // 用量额倍数近似：优先快照里已落盘的实时成交额，否则按当前进度 × MA20 × 1.0 中性值
    const turnoverYi = Number.isFinite(e.turnoverYi)
      ? Number(e.turnoverYi)
      : (liveWindow && ma20 > 0 ? r2(ma20 * Math.max(0.05, progress)) : null);
    out[e.code] = {
      turnoverYi,
      prev15mTurnoverYi: null,
      prev15mBjtMin: null,
      pendingResume: !!(snapItem && snapItem.pendingResume),
      halted: !!(snapItem && snapItem.halted),
      resumedFromHalt: !!(snapItem && snapItem.resumedFromHalt),
      haltMinutesToday: snapItem && Number.isFinite(snapItem.haltMinutesToday) ? snapItem.haltMinutesToday : null,
      bjtMin,
    };
  }
  return out;
}

function runNew(basePayload, opts) {
  const {
    date, phase, progress, bjtMin, qqq1dPct, snapshot, etfs, lockPreAnchor = true,
    preAnchorDamped = true, preAnchorDeltaPct = null, lof161130 = null, spotAnchored = false,
    qqqExtended = null, nq00y = null, includeVolume = true,
  } = opts;
  const analytics = clone(basePayload.analytics);
  const preDelta = Number.isFinite(preAnchorDeltaPct)
    ? preAnchorDeltaPct
    : (snapshot && Number.isFinite(snapshot.driverPrePct) && Number.isFinite(snapshot.qqq1dPct)
      ? r2(snapshot.driverPrePct - snapshot.qqq1dPct)
      : 0);
  return computeForecastV2Model({
    etfs,
    analytics,
    qqqDate: date,
    qqqLatest: 500,
    qqq1dPct,
    qqqExtended,
    nq00y,
    haltMap: {},
    preAnchorDeltaPct: preDelta,
    preAnchorDamped,
    lockPreAnchor,
    windowLabel: 'replay',
    phase,
    phaseLabel: phase,
    progress,
    spotAnchored,
    bjtMin,
    lof161130,
    volumeByCode: includeVolume ? buildReplayVolumeByCode(etfs, date, phase, bjtMin, progress, snapshot) : null,
    bjtDate: date,
    nowSec: 1798002960,
    isWeekday: false, // 历史回放缺当日海外源明细，禁用休市模式保持口径可比
  });
}

function snapshotPreds(snap) {
  const out = { open: {}, close: {}, live: {} };
  for (const it of (snap.items || [])) {
    if (Number.isFinite(it.adjEstPct)) out.open[it.code] = it.adjEstPct;
    if (Number.isFinite(it.adjClosePct)) out.close[it.code] = it.adjClosePct;
  }
  for (const it of (snap.live?.items || [])) {
    if (Number.isFinite(it.adjLivePct)) out.live[it.code] = it.adjLivePct;
  }
  return out;
}
function modelPreds(fc) {
  const out = { open: {}, close: {}, live: {} };
  for (const it of (fc.items || [])) {
    out.open[it.code] = it.adjEstPct;
    out.close[it.code] = it.adjClosePct;
  }
  for (const it of (fc.live?.items || [])) {
    out.live[it.code] = it.adjLivePct;
  }
  return out;
}

function main() {
  const { etf: payload, snaps } = loadBackup();
  const rows = [];

  // 12-23 13:15：13:15 实际价用 etfs[].chgPct；旧值取 backup 内 forecastV2/forecast（13:15）
  {
    const date = '2026-12-23';
    const actualOpen = actualsFromHist(payload.etfs, date);
    const actual = {};
    for (const code of CODES) {
      const e = payload.etfs.find((x) => x.code === code);
      actual[code] = { open: actualOpen[code]?.open, live: e?.chgPct, close: e?.chgPct };
    }
    const oldOpen = {}, oldClose = {}, oldLive = {};
    for (const it of payload.forecastV2.items) {
      oldOpen[it.code] = it.adjEstPct;
      oldClose[it.code] = it.adjClosePct;
    }
    for (const it of payload.forecastV2.live.items) {
      oldLive[it.code] = it.adjLivePct;
    }
    const etfs = buildEtfs(payload.etfs, { date, mode: 'missing_iopv' });
    const lof = buildLof(payload, date, 795, 'pm', true);
    const fc = runNew(payload, {
      date, phase: 'pm', progress: 135 / 240, bjtMin: 795, qqq1dPct: -1.3, snapshot: snaps[date].pm,
      etfs, lockPreAnchor: true, preAnchorDeltaPct: -0.42, preAnchorDamped: false,
      spotAnchored: true, lof161130: lof,
      qqqExtended: {
        available: true, session: 'after', extDeltaPct: -0.37, extTs: 1798002900, extVolume: 0,
        usTradeDate: date, regChgPct: -1.3, regPrice: 500,
      },
      nq00y: { available: true, postUsCloseDeltaPct: -0.30, quoteAt: 1798002900 },
    });
    const np = modelPreds(fc);
    rows.push({
      date, slot: '13:15',
      old: { open: mae(oldOpen, Object.fromEntries(CODES.map((c) => [c, actual[c].open]))), close: mae(oldClose, Object.fromEntries(CODES.map((c) => [c, actual[c].close]))), live: mae(oldLive, Object.fromEntries(CODES.map((c) => [c, actual[c].live]))) },
      now: { open: mae(np.open, Object.fromEntries(CODES.map((c) => [c, actual[c].open]))), close: mae(np.close, Object.fromEntries(CODES.map((c) => [c, actual[c].close]))), live: mae(np.live, Object.fromEntries(CODES.map((c) => [c, actual[c].live]))) },
      detail: { actual, old: { open: oldOpen, close: oldClose, live: oldLive }, now: np },
    });
  }

  // 12-21：pre/open/late（IOPV 缺失场景按 pre 复现静态溢价；open/late 用快照溢价）
  {
    const date = '2026-12-21';
    const act = actualsFromHist(payload.etfs, date);
    const actualOpen = Object.fromEntries(CODES.map((c) => [c, act[c]?.open]));
    const actualClose = Object.fromEntries(CODES.map((c) => [c, act[c]?.close]));
    for (const slot of ['pre', 'open', 'late']) {
      const snap = snaps[date][slot];
      const itemPrem = Object.fromEntries(CODES.map((c) => [c, snap.items.find((x) => x.code === c)?.premiumPct]));
      const mode = slot === 'pre' ? 'missing_iopv' : 'eastmoney';
      const etfs = buildEtfs(payload.etfs, { date, mode, overrides: Object.fromEntries(CODES.map((c) => [c, { premiumPct: itemPrem[c] }])), actualClose: Object.fromEntries(CODES.map((c) => [c, act[c]?.close])) });
      const lof = buildLof(payload, date, 795, 'pm', true);
      const fc = runNew(payload, {
        date, phase: slot === 'pre' ? 'pre' : 'pm', progress: slot === 'pre' ? 0 : 0.5, bjtMin: slot === 'pre' ? 540 : 795,
        qqq1dPct: snap.qqq1dPct, snapshot: snap, etfs, lof161130: lof, preAnchorDamped: true,
      });
      const old = snapshotPreds(snap);
      const now = modelPreds(fc);
      rows.push({
        date, slot,
        old: { open: mae(old.open, actualOpen), close: mae(old.close, actualClose) },
        now: { open: mae(now.open, actualOpen), close: mae(now.close, actualClose) },
        detail: { actualOpen, actualClose, old, now },
      });
    }
  }

  // 12-22：mid/pm（IOPV 正常，pre anchor 为 night 0）
  {
    const date = '2026-12-22';
    const act = actualsFromHist(payload.etfs, date);
    const actualOpen = Object.fromEntries(CODES.map((c) => [c, act[c]?.open]));
    const actualClose = Object.fromEntries(CODES.map((c) => [c, act[c]?.close]));
    for (const slot of ['mid', 'pm']) {
      const snap = snaps[date][slot];
      const itemPrem = Object.fromEntries(CODES.map((c) => [c, snap.items.find((x) => x.code === c)?.premiumPct]));
      const etfs = buildEtfs(payload.etfs, { date, mode: 'eastmoney', overrides: Object.fromEntries(CODES.map((c) => [c, { premiumPct: itemPrem[c] }])), actualClose: Object.fromEntries(CODES.map((c) => [c, act[c]?.close])) });
      const fc = runNew(payload, {
        date, phase: slot === 'mid' ? 'am' : 'pm', progress: slot === 'mid' ? 0.5 : 0.75, bjtMin: slot === 'mid' ? 690 : 855,
        qqq1dPct: snap.qqq1dPct, snapshot: snap, etfs, lof161130: null, preAnchorDamped: true,
      });
      const old = snapshotPreds(snap);
      const now = modelPreds(fc);
      rows.push({
        date, slot,
        old: { open: mae(old.open, actualOpen), close: mae(old.close, actualClose) },
        now: { open: mae(now.open, actualOpen), close: mae(now.close, actualClose) },
        detail: { actualOpen, actualClose, old, now },
      });
    }
  }

  console.log('date        slot   oldOpen oldClose oldLive | newOpen newClose newLive | old→new Δ(open/close/live)');
  for (const r of rows) {
    const f = (v) => (v == null ? '  -- ' : v.toFixed(2).padStart(5));
    const d = (k) => (r.old[k] != null && r.now[k] != null ? (r.now[k] - r.old[k]).toFixed(2).padStart(5) : '  -- ');
    console.log(`${r.date}  ${r.slot.padEnd(5)} ${f(r.old.open)}  ${f(r.old.close)}  ${f(r.old.live)} | ${f(r.now.open)}  ${f(r.now.close)}  ${f(r.now.live)} | ${d('open')}/${d('close')}/${d('live')}`);
  }
  if (process.argv.includes('--detail')) {
    for (const r of rows) {
      console.log('\nDETAIL', r.date, r.slot);
      console.log(JSON.stringify(r.detail, null, 1));
    }
  }
}

main();
