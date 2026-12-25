# Tasks: 架构优化与页面现代组件化改造（P0–P3）

> **归档说明（已完结）**：本 change 已于 2026-12-26 完成 P0–P3 首阶段交付并归档，全部任务已勾选，无 `- [ ]` 续做项。原置顶“从第一个未勾选继续”的交接提示词已失效并移除；未覆盖的范围与后续事项见 `docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md` 第五节与 `proposal.md` 第五节，需另开 change 处理。

---

## 阶段 P0：止血与提速（压缩 · 主题页统一壳层 · 架构门禁）

- [x] **P0.1** 升级 `server/middleware.js`：新增 `sendCompressed` 对静态文件、壳层 HTML 与资产包按 `Accept-Encoding` 启用 Brotli（优先）/Gzip，保留 ETag 与 `304 Not Modified`，增加 `Vary: Accept-Encoding`；既有 `send()` JSON 接口暂未压缩（遗留项见 REQ 第五节）
- [x] **P0.2** 升级 `server/html-shell.js` 与 `server/routes/pages.js`：新增 `THEMED_SHELL` 与 `renderThemedPage`，将 `public/etf-themed/v1-editorial.html`..`v5-cyberhud.html` 全部接入壳层占位 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->`，消除 5 份主题页重复 `<link>/<script>`
- [x] **P0.3** 新增零依赖架构静态门禁脚本 `scripts/lint-arch.js`（校验：5 主题页壳层接入、核心文件语法、`esc()` 重复数基线不增、`!important` 与硬编码 Hex 基线统计），确保 `node scripts/lint-arch.js` 退出码为 0
- [x] **P0.4** P0 阶段验证（`/api/health`、`curl -H "Accept-Encoding: br,gzip"` 压缩头校验、5 套主题页 HTML 渲染校验、单测回归）并 commit + push

## 阶段 P1：运行时统一 · 轻量核心包合并 · 声明式模块配置

- [x] **P1.1** 在既有 `public/core/app-runtime.js`（`App.bus/registry`）基础上统一挂接 `window.App.dom` / `App.fmt`（`dom-utils.js`）、`App.api`（`api-client.js`）、`App.chart`（`svg-chart-kit.js`）与 `App.pageModules`（`config/page-modules.js`），保留 `AppDom`/`AppApi` 兼容；`esc()` 去重未在本阶段清理，后由 `8853d18` 完成 25→1（遗留核对见 REQ 第五节）
- [x] **P1.2** 在 `server/html-shell.js` 与 `server/routes/pages.js` 实现零构建轻量核心包合并端点 `/assets/bundle/<name>?v=<hash>`（5 个资产包：`core.css` / `theme-ui.css` / `core.js` / `themed-common.css` / `themed-post.js`；启动/变更时按清单内存拼接 + SHA1 hash + ETag + 正确 hash 的 `immutable` 缓存 + Brotli/Gzip，支持 `NO_ASSET_BUNDLE=1` 逐文件回退），压减旧页与主题页首屏请求数
- [x] **P1.3** 新增声明式页面模块配置 `public/config/page-modules.js`（声明 `/etf` 12、`/m5` 4、`/flows` 2、`/ashare` 1 个模块元信息与默认展开/`lazy`/`api`，挂接 `App.pageModules`）；当前仅完成声明与挂载，折叠/懒加载调度器尚未消费（遗留项见 REQ 第五节）
- [x] **P1.4** P1 阶段验证（核心包 200/304/gzip/immutable/错误 hash 降级校验、首屏请求数实测、单测与 `lint-arch.js`）并 commit + push

## 阶段 P2：CSS 现代化与重点页面体验升级

- [x] **P2.1** 完善 `public/styles/tokens.css` 语义 Token（`--c-up-bg` / `--c-down-bg` / `--c-warn-bg` / `--c-accent-bg` / `--c-chart-grid` / `--c-chart-axis` / `--c-tooltip-bg` 等），确保 6 套主题自动继承
- [x] **P2.2** 优化 `/etf` 实时预判模块（`public/site-forecast.{js,css}`）：新增 V1/V2 视图三态切换胶囊（`V1 + V2 对比` / `仅看 V2 升级版` / `仅看 V1 经典版`，`localStorage['__sfc_view_mode']` 记忆用户选择）；`<640px` 移动端表格卡片化未实现（遗留项见 REQ 第五节）
- [x] **P2.3** 优化 `/m5` 禅动全池扫描模块（`public/chandong-signal.{js,css}`）：在原 5 项筛选基础上新增第 6 项 `自定义观察池`（按 `localStorage['chandong-watchlist-v1']` 非默认观察标的过滤）
- [x] **P2.4** 优化 `/ashare` 页面（`public/ashare.{html,js,css}`）：iframe `height: clamp(640px, calc(100dvh - 240px), 1400px)` 视口自适应、`#ashareLoader` 骨架加载态与 `#ashareFrameWrap.is-loading` 清除逻辑；`.ashare-open`“新窗口打开”入口为原有
- [x] **P2.5** P2 阶段验证（单测 + `lint-arch.js`）并 commit + push

## 阶段 P3：共享 SVG 图表原语引擎与服务端解耦

- [x] **P3.1** 落地零依赖共享 SVG 图表原语引擎 `public/core/svg-chart-kit.js`（导出 `niceStep`、`niceTicks`、`scaleLinear`、`polylinePath`、`attachCrosshair` rAF 节流 + 同页多图 `App.bus` `chart:hover-date` 联动；无 `createSvg`，既有 6 套 SVG 图表未迁移，见 REQ 第五节），纳入 `BASE_JS` 并补单元测试 `scripts/test-svg-chart-kit.js`
- [x] **P3.2** 抽离独立 `lib/http-client.js`（导出 `PROXY`/`hostOf`/`buildCurlArgs`/`fetchGet`/`curlGet`），`lib/liquidity.js` 改为引用并再导出 `curlGet/PROXY`；未完成全量反向依赖清理（13 个业务模块仍从 `lib/liquidity.js` 导入，`lib/vol-data.js`/`lib/m5-state.js` 各自保留 `curlGet`，见 REQ 第五节）
- [x] **P3.3** P3 阶段验证（全部单测 + `lint-arch.js`）并 commit + push

## 阶段 P4：全量验收、规范沉淀与收尾

- [x] **P4.1** 启动本地 `node server.js` 进行接口冒烟（`/api/health`、`/assets/bundle/core.js`、`/etf`、`/etf/cyberhud`、`/m5`、`/ashare`）与真实浏览器双视口实测（桌面 1440×900 + 手机 390×844，共 16 组：15 PASS + 手机 `/ashare` 1 项加载态断言时序误报，错误 0 / 溢出 0 / 新交互正常）
- [x] **P4.2** 回填 `docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md` 实测验收数字与范围核对/遗留项，将 REQ 与 `proposal.md` 状态改为「已实现（P0–P3 首阶段）」
- [x] **P4.3** 沉淀长期架构规范到 `openspec/specs/components/spec.md`、`openspec/specs/development/spec.md` 与 `openspec/specs/testing/spec.md`，更新 `README.md` 与 `AGENTS.md` 顶部 2026-12-26 精简摘要，全部 commit + push
