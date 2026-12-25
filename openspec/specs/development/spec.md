# 开发规范（Development Spec）

> 与 `AGENTS.md` 同效力；冲突时以更严格者为准。目标是让改动可追溯、可复现、不反复踩同一类坑。

## 1. 技术底线

- 运行时零第三方依赖：Node.js 22+ 原生 `http` + `node:sqlite`；不使用 ESM（服务端 CommonJS `require`）；不引入 npm 依赖、构建工具（webpack/vite/ts）、前端框架、图表库。
- 前端原生 HTML/CSS/JS，`'use strict'`，无构建步骤；公共脚本为 IIFE，挂 `window.*`。
- 运行时产物（`data/*.db`、`data/raw-*.txt`、`data/state-cache.json`）禁止提交；`data/seed/` 只读基线，运行时不得写入。
- 不删除 `docs/` 历史需求记录。

## 1.1 架构与组件化铁律（强制）

- **能抽组件的一概不允许硬编码**：跨页面/跨主题/跨模块的结构、样式、颜色、间距、文案、交互、数据格式必须抽成共享组件或配置（单一来源），登记到 `components/spec.md`。
- **每次迭代先判断组件化**：改哪一块就先 grep/查 specs 是否已有共享组件或应抽取；颜色走 token、文案走配置、交互与渲染走共享组件，禁止逐页/逐主题复制或补丁。
- **禁止屎上雕花**：不在重复实现上叠覆盖规则、`!important`、页面特判或硬编码；发现第二份实现先合并成组件再改需求，同类问题一次全量收敛。
- **组件灵活**：用 options / 配置 / CSS 变量 / 语义 token 适配多页多主题多尺寸；新增页面或主题只改配置/变量，不写死页面判断。
- 抽组件后必须删除旧实现、同步全部引用页面（旧页 + 组件库页 /api + 5 主题页，共 18 页）与 specs；本次改动若新增硬编码/重复实现/单页特判且无书面理由，视为不合格禁止提交。

## 2. 服务端规则

- 分层结构（强制）：`server.js` 仅保留入口装配、重启握手与监听；`dispatch(req,res)` 按 `ops-api` → `vol-m5-api` → `strategy-api` → `component-api` → `market-api` → `pages` 顺序分发（保持原路由匹配顺序）；HTTP/缓存辅助统一在 `server/middleware.js`（`send/readJsonBody/etagOf/serveFile/createCachedJsonRoute`）；运维接口在 `server/routes/ops-api.js`，波动率与 M5 接口在 `server/routes/vol-m5-api.js`，市场数据接口在 `server/routes/market-api.js`（模块级 JSON 缓存 key 指纹逐字保留），页面/旧路由兼容/主题页/数据桥接/静态兜底在 `server/routes/pages.js`；M5 状态构建与抓取解析在 `lib/m5-state.js`；启动预热与定时刷新在 `server/scheduler.js`；页面壳层与静态资源输出统一经 `server/middleware.js`（原生 zlib Brotli/Gzip + ETag/304 + Vary）与 `server/html-shell.js`（`PAGE_SHELL`/`THEMED_SHELL`/`renderPage`/`renderThemedPage` + `/assets/bundle/*` 零构建内存合并，调试单文件可用 `NO_ASSET_BUNDLE=1`），旧页与 5 套主题页统一由壳层清单注入 head/scripts，禁止逐页手写公共 `<link>/<script>`；新增路由必须挂到对应 `server/routes/*.js`，不得回写 `server.js` 单文件。
- **所有上游请求必须走缓存层**；请求处理函数禁止直接调用采集函数。
- 上游 HTTP 抓取统一调用 `lib/http-client.js`（`PROXY`/`hostOf`/`buildCurlArgs`/`fetchGet`/`curlGet`），禁止业务模块反向依赖 `lib/liquidity.js`；存量直接依赖可另开 change 迁移。
- 缓存基础设施单一来源（强制）：跨模块 SQLite 快照缓存统一复用 `lib/kv-cache.js`（L1 内存 + L2 `kv` + single-flight + stale-while-revalidate + normalize 回写保留原 `updated_at`），跨模块日线合并与空字段初始化统一走 `lib/local-history.js`，所有 Tab 数据缓存 key 必须登记到 `lib/cache-registry.js` 并通过 `GET /api/cache/stats.modules` 可巡检；禁止在模块内复制 `mem/memAt/inflight/readCache/writeCache` 样板或逐接口打空数组补丁；`m5-state`、`vol-alerts` 等非标准缓存也必须双写 SQLite `kv` 并接入启动预热。
- 启动初始化与读路径（强制）：`server/scheduler.js` 启动即预热各模块磁盘缓存、告警缓存、M5 状态与本地历史；缺失日线由 `warmLocalHistories()` 用既有腾讯源补齐并写入 `daily_closes`，各模块后台刷新前等待 `localHistoryReady`；所有快照（含全池扫描）过期但存在旧值时立即返回旧值并标记 `cached:true, stale:true, refreshing:true` 后台刷新，不阻塞首屏。
- 新增数据源必须在 `openspec/specs/data-and-cache/spec.md` 的 TTL 表登记，TTL 与调度周期一致。
- 上游失败返回旧快照并标 `stale: true`，不抛 500；错误信息短（主机名+错误码），不透传长 URL/HTML。
- 响应体大对象用 `MemCache.json()` 缓存 `JSON.stringify` 结果。
- 代理可选默认直连，禁止硬编码开发机代理；新源遇 403/418/429 先查请求头/访问约束，不要先改 TTL。
- 派生指标在服务端计算，前端禁止重算；接口字段新增保持向后兼容（缺字段页面显示 `--`）。
- 组件库注册表（强制）：`lib/component-library.js` 是组件文档（分类/清单/规范要点/调用说明/示例/截图/加载顺序/铁律/维护流程）的唯一事实来源，`server/routes/component-api.js` 提供 `GET /api/components`，组件库页 `/api`（`public/api.html` + `component-library.{js,css}`）只消费该接口；新增/修改共享组件必须同步更新注册表、`openspec/specs/components/spec.md`、必要截图（`node scripts/capture-component-shots.js`）并通过 `node scripts/test-component-library.js`；禁止在页面或文档复制第二份组件元数据。
- 策略算法统一契约（强制）：跨模块策略核心统一在 `lib/strategies/` 维护——纯算法拆分到独立核心模块（`qqq-top3-core.js` / `strategy-lab.js` / `m5-tier.js` 等）并由原业务模块复用，适配模块通过 `contract.js` 的 `defineStrategy()` 注册到 `lib/strategies/index.js`；元数据必须完整（`id/group/groupLabel/name/summary/definition/standards/formulas/example/params/tab{href,label,module,anchor[,themeAnchor]}/codeRef`），求值函数只读统一入参（`bars/weeklyBars/min30Bars/series/points/rows/state/market/context/params`）并输出统一信封（`ok/strategyId/name/asOf/signal/score/exposure/confidence/reasons/metrics/detail/error`），禁止在求值函数内发起上游请求或读取页面状态；策略说明数据只从 `GET /api/strategies` 下发，禁止前端硬编码定义/公式/示例/锚点；新增或修改策略必须同步元数据、`scripts/test-strategies.js` 与既有策略单测。

