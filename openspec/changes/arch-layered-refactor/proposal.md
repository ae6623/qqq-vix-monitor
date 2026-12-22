# 提案：现代化组件化架构分层重构

- change-id：`arch-layered-refactor`
- 状态：已实现
- 日期：2026-12-22
- 基线 commit：`1064dcd`（Tab 模块重组完成后）
- 输入方案：`docs/ARCH-2026-12-22-现代化架构重构技术方案.md`

## 为什么做

`server.js` 单文件混合路由/运维/算法/M5 状态构建，接口样板重复；前端旧页 HTML 手动同步共享资源、页面脚本重复定义工具函数、ETF 巨型 IIFE 与主题页内联代码通过全局函数双向耦合。需要在不改任何算法、接口契约、视觉与交互的前提下分层重构，使每层职责清晰、单一事实来源、可渐进迁移与回滚。

## 设计决策

1. **零构建、零依赖、IIFE + `window.*` 命名空间**：不引入 ESM/打包器/框架/Web Components。
2. **服务端分层**：`server.js` 只做入口与重启握手；`server/middleware.js` 提供 `send/readJsonBody/etagOf/serveFile/createCachedJsonRoute`；`server/routes/*` 按运维/波动率-M5/市场数据/页面分组，保持原路由匹配顺序；`lib/m5-state.js` 整块搬移 `buildState`/`fallbackState`/`getState` 与相关抓取解析；`server/scheduler.js` 原样搬移启动预热与定时刷新。
3. **接口零语义改动**：每个缓存路由的 key 生成函数逐字搬移；`createCachedJsonRoute` 仅封装原样板，不改状态码、`Content-Type`、`Cache-Control`、错误体。
4. **前端 Core 基建**：`public/core/app-runtime.js`（事件总线 + 组件注册表）、`public/core/dom-utils.js`（`$`/`esc`/`fmt*`/`toneCls` 唯一实现，挂回 `UIKit`）、`public/core/api-client.js`（fetch 去重/缓存/force）；旧页逐步接入，保留全部既有全局 API。
5. **HTML 壳层注入**：`server/html-shell.js` 按页面清单生成公共 `<link>`/`<script>`，旧页 HTML 保留 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->` 占位；输出与当前手写标签逐项一致。
6. **样式**：`public/styles/layers.css` + `tokens.css` 分层 token，`themes.css` 的 `!important` 分批收敛，以计算样式对比防回归；`etf-peers.css` 中全站折叠节点样式与 token 拆出为 `public/site-fold.css` 单一来源，非 ETF 旧页不再加载 `etf-peers.css`。
7. **ETF 模块拆分**：按职责拆子模块，薄门面保留既有全局函数/对象兼容导出 —— `etf-peers.js` 抽出 `public/modules/etf-peers/peers-utils.js` 并保留 `window.EtfStackChart` / `window.refreshEtfPeers` / `window.repaintEtfPeers` / `window.setEtfPeersPrefix`；`etf.js` 拆为 `public/modules/etf/etf-{format,render,forecast,kill5d,charts}.js` + 279 行门面，渲染函数全部改为显式传参（`state/activeCardCode/activeSrCode/showQqq/qqqHist/...`）不再读页面私有闭包，`etf.js` 渲染后广播 `data:updated` 并注册 `App.registry` 组件 `etf-page`（`viewport:resized` 重绘）；算法/几何/防重叠原样搬移。
8. **主题页**：内联 `<style>`/`<script>` 外置为同目录同步文件，保持加载位置与执行时序；共享层迁入 `App.bus`/`App.api`。

## 放弃的方案

- **Vite/esbuild/TypeScript**：违反零依赖、零构建硬约束。
- **全量 `<script type="module">`**：破坏 16 页同步 IIFE 与主题页内联脚本时序。
- **Web Components / Shadow DOM**：阻断全局主题 token 与既有选择器。
- **一次性重写主题页或 ETF 模块**：不可控、无法独立验收回滚，必须渐进外置与拆分。
- **重写/优化任何算法或图表几何**：超出重构范围，明确冻结。

## 风险与回滚

- 风险：路由顺序变化导致匹配差异 → 用 `scripts/arch-baseline.js` 在改动前后比对 24 接口 + 3 桥接的字段/类型/状态码/ETag 行为；路由分发保持原顺序。
- 风险：脚本时序变化 → 所有拆分保持同步 `<script>` 顺序与 `window.*` 全局导出；逐页 Playwright 冒烟。
- 风险：CSS 层叠变化 → 计算样式基线对比后再动 `!important`。实验证明一次性移除 `themes.css` 325 处 `!important` 会造成 48 条基线中 26 条差异，因此本期保留 `themes.css` 原样，仅引入 `layers.css`/`tokens.css` 并在后续按规则分批迁移（每批必须计算样式 0 diff）。
- 回滚：每个 Phase 独立 commit，可单独 revert，无数据/算法迁移。

## 实施结果

- 2026-12-22：Phase 0–6 完成；Phase 3 的 `themes.css` `!important` 收敛按风险节评估后暂缓保留原文件（分批迁移）；详细验收数据见 `docs/REQ-2026-12-22-架构分层重构.md`。
