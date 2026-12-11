'use strict';

const fs = require('fs');
const path = require('path');
const { DATA_DIR, ensureDir } = require('./vol-data');

const ALERT_FILE = path.join(DATA_DIR, 'alerts.jsonl');
const STATE_FILE = path.join(DATA_DIR, 'alert-state.json');
const MAX_BYTES = 2 * 1024 * 1024;
const REPEAT_MS = 6 * 3600000;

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
  return fired;
}

function readAlerts(limit = 50) {
  try {
    const lines = fs.readFileSync(ALERT_FILE, 'utf8').trim().split(/\r?\n/).filter(Boolean);
    return lines.slice(-limit).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean).reverse();
  } catch {
    return [];
  }
}

module.exports = { logAlerts, readAlerts, ALERT_FILE };
