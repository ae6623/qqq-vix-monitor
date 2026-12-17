# Proposal：默认主题宽度拉满（default-theme-full-width）

- change-id：`default-theme-full-width`
- 日期：2026-12-18
- 状态：已实现

## 背景

默认主题（旧页无 `data-theme`）内容容器与共享顶部栏被 `max-width: 1440px` 限制，宽屏下无法铺满视口。

## 设计决策

- 在单一来源 `public/styles.css` 将 `.wrap` 的 `max-width` 改为 `none` 并 `width:100%`。
- 在共享 `public/site-header.css` 将 `.topbar.site-header`、`.ticker.site-header` 同步 `max-width:none; width:100%`，使 16 页顶部与内容区左右对齐且铺满。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只在默认主题下写 `html:not([data-theme]) .wrap` 特判 | 顶部栏仍被 1440 限制，且主题页/旧页容器宽度口径不一致；直接去掉共享上限更简单一致。 |
| 给每页内联样式覆盖宽度 | 违反共享组件/单一来源约定。 |

## 风险与回滚

- 风险：超宽屏内容拉伸；列表/栅格本身为流式布局，无固定宽度溢出。
- 回滚：恢复 `public/styles.css` 与 `public/site-header.css` 中的 `max-width: 1440px`。
