#!/usr/bin/env node
'use strict';

/**
 * 从线上看板拉取最新快照，回写本地 SQLite / state-cache / daily_closes。
 * 用法：node scripts/pull-live-data.js [--base=https://luoyu.app.workbuddy.host] [--sharecode=OAILIT5XPP]
 */

const fs = require('fs');
const path = require('path');
const db = require('../lib/db');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');

const arg = (name, def) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const BASE = arg('base', process.env.LIVE_BASE || 'https://luoyu.app.workbuddy.host').replace(/\/+$/, '');
const SHARE = arg('sharecode', process.env.LIVE_SHARECODE || 'OAILIT5XPP');

function withShare(url) {
  return url + (url.includes('?') ? '&' : '?') + `sharecode=${encodeURIComponent(SHARE)}`;
}

async function fetchJson(p) {
  const res = await fetch(withShare(BASE + p), {
    headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${p}`);
  const text = await res.text();
  if (text.trim().startsWith('<')) throw new Error(`HTML response for ${p}`);
  return JSON.parse(text);
}

const str = (v) => (typeof v === 'string' ? v : '');
const ts = (v) => {
  if (!v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const strip = (obj, keys) => {
  const out = { ...obj };
  for (const k of keys) delete out[k];
  return out;
};

const now = Date.now();
const report = [];

function saveKv(key, value, at) {
  const payload = JSON.stringify(value);
  if (at && Number.isFinite(at)) db.kvSetAt(key, payload, at);
  else db.kvSet(key, value);
  report.push({ key, bytes: Buffer.byteLength(payload), at: new Date(at || now).toISOString() });
}

function backupLocal() {
  const backupDir = path.join(DATA_DIR, 'backup-' + new Date(now).toISOString().slice(0, 19).replace(/[:T]/g, '-'));
  const srcDb = path.join(DATA_DIR, 'dashboard.db');
  if (!fs.existsSync(srcDb)) return;
  fs.mkdirSync(backupDir, { recursive: true });
  try { db.checkpoint(); } catch {}
  for (const f of ['dashboard.db', 'dashboard.db-wal', 'dashboard.db-shm']) {
    const p = path.join(DATA_DIR, f);
    if (fs.existsSync(p)) fs.copyFileSync(p, path.join(backupDir, f));
  }
  for (const f of ['state-cache.json', path.join('vol', 'latest.json')]) {
    const p = path.join(DATA_DIR, f);
    if (fs.existsSync(p)) {
      const dest = path.join(backupDir, f);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(p, dest);
    }
  }
  report.push({ key: '_backup', bytes: 0, at: backupDir });
}

async function main() {
  db.init();
  backupLocal();

  const endpoints = [
    ['vol', '/api/vol/state'],
    ['fng', '/api/fear-greed'],
    ['liquidity', '/api/liquidity'],
    ['cta', '/api/cta'],
    ['leading', '/api/leading'],
    ['commodities', '/api/commodities'],
    ['fed', '/api/fed'],
    ['institutional', '/api/institutional'],
    ['buybacks', '/api/buybacks'],
    ['etf', '/api/etf'],
    ['lihuo', '/api/lihuo'],
    ['state', '/api/state'],
    ['overlay', '/api/vol/overlay?days=400'],
  ];

  const data = {};
  const failures = [];
  await Promise.all(endpoints.map(async ([name, p]) => {
    try {
      data[name] = await fetchJson(p);
    } catch (e) {
      failures.push(`${p}: ${e.message}`);
    }
  }));
  if (failures.length) console.error('[pull-live-data] 拉取失败：\n  ' + failures.join('\n  '));

  const at = (name) => {
    const d = data[name];
    if (!d) return now;
    return ts(d.updatedAt) || ts(d.generatedAt) || ts(d.fetchedAt) || now;
  };

  if (data.vol) {
    const snap = strip(data.vol, ['fearGreed', 'cached', 'stale', 'snapshotAgeMs']);
    saveKv('vol-snapshot', snap, ts(snap.generatedAt) || at('vol'));
    try {
      fs.mkdirSync(path.join(DATA_DIR, 'vol'), { recursive: true });
      fs.writeFileSync(path.join(DATA_DIR, 'vol', 'latest.json'), JSON.stringify(snap));
    } catch {}
  }
  if (data.fng && Number.isFinite(Number(data.fng.score))) {
    const fg = strip(data.fng, ['cached', 'stale', 'ratingCn']);
    fg._at = ts(fg.fetchedAt) || now;
    saveKv('fear-greed', fg, fg._at);
  }
  for (const [name, key] of [
    ['liquidity', 'liquidity'],
    ['cta', 'cta'],
    ['leading', 'leading'],
    ['commodities', 'commodities'],
    ['fed', 'fed'],
    ['buybacks', 'buybacks'],
    ['etf', 'etf'],
    ['lihuo', 'lihuo'],
  ]) {
    if (!data[name]) continue;
    saveKv(key, strip(data[name], ['cached', 'stale']), at(name));
  }
  if (data.institutional) {
    const snap = strip(data.institutional, ['cached', 'stale']);
    saveKv('institutional', snap, at('institutional'));
    // 新闻译文持久层：把线上已翻译的正文并入本地 news-zh（按 link 去重，只增不删）
    const zhMap = (db.kvGet('news-zh')?.value) || {};
    let added = 0;
    for (const n of snap.news || []) {
      if (!n.link) continue;
      const titleZh = str(n.titleZh);
      const contentZh = str(n.contentZh);
      if (!titleZh && !contentZh) continue;
      const prev = zhMap[n.link];
      if (prev && prev.titleZh === titleZh && prev.contentZh === contentZh) continue;
      zhMap[n.link] = {
        titleZh: titleZh || (prev && prev.titleZh) || '',
        contentZh: contentZh || (prev && prev.contentZh) || '',
        enLen: str(n.contentEn).length,
        at: now,
      };
      added++;
    }
    if (added) {
      const keys = Object.keys(zhMap);
      if (keys.length > 800) {
        keys.sort((a, b) => (zhMap[a].at || 0) - (zhMap[b].at || 0));
        for (const k of keys.slice(0, keys.length - 800)) delete zhMap[k];
      }
      saveKv('news-zh', zhMap, now);
    }
  }
  if (data.etf) {
    // ETF 实时预判小时历史：把线上 liveHistory 合并进 kv(etf-live-hourly-v1)
    const liveHist = data.etf.forecast && data.etf.forecast.liveHistory;
    if (liveHist && liveHist.tradeDate && Array.isArray(liveHist.items) && liveHist.items.length) {
      const map = (db.kvGet('etf-live-hourly-v1')?.value) || {};
      const day = { ...(map[liveHist.tradeDate] || {}) };
      let dirty = false;
      for (const it of liveHist.items) {
        if (!it || !it.hour) continue;
        const prev = day[it.hour];
        if (!prev || String(prev.capturedAt || '') !== String(it.capturedAt || '')) {
          day[it.hour] = it;
          dirty = true;
        }
      }
      if (dirty) {
        map[liveHist.tradeDate] = day;
        saveKv('etf-live-hourly-v1', map, now);
      }
    }
  }
  if (data.state && data.state.signal) {
    const state = strip(data.state, ['cached', 'refreshing']);
    const statePath = path.join(DATA_DIR, 'state-cache.json');
    fs.writeFileSync(statePath, JSON.stringify(state));
    try { fs.utimesSync(statePath, new Date(), new Date()); } catch {}
    report.push({ key: 'state-cache.json', bytes: Buffer.byteLength(JSON.stringify(state)), at: new Date().toISOString() });
  }
  if (data.overlay && Array.isArray(data.overlay.rows) && data.overlay.rows.length) {
    const qqq = {};
    const vix = {};
    for (const r of data.overlay.rows) {
      if (!r || !r.d) continue;
      if (Number.isFinite(Number(r.qqq)) && Number(r.qqq) > 0) qqq[r.d] = Number(r.qqq);
      if (Number.isFinite(Number(r.vix)) && Number(r.vix) > 0) vix[r.d] = Number(r.vix);
    }
    const qAt = ts(data.overlay.qqqFetchedAt) || now;
    const vAt = ts(data.overlay.vixFetchedAt) || now;
    db.dailyPut('QQQ', qqq, qAt);
    db.dailyPut('^VIX', vix, vAt);
    report.push({ key: 'daily_closes:QQQ', bytes: Object.keys(qqq).length, at: new Date(qAt).toISOString() });
    report.push({ key: 'daily_closes:^VIX', bytes: Object.keys(vix).length, at: new Date(vAt).toISOString() });
  }

  console.log(JSON.stringify({ ok: failures.length === 0, base: BASE, failures, written: report }, null, 2));
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error('[pull-live-data] 失败：', e);
  process.exit(1);
});
