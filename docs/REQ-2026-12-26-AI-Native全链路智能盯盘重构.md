# 需求记录：AI-Native 极简架构重构（Plan → 监控 → 解决 → 汇总全链路）

- 日期：2026-12-26
- 状态：已实现
- 关联方案：OpenSpec `openspec/changes/ai-native-autopilot/`

## 一、用户原始诉求

> 用ai native，给出重构方案，先从数据层统一，再到agent智能体构建，最后形成从plan->监控->解决->汇总的全链路，不要太复杂，我们用最简单的ai-native的方式来落地，目的就是让这个工程更智能化一些，而不是靠人去盯

（用户已审阅并批准 `ai-native-refactor-plan.md` 方案，指示按 Phase 1 → 2 → 3 落地。）

## 二、问题根因

1. **数据层碎片化**：15 个采集模块各自抓取 `QQQ` / Yahoo / FRED / 东财 / 腾讯，38 项 SQLite `kv` 缓存结构各异、总计 数 MB，缺少统一的行情底座与面向智能体的紧凑事实快照（`WorldState`）。
2. **仅有静态定时刷新，缺乏主动状态感知**：`server/scheduler.js` 仅按固定周期回源，除 `vol-alerts.js` 的 4 条 VIX 规则外，全站 26 套策略状态跃迁、策略冲突与数据源连续故障无法主动发现，只能靠人逐页盯盘。
3. **缺少自治闭环与长期记忆**：没有每日定策（Plan）、零成本 Diff 监控（Monitor）、故障自愈与冲突裁决（Resolve）、盘后复盘汇总（Digest）的闭环留痕与统一推送/交互入口。

## 三、解决方案

严格遵循零第三方依赖、零构建工具、零重型框架、不动纳指 ETF V1 算法的工程铁律，分三层极简落地：

1. **第一层 · 统一数据与事实层（`lib/data/` + `lib/db.js` + `lib/notify.js`）**：
   - `lib/db.js` 新增 3 张轻量 SQLite 表（含 JSON 降级）：`market_facts`（90 天事实时间线）、`agent_events`（事件去重/冷却/自愈状态）、`agent_runs`（Plan/Resolve/Digest/Ask 轨迹与日 Token 审计）。
   - `lib/data/market-hub.js`：统一公开日线与 FRED 宏观读取入口（优先本地 `daily_closes`，按多源优先级降级并记录源健康度），消除跨模块重复抓取。
   - `lib/data/fact-snapshot.js`：读取全站 38 项缓存健康度与 26 套策略运行结果，压缩为约 1.5–2.5KB 的标准 `WorldState` JSON，并提供纯函数 `diffFacts(prev, curr, dailyPlan)` 检测交易跃迁（M5+ 换档、QQQ 三策略共振、ETF 走廊高溢价、VIX/VRP 风险、缠动信号、萨姆规则、基差去杠杆、Plan 动态阈值）与工程故障（连续失败/陈旧超时）。
   - `lib/notify.js`：原生 `fetch` 零依赖多通道 Webhook 推送器（自动识别飞书 / 企业微信 / 钉钉 / Telegram / 通用 JSON）。
2. **第二层 · 极简单智能体与全链路闭环（`lib/ai/` + `lib/config.js` + `server/scheduler.js`）**：
   - `lib/config.js` 新增分组「AI 智能体与推送」：`AI_BASE_URL`、`AI_API_KEY`、`AI_MODEL`、`AI_DAILY_TOKEN_CAP`、`NOTIFY_WEBHOOK_URL`。
   - `lib/ai/llm-client.js`：原生 `fetch` 对接任意 OpenAI-Compatible `chat/completions`（含 Function Calling、超时、日 Token 硬顶熔断、无 Key 自动降级确定性规则引擎）。
   - `lib/ai/tools.js`：注册 6 个受控白名单只读/安全工具（`get_world_state`、`eval_strategy`、`query_recent_facts`、`check_ops_health`、`heal_module`、`notify_user`），物理隔离写代码/删库/下单等高危操作。
   - `lib/ai/agent.js`：单智能体 ReAct 循环（上限 4 步，强制结构化 JSON 输出，每轮写入 `agent_runs`）。
   - `lib/ai/autopilot.js`：编排 **Plan（08:30 / 21:00）→ Monitor（每 10 分钟 0 Token Diff）→ Resolve（工程先自愈后升级 + 跨策略冲突裁决）→ Digest（15:15 / 05:30 复盘汇总）** 全链路，挂载至 `server/scheduler.js`。
