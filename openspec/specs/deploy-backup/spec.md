# 部署与备份规范

## 目的

定义接口推送式热更新部署（上传制品 → 不可变版本目录 → 原子指针切换 → 父子进程重启握手 → 失败自动回滚）与数据库持久快照备份的单一事实来源，禁止在业务模块重复实现路径解析、打包解析校验、备份命名或保留策略。

## 1. 共享目录契约（`lib/app-paths.js`）

| 变量 | 解析规则 | 用途 |
|---|---|---|
| `CODE_ROOT` | `lib/app-paths.js` 所在仓库/版本目录根 | 当前运行的代码目录（含 `server.js`、`public/`、`package.json`） |
| `DATA_DIR` | `APP_DATA_DIR`（若设置且非空）否则 `<CODE_ROOT>/data` | SQLite、kv、缓存、`deploy/`、`backup-db/`、`config-history/` 等全部运行数据 |
| `CONFIG_DIR` | `APP_CONFIG_DIR`（若设置且非空）否则 `CODE_ROOT` | `.env` 读取/写入位置 |
| `DEPLOY_DIR` | `<DATA_DIR>/deploy` | 上传制品、版本目录、状态文件、临时目录 |

强制约定：

- 业务模块（`lib/db.js`、`lib/config.js`、`lib/seed.js`、`lib/m5-state.js`、`lib/vol-data.js`、`lib/etf-pack-feed.js` 新增模块等）一律通过 `lib/app-paths.js` 读取共享目录，禁止再用 `__dirname/../data` 或 `__dirname/../.env` 直接拼接。
- 版本目录只存放代码；部署重启时父进程向子进程注入 `APP_DATA_DIR` / `APP_CONFIG_DIR`，保证所有版本共用同一份数据与配置。
- 未设置环境变量时回退 `<CODE_ROOT>/data` 与 `<CODE_ROOT>`，保持仓库根目录 `node server.js` 的 legacy 模式可独立运行。

## 2. 制品与上传契约

### 归档白名单（`lib/deploy/package-spec.js` 单一来源）

允许：

- 精确文件：`RELEASE.json`、`package.json`、`server.js`、`scripts/backtest-kline-analog.js`
- 前缀目录：`server/**`、`lib/**`、`public/**`

禁止：

- 绝对路径、盘符路径、`..`、`.`、空段、反斜杠、控制字符、重复路径；
- tar 链接（符号链接/硬链接）、设备/特殊文件、目录条目以外的类型；
- 根 `data/`、任意位置的 `.git/`、`node_modules/`；
- 敏感文件名：`.env*`、`*.pem|key|p12|pfx`、`credentials*`、`*secret*`。

限制（`LIMITS`）：

| 项 | 上限 |
|---|---|
| 压缩包体积 | 64 MB |
| 解压后总大小 | 160 MB |
| 文件数 | 5000 |
| 单文件大小 | 32 MB |
| multipart 字段 | 16 KB |
| 上传制品有效期 | 24 小时（`incoming/` 启动及过期清理 `.part` 与 24h 前制品） |

### 标识与清单

- `releaseId`：`<UTC yyyymmdd-hhmmss>-<commit7>-<6~16 hex>`（`^\d{8}-\d{6}-[0-9a-f]{7,40}-[0-9a-f]{6,16}$`）。
- `uploadId`：`up_<UTC yyyymmddTHHMMSSmmmZ>_<16 hex>`。
- `RELEASE.json` 必须包含合法 `name`、`version`、`releaseId`、`commit`（7–40 位 hex）、`entry: "server.js"`、`builtAt`；归档必须同时含 `RELEASE.json`、`package.json` 与 `server.js`，且 `releaseId` 与上传 meta 一致。
- 归档格式为 `tar.gz`；打包与解析统一使用零依赖 `lib/deploy/tar.js`（ustar），禁止调用外部 `tar` 命令。

### 上传接口

