'use strict';

/* 入口装配（薄入口）：启动、重启握手、路由分发与监听。
 * 业务逻辑已按层拆至 lib/m5-state.js、server/{middleware,scheduler}.js、server/routes/*。
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const seed = require('./lib/seed');
const config = require('./lib/config');
const analytics = require('./lib/analytics');
const rateLimit = require('./lib/rate-limit');
const apiCache = require('./lib/api-cache');
const m5State = require('./lib/m5-state');
const { send, serveFile } = require('./server/middleware');
const { createOpsRoutes } = require('./server/routes/ops-api');
const { createVolM5Routes } = require('./server/routes/vol-m5-api');
const { createMarketRoutes } = require('./server/routes/market-api');
const { createStrategyRoutes } = require('./server/routes/strategy-api');
const { createComponentRoutes } = require('./server/routes/component-api');
const { createAiRoutes } = require('./server/routes/ai-api');
const { createPagesRoutes } = require('./server/routes/pages');
const { startScheduler } = require('./server/scheduler');

const { buildState, fallbackState, refreshNow, getState, warmFromDisk, getMemoryInfo } = m5State;
const { stats: cacheStats } = apiCache;

// 托管平台注入的 PORT/HOST 必须最优先，否则 .env 里本地写的 8787 会顶掉平台端口导致部署探活失败
const PORT = Number(process.env.PORT || config.getConfig('PORT') || 8787);
const HOST = process.env.HOST || config.getConfig('HOST') || '0.0.0.0';
const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
// 代理只认显式环境变量：服务端部署环境访问不到开发机的 127.0.0.1:7897，
// 未配置时一律直连。
const PROXY = config.getConfig('HTTPS_PROXY') || process.env.HTTPS_PROXY || process.env.https_proxy
  || process.env.HTTP_PROXY || process.env.http_proxy
  || '';

function ensureDirs() {
  for (const d of [DATA_DIR, PUBLIC_DIR]) {
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  // 首次部署 / 误删数据兜底：从 data/seed/ 复制基线（缺失才复制，不覆盖）
  // 必须早于 db.init()，否则会是空库
  const r = seed.restore();
  if (r.db || r.raw || r.vol) {
    console.log(`[seed] 种子恢复完成 db=${r.db} raw=${r.raw} vol=${r.vol}`);
  }
}

let server = null;
const restart = {
  lastAt: process.env.__RESTART_AT ? (Date.parse(process.env.__RESTART_AT) || 0) : 0,
  inProgress: false,
  scheduled: false,
};

const RESTART_BOOT_TIMEOUT_MS = 20000;
const ROLLBACK_BOOT_TIMEOUT_MS = 15000;

function stopListening() {
  try { server.close(); } catch { /* ignore */ }
  setTimeout(() => {
    try { if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); } catch { /* ignore */ }
  }, 60);
}

function spawnChildAndWait(envExtra, timeoutMs) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve({ ...result, child });
    };
    try {
      child = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
        cwd: ROOT,
        env: {
          ...process.env,
          __RESTART_FROM: String(process.pid),
          __RESTART_AT: new Date().toISOString(),
          __CONFIG_BOOT_CHECK: '1',
          ...envExtra,
        },
        detached: true,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        windowsHide: true,
      });
    } catch (e) {
      resolve({ ok: false, reason: '拉起新进程异常: ' + (e && (e.message || e)), child: null });
      return;
    }
    timer = setTimeout(() => {
      try { child.kill(); } catch { /* ignore */ }
      finish({ ok: false, reason: `新进程 ${Math.round(timeoutMs / 1000)} 秒内未就绪` });
    }, timeoutMs);
    child.on('message', (msg) => {
      if (msg && msg.type === 'ready') {
        finish({ ok: true, pid: msg.pid || child.pid, port: msg.port });
      } else if (msg && msg.type === 'boot-failed') {
        try { child.kill(); } catch { /* ignore */ }
        finish({ ok: false, reason: msg.error || '新进程启动失败' });
      }
    });
    child.on('error', (e) => finish({ ok: false, reason: '子进程错误: ' + (e && (e.message || e)) }));
    child.on('exit', (code, signal) => {
      if (!settled) finish({ ok: false, reason: `新进程启动失败并退出（code=${code}${signal ? ', signal=' + signal : ''}）` });
    });
  });
}

