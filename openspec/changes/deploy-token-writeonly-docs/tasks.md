# 任务清单

## 文档

- [x] 新增 `docs/热更新部署与数据库备份指南.md`（自动更新原理/首次启用/设置保存令牌/只写脱敏/发布/回滚/DB 快照/排障，占位符无真实令牌）
- [x] 新增 `docs/REQ-2026-12-27-热更新部署文档与令牌只写保护.md`
- [x] 更新 `README.md` 指南入口与更新说明摘要
- [x] 更新 `AGENTS.md` 2026-12-27 摘要行与 `docs/CHANGELOG.md` 细节记录

## 实现

- [x] `lib/config.js`：`DEPLOY_TOKEN` 标记 `writeOnly:true`；列表/批量 reveal 恒掩码、`revealConfig` 对只写项返回空
- [x] `server/routes/ops-api.js`：`GET /api/config?reveal=DEPLOY_TOKEN` 返回 403
- [x] `public/site-settings.js`：只写项无显示按钮、编辑不回显、留空保持原值、输入覆盖保存、显示掩码与「仅写」标签
- [x] `lib/component-library.js`：设置面板组件说明补充只写语义
- [x] 规范同步：`openspec/specs/{deploy-backup,data-and-cache,components}/spec.md`

## 测试与验收

- [x] `node scripts/test-config-writeonly.js` 5/5
- [x] `node scripts/test-deploy-core.js` 21/21
- [x] `node scripts/test-db-backup.js` 5/5
- [x] `node scripts/test-component-library.js` 通过
- [x] `node scripts/lint-arch.js` OK 零增量
- [x] 临时端口接口冒烟：保存后列表/备份无明文、SQLite 无令牌、reveal 403、部署/备份未鉴权 401/503
- [x] 检查 `git status` 无运行时产物/敏感文件，提交并 push