`POST /api/admin/artifacts`（Bearer `DEPLOY_TOKEN` / `X-Deploy-Token` / `X-Agent-Token`）：

- 支持 `multipart/form-data`（`file` 字段 + `releaseId`/`sha256` 字段）与原始二进制（`Content-Type: application/gzip` + 请求头 `X-Deploy-Release-Id` 或 `X-Release-Id`、`X-Checksum-Sha256`）；
- 流式落盘至 `incoming/<uploadId>.tgz.part` 并同步计算 sha256，校验声明值与磁盘值一致后原子改名为 `<uploadId>.tgz`，写入 `<uploadId>.json` 元数据；
- 成功 201 返回 `uploadId/releaseId/sha256/size/filename/createdAt/expiresAt`；超限 413；字段/校验失败 400；令牌无效 401；未配置令牌 503。

## 3. 版本部署与回滚契约

### 目录与状态文件（`DEPLOY_DIR`）

```text
deploy/
├── incoming/    # 上传制品 <uploadId>.tgz + .json
├── releases/    # 不可变版本目录 <releaseId>/（仅代码）
├── tmp/         # 解压临时目录（成功后原子改名为 releases/<releaseId>）
└── state/
    ├── active.json     # 当前生效版本指针 { codeRoot, releaseId, commit, legacy, version }
    ├── previous.json   # 上一版本指针（自动回滚目标）
    ├── last.json       # 最近一次部署/回滚状态与检查结果
    ├── history.json    # 最近 80 条发布历史
    ├── audit.log       # 追加式审计 JSONL
    └── meta.json       # legacyRoot 记录
```

首次启动 `ensureState()` 将 `active.json` 初始化为 legacy 根目录（`releaseId: null, legacy: true`）；`previous` 在首次部署时保存 legacy 指针，因此可以回退到原仓库根。

### 状态机

`phase` 取值：`idle | accepted | switching | verifying | ok | rolled_back | failed | rejected`。

- 部署受理写入 `last.json phase=accepted` 与历史/审计，响应 202 后触发重启流程。
- `POST /api/admin/deploy` 门禁顺序：
  1. 重启锁 `restart.inProgress || restart.scheduled` → 409 `busy`；
  2. 15 分钟内存在未完成部署 → 同包同 sha 返回 202 `duplicate` / `in_flight`，否则 409 `running`；
  3. `uploadId`/`sha256` 格式 → 400；
  4. 上传 meta 与归档存在、sha256 一致、tar/清单/releaseId 校验 → 400；
  5. 幂等（非 `force` 非 `check`）：同 sha 已 ok → 200 `same_artifact`；同 commit 且当前非 legacy → 200 `same_commit`；历史中同 sha 已成功且非当前版本 → 409 `stale_artifact`（禁止降级重放，回退走 rollback）；
  6. 目标版本目录已存在 → 409 `release_exists`（禁止复用 releaseId）；
  7. `isBusy()` → 409 `busy`；
  8. `check: true` → 200 返回 `checks`（文件数/字节/文件清单），不落盘不切换；部署前 DB 快照失败 → 500 拒绝部署。
- 重启握手（`server.js`）：
  - 旧进程关闭监听（`server.close` + 断开连接），从 `active.json` 指向的 `codeRoot` spawn 新 `server.js`，注入共享目录环境变量与 `__CONFIG_BOOT_CHECK=1`；
  - 新进程 `onListening` 经内存 `lib/deploy/runtime-info.js` 返回 `ready` IPC（`pid/port/releaseId/commit/version/legacy`）；
  - 旧进程写 `phase=verifying`，对 `/api/health` 连续 3 次探活（间隔 1000ms、首次延迟 300ms）并核对 `/api/version` 的 `releaseId/commit`（legacy 目标要求 `legacy:true`）；
  - 成功：写 `phase=ok, ok:true, checks`、历史/审计，detach 新进程并 250ms 后退出；
  - 失败：kill 新进程，恢复 `active.json` 到 `previous`（部署）或 `from`（手动回滚），拉起上一版本并探活；成功写 `phase=rolled_back`（自动回滚保存 `error/checks/restoreChecks`），上一版本也失败时写 `phase=failed`，旧进程重新监听端口；
  - 进程异常时兜底恢复 `active.json` 并重新监听。
