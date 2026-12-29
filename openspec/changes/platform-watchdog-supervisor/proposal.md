# 平台托管 watchdog 监管与热更新重启恢复

## 变更

- 新增 `lib/deploy/supervisor.js`：平台托管实例由 `server.js` 入口充当常驻 watchdog 父进程，应用作为子进程运行；子进程退出后原地重拉，主进程不退出，避免平台回收容器。
- 监管模式下 `restartSelf` / `restartDeploy` 改为发送 `restart-intent` 并退出子进程，由父进程完成重拉、验活、回滚与部署状态落盘。
- 平台托管无监管时仍保持拒绝守卫（409 / 忽略重启）。
- `/api/version` 增加 `supervised`、`restartAllowed`；`deploy-live.js` 与 `watch-live-deploy.js` 仅在线上 `supervised=true` 时放行平台域名的热更新。
- 部署失败恢复加入节流：前 3 次 3 秒、之后标记 degraded 放慢到 30 秒，避免重启风暴。

## 验收

- 本地模拟平台实例：监管启动、`/api/restart` 重启、强杀子进程自动重拉、热更新 deploy、回滚均通过。
- 语法检查、`lint-arch.js`、`test-deploy-core.js` 21/21 通过。
- 平台重新部署后线上 `/api/version` 返回 `supervised:true, restartAllowed:true`。
