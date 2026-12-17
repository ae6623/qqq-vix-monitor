# 需求记录：全站埋点（PV / UV / 点击 / 曝光 / 复制 / 页面流转 / 主题与模块排行）与共享页脚统计

- 日期：2026-12-18
- 状态：已实现

## 一、用户原始诉求

> 现在增加浏览记录，pv/uv/点击埋点，你设计一下，然后开干，存到缓存，定时异步刷到db就行

> 用户的ip需要保存，常规的埋点方案，你去搞定，然后开干

> 如果不好做，有免费的第三方，我们也可以介入，你评估下

> 可以，按你的来，你说的对

> 埋点要考虑浏览、点击、曝光、复制、复制的内容、汇总时间序列在的页面流转路径等

> 访问人数，放在最下方；ReadMe精简12-18内容

> 增加当前在线人数

> 增加访问次数：pv 累加

> 底部空间，垂直居中对齐

> 上面的空间太大了浪费空间了

> 当前在线，高亮

> 高度还是不对，你搞不定垂直居中，就靠上对齐

> 增加 最受欢迎的主题（以主题维度统计访问最高次数）

> 放在footer最下面

> 最受欢迎的主题，不要显示数字，默认的排除掉，因为一进来就是默认

> 增加最受欢迎的模块（点击率最高）

> 各个主题的模块名字应该是一样的，增加A.B.C埋点名称（主题.一级模块二级模块.三级模块）

> 各个主题的模块名字应该是一样的，增加A.B.C埋点名称（主题.一级模块二级模块.三级模块） 模块的命名虽然一样，但是不同主题的模块可以区分出来

> 如果小模块有区别，大模块一定是统一的

> A.B.C.D.E 也行的，无限扩展

（评估结论：继续自建。第三方免费方案普遍不保存原始 IP、依赖外网脚本/额外服务，不符合本项目零依赖、本地 SQLite 与「clone 下来就能跑」的约定；自建闭环成本低且完全可控。）

## 二、问题根因

1. 项目此前没有任何访问统计：无法知道哪些页面被访问、每日 PV/UV、点击/曝光/复制行为、页面流转路径与访问者 IP/UA/来源。
2. 页脚只有版本号。新增访问统计后最初上下留白过大、居中方案与正文末尾大段空白叠加；用户最终确认改为紧凑靠上对齐。
3. 主题页/旧页切换主题后缺少主题维度统计，无法知道哪些风格最受欢迎；默认主题 `default` 是进入站点的初始状态，若参与排行会长期占据第一，没有参考意义。
4. 曝光/点击此前没有模块维度归属：模块以 DOM 选择器（如 `section#testMod`、`main section[id]`）作为 target，跨主题同名模块无法合并统计，也无法计算点击率；五主题页与旧页同一语义模块的 DOM id 各不相同（如 `#lead`、`#matrix`、`#sec-forecast`、`#etfForecastModule`），需要统一的 A.B.C 模块命名与点击率排行。
5. 页脚缺少「最受欢迎的模块（点击率最高）」展示位。

## 三、解决方案

