# Tasks: Phase A — 自动自愈闭环、m5-state 假陈旧修复与工厂 3D/性能去卡顿

- [x] `lib/data/fact-snapshot.js`：交易时段感知动态陈旧阈值，消除休市/周末 `m5-state` 假陈旧
- [x] `lib/ai/tools.js`：优化 `heal_module('m5-state')` 轻量刷新与 35s 超时，并将自愈结果写入 `data_lineage_runs`
- [x] `lib/ai/autopilot.js`：新增 `autoHealPendingOpsEvents()` 自动退避重愈闭环并接入 `runMonitorTick()`
- [x] `public/data-lineage-graph.{js,css}`：默认关闭全量常驻 60fps 虚线动画，仅聚焦/Trace 按需流动，加 `contain` 隔离重绘
- [x] `public/factory-3d.js`：离屏 `IntersectionObserver` + `visibilitychange` 停帧、`dpr ≤ 1.5`、双 CDN 镜像，并重绘 `createCanvas3DEngine` 为立体 3D 工业建筑/圆柱仓/双环大脑球
- [x] 跑通 `lint-arch.js` 与全部核心单测，回填 REQ/OpenSpec 并提交推送
