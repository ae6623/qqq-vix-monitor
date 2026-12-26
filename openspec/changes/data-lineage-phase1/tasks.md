# Tasks: 数据底仓物理固化 Phase 1

- [x] `lib/db.js` 新增 5 张物理表（`market_bars` / `macro_series` / `data_assets` / `data_lineage_runs` / `data_asset_versions`）与对应 CRUD/清理方法
- [x] 新增 `lib/data/catalog.js`：登记全站 L0–L4 资产定义、Schema 与 DAG 依赖边，实现 Kahn 环检测与上下游影响面查询
- [x] 新增 `lib/data/lineage.js`：实现 `trace_id`、`runAsset`、`recordKvWrite`、关键摘要 Diff、`syncCatalogState`、`getLiveGraph`、`getAssetDetail`、`getTraceTimeline`
- [x] 接入 `lib/kv-cache.js` 与 `lib/data/market-hub.js` 自动记录物理流转账本与 `market_bars` 同步
- [x] 新增 `scripts/test-data-lineage.js` 离线单测并跑通 `lint-arch.js` 与全量 `scripts/test-*.js`
- [x] 回填 REQ 验收数据、勾选 OpenSpec，语义化提交并推送