- `runtime-info.js` 在进程启动时读取自身代码目录 `RELEASE.json` 并常驻内存，`GET /api/version` 只读该内存值（不能读磁盘指针），避免旧进程误报新版本。
- `GET /api/admin/deploy/status` 返回 `phase/source/error/running/busy/engine_commit/engine_releaseId/legacy/releaseId/version/active/previous/last/checks/history`。
- `POST /api/admin/deploy/rollback`：无 `releaseId` 时目标为 `previous.json`，指定 `releaseId` 时必须存在且历史 `phase=ok`；切换前把当前 active 写入 `previous`，受理 202 后走同一重启握手；成功写 `phase=rolled_back, ok:true`；失败还原并写 `rolled_back, ok:false`。
- 版本保留：`pruneReleases()` 至少保留 5 个最近版本，且不删除 active/previous 指向目录。
- 启动对账：`reconcileBoot()` 仅在 `last.phase` 为进行中且距上次更新超过 30 秒时，按当前内存版本补写最终状态，避免新子进程在父进程验活完成前抢先改状态。

## 4. 数据库持久快照契约

- 目录：`<DATA_DIR>/backup-db/snapshots/`；文件命名 `dashboard-<UTC yyyymmddTHHMMSS>[-<ms>[-n]].db`，旁附同名 `.json` 元数据（`name/size/sha256/mode/integrity/reason/createdAt`）。
- 生成：先 `db.checkpoint()`，优先 `VACUUM INTO`（失败回退复制 DB 文件），对产物执行 `PRAGMA integrity_check` 必须为 `ok`，否则删除并抛错；计算 sha256 后原子写元数据。
- `reason` 取值约定：`scheduled`（每日自动）、`manual`（手动触发）、`pre-deploy:<releaseId>`（部署前自动）。
- 保留策略（`pruneSnapshots`）：
  - 每日自动（`scheduled*`）：同一 UTC 日期最多 1 份（保留最新），最多保留 7 份，超过 14 天的旧自动快照清理（最新一份保护）；
  - 手动/部署前快照：最多保留 30 天（最新一份保护）；
  - 总上限 24 份，超出淘汰最旧文件；
  - 清理同时删除 `.db` 与 `.json`。
- 自动触发：`server/scheduler.js` 每 5 分钟检查一次北京时间，≥ 23:50 且当日无自动快照时生成 1 份 `scheduled`；每个部署受理前在 `deploy()` 中同步生成 `pre-deploy:<releaseId>`，失败则拒绝部署。
- 接口（令牌同 `DB_BACKUP_TOKEN`，复用 `dbBackup.auth`）：
  - `GET /api/db/backups`：列出快照元数据（按时间倒序）；
  - `GET /api/db/backups/<name>`：下载指定快照，文件名必须匹配 `^dashboard-[0-9T-]+\.db$`，响应头带 `Content-Length`、`X-DB-Backup-Sha256`、`X-DB-Backup-Integrity`；
  - `POST /api/db/backups`：立即生成 `manual` 快照，201 返回元数据。
- 旧 `GET /api/db/backup` 临时导出下载保持兼容。

## 5. 发布脚本与安全

