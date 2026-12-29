# 需求记录：发布 Release 1.3.0（tag + 源码发布包）

- 日期：2026-12-29
- 状态：已实现

## 一、用户原始诉求

打个tag和发布release包

## 二、问题根因

- 上一正式版本仍为 `v1.2.0`（2026-12-15），`package.json`、`APP_VERSION` 与 README 徽标均停留在 1.2.0。
- 自 `v1.2.0` 以来 `main` 已累计 300+ 提交（架构重构、模块重组、策略与数据修复、部署运维），期间仅存在 `v1.3.0-pre-refactor` 备份标签，没有新的正式版本 tag 与可下载 Release 资产。

## 三、解决方案

- 版本统一为 `1.3.0`：`package.json`、`public/site-config.js` 的 `APP_VERSION`、README Release 徽标、`docs/RELEASE-1.3.0.md`、`docs/README.md` 发布记录。
- 新增 `docs/REQ-2026-12-29-Release1.3.0.md` 与 `openspec/changes/release-1.3.0/{proposal,tasks}.md`，同步 README / AGENTS 更新说明 2026-12-29 行与 `docs/CHANGELOG.md`。
- 提交并 push `main` 后创建附注 tag `v1.3.0` 并推送远端。
- 用 `git archive v1.3.0` 生成 `qqq-vix-monitor-1.3.0.tar.gz` 与 `qqq-vix-monitor-1.3.0.zip`（仅版本控制内源码、`data/seed/`、docs、openspec，不含 `.env`/运行时 DB/日志/密钥），生成 `SHASUMS256.txt`；解压后以临时端口启动做 `/api/health` 冒烟。
- 通过 `gh release create v1.3.0` 发布 Release 并上传上述资产，标题「v1.3.0 — 全站架构重构、策略与部署增强」。

## 四、验收结果

- 版本与文档：`package.json` = `1.3.0`、`public/site-config.js` `APP_VERSION = 'v1.3.0 · 2026-12-29 · Release 1.3.0'`、README Release 徽标 `release-v1.3.0`；`node --check public/site-config.js` 与 `node scripts/lint-arch.js` 均通过（`lint-arch OK`）。
- Git：发布提交 `7d1701047afa6a05b6b4ee172d0df247c5cc99e8` 已推送 `main`；附注 tag `v1.3.0` 已推送远端（`refs/tags/v1.3.0` 对象 `57883665db6c1ae9fad46b29aa599db2643654af`）。
- 产物（`git archive v1.3.0`）：
  - `qqq-vix-monitor-1.3.0.tar.gz`：10,585,459 bytes，SHA-256 `40dfe71ff111ff562f3fc02678bd47a128b38af135f50ed5e5300794c476601b`
  - `qqq-vix-monitor-1.3.0.zip`：11,502,741 bytes，SHA-256 `0dbb8f4acb7977e729322b93a1811875ed0e12e4de1a2621bdab600991dcc19b`
  - `SHASUMS256.txt`：187 bytes；`unzip -t` 返回 `No errors detected`；tar 成员 1,498 项。
- 内容检查：归档内仅有 `.env.example` 命中环境文件模式，无 `.env` 真实配置、无 `data/dashboard.db`、无 `.db-wal/.db-shm`、无 `*.log`。
- 解压冒烟：解压到临时目录后以 `PORT=8791 HOST=127.0.0.1 node server.js` 启动，`GET /api/health` 返回 `{"ok":true,"pid":50328,"cacheAgeMs":3}`，`GET /api/version` 返回 `version:"1.3.0"`、`legacy:true`（源码直启），缓存预热 `vol=yes fng=yes db=sqlite`。
- GitHub Release 已发布（公开、非草稿、非预发布）：https://github.com/ae6623/qqq-vix-monitor/releases/tag/v1.3.0；3 个资产均为 `uploaded` 且大小与本地一致。
- 本次未重新部署线上，线上更新仍通过 `node scripts/deploy-live.js` 由用户触发。