## 3. 前端规则

- DOM 查询统一 `const $ = (id) => document.getElementById(id)`；用户输入/上游文本插入 HTML 前必须 `esc()`。
- 外部 JSON 与状态字段做空值/`Number.isFinite` 防护；异步竞态用签名或 in-flight 去重，避免旧响应覆盖新状态。
- 图表 hover 必须 `requestAnimationFrame` 合并，缓存 `getBoundingClientRect` 并在 resize/重绘失效。
- 共享组件与配置只用 `public/site-config.js`、`public/pin-banner.{js,css}`、`public/site-footer.{js,css}`、`public/strategy-guide.{js,css}`、`public/component-library.{js,css}`、`public/core/{app-runtime,dom-utils,api-client,ui-primitives,svg-chart-kit,chart-time-brush}.js`、`public/config/page-modules.js`、`lib/component-library.js` 等单一来源，禁止复制；新增共享脚本/样式只改 `server/html-shell.js` 的 `BASE_CSS/THEME_CSS/BASE_JS/THEMED_COMMON_CSS/THEMED_PRE_JS/THEMED_POST_JS` 与 `PAGE_SHELL/THEMED_SHELL` 清单（自动注入 10 旧页 + 5 主题页），不得逐页手写重复标签；模块元数据登记到 `public/config/page-modules.js`。
- 前端公共基建（强制）：统一运行时 `window.App = { bus, registry, dom, fmt, api, chart, pageModules, ui, timeBrush }`：`app-runtime.js` 提供 `bus`（事件 `app:refresh`/`data:updated`/`node:expanded`/`theme:changed`/`viewport:resized`/`chart:hover-date`）与 `registry`；`dom-utils.js` 挂 `App.dom`（`$`/`esc`/`debounce`/`rafThrottle`）与 `App.fmt` 并保持 `AppDom`（`esc` 全站唯一实现，禁止业务脚本重复定义，`lint-arch` 上限 1）/`UIKit` 兼容；`api-client.js` 挂 `App.api`（`getJson` 去重 + 超时、`createCachedClient`）并保留 `AppApi`；`svg-chart-kit.js` 挂 `App.chart`（`niceStep/niceTicks/scaleLinear/polylinePath/attachCrosshair`，尚无 `createSvg`）；`ui-primitives.js` 挂 `App.ui`（`stateBox/pillGroup/kpiStrip/termTip`）；`chart-time-brush.js` 挂 `App.timeBrush` 并桥接 `ChartZoom.syncBrush`；新代码与迁移模块统一使用，禁止再复制第二套工具/事件总线/fetch 样板。
- 样式分层：`public/styles/layers.css` 声明 `@layer reset, tokens, base, components, modules, pages, themes, overrides`，`public/styles/tokens.css` 是语义别名层唯一来源（`--c-*`/`--s-*`/`--r-*`/`--font-*`，含 `--c-up-bg`/`--c-down-bg`/`--c-warn-bg`/`--c-accent-bg`/`--c-chart-grid`/`--c-chart-axis`/`--c-tooltip-bg` 等，颜色只引用既有主题变量不重复定义）；新样式必须用语义 token，禁止新增 `!important` 与业务 CSS 硬编码 Hex，提交前必须通过 `node scripts/lint-arch.js`（当前基线 `!important=487`、`hardcodedHex=2073`、`escDefs=1`，零增量债务）；`themes.css` 既有 `!important` 迁移前必须用计算样式基线验证零 diff。
- 首屏壳层就绪门：全部 18 页加载 `site-header.css` 的 `html:not(.site-ready) body` 隐藏规则（3 秒 failsafe），共享 `etf-node.js` 在 `DOMContentLoaded` 标记 `html.site-ready`；禁止各页自行添加隐藏/显示脚本或内联样式。
- 主题页扩展只加独立文件（`theme-chrome`、`etf-peers`）与共享组件（`site-forecast`、`site-chart` 等）并注入 DOM，不改交付包原有渲染逻辑。
- 主题/视觉改动必须同时检查默认暗色与浅色主题（V1/V3/V4）以及深色 V2/V5；保留 A 股涨红跌绿语义。
- 动效统一（强制）：折叠/展开、打开引导动效、自动滚动、策略说明弹层等交互动效必须实现在共享组件（`etf-node.js` / `site-forecast.js` / `site-module-fold.js` / `strategy-guide.js`）并对旧页与五主题页同时生效；禁止只在默认页接线导致主题页遗漏，新增页面/主题必须一并纳入同一动效验收。

