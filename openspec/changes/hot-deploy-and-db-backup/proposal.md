# 接口推送式热更新部署与数据库自动备份

- 状态：已实现

## 为什么做

当前站点缺少可信的上传式部署与自动回滚：代码目录与数据目录耦合、无版本目录、无健康/版本握手验证、部署失败只能人工恢复；数据库只有手动下载，没有定时快照与部署前保护。用户提供 `we-read-auto` 的 `NODE-UPLOAD-AUTO-DEPLOY.md` 参考方案，要求在本项目落地“接口推包 → 自检 → 失败回退上一版本 + DB 自动备份”。

## 方案

### 1. 零依赖制品上传与构建

- 新增 `lib/deploy/`：`tar.js`（零依赖 ustar tar 打包/安全解析/校验）、`upload.js`（流式 multipart/raw 落盘 + sha256）、`manager.js`（版本目录、状态机、幂等门、审计）、`runtime-info.js`（启动时读取本版本 `RELEASE.json` 常驻内存）、`health.js`（本机健康/版本探活）。
- 新增 `server/routes/deploy-api.js`：
  - `POST /api/admin/artifacts`（Bearer `DEPLOY_TOKEN`，201 返回 `uploadId/sha256/size/expiresAt`；413 超限；400 sha/字段不符；401 无效令牌；503 未配置）
  - `POST /api/admin/deploy`（`uploadId/sha256/restart/force/check/actor`；202 accepted；check 预演 200；409 in-flight/busy/stale；400 校验失败）
  - `GET /api/admin/deploy/status`、`POST /api/admin/deploy/rollback`、`GET /api/version`
- 新增 `scripts/release.js` 发布脚本：打包白名单 + git 干净检查 + 上传 + 触发 + 轮询验活；退出码 0/1/2。
- 归档白名单：`RELEASE.json`、`package.json`、`server.js`、`server/**`、`lib/**`、`public/**`、`scripts/backtest-kline-analog.js`；服务端再次按白名单拒绝路径并拒绝链接/绝对路径/`..`/敏感文件。
- 上传限制：压缩包 ≤ 64MB、解压总量 ≤ 160MB、文件数 ≤ 5000、单文件 ≤ 32MB；`incoming/` 过期上传 24h 清理。

### 2. 路径解耦与进程重启握手

- 新增 `lib/app-paths.js`：`DATA_DIR = APP_DATA_DIR || <codeRoot>/data`、`CONFIG_DIR = APP_CONFIG_DIR || <codeRoot>`；更新 `server.js` / `lib/{db,config,seed,m5-state,vol-data,etf-pack-feed}.js` 全部引用，使版本目录只存放代码，`data/` 与 `.env` 始终指向共享根目录。
- `server.js` 重启握手升级：
  - 子进程从 `data/deploy/state/active.json` 的 `codeRoot` 启动，注入 `APP_DATA_DIR` / `APP_CONFIG_DIR`；
  - `ready` IPC 携带进程内存 `releaseId/commit`；
  - 部署重启额外执行 `/api/health` 连续 3 次（间隔约 1.2s）与 `/api/version` 握手；成功写 `phase=ok`；失败还原指针并拉起上一版本，写 `phase=rolled_back`；上一版本也失败时旧进程重新接管监听并写 `failed`；
  - 新版本启动时加载本目录 `RELEASE.json`，`GET /api/version` 只读内存常量。
- 旧版本（仓库根目录运行）作为 legacy 版本保留在 `active.json`，首次部署前 `previous` 指向 legacy，可回退。

### 3. 数据库自动备份

- `lib/db-backup.js`：
  - `createSnapshot(reason)`：写 `data/backup-db/snapshots/dashboard-<UTC>.db` + `.json` 元数据（size/sha256/integrity/mode/reason），完整性校验失败删除并报错；
  - `listSnapshots()` / `resolveSnapshot(name)`；保留策略：自动快照同一 UTC 日最多 1 份、最多保留 7 份且 14 天前的旧自动快照清理；手动/部署前快照保留 30 天（各自最新一份保护）；总保留上限 24 份，超出淘汰最旧；
  - 部署前自动调用 `createSnapshot('pre-deploy:' + releaseId)`，失败则拒绝部署；
  - 旧 `exportBackup()` 下载接口保持兼容。
