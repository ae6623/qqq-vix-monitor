# tasks：仓库内置一键部署命令与 Gemini 部署 Skill

## 实现
- [x] 新增 `scripts/deploy-live.js`（读取配置令牌、路径令牌预检、调用 `scripts/release.js --path-token`）
- [x] 新增 `.gemini/skills/qqq-live-deploy/SKILL.md`（仅命令、成功判据、冒烟与失败处理，不含令牌）
- [x] 编写 `docs/REQ-2026-12-29-部署命令与Gemini部署Skill.md`
- [x] 编写 `openspec/changes/deploy-skill-command/{proposal,tasks}.md`

## 文档同步
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-29 行与 `docs/CHANGELOG.md`
- [x] 将项目 skill 链接到 Gemini 用户级 skills 目录

## 验证
- [x] `node --check scripts/deploy-live.js`
- [x] `node scripts/deploy-live.js --help`
- [x] 提交并 push 后 `node scripts/deploy-live.js --check` 预检通过
- [x] `gemini skills list --all` 可发现 `qqq-live-deploy`
