# tasks：部署令牌随发布目录持久化

## 实现
- [x] 发布目录 `.env` 写入 `DEPLOY_TOKEN`（不提交 git）
- [x] 部署 Skill `prepare` 增加 `sync_deploy_token()` 自动同步
- [x] 线上通过 `POST /api/config` 补写令牌并验证部署状态接口 200

## 文档同步
- [x] `docs/REQ-2026-12-29-部署令牌随发布目录持久化.md`
- [x] `openspec/changes/persist-deploy-token-in-release-env/{proposal,tasks}.md`
- [x] `docs/CHANGELOG.md`

## 验证
- [x] `bash deploy.sh prepare` 后发布目录 `.env` 仍含令牌且仓库干净
- [x] 线上部署状态接口 200
