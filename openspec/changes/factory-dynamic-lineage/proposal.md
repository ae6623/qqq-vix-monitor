# Proposal: DataBus 收口与工厂大脑动态数据依赖流转图（Phase 2 & Phase 3）

- Change ID: `factory-dynamic-lineage`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

将 Phase 1 固化的物理底仓、声明式资产目录与不可篡改运行账本通过统一 DataBus 接入消费侧，并在工厂大脑 `/factory` 提供直观、动态、可点击溯源、可局部重跑的全站数据依赖流转图。

## 2. 设计决策

1. `DataBus.readAsset()` 统一包装质量态（`ok`/`stale`/`missing`），并由 `backfillPhysicalCore()` 零外部请求一次性将既有本地历史收口进 `market_bars` 与 `macro_series`。
2. 4 个新血缘接口统一收口在 `/api/ai/lineage/*`，复用 `ai-api.js` 安全 JSON 校验与白名单重跑边界。
3. 前端抽为共享组件 `SiteDataLineageGraph`（`public/data-lineage-graph.{js,css}`），1:1 容器实宽手写 SVG 5 泳道拓扑，严格使用 `tokens.css` 语义变量。

## 3. 放弃的方案与理由

- **引入 D3.js / Dagre / Cytoscape**：违反零第三方依赖与无构建工具铁律；原生 5 泳道分层布局 + 贝塞尔曲线手写 SVG 轻量、可控、零依赖。

## 4. 风险与回滚

- 独立组件与独立路由，可随时回滚，不影响既有 3D 工厂与业务接口。
