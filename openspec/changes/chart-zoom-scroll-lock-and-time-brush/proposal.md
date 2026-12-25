# Proposal: 共享图表缩放防穿透与底部时间框组件抽取

- **Change ID**：`chart-zoom-scroll-lock-and-time-brush`
- **日期**：2026-12-26
- **状态**：已实现
- **关联 REQ**：[REQ-2026-12-26-共享图表缩放防穿透与底部时间框组件抽取.md](../../../docs/REQ-2026-12-26-共享图表缩放防穿透与底部时间框组件抽取.md)

## 一、为什么做

1. 用户在 QQQ 三策略图及全站其余折线图上使用滚轮缩放时，一旦缩小触及 `×1` 边界，滚轮/触控板惯性会瞬间穿透导致整个页面向下滑走，体验割裂；
2. QQQ 三策略图缺少底部时间框滑块（Time Brush），而站点已有 `UIKit.mountTimeBrush` 却缺少与 `ChartZoom` 双向联动的共享封装，导致各业务模块只能复制胶水代码或直接缺失。

## 二、设计决策

1. **在 `ChartZoom` 共享层一次性修复滚轮穿透**：
   - 增加 `WHEEL_LOCK_MS = 650` 惯性锁：缩放触发后 650ms 内即使回落到 `×1`，依然拦截 `wheel` 默认滚动，避免缩小惯性带跑页面；静止 650ms 后在 `×1` 向下滚轮仍可正常浏览页面（不把用户死锁在图上）；
   - 在 `public/ui-chart.css` 为 `.cz-bound` / `.cz-can-pan` 增加 `overscroll-behavior: contain`。
2. **抽取独立共享组件 `public/core/chart-time-brush.js`**：
   - 暴露 `window.ChartTimeBrush`（同步挂 `window.App.timeBrush`），提供 `sync(host, brushEl, opts)` 与 `clear(host)`，自动对接 `UIKit.mountTimeBrush` 与 `ChartZoom.state(host)`，通过 `baseKey` 自动重建、拖动时防反向覆写；
   - 登记至 `server/html-shell.js` 的 `BASE_JS` 与 `THEMED_POST_JS`，全站旧页与五主题页统一共享。
3. **QQQ 三策略走势图与净值回撤图率先接入**：
   - 在 `public/qqq-top3-strategy.js` 的 `trend` 和 `perf` 两个画布底部加入 `[data-q3s-brush]` 宿主节点并调用 `ChartTimeBrush.sync(...)`，样式复用 `ui-chart.css` 语义 Token，零硬编码 Hex。

## 三、放弃的方案与理由

1. **放弃无条件永久拦截图内所有 `wheel` 事件**：若图处于 `×1` 且用户只是想正常浏览页面，鼠标刚好停在宽幅图表上时会导致页面完全滚不动；采用「缩放惯性 650ms 锁定 + 已放大态（`zoom > 1.001`）锁定」兼顾了防误滑与正常滚页体验。
2. **放弃在 `qqq-top3-strategy.js` 里直接复制 `chandong-signal.js` 的 50 行 `syncTimeBrush`**：违反 `AGENTS.md`「能抽组件绝不复制粘贴」铁律，必须抽成 `public/core/chart-time-brush.js` 单一来源供全站复用。

## 四、风险与回滚

- 仅增量增强 `ChartZoom` 与新增独立 `public/core/chart-time-brush.js`，完全向后兼容所有既有图表；单 commit 独立可随时 `git revert`。
