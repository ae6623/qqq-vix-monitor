'use strict';

/* 离线单测：部署接口路径令牌鉴权与路由规范化（全程临时目录，不触碰仓库 .env/data）。 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('node:assert/strict');

const TMP_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'qqq-deploy-auth-'));
process.env.APP_DATA_DIR = path.join(TMP_ROOT, 'data');
process.env.APP_CONFIG_DIR = path.join(TMP_ROOT, 'config');
fs.mkdirSync(process.env.APP_CONFIG_DIR, { recursive: true });
delete process.env.DEPLOY_TOKEN;

const config = require('../lib/config');
const auth = require('../lib/deploy/auth');
const pathToken = require('../lib/deploy/path-token');
const { createDeployRoutes } = require('../server/routes/deploy-api');

let passed = 0;
async function check(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS  ${name}`);
}

function fakeRes() {
  return {
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers; },
    end(body) { this.body = String(body == null ? '' : body); },
  };
}

async function callRoute(deploy, method, pathname) {
  const req = { method, headers: {} };
  const res = fakeRes();
  const handled = await deploy.handleDeploy(req, res, new URL(pathname, 'http://127.0.0.1:8787'));
  return { handled, status: res.status, body: res.body };
}

async function main() {
  const token = 'path_tok_offline_0123456789abcdef+/=';
  config.saveConfigBatch({ DEPLOY_TOKEN: token }, { group: '数据备份' });

  await check('路径重写/解析可逆并编码特殊字符', () => {
    const rewritten = pathToken.rewriteAdminPath('/api/admin/deploy/status', token);
    assert.equal(rewritten, '/api/admin/t/' + encodeURIComponent(token) + '/deploy/status');
    const parsed = pathToken.parseAdminPath(rewritten);
    assert.equal(parsed.token, token);
    assert.equal(parsed.pathname, '/api/admin/deploy/status');
    assert.equal(pathToken.rewriteAdminPath('/api/version', token), '/api/version');
    assert.equal(pathToken.parseAdminPath('/api/admin/deploy/status'), null);
    assert.equal(pathToken.parseAdminPath('/api/admin/t//artifacts'), null);
    assert.equal(pathToken.parseAdminPath('/api/admin/t/%E0%A4%A/artifacts').token, '');
  });

  await check('auth 接受路径令牌与原有请求头，拒绝错误/缺失令牌', () => {
    assert.equal(auth.auth({ headers: {} }, token).ok, true);
    assert.equal(auth.auth({ headers: { authorization: `Bearer ${token}` } }).ok, true);
    assert.equal(auth.auth({ headers: { 'x-deploy-token': token } }).ok, true);
    assert.equal(auth.auth({ headers: { 'x-agent-token': token } }).ok, true);
    assert.equal(auth.auth({ headers: {} }, 'wrong').status, 401);
    assert.equal(auth.auth({ headers: {} }).status, 401);
  });

  const deploy = createDeployRoutes({ restart: { inProgress: false, scheduled: false } });

  await check('路由支持路径令牌预检并保持原路径头鉴权', async () => {
    const viaPath = await callRoute(deploy, 'GET', pathToken.rewriteAdminPath('/api/admin/deploy/status', token) + '?sharecode=x');
    assert.notEqual(viaPath.handled, false);
    assert.equal(viaPath.status, 200);
    assert.equal(JSON.parse(viaPath.body).ok, true);
    const viaHeader = await callRoute(deploy, 'GET', '/api/admin/deploy/status');
    assert.equal(viaHeader.status, 401);
  });

  await check('路径令牌错误/畸形返回 401，方法校验走规范路径', async () => {
    const bad = await callRoute(deploy, 'GET', '/api/admin/t/wrong/deploy/status');
    assert.equal(bad.status, 401);
    const malformed = await callRoute(deploy, 'GET', '/api/admin/t/%E0%A4%A/deploy/status');
    assert.equal(malformed.status, 401);
    const wrongMethod = await callRoute(deploy, 'GET', pathToken.rewriteAdminPath('/api/admin/deploy', token));
    assert.equal(wrongMethod.status, 405);
  });

  console.log(`\n部署鉴权测试全部通过 (${passed}/${passed})`);
}

main().then(() => {
  fs.rmSync(TMP_ROOT, { recursive: true, force: true });
}).catch((e) => {
  console.error(e);
  try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }); } catch { /* ignore */ }
  process.exitCode = 1;
});
