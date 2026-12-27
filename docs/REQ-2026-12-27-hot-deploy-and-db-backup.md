# 需求记录：接口推送式热更新部署与自动回滚 + 数据库自动备份

- 日期：2026-12-27
- 状态：已实现

## 一、用户原始诉求

> 现在网站经常无法部署，所以我们要想一个办法，支持热更新部署的，并且对db等系统备份，要能备份，你看我们的we-read-auto，就是可以通过cdn进行拉取重新部署然后重启，我们不用cdn，直接接口推对应的html和js然后让它自己重启（挂了就去走正常的上次的包），是不是也可以

> 你可以看看we-read-auto怎么做的，挺好的，几个月没有部署了，一直都是自动更新备份部署一条龙

> 他给你了一份参考文档，你看看怎么落地 H:\codes\we-read\we-read-auto\docs\NODE-UPLOAD-AUTO-DEPLOY.md

## 二、问题根因

1. 当前站点只能通过人工拉代码/重启平台部署，部署过程无版本目录、无上传校验、无自动回滚；部署失败后只能回到上次代码包或等平台重拉。`server.js` 仅内置了配置保存/手动重启的父子 IPC 握手，没有代码版本切换与健康校验。
2. 数据库只有手动下载接口（`GET /api/db/backup`）与临时导出，无定时快照、无保留策略、无部署前自动备份，也没有备份列表/下载入口。
3. 代码路径与数据路径耦合（`lib/db.js` 等使用 `__dirname/../data`），无法从独立版本目录运行新代码并复用原 `data/` 与 `.env`。
4. 运行中进程没有对外暴露内存版本信息（`/api/version`），无法验证“新进程实际在跑本次上传的包”，存在切目录但旧进程未退出的误判风险。

## 三、解决方案

按参考文档 `NODE-UPLOAD-AUTO-DEPLOY.md` 落地，适配本仓库零第三方依赖、零构建、Node 22+ CommonJS 架构：

1. **路径解耦**：新增 `lib/app-paths.js`，统一解析 `APP_DATA_DIR` / `APP_CONFIG_DIR`；`server.js`、`lib/db.js`、`lib/config.js`、`lib/seed.js`、`lib/m5-state.js`、`lib/vol-data.js`、`lib/etf-pack-feed.js` 改用共享目录，版本目录可独立于原 `data/` 与 `.env`。
2. **上传制品**：
   - `POST /api/admin/artifacts`：Bearer `DEPLOY_TOKEN` 鉴权；零依赖流式接收 multipart/form-data（同时兼容原始二进制带 `X-Release-Id`/`X-Checksum-Sha256`）；落盘 `data/deploy/incoming/<uploadId>.part` 并同步计算 sha256；校验通过后原子改名为 `<uploadId>.tgz` 并写 meta；限制体积/清理 `.part`；返回 `uploadId/sha256/size/expiresAt`。
   - 归档为 `tar.gz`，白名单仅允许 `RELEASE.json`、`package.json`、`server.js`、`server/`、`lib/`、`public/`、`scripts/backtest-kline-analog.js`；拒绝绝对路径、`..`、软硬链接、设备文件以及 `data/`、`.env*`、`.git/`、`node_modules/`、密钥文件；限制文件数/单文件/解压总量。
   - 打包发布脚本 `scripts/release.js`：校验 `git status` 干净且不落后 `origin/main` → 生成 `RELEASE.json` 与 `<releaseId>.tar.gz` → 上传 → 触发部署 → 轮询 `phase=ok` + `/api/health` + `/api/version` 版本握手；支持 `--check` 预演、`--force` 应急；`--url` 可直接传页面/带 `sharecode` 的 URL（自动取 origin 并在所有接口请求附带 `sharecode` 适配分享网关），亦支持 `--sharecode` / `DEPLOY_SHARECODE`。
3. **版本化部署与自动回滚**：
   - 归档解包至 `data/deploy/releases/<releaseId>/`（先临时目录再原子改名）；`data/deploy/state/active.json` 指向当前版本，`previous.json` 保存上一版本；`last.json`/`audit.log` 记录状态与审计。
   - `POST /api/admin/deploy` 依次执行：并发门（409）→ 归档校验（400）→ 幂等门（`same_artifact`/`same_commit`/`in_flight`/`stale_artifact`）→ busy 门（409）→ `check` 预演（不落盘不切换）→ 部署前 DB 快照 → 切 `active.json` → 触发父子进程重启握手。
   - 重启沿用 `server.js` 父子 IPC 监督：旧进程关闭监听 → 从 `active.json` 指向的版本目录 spawn 新 `server.js` → 等待 `ready`（带内存 `releaseId/commit`）→ 连续健康探活 + `/api/version` 核对 → 成功写 `phase=ok` 并退出；失败 kill 新进程、还原 `active.json` 到上一版本、拉起上一版本并验活写 `phase=rolled_back`；若旧版本也起不来则旧进程重新监听并写 `failed`。
   - 新版本启动时由 `lib/deploy/runtime-info.js` 读取自身目录 `RELEASE.json` 并常驻内存，`GET /api/version` 返回该内存值，避免误读已切换的磁盘指针。
   - `POST /api/admin/deploy/rollback` 支持手动切回上一版本或指定历史版本；`GET /api/admin/deploy/status` 返回 `phase/error/engine_commit/releaseId/checks/last`。
