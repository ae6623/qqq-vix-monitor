# 需求记录：Phase A — 运维自动自愈闭环、m5-state 假陈旧修复与工厂 3D/性能去卡顿

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

> 有 bug 感觉特别卡，而且这个 3d 只剩下圈圈了
> 3. 有一些小 bug 改进，比如如果检测出有问题，比如一键自愈刷新，应该去自动执行；ok 开干，不要询问我，推进

## 二、问题根因

1. `m5-state` 缓存 TTL 仅 2 分钟（`2.5×TTL = 5m`），在休市/周末或无高频轮询时段频繁触发假陈旧告警；`heal_module('m5-state')` 设了 20s 超时而 `getState(true)` 全量回源常超 20s 返回 `stale:true`；事件一旦变 `escalated` 后 `autopilot.js` 永不再自动重试。
2. `/factory` 89 条 SVG 血缘边全开 60fps `stroke-dashoffset` CSS 动画 + 3D Canvas 滚出视口仍在后台 60fps 全分辨率重绘，在 2560px 超宽屏下明显卡顿。
3. Three.js CDN 超时退回零依赖 `createCanvas3DEngine` 后，8 座工位只画了扁平 `ctx.arc()` 圆圈，丢失 3D 工业建筑立体感。

## 三、解决方案

1. **交易时段感知陈旧阈值 & 自动退避自愈闭环**：
   - `lib/data/fact-snapshot.js`：美股/A 股休市或周末时对行情敏感模块放宽陈旧阈值（如 `m5-state` 交易时段 15m、休市 6h），避免非交易时段假报警；
   - `lib/ai/tools.js`：`heal_module` 对 `m5-state` 优先调用轻量快速重建（复用本地已新鲜底仓，超时放宽至 35s），并写入 `data_lineage_runs`（`triggerType: 'ai_auto_heal'`）；
   - `lib/ai/autopilot.js`：新增 `autoHealPendingOpsEvents()`，在哨兵心跳与按需巡检时对 `open`/`escalated` 且到退避间隔（15m → 30m → 60m，最多自动重试 3 次）的白名单 `ops` 告警自动执行自愈刷新，恢复即自动归档 `self_healed`。
2. **去卡顿优化**：
   - `public/data-lineage-graph.{js,css}`：默认关闭全量 60fps 虚线动画（仅在选中 Trace 或单节点直接边 ≤ 24 条时按需流动），增加 CSS `contain: layout style paint`；
   - `public/factory-3d.js`：接入 `IntersectionObserver` + `visibilitychange` 离屏自动停帧、`dpr` 上限 `1.5`、2D 降级限帧 `30fps`。
3. **3D 工厂零依赖立体建筑重绘**：
   - Three.js 加载支持双 CDN 镜像（jsDelivr + BootCDN）与 6s 超时；
   - 重绘 `createCanvas3DEngine`：用原生 3D 透视投影绘制带顶面与左右明暗侧面的 3D 棱柱机柜、圆柱玻璃底仓、发光底座与双环轨道 AI 核心球。

## 四、验收结果

- `node scripts/lint-arch.js`：通过（`escDefs=1/1`、`important=487/487`、`hardcodedHex=2073/2073`）。
- `node scripts/test-ai-autopilot.js`：9/9 PASS；`node scripts/test-data-lineage.js`：5/5 PASS。
- `m5-state` 自愈改为本地优先快速重建（35s 上限）并接入 `data_lineage_runs` 记账；`runMonitorTick()` 新增 `autoHealPendingOpsEvents()` 退避自动重愈；`/factory` 血缘图默认停掉全量 60fps 虚线动画、3D 引擎加入 `IntersectionObserver` 离屏停帧与立体 3D Canvas 建筑模型。