- 发布脚本：`scripts/release.js`（零依赖，Node 22 内置 fetch/zlib）
  - 默认检查 `git status --porcelain` 为空且不落后 `@{upstream}`（`--skip-git-check` 仅测试用）；
  - 打包白名单文件 → 生成 `RELEASE.json` → `tar.packTar` + gzip → sha256 → 上传 → `POST /api/admin/deploy` → 轮询 `deploy/status` 直到 `phase=ok` 并核对 `/api/version.releaseId`；
  - 退出码：0 成功/跳过/预检；1 预检/上传/请求失败；2 已受理但回滚或失败；
  - 参数：`--url`（支持直接传页面/带 `sharecode` 的 URL，取 origin 并保留查询串中的 `sharecode`）、`--token`、`--path-token`（或 `DEPLOY_PATH_TOKEN=1`，将令牌编码进 `/api/admin/t/<token>/*` 路径、省略 `Authorization`，上传改用 multipart 表单字段 `releaseId`/`sha256`/`file` 且不发送 `X-*` 自定义头，适配剥离请求头的分享网关）、`--sharecode`（默认 `DEPLOY_SHARECODE` 或 URL 查询串）、`--check`、`--force`、`--skip-git-check`、`--pack-only --out <file>`、`--actor`；所有 `/api/admin/*` 与 `/api/version` 请求自动附带 `sharecode` 以适配分享网关。
  - 路径令牌规则收敛在共享 `lib/deploy/path-token.js`：`rewriteAdminPath('/api/admin/<rest>', token)` → `/api/admin/t/<encodeURIComponent(token)>/<rest>`；`parseAdminPath` 逆向还原并解码令牌，服务端路由与发布脚本必须复用该模块，禁止另写前缀拼接。
- 安全强制：
  - `DEPLOY_TOKEN` 在 `lib/config.js` 中 `secret:true, noDb:true, writeOnly:true`，仅保存/读取本机 `.env` 与进程环境变量，禁止写入 SQLite、`/api/config/backup`、配置快照、发布归档、日志与审计记录；
  - `writeOnly` 只写语义：`GET /api/config` 列表对已配置项永久返回 `value/masked='••••••••'` 且 `writeOnly:true`，不返回前 3 后 2 掩码；`GET /api/config?reveal=DEPLOY_TOKEN` 返回 `403`；`config.revealConfig` 不返回明文；设置面板可写入/覆盖保存，但只渲染 password 输入框、无「显示」按钮、编辑时输入框留空（留空保持原值，输入新值覆盖），并展示「仅写」标签；丢失令牌只能重新输入覆盖，无法查看或找回；
  - 部署与备份接口必须带令牌；未配置令牌时关闭接口返回 503；部署接口鉴权优先级为路径令牌 `/api/admin/t/<token>/*` > `Authorization: Bearer` > `X-Deploy-Token` > `X-Agent-Token`，路径解码失败或令牌不匹配返回 401；校验收敛为 SHA-256 + `timingSafeEqual`；
  - 不新增任何任意 URL 拉取/外写工具，归档只来自本机上传且路径严格白名单 + 解压路径包含校验；
  - 运行时产物 `data/deploy/`、`data/backup-*/` 等均被 `.gitignore` 覆盖，禁止提交；
  - 使用文档固定存放在 `docs/热更新部署与数据库备份指南.md`（原理、设置面板保存 `DEPLOY_TOKEN`、只写脱敏行为、`scripts/release.js` 用法、回滚/状态接口、数据库快照与故障排查），全部示例使用占位符，禁止出现真实令牌；`README.md` 链接该指南，`release.js` CLI 令牌从进程环境变量或 `--token` 读取，不读写仓库文件。

## 6. 验证清单

- 离线单测：`node scripts/test-deploy-core.js`（tar/白名单/上传/状态机/回滚/部署前快照）、`node scripts/test-deploy-auth.js`（路径令牌重写解析/鉴权/路由规范化）、`node scripts/test-db-backup.js`（快照完整性/命名/保留策略）。
- 架构门禁：`node scripts/lint-arch.js` 零增量。
- 实机冒烟：`GET /api/health` 200、`GET /api/version` 内存版本；上传/`check`/部署/自动回滚/手动回滚/同包幂等；DB 列表/触发/下载校验；临时端口验证后清理进程与临时目录。
- 变更部署相关代码时需重新确认白名单与 `lib/app-paths.js` 未遗漏新数据文件读写路径。
