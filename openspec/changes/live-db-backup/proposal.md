# 提案：线上 SQLite 数据库备份下载能力

- change-id：`live-db-backup`
- 状态：已实现
- 日期：2026-12-22

## 为什么做

用户需要在组件化重构前/部署后把线上 `data/dashboard.db` 完整拉一份备份。现状没有数据库级导出接口：
- `/api/config/backup` 只导出配置项；
- `scripts/pull-live-data.js` 只拉各业务接口 JSON 并写回本地库，拿不到线上库里的全部表与历史；
- WAL 模式库直接拷贝会丢页，必须 checkpoint 后一致性导出；
- 线上接口公开，DB 下载必须独立令牌鉴权。

## 设计决策

1. 新增 `DB_BACKUP_TOKEN` 配置项（`lib/config.js` 的 `SCHEMA`，`secret: true`，分组「数据备份」，无需重启），既可在设置面板配置，也兼容 `.env`/环境变量。
2. 新增 `lib/db-backup.js` + `GET /api/db/backup`：
   - 鉴权：`Authorization: Bearer <token>` / `X-DB-Backup-Token` / `?token=`，SHA-256 后 `timingSafeEqual` 比较；未配置令牌返回 503；错误/缺失返回 401。
   - 导出：`db.checkpoint()` → `node:sqlite` 的 `VACUUM INTO` 生成一致性快照（旧环境回退为 checkpoint 后复制主库）→ 只读连接 `PRAGMA integrity_check` 必须为 `ok`。
   - 下载：流式返回 SQLite 二进制，`Content-Type: application/vnd.sqlite3`、`Content-Disposition` 文件名带 UTC 时间戳、`Cache-Control: no-store`，附加 SHA-256/模式/完整性响应头；响应结束清理 `data/backup-db/<时间戳>/` 临时文件。
3. 新增 `scripts/pull-live-db.js` 从线上拉取并保存到 `data/backup-live/`，校验 SQLite 文件头并输出 SHA-256；不自动覆盖本地运行库。
4. 配置面板无需新组件：`site-settings.js` 已按 `SCHEMA` 自动渲染分组与 secret 行，新增项自动出现在「数据备份」分组。

## 放弃的方案

- **直接提供 `/data/dashboard.db` 静态下载**：无鉴权泄露全库（含访问埋点 IP/UA），且 WAL 未 checkpoint 会得到不完整/空库，放弃。
- **只靠 `scripts/pull-live-data.js` 拉接口重建**：拿不到 `analytics_*`、`daily_*` 历史与原始 kv 全量，且不是“线上 DB 备份”，放弃。
- **新增 npm 包（如 better-sqlite3 / sqlite3 CLI）**：违反零依赖约束；Node 22 内置 `node:sqlite` 已支持所需 SQL，放弃。
- **用 query `sharecode` 当鉴权**：`sharecode` 是公开分享参数，不具备保密性，放弃。

## 风险与回滚

- 风险：大库导出期间阻塞事件循环/占用磁盘。缓解：`VACUUM INTO` 由 SQLite 完成，导出文件放在 `data/backup-db/` 并在响应后清理；接口沿用现有限流。
- 风险：旧版本 Node 不支持 `VACUUM INTO`。缓解：try/catch 回退到 checkpoint 后 `fs.copyFileSync`，仍保证一致性。
- 回滚：删除 `/api/db/backup` 路由、`lib/db-backup.js`、`scripts/pull-live-db.js` 与 `DB_BACKUP_TOKEN` 配置项即可；不影响任何业务算法/接口。
