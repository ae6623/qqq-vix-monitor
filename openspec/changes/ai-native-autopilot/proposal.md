# OpenSpec Proposal: ai-native-autopilot

- 状态：已实现
- 日期：2026-12-26
- 需求文档：`docs/REQ-2026-12-26-AI-Native全链路智能盯盘重构.md`

## 1. 为什么做

当前项目已具备 26 套标准化策略与 38 项持久化缓存，但仍停留在“静态看板 + 机械定时刷新”阶段：数据抓取分散、没有面向 AI 的统一紧凑事实层、策略信号跃迁与数据源故障无人主动发现、缺少每日计划/自愈/复盘汇总闭环。通过极简 AI-Native 重构，以零新依赖、低 Token 成本（Monitor 0 Token）打通 Plan → Monitor → Resolve → Digest 全链路。

## 2. 设计决策

1. **确定性算账 + LLM 决策分层**：所有指标与 26 套策略仍由纯 JS 计算；新增 `lib/data/fact-snapshot.js` 压缩全站状态为 ~2KB `WorldState` 并执行纯 JS `diffFacts`，只有发生实质变化、故障或到达定策/汇总时间点才唤醒 Agent。
2. **单智能体 + 6 个白名单工具**：采用轻量 ReAct 循环（上限 4 轮）+ 严格 JSON 输出，全部落库 `agent_runs` 审计；无 `AI_API_KEY` 时自动降级确定性规则引擎，保证开箱即用。
3. **共享 UI 组件承载**：不新增冗余页面，在唯一顶栏组件 `SiteHeader` 增加 `AI 哨兵` 按钮，通过共享 `public/site-ai-drawer.{js,css}` + `server/html-shell.js` 一次性覆盖全站旧页与五主题页，严格零硬编码 Hex / 零 `!important`。
4. **安全护栏与边界**：严禁触碰纳指 ETF V1 预判算法；Agent 仅拥有只读查询、白名单模块重采自愈与 Webhook 通知权限。

## 3. 放弃的方案与理由

- **方案 B1（引入 LangChain / LangGraph / Python 独立服务 / 向量数据库）**：放弃。违反仓库零依赖与「clone 就能跑」原则，运维复杂度远高于收益；Node 22 原生 `fetch` + `node:sqlite` + ~500 行清晰代码即可实现同等可控闭环。
- **方案 B2（多角色 Multi-Agent 辩论架构）**：放弃。多个 Agent 互相传话会导致延迟翻倍、Token 暴涨与幻觉放大；单智能体调用 26 套确定性策略工具已足够精准且可复现。
- **方案 B3（每分钟定时把全部原始缓存发给 LLM 盯盘）**：放弃。Token 成本不可控且噪声极高；改为纯 JS 0 Token `diffFacts` 哨兵 + 冷却去重，仅对有效跃迁唤醒 LLM。

## 4. 风险与回滚

- **风险 1**：外部 LLM API 不可达、超时或未配置 Key。
  - **缓解**：`llm-client.js` 内置超时、日 Token 上限与确定性规则降级，零报错阻断主服务。
- **风险 2**：新增 CSS/JS 触发 `lint-arch.js`（`esc()` / `!important` / 硬编码 Hex）或破坏旧页/主题页顶栏布局。
  - **缓解**：复用 `window.AppDom.esc` 与 `public/styles/tokens.css` 语义变量，通过 `lint-arch.js` 与 1440×900 / 390×844 双视口浏览器验收门禁。
- **回滚**：所有新增模块均解耦在 `lib/data/`、`lib/ai/`、`server/routes/ai-api.js`、`public/site-ai-drawer.*`，单次 `git revert` 即可无损回滚。
