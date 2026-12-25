'use strict';

/* 组件库目录接口：GET /api/components 返回 lib/component-library.js 的单一注册表（内存缓存 JSON）。
 * 页面 /api 与外部审阅工具共用同一份数据，避免组件清单在页面与规范之间分叉。 */

const { send } = require('../middleware');
const { getComponentLibraryJson } = require('../../lib/component-library');

function createComponentRoutes() {
  async function handleComponents(req, res, url) {
    if (url.pathname !== '/api/components') return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, JSON.stringify({ ok: false, error: '仅支持 GET' }));
    }
    const body = getComponentLibraryJson();
    if (req.method === 'HEAD') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end();
    }
    return send(res, 200, body, 'application/json; charset=utf-8', { 'Cache-Control': 'no-store' });
  }
  return { handleComponents };
}

module.exports = { createComponentRoutes };
