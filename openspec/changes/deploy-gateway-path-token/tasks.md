# 任务清单

## 文档

- [x] 新增 `docs/REQ-2026-12-27-部署接口网关路径令牌兼容.md`
- [x] 新增 `openspec/changes/deploy-gateway-path-token/{proposal,tasks}.md`
- [x] 更新 `docs/热更新部署与数据库备份指南.md`（路径令牌用法与排障）
- [x] 更新 `openspec/specs/deploy-backup/spec.md`
- [x] 更新 `README.md`、`AGENTS.md` 同日摘要行与 `docs/CHANGELOG.md`

## 实现

- [x] 新增 `lib/deploy/path-token.js` 共享路径重写/解析
- [x] `lib/deploy/auth.js` 支持路径令牌并保持原请求头兼容
- [x] `server/routes/deploy-api.js` 识别 `/api/admin/t/<token>/*` 并复用原处理逻辑
- [x] `scripts/release.js` 新增 `--path-token` 支持，省略 `Authorization` 头
- [x] 更新仓库外本机 Skill（`~/.qoder-cn/skills/qqq-live-deploy/`），不提交仓库

## 测试与验收

- [x] 新增 `scripts/test-deploy-auth.js` 离线单测（路径令牌、请求头、错误令牌、畸形路径、URL 重写）
- [x] 运行 `node scripts/test-deploy-auth.js`、`test-config-writeonly.js`、`test-deploy-core.js`、`test-db-backup.js`、`test-component-library.js`、`lint-arch.js`
- [x] 临时端口接口冒烟：路径令牌状态预检/归档上传校验通过，原头鉴权仍可用，错误令牌 401
- [x] 提交并 push，记录线上自举部署要求（当前线上旧版本无路径令牌路由，需平台触发一次部署）
- [x] 本机 Skill 仓库外更新完成且未纳入仓库；线上部署后可直接用 Skill 复验与全自动热更新
