# Proposal：纳指 ETF 走势图复用共享 UIKit 组件并改为纵轴缩放

- change-id：`etf-peers-chart-shared-yzoom`
- 日期：2026-12-18
- 状态：已实现

## 背景

用户在 `1f5a102` 后纠正：「缩放不是缩放的时间范围，是缩放的折线图，防止折线图太接近，所以放大缩小，这个 60 日范围太小了，所以通过日期进行扩展，你看其他的图表组件下面的日期扩展怎么做的，拿过来就是了，他们不是同一个组件吗，怎么又在硬编码？？？？」

上一版把 `+/−` 实现成可见日期范围缩放，并自写了 `#etpRangeSvg` 迷你日期范围图、hover 与 SVG 绘制；而共享 `UIKit.renderCompareChart` 已内置底部时间轴滑块 `mountTimeBrush`，商品/离火/纳指 ETF 对比等图表均复用它。本次修正缩放语义并统一到共享组件。

## 设计决策

1. **纵轴缩放**：`UIKit.renderCompareChart` 增加 `zoomable`，工具栏 `.ui-chart-tools` 渲染 `[data-ui-zoom="in|out|reset"]` 与 `.ui-zoom-val`（`×N`，档位 `[1,1.5,2,3,4,6,8]`）；以可见区间中点为轴，按 `half / yZoom` 收窄纵轴上下界，不改变日期范围；缩放状态存容器 `_uiCompareState.yZoom`，支持 `opts.yZoom` 初始值（容器重建后保持）与 `onZoomChange` 回调。
2. **日期范围复用共享组件**：`renderCompareChart` 支持 `opts.dates` + series `values` 对齐原始值模式（`normalize:false`、`includeZero:false`、`yFormat/valueFormat/tooltipTitle/tooltipRow`），继续用内建 `mountTimeBrush` 渲染 `.ui-brush` 时间轴滑块，并通过 `onBrushChange(d0,d1,s,e,total)` 回传起止；ETF 模块只在上方用 `.liq-range` 提供 3M/6M/1Y/全部 按钮（对应 `rangeMonths` 或全量），默认 `0` = 全量 250 个交易日。
3. **样式单一来源**：新建 `public/ui-chart.css` 承载 `.ui-chart-*`、`.ui-chart-tools`、`.ui-zoom*`、`.ui-brush*`、`.liq-range` 基础样式与 `--ui-chart-*` 变量；删除 `components.css` 的 `.ui-brush` 块与 `liquidity.css` 的 `.liq-range` 块；全部 16 页加载该样式，5 个主题页补充加载 `/ui-kit.js`（在 `etf-peers.js` 前）。
4. **ETF 模块薄封装**：`etf-peers.js` 删除自写 SVG 绘制、hover、`#etpRangeSvg`、时间范围缩放状态与事件；`paintChart()` 只组装 series/opts 调用 `UIKit.renderCompareChart`；`#etpChartRange` 日期按钮、图例显隐、筛选器、指标 Tab、hover 聚焦与 `chartYZoom`/`chartBrush`/`chartRangeMonths` 状态保留；`etf-peers.css` 仅保留 `--ui-chart-*` → `--etp-*` 映射、图例/筛选器/表格样式与 tooltip 主题化。
5. **验收脚本**：`verify-ui.js` 断言共享组件 DOM（`.ui-chart-svg`、`.ui-chart-line >= 10`、`.ui-brush` 起止日期）、`.liq-range` 4 按钮默认「全部」、副标题 `显示 250/250 个交易日`、`[data-ui-zoom] >= 3` 与 `.ui-zoom-val` 倍率格式。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 继续在 `etf-peers.js` 自写 SVG、hover 与 `#etpRangeSvg` 日期范围图 | 共享 `UIKit.renderCompareChart` 已提供相同能力与底部时间轴滑块，继续自写属于硬编码/重复实现，违反架构铁律；用户明确指出「他们不是同一个组件吗」。 |
| 保留 `+/−` 调整日期范围（时间缩放） | 用户明确缩放是「缩放折线图、防止折线图太接近」；日期不够用应由后端 250 日扩展 + 共享时间轴滑块 / 3M/6M/1Y/全部 按钮解决。 |
| 纵轴缩放改成交互式拖框、滚轮缩放或改变日期区间 | 拖框/滚轮交互复杂且手机端差；改变日期区间无法解决同一日期内多条折线纵向贴近的问题。 |
| 引入第三方图表库（ECharts 等） | 违反零第三方依赖与手写 SVG 约定。 |
| 只为 ETF 页单独写一份图表样式或不改旧页/主题页 asset 引用 | 共享组件被旧页对比图共用，样式/脚本必须在 16 页统一加载，否则出现第二套 CSS 与主题页缺失组件。 |
| 把纵轴缩放状态只放 DOM 全局变量、排序重建后丢失 | 用户要求缩放/区间在指标、筛选、排序、刷新后保持；通过 `chartYZoom` + `opts.yZoom`/`onZoomChange` 与 `chartBrush` 索引持久化。 |

## 风险与回滚

- 风险：`renderCompareChart` 被多个旧页调用，新增参数默认值保持旧行为（`normalize:true`、`includeZero:normalize`、`zoomable:false`、`showLegend` 默认 false、`endLabels:false`），旧调用方不传新参数时渲染逻辑等价；仍需全矩阵回归（16 页）。
- 风险：`ui-chart.css` 从 `components.css`/`liquidity.css` 移出公共块，若漏加载页面会丢失滑块/范围按钮样式；已为全部 16 页统一引入并跑 `verify-ui.js` 32/32。
- 回滚：本 change 服务端零改动；可 `git revert` 单个 commit 恢复上一版前端绘制/样式与脚本断言（保留 250 日后端与缓存键）。

## 相关文档

- `docs/REQ-2026-12-18-纳指ETF走势图纵轴缩放与共享组件.md`
- `openspec/changes/etf-peers-chart-shared-yzoom/tasks.md`
- 上一版历史：`openspec/changes/etf-peers-chart-range-zoom/`（后端 250 日保留，前端缩放/范围图方案被本 change 修正）
