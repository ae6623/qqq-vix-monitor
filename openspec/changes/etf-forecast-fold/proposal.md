# 提案：折叠未来一周逐日预测列表/预测区间图，并将两两组合归入折叠的「多标的追赶与交叉预测」

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-20-未来一周预测折叠与两两组合归并.md`

## 为什么做

1. 未来一周核心 ETF 逐日预测列表（15 格 + 汇总行）、预测区间图、两两组合卡默认常显，页面被拉得很长；用户只需要默认看到预测结论（方向一览 + 点位对照折线），其余明细希望折叠起来按需展开。
2. 两两组合（追平时间最短、再相遇概率优先）属于「多标的追赶与交叉预测」的结论，却排在整块未来一周预测区之后，语义与视觉都被割裂；用户要求挪到「多标的追赶与交叉预测」下面作为同一整体，并整体折叠。

## 设计决策

1. **统一用原生 `<details class="etp-fold">`** 作为折叠基类，共享 summary/提示胶囊/箭头/`[open]` 文案切换样式；`#etpWeekMore` 同步改用同一基类，删除重复样式。
2. **默认全部收起**：`#etpProjectFold`、`#etpWeekTableCard`、`#etpWeekChartFold` 初始均不带 `open`；展开状态保存到模块状态变量，重绘（15 分钟刷新 / 排序 / 重算）后按状态回写，不丢用户展开状态。
3. **两两组合与追赶预测同折叠**：`#etpProjectFold` 内含标题、控制、`#etpProjForecast`、`#etpProjectTrends`、`#etpProjectBody`、两两组合 note + `#etpProjectPairs`、口径 foot；`#etpWeekForecast` 移出折叠体、紧随其后（仍在 `#etpProject` 内），保证预测结论卡默认可见。
4. **列表与区间图两级折叠**：列表卡 `#etpWeekTableCard` 为外层折叠；区间图 `#etpWeekChartFold` 为内层折叠（默认收起），点击表格行/格仍自动展开区间图并联动聚焦/固定；`#etpWeekChartToggle` 保留为区间图折叠的 summary id。
5. 不引入 JS 自定义折叠：`toggle` 事件在 root 上以 capture 阶段监听同步状态（`toggle` 不冒泡），原生可访问性（键盘 Enter/Space、`open` 属性）自动获得。

## 放弃的方案

- **只用 CSS `hidden` + 自写按钮**：需要自行维护 aria、键盘、状态回写，且与 `#etpWeekMore`、每日复盘已有 `<details>` 风格不统一。
- **用 `<details>` 但折叠内容懒渲染**：区间图/两两组合依赖 `paintProjection` 与 `updateWeekChartDom` 的计算（scrollWidth、SVG viewBox 宽度依赖布局宽度），在 `display:none` 状态下测量宽度会得到 0 导致图表尺寸错误；因此保持内容先渲染在 DOM 中、由原生 details 隐藏，展开时已有正确宽度（闭合时图表只在点击/cell 点击后按需渲染，`#etpWeekChartPanel` 仍初始为空）。
- **把整块 `#etpProject`（含未来一周预测区）整体折叠**：会隐藏用户明确认为「最重要的」预测结论点位对照图，与需求相悖；因此只折叠追赶预测+两两组合，未来一周预测区保留在折叠外。
- **改写 `verify-ui.js` 现有选择器/断言**：不必要；仅新增折叠行为，保留 `#etpProjectPairs`、`#etpWeekChartToggle` 等既有 id/类名。

## 风险与回滚

- 风险：折叠状态未同步导致刷新后收起/展开被重置；`#etpWeekTable` 不可见时点击测试超时；`display:none` 下图表宽度测量为 0。分别用状态变量回写、Playwright 先展开再交互、保留初始渲染结构规避。
- 回滚：还原 `public/etf-peers.js`（`render` 模板、`paintWeekForecast`、`updateWeekChartDom`、toggle 监听）与 `public/etf-peers.css`（`.etp-fold` 及删除的旧规则）即可，无服务端/存储变更。
