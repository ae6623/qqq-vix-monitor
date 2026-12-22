# 任务：非 ETF Tab 信息架构与模块重组（按优先级）

## P0：文档与基线

- [x] 新增 `docs/REQ-2026-12-22-非ETF-Tab模块重组.md`
- [x] 新增 `openspec/changes/analyst-tab-reorg/{proposal,tasks}.md`
- [x] 盘点 `/institutional`、`/cta`、`/fed`、`/buybacks`、`/liquidity`、`/leading`、`/vol`、`/m5` 现有 DOM/脚本/CSS 依赖

## P1：导航配置与旧路由兼容

- [x] `site-config.js`：TABS 收敛为 8 个（/etf、/m5、/vol、/leading、/flows、/liquidity、/commodities、/lihuo），更新 title/sub/aliases/tickerId
- [x] `site-config.js`：更新 RAILS（新增 /flows、/leading 风格因子、/vol 新闻、/liquidity 整合锚点、/m5 告警摘要）
- [x] `site-config.js`：更新 ANALYTICS_MODULES（新增/迁移模块编码，保留旧编码兼容）
- [x] `server.js`：`/institutional` → 302 `/flows#cftc`、`/cta` → 302 `/flows`、`/fed` → 302 `/liquidity#fed`、`/buybacks` → 302 `/liquidity#buybacks`（保留 query）

## P2：共享面板与模块迁移

- [x] 新增 `public/market-panels.js` + `public/market-panels.css`（风格因子 / 新闻 / CFTC 三个可挂载面板）
- [x] `/leading`：迁入风格因子模块（HTML section + JS 挂载 + 样式）
- [x] `/vol`：迁入金融与 AI 新闻模块（HTML section + JS 挂载 + 样式）
- [x] `/m5`：新增波动率核心告警摘要模块（HTML section + app.js 加载 `/api/vol/alerts`）
- [x] 新增 `/flows` 页面（`flows.html` / `flows.js` / `flows.css`）：CTA 趋势总览 + 跨资产/品种信号 + CFTC 持仓
- [x] `/liquidity`：整合 `/fed` + `/buybacks` 为编号折叠节点，重构脚本避免全局冲突并统一刷新/QQQ 叠加/状态条
- [x] 清理 `institutional.html` / `institutional.js` / `institutional.css` 独立实现（旧路由已 302）

## P3：验证与规范

- [x] 本地启动 `node server.js`，逐页验证 8 Tab、旧路由 302、hash 自动展开、模块渲染与交互
- [x] 浏览器实测 1440×900 与 390×844：0 console error / 0 pageerror / 0 失败请求、`scrollWidth === clientWidth`
- [x] 验证 24 个 `/api/*` 接口未改动且返回 200（关键接口冒烟）
- [x] 更新 `openspec/specs/ui-layout/spec.md`、`openspec/specs/components/spec.md`（导航 8 Tab、共享面板登记）
- [x] 更新 `AGENTS.md` / `README.md` 2026-12-22 更新说明行
- [x] 补 REQ 验收数据、proposal 状态改已实现、tasks 全勾
- [x] 语义化提交并 push
