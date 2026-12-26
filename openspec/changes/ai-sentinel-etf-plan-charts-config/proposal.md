# Proposal: AI 哨兵三 ETF 监控 Plan、问答气泡样式、图表复盘简报、专业 Prompt 与不落库配置面板

- Change ID: `ai-sentinel-etf-plan-charts-config`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

1. **盯盘核心标的补齐**：用户核心关注国泰纳指（513100）、华夏纳指（513300）、景顺纳指科技（159509）三者的溢价博弈与联动态势，Plan 必须把三标的作为一等公民独立展示并生成机读规则。
2. **敏感配置绝不入库防泄漏**：本项目开源且提供 SQLite 备份与种子机制，企业微信 Webhook 和 DeepSeek API Key 等敏感信息严禁写入 `dashboard.db` 或历史快照 JSON，只允许写入被 `.gitignore` 忽略的本地 `.env` 与进程环境变量。
3. **提升抽屉可用性与信息密度**：
   - 将「测试企微推送」「测试 DeepSeek」迁入专属「5. 配置」页签，避免污染 Plan 操作区；
   - 「4. 追问 AI」改为清晰的“问/答”气泡对话流；
   - 「3. 复盘简报」增加 3 张纯 SVG 可视化图表（多空策略矩阵、三 ETF 溢价 vs 天花板、近 20 日 QQQ×VIX 双线走势）；
   - 为 LLM 编写分阶段专业量化投研 System Prompt + 自定义提示词支持。

## 2. 设计决策

1. **`noDb: true` 强隔离层**：在 `lib/config.js` 的 `SCHEMA` 引入 `noDb: true` 标记，覆盖所有 AI/IM 配置项；写入/读取/备份/历史快照全链路绕开 SQLite 与 `config-history`，并在启动初始化时主动清理 DB 中可能残留的旧值。
2. **零依赖原生 SVG 简报图**：图表直接消费本地 SQLite `daily_closes` 与 `WorldState` 缓存，零新增网络请求、零图表库、纯 `tokens.css` 语义变量（零硬编码 Hex、零 `!important`），满足 `lint-arch.js` 门禁。
3. **分阶段 Prompt 模板**：在 `lib/ai/agent.js` 维护 `BASE_SYSTEM_PROMPT` + `PHASE_PROMPTS.{plan,resolve,digest,ask}` + `AI_CUSTOM_PROMPT` 动态拼接，无 Key 时依然保持 0 Token 规则引擎。

## 3. 放弃的方案与理由

- **方案 B：在全站设置弹窗里混放测试按钮而不给 AI 哨兵建独立配置页签**
  - 放弃理由：用户查看 AI 哨兵时来回切弹窗体验割裂，且独立配置页签能直观展示“仅 .env 不落库”安全隔离、实时连通测试与自定义 Prompt。
- **方案 C：给 DB 里的配置项做对称加密后再存 SQLite**
  - 放弃理由：加密密钥本身仍需放在 `.env` 或环境变量里，反而增加复杂度；直接不写入 DB、仅存 `.env`（`.gitignore` 忽略、0600 权限）更彻底、审计成本最低。
- **方案 D：引入外部图表库（ECharts / Chart.js）渲染简报图表**
  - 放弃理由：违反项目「零第三方依赖、手写 SVG」铁律。

## 4. 风险与回滚

- **风险**：原有 `lib/config.js` 测试或调用方若期待普通配置仍双写 DB 需保持不变；新增 CSS 不能触发 `lint-arch.js` 的 Hex 或 `!important` 阈值。
- **缓解**：仅 AI/IM 项标记 `noDb: true`，其他数据源/端口配置行为完全不变；全部新 CSS 严格使用 `var(--c-*)` / `var(--tc-*)`；单 commit 提交，可随时 `git revert`。
