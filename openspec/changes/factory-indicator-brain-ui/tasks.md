# Tasks: factory-indicator-brain-ui (Phase C)

## 1. 共享组件与样式开发
- [x] 创建 `public/indicator-brain.js`（`SiteIndicatorBrain`：QQQ 5 层活体地图、纳指三 ETF 4 层地图、报表大脑总报、大盘可回溯预警中心、一键跳转原 Tab / 血缘溯源 / 追问 AI / 复制 Markdown / 推送企微）
- [x] 创建 `public/indicator-brain.css`（全量使用 `tokens.css` 语义变量，0 `!important`、0 硬编码 Hex，支持 2560 / 1440 / 390 响应式）

## 2. 工厂页与壳层集成
- [x] 更新 `public/factory.html`：新增 `#facBrainMapSection`，前置升级 `#facAlertsSection`（`#facMarketAlertsBody` 优先于 `#facAlertsList`）
- [x] 更新 `public/factory.js`：挂载 `SiteIndicatorBrain` 并在 `#refreshBtn` 时联动刷新
- [x] 更新 `server/html-shell.js`：`PAGE_SHELL['factory.html']` 注入 `indicator-brain.css` 与 `indicator-brain.js`
- [x] 更新 `public/site-config.js`：`RAILS['/factory']` 与 `ANALYTICS_MODULES` 同步新区块

## 3. 组件库与规范同步
- [x] 更新 `lib/component-library.js`、`openspec/specs/components/spec.md`、`scripts/test-component-library.js`（登记第 37 个共享组件 `indicator-brain`）
- [x] 编写 `docs/REQ-2026-12-26-工厂大脑指标活地图与大盘预警中心PhaseC.md` 并填写实测数据
- [x] 同步 `README.md` 与 `AGENTS.md`（保持 `2026-12-26` 单行精简摘要）

## 4. 门禁与多视口浏览器验收
- [x] 通过 `node scripts/lint-arch.js`（0 增量债务）
- [x] 通过离线单测：`test-indicator-brain.js` (5/5)、`test-component-library.js` (10/10)、`test-data-lineage.js` (5/5)、`test-ai-autopilot.js` (9/9)
- [x] Playwright 实测 `/factory`：`1440×900` / `2560×1440` / `390×844` 均 0 console error、0 failed local requests、0px 横向溢出；确认 `Three.js WebGL 3D`、`5` 层 QQQ、`4` 层 ETF、`5` 维总报与 `4` 条大盘可回溯预警正常渲染并完成截图目视验收
