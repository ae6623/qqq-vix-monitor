# Proposal: Phase A — 自动自愈闭环、m5-state 假陈旧修复与工厂 3D/性能去卡顿

- Change ID: `factory-autoheal-and-perf`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

先清除影响日常体验的 3 个直接痛点：假陈旧死循环不自动重愈、`/factory` 2560px 卡顿、Three.js 降级只剩扁平圆圈，为后续 Phase B/C 指标大脑与大盘预警中心腾出干净、丝滑的运行环境。

## 2. 设计决策

1. `fact-snapshot.js` 采用时段感知动态陈旧阈值（`session === 'weekend' || session === 'pre_cn'` 放宽），避免休市刷屏。
2. `autopilot.js` 新增 `autoHealPendingOpsEvents()`，对可自愈 `ops` 告警做有界指数退避自动重愈（防死循环打爆上游）。
3. `factory-3d.js` 离屏停帧 + 重绘真立体 3D 透视建筑（纯 Canvas 零依赖），彻底告别扁平圆圈。

## 3. 放弃的方案与理由

- **把 Three.js 完整打包进仓库 `public/vendor/`**：Three.js 压缩包超 650KB 会膨胀仓库且违背零第三方依赖精神；优化双 CDN + 升级内置零依赖 3D-Canvas 立体建筑最轻量可靠。

## 4. 风险与回滚

- 自动重愈有 3 次上限与 15m/30m/60m 退避保护，不会引发上游限流；独立 commit 随时可回滚。