function detachChild(child) {
  if (!child) return;
  try { child.removeAllListeners(); } catch { /* ignore */ }
  try { child.disconnect(); } catch { /* ignore */ }
  try { child.unref(); } catch { /* ignore */ }
}

function scheduleRestart(opts) {
  if (restart.scheduled || restart.inProgress) return;
  restart.scheduled = true;
  setTimeout(() => {
    restart.scheduled = false;
    restartSelf(opts);
  }, 120);
}

async function restartSelf({ reason = 'manual', savedKeys = [] } = {}) {
  if (restart.inProgress) return;
  restart.inProgress = true;
  const oldPid = process.pid;
  try {
    const pending = config.getPending() || config.preparePendingRestart({ reason, oldPid });
    const keys = (pending && Array.isArray(pending.savedKeys) && pending.savedKeys.length)
      ? pending.savedKeys
      : savedKeys;
    config.markRestartStarting({ oldPid, savedKeys: keys, reason });
    console.log(`[restart] 开始重启 pid=${oldPid} reason=${reason}，先停止监听再拉起新进程验证…`);
    stopListening();
    await new Promise((r) => setTimeout(r, 80));
    let res = await spawnChildAndWait({}, RESTART_BOOT_TIMEOUT_MS);
    if (res.ok) {
      console.log(`[restart] 新进程就绪 pid=${res.pid}${res.port ? ' port=' + res.port : ''}，提交成功配置快照`);
      config.commitBootSuccess(res.pid);
      detachChild(res.child);
      setTimeout(() => process.exit(0), 250);
      return;
    }
    const failReason = res.reason || '新配置启动失败';
    console.error(`[restart] 新进程启动失败：${failReason}，回滚上次成功配置…`);
    config.rollbackPending(failReason);
    res = await spawnChildAndWait({ __CONFIG_ROLLBACK: '1' }, ROLLBACK_BOOT_TIMEOUT_MS);
    if (res.ok) {
      config.rollbackBooted(res.pid, failReason);
      console.log(`[restart] 回滚成功并已恢复服务 pid=${res.pid} port=${res.port || ''}`);
      detachChild(res.child);
      setTimeout(() => process.exit(0), 250);
      return;
    }
    console.error(`[restart] 回滚进程也未能启动：${res.reason || '未知原因'}，旧进程重新接管原监听…`);
    restart.inProgress = false;
    listenAttempt = 0;
    startListen();
    config.rollbackBooted(process.pid, failReason);
  } catch (e) {
    console.error('[restart] 重启流程异常:', e && (e.message || e));
    restart.inProgress = false;
    try { config.rollbackPending('重启流程异常: ' + (e && (e.message || e))); } catch { /* ignore */ }
    if (!server.listening) { listenAttempt = 0; startListen(); }
  }
}

