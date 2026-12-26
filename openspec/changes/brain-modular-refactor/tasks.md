# Tasks: brain-modular-refactor

## 1. 服务端大脑模块化拆解（`lib/ai/brain/*` + `lib/ai/autopilot-rules.js`）
- [x] 创建 `lib/ai/brain/shared.js`（统一数学/格式化/统计工具，消除 3 处重复）
- [x] 创建 `lib/ai/brain/chains.js`、`alerts.js`、`report.js` 并重构 `lib/ai/indicator-brain.js` 为薄门面
- [x] 创建 `lib/ai/brain/macro-regime.js`、`contagion.js`、`allocator.js` 并重构 `lib/ai/cio-desk.js` 为薄门面
- [x] 创建 `lib/ai/brain/quant-indicators.js`、`quant-alerts.js` 并重构 `lib/ai/quant-radar.js` 为薄门面
- [x] 创建 `lib/ai/autopilot-rules.js` 拆离 0-Token 规则模板与图表构建，瘦身 `lib/ai/autopilot.js`

## 2. 前端大脑模块化拆解（`public/modules/brain/*` + 统一壳层注入）
- [x] 创建 `public/modules/brain/brain-{shared,chains,cio,report,alerts}.js` 并重构 `public/indicator-brain.js` 为薄门面
- [x] 更新 `server/html-shell.js`（`PAGE_SHELL['factory.html'].js` 声明注入顺序）与 `lib/component-library.js`

## 3. 门禁、全量回归测试与文档闭环
- [x] 运行 `node scripts/lint-arch.js` 与 5 套大脑/组件离线单测（`test-quant-radar`、`test-cio-desk`、`test-indicator-brain`、`test-ai-autopilot`、`test-component-library`）
- [x] Playwright 多视口实测 `/factory`（1440×900 / 2560×1440 / 390×844），验证全部 4 个 Tab 切换、预警中心与 0 console error / 0px 溢出
- [x] 回填 REQ 前后行数对比与验收数据、勾选 tasks、proposal 置已实现、同步 `README.md` 与 `AGENTS.md`，语义化提交并 push
