# Tasks: wallstreet-cio-brain-linkage

## 1. 华尔街 CIO 跨市场联动核心引擎
- [x] 创建 `lib/ai/cio-desk.js`：实现宏观四象限政体时钟、5 条跨市场暗线传导雷达、机构级统一配仓合成器（Vol-Target + 撤退帽 + 双账户指令）与双向翻转/四情景双杀压力测试矩阵
- [x] 集成至 `lib/ai/indicator-brain.js`：输出 `cioDesk`、将高危暗线告警注入 `marketAlerts[]`、升级 `executiveReport` Markdown 研报
- [x] 集成至 `lib/ai/autopilot.js`：`ruleAnswerQuestion()` 支持宏观政体、跨市场暗线、统一配仓与压力测试追问

## 2. 工厂大脑前端可视化集成
- [x] 升级 `public/indicator-brain.js` 与 `public/indicator-brain.css`：新增「🏛️ 华尔街 CIO 决策台」Tab 与顶栏政体/敞口摘要胶囊（0 `!important`、0 硬编码 Hex、0 重复 `esc()`）
- [x] 同步 `lib/component-library.js` 与 `openspec/specs/components/spec.md` 中 `indicator-brain` 组件能力描述

## 3. 测试、验收与文档闭环
- [x] 新增离线单测 `scripts/test-cio-desk.js` 并跑通全部相关单测与 `node scripts/lint-arch.js`
- [x] Playwright 多视口实测 `/factory`（1440×900 / 2560×1440 / 390×844），验证 CIO 决策台 Tab、4 象限、5 暗线、统一配仓、压力测试与大盘预警联动，截图目视验收
- [x] 回填 REQ 实测数据、勾选 tasks、将 proposal 状态置为已实现、同步 `README.md` 与 `AGENTS.md`（保持 `2026-12-26` 单行），语义化提交并 push