3. **第三层 · 路由与全站共享顶栏 AI 哨兵抽屉（`server/routes/ai-api.js` + `public/site-ai-drawer.{js,css}`）**：
   - `server/routes/ai-api.js` 暴露 `GET /api/ai/overview`、`POST /api/ai/run`（手动触发 monitor/plan/digest/resolve）、`POST /api/ai/ask`（基于最新 `WorldState` 自然语言问答）、`POST /api/ai/events/dismiss`。
   - `public/site-header.js` 顶栏统一新增共享入口 `[data-ai-drawer-open]`；`public/site-ai-drawer.{js,css}` 全站共享抽屉展示「今日计划 / 事件与自愈时间线 / 早晚简报 / 一键追问」，全部配色走语义 Token（零新增 `!important`、零新增硬编码 Hex），经 `server/html-shell.js` 注入全站 15 页并登记至 `lib/component-library.js` 与 `openspec/specs/components/spec.md`。

## 四、验收结果

1. **架构静态门禁（`node scripts/lint-arch.js`）**：`EXIT=0`，`pages=10 themed=5 js=64 css=45`，`escDefs=1/1`，`important=487/487`，`hardcodedHex=2073/2073`（零债务增量）。
2. **全量离线单测（14/14 套件、185/185 用例 100% 通过）**：
   - `test-ai-autopilot.js`: **6/6**（`WorldState` <4KB 压缩、零 Token `diffFacts` 9 类事件捕获、4 通道 Webhook 适配、模拟 OpenAI Function Calling 多轮 ReAct + 无 Key 自动降级规则模式、Plan→Monitor→自动自愈 `self_healed`→P0 推送→Digest→Ask 全链路、`ai-api.js` 路由与壳层挂载）
   - `test-component-library.js`: **10/10**（共享组件注册表同步更新至 33 个组件）
   - 其余 12 套回归单测（`test-strategies.js` 15/15、`test-qqq-top3-strategy.js` 17/17、`test-etf-v2-factors.js` 51/51、`test-chandong-engine.js` 21/21 等）全部 100% 通过。
3. **服务端接口实测（隔离端口 `8798`）**：
   - `GET /api/health` → HTTP 200
   - `GET /api/ai/overview` → HTTP 200，`ok=true`，`mode=rule-fallback`（未配 Key 时优雅降级），`signals=10`
   - `POST /api/ai/run`（`plan` / `monitor` / `digest`）→ 全部 HTTP 200，生成 2 条机读 `watchRules`、捕获 9 条陈旧模块/信号事件并输出简报
   - `POST /api/ai/ask` → HTTP 200，实时基于 SQLite `WorldState` 回答缓存与数据源健康问题。
4. **真实浏览器双视口冒烟验收（Headless Chromium，1440×900 桌面 + 390×844 手机）**：
   - `/etf?theme=default`、`/m5`、`/etf/editorial` 共 **6/6 视口全部通过**：`console error = 0`、`pageerror = 0`、`failed requests = 0`、`overflow = 0px`（打开抽屉前后均为 0px）。
   - 交互全链路实测：点击顶栏 `[data-ai-drawer-open]` 打开 `#aiSentinelDrawer` → 切换 Plan / 监控自愈 / 复盘简报 / 追问 AI 四个页签 → 点击快捷问题胶囊并成功渲染实时回答卡片。
   - 严守边界：纳指 ETF V1 算法零改动；零新增 npm 依赖与构建工具；未运行全量 `scripts/verify-ui.js`。
