'use strict';

/* 部署接口鉴权：路径令牌或 Bearer DEPLOY_TOKEN（仅 .env / 环境变量，noDb 不入库）。 */

const crypto = require('crypto');
const config = require('../config');

const TOKEN_ENV = 'DEPLOY_TOKEN';

function tokenFromRequest(req, pathToken) {
  if (pathToken) return String(pathToken).trim();
  const h = (req && req.headers) || {};
  const auth = String(h.authorization || '');
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, '').trim();
  if (h['x-deploy-token']) return String(h['x-deploy-token']).trim();
  if (h['x-agent-token']) return String(h['x-agent-token']).trim();
  return '';
}

function configuredToken() {
  return String(config.getConfig(TOKEN_ENV) || process.env[TOKEN_ENV] || '').trim();
}

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a || '')).digest();
  const hb = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function auth(req, pathToken) {
  const expected = configuredToken();
  if (!expected) return { ok: false, status: 503, error: '部署接口未启用：请先配置 DEPLOY_TOKEN' };
  const given = tokenFromRequest(req, pathToken);
  if (!given || !safeEqual(given, expected)) return { ok: false, status: 401, error: '无效的部署令牌' };
  return { ok: true };
}

function enabled() {
  return !!configuredToken();
}

module.exports = { TOKEN_ENV, auth, enabled, configuredToken };
