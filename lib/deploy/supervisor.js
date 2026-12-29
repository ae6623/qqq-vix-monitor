'use strict';

/* 平台托管实例的监管进程（watchdog）：
 * 平台按容器主进程生命周期管理实例，主进程一退出容器即被回收，所以不能再用
 * “旧进程退出、detached 子进程接管端口”的热重启。本模块让平台主进程（node server.js）
 * 在平台托管形态下不监听端口、只常驻监管，把真正的应用作为子进程拉起；重启/热更新时
 * 子进程退出、监管进程原地重拉（可切换 release 目录），主进程始终存活，容器不被回收。
 *
 * 仅在平台托管且未被标记为子进程时启用；本地开发 `node server.js` 行为不变。 */

const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const BOOT_TIMEOUT_MS = 20000;
const ROLLBACK_TIMEOUT_MS = 15000;
const CRASH_BACKOFF_MS = [1000, 2000, 5000, 10000];
const RECOVER_INTERVAL_MS = 3000;

function log(...a) { console.log('[watchdog]', ...a); }
function warn(...a) { console.warn('[watchdog]', ...a); }

function isSupervisedChild() {
  return process.env.QQQ_SUPERVISED === '1';
}

function shouldSupervise() {
  if (isSupervisedChild()) return false;
  if (process.env.QQQ_WATCHDOG_DISABLED === '1') return false;
  try {
    const runtimeInfo = require('./runtime-info');
    return runtimeInfo.isPlatformManaged();
  } catch {
    return false;
  }
}

function expectedOfPointer(pointer) {
  const p = pointer || {};
  return {
    releaseId: p.releaseId || null,
    commit: p.commit || null,
    requireLegacy: !p.releaseId,
  };
}

function maybeSupervise() {
  if (!shouldSupervise()) return false;
  run();
  return true;
}