- `server/routes/ops-api.js`：新增 `GET /api/db/backups`、`GET /api/db/backups/<name>`、`POST /api/db/backups`（令牌 `DB_BACKUP_TOKEN`，令牌校验复用 `dbBackup.auth`，下载文件名按白名单正则校验）。
- `server/scheduler.js`：每 5 分钟检查一次，若当前北京时间 ≥ 23:50 且当日尚无自动快照则生成一次；启动后不强制补跑（避免频繁重启重复备份）。
- 新增配置 `DEPLOY_TOKEN`（`secret: true, noDb: true`，分组 `数据备份`）；`.env.example` 补占位。

## 放弃的方案

- **放弃 CDN/公网下载包**（we-read-auto 的拉取模式）：用户明确不用 CDN；且目标实例不应依赖公网可达与缓存一致性；改为带令牌的本机上传接口，包只从已提交 commit 构建。
- **放弃直接逐文件推送 HTML/JS 覆盖原目录**：无法保证一组文件原子一致，覆盖中进程异常会留下半套代码；改为不可变 `tar.gz` 制品 + 版本目录 + 原子指针切换。
- **放弃 git pull 自更新**：目标机不一定有 git 凭据/外网，且无法校验本次具体制品；上传接口可审计、可做 sha256/路径安全校验。
- **放弃 npm ci / 依赖安装**：本仓库零第三方依赖、无构建步骤，无需 `node_modules`；归档仅含运行时代码与 `scripts/backtest-kline-analog.js`。
- **放弃在业务进程内 `setTimeout` 重装/重启自己**：重启后原进程退出会导致轮询与回滚逻辑丢失；沿用并扩展现有父子 IPC 监督（旧进程先关监听、新进程 ready + 健康握手后才退出，失败由旧进程拉起上一版），同时保留 manual rollback 接口。
- **放弃原地备份覆盖式部署**：版本目录切换可保证失败回退一致且不污染原代码根；只升级为共享数据目录 + `active.json` 指针。
- **放弃 tar 外部命令依赖**：Windows/Linux 的 `tar` 行为与路径安全难统一，零依赖实现 ustar 打包/解析，打包与解包同源。
- **放弃自动从外部发布源拉取更新（version-check 自动对齐）**：当前为单实例，用户只需推送式部署；不做公网/远端 URL 拉取，避免 SSRF 与误升级。
- **放弃数据库自动恢复/双写**：本轮只做自动备份、下载与部署前快照；破坏性自动恢复需人工确认，不自动覆盖线上库。

## 风险与回滚

- 部署期间端口会短暂中断（新进程 ready + 3 次健康检查约 2.4s，总中断数秒）；旧进程在新进程验活期间保持监督。
- 版本目录与共享 `data/` 分离后，原仓库根目录仍可独立 `node server.js`（legacy 模式）；切换回 legacy 通过 `rollback` 或删除 `active.json` 均可。
- 部署前会生成 DB 快照（约 20MB 级）；磁盘需预留至少 2 个版本 + 备份空间；备份文件在 `data/` 下已被 `.gitignore` 覆盖。
- 上传接口依赖 `DEPLOY_TOKEN`；未配置时关闭（503），令牌只存 `.env`/环境变量且 `noDb: true`，不入 SQLite 与配置备份。建议经 HTTPS 网关访问，并在网关层限制 `/api/admin/`。
- `data/` 中可能包含备份的 SQLite（含配置表非 `noDb` 项），下载接口必须带 `DB_BACKUP_TOKEN`；不新增公开下载路由。
- 回滚：移除 `server/routes/deploy-api.js` 与 `lib/deploy/*`、恢复 `server.js` 默认 ROOT 监听、保留 `lib/app-paths.js` 向后兼容默认路径即可回到旧单目录运行；数据库备份文件为追加式，可直接保留或清理。

## 验收

- 单测：`scripts/test-deploy-core.js`（tar 打包/解析/路径穿越/链接拒绝/白名单；uploadId/sha；状态机/幂等/回滚状态文件；DB 快照完整性与保留）；
- 接口：`/api/version` 返回内存版本；`POST /api/admin/artifacts` 与 `/api/admin/deploy` 鉴权/校验/`check`/幂等/busy；真实上传并部署同一代码新 release，验证 `phase=ok`、`/api/health` 200、`/api/version` 的 releaseId/commit 与归档一致；
- 失败回滚：上传含故意启动失败入口或损坏包导致新进程失败，确认自动切回上一版本并恢复 `phase=rolled_back` + `/api/version` 旧版本；
- DB 备份：手动/自动/部署前快照生成、`PRAGMA integrity_check=ok`、列表与下载鉴权；
- 架构门禁 `node scripts/lint-arch.js` 通过；`/api/health`、首页及关键接口冒烟 200；桌面/手机页面无 console error、无横向溢出。