4. **数据库自动备份**：
   - `lib/db-backup.js` 增加持久快照：`db.checkpoint()` + `VACUUM INTO`（失败回退复制）+ `PRAGMA integrity_check=ok` + sha256；写入 `data/backup-db/snapshots/dashboard-<UTC>.db` 及同名 `.json` 元数据（每份快照唯一命名，避免同秒冲突）；保留策略为自动快照同 UTC 日最多 1 份、最多 7 份 / 14 天；手动与部署前快照保留 30 天；总上限 24 份，超出淘汰最旧。
   - `server/scheduler.js` 每 5 分钟检查一次北京时间，≥ 23:50 且当日尚无自动快照时生成 1 份 `scheduled` 快照；每次部署受理前自动生成 `pre-deploy:<releaseId>` 快照，失败则拒绝部署；新增 `GET /api/db/backups`（列表）、`GET /api/db/backups/<name>`（下载，令牌同 `DB_BACKUP_TOKEN`，校验文件名白名单）、`POST /api/db/backups`（立即快照）。
   - `DEPLOY_TOKEN` 登记为 `noDb: true` 本机敏感配置（分组「数据备份」），仅 `.env`/环境变量，不入库、不进配置备份；`.env.example` 补充占位。
5. **实现细节与长期约束**已沉淀至 `openspec/specs/deploy-backup/spec.md`（白名单/限制、状态机与幂等码、父子进程握手、快照命名与保留策略、安全边界）。

## 四、验收结果

- **离线单测**：`node scripts/test-deploy-core.js` 21/21 通过（tar 正常打包/路径穿越拒绝/符号链接拒绝/根 `data/` 与敏感文件拒绝/`lib/data` 允许、raw 与分片 multipart 上传及 sha 不匹配拒绝、cleanupIncoming、check 预演、202 受理与版本目录/active/部署前快照、in-flight duplicate/running、`same_artifact` 幂等、busy、手工回滚、失败 `restoreActive(previous)` 状态、status 汇总）；`node scripts/test-db-backup.js` 5/5 通过（快照 integrity/sha256/元数据、resolveSnapshot 路径安全、同日自动去重、7 份/14 天/30 天保留、总上限 24）；`node scripts/test-cache-init.js` 14/14 通过。
- **架构门禁**：`node scripts/lint-arch.js` → `pages=11 themed=5 js=76 css=51`，`escDefs=1/1 important=487/487 hardcodedHex=2073/2073`，OK（零增量债务）。
- **实机隔离冒烟**（`APP_DATA_DIR/APP_CONFIG_DIR` 指向临时目录，端口 18787，`DEPLOY_TOKEN=test-token-123`）：
  - 初始 `GET /api/health` 200，`GET /api/version` 200 `{legacy:true, releaseId:null}`；无令牌 `POST /api/admin/deploy` 401、`GET /api/db/backups` 401；`GET /api/db/backups` 带令牌 200 空列表。
  - `check` 预检：287 个文件、解压总量 8,419,010 B、归档 3,767,739 B，返回文件清单且不落盘版本目录。
  - 真实部署（`node scripts/release.js --url http://127.0.0.1:18787 --token ... --skip-git-check`）：releaseId=`20261227-074815-82fc8bf-8d5f943e`，`phase=ok`、`ok:true`、`healthyAttempts:3`、`healthCodes:[200,200,200]`、`versionMatch:true`、`newPid:39596`；`/api/version` 返回该 releaseId 与 commit `82fc8bf0076fdb936c9c34b4e53da5619269546f` 且 `codeRoot` 指向 `data/deploy/releases/<releaseId>`；首页 `/` 200；部署前自动快照 `dashboard-20261227T074816.db` 已生成。
  - 幂等：同一 uploadId+sha256 再次部署 → HTTP 200 `{skipped:true, reason:"same_artifact"}`。
  - 失败自动回滚：首次测试归档因白名单误排除 `lib/data/` 导致新进程 `Cannot find module './data/market-hub'` exit code=1，旧进程返回 `phase=rolled_back, ok:false, error:"新进程启动失败并退出（code=1）"`，自动恢复 legacy 指针并重新拉起服务，回滚后 `/api/health` 200（pid=33872）；随后修复白名单（仅拒绝根 `data/`，允许 `lib/data/**`）并新增单测回归断言。
  - 手工回滚：legacy 目标（`targetReleaseId:null`）与 release 间回滚（B `20261227-074847-82fc8bf-a8fd7b73` → A `20261227-074843-82fc8bf-8617c12a`）均 `phase=rolled_back, ok:true`，`checks.healthyAttempts:3`、`versionMatch:true`，`/api/version.releaseId` 与目标一致。
  - DB 备份：`POST /api/db/backups` 201 生成 `dashboard-20261227T074826.db`，大小 5,517,312 B、`integrity:"ok"`、sha256 `0e9d4969...eb4db`；`GET /api/db/backups` 返回手动 + 部署前 2 份；`GET /api/db/backups/<name>` 200，`Content-Length: 5517312`、`X-DB-Backup-Integrity: ok`、`X-DB-Backup-Sha256` 与元数据一致；无令牌 401。
  - 敏感配置：`GET /api/config` 中 `DEPLOY_TOKEN` 为 `secret:true, noDb:true, storage:"仅 .env / 环境变量（不入库）"`、值脱敏；`GET /api/config/backup` 不含该 key/明文（`false/false`）。
  - 清理：测试后已停止临时服务并删除 `tmp/hot-deploy-live`，18787 端口已释放；未改动仓库 `data/`、未运行 `scripts/verify-ui.js`（本次无前端页面改动）。
