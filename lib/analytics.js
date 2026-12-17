'use strict';

/**
 * 全站埋点：PV / UV / 点击记录先聚合在内存缓存，
 * 定时异步批量刷入 SQLite（失败时并回内存，不丢也不阻塞请求）。
 * 访客标识由前端 localStorage 生成；无标识时退回 IP + UA 哈希。
 * 每次 PV 均保存客户端 IP（读取 x-forwarded-for 首个地址）与 UA。
 */

const crypto = require('crypto');
const db = require('./db');
const rateLimit = require('./rate-limit');

const TZ = (() => {
  const tz = process.env.ANALYTICS_TZ || 'Asia/Shanghai';
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return 'UTC';
  }
})();

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
});

const FLUSH_INTERVAL_MS = Math.max(1000, Number(process.env.ANALYTICS_FLUSH_MS) || 30000);
const RETENTION_DAYS = Math.max(1, Number(process.env.ANALYTICS_RETENTION_DAYS) || 180);
const MAX_EVENTS_PER_BATCH = 80;
const HIGH_WATER_EVENTS = 1500;
const MAX_PENDING_VISITS = 5000;
const MAX_PENDING_COPIES = 2000;
const VISITOR_RE = /^[A-Za-z0-9_.:-]{6,64}$/;
const THEME_IDS = new Set(['default', 'editorial', 'terminal', 'briefing', 'tqqq', 'cyberhud']);
const PACK_THEMES = { v1: 'editorial', v2: 'terminal', v3: 'briefing', v4: 'tqqq', v5: 'cyberhud' };

function normTheme(raw) {
  const t = cleanStr(raw, 32).toLowerCase();
  if (THEME_IDS.has(t)) return t;
  return PACK_THEMES[t] || '';
}

function themeFromPath(path) {
  const m = /^\/etf\/(editorial|terminal|briefing|tqqq|cyberhud)(?:\/|$)/.exec(String(path || ''));
  return m ? m[1] : 'default';
}

