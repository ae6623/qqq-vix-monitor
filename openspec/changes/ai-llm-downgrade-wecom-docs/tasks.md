# Tasks: 精简 README、同步 AGENTS 架构、DeepSeek 开箱/未配即关闭与企业微信通道

## 阶段一：DeepSeek 打通（未配即关闭）与企业微信 IM 通道
- [x] `lib/config.js` 与 `.env.example`：分组改名为 `AI 哨兵与企业微信推送`，新增 `WECOM_WEBHOOK_URL`（首选）与 DeepSeek 预设说明（不配密钥/渠道即关闭 LLM，留空 0 Token），保留 `NOTIFY_WEBHOOK_URL` 兼容
- [x] `lib/ai/llm-client.js`：未配置密钥/本机模型即关闭（0 网络请求 0 Token）；填 `AI_API_KEY` 默认直连 DeepSeek (`deepseek-chat`)，兼容 `deepseek-reasoner`，新增 `testConnection()` 极简探活
- [x] `lib/notify.js`：支持 `WECOM_WEBHOOK_URL` 优先，强化企微 Markdown 色标与 3800B 截断，严格校验企微 `errcode === 0`，导出 `getNotifyStatus()`
- [x] `lib/ai/autopilot.js` 与 `server/routes/ai-api.js`：`getOverview().status` 透出 `notify` 与 `provider`；新增 `POST /api/ai/notify/test` 与 `POST /api/ai/llm/test`
- [x] `public/site-ai-drawer.js`：状态栏明示 LLM/企微状态，新增「测试企微推送」与「测试 DeepSeek」按钮及内联反馈

## 阶段二：精简 README、同步 AGENTS 与规范
- [x] 精简 `README.md`（456 行 → ~150 行，更新 AI-Native 架构图、26 策略/33 组件/DeepSeek 与企微配置，保持 `2026-12-26` 单行更新说明）
- [x] 同步更新 `AGENTS.md`（技术分层、服务端/前端新架构约定与 `2026-12-26` 单行更新说明）
- [x] 同步更新 `openspec/specs/components/spec.md` 与 `lib/component-library.js`

## 阶段三：测试、验收与发布
- [x] 扩展 `scripts/test-ai-autopilot.js` 覆盖未配关闭短路、仅填 Key 自动打通 DeepSeek、`deepseek-reasoner` 兼容、企微 `errcode !== 0` 校验与 `/api/ai/notify/test` + `/api/ai/llm/test`
- [x] 运行 `node scripts/lint-arch.js` 与全量离线单测 `scripts/test-*.js` 全部通过
- [x] 启动本地服务校验 `/api/health`、`/api/ai/overview`、`/api/ai/notify/test`、`/api/ai/llm/test` 及 `/etf?theme=default`、`/m5`、`/etf/editorial` 双视口浏览器抽屉实测（0 console error、0px 溢出）
- [x] 回填 REQ 验收结果、勾选全部 tasks、标记 proposal 为「已实现」，检查 `git status` 并语义化提交推送 `origin/main`