## 4. 文档与流程（顺序不可跳）

1. `git pull --rebase`，确认干净基线。
2. 写 `docs/REQ-YYYY-MM-DD-<主题>.md`：原文诉求 / 根因（有数据写数据）/ 方案（可复现）/ 验收（实测数字），状态先「进行中」。
3. 写 `openspec/changes/<change-id>/{proposal.md,tasks.md}`：
   - proposal 必须写「放弃的方案」与理由、风险、回滚；
   - tasks 用 `- [ ]`，每完成一项立即 `- [x]`；
   - 开工前查 `openspec/changes/` 是否有人占用同 id。
4. 先读 `openspec/specs/` 对应规范（视觉/组件/开发/测试/数据缓存/布局/主题页），**先改规范再改代码**（若引入新约束）。
5. 实现：先抽/复用组件，再改业务；一次改动只解决一件事，小步提交。
6. 测试：按 `openspec/specs/testing/spec.md` 跑完整验收矩阵，保存实测输出；未通过不进入下一步。
7. 收尾：勾选 tasks、proposal 状态改「已实现」、REQ 状态改「已实现」并补验收数据、更新 `openspec/specs/`（长期约束）、更新 `README.md` 与 `AGENTS.md` 顶部当日更新说明行（同一日期仅保留一行大方向摘要，细节归档 `docs/CHANGELOG.md`）。
8. 语义化 commit（`<type>(<scope>): <中文简述>`，body 说明为什么），一个 commit 只做一件事；完成后直接 `git push`（不 force）。

## 5. 失败即停（防止连续瞎改）

- 同一个现象修了两次仍出现：**停止继续打补丁**，回到根因层（数据/布局/选择器/加载顺序/共享组件）重查，并在 `docs/REQ-*.md` 记下根因与影响范围。
- 发现是同类问题（如多个主题页/多种图表/多个信息条）时，必须全量扫描同类位置并一次修完，不只修截图那一处。
- 用户指出「浪费空间 / 被裁切 / 重叠 / 尺寸异常 / 样式错乱」时，先量 DOM 实际尺寸/溢出/对比度，再改；改完必须复测相同指标并给数字。
- 不把「代码写完」当完成；不把「本地接口返回 200」当页面验收；不猜测浏览器效果。
- 不确定时先查 specs 与历史 REQ，再提方案；不要静默改变既有约定。

## 6. 常见陷阱

见 `AGENTS.md` 第五节（Windows 杀进程、缓存时间戳、force 预热 429、大对象序列化、`asOf` 类型、WAL checkpoint、gitignore 例外等）；新增踩坑必须追加到该表。
