# Tasks: 架构优化与页面现代组件化改造（P0–P3）

> **⚠️ 第一条 · 续做交接提示词（若因积分不足或会话中断，请直接把下面整段提示词发给下一位 Agent 无缝续做）**
>
> ```markdown
> 请继续完成未结束的 OpenSpec 变更 `openspec/changes/arch-modernization-p0-p3/`：
>
> 1. 先执行 `git pull --rebase` 与 `git log -n 5 --oneline` 查看已完成提交；
> 2. 阅读以下三份文档了解全貌与剩余项：
>    - `openspec/changes/arch-modernization-p0-p3/tasks.md`（从第一个未勾选 `- [ ]` 项继续！）
>    - `openspec/changes/arch-modernization-p0-p3/proposal.md`
>    - `docs/PLAN-2026-12-26-架构优化与页面现代组件化改造方案.md`
> 3. 严格遵守 `AGENTS.md`：零 npm 依赖、零构建器、禁止开启任何子 Agent；每完成一个小阶段就跑单测 + `node scripts/lint-arch.js` + 浏览器实测受影响页面（console 0 error / 0 pageerror / 无横向溢出），立即勾选 `tasks.md` 并单独语义化 commit + push；
> 4. 全部 `- [ ]` 完成后，补齐 `docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md` 第四节验收数据，将 `proposal.md` 与 REQ 状态改为「已实现」，同步沉淀新规范到 `openspec/specs/`，并在 `README.md` 与 `AGENTS.md` 顶部 2026-12-26 同行摘要中合并更新，最后 commit + push。
> ```

---

## 阶段 P0：止血与提速（压缩 · 主题页统一壳层 · 架构门禁）

- [x] **P0.1** 升级 `server/middleware.js`：为文本类静态资源与 HTML/JSON 响应增加原生 `zlib`（Brotli 优先 / Gzip 降级）压缩、保留 ETag 与 `304 Not Modified`，增加 `Vary: Accept-Encoding` 与静态资源缓存策略
- [x] **P0.2** 升级 `server/html-shell.js` 与 `server/routes/pages.js`：新增 `THEMED_SHELL` 与 `renderThemedPage`，将 `public/etf-themed/v1-editorial.html`..`v5-cyberhud.html` 全部接入壳层占位 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->`，消除 5 份主题页重复 `<link>/<script>`
- [x] **P0.3** 新增零依赖架构静态门禁脚本 `scripts/lint-arch.js`（校验：主题页壳层接入、核心文件语法、`esc()` 重复数基线不增、`!important` 与硬编码 Hex 基线统计），确保 `node scripts/lint-arch.js` 退出码为 0
- [x] **P0.4** P0 阶段验证（`/api/health`、`curl -H "Accept-Encoding: br,gzip"` 压缩头校验、5 套主题页 HTML 渲染校验、单测回归）并 commit + push

## 阶段 P1：运行时统一 · 轻量核心包合并 · 声明式模块配置

- [x] **P1.1** 升级 `public/core/app-runtime.js` 与 `public/core/dom-utils.js`：统一暴露 `window.App`（`dom.esc` / `dom.$` / `fmt` / `api` / `bus`），向后兼容现有 `SiteCore`，并清理高频页面/模块中重复定义的 `esc()`
- [x] **P1.2** 在 `server/html-shell.js` 与 `server/routes/pages.js` 实现零构建轻量核心包合并端点 `/assets/bundle/core.css?v=<hash>` 与 `/assets/bundle/core.js?v=<hash>`（启动时按 `BASE_CSS`/`BASE_JS` 内存拼接 + ETag + `immutable` + Brotli/Gzip，支持 `NO_ASSET_BUNDLE=1` 开关回退），压减旧页与主题页首屏请求数
- [x] **P1.3** 新增声明式页面模块配置 `public/config/page-modules.js`（集中声明 `/etf` 与 `/m5` 模块元信息与默认展开/懒加载策略），接入 `html-shell.js`
- [x] **P1.4** P1 阶段验证（核心包 200/304/gzip 校验、首屏请求数实测、单测与 `lint-arch.js`）并 commit + push

## 阶段 P2：CSS 现代化与重点页面体验升级

- [x] **P2.1** 完善 `public/styles/tokens.css` 语义 Token（`--c-up-bg` / `--c-down-bg` / `--c-warn-bg` / `--c-chart-grid` / `--c-chart-axis` / `--c-tooltip-bg` 等），确保 6 套主题自动继承
- [x] **P2.2** 优化 `/etf` 实时预判模块（`public/site-forecast.{js,css}`）：新增 V1/V2 视图紧凑切换胶囊（`全部对比` / `仅看 V2` / `仅看 V1`，记忆用户选择）+ `< 640px` 移动端表格卡片化防挤压
- [x] **P2.3** 优化 `/m5` 禅动全池扫描模块（`public/chandong-signal.{js,css}`）：新增快捷信号筛选胶囊（`全部` / `买点(B/预B)` / `卖点(S/预S)` / `观察池`）
- [x] **P2.4** 优化 `/ashare` 页面（`public/ashare.{html,js,css}`）：iframe `100dvh` 视口自适应、加载骨架态与“新窗口打开”快捷入口
- [x] **P2.5** P2 阶段验证（单测 + `lint-arch.js`）并 commit + push

## 阶段 P3：共享 SVG 图表原语引擎与服务端解耦

- [x] **P3.1** 落地零依赖共享 SVG 图表原语引擎 `public/core/svg-chart-kit.js`（`niceTicks`、`createSvg`、`attachCrosshair` rAF 节流 + 跨图日期联动事件总线 `App.bus`），纳入 `BASE_JS` 并补单元测试 `scripts/test-svg-chart-kit.js`
- [x] **P3.2** 抽离独立 `lib/http-client.js`（统一导出 `curlGet` / `PROXY`），让 `lib/liquidity.js` 及其他模块复用该单一来源，消除业务模块对 `lib/liquidity.js` 的反向耦合
- [x] **P3.3** P3 阶段验证（全部单测 + `lint-arch.js`）并 commit + push

## 阶段 P4：全量验收、规范沉淀与收尾

- [ ] **P4.1** 启动本地 `node server.js` 进行接口冒烟（`/api/health`、`/assets/bundle/core.js`、`/etf`、`/etf/cyberhud`、`/m5`、`/ashare`）与真实浏览器双视口实测（桌面 1440×900 + 手机 390×844，验证 0 console error / 0 pageerror / 0 失败请求 / 无横向溢出 / 新交互正常）
- [ ] **P4.2** 回填 `docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md` 实测验收数字，将 REQ 与 `proposal.md` 状态改为「已实现」
- [ ] **P4.3** 沉淀长期架构规范到 `openspec/specs/components/spec.md` 与 `openspec/specs/development/spec.md`，更新 `README.md` 与 `AGENTS.md` 顶部 2026-12-26 精简摘要，全部 commit + push
