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
- [ ] 剥离旧页无关 CSS（先做计算样式基线）

## Phase 3：样式 @layer 与 token

- [ ] 新增 `public/styles/layers.css`、`public/styles/tokens.css`
- [ ] 收敛 `themes.css` 的 `!important` 与硬编码颜色（分批）
- [ ] 16 页 × 6 主题计算样式/对比度验证

## Phase 4：ETF 巨型模块拆解

- [x] 拆分 `public/etf-peers.js` 为 `public/modules/etf-peers/*` + 薄门面（已抽出 peers-utils.js 纯工具/统计/几何函数）
- [ ] 拆分 `public/etf.js` 为 `public/modules/etf/*` + 薄门面
- [ ] 接入 `App.bus` / `App.registry`，保留 `window.*` 兼容导出
- [ ] `/etf` 与 5 主题页交互/图表零变化验证

## Phase 5：五风格主题页内联代码外置

- [ ] V1–V5 内联 `<style>`/`<script>` 外置至 `public/etf-themed/packs/*`
- [ ] `live-adapter.js`/`theme-chrome.js` 迁入 `App.bus`/`App.api`
- [ ] 5 主题页双视口冒烟（快照/实时、刷新、主题切换、联动、埋点）

## Phase 6：清理与规范沉淀

- [ ] 删除无引用旧代码与临时兼容桥
- [ ] 更新 `openspec/specs/*`、`AGENTS.md`/`README.md` 更新说明
- [ ] 补 REQ 验收数据、proposal 状态、tasks 全勾
- [ ] 语义化 commit 并 push
