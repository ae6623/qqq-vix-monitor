# Proposal: Phase B — 本地内置 Three.js + AI 指标大脑引擎（QQQ/ETF 预警链路、大盘证据链与报表大脑）

- Change ID: `ai-indicator-brain-core`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

在物理数据底仓基础上建立全站统一的指标大脑引擎，把分散的 10 个 Tab 指标汇聚为 QQQ 与纳指 ETF 双专线可回溯预警链路，并让工厂大脑、AI 哨兵抽屉、报表大脑与企业微信共用同一事实来源；同时按用户授权内置本地 `three.min.js` 彻底解决 3D CDN 退化问题。

## 2. 设计决策

1. 用户明确批准引用 `three.min.js`，落地至 `public/vendor/three.min.js`（由 `server/middleware.js` 原生 Brotli 压缩，约 140KB 瞬时本地加载，并加入 `scripts/lint-arch.js` 忽略 vendor 目录规则避免误扫第三方压缩代码）。
2. `lib/ai/indicator-brain.js` 作为单一事实来源，所有数字 100% 源于 `DataBus` / `buildRetreatRadar()` / `buildWorldState()`，严禁编造数据，严禁修改冻结的 ETF V1 算法。
3. 大盘预警与运维告警严格分轨（`track: 'market' | 'ops'`），保证真实大盘风险永远处于视觉与决策优先级最前排。

## 3. 放弃的方案与理由

- **继续仅靠公网 CDN 拉 Three.js**：在境内网络下极易超时退化，已由用户明确改为本地内置。

## 4. 风险与回滚

- `public/vendor/three.min.js` 不被业务 JS 门禁扫描，不影响 `esc()` 基线；新接口与引擎完全增量，随时可回滚。
