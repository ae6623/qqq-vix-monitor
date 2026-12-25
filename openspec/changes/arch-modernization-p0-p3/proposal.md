# Proposal: 架构优化与页面现代组件化改造（P0–P3）

- **Change ID**：`arch-modernization-p0-p3`
- **日期**：2026-12-26
- **状态**：已实现（P0–P3 首阶段；范围核对与遗留项见第五节）
- **关联文档**：
  - [REQ-2026-12-26-架构优化与页面现代组件化改造.md](../../../docs/REQ-2026-12-26-架构优化与页面现代组件化改造.md)
  - [PLAN-2026-12-26-架构优化与页面现代组件化改造方案.md](../../../docs/PLAN-2026-12-26-架构优化与页面现代组件化改造方案.md)

## 一、为什么做

项目历经多轮高频业务迭代，已积累 59 个前端 JS（1.46 MB）、43 个前端 CSS（660 KB）、10 个旧页 + 5 个主题页。当前面临：
1. 主题页各自硬编码 52 个 `<link>/<script>`，未接入 `server/html-shell.js`，维护成本高且易漏；
2. 静态资源无压缩、无核心包合并，首屏请求瀑布长；
3. 重复 `esc()`（25 处）、裸 `window.*`（72 处）、业务 CSS 硬编码 Hex（实际门禁基线 2,073 处，方案初稿曾误记 1,983）与 `!important`（实际 487 处，初稿曾误记 458）持续累积；
4. `/etf`、`/m5`、`/ashare` 等高频页面在信息密度、筛选效率与移动端适配上存在明显提升空间；
5. 多模块重复手写 SVG 图表样板、多服务端模块反向依赖 `lib/liquidity.js` 的 `curlGet`。

## 二、核心设计决策

1. **零构建轻量合并 + 原生 `zlib` 压缩**：在 `server/middleware.js` 中对文本类静态资源、壳层 HTML 与资产包响应由 `sendCompressed` 按 `Accept-Encoding` 自动启用 Brotli（优先，q=4）或 Gzip（level 6）并保留 ETag/304/Vary；既有 `send()` JSON 接口暂未压缩。在 `server/html-shell.js` 按 `BASE_CSS`/`THEME_CSS`/`BASE_JS`/`THEMED_COMMON_CSS`/`THEMED_POST_JS` 内存拼接 5 个 `/assets/bundle/*` 资产包，带 `?v=<hash>` immutable 缓存并提供 `NO_ASSET_BUNDLE=1` 回退。
2. **统一壳层覆盖 5 套主题页**：扩展 `server/html-shell.js` 支持 `PAGE_SHELL` 与 `THEMED_SHELL`、`renderThemedPage(file)`，让 `v1..v5.html` 与 10 个旧页共用同一套壳层配置机制。
3. **统一 `window.App` 运行时与向后兼容**：在既有 `App.bus/registry` 基础上统一挂接 `window.App.dom`、`App.fmt`、`App.api`、`App.chart`、`App.pageModules`，保留 `window.AppDom`/`AppApi` 与旧全局导出兼容；`esc()` 去重与全量迁移未在本 change 完成（后续由 `8853d18` 完成 25→1）。
4. **渐进式页面升级与原语抽取**：
   - `/etf` V1/V2 预判增加视图切换胶囊（`V1 + V2 对比` / `仅看 V2 升级版` / `仅看 V1 经典版`，`localStorage['__sfc_view_mode']` 记忆）；`<640px` 移动端表格卡片化未实现；
   - `/m5` 禅动全池扫描在原 5 项筛选基础上新增 `自定义观察池`（第 6 项）；
   - `/ashare` 增加 `100dvh` 视口高度 clamp 与加载骨架态（“新窗口打开”入口为原有）；
   - 落地 `public/core/svg-chart-kit.js`（5 个原语，无 `createSvg`、既有 6 套 SVG 图表未迁移）与 `lib/http-client.js`（`liquidity.js` 复用，但仍有 13 个业务模块反向从 `liquidity.js` 导入）。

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

## 五、实际落地范围与遗留项

本 change 的实际交付为 P0–P3 首阶段（已实现部分见 REQ 第三、四节），以下未完成项不作为本 change 已交付内容，后续需独立 change 处理：

- P0：JSON 接口（`send()`）未启用压缩；
- P1：`page-modules.js` 仅声明元数据与 `App.pageModules`，折叠器/懒加载调度器尚未消费；`esc()` 去重由后续 `8853d18` 完成（当前门禁 `escDefs=1/1`）；
- P2：`/etf` 预判 `<640px` 移动端表格卡片化未实现；
- P3：`svg-chart-kit.js` 无 `createSvg`、既有 6 套 SVG 未迁移；`http-client.js` 仍有 13 个业务模块从 `lib/liquidity.js` 导入 `curlGet/PROXY`，`lib/vol-data.js`/`lib/m5-state.js` 各自保留 `curlGet`；
- 测试：`scripts/test-strategies.js` 的 `etf.html 缺少 strategy-guide.css` 陈旧断言与 2 项 QQQ v8 口径断言已由 `openspec/changes/fix-stale-strategy-tests` 修复（14/14，详见 REQ 第五节）。
