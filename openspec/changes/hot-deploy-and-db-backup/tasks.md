# Tasks: 接口推送式热更新部署与数据库自动备份

## 阶段 1：路径解耦与版本元信息
- [x] 新增 `lib/app-paths.js`（APP_DATA_DIR / APP_CONFIG_DIR 解析）
- [x] 改造 `server.js`、`lib/{db,config,seed,m5-state,vol-data,etf-pack-feed}.js` 使用共享目录
- [x] 新增 `lib/deploy/runtime-info.js` 与 `GET /api/version`

## 阶段 2：零依赖 tar 与上传
- [x] 新增 `lib/deploy/tar.js`（ustar 打包/解析/白名单/路径安全/大小限制）
- [x] 新增 `lib/deploy/upload.js`（流式 multipart/raw 落盘 + sha256 + 元数据）
- [x] `POST /api/admin/artifacts` 路由与 `DEPLOY_TOKEN` 配置（noDb）
- [x] 新增 `scripts/release.js` 发布脚本（git 门禁/打包/上传/部署/验活）

## 阶段 3：版本部署、健康握手与回滚
- [x] 新增 `lib/deploy/manager.js`（目录布局、状态文件、幂等门、审计、清理）
- [x] 改造 `server.js` 重启握手（active 指针、ready 携带版本、health/version 验活、失败回滚）
- [x] 新增 `POST /api/admin/deploy`、`GET /api/admin/deploy/status`、`POST /api/admin/deploy/rollback`
- [x] 部署前自动 DB 快照接入

## 阶段 4：数据库备份
- [x] `lib/db-backup.js` 增加持久快照、列表、保留清理
- [x] `server/routes/ops-api.js` 增加 `/api/db/backups` 列表/下载/触发
- [x] `server/scheduler.js` 每日 23:50 自动快照

## 阶段 5：测试与验收
- [x] 新增 `scripts/test-deploy-core.js` 并跑通
- [x] 新增 `scripts/test-db-backup.js` 并跑通
- [x] 起服务实测上传/部署/回滚/版本握手/DB 备份
- [x] `node scripts/lint-arch.js` 通过
- [x] 更新 README/AGENTS 更新说明与 openspec specs/REQ 验收结果
