# proposal：仓库内置一键部署命令与 Gemini 部署 Skill

- 日期：2026-12-29
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-29-部署命令与Gemini部署Skill.md`

## 为什么做

线上被平台以 legacy 模式重启后版本回到 `/workspace`，且本机 Qoder 部署 skill 位于 `~/.qoder-cn/skills/`，Gemini CLI 看不到，也没有可直接执行的“一条命令”。需要把部署入口收进仓库并提供 Gemini 可发现的 skill，让 Gemini 只运行部署命令即可完成热更新与版本核对。

## 设计决策

1. 部署命令 `scripts/deploy-live.js` 复用现有 `scripts/release.js` 与路径令牌接口，不重复实现打包、上传、重启握手逻辑；只补“读取本机配置令牌 + 预检 + 默认线上地址”的薄封装。
2. 令牌只从 `lib/config.js#getConfig('DEPLOY_TOKEN')` 读取并仅通过子进程环境变量传递；脚本拒绝 `--token`，不打印令牌。
3. Skill 放在仓库 `.gemini/skills/qqq-live-deploy/SKILL.md`，符合 Gemini CLI 项目级 skills 发现路径；同时可 `gemini skills link --scope user` 链接到用户级，供任意目录使用。
4. Skill 只给命令和验证判据，不写死 commit/版本号，避免每次发布后过期。

## 放弃的方案

- **只给一段 Markdown 部署文档**：Gemini 仍需理解并手工拼命令、处理令牌变量，容易再次用平台旧代码覆盖或漏掉版本核对。
- **把 `DEPLOY_TOKEN` 写进 skill 或脚本默认值**：违反密钥绝不入仓/入档约束。
- **在仓库复制一份完整部署脚本**：会造成与 `scripts/release.js` 及本机 skill 的多份实现；因此只做薄封装并复用既有发布链路。
- **用 `--skip-git-check` 让 Gemini 直接发布脏工作区**：会绕过工作区干净与远端同步检查，禁止用于生产。

## 风险与回滚

- 风险：若 Gemini 环境没有 `.env` 或 `DEPLOY_TOKEN` 环境变量，脚本会明确提示缺令牌，不会尝试部署。
- 风险：运行环境不在 git 仓库或工作区不干净时，`scripts/release.js` 会在打包前拒绝发布。
- 回滚：删除 `scripts/deploy-live.js`、`.gemini/skills/qqq-live-deploy/SKILL.md` 与对应文档即可，不影响服务端运行时。

## 验收要点

- `node --check scripts/deploy-live.js`、`--help`、`--check` 预检通过；
- 提交 push 后 Gemini CLI 能发现 `qqq-live-deploy` skill；
- 用户让 Gemini 执行 `node scripts/deploy-live.js` 后线上 `/api/version` 与 `main` HEAD 一致、`legacy:false`。
