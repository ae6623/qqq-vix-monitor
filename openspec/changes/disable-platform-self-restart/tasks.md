# 任务清单：平台托管实例禁用进程自重启与热更新

- [x] 定位热更新卡死根因（父进程退出触发平台回收容器，loopback 验活误报成功）
- [x] `lib/deploy/runtime-info.js` 增加 `platformManaged` 读取与 `isPlatformManaged()`
- [x] `server/routes/deploy-api.js` 平台托管拒绝 deploy/rollback
- [x] `server/routes/ops-api.js` 平台托管拒绝 `/api/restart`，配置保存不自动重启
- [x] `server.js` `restartSelf()` 平台托管守卫
- [x] `scripts/deploy-live.js` 拒绝平台域名目标
- [x] `scripts/watch-live-deploy.js` 平台域名 `skip_platform`
- [x] 部署 Skill `deploy.sh` 写入 `platformManaged: true`
- [x] 语法检查、`lint-arch.js`、`test-deploy-core.js` 21/21、本地模拟平台实例接口验证
- [x] 补充 REQ / CHANGELOG 并提交推送
