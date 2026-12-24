# 变更提案：全站新增「A股监控」Tab（iframe 嵌入 A队监控页）

- 日期：2026-12-24
- 状态：已实现

## 1. 背景

用户要求在全站顶部导航第 3 个 Tab 增加「A股监控」，内容直接嵌入 `https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA`，并询问 iframe 是否可行、是否需要跨域处理。

## 2. 设计决策

- **单一配置源**：Tab 在 `public/site-config.js` 的 `TABS` 插入第 3 位（`/m5` 后、`/vol` 前），旧页顶栏与五主题页顶栏都读同一 `TABS`，自动同步，不在 `theme-chrome.js`/`nav.js` 各写一份。
- **新增独立旧页 `/ashare`**：`public/ashare.html` + `public/ashare.css` + `public/ashare.js`，挂在 `server/html-shell.js` 的 `PAGE_SHELL`，由 `server/routes/pages.js` 返回壳层页；不新增接口、不接上游。
- **iframe 直接嵌入**：外链实测无 `X-Frame-Options`/CSP `frame-ancestors`，控制台 0 error，且自身在 320–1440 宽度下无横向溢出，因此原样嵌入即可，不需要跨域改造。
- **容器高度**：外层 `section#ashareShell.card.ashare-shell` 担责宽高（桌面 `calc(100vh - 260px)` 且最小 680px；手机 `min-height: 78vh`），iframe `width:100%; height:100%; border:0; display:block`，避免外链高度与宿主不同步造成空白或滚动。
- **不参与折叠**：`section#ashareShell` 标 `data-no-fold`（`site-module-fold.js` 已有约定），首屏直接展示 iframe，不生成 `<details>`。
- **顶栏/页脚/置顶条复用**：沿用共享 `nav.js` + `SiteHeader` + `SiteFooter` + `SitePinBanner` + `SitePageRail`。
- **刷新按钮**：点击时给 iframe `src` 加 `_ts` 查询参数重载，保留原 `sharecode`；不改本站 `/api/*`。
- **埋点**：`ANALYTICS_MODULES` 增加 `ashareFrame`，`PAGE_GLOSSARY['/ashare']` 补口径说明，`RAILS['/ashare']` 增加锚点。
- **回归脚本**：`scripts/verify-ui.js` 加 `/ashare` 路由与 iframe/布局断言，`navLinks` 阈值 8→9。

## 3. 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 在本仓库重写 A股监控页面 / 清理外链 | 用户明确「反正里面内容是这个」，外链已有完整功能，重写属于重复劳动且难跟进上游更新 |
| 服务端代理外链 HTML/接口到同源 | 需重写相对脚本/CSS/接口并处理跨域与登录态，复杂且易破坏外链交互 |
| 只加外链 `<a target="_blank">` 跳转而不嵌入 | 用户明确要求“Tab + iframe”，内嵌才能和其它 Tab 一致的顶部导航体验 |
| 新增五风格主题页（类似 `/etf/<theme>`） | 五风格主题页为 ETF 预判专属交付包壳层，A股监控外链基础暗色主题，套主题页反而引入两份导航/侧栏，维护成本高 |
| `postMessage` 跨域高度同步 | 外链未发送消息；当前外链自身无横向溢出，固定宿主视口高度即可，无需额外协议 |

## 4. 风险与回滚

- 外链若后续加上 `X-Frame-Options`/CSP，iframe 会失败 → 回滚只需删 `TABS` 里 `/ashare` 项与页面/路由（独立文件与路由，一处配置移除）。
- 外链页面自身样式不受本站主题控制 → 已在 `ashare.css` 只做宿主卡片圆角/边框，不强行重绘外链内部，避免双主题叠加。
- 顶部导航从 8 项变 9 项：沿用既有 `flex-wrap` 换行，320px 下仍不溢出，已纳入回归断言。

## 5. 影响范围

- `public/site-config.js`（TABS / RAILS / ANALYTICS_MODULES）
- `public/nav.js`（PAGE_GLOSSARY['/ashare']）
- `public/ashare.html`、`public/ashare.css`、`public/ashare.js`（新增）
- `server/html-shell.js`（PAGE_SHELL）
- `server/routes/pages.js`（`/ashare` 路由）
- `scripts/verify-ui.js`（路由、导航数 9、iframe 断言）
- 规范：`openspec/specs/ui-layout/spec.md`、`openspec/specs/components/spec.md`、`openspec/specs/testing/spec.md`、`openspec/specs/visual-design/spec.md`