function dayKey(ts) {
  const parts = dayFormatter.formatToParts(new Date(ts));
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

const SEP = '\x1f';
const CTRL_RE = /[\x00-\x1f\x7f]/g;

function cleanStr(v, max) {
  return String(v == null ? '' : v).replace(CTRL_RE, '').trim().slice(0, max);
}

function cleanMultiline(v, max) {
  return String(v == null ? '' : v)
    .replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .trim()
    .slice(0, max);
}

function normPath(raw) {
  let p = cleanStr(raw, 240).split('#')[0].split('?')[0];
  if (!p) return '';
  if (p[0] !== '/') p = '/' + p;
  p = p.replace(/\/{2,}/g, '/');
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p.slice(0, 200);
}

function fallbackVisitor(ip, ua) {
  return 'ip_' + crypto.createHash('sha1').update(`${ip}|${ua}`).digest('hex').slice(0, 16);
}

function createBucket() {
  return {
    pv: new Map(),
    clicks: new Map(),
    visitors: new Map(),
    exposures: new Map(),
    moduleClicks: new Map(),
    visits: [],
    copies: [],
    events: 0,
  };
}

function rankModules(exposures, clicks) {
  const map = new Map();
  const keyOf = (path, target) => path + SEP + target;
  for (const r of exposures || []) {
    if (!r || !r.path || !r.target) continue;
    const key = keyOf(r.path, r.target);
    const m = map.get(key) || { path: r.path, target: r.target, label: r.label || '', exposures: 0, clicks: 0 };
    if (r.label) m.label = r.label;
    m.exposures += Number(r.exposures) || 0;
    map.set(key, m);
  }
  for (const r of clicks || []) {
    if (!r || !r.path || !r.target) continue;
    const key = keyOf(r.path, r.target);
    const m = map.get(key) || { path: r.path, target: r.target, label: r.label || '', exposures: 0, clicks: 0 };
    if (r.label) m.label = r.label;
    m.clicks += Number(r.clicks) || 0;
    map.set(key, m);
  }
  return [...map.values()]
    .filter((m) => m.clicks > 0 && m.exposures > 0)
    .map((m) => {
      const rate = m.clicks / m.exposures;
      return {
        path: m.path,
        target: m.target,
        label: m.label || m.target,
        clicks: m.clicks,
        exposures: m.exposures,
        rate: Math.round(rate * 10000) / 10000,
        ratePct: Math.round(rate * 1000) / 10,
      };
    })
    .sort((a, b) => b.rate - a.rate || b.clicks - a.clicks || b.exposures - a.exposures || a.label.localeCompare(b.label));
}

let pending = createBucket();
let timer = null;
let flushing = false;
let flushCount = 0;
let lastFlushAt = 0;
let lastFlushMs = 0;
let lastError = '';
let lastFlushed = { pv: 0, clicks: 0, visitors: 0, visits: 0, exposures: 0, copies: 0 };

function stats() {
  return {
    timezone: TZ,
    flushIntervalMs: FLUSH_INTERVAL_MS,
    pendingEvents: pending.events,
    pendingPv: pending.pv.size,
    pendingVisitors: pending.visitors.size,
    pendingClicks: pending.clicks.size,
    pendingExposures: pending.exposures.size,
    pendingModuleClicks: pending.moduleClicks.size,
    pendingVisits: pending.visits.length,
    pendingCopies: pending.copies.length,
    flushing,
    flushCount,
    lastFlushAt: lastFlushAt || null,
    lastFlushMs: lastFlushMs || null,
    lastError: lastError || null,
    lastFlushed,
  };
}

function serialize(bucket) {
  const pv = [];
  for (const [k, count] of bucket.pv) {
    const [day, path] = k.split(SEP);
    pv.push({ day, path, pv: count });
  }
  const clicks = [];
  for (const [k, count] of bucket.clicks) {
    const [day, path, target, label] = k.split(SEP);
    clicks.push({ day, path, target, label, clicks: count });
  }
  const visitors = [...bucket.visitors.values()].map((v) => ({ ...v }));
  const visits = bucket.visits.map((v) => ({ ...v }));
  const exposures = [];
  for (const [k, count] of bucket.exposures) {
    const [day, path, target, label] = k.split(SEP);
    exposures.push({ day, path, target, label, exposures: count });
  }
  const moduleClicks = [];
  for (const [k, count] of bucket.moduleClicks) {
    const [day, path, target, label] = k.split(SEP);
    moduleClicks.push({ day, path, target, label, clicks: count });
  }
  const copies = bucket.copies.map((v) => ({ ...v }));
  return { pv, clicks, visitors, visits, exposures, moduleClicks, copies };
}

function mergeBack(bucket) {
  for (const [k, count] of bucket.pv) pending.pv.set(k, (pending.pv.get(k) || 0) + count);
  for (const [k, count] of bucket.clicks) pending.clicks.set(k, (pending.clicks.get(k) || 0) + count);
  for (const [k, v] of bucket.visitors) {
    const old = pending.visitors.get(k);
    if (old) {
      old.firstTs = Math.min(old.firstTs, v.firstTs);
      old.lastTs = Math.max(old.lastTs, v.lastTs);
      old.pv += v.pv;
      old.ip = v.ip;
      old.ua = v.ua;
    } else {
      pending.visitors.set(k, { ...v });
    }
  }
  for (const [k, count] of bucket.exposures) pending.exposures.set(k, (pending.exposures.get(k) || 0) + count);
  for (const [k, count] of bucket.moduleClicks) pending.moduleClicks.set(k, (pending.moduleClicks.get(k) || 0) + count);
  pending.visits = bucket.visits.concat(pending.visits);
  if (pending.visits.length > MAX_PENDING_VISITS) pending.visits.length = MAX_PENDING_VISITS;
  pending.copies = bucket.copies.concat(pending.copies);
  if (pending.copies.length > MAX_PENDING_COPIES) pending.copies.length = MAX_PENDING_COPIES;
  pending.events += bucket.events;
}

function flush() {
  if (flushing || pending.events === 0) return false;
  flushing = true;
  const snap = pending;
  pending = createBucket();
  const t0 = Date.now();
  let ok = false;
  try {
    const data = serialize(snap);
    ok = db.analyticsFlush(data);
    if (ok) {
      lastFlushAt = Date.now();
      lastFlushMs = Date.now() - t0;
      flushCount += 1;
      lastError = '';
      lastFlushed = {
        pv: data.pv.length,
        clicks: data.clicks.length,
        visitors: data.visitors.length,
        visits: data.visits.length,
        exposures: data.exposures.length,
        moduleClicks: data.moduleClicks.length,
        copies: data.copies.length,
      };
    } else {
      lastError = 'db analyticsFlush 返回 false';
    }
  } catch (e) {
    lastError = e && e.message ? e.message : String(e);
  }
  if (!ok) {
    try { mergeBack(snap); } catch { /* ignore */ }
  }
  flushing = false;
  return ok;
}

function flushAsync() {
  if (flushing || pending.events === 0) return;
  setImmediate(() => {
    try { flush(); } catch (e) { lastError = e && e.message ? e.message : String(e); }
  });
}

function start() {
  if (timer) return;
  try { db.analyticsPrune(RETENTION_DAYS); } catch { /* ignore */ }
  timer = setInterval(() => {
    try { flush(); } catch (e) { lastError = e && e.message ? e.message : String(e); }
  }, FLUSH_INTERVAL_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();
}

function record(body, req) {
  const events = body && Array.isArray(body.events) ? body.events : [];
  if (!events.length) return { accepted: 0 };
  const now = Date.now();
  const ip = cleanStr(rateLimit.clientIp(req), 64) || 'unknown';
  const ua = cleanStr(req && req.headers && req.headers['user-agent'], 240);
  const bodyVisitor = cleanStr(body.visitorId, 64);
  const visitor = VISITOR_RE.test(bodyVisitor) ? bodyVisitor : fallbackVisitor(ip, ua);
  const sessionId = cleanStr(body.sessionId, 64);
  const list = events.slice(0, MAX_EVENTS_PER_BATCH);
  let accepted = 0;

  for (const ev of list) {
    if (!ev || typeof ev !== 'object') continue;
    const type = ev.t === 'pv' ? 'pv'
      : ev.t === 'click' ? 'click'
        : ev.t === 'exposure' ? 'exposure'
          : ev.t === 'copy' ? 'copy' : '';
    if (!type) continue;
    const rawTs = Number(ev.ts);
    const ts = Number.isFinite(rawTs) && rawTs > 0
      ? Math.min(now + 60000, Math.max(now - 15 * 60000, Math.floor(rawTs)))
      : now;
    const day = dayKey(ts);
    const path = normPath(ev.path || body.path);
    if (!path) continue;
    const theme = normTheme(ev.theme || body.theme) || themeFromPath(path);

    if (type === 'pv') {
      const pk = day + SEP + path;
      pending.pv.set(pk, (pending.pv.get(pk) || 0) + 1);
      const vk = day + SEP + visitor;
      const v = pending.visitors.get(vk);
      if (v) {
        v.firstTs = Math.min(v.firstTs, ts);
        v.lastTs = Math.max(v.lastTs, ts);
        v.pv += 1;
        v.ip = ip;
        v.ua = ua;
      } else {
        pending.visitors.set(vk, { day, visitor, firstTs: ts, lastTs: ts, pv: 1, ip, ua });
      }
      if (pending.visits.length < MAX_PENDING_VISITS) {
        pending.visits.push({
          ts, day, visitor, ip, ua, path, theme,
          referer: cleanStr(ev.referer, 300),
          title: cleanStr(ev.title, 160),
          session: sessionId,
          prev: normPath(ev.prev),
        });
      }
      pending.events += 1;
      accepted += 1;
      continue;
    }

    if (type === 'exposure') {
      const target = cleanStr(ev.target, 120) || 'exposure';
      const label = cleanStr(ev.label, 90);
      const ek = [day, path, target, label].join(SEP);
      pending.exposures.set(ek, (pending.exposures.get(ek) || 0) + 1);
      pending.events += 1;
      accepted += 1;
      continue;
    }

    if (type === 'copy') {
      const content = cleanMultiline(ev.content, 2000);
      if (!content) continue;
      const target = cleanStr(ev.target, 120) || 'copy';
      const label = cleanStr(ev.label, 90);
      if (pending.copies.length < MAX_PENDING_COPIES) {
        pending.copies.push({ ts, day, visitor, ip, ua, path, target, label, content });
      }
      pending.events += 1;
      accepted += 1;
      continue;
    }

    const target = cleanStr(ev.target, 120) || 'unknown';
    const label = cleanStr(ev.label, 90);
    const ck = [day, path, target, label].join(SEP);
    pending.clicks.set(ck, (pending.clicks.get(ck) || 0) + 1);
    const mod = cleanStr(ev.module, 140);
    if (mod) {
      const modLabel = cleanStr(ev.moduleLabel, 90);
      const mk = [day, path, mod, modLabel].join(SEP);
      pending.moduleClicks.set(mk, (pending.moduleClicks.get(mk) || 0) + 1);
    }
    pending.events += 1;
    accepted += 1;
  }

  if (accepted && pending.events >= HIGH_WATER_EVENTS) flushAsync();
  return { accepted };
}

function overview() {
  const onlineWindowMs = Math.max(10000, Number(process.env.ANALYTICS_ONLINE_WINDOW_MS) || 5 * 60 * 1000);
  const now = Date.now();
  const since = now - onlineWindowMs;
  const raw = db.analyticsOverview(since);
  const visitors = new Set(raw.visitors || []);
  const online = new Set(raw.recentVisitors || []);
  let pv = Number(raw.pv) || 0;
  const themeMap = new Map();
  for (const r of raw.themes || []) {
    if (!r || !r.theme || r.theme === 'default') continue;
    themeMap.set(r.theme, (themeMap.get(r.theme) || 0) + (Number(r.visits) || 0));
  }
  for (const k of pending.visitors.keys()) {
    const idx = k.indexOf(SEP);
    if (idx >= 0) visitors.add(k.slice(idx + 1));
  }
  for (const n of pending.pv.values()) pv += n;
  for (const v of pending.visits) {
    if (!v) continue;
    if (v.visitor && (Number(v.ts) || 0) >= since) online.add(v.visitor);
    const t = normTheme(v.theme) || themeFromPath(v.path);
    if (t && t !== 'default') themeMap.set(t, (themeMap.get(t) || 0) + 1);
  }
  const themes = [...themeMap.entries()]
    .map(([theme, visits]) => ({ theme, visits }))
    .sort((a, b) => b.visits - a.visits || a.theme.localeCompare(b.theme));
  const expRows = (raw.moduleExposures || []).slice();
  const clickRows = (raw.moduleClicks || []).slice();
  for (const [k, count] of pending.exposures) {
    const [, path, target, label] = k.split(SEP);
    if (path && target) expRows.push({ path, target, label, exposures: count });
  }
  for (const [k, count] of pending.moduleClicks) {
    const [, path, target, label] = k.split(SEP);
    if (path && target) clickRows.push({ path, target, label, clicks: count });
  }
  const modules = rankModules(expRows, clickRows);
  return {
    uv: visitors.size,
    pv,
    online: online.size,
    onlineWindowMs,
    themes,
    topTheme: themes[0] || null,
    modules: modules.slice(0, 20),
    topModule: modules[0] || null,
  };
}

function summary(opts = {}) {
  const days = Math.min(90, Math.max(1, Math.floor(Number(opts.days)) || 7));
  const recentLimit = Math.min(300, Math.max(1, Math.floor(Number(opts.recentLimit)) || 100));
  const now = Date.now();
  const dayList = [];
  for (let i = days - 1; i >= 0; i -= 1) dayList.push(dayKey(now - i * 86400000));
  const today = dayKey(now);
  const fromDay = dayList[0];
  const toDay = today;
  const raw = db.analyticsQuery(fromDay, toDay, recentLimit);

  const pvByDay = new Map();
  const clickByDay = new Map();
  const exposureByDay = new Map();
  const copyByDay = new Map();
  const uvByDay = new Map();
  const pageMap = new Map();
  const clickMap = new Map();
  const exposureMap = new Map();
  let recent = [];
  let copiesRecent = [];

  const ensurePage = (path) => {
    let p = pageMap.get(path);
    if (!p) {
      p = { path, pv: 0, clicks: 0, exposures: 0 };
      pageMap.set(path, p);
    }
    return p;
  };

  for (const r of raw.pvDays || []) pvByDay.set(r.day, (pvByDay.get(r.day) || 0) + Number(r.pv || 0));
  for (const r of raw.clickDays || []) clickByDay.set(r.day, (clickByDay.get(r.day) || 0) + Number(r.clicks || 0));
  for (const r of raw.exposureDays || []) exposureByDay.set(r.day, (exposureByDay.get(r.day) || 0) + Number(r.exposures || 0));
  for (const r of raw.copyDays || []) copyByDay.set(r.day, (copyByDay.get(r.day) || 0) + Number(r.copies || 0));
  for (const r of raw.visitorIds || []) {
    let set = uvByDay.get(r.day);
    if (!set) { set = new Set(); uvByDay.set(r.day, set); }
    set.add(r.visitor);
  }
  for (const r of raw.pages || []) {
    const p = ensurePage(r.path);
    p.pv = Number(r.pv || 0);
    p.clicks = Number(r.clicks || 0);
  }
  for (const r of raw.clicks || []) {
    const key = JSON.stringify([r.path, r.target, r.label || '']);
    clickMap.set(key, { path: r.path, target: r.target, label: r.label || '', clicks: Number(r.clicks || 0) });
  }
  for (const r of raw.exposures || []) {
    const key = JSON.stringify([r.path, r.target, r.label || '']);
    exposureMap.set(key, { path: r.path, target: r.target, label: r.label || '', exposures: Number(r.exposures || 0) });
    ensurePage(r.path).exposures += Number(r.exposures || 0);
  }
  recent = (raw.visits || []).slice();
  copiesRecent = (raw.copies || []).slice();

  const inRange = (day) => day >= fromDay && day <= toDay;

  for (const [k, count] of pending.pv) {
    const [day, path] = k.split(SEP);
    if (!inRange(day)) continue;
    pvByDay.set(day, (pvByDay.get(day) || 0) + count);
    ensurePage(path).pv += count;
  }
  for (const [k, count] of pending.clicks) {
    const [day, path, target, label] = k.split(SEP);
    if (!inRange(day)) continue;
    clickByDay.set(day, (clickByDay.get(day) || 0) + count);
    ensurePage(path).clicks += count;
    const key = JSON.stringify([path, target, label]);
    const c = clickMap.get(key) || { path, target, label, clicks: 0 };
    c.clicks += count;
    clickMap.set(key, c);
  }
  for (const [k, count] of pending.exposures) {
    const [day, path, target, label] = k.split(SEP);
    if (!inRange(day)) continue;
    exposureByDay.set(day, (exposureByDay.get(day) || 0) + count);
    ensurePage(path).exposures += count;
    const key = JSON.stringify([path, target, label]);
    const e = exposureMap.get(key) || { path, target, label, exposures: 0 };
    e.exposures += count;
    exposureMap.set(key, e);
  }
  for (const [k, v] of pending.visitors) {
    const [day, visitor] = k.split(SEP);
    if (!inRange(day)) continue;
    let set = uvByDay.get(day);
    if (!set) { set = new Set(); uvByDay.set(day, set); }
    set.add(visitor);
  }
  for (const v of pending.visits) {
    if (v && inRange(v.day)) recent.push(v);
  }
  recent.sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));

  const themeMap = new Map();
  for (const r of raw.themes || []) {
    if (!r || !r.theme || r.theme === 'default') continue;
    themeMap.set(r.theme, (themeMap.get(r.theme) || 0) + (Number(r.visits) || 0));
  }
  for (const v of pending.visits) {
    if (!v || !inRange(v.day)) continue;
    const t = normTheme(v.theme) || themeFromPath(v.path);
    if (t && t !== 'default') themeMap.set(t, (themeMap.get(t) || 0) + 1);
  }
  const themes = [...themeMap.entries()]
    .map(([theme, visits]) => ({ theme, visits }))
    .sort((a, b) => b.visits - a.visits || a.theme.localeCompare(b.theme));

  const expRows = (raw.moduleExposures || []).slice();
  const clickRows = (raw.moduleClicks || []).slice();
  for (const [k, count] of pending.exposures) {
    const [day, path, target, label] = k.split(SEP);
    if (inRange(day) && path && target) expRows.push({ path, target, label, exposures: count });
  }
  for (const [k, count] of pending.moduleClicks) {
    const [day, path, target, label] = k.split(SEP);
    if (inRange(day) && path && target) clickRows.push({ path, target, label, clicks: count });
  }
  const modules = rankModules(expRows, clickRows);

  for (const c of pending.copies) {
    if (!c || !inRange(c.day)) continue;
    copyByDay.set(c.day, (copyByDay.get(c.day) || 0) + 1);
    copiesRecent.push(c);
  }
  copiesRecent = copiesRecent
    .filter((c) => c && inRange(c.day))
    .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));

  // 页面流转：按会话把 PV 按时间排序，统计「入口 → … → 出口」序列与相邻跳转
  const flowRows = new Map();
  const addFlow = (sid, ts, path) => {
    if (!sid || !path) return;
    let arr = flowRows.get(sid);
    if (!arr) { arr = []; flowRows.set(sid, arr); }
    arr.push({ ts: Number(ts) || 0, path });
  };
  for (const r of raw.flowVisits || []) addFlow(r.sid, r.ts, r.path);
  for (const v of pending.visits) {
    if (v && inRange(v.day)) addFlow(v.session || v.visitor, v.ts, v.path);
  }
  const transMap = new Map();
  const seqMap = new Map();
  for (const rows of flowRows.values()) {
    rows.sort((a, b) => a.ts - b.ts);
    const seq = [];
    for (const r of rows) {
      if (!r.path) continue;
      if (!seq.length || seq[seq.length - 1] !== r.path) seq.push(r.path);
    }
    if (!seq.length) continue;
    const pathStr = seq.join(' → ');
    const sq = seqMap.get(pathStr) || { path: pathStr, steps: seq, sessions: 0, pv: 0 };
    sq.sessions += 1;
    sq.pv += rows.length;
    seqMap.set(pathStr, sq);
    for (let i = 1; i < seq.length; i += 1) {
      const from = seq[i - 1];
      const to = seq[i];
      if (from === to) continue;
      const key = JSON.stringify([from, to]);
      const tr = transMap.get(key) || { from, to, count: 0 };
      tr.count += 1;
      transMap.set(key, tr);
    }
  }

  const series = dayList.map((day) => ({
    day,
    pv: pvByDay.get(day) || 0,
    uv: uvByDay.get(day) ? uvByDay.get(day).size : 0,
    clicks: clickByDay.get(day) || 0,
    exposures: exposureByDay.get(day) || 0,
    copies: copyByDay.get(day) || 0,
  }));
  const todayRow = series[series.length - 1] || { day: today, pv: 0, uv: 0, clicks: 0, exposures: 0, copies: 0 };

  return {
    ok: true,
    timezone: TZ,
    generatedAt: new Date(now).toISOString(),
    today: todayRow,
    days: series,
    pages: [...pageMap.values()].sort((a, b) => b.pv - a.pv || b.clicks - a.clicks || a.path.localeCompare(b.path)).slice(0, 60),
    clicks: [...clickMap.values()].sort((a, b) => b.clicks - a.clicks || a.path.localeCompare(b.path)).slice(0, 60),
    exposures: [...exposureMap.values()].sort((a, b) => b.exposures - a.exposures || a.path.localeCompare(b.path)).slice(0, 60),
    copies: copiesRecent.slice(0, recentLimit).map((c) => ({
      ts: Number(c.ts) || 0,
      day: c.day,
      visitor: c.visitor || '',
      ip: c.ip || '',
      path: c.path,
      target: c.target || '',
      label: c.label || '',
      content: c.content || '',
      ua: c.ua || '',
    })),
    themes,
    topTheme: themes[0] || null,
    modules: modules.slice(0, 20),
    topModule: modules[0] || null,
    pageFlow: {
      transitions: [...transMap.values()].sort((a, b) => b.count - a.count || a.from.localeCompare(b.from)).slice(0, 60),
      paths: [...seqMap.values()].sort((a, b) => b.sessions - a.sessions || b.pv - a.pv).slice(0, 60),
      sessions: flowRows.size,
    },
    recent: recent.slice(0, recentLimit).map((v) => ({
      ts: Number(v.ts) || 0,
      day: v.day,
      visitor: v.visitor,
      ip: v.ip || '',
      path: v.path,
      prev: v.prev || '',
      session: v.session || '',
      referer: v.referer || '',
      title: v.title || '',
      ua: v.ua || '',
      theme: normTheme(v.theme) || themeFromPath(v.path),
    })),
    buffer: stats(),
  };
}

module.exports = {
  start,
  record,
  flush,
  flushAsync,
  flushSync: flush,
  summary,
  overview,
  stats,
  dayKey,
  FLUSH_INTERVAL_MS,
  RETENTION_DAYS,
};

process.on('exit', () => {
  try {
    if (pending.events > 0) flush();
  } catch { /* ignore */ }
});
