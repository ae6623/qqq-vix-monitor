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

待打包与发布完成后补记实际资产大小、SHA-256、冒烟结果与 Release 链接。
