# Tasks: AI 哨兵三 ETF 监控 Plan、问答气泡样式、图表复盘简报、专业 Prompt 与不落库配置面板

## 阶段一：敏感配置不入库与专业 Prompt
- [x] `lib/config.js` 与 `.env.example`：为全部 AI/IM 项增加 `noDb: true`（新增 `AI_CUSTOM_PROMPT`），读写/保存/备份/历史快照彻底与 SQLite 隔离，启动时自动清理 DB 残留
- [x] `server/routes/ai-api.js`：新增 `GET /api/ai/config`（脱敏）与 `POST /api/ai/config`（仅写 `.env` + `process.env`）
- [x] `lib/ai/agent.js`：升级为分阶段专业量化投研 System Prompt（`BASE_SYSTEM_PROMPT` + `PHASE_PROMPTS.{plan,resolve,digest,ask}` + `AI_CUSTOM_PROMPT`）

## 阶段二：三 ETF 监控 Plan 与图表复盘简报
- [x] `lib/data/fact-snapshot.js`：补齐国泰 513100 / 华夏 513300 / 纳指科技 159509 完整字段（名称、溢价、警戒线、安全余量、V2 预判、申赎状态、国泰-华夏价差）及 `diffFacts` 价差监测
- [x] `lib/ai/autopilot.js`：`runPlan` 生成 `etfWatchPlan` 与三标的机读 `watchRules`；`runDigest` & `getOverview` 生成 `charts` 数据（多空策略矩阵、三 ETF 溢价对比、近 20 日 QQQ×VIX 双线）

## 阶段三：AI 哨兵抽屉 UI 全面升级
- [x] `public/site-ai-drawer.js` & `public/site-ai-drawer.css`：
  - Plan 页签新增「纳指 ETF 三标的监控 Plan」视图，移除测试按钮
  - 复盘简报页签新增四格 KPI 卡 + 3 张纯 SVG 可视化图表（零硬编码 Hex、零 `!important`）
  - 追问 AI 页签升级为「问 / 答」对话气泡流（多轮历史 + 清晰角色区分 + 结论高亮）
  - 新增「5. 配置」专属面板（仅写 `.env` 安全提示 + 企微/DeepSeek 表单 + 内嵌测试企微与测试 DeepSeek 按钮 + 自定义提示词）

## 阶段四：测试、验收、文档同步与发布
- [x] 扩展 `scripts/test-ai-autopilot.js` 验证 `noDb` 不落库隔离、三 ETF Plan、简报图表数据、分阶段 Prompt 与 `/api/ai/config`
- [x] 运行 `node scripts/lint-arch.js` 与全量离线单测 `scripts/test-*.js` 全部通过
- [x] 运行实机接口与双视口 Playwright 浏览器验收（5 个页签全覆盖、0 error、0px 溢出）
- [x] 同步更新 `openspec/specs/components/spec.md`、`lib/component-library.js`、`README.md`、`AGENTS.md`、REQ 验收数据与 OpenSpec 勾选，提交并推送 `origin/main`
