'use strict';

/* 运维类接口（原样搬移自 server.js）：重启状态/重启、埋点、DB 备份、配置读写、健康检查、缓存统计。 */

const fs = require('fs');
const config = require('../../lib/config');
const layoutRegistry = require('../../lib/layout-registry');
const analytics = require('../../lib/analytics');
const dbBackup = require('../../lib/db-backup');
const rateLimit = require('../../lib/rate-limit');
const cacheRegistry = require('../../lib/cache-registry');
const sourceProbe = require('../../lib/source-probe');
const { send, readJsonBody } = require('../middleware');

function createOpsRoutes(ctx) {
  const { getMemoryInfo, cacheStats } = ctx;

  async function handleOps(req, res, url) {
    if (url.pathname === '/api/restart/status') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      return send(res, 200, JSON.stringify(config.getRestartState()), null, { 'Access-Control-Allow-Origin': '*' });
    }

    if (url.pathname === '/api/analytics/collect') {
      if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      try {
        const body = await readJsonBody(req, 48 * 1024);
        const out = analytics.record(body, req);
        return send(res, 200, JSON.stringify({ ok: true, accepted: out.accepted }));
      } catch (e) {
        const msg = String(e && e.message ? e.message : e);
        const status = msg.includes('过大') ? 413 : 400;
        return send(res, status, JSON.stringify({ ok: false, error: msg }));
      }
    }

    if (url.pathname === '/api/analytics/count') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      try {
        return send(res, 200, JSON.stringify({ ok: true, ...analytics.overview() }));
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
      }
    }

    if (url.pathname === '/api/analytics/summary') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      try {
        const days = Number(url.searchParams.get('days')) || 7;
        const recentLimit = Number(url.searchParams.get('recent')) || 100;
        return send(res, 200, JSON.stringify(analytics.summary({ days, recentLimit })));
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
      }
    }

    if (url.pathname === '/api/restart') {
      if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      if (ctx.platformRestartBlocked) {
        return send(res, 409, JSON.stringify({ ok: false, error: '平台托管实例不支持进程内重启（父进程退出会被平台回收导致应用层卡死），请通过平台重新部署' }));
      }
      if (ctx.restart.inProgress || ctx.restart.scheduled) return send(res, 409, JSON.stringify({ error: '服务正在重启，请稍候' }));
      const now = Date.now();
      const cooldownMs = 30000;
      if (now - ctx.restart.lastAt < cooldownMs) {
        const wait = Math.ceil((cooldownMs - (now - ctx.restart.lastAt)) / 1000);
        return send(res, 429, JSON.stringify({ error: `重启过于频繁，请 ${wait} 秒后再试` }));
      }
      try {
        config.preparePendingRestart({ reason: 'manual', oldPid: process.pid });
      } catch (e) {
        return send(res, 500, JSON.stringify({ error: '备份当前配置失败：' + (e.message || e) }));
      }
      ctx.restart.lastAt = now;
      const oldPid = process.pid;
      send(res, 200, JSON.stringify({ ok: true, restarting: true, pid: oldPid }));
      res.on('finish', () => ctx.scheduleRestart({ reason: 'manual' }));
      return;
    }

    if (url.pathname === '/api/db/backups' || url.pathname.startsWith('/api/db/backups/')) {
      const a = dbBackup.auth(req, url, '');
      if (!a.ok) return send(res, a.status, JSON.stringify({ error: a.error }));
      if (url.pathname === '/api/db/backups') {
        if (req.method === 'GET') {
          return send(res, 200, JSON.stringify({ ok: true, snapshots: dbBackup.listSnapshots() }), null, { 'Cache-Control': 'no-store' });
        }
        if (req.method === 'POST') {
          try {
            const snap = dbBackup.createSnapshot('manual');
            const { cleanup, ...meta } = snap;
            return send(res, 201, JSON.stringify({ ok: true, snapshot: meta }), null, { 'Cache-Control': 'no-store' });
          } catch (e) {
            return send(res, 500, JSON.stringify({ ok: false, error: '创建数据库快照失败：' + (e && e.message ? e.message : e) }));
          }
        }
        return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      }
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      let name = '';
      try { name = decodeURIComponent(url.pathname.slice('/api/db/backups/'.length)); } catch { name = ''; }
      const file = dbBackup.resolveSnapshot(name);
      if (!file) return send(res, 404, JSON.stringify({ error: '快照不存在' }));
      let st;
      try { st = fs.statSync(file); } catch {
        return send(res, 404, JSON.stringify({ error: '快照不存在' }));
      }
      const meta = dbBackup.listSnapshots().find((s) => s.name === name) || {};
      res.writeHead(200, {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Length': String(st.size),
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
        'X-DB-Backup-Sha256': meta.sha256 || '',
        'X-DB-Backup-Integrity': meta.integrity || '',
      });
      const stream = fs.createReadStream(file);
      stream.on('error', (e) => {
        console.error('[db-backup] 快照读取失败:', e && (e.message || e));
        try { res.destroy(); } catch { /* ignore */ }
      });
      stream.pipe(res);
      return;
    }

    if (url.pathname === '/api/db/backup' || url.pathname.startsWith('/api/db/backup/')) {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      let pathToken = '';
      if (url.pathname.startsWith('/api/db/backup/')) {
        try { pathToken = decodeURIComponent(url.pathname.slice('/api/db/backup/'.length)); } catch { pathToken = ''; }
      }
      const a = dbBackup.auth(req, url, pathToken);
      if (!a.ok) return send(res, a.status, JSON.stringify({ error: a.error }));
      let backup = null;
      try {
        backup = dbBackup.exportBackup();
        res.writeHead(200, {
          'Content-Type': 'application/vnd.sqlite3',
          'Content-Length': String(backup.size),
          'Content-Disposition': `attachment; filename="${backup.filename}"`,
          'Cache-Control': 'no-store',
          'X-DB-Backup-Sha256': backup.sha256,
          'X-DB-Backup-Mode': backup.mode,
          'X-DB-Backup-Integrity': backup.integrity,
        });
        const stream = fs.createReadStream(backup.file);
        const done = () => { try { if (backup) backup.cleanup(); } catch { /* ignore */ } };
        stream.on('close', done);
        stream.on('error', (e) => {
          console.error('[db-backup] 读取失败:', e && (e.message || e));
          try { res.destroy(); } catch { /* ignore */ }
          done();
        });
        stream.pipe(res);
      } catch (e) {
        if (backup) { try { backup.cleanup(); } catch { /* ignore */ } }
        return send(res, 500, JSON.stringify({ error: String(e && e.message ? e.message : e) }));
      }
      return;
    }

    if (url.pathname === '/api/site-notice') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      return send(res, 200, JSON.stringify(config.getSiteNotice()), null, { 'Cache-Control': 'no-store' });
    }

    if (url.pathname === '/api/config/backup') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      return send(res, 200, JSON.stringify(config.backupConfig()));
    }

    if (url.pathname === '/api/config') {
      if (req.method === 'GET') {
        const revealKey = url.searchParams.get('reveal');
        if (revealKey) {
          const item = config.revealConfig(revealKey);
          if (!item) return send(res, 404, JSON.stringify({ error: '未知配置项' }));
          if (item.writeOnly) return send(res, 403, JSON.stringify({ error: '该密钥保存后不可查看明文，仅支持重新输入覆盖' }));
          return send(res, 200, JSON.stringify(item));
        }
        return send(res, 200, JSON.stringify({ items: config.listConfig(), envFile: '.env', status: config.configStatus() }));
      }
      if (req.method === 'POST') {
        if (ctx.restart.inProgress || ctx.restart.scheduled) {
          return send(res, 409, JSON.stringify({ error: '服务正在重启，请稍后再保存' }));
        }
        try {
          const body = await readJsonBody(req);
          const updates = body && typeof body.updates === 'object' && body.updates
            ? body.updates
            : (body && typeof body.key === 'string' ? { [body.key]: body.value } : null);
          if (!updates) return send(res, 400, JSON.stringify({ error: '缺少 key/value 或 updates' }));
          const group = body && typeof body.group === 'string' ? body.group : null;
          const result = config.saveConfigBatch(updates, { group, reason: 'config-save' });
          const blockedRestart = !!result.needsRestart && !!ctx.platformRestartBlocked;
          const payload = {
            ok: true,
            saved: result.saved,
            unchanged: !!result.unchanged,
            needsRestart: !!result.needsRestart,
            restarting: !!result.needsRestart && !blockedRestart,
            autoRestart: !!result.needsRestart && !blockedRestart,
            restartSkipped: blockedRestart ? 'platform-managed' : undefined,
            restartNote: blockedRestart ? '平台托管实例不支持进程内重启，配置已保存，请通过平台重新部署使其生效' : undefined,
            pid: process.pid,
            items: config.listConfig(),
            envFile: '.env',
            status: config.configStatus(),
          };
          if (result.needsRestart && !blockedRestart) {
            send(res, 200, JSON.stringify(payload));
            res.on('finish', () => ctx.scheduleRestart({ reason: 'config-save', savedKeys: result.saved }));
            return;
          }
          return send(res, 200, JSON.stringify(payload));
        } catch (e) {
          const msg = String(e.message || e);
          return send(res, /未知配置项|没有可保存|缺少|格式不合法|必须是|仅支持|不属于/.test(msg) ? 400 : 500, JSON.stringify({ error: msg }));
        }
      }
      return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
    }

    if (url.pathname === '/api/layout/reset') {
      if (req.method !== 'POST') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      try {
        const layout = layoutRegistry.resetLayout();
        return send(res, 200, JSON.stringify({ ok: true, layout }), null, { 'Cache-Control': 'no-store' });
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
      }
    }

    if (url.pathname === '/api/layout') {
      if (req.method === 'GET') {
        const forceDb = url.searchParams.get('refresh') === '1';
        return send(res, 200, JSON.stringify({ ok: true, layout: layoutRegistry.getLayout({ forceDb }) }), null, { 'Cache-Control': 'no-store' });
      }
      if (req.method === 'POST') {
        try {
          const body = await readJsonBody(req, 128 * 1024);
          const layout = layoutRegistry.saveLayout(body);
          return send(res, 200, JSON.stringify({ ok: true, layout }), null, { 'Cache-Control': 'no-store' });
        } catch (e) {
          const msg = String(e && e.message ? e.message : e);
          return send(res, /缺少|不合法/.test(msg) ? 400 : 500, JSON.stringify({ ok: false, error: msg }));
        }
      }
      return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
    }

    if (url.pathname === '/api/cache/stats') {
      const mods = cacheRegistry.summary();
      return send(res, 200, JSON.stringify({
        ...cacheStats(),
        modules: mods.modules,
        moduleSummary: { total: mods.total, present: mods.present, fresh: mods.fresh, missing: mods.missing },
        rate: rateLimit.stats(),
        analytics: analytics.stats(),
      }));
    }

    if (url.pathname === '/api/sources/status') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ error: 'method not allowed' }));
      try {
        const refresh = url.searchParams.get('refresh') === '1';
        const data = await sourceProbe.getSourcesStatus({ refresh });
        return send(res, 200, JSON.stringify(data), null, { 'Cache-Control': 'no-store' });
      } catch (e) {
        return send(res, 500, JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
      }
    }

    if (url.pathname === '/api/health') {
      const mem = getMemoryInfo();
      return send(res, 200, JSON.stringify({ ok: true, pid: process.pid, cacheAgeMs: mem.cacheAgeMs }), null, { 'Access-Control-Allow-Origin': '*' });
    }

    return false;
  }

  return { handleOps };
}

module.exports = { createOpsRoutes };
