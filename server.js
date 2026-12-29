'use strict';

/* 入口装配（薄入口）：启动、重启握手、路由分发与监听。
 * 业务逻辑已按层拆至 lib/m5-state.js、server/{middleware,scheduler}.js、server/routes/*。
 */

// 平台托管实例：当前进程作为常驻监管进程（watchdog），真正的应用由 supervisor 拉起子进程；
// 子进程退出由父进程原地重拉，避免父进程退出被平台回收容器导致应用层整体超时。
if (require('./lib/deploy/supervisor').maybeSupervise()) return;

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const seed = require('./lib/seed');
const config = require('./lib/config');
const appPaths = require('./lib/app-paths');
const runtimeInfo = require('./lib/deploy/runtime-info');
const deployManager = require('./lib/deploy/manager');
const deployUpload = require('./lib/deploy/upload');
const { verifyRelease } = require('./lib/deploy/health');
const analytics = require('./lib/analytics');
const rateLimit = require('./lib/rate-limit');
const apiCache = require('./lib/api-cache');
const m5State = require('./lib/m5-state');
const { send, serveFile } = require('./server/middleware');
const { createOpsRoutes } = require('./server/routes/ops-api');
const { createDeployRoutes } = require('./server/routes/deploy-api');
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
const DATA_DIR = appPaths.DATA_DIR;
const CONFIG_DIR = appPaths.CONFIG_DIR;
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
  try {
    deployManager.ensureState();
    const removed = deployUpload.cleanupIncoming(deployManager.INCOMING_DIR);
    if (removed) console.log(`[deploy] 清理过期上传制品 ${removed} 个`);
  } catch (e) {
    console.warn('[deploy] 初始化部署状态失败:', e && (e.message || e));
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

function spawnChildAndWait(envExtra, timeoutMs, codeRoot) {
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
    const root = codeRoot || deployManager.getActiveCodeRoot() || ROOT;
    const entry = path.join(root, 'server.js');
    if (!fs.existsSync(entry)) {
      resolve({ ok: false, reason: '入口文件不存在: ' + entry, child: null });
      return;
    }
    try {
      child = spawn(process.execPath, [entry], {
        cwd: root,
        env: {
          ...process.env,
          APP_DATA_DIR: DATA_DIR,
          APP_CONFIG_DIR: CONFIG_DIR,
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
        finish({
          ok: true,
          pid: msg.pid || child.pid,
          port: msg.port,
          releaseId: msg.releaseId || null,
          commit: msg.commit || null,
          version: msg.version || null,
          legacy: !!msg.legacy,
        });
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

function killChild(child) {
  if (!child) return;
  try { child.kill(); } catch { /* ignore */ }
}

function expectedOfPointer(pointer) {
  const p = pointer || {};
  return {
    releaseId: p.releaseId || null,
    commit: p.commit || null,
    requireLegacy: !p.releaseId,
  };
}

async function restartDeploy(deploy) {
  const oldPid = process.pid;
  // 监管模式：切换 active 指针已由 deployManager 完成，本进程只通知父进程重拉新版本并退出。
  if (runtimeInfo.isSupervised() && typeof process.send === 'function') {
    console.log(`[deploy] 监管模式：通知父进程重拉 releaseId=${deploy.releaseId || '(legacy)'} pid=${oldPid}`);
    try { deployManager.markPhase('switching'); } catch { /* ignore */ }
    stopListening();
    try { process.send({ type: 'restart-intent', kind: deploy.kind === 'rollback' ? 'rollback' : 'deploy', deploy }); } catch { /* ignore */ }
    setTimeout(() => process.exit(0), 200);
    return;
  }
  const isRollback = deploy.kind === 'rollback';
  const restorePointer = isRollback ? deploy.from : deploy.previous;
  let failReason = '';
  let checks = {};
  let child = null;
  try {
    console.log(`[deploy] 开始${isRollback ? '手动回滚' : '部署'} releaseId=${deploy.releaseId || '(legacy)'} pid=${oldPid}`);
    deployManager.markPhase('switching');
    stopListening();
    await new Promise((r) => setTimeout(r, 80));
    const spawnRoot = deployManager.getActiveCodeRoot();
    let res = await spawnChildAndWait({}, RESTART_BOOT_TIMEOUT_MS, spawnRoot);
    child = res.child;
    if (res.ok) {
      deployManager.markPhase('verifying');
      const expected = {
        releaseId: deploy.releaseId || null,
        commit: deploy.commit || null,
        requireLegacy: !deploy.releaseId,
      };
      const verify = await verifyRelease({
        port: res.port || PORT,
        bindHost: HOST,
        expected,
        attempts: 3,
        intervalMs: 1000,
        initialDelayMs: 300,
      });
      checks = verify.checks || {};
      if (verify.ok) {
        if (isRollback) deployManager.finishManualRollbackOk(checks, { newPid: res.pid, newReleaseId: res.releaseId || null });
        else deployManager.finishDeployOk(checks, { newPid: res.pid });
        console.log(`[deploy] ${isRollback ? '回滚' : '部署'}成功 pid=${res.pid} releaseId=${res.releaseId || '(legacy)'} healthyAttempts=${checks.healthyAttempts || 0}`);
        detachChild(res.child);
        setTimeout(() => process.exit(0), 250);
        return;
      }
      failReason = verify.error || '健康/版本校验失败';
      killChild(child);
      await new Promise((r) => setTimeout(r, 150));
    } else {
      failReason = res.reason || '新版本启动失败';
      killChild(child);
    }

    console.error(`[deploy] 新版本失败：${failReason}，恢复上一版本指针并拉起…`);
    deployManager.restoreActive(restorePointer);
    if (!isRollback) deployManager.finishDeployRolledBack(failReason, checks);
    else deployManager.finishManualRollbackFailed(failReason, checks);

    const rr = await spawnChildAndWait({}, ROLLBACK_BOOT_TIMEOUT_MS, restorePointer && restorePointer.codeRoot);
    child = rr.child;
    if (rr.ok) {
      const rv = await verifyRelease({
        port: rr.port || PORT,
        bindHost: HOST,
        expected: expectedOfPointer(restorePointer),
        attempts: 3,
        intervalMs: 700,
        initialDelayMs: 200,
        timeoutMs: 2000,
      });
      if (rv.ok) {
        deployManager.markPhase('rolled_back', { restoreChecks: rv.checks, restoredReleaseId: restorePointer && restorePointer.releaseId || null });
        deployManager.appendAudit({
          actor: deploy.actor || 'system',
          action: isRollback ? 'rollback_restored_original' : 'auto_rollback_restored',
          releaseId: restorePointer && restorePointer.releaseId || null,
          result: 'ok',
        });
        console.log(`[deploy] 已回滚并恢复服务 pid=${rr.pid} releaseId=${rr.releaseId || '(legacy)'}`);
        detachChild(rr.child);
        setTimeout(() => process.exit(0), 250);
        return;
      }
      failReason += '；回滚版本验活失败: ' + (rv.error || '');
      killChild(child);
    } else {
      failReason += '；回滚版本启动失败: ' + (rr.reason || '');
    }

    console.error('[deploy] 回滚版本也未启动成功，旧进程重新接管监听');
    if (!isRollback) deployManager.finishDeployFailed(failReason, checks);
    else deployManager.finishManualRollbackFailed(failReason + '；已恢复原版本', checks);
    restart.inProgress = false;
    listenAttempt = 0;
    startListen();
  } catch (e) {
    const msg = e && (e.message || e);
    console.error('[deploy] 部署/回滚流程异常:', msg);
    killChild(child);
    try { deployManager.restoreActive(restorePointer); } catch { /* ignore */ }
    if (!isRollback) {
      try { deployManager.finishDeployFailed(failReason || ('流程异常: ' + msg), checks); } catch { /* ignore */ }
    } else {
      try { deployManager.finishManualRollbackFailed(failReason || ('流程异常: ' + msg), checks); } catch { /* ignore */ }
    }
    restart.inProgress = false;
    if (!server.listening) { listenAttempt = 0; startListen(); }
  }
}

async function restartSelf({ reason = 'manual', savedKeys = [], deploy = null } = {}) {
  if (restart.inProgress) return;
  // 平台托管且无监管进程时禁止非部署类进程重启：旧进程 exit 会被平台回收容器，新进程无法接管，应用层整体超时。
  if (!deploy && runtimeInfo.isPlatformRestartBlocked()) {
    console.warn('[restart] 平台托管实例无监管进程，不支持进程内重启，已忽略（请通过平台重新部署）');
    return;
  }
  restart.inProgress = true;
  if (deploy && (deploy.kind === 'deploy' || deploy.kind === 'rollback')) {
    return restartDeploy(deploy);
  }
  const oldPid = process.pid;
  try {
    const pending = config.getPending() || config.preparePendingRestart({ reason, oldPid });
    const keys = (pending && Array.isArray(pending.savedKeys) && pending.savedKeys.length)
      ? pending.savedKeys
      : savedKeys;
    config.markRestartStarting({ oldPid, savedKeys: keys, reason });
    // 监管模式：提交重启意图后退出本进程，由常驻父进程重新拉起并验证配置，避免父进程退出导致容器被回收。
    if (runtimeInfo.isSupervised() && typeof process.send === 'function') {
      console.log(`[restart] 监管模式：通知父进程重启 pid=${oldPid} reason=${reason}`);
      stopListening();
      try { process.send({ type: 'restart-intent', kind: 'config', reason, savedKeys: keys, oldPid }); } catch { /* ignore */ }
      setTimeout(() => process.exit(0), 200);
      return;
    }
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
  const isOps = url.pathname === '/api/health' || url.pathname === '/api/version'
    || url.pathname === '/api/cache/stats' || url.pathname === '/api/restart/status';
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
    platformManaged: runtimeInfo.isPlatformManaged(),
    platformRestartBlocked: runtimeInfo.isPlatformRestartBlocked(),
    supervised: runtimeInfo.isSupervised(),
    getMemoryInfo,
    cacheStats,
    getState,
  };
  const deploy = createDeployRoutes(ctx);
  const ops = createOpsRoutes(ctx);
  const volM5 = createVolM5Routes(ctx);
  const market = createMarketRoutes();
  const strategy = createStrategyRoutes();
  const components = createComponentRoutes();
  const ai = createAiRoutes();
  const pages = createPagesRoutes(ctx);

  return (async () => {
    if (await deploy.handleDeploy(req, res, url) !== false) return;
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
  const info = runtimeInfo.get();
  try { deployManager.reconcileBoot(info); } catch (e) {
    console.warn('[deploy] 启动对账失败:', e && (e.message || e));
  }
  console.log(`M5+ dashboard: http://${HOST}:${PORT} pid=${process.pid} version=${info.version || '?'} release=${info.releaseId || 'legacy'}${process.env.__RESTART_FROM ? ` (restarted from ${process.env.__RESTART_FROM})` : ''}`);
  console.log(`Proxy: ${PROXY || '(none)'}`);
  if (process.env.__CONFIG_BOOT_CHECK && typeof process.send === 'function') {
    try {
      process.send({
        type: 'ready',
        pid: process.pid,
        port: PORT,
        host: HOST,
        releaseId: info.releaseId || null,
        commit: info.commit || null,
        version: info.version || null,
        legacy: !!info.legacy,
      });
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