function run() {
  const appPaths = require('../app-paths');
  const deployManager = require('./manager');
  const { verifyRelease } = require('./health');
  let config = null;
  try { config = require('../config'); } catch { /* ignore */ }

  const DATA_DIR = appPaths.DATA_DIR;
  const CONFIG_DIR = appPaths.CONFIG_DIR;
  const defaultPort = () => Number(process.env.PORT || 8787);

  let child = null;
  let stopping = false;
  let flowActive = false;
  let pendingIntent = null;
  let crashCount = 0;

  function spawnChild(root, envExtra) {
    const entry = path.join(root, 'server.js');
    if (!fs.existsSync(entry)) return { error: '入口文件不存在: ' + entry, child: null };
    const env = {
      ...process.env,
      APP_DATA_DIR: DATA_DIR,
      APP_CONFIG_DIR: CONFIG_DIR,
      QQQ_SUPERVISED: '1',
      QQQ_SUPERVISOR_PID: String(process.pid),
      __CONFIG_BOOT_CHECK: '1',
      ...envExtra,
    };
    delete env.QQQ_WATCHDOG_DISABLED;
    try {
      const c = spawn(process.execPath, [entry], {
        cwd: root,
        env,
        stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
        windowsHide: true,
      });
      return { child: c };
    } catch (e) {
      return { error: '拉起子进程异常: ' + (e && (e.message || e)), child: null };
    }
  }

  function waitReady(c, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (r) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(r);
      };
      const timer = setTimeout(() => {
        try { c.kill(); } catch { /* ignore */ }
        finish({ ok: false, reason: `子进程 ${Math.round(timeoutMs / 1000)} 秒内未就绪` });
      }, timeoutMs);
      c.on('message', (msg) => {
        if (msg && msg.type === 'ready') {
          finish({
            ok: true,
            pid: msg.pid || c.pid,
            port: msg.port,
            host: msg.host,
            releaseId: msg.releaseId || null,
            commit: msg.commit || null,
            version: msg.version || null,
            legacy: !!msg.legacy,
          });
        } else if (msg && msg.type === 'boot-failed') {
          try { c.kill(); } catch { /* ignore */ }
          finish({ ok: false, reason: msg.error || '子进程启动失败' });
        }
      });
      c.once('error', (e) => finish({ ok: false, reason: '子进程错误: ' + (e && (e.message || e)) }));
      c.once('exit', (code, signal) => {
        if (!settled) finish({ ok: false, reason: `子进程启动失败并退出（code=${code}${signal ? ', signal=' + signal : ''}）` });
      });
    });
  }

  function launch(root, envExtra, timeoutMs = BOOT_TIMEOUT_MS) {
    pendingIntent = null;
    const sp = spawnChild(root, envExtra || {});
    if (!sp.child) return Promise.resolve({ ok: false, reason: sp.error || '启动失败', child: null });
    const c = sp.child;
    child = c;
    c.on('message', (msg) => {
      if (msg && msg.type === 'restart-intent') pendingIntent = msg;
    });
    c.on('exit', (code, signal) => onChildExit(c, code, signal));
    return waitReady(c, timeoutMs).then((r) => ({ ...r, child: c }));
  }

  function killCurrent() {
    try { if (child) child.kill(); } catch { /* ignore */ }
  }

  function onChildExit(c, code, signal) {
    if (c !== child) return;
    child = null;
    if (stopping) { process.exit(0); return; }
    if (flowActive) return; // 当前流程自己会拉起下一个子进程
    const intent = pendingIntent;
    pendingIntent = null;
    if (intent) {
      crashCount = 0;
      runFlow(() => handleIntent(intent));
      return;
    }
    crashCount += 1;
    const delay = CRASH_BACKOFF_MS[Math.min(crashCount - 1, CRASH_BACKOFF_MS.length - 1)];
    warn(`子进程异常退出（code=${code}${signal ? ', signal=' + signal : ''}），${delay}ms 后重拉（第 ${crashCount} 次）`);
    setTimeout(() => {
      if (stopping) return;
      runFlow(async () => {
        const r = await launch(deployManager.getActiveCodeRoot(), { __RESTART_AT: new Date().toISOString() });
        if (r.ok) {
          crashCount = 0;
          log(`重拉成功 pid=${r.pid} port=${r.port || '--'}`);
        } else {
          warn('重拉失败：' + r.reason + '，进入持续恢复');
          await recoverLoop();
        }
      });
    }, delay);
  }

  function runFlow(fn) {
    if (flowActive) return;
    flowActive = true;
    Promise.resolve()
      .then(fn)
      .catch((e) => warn('重启流程异常:', e && (e.message || e)))
      .finally(() => { flowActive = false; });
  }

  async function recoverLoop() {
    let attempts = 0;
    for (;;) {
      if (stopping) return;
      attempts += 1;
      const r = await launch(deployManager.getActiveCodeRoot(), { __RESTART_AT: new Date().toISOString() });
      if (r.ok) {
        crashCount = 0;
        log(`服务已恢复 pid=${r.pid} port=${r.port || '--'}`);
        return;
      }
      // 防重启风暴：前 3 次 3 秒重试，连续失败后标记 degraded 并放慢到 30 秒，仍持续自愈不放弃。
      const delay = attempts <= 3 ? RECOVER_INTERVAL_MS : 30000;
      if (attempts === 3) warn('连续 3 次启动失败，标记 degraded，放慢重试间隔至 30 秒');
      warn(`恢复启动失败（第 ${attempts} 次）：${r.reason}，${delay / 1000} 秒后重试`);
      await new Promise((res) => setTimeout(res, delay));
    }
  }

  async function handleConfigRestart(intent) {
    const root = deployManager.getActiveCodeRoot();
    log(`配置重启：reason=${intent.reason || 'manual'}`);
    let res = await launch(root, { __RESTART_AT: new Date().toISOString() });
    if (res.ok) {
      try { if (config) config.commitBootSuccess(res.pid); } catch { /* ignore */ }
      log(`配置重启成功 pid=${res.pid}`);
      return;
    }
    const failReason = res.reason || '新配置启动失败';
    warn('新配置启动失败：' + failReason + '，回滚上次成功配置');
    try { if (config) config.rollbackPending(failReason); } catch { /* ignore */ }
    res = await launch(root, { __CONFIG_ROLLBACK: '1', __RESTART_AT: new Date().toISOString() }, ROLLBACK_TIMEOUT_MS);
    if (res.ok) {
      try { if (config) config.rollbackBooted(res.pid, failReason); } catch { /* ignore */ }
      log(`配置回滚成功 pid=${res.pid}`);
      return;
    }
    warn('配置回滚也未能启动：' + res.reason + '，进入持续恢复');
    try { if (config) config.rollbackBooted(process.pid, res.reason || failReason); } catch { /* ignore */ }
    await recoverLoop();
  }

  async function handleDeployIntent(intent) {
    const deploy = intent.deploy || {};
    const isRollback = deploy.kind === 'rollback' || intent.kind === 'rollback';
    const restorePointer = isRollback ? deploy.from : deploy.previous;
    const root = deployManager.getActiveCodeRoot();
    log(`开始${isRollback ? '回滚' : '部署'} releaseId=${deploy.releaseId || '(legacy)'} root=${root}`);
    try { deployManager.markPhase('switching'); } catch { /* ignore */ }
    let res = await launch(root, { __RESTART_AT: new Date().toISOString() });
    let checks = {};
    let failReason = '';
    if (res.ok) {
      try { deployManager.markPhase('verifying'); } catch { /* ignore */ }
      const expected = {
        releaseId: deploy.releaseId || null,
        commit: deploy.commit || null,
        requireLegacy: !deploy.releaseId,
      };
      const verify = await verifyRelease({
        port: res.port || defaultPort(),
        bindHost: res.host || process.env.HOST || '127.0.0.1',
        expected,
        attempts: 3,
        intervalMs: 1000,
        initialDelayMs: 300,
      });
      checks = verify.checks || {};
      if (verify.ok) {
        try {
          if (isRollback) deployManager.finishManualRollbackOk(checks, { newPid: res.pid, newReleaseId: res.releaseId || null });
          else deployManager.finishDeployOk(checks, { newPid: res.pid });
        } catch { /* ignore */ }
        log(`${isRollback ? '回滚' : '部署'}成功 pid=${res.pid} releaseId=${res.releaseId || '(legacy)'}`);
        return;
      }
      failReason = verify.error || '健康/版本校验失败';
      warn('新版本校验失败：' + failReason + '，准备回滚');
      killCurrent();
      await new Promise((r) => setTimeout(r, 150));
    } else {
      failReason = res.reason || '新版本启动失败';
      warn('新版本启动失败：' + failReason + '，准备回滚');
      killCurrent();
    }
    await rollbackDeploy(restorePointer, isRollback, deploy, failReason, checks);
  }

  async function rollbackDeploy(restorePointer, isRollback, deploy, failReason, checks) {
    try { deployManager.restoreActive(restorePointer); } catch { /* ignore */ }
    const rr = await launch(deployManager.getActiveCodeRoot(), { __RESTART_AT: new Date().toISOString() }, ROLLBACK_TIMEOUT_MS);
    if (rr.ok) {
      const rv = await verifyRelease({
        port: rr.port || defaultPort(),
        bindHost: rr.host || process.env.HOST || '127.0.0.1',
        expected: expectedOfPointer(restorePointer),
        attempts: 3,
        intervalMs: 700,
        initialDelayMs: 200,
        timeoutMs: 2000,
      });
      if (rv.ok) {
        try {
          deployManager.markPhase('rolled_back', { restoreChecks: rv.checks, restoredReleaseId: restorePointer && restorePointer.releaseId || null });
          deployManager.appendAudit({
            actor: deploy.actor || 'system',
            action: isRollback ? 'rollback_restored_original' : 'auto_rollback_restored',
            releaseId: restorePointer && restorePointer.releaseId || null,
            result: 'ok',
          });
        } catch { /* ignore */ }
        log(`已回滚并恢复服务 pid=${rr.pid} releaseId=${rr.releaseId || '(legacy)'}`);
        return;
      }
      failReason += '；回滚版本验活失败: ' + (rv.error || '');
      killCurrent();
    } else {
      failReason += '；回滚版本启动失败: ' + (rr.reason || '');
    }
    warn('回滚版本也未启动成功：' + failReason);
    try {
      if (!isRollback) deployManager.finishDeployFailed(failReason, checks);
      else deployManager.finishManualRollbackFailed(failReason + '；已恢复原版本', checks);
    } catch { /* ignore */ }
    await recoverLoop();
  }

  function handleIntent(intent) {
    if (!intent || typeof intent !== 'object') return recoverLoop();
    if (intent.kind === 'config') return handleConfigRestart(intent);
    if (intent.kind === 'deploy' || intent.kind === 'rollback') return handleDeployIntent(intent);
    return recoverLoop();
  }

  function shutdown(sig) {
    if (stopping) return;
    stopping = true;
    log(`收到 ${sig}，停止监管并关闭子进程`);
    try { if (child) child.kill('SIGTERM'); } catch { /* ignore */ }
    setTimeout(() => {
      try { if (child) child.kill('SIGKILL'); } catch { /* ignore */ }
      process.exit(0);
    }, 1500).unref();
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  log(`平台托管监管启动 pid=${process.pid} root=${deployManager.getActiveCodeRoot()}`);
  runFlow(async () => {
    const r = await launch(deployManager.getActiveCodeRoot(), {});
    if (r.ok) {
      crashCount = 0;
      try { if (config) config.commitBootSuccess(r.pid); } catch { /* ignore */ }
      log(`应用子进程已就绪 pid=${r.pid} port=${r.port || '--'} releaseId=${r.releaseId || '(legacy)'}`);
    } else {
      warn('应用子进程首次启动失败：' + r.reason + '，进入持续恢复');
      await recoverLoop();
    }
  });
}

module.exports = { maybeSupervise, shouldSupervise, isSupervisedChild };
