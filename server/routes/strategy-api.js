'use strict';

/* 全站策略说明与统一求值接口：
 * GET /api/strategies 返回策略目录与统一输入输出契约（仅说明，不含函数）；
 * POST /api/strategies/evaluate 按 { id, input } 执行策略并返回统一信封。 */

const { send, readJsonBody } = require('../middleware');
const { buildCatalog, evaluateStrategy } = require('../../lib/strategies');

let catalogBody = null;

function getCatalogBody() {
  if (!catalogBody) catalogBody = JSON.stringify(buildCatalog());
  return catalogBody;
}

function createStrategyRoutes() {
  async function handleStrategy(req, res, url) {
    if (url.pathname === '/api/strategies') {
      return send(res, 200, getCatalogBody());
    }
    if (url.pathname === '/api/strategies/evaluate') {
      if (req.method !== 'POST') {
        return send(res, 405, JSON.stringify({ ok: false, error: '仅支持 POST' }));
      }
      let body;
      try {
        body = await readJsonBody(req, 2 * 1024 * 1024);
      } catch (e) {
        return send(res, 400, JSON.stringify({ ok: false, error: String(e.message || e) }));
      }
      const id = body && body.id != null ? String(body.id) : '';
      if (!id) return send(res, 400, JSON.stringify({ ok: false, error: '缺少策略 id' }));
      try {
        const out = evaluateStrategy(id, body.input && typeof body.input === 'object' ? body.input : {});
        return send(res, 200, JSON.stringify(out));
      } catch (e) {
        const status = e && e.code === 'STRATEGY_NOT_FOUND' ? 404 : 500;
        return send(res, status, JSON.stringify({ ok: false, error: String(e.message || e) }));
      }
    }
    return false;
  }
  return { handleStrategy };
}

module.exports = { createStrategyRoutes };
