# Tasks

- [x] 新增 `lib/deploy/supervisor.js` 常驻监管进程与重拉/部署/回滚流程
- [x] `server.js` 顶部接入监管判断，监管模式下重启改为 IPC intent + 退出子进程
- [x] `runtime-info` 增加 `supervised`、`restartAllowed` 字段
- [x] 路由守卫改为 `platformRestartBlocked`（平台托管且无监管才拒绝）
- [x] `deploy-live.js` 仅对 `supervised=true` 的平台实例放行
- [x] `watch-live-deploy.js` 仅对 `supervised=true` 的平台实例参与漂移检测
- [x] 本地模拟验证：启动、配置重启、崩溃重拉、热更新 deploy、回滚
- [x] `lint-arch.js`、`test-deploy-core.js` 通过
- [x] 提交推送并平台部署上线验证
