# Tasks：纳指 ETF 走势图复用共享 UIKit 组件并改为纵轴缩放

- [x] 写 REQ 与 openspec proposal/tasks
- [x] 增强 `public/ui-kit.js` `renderCompareChart`：对齐原始值 `dates/values` 模式、`normalize/includeZero/yFormat/valueFormat/tooltipTitle/tooltipRow`、末端标签 `endLabels/labelFontSize`、纵轴缩放 `zoomable`（`[data-ui-zoom]` + `.ui-zoom-val` + `_uiCompareState.yZoom` + `opts.yZoom/onZoomChange`）、`onBrushChange` 回传起止与索引
- [x] 新建 `public/ui-chart.css`（`.ui-chart-*`、`.ui-zoom*`、`.ui-brush*`、`.liq-range` 与 `--ui-chart-*`），删除 `components.css` / `liquidity.css` 旧块
- [x] 全部 16 页加载 `/ui-chart.css`，5 个主题页在 `/etf-peers.js` 前加载 `/ui-kit.js`
- [x] `public/etf-peers.js` 删除自写 SVG/hover/`#etpRangeSvg`/时间范围缩放，改调 `UIKit.renderCompareChart`，新增 `#etpChartRange`（3M/6M/1Y/全部，默认全部 250 日）、`chartYZoom`/`chartBrush` 状态与图例/筛选/排序持久化
- [x] `public/etf-peers.css` 清理 `.etp-zoom*`/`.etp-range*`/`.etp-chart-svg*` 旧样式，映射 `--ui-chart-*` 到 `--etp-*` 并主题化 `.ui-chart-box .chart-tip`
- [x] `scripts/verify-ui.js` 断言改为 `.ui-chart-svg`/`.ui-chart-line`/`.ui-brush`/`#etpChartRange`/`[data-ui-zoom]`/`.ui-zoom-val`/250 日副标题
- [x] Playwright 实测桌面 1440×900 与手机 390×844：纵轴缩放倍率变化但日期不变、3M 日期按钮与时间轴拖拽、悬停 tooltip、图例聚焦、筛选器、无溢出、console error 0
- [x] 更新 `components` / `etf-themed` / `testing` 规范与 README / AGENTS 顶部更新说明
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 语义化 commit 并 push
