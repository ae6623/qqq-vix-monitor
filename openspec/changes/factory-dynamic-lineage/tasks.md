# Tasks: DataBus 收口与工厂大脑动态数据依赖流转图（Phase 2 & Phase 3）

- [x] 新增 `lib/data/data-bus.js`（受控 `readAsset` + 本地零请求 `backfillPhysicalCore`）并接入 `server/scheduler.js` 与 `lib/strategies/retreat-radar.js`
- [x] 扩展 `scripts/lint-arch.js` 加入 `DataCatalog.validateDag()` 无环静态门禁
- [x] 在 `server/routes/ai-api.js` 新增 `/api/ai/lineage/{graph,asset,runs,run}` 四个接口
- [x] 新增共享组件 `public/data-lineage-graph.{js,css}` 并接入 `public/factory.html`、`public/factory.js`、`server/html-shell.js`、`public/site-config.js`
- [x] 同步登记 `lib/component-library.js`（第 36 组件）、`openspec/specs/components/spec.md` 与 `scripts/test-component-library.js`
- [x] 运行架构门禁、全量相关离线单测与 Playwright 三视口（1440/2560/390）实测并复核截图
- [x] 同步 README/AGENTS 与归档文档，语义化提交并推送
