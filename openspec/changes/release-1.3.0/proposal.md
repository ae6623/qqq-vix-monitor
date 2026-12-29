# proposal：发布 Release 1.3.0（tag + 源码发布包）

- 日期：2026-12-29
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-29-Release1.3.0.md`

## 为什么做

`main` 自 `v1.2.0` 后已累计大量正式功能与修复，但版本号、页脚版本与 Release 资产仍停在 1.2.0，且只有 `v1.3.0-pre-refactor` 重构备份标签。需要一个正式 `v1.3.0` tag 与可下载源码包，便于部署和回滚。

## 设计决策

1. 版本定为 `v1.3.0`：已有 `v1.3.0-pre-refactor` 备份标签，本次为重构后首个正式版本。
2. 仅发布源码包（tar.gz / zip + `SHASUMS256.txt`），通过 `git archive v1.3.0` 生成，避免把 `.env`、运行库 `dashboard.db`、缓存与潜在密钥带入公开 Release。
3. 发布说明使用 `docs/RELEASE-1.3.0.md` 作为 `gh release create --notes-file`，资产上传前先在本地校验压缩包内容与解压启动冒烟。

## 放弃的方案

- **复用 v1.2.0 的“脱敏完整包”**：需要额外处理 DB / config-history / .env 脱敏与真实密钥扫描，风险高且用户本次未要求数据和配置全包；先提供安全源码包，如需要全包再单独发布。
- **直接把 pre-refactor 标签当正式版**：`v1.3.0-pre-refactor` 指向重构前代码，不能代表当前 `main`。
- **只打 tag 不发资产**：用户明确要求“发布 release 包”，需要上传 tar.gz / zip 与校验文件。

## 风险与回滚

- 风险：若 `gh release create` 失败或资产上传中断，tag 已推送但 Release 可能处于草稿/不完整状态；可在修复网络后重试 `gh release upload` 或删除重发。
- 回滚：`git tag -d v1.3.0 && git push origin :refs/tags/v1.3.0` 删除标签，`gh release delete v1.3.0 --yes` 删除 Release；不影响 `main` 代码。

## 验收要点

- `git tag v1.3.0` 指向发布提交并已推送远端；
- Release 资产 `qqq-vix-monitor-1.3.0.tar.gz` / `.zip` / `SHASUMS256.txt` 上传成功，sha256 与本地一致；
- 源码包解压冒烟 `/api/health` 返回 200；
- 线上部署不在本次范围。