function dispatch(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  // 只对数据接口限流，静态资源与运维接口放行
  const isOps = url.pathname === '/api/health' || url.pathname === '/api/cache/stats' || url.pathname === '/api/restart/status';
  if (url.pathname.startsWith('/api/') && !isOps) {
    const deny = rateLimit.check(req, url);
    if (deny) {
      res.writeHead(deny.status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Retry-After': String(deny.retryAfter || 60),
        'Cache-Control': 'no-store',
      });
      res.end(deny.body);
      return Promise.resolve();
    }
  }
  rateLimit.acquire();
  let released = false;
  const releaseOnce = () => { if (!released) { released = true; rateLimit.release(); } };
  res.on('close', releaseOnce);
  res.on('finish', releaseOnce);

  const ctx = {
    PUBLIC_DIR,
    restart,
    scheduleRestart,
    getMemoryInfo,
    cacheStats,
    getState,
  };
  const ops = createOpsRoutes(ctx);
  const volM5 = createVolM5Routes(ctx);
  const market = createMarketRoutes();
  const strategy = createStrategyRoutes();
  const components = createComponentRoutes();
  const ai = createAiRoutes();
  const pages = createPagesRoutes(ctx);

  return (async () => {
    if (await ops.handleOps(req, res, url) !== false) return;
    if (await volM5.handleVolM5(req, res, url) !== false) return;
    if (await strategy.handleStrategy(req, res, url) !== false) return;
    if (await components.handleComponents(req, res, url) !== false) return;
    if (await ai.handleAi(req, res, url) !== false) return;
    if (await market.handleMarket(req, res, url) !== false) return;
    return pages.handlePages(req, res, url);
  })();
}

server = http.createServer((req, res) => {
  dispatch(req, res).catch((e) => {
    try {
      if (!res.headersSent) send(res, 500, JSON.stringify({ error: String(e && (e.message || e)) }));
      else res.end();
    } catch { /* ignore */ }
  });
});

ensureDirs();
// 种子恢复完成后再启用 DB 配置层，避免在空库上读取配置
config.enableDb();
analytics.start();

startScheduler({ DATA_DIR, warmFromDisk, getState, refreshNow });

let listenAttempt = 0;
function onListenError(e) {
  try { server.removeListener('listening', onListening); } catch { /* ignore */ }
  if (e && e.code === 'EADDRINUSE') {
    const maxRetry = process.env.__RESTART_FROM ? 16 : 8;
    if (listenAttempt < maxRetry) {
      listenAttempt += 1;
      if (listenAttempt === 1) console.warn(`[listen] 端口 ${PORT} 被占用，等待旧进程释放…`);
      setTimeout(startListen, 250);
      return;
    }
  }
  console.error('[listen] 服务启动失败:', e && (e.message || e));
  if (process.env.__CONFIG_BOOT_CHECK && typeof process.send === 'function') {
    const failMsg = e && e.code === 'EADDRINUSE' ? `端口 ${PORT} 被占用` : (e && (e.message || e)) || '监听失败';
    try { process.send({ type: 'boot-failed', error: failMsg }); } catch { /* ignore */ }
  }
  if (!process.env.__CONFIG_BOOT_CHECK) {
    try {
      if (config.getPending()) {
        config.rollbackPending('监听失败: ' + (e && (e.message || e)));
        console.error('[config] 新配置启动失败，已回滚上次成功配置');
      }
    } catch (err) {
      console.warn('[config] 启动失败回滚异常:', err && (err.message || err));
    }
  }
  process.exit(1);
}
function onListening() {
  server.removeListener('error', onListenError);
  console.log(`M5+ dashboard: http://${HOST}:${PORT} pid=${process.pid}${process.env.__RESTART_FROM ? ` (restarted from ${process.env.__RESTART_FROM})` : ''}`);
  console.log(`Proxy: ${PROXY || '(none)'}`);
  if (process.env.__CONFIG_BOOT_CHECK && typeof process.send === 'function') {
    try {
      process.send({ type: 'ready', pid: process.pid, port: PORT });
    } catch (e) {
      console.warn('[listen] 通知父进程 ready 失败:', e && (e.message || e));
    }
    return;
  }
  try {
    const r = config.commitBootSuccess(process.pid);
    if (r && r.rotated) console.log('[config] 本次成功配置已记录，保留上次成功配置快照');
  } catch (e) {
    console.warn('[config] 记录成功配置快照失败:', e && (e.message || e));
  }
}
function startListen() {
  server.once('error', onListenError);
  server.once('listening', onListening);
  server.listen(PORT, HOST);
}
startListen();