- **前端共享埋点 `public/site-analytics.js`**（16 页统一加载，`site-footer.js` 之后、`nav.js`/`theme-chrome.js` 之前）：
  - `localStorage.__site_vid_v1` 访客 ID（UV 依据）、`sessionStorage.__site_sid_v1` 会话 ID、`sessionStorage.__site_prev_path_v1` 上一页 path。
  - PV：`path`（去 query/hash）、`prev`、`title`、`referer`、`theme`、`ts`；`theme` 由 `currentTheme()` 多源解析（`data-theme` → `data-pack` 映射 → `/etf/<theme>` 路径 → `?theme=` → localStorage `THEME_KEY` → `SITE_CONFIG.DEFAULT_THEME`），规避埋点脚本早于主题脚本执行的问题。
  - 点击：捕获阶段监听可交互元素，`target` 取 `data-track` 或稳定选择器，`label` 取显式标签/aria-label/文本（≤90 字）。
  - 曝光：`IntersectionObserver` 观察 `[data-exposure], main section[id], main > section, [id$="Module"], .mag7-card`，可见 ≥0.35 上报一次；动态 DOM 500ms 防抖重扫。
  - 复制：捕获 `copy` 事件，上报来源 target/label 与复制内容（≤2000 字，保留换行）。
  - 队列满 30 条或 4 秒批量上报 `/api/analytics/collect`；`visibilitychange(hidden)`/`pagehide`/`beforeunload` 用 `sendBeacon` 兜底，不支持退回 `fetch(keepalive:true)`。
  - **点分模块命名（A.B.C.D.E…，层级不限）**：`public/site-config.js` 新增 `SITE_CONFIG.ANALYTICS_MODULES`（DOM id → `{code:'一级.二级.三级[.四级.五级…]', name:'中文名'}`），模块全名 = `${currentTheme()}.${code}`（如 `briefing.etf.realtime.forecast`），字符串直接拼接、不限制段数，可为 `主题.一级.二级.三级.四级.五级…` 无限扩展；同一语义模块在所有主题下 code 后缀一致、由第一段主题前缀区分；大模块（靠前的公共层级）跨主题/跨页统一（`etf.overview.verdict`、`etf.realtime.forecast`、`etf.realtime.kill`、`etf.charts.history`、`etf.research.conditions` 等），仅靠后的细分子模块允许按主题布局存在差异；`.mag7-card` 动态命名 `主题.leading.mag7.<key>`，未登记模块回退 `主题.页key.unknown.<slug>`。
  - **模块点击归属**：捕获阶段点击时用 `closest(EXPOSURE_SEL)` 找到所属模块容器，事件附带 `module`（A.B.C 全名）与 `moduleLabel`（规范中文名）；曝光事件的 `target` 同步改为 A.B.C 模块全名、`label` 为规范中文名。
- **服务端内存缓存 `lib/analytics.js`**：
  - 事件聚合到内存桶（pv/clicks/exposures/visitors/visits/copies/moduleClicks/events），按 `Asia/Shanghai` 自然日归档；IP 取 `x-forwarded-for` 首个地址（缺省 socket），保存 UA/referer/title/session/prev/theme；无合法 visitorId 用 `sha1(ip|ua)` 前缀 `ip_` 兜底。
  - 每 PV 保存 `theme`（`THEME_IDS` 校验 + `/etf/<theme>` 路径回退 + 旧数据 SQL CASE 回退）。
  - 30 秒 `setInterval` 交换快照单事务批量刷库（`ANALYTICS_FLUSH_MS` 可调）；失败并回内存并记 `lastError`；高水位 1500 事件异步 flush；进程退出同步兜底。
  - 主题排行：`overview()`/`summary()` 汇总主题访问次数时排除 `default`，按次数降序返回 `themes` 与 `topTheme`；查询结果叠加未落库缓存。
  - 模块点击率：`rankModules(exposures, clicks)` 按 `path+target` 聚合曝光与模块内点击，仅保留 `clicks>0 && exposures>0`，CTR = clicks/exposures，按 rate 降序、clicks 降序、exposures 降序、label 升序；`overview()`/`summary()` 输出 `modules`（前 20）与 `topModule`，并叠加内存待落库曝光/模块点击。
- **DB（`lib/db.js`）**：`analytics_pv`、`analytics_clicks`、`analytics_exposures`、`analytics_visitors`、`analytics_visits`（含 `ip/ua/referer/title/session/prev/theme`）、`analytics_copies`（含内容/IP）、`analytics_module_clicks`（模块内点击，主键 `day+path+target+label`）；保留 180 天启动清理；无 SQLite 时 JSON 降级到 `kv(analytics-store)`。
- **接口**：
  - `POST /api/analytics/collect`（48KB 上限，单批最多 80 条）：返回 `{ok:true, accepted}`。
  - `GET /api/analytics/summary?days=7&recent=100`：`today`、`days[]`（pv/uv/clicks/exposures/copies）、`pages[]`、`clicks[]`、`exposures[]`、`copies[]`、`recent[]`（浏览记录含 IP/UA/theme）、`themes[]`/`topTheme`、`modules[]`/`topModule`、`pageFlow{transitions,paths,sessions}`、`buffer`。
  - `GET /api/analytics/count`：`{ok, uv, pv, online, onlineWindowMs, themes, topTheme, modules, topModule}`（累计 PV、累计去重 UV、近 5 分钟在线去重访客、排除 `default` 的主题排行、模块 CTR 排行）。
  - `/api/cache/stats` 增加 `analytics` 缓冲/刷库状态。
