# Proposal: 架构优化与页面现代组件化改造（P0–P3）

- **Change ID**：`arch-modernization-p0-p3`
- **日期**：2026-12-26
- **状态**：进行中
- **关联文档**：
  - [REQ-2026-12-26-架构优化与页面现代组件化改造.md](../../../docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md)
  - [PLAN-2026-12-26-架构优化与页面现代组件化改造方案.md](../../../docs/PLAN-2026-12-26-架构优化与页面现代组件化改造方案.md)

## 一、为什么做

项目历经多轮高频业务迭代，已积累 59 个前端 JS（1.46 MB）、43 个前端 CSS（660 KB）、10 个旧页 + 5 个主题页。当前面临：
1. 主题页各自硬编码 52 个 `<link>/<script>`，未接入 `server/html-shell.js`，维护成本高且易漏；
2. 静态资源无压缩、无核心包合并，首屏请求瀑布长；
3. 重复 `esc()`（25 处）、裸 `window.*`（72 处）、业务 CSS 硬编码 Hex（1,983 处）与 `!important`（458 处）持续累积；
4. `/etf`、`/m5`、`/ashare` 等高频页面在信息密度、筛选效率与移动端适配上存在明显提升空间；
5. 多模块重复手写 SVG 图表样板、多服务端模块反向依赖 `lib/liquidity.js` 的 `curlGet`。

## 二、核心设计决策

1. **零构建轻量合并 + 原生 `zlib` 压缩**：在 `server/middleware.js` 中对文本类响应（JS/CSS/HTML/JSON/SVG）按 `Accept-Encoding` 自动启用 Brotli（优先）或 Gzip，并在 `server/html-shell.js` 提供 `/assets/bundle/core.{js,css}?v=<hash>` 内存拼接端点，零 npm 依赖实现请求数与传输体积双降。
2. **统一壳层覆盖 5 套主题页**：扩展 `server/html-shell.js` 支持 `THEMED_SHELL` 与 `renderThemedPage(file)`，让 `v1..v5.html` 与 10 个旧页共用同一套壳层配置机制。
3. **统一 `window.App` 运行时与向后兼容**：在 `public/core/app-runtime.js` / `dom-utils.js` 挂接 `window.App = { dom, fmt, api, bus, chart, config }`，保留原有 `window.SiteCore` / 全局导出完全向后兼容，分批替换重复 `esc()`。
4. **渐进式页面升级与原语抽取**：
   - `/etf` V1/V2 预判增加轻量视图切换胶囊（`全部对比` / `仅看 V2` / `仅看 V1`）与移动端卡片化样式；
   - `/m5` 禅动全池扫描增加快捷信号筛选（`全部` / `买点(B/预B)` / `卖点(S/预S)` / `观察池`）；
   - `/ashare` 增加 `100dvh` 视口自适应、加载骨架态与新窗口打开入口；
   - 落地 `public/core/svg-chart-kit.js` 与 `lib/http-client.js`，作为后续新模块唯一标准入口。

## 三、放弃的方案与理由

1. **放弃引入 Vite / Rollup / esbuild 打包构建**：违反 `AGENTS.md`「零第三方依赖、零构建步骤、clone 下来就能跑」铁律，且 Node 原生 `zlib` + 内存拼接已能解决 80%+ 首屏传输瓶颈。
2. **放弃一次性重写全站 15 个页面的 DOM 与 43 份 CSS**：改动面过大，回归风险不可控；改为 P0 → P1 → P2 → P3 渐进交付，每阶段独立测试、提交、推送，确保随时可中断可续接。
3. **放弃一次性把所有 6 套历史 SVG 图表全部删掉重写**：先落地 `public/core/svg-chart-kit.js` 并提供标准原语 + 跨图十字线同步总线，避免破坏现有高频使用的精细交互（如 `etf-peers.js` / `qqq-top3-strategy.js` 的特殊标注）。

## 四、风险与回滚

- **风险 1**：核心包合并后若脚本顺序与原顺序不一致，可能导致全局初始化报错。
  - **缓解**：合并顺序严格与原 `BASE_JS` / `BASE_CSS` 一致；可通过 `NO_ASSET_BUNDLE=1` 环境变量一键切回逐文件加载。
- **风险 2**：主题页接入 `html-shell.js` 后，某套主题特有 CSS/JS 顺序变化影响视觉。
  - **缓解**：逐一核对 `v1..v5.html` 原有 `<link>` 与 `<script>` 列表，确保渲染输出顺序 100% 等价，并在浏览器实测 0 console error。
- **回滚**：每阶段独立语义化 commit，任一阶段出现问题可直接 `git revert <sha>` 无痛回滚。
