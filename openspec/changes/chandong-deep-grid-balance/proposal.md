# Proposal：禅动双栏深度拆解均衡排布

- change-id：`chandong-deep-grid-balance`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

`/m5` 禅动模块深度拆解区左右两列内容高度差异大（1440px 实测 635px vs 1769px），用户截图反馈左侧大面积空白。根因是固定把 5 张卡片分到两个独立列容器，无法随内容高度自适应。

## 设计决策

1. **CSS 多列均衡替代固定双列栈**：`.cd-deep-grid { columns: 2; }` + 卡片 `break-inside: avoid`，由浏览器按卡片实际高度自动分配到两列，5 张卡片保持单一 DOM 顺序；窄屏 `columns: 1` 自然回到原移动端顺序。
2. **卡片不可拆分**：每张 `.cd-card` 设置 `break-inside: avoid` 与 `width: 100%`，防止表格/图表卡被拆成半张或列宽异常。
3. **删除 `.cd-col-stack` 与对应列容器**：避免保留两套布局实现，共享组件内只留一套结构。

## 放弃的方案

- **放弃手工把「回测」从左/右列互换或三三分组**：不同标的回测样本数、信号流水条数、风险项数量都会变化，固定分组仍会在某些标的出现明显空白，违反组件自适应原则。
- **放弃 JS 测量高度后动态分配列**：需监听 ResizeObserver/折叠/数据刷新反复重排，复杂度高且与 CSS 布局重复；CSS multi-column 原生完成均衡。
- **放弃 `align-items: stretch` 仅拉长左列背景**：卡片会被拉出大段内部空白，未解决视觉空白问题。
- **放弃让左列 `position: sticky`**：仅改变滚动行为，静态截图中空白依旧。

## 风险与回滚

- 风险：CSS 多列在极窄屏或旧浏览器不支持 `break-inside` 时可能拆卡。已设置 `-webkit-column-break-inside/page-break-inside` 并在 `≤1080px` 强制 `columns: 1`；目标浏览器为本机/线上现代 Chromium。
- 风险：卡片 DOM 顺序在桌面变为先填充左列再填充右列（左列可能包含天梯卡），阅读顺序与旧布局不同但更均衡；窄屏顺序不变。
- 回滚：还原 `public/chandong-signal.js` 的 `analysisLayoutHtml` 与 `public/chandong-signal.css` 的 `.cd-deep-grid/.cd-col-stack` 段落，并回退文档/规范改动。
