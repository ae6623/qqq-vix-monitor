# Tasks: 共享图表缩放防穿透与底部时间框组件抽取

- [x] **T1** 修复 `public/chart-zoom.js` 滚轮缩放穿透（新增 650ms 缩放惯性锁 `WHEEL_LOCK_MS`、标记 `.cz-bound`），并在 `public/ui-chart.css` 增加 `overscroll-behavior: contain`
- [x] **T2** 抽取共享组件 `public/core/chart-time-brush.js`（`window.ChartTimeBrush` / `window.App.timeBrush`），封装 `UIKit.mountTimeBrush` ↔ `ChartZoom` 四向双向联动与生命周期管理，接入 `server/html-shell.js`（`BASE_JS` + `THEMED_POST_JS`）
- [x] **T3** 在 `public/qqq-top3-strategy.js`（走势图 `trend` 与净值回撤图 `perf`）接入 `ChartTimeBrush` 底部时间框组件，补全 CSS 适配（纯语义变量，零硬编码 Hex）
- [x] **T4** 编写离线单测 `scripts/test-chart-time-brush.js` 验证滚轮惯性锁逻辑与时间框 ↔ `ChartZoom` 双向索引换算，并跑通全量单测与 `node scripts/lint-arch.js`
- [x] **T5** 更新 REQ 验收数据、勾选 tasks、同步 `proposal.md` 状态并 commit + push
