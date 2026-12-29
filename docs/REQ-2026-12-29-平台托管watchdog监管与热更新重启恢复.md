# REQ-2026-12-29 平台托管 watchdog 监管与热更新重启恢复

## 背景

上一轮已确认：平台托管实例（`*.app.workbuddy.host`）按容器主进程生命周期管理，旧主进程退出后平台回收沙箱，`detached` 子进程无法接管端口，导致“父退子接”的热重启必然把站点打死。当时为止血，平台托管且无监管时一律拒绝热更新/重启。

用户要求对齐微信读书引擎（auto）的做法：平台主进程改为常驻看护进程（watchdog），真正应用作为子进程运行；热更新/重启时只退出子进程，由 watchdog 原地重拉，主进程不退出，容器不被回收。

## 方案

1. **监管入口复用 `server.js`**：平台启动命令仍是 `node server.js`，无需改平台配置。`server.js` 顶部在“平台托管（BUILD_INFO.platformManaged=true 或 /workspace+PORT 兜底）且非子进程（`QQQ_SUPERVISED!=1`）且未显式禁用（`QQQ_WATCHDOG_DISABLED!=1`）”时，调用 `lib/deploy/supervisor.js` 成为监管父进程，不加载业务代码、不监听端口。
2. **watchdog（`lib/deploy/supervisor.js`）**：
   - 以 `spawn(node, [activeCodeRoot/server.js], { ipc, stdio: inherit, env: { QQQ_SUPERVISED:'1', APP_DATA_DIR, APP_CONFIG_DIR, __CONFIG_BOOT_CHECK:'1' } })` 拉起应用子进程；
   - 子进程 ready/boot-failed 通过 IPC 握手，父进程负责 `verifyRelease` 验活、部署状态落盘与回滚；
   - 子进程主动退出（IPC `restart-intent`）→ 立即重拉，按 `kind` 处理 `config` / `deploy` / `rollback`；
   - 子进程异常退出（无 intent）→ 退避重拉（1s/2s/5s/10s，上限 10s）；
   - 部署失败回滚与现有 `restartDeploy` 语义一致：restoreActive 上一版本、验活、`finishDeployRolledBack` / `finishManualRollbackOk`；回滚也失败则 `recoverLoop` 持续自愈，前 3 次 3s、之后标记 degraded 放慢到 30s，避免重启风暴；
   - 收到 SIGTERM/SIGINT 时转发并退出，不重拉。
3. **子进程侧（`server.js`）**：
   - `restartSelf` / `restartDeploy` 在 `runtimeInfo.isSupervised()` 时不再自己 spawn/exit，只提交 `restart-intent` 后 `process.exit(0)`；
   - 平台托管但无监管（`isPlatformRestartBlocked()`）仍保持 409/忽略守卫；
   - `ctx.platformRestartBlocked` 替代原 `ctx.platformManaged` 作为拒绝条件。
4. **版本信息（`lib/deploy/runtime-info.js`）**：`/api/version` 增加 `supervised`、`restartAllowed`，保留 `platformManaged`。
5. **客户端放行**：
   - `scripts/deploy-live.js`：平台域名先 `preflight`，仅当线上 `supervised=true` 才放行；否则仍拒绝并提示走平台部署；
   - `scripts/watch-live-deploy.js`：平台域名先探测 `/api/version`，`supervised=true` 才参与漂移检测；`legacy=true` 在 supervised 下也按 commit 比对，不再跳过。
6. **部署状态接口（`lib/deploy/manager.js#status`）**：返回 `platformManaged`、`supervised`。

## 验收

- 本地模拟平台实例（临时 `BUILD_INFO.json` platformManaged=true）：
  - `/api/version` 返回 `supervised:true, restartAllowed:true`；
  - `POST /api/restart` 返回 200，子进程 pid 变化、父进程存活、服务恢复；
  - 强杀子进程后 watchdog 自动重拉，服务恢复；
  - `scripts/release.js` 热更新：上传、切换 release、验活成功（`phase=ok`），线上 `supervised:true`；
  - `POST /api/admin/deploy/rollback` 回滚成功（`phase=rolled_back`），服务恢复。
- 非平台本地模式 `node server.js` 行为不变。
- `node --check`、`lint-arch.js`、`test-deploy-core.js` 21/21 通过。
- 平台重新部署后线上 `/api/version` 返回 `supervised:true`，`deploy-live.js` 可用。

## 涉及文件

- `lib/deploy/supervisor.js`（新增）
- `server.js`、`lib/deploy/runtime-info.js`、`lib/deploy/manager.js`
- `server/routes/deploy-api.js`、`server/routes/ops-api.js`
- `scripts/deploy-live.js`、`scripts/watch-live-deploy.js`
- 部署 Skill `deploy.sh` 已写 `BUILD_INFO.platformManaged=true`（上一轮完成，无需再改）
