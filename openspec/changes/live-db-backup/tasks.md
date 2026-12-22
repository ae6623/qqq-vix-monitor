# 任务：线上 SQLite 数据库备份下载能力

## 阶段 1：文档与配置

- [x] 新增 `docs/REQ-2026-12-22-线上DB备份下载.md`
- [x] 新增 `openspec/changes/live-db-backup/{proposal,tasks}.md`
- [x] `lib/config.js` 增加 `DB_BACKUP_TOKEN`（secret，分组「数据备份」）
- [x] `.env.example` 增加 `DB_BACKUP_TOKEN=` 占位说明
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 登记备份接口与安全口径

## 阶段 2：实现

- [x] 新增 `lib/db-backup.js`：令牌校验（timingSafeEqual）、checkpoint、`VACUUM INTO`/回退复制、integrity_check、临时文件清理
- [x] `server.js` 新增 `GET /api/db/backup` 路由（未配置 503 / 令牌错误 401 / 成功流式下载）
- [x] 新增 `scripts/pull-live-db.js` 拉取脚本（支持 `--base/--token/--out`，校验 SQLite 文件头并输出 SHA-256）
- [x] 设置面板自动展示「数据备份」分组（无需改组件，验证即可）

## 阶段 3：验证与文档

- [x] 本地启动 `node server.js`，验证无令牌 401、错误令牌 401、正确令牌 200 且下载文件为合法 SQLite
- [x] 用 `node:sqlite` 打开下载文件，统计 `kv/daily_closes/analytics_*` 表行数并确认 `PRAGMA integrity_check = ok`
- [x] 验证 `/api/health`、`/api/etf` 等原有接口不受影响
- [x] 更新 `AGENTS.md` / `README.md` 2026-12-22 更新说明行
- [x] 更新 REQ 验收结果、proposal 状态改为已实现、tasks 全勾选
- [x] 语义化提交并 push
