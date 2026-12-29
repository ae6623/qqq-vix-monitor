'use strict';

/* 部署管理接口：/api/version、/api/admin/artifacts、/api/admin/deploy、deploy/status、deploy/rollback。 */

const { send, readJsonBody } = require('../middleware');
const auth = require('../../lib/deploy/auth');
const pathToken = require('../../lib/deploy/path-token');
const upload = require('../../lib/deploy/upload');
const manager = require('../../lib/deploy/manager');
const runtimeInfo = require('../../lib/deploy/runtime-info');

function createDeployRoutes(ctx) {
  const isBusy = () => !!(ctx.restart && (ctx.restart.inProgress || ctx.restart.scheduled));

  async function handleDeploy(req, res, url) {
    if (url.pathname === '/api/version') {
      if (req.method !== 'GET') return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
      return send(res, 200, JSON.stringify(runtimeInfo.get()), null, { 'Access-Control-Allow-Origin': '*' });
    }

    const parsed = pathToken.parseAdminPath(url.pathname);
    if (url.pathname.startsWith('/api/admin/') || parsed) {
      const adminPath = parsed ? parsed.pathname : url.pathname;
      const a = auth.auth(req, parsed ? parsed.token : '');
      if (!a.ok) return send(res, a.status, JSON.stringify({ ok: false, error: a.error }));

      if (adminPath === '/api/admin/artifacts') {
        if (req.method !== 'POST') return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
        try {
          const out = await upload.receiveUpload(req, { incomingDir: manager.INCOMING_DIR });
          return send(res, 201, JSON.stringify({ ok: true, ...out }), null, { 'Access-Control-Allow-Origin': '*' });
        } catch (e) {
          const status = e && e.status ? e.status : 500;
          const msg = String(e && e.message ? e.message : e);
          send(res, status, JSON.stringify({ ok: false, error: msg }));
          if (status === 413) setTimeout(() => { try { req.destroy(); } catch { /* ignore */ } }, 50);
          return;
        }
      }

      if (adminPath === '/api/admin/deploy') {
        if (req.method !== 'POST') return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
        if (ctx.platformRestartBlocked) {
          return send(res, 409, JSON.stringify({ ok: false, phase: 'rejected', error: '平台托管实例不支持热更新进程重启（父进程退出会被平台回收导致应用层卡死），请通过平台重新部署' }));
        }
        let body;
        try {
          body = await readJsonBody(req, 16 * 1024);
        } catch (e) {
          return send(res, 400, JSON.stringify({ ok: false, phase: 'rejected', error: String(e && e.message ? e.message : e) }));
        }
        const out = manager.deploy(body, {
          restart: ctx.restart,
          isBusy,
          runtimeInfo: runtimeInfo.get(),
        });
        send(res, out.status, JSON.stringify(out.body));
        if (out.status === 202 && out.restartContext) {
          const rctx = out.restartContext;
          res.on('finish', () => ctx.scheduleRestart({ reason: 'deploy', deploy: rctx }));
        }
        return;
      }

      if (adminPath === '/api/admin/deploy/status') {
        if (req.method !== 'GET') return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
        return send(res, 200, JSON.stringify(manager.status({ isBusy, runtimeInfo: runtimeInfo.get() })), null, { 'Access-Control-Allow-Origin': '*' });
      }

      if (adminPath === '/api/admin/deploy/rollback') {
        if (req.method !== 'POST') return send(res, 405, JSON.stringify({ ok: false, error: 'method not allowed' }));
        if (ctx.platformRestartBlocked) {
          return send(res, 409, JSON.stringify({ ok: false, phase: 'rejected', error: '平台托管实例不支持热更新进程重启（父进程退出会被平台回收导致应用层卡死），请通过平台重新部署' }));
        }
        let body = {};
        try {
          body = await readJsonBody(req, 16 * 1024);
        } catch (e) {
          return send(res, 400, JSON.stringify({ ok: false, phase: 'rejected', error: String(e && e.message ? e.message : e) }));
        }
        const out = manager.rollback(body, {
          restart: ctx.restart,
          isBusy,
          runtimeInfo: runtimeInfo.get(),
        });
        send(res, out.status, JSON.stringify(out.body));
        if (out.status === 202 && out.restartContext) {
          const rctx = out.restartContext;
          res.on('finish', () => ctx.scheduleRestart({ reason: 'deploy-rollback', deploy: rctx }));
        }
        return;
      }

      return send(res, 404, JSON.stringify({ ok: false, error: 'not found' }));
    }

    return false;
  }

  return { handleDeploy };
}

module.exports = { createDeployRoutes };
