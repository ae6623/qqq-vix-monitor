# Tasks: ai-native-autopilot

## 阶段 0：文档与规范准备
- [x] 拉取最新主干代码并核对 `server.js` / `scheduler.js` / `html-shell.js` / `site-header.js` / `tokens.css`
- [x] 编写需求文档 `docs/REQ-2026-12-26-AI-Native全链路智能盯盘重构.md`
- [x] 编写 OpenSpec `proposal.md` 与 `tasks.md`

## 阶段 1：统一数据与事实层（Phase 1）
- [x] 扩展 `lib/db.js`：新增 `market_facts`、`agent_events`、`agent_runs` 3 张表及 JSON 降级读写方法（含 90 天清理与日 Token 统计）
- [x] 新增 `lib/data/market-hub.js`：统一日线/宏观多源读取、SQLite `daily_closes` 复写与源健康度追踪
- [x] 新增 `lib/data/fact-snapshot.js`：采集全站 26 策略与 38 项缓存状态构建 ~2KB `WorldState`，实现纯函数 `diffFacts(prev, curr, dailyPlan)`
- [x] 新增 `lib/notify.js`：零依赖原生 `fetch` Webhook 推送器（自动适配飞书/企微/钉钉/Telegram/通用 JSON）

## 阶段 2：极简单智能体与全链路闭环（Phase 2）
- [x] 扩展 `lib/config.js`：增加「AI 智能体与推送」分组（`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`、`AI_DAILY_TOKEN_CAP`、`NOTIFY_WEBHOOK_URL`）
- [x] 新增 `lib/ai/llm-client.js`：OpenAI-Compatible 原生 `fetch` 客户端、Function Calling、超时与日 Token 熔断、无 Key 自动降级规则模式
- [x] 新增 `lib/ai/tools.js`：6 个安全白名单工具（`get_world_state`/`eval_strategy`/`query_recent_facts`/`check_ops_health`/`heal_module`/`notify_user`）
- [x] 新增 `lib/ai/agent.js`：单智能体 ReAct 循环（≤4 轮，结构化 JSON 输出，审计落库 `agent_runs`）
- [x] 新增 `lib/ai/autopilot.js`：Plan → Monitor → Resolve → Digest 全链路编排器，并接入 `server/scheduler.js`

## 阶段 3：路由与全站顶栏 AI 简报抽屉（Phase 3）
- [x] 新增 `server/routes/ai-api.js` 并挂载到 `server.js`（`GET /api/ai/overview`、`POST /api/ai/run`、`POST /api/ai/ask`、`POST /api/ai/events/dismiss`）
- [x] 更新 `public/site-header.js` 与 `public/site-header.css`：统一顶栏新增 `AI 哨兵` 入口角标
- [x] 新增全站共享组件 `public/site-ai-drawer.js` + `public/site-ai-drawer.css`（纯语义 Token、零 `!important`、零硬编码 Hex、复用 `AppDom.esc`）并注册到 `server/html-shell.js`、`lib/component-library.js` 与 `openspec/specs/components/spec.md`

## 阶段 4：单测、门禁、实测与归档
- [x] 新增离线单测 `scripts/test-ai-autopilot.js`（覆盖事实快照、Diff 监控、工程自愈、无 Key 规则降级、ReAct 模拟工具调用、AI API 路由与前端抽屉挂载）并跑通全量 14 套单测与 `node scripts/lint-arch.js`
- [x] 启动本地服务实测 `/api/health`、`/api/ai/overview`、`POST /api/ai/run`、`POST /api/ai/ask`
- [x] 浏览器实测 `/etf?theme=default`、`/m5`、`/etf/editorial` 桌面 1440×900 与手机 390×844（0 error / 0 overflow，点击顶栏 `AI 哨兵` 打开抽屉并验证 Plan / 事件流 / 简报 / 追问交互）
- [x] 勾选 OpenSpec、回填 REQ 验收数据、同步 `README.md` / `AGENTS.md` / `specs` 并提交推送
