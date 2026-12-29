# 变更：平台托管实例禁用进程自重启与热更新

## 背景

线上热更新/自愈触发 `restartDeploy` 时，旧主进程 `process.exit(0)` 会被平台判定应用结束并回收沙箱，detached 子进程无法接管端口，表现为平台 `/healthz` 200、应用层全部超时且不自动恢复。`verifyRelease` 只探测容器内 loopback，无法发现平台回收，误报成功。

## 目标

- 平台托管实例上禁止一切“父退子接”的进程替换式重启与热更新。
- 保留本地开发环境热更新能力。
- 对误触发的请求返回明确 409/拒绝提示，而不是静默打死站点。

## 变更点

- `lib/deploy/runtime-info.js`：读取 `BUILD_INFO.platformManaged`，导出 `isPlatformManaged()`。
- `server/routes/deploy-api.js`：平台托管拒绝 `/api/admin/deploy`、`/api/admin/deploy/rollback`（409）。
- `server/routes/ops-api.js`：平台托管拒绝 `/api/restart`（409）；配置保存需要重启时不自动重启，返回 `restartSkipped/restartNote`。
- `server.js`：`restartSelf()` 增加平台托管守卫。
- `scripts/deploy-live.js`：拒绝 `*.app.workbuddy.host` 目标。
- `scripts/watch-live-deploy.js`：平台域名直接 `skip_platform`。
- 部署 Skill `deploy.sh`：写入 `platformManaged: true`。

## 非目标

- 不改造为同进程模块热替换（风险高，平台发布走平台重新部署即可）。
- 不恢复平台沙箱内热更新能力。