- **共享页脚 `public/site-footer.{js,css}`**（16 页统一，全部收敛到该组件）：
  - 四行：`#appVer`（版本号+免责声明，读 `SITE_CONFIG`）→ `#visitCount`（`访问次数：pv · 访问人数：uv · 当前在线：online`，其中 `.visit-online` 用 `var(--sky,#38bdf8)`（主题页 `var(--tc-accent)`）加粗 700 高亮）→ `#topModule`（`最受欢迎的模块：{label} · {主题.一级.二级.三级}（点击率 {ratePct}%）`，读 `/api/analytics/count` 的 `topModule`；无数据「暂无」）→ `#topTheme` 最下方（`最受欢迎的主题：{name}`，不显示数字，读 `/api/analytics/count` 的 `topTheme` 并映射 `SITE_CONFIG.THEMES` 名称；无数据「暂无」）。
  - 布局：用户明确放弃垂直居中，改紧凑靠上对齐——`.site-foot` `align-items:flex-start`、padding 桌面 `8px 16px 10px`（≤720px `8px 12px 10px`）；同步收敛 `.wrap` 与主题页主容器底部 padding 至 12px（V2 `.desk` 88→12、V3 `.page` 96→12、V4/V1/V5 统一 12）。

## 四、验收结果

1. **接口冒烟（curl，2026-12-18）**
   - `POST /api/analytics/collect`（带 `X-Forwarded-For`、`theme`）返回 `accepted`；`GET /api/analytics/summary?days=1` 的 `recent[].ip/ua/referer/session/theme`、`copies[].content`、`pageFlow.transitions/paths`、`days[]` 五指标齐全；30 秒后 SQLite 六张表行数增长，flush 前后 summary 不重复计数；`/api/cache/stats.analytics` 返回 `flushCount/lastFlushAt/pendingEvents`。
   - `GET /api/analytics/count` 实测返回：`{"ok":true,"uv":166,"pv":487,"online":41,"onlineWindowMs":300000,"themes":[{"theme":"briefing","visits":34},{"theme":"editorial","visits":8},{"theme":"cyberhud","visits":4},{"theme":"terminal","visits":2}],"topTheme":{"theme":"briefing","visits":34}}`——`default` 已从主题排行排除；`/api/analytics/summary` 的 `themes/topTheme` 与之一致。
2. **页脚视觉与对比度（Playwright，1440/390）**
   - `/etf/briefing`、`/m5?theme=terminal`、`/etf/cyberhud` 四行依次为版本号、访问统计、最受欢迎的模块、最受欢迎的主题；`#topTheme` 文本为 `最受欢迎的主题：V3 私财简报`（无数字），位于 footer 最下方；`#topModule` 实测文本 `最受欢迎的模块：预判与决策矩阵 · briefing.etf.realtime.forecast（点击率 100%）`。
   - 模块点击率实测（Playwright，`/etf/briefing`）：点击 `#matrix` 内按钮后 `/api/analytics/count.topModule` 返回 `{"path":"/etf/briefing","target":"briefing.etf.realtime.forecast","label":"预判与决策矩阵","clicks":1,"exposures":1,"rate":1,"ratePct":100}`；点分名称为 `主题前缀.一级.二级.三级[.四级…]`（层级可无限扩展），主题前缀区分不同主题，大模块前缀跨主题统一。
   - `.visit-online` 全主题对比度：默认 `#38bdf8` 9.19、V1 `#4758e0` 5.61、V2 `#3b82f6` 5.32、V3 `#23468c` 8.07、V4 `#111510` 16.64、V5 `#f59e0b` 9.78，均 ≥4.50 且 `font-weight:700`。
   - 页脚高度桌面 74px / 手机 90px，页脚顶部 padding 8px、底部 10px，靠上对齐；`scrollWidth === clientWidth` 0 横向溢出，console error 0。
3. **自动回归**：`node scripts/verify-ui.js` 全矩阵 16 页 × 桌面/手机（32 项）断言 `analyticsReady`、`#visitCount` 数值格式、`.visit-online` 高亮、`#topModule` 格式、`#topTheme` 无数字格式，退出码 0（32/32 PASS）。
4. **文档同步**：`openspec/specs/{components,data-and-cache,testing}/spec.md`、`README.md`、`AGENTS.md` 顶部更新说明已更新；本 REQ 与 `openspec/changes/analytics-tracking/{proposal,tasks}.md` 状态更新为已实现。
