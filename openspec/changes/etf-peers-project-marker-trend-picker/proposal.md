# Proposal：纳指 ETF 预测图标记竖线、相遇后趋势与独立标的筛选

- 日期：2026-12-18
- 状态：已实现

## 一、背景

用户针对追赶预测图提出三点：
1. 触底/触顶/相遇标记只有点位和文字，没有日期竖线，看不出落在哪一天；
2. 两两预测卡和标记悬停没有说明相遇/交叉后怎么走、趋势是什么；
3. 主走势图与预测图共用一套「选择显示标的」筛选，耦合后一方隐藏会连带影响另一方，后续扩展麻烦，应每张折线图各一套。

## 二、方案

1. 共享 `UIKit.renderCompareChart` 的 `opts.markers` 为每个标记增加贯穿绘图区的日期竖线 `.ui-chart-marker-line`（同色 `--ui-chart-marker-color`、虚线、`pointer-events:none`），随自适应画布高度 `H` 延伸；导出 `resolveCompareWindow` 复用日期窗口计算。
2. `etf-peers.js` 的 `analyzePair` 增加相对趋势与 20 日相对幅度，两两卡新增「相遇后趋势」行（`.v.trend`），标记 `<title>` 追加「后续 …」摘要，口径说明同步更新。
3. 显隐状态拆成 `chartHidden` 与 `projHidden`，通用 `pickerHtml/syncPickers` 生成并同步主图 `#etpChartPicker` 与预测图 `#etpProjPicker` 两套筛选器；主图只接收 `allSeries.filter(!chartHidden)`，预测图始终接收全部 `allSeries` 再按 `projHidden` 过滤；事件按 `.etp-picker[data-picker]` 分流，主图只重绘主图，预测图只重绘预测图。
4. `verify-ui.js` 增加双筛选器摘要/默认全选、两两卡「相遇后趋势」、标记竖线数量断言；同步更新 specs、README、AGENTS 更新说明。

## 三、放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只在标记文字旁加日期文本，不加竖线 | 密集点位文字已叠放，无法一眼对应到横轴位置；用户明确要求竖线 |
| 竖线只画从圆点到绘图区顶部/底部一小段 | 事件在图中部时仍难与横轴/日期对应；贯穿绘图区才易读 |
| 相遇后趋势只写在图例或底部总说明 | 用户问「相遇后怎么着呢」，信息要落到每一组两两预测卡和标记悬停上，不能只给通用口径 |
| 复用同一筛选状态但预测图忽略主图隐藏 | 预测图仍无独立入口，后续扩展仍受主图状态影响；显式拆两套状态与两个 picker 才彻底解耦 |
| 预测图只保留主图所选标的的子集（当前行为） | 正是用户指出的耦合问题：隐藏主图标的会连带让预测图消失 |
| 为预测图单独复制一套筛选器实现 | 违背单一来源；应把现有 picker 抽成通用 `pickerHtml/syncPickers`，仅数据状态与重绘回调不同 |

## 四、风险与回滚

- 风险：两套表格/折线数量变化可能让两两卡与趋势芯片重新渲染，已通过 Playwright 实测核心 3 只 / 取消全部 / 恢复 / 预测图取消 3 只，均只影响对应图表；手机端预测区头部新增筛选器需换行，已设 `.etp-project-controls` 全宽左对齐并实测无横向溢出。
- 回滚：删除 `.ui-chart-marker-line` 渲染与样式、`postTrend*` 字段与卡片行、恢复单一 `chartHidden` 与单个 `#etpChartPicker`，撤销 `verify-ui.js` 对应断言与规范更新。

## 五、验收 / 关联

- 见 `docs/REQ-2026-12-18-纳指ETF预测图标记竖线趋势与独立筛选.md`
- 规范：`openspec/specs/etf-themed/spec.md`、`components/spec.md`、`testing/spec.md`
