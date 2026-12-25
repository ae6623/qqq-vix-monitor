'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, ensureDir } = require('./vol-data');
const db = require('./db');

const ALERT_FILE = path.join(DATA_DIR, 'alerts.jsonl');
const STATE_FILE = path.join(DATA_DIR, 'alert-state.json');
const KV_KEY = 'vol-alerts';
const MAX_BYTES = 2 * 1024 * 1024;
const REPEAT_MS = 6 * 3600000;

let memAlerts = null;
let memSig = '';
let memSource = '';

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

function writeState(state) {
  const cutoff = Date.now() - 7 * 86400000;
  for (const [k, v] of Object.entries(state)) {
    if (!v || typeof v.t !== 'number' || v.t < cutoff) delete state[k];
  }
  fs.writeFileSync(STATE_FILE, JSON.stringify(state));
}

function rotateAlertLog() {
  try {
    const st = fs.statSync(ALERT_FILE);
    if (st.size > MAX_BYTES) {
      fs.renameSync(ALERT_FILE, ALERT_FILE + '.1');
    }
  } catch {}
}

function cooldownFor(alert) {
  if (alert.id === 'vix_level_30') return 15 * 60000;
  if (alert.level === 'critical') return 10 * 60000;
  if (alert.level === 'warning') return 30 * 60000;
  return 60 * 60000;
}

function alertFileStat() {
  try {
    const st = fs.statSync(ALERT_FILE);
    return { exists: true, sig: `${st.mtimeMs}:${st.size}`, mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    return { exists: false, sig: '', mtimeMs: 0, size: 0 };
  }
}

function parseAlertLines(text) {
  const lines = String(text || '').split(/\r?\n/).filter((l) => l.trim());
  const out = [];
  for (let i = lines.length - 1; i >= 0; i--) {
    try {
      const rec = JSON.parse(lines[i]);
      if (rec && typeof rec === 'object') out.push(rec);
    } catch { /* skip broken line */ }
  }
  return out;
}

function persistAlerts(at = 0) {
  const alerts = Array.isArray(memAlerts) ? memAlerts : [];
  const payload = {
    alerts,
    count: alerts.length,
    source: memSource || 'memory',
    latestAt: alerts[0]?.at || null,
  };
  try {
    if (Number.isFinite(Number(at)) && Number(at) > 0) {
      db.kvSetAt(KV_KEY, JSON.stringify(payload), Number(at));
    } else {
      db.kvSet(KV_KEY, payload);
    }
  } catch { /* ignore */ }
}

function writeAlertsFile(alertsNewestFirst) {
  try {
    ensureDir();
    const lines = (alertsNewestFirst || []).slice().reverse().map((a) => JSON.stringify(a));
    fs.writeFileSync(ALERT_FILE, lines.length ? lines.join('\n') + '\n' : '');
  } catch { /* ignore */ }
}

function syncAlertsCache() {
  const st = alertFileStat();
  if (st.exists) {
    if (memAlerts && memSig === st.sig) return memAlerts;
    try {
      const alerts = parseAlertLines(fs.readFileSync(ALERT_FILE, 'utf8'));
      memAlerts = alerts;
      memSig = st.sig;
      memSource = 'file';
      persistAlerts(st.mtimeMs);
      return memAlerts;
    } catch { /* fallback to kv below */ }
  }
  if (!memAlerts) {
    let cached = null;
    try {
      const row = db.kvGet(KV_KEY);
      cached = row && row.value;
    } catch { cached = null; }
    if (cached && Array.isArray(cached.alerts)) {
      memAlerts = cached.alerts.filter((a) => a && typeof a === 'object');
      memSource = cached.source || 'kv';
      if (!st.exists && memAlerts.length) {
        writeAlertsFile(memAlerts);
        const st2 = alertFileStat();
        memSig = st2.exists ? st2.sig : '';
      } else {
        memSig = '';
      }
      if (!st.exists && !memAlerts.length) persistAlerts(0);
    } else {
      memAlerts = [];
      memSig = '';
      memSource = 'empty';
      persistAlerts(0);
    }
  }
  return memAlerts;
}

function warmupAlerts() {
  const alerts = syncAlertsCache();
  return { hasCache: true, count: alerts.length, source: memSource };
}

function logAlerts(snapshot) {
  ensureDir();
  const state = readState();
  const now = Date.now();
  const fired = [];
  for (const alert of snapshot.alerts || []) {
    const key = alert.id + '|' + alert.level;
    const prev = state[key];
    const last = prev && typeof prev === 'object' ? prev.t : typeof prev === 'number' ? prev : 0;
    const lastValue = prev && typeof prev === 'object' ? prev.v : null;
    if (now - last < cooldownFor(alert)) continue;
    // 同一条件持续成立且数值没有实质变化时，只在长周期内复述一次，避免日志刷屏
    const unchanged = lastValue != null && alert.value != null
      && Math.abs(alert.value - lastValue) <= Math.max(0.5, Math.abs(lastValue) * 0.02);
    if (unchanged && now - last < REPEAT_MS) continue;
    state[key] = { t: now, v: alert.value ?? null };
    const record = {
      ...alert,
      at: new Date().toISOString(),
      quoteTime: snapshot.asOf || snapshot.generatedAt,
      vix: snapshot.spot?.['^VIX']?.price ?? null,
      vixChangePct: snapshot.spot?.['^VIX']?.changePct ?? null,
      qqq: snapshot.equity?.QQQ?.price ?? null,
      qqqChangePct: snapshot.equity?.QQQ?.changePct ?? null,
    };
    rotateAlertLog();
    fs.appendFileSync(ALERT_FILE, JSON.stringify(record) + '\n');
    fired.push(record);
  }
  writeState(state);
  syncAlertsCache();
  if (!memAlerts) persistAlerts(0);
  return fired;
}

function readAlerts(limit = 50) {
  const n = Math.max(1, Number(limit) || 50);
  const alerts = syncAlertsCache();
  return alerts.slice(0, n);
}

module.exports = { logAlerts, readAlerts, warmupAlerts, ALERT_FILE, KV_KEY };
