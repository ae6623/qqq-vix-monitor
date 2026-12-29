# 需求记录：仓库内置一键部署命令与 Gemini 部署 Skill

- 日期：2026-12-29
- 状态：已实现

## 一、用户原始诉求

给我部署文档，我让gemini重新部署

你直接做成skill，我让他通过部署命令去部署就行

## 二、问题根因

1. 线上实例被平台以 legacy 模式重新拉起后 `/api/version` 返回 `legacy:true`、`commit:null`、`codeRoot:/workspace`，最新 `main`（`aff2652`）未生效，且平台重部署容易覆盖热更新版本目录。
2. 既有部署入口 `C:/Users/ROG/.qoder-cn/skills/qqq-live-deploy/scripts/deploy.js` 只存在于本机 Qoder 用户目录，Gemini CLI 无法发现；直接运行 `scripts/release.js` 又需要手工提供 `DEPLOY_TOKEN` 环境变量，不能直接作为“一条命令部署”。
3. 需要一个跨 Agent 可用、零依赖、不暴露令牌的单命令入口，并配套 Gemini CLI 可发现的 `SKILL.md`。

## 三、解决方案

1. 新增 `scripts/deploy-live.js`：自动从项目配置 `lib/config.js#getConfig('DEPLOY_TOKEN')`（进程环境变量或 `.env`）读取令牌，先经路径令牌预检 `/api/admin/deploy/status`，再以 `DEPLOY_TOKEN` 子进程环境变量调用 `scripts/release.js --path-token --url <默认线上地址>`；拒绝 `--token` 与 `--skip-git-check` 参数；支持 `--check` 预检、`--actor`、`--url`、`--sharecode`。
2. 新增项目级 Gemini Skill `.gemini/skills/qqq-live-deploy/SKILL.md`（frontmatter `name` / `description`），只包含部署命令、成功判据、冒烟接口与失败处理，不包含任何令牌。
3. 同步 README / AGENTS 更新说明与详细 CHANGELOG；本机 Qoder 的 `qqq-live-deploy` skill 保持可用。

## 四、验收结果

- `node --check scripts/deploy-live.js` 通过；
- `node scripts/deploy-live.js --help` 正常输出且不读取/打印令牌；
- 提交并 push 后执行 `node scripts/deploy-live.js --check` 预检通过（上传校验、不切换版本）；
- `.gemini/skills/qqq-live-deploy/SKILL.md` 经 `gemini skills link --scope user` 可被 Gemini CLI 发现；
- 实际线上重新部署由用户触发 Gemini 执行 `node scripts/deploy-live.js` 完成，部署后 `/api/version` 的 `commit` 与 `main` HEAD 一致且 `legacy:false`。
