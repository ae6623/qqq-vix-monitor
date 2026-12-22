# 任务：现代化组件化架构分层重构

## Phase 0：基线与契约锁

- [x] 新增 `scripts/arch-baseline.js`（抓取 24 个 `/api/*` 与 3 个 `/data/public_*.json` 的 schema/状态码/类型快照）
- [x] 在改动前采集基线并保存到 `tmp/arch-baseline/`

## Phase 1：服务端分层

- [x] 新增 `lib/m5-state.js`（原样搬移 M5 CONFIG/TIERS/FALLBACK/buildState/fallbackState/getState/refreshNow 与抓取解析）
- [x] 新增 `server/middleware.js`（`send`/`readJsonBody`/`etagOf`/`serveFile`/`createCachedJsonRoute`）
- [x] 新增 `server/routes/ops-api.js`（health/cache stats/config/restart/analytics/db-backup）
- [x] 新增 `server/routes/vol-m5-api.js`（fear-greed/vol state/overlay/alerts/state）
- [x] 新增 `server/routes/market-api.js`（liquidity/cta/leading/commodities/fed/institutional/buybacks/etf/etf-midterm/lihuo）
- [x] 新增 `server/routes/pages.js`（页面、旧路由 302、主题页、数据桥接、静态兜底）
- [x] 新增 `server/scheduler.js`（启动预热与定时刷新编排）
- [x] `server.js` 瘦身为入口装配 + 重启握手 + 监听
- [x] 改动前后接口契约对比 0 diff；页面路由与旧路由 302 冒烟通过

## Phase 2：前端 Core 基建与 HTML 壳层

- [x] 新增 `public/core/app-runtime.js`、`public/core/dom-utils.js`、`public/core/api-client.js`
- [x] 新增 `server/html-shell.js`，旧页接入 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->` 占位
- [x] 逐页验证输出与手写标签一致、双视口 0 error / 无溢出
- [x] 剥离旧页无关 CSS：折叠节点样式/token 自 `etf-peers.css` 拆至 `public/site-fold.css`（全部 16 页加载），7 个非 ETF 旧页经壳层不再加载 `etf-peers.css`；13 路由折叠节点计算样式对比 0 差异

## Phase 3：样式 @layer 与 token

- [x] 新增 `public/styles/layers.css`、`public/styles/tokens.css`（旧页经壳层注入，主题页在包 CSS 之后、`theme-chrome.css` 之前加载）
- [x] 评估 `themes.css` 的 `!important` 与硬编码颜色收敛（分批）——**本期暂缓**：直接移除 325 处 `!important` 导致 48 条计算样式基线中 26 条差异，已回滚保留原 `themes.css`，记录在 proposal 风险节，后续按层/按规则分批迁移
- [x] 16 页 × 6 主题计算样式/对比度验证（48 条 `body/.card/h2/.up/.down` 计算样式快照与改动前 0 diff）

## Phase 4：ETF 巨型模块拆解

- [x] 拆分 `public/etf-peers.js` 为 `public/modules/etf-peers/*` + 薄门面（已抽出 peers-utils.js 纯工具/统计/几何函数）
- [x] 拆分 `public/etf.js` 为 `public/modules/etf/*`（`etf-format/etf-render/etf-forecast/etf-kill5d/etf-charts`）+ 薄门面（279 行，渲染函数显式传参）
- [x] 接入 `App.bus` / `App.registry`，保留 `window.*` 兼容导出（`etf-peers.js`、`theme-chrome.js`、`live-adapter.js` 已完成；`etf.js` 门面广播 `data:updated` 并注册 `etf-page` 组件）
- [x] `/etf` 与 5 主题页双视口交互/图表零变化验证（拆分前后 DOM/交互基线 0 差异，仅在线行情与时序波动；双视口 0 error / 无溢出）

## Phase 5：五风格主题页内联代码外置

- [x] V1–V5 内联 `<style>`/`<script>` 外置至 `public/etf-themed/packs/*`
- [x] `live-adapter.js`/`theme-chrome.js` 迁入 `App.bus`/`App.api`（`theme-chrome.refreshAll` 广播 `app:refresh`、`loadTicker` 后广播 `data:updated`、`live-adapter.notifyUpdated` 广播 `data:updated`、订阅 `theme:changed` 重绘对比模块；主题页 HTML 注入 core 三脚本）
- [x] 5 主题页双视口冒烟（快照/实时、刷新、主题切换、联动、埋点）

## Phase 6：清理与规范沉淀

- [x] 删除无引用旧代码与临时兼容桥（全量扫描 `public/` 无未引用资源；仅保留设计内 `LEGACY_TAB_REDIRECTS` 302）
- [x] 更新 `openspec/specs/*`、`AGENTS.md`/`README.md` 更新说明
- [x] 补 REQ 验收数据、proposal 状态、tasks 全勾
- [x] 语义化 commit 并 push
