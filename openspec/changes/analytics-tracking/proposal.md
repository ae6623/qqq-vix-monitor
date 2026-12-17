# Proposal：全站埋点（PV / UV / 点击 / 曝光 / 复制 / 页面流转 / 主题与模块排行）与共享页脚统计

- change-id：`analytics-tracking`
- 日期：2026-12-18
- 状态：已实现

## 背景

用户要求增加浏览记录、PV / UV / 点击埋点，并明确「用户的 IP 需要保存」，后续扩展为曝光、复制及复制内容、按日时间序列、页面流转路径、访问次数/访问人数/当前在线、「最受欢迎的主题（排除默认主题、不显示数字）」与「最受欢迎的模块（点击率最高）」，全部展示在共享页脚；模块名称要求各主题一致并采用点分 A.B.C.D.E… 可无限扩展命名（主题.一级.二级.三级…），不同主题通过主题前缀区分，大模块必须统一。采用常规埋点方案：事件先写内存缓存，30 秒定时异步刷入 SQLite。评估过免费第三方（GA4 / 百度统计 / Cloudflare Web Analytics / 自建 Umami、Plausible），最终决定自建。

## 设计决策

1. **自建而非第三方**：项目零依赖、本地 SQLite + 静态前端；第三方方案普遍不保存原始 IP、需外网脚本或额外容器/数据库，违背「clone 下来就能跑」，且受广告拦截/限流影响。自建只需一个共享前端脚本 + 单服务端模块 + 6 张表。
2. **前端唯一共享脚本 `public/site-analytics.js`**：全部 16 页在 `site-footer.js` 之后、`nav.js`/`theme-chrome.js` 之前加载，IIFE 暴露 `window.SiteAnalytics = { visitorId, track, trackExposure, flush }`；`localStorage.__site_vid_v1` 访客 ID（UV 依据）、`sessionStorage.__site_sid_v1` 会话 ID；PV 上报 path（去 query/hash/token）、prev、title、referer、theme、ts；捕获阶段点击；`IntersectionObserver` 曝光 + `MutationObserver` 500ms 重扫；`copy` 事件上报复制内容（≤2000 字）与来源；队列 4s / 满 30 条批量上报，`visibilitychange`/`pagehide`/`beforeunload` 用 `sendBeacon` 兜底。
3. **主题维度解析**：`currentTheme()` 依次读取 `html[data-theme]`、`html[data-pack]` 映射（v1→editorial … v5→cyberhud）、`/etf/<theme>` 路径、`?theme=`、localStorage `THEME_KEY`、`SITE_CONFIG.DEFAULT_THEME`。埋点脚本先于 nav/theme-chrome 执行，必须多源解析，否则主题页/切主题后统计失真。
4. **服务端内存缓存 `lib/analytics.js`**：`record()` 校验并聚合到内存桶（pv/clicks/exposures/visitors/visits/copies），按 `Asia/Shanghai` 自然日归档；每个 PV 保存 IP（`x-forwarded-for` 首个地址，缺省 socket）、UA、referer、title、session、prev、theme；无合法 visitorId 时退回 `sha1(ip|ua)` 前缀 `ip_`；事件时间限制在当前时间前 15 分钟 ~ 后 1 分钟，单批最多 80 条。
5. **定时异步落库**：`setInterval` 默认 30s（`ANALYTICS_FLUSH_MS` 可调）交换内存快照并调用 `db.analyticsFlush` 单事务批量 upsert；失败把快照并回内存并记录 `lastError`；高水位 1500 事件触发 `setImmediate(flushAsync)`；进程 `exit` 同步兜底 flush。
6. **主题排行与 excludes**：`overview()/summary()` 汇总主题访问次数，排除 `default`（进入站点的默认主题，长期占据第一无参考意义）；`topTheme` 取非默认主题中访问次数最高者，无则 `null`；footer 按 `SITE_CONFIG.THEMES` 映射名称显示 `最受欢迎的主题：{name}`（不显示次数，无数据显示「暂无」）。
7. **接口**：`POST /api/analytics/collect`（48KB 上限，返回 `{ok:true,accepted}`）；`GET /api/analytics/summary?days=7&recent=100` 返回 `today`、`days[]`、`pages[]`、`clicks[]`、`exposures[]`、`copies[]`、`recent[]`（含 IP/UA/theme）、`themes/topTheme`、`pageFlow`、`buffer`；`GET /api/analytics/count` 返回 `{ok, uv, pv, online, onlineWindowMs, themes, topTheme}`；查询叠加未落库缓存，实时且不重复计数。
8. **DB Schema（`lib/db.js`）**：新增 `analytics_pv`、`analytics_clicks`、`analytics_exposures`、`analytics_visitors`、`analytics_visits`（含 `theme` 列 + `PRAGMA` 迁移 `ADD COLUMN`，旧数据 SQL CASE 回退）、`analytics_copies`；JSON 降级写入 `kv(analytics-store)`；保留 180 天启动清理。
9. **共享页脚 `public/site-footer.{js,css}` 四行统一**：`#appVer` → `#visitCount`（`.visit-online` 用 `var(--sky)`/`var(--tc-accent)` + 加粗 700 高亮）→ `#topModule`（`最受欢迎的模块：{label} · {主题.一级.二级.三级…}（点击率 {ratePct}%）`）→ `#topTheme` 最下方；用户明确取消底部垂直居中，采用紧凑靠上对齐（padding 桌面 8/16/10、≤720px 8/12/10，`align-items:flex-start`），并收敛 `.wrap` 与五主题主容器底部 padding 到 12px 以消除正文末尾大段空白。
10. **点分模块命名（A.B.C.D.E…，层级无限扩展）**：`site-config.js` 新增 `SITE_CONFIG.ANALYTICS_MODULES`（DOM id → `{code, name}`）作为唯一映射；模块全名 `${currentTheme()}.${code}`，字符串拼接不限制段数，如 `briefing.etf.realtime.forecast` 或更深的 `主题.一级.二级.三级.四级.五级`；第一段主题前缀区分不同主题，同一语义模块 code 后缀跨主题一致；大模块（靠前公共层级）必须全站统一，仅靠后细分子模块允许按主题布局存在差异。曝光 target 同步改为点分模块全名、label 为规范中文名；点击通过 `closest(EXPOSURE_SEL)` 归属模块并附带 `module/moduleLabel`。
11. **模块点击率 CTR**：新增 `analytics_module_clicks`（主键 `day+path+target+label`），`rankModules` 按 `path+target` 聚合曝光与模块内点击，仅保留 `clicks>0 && exposures>0`，CTR = clicks/exposures，按 rate 降序、clicks 降序、exposures 降序、label 升序；`overview()/summary()` 输出 `modules`（前 20）与 `topModule`，并叠加内存待落库曝光/模块点击；`/api/analytics/count` 同步返回 `modules/topModule`，页脚 `#topModule` 展示并显示 CTR 百分比。
12. **文档与守门**：`scripts/verify-ui.js` 增加 `analyticsReady`、`#visitCount` 数值格式、`.visit-online` 高亮、`#topModule` 格式、`#topTheme` 无数字格式断言；同步 REQ、specs（components / data-and-cache / testing）与 README/AGENTS 更新说明。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 接 GA4 / 百度统计 / Cloudflare Web Analytics | 普遍不保存原始 IP、数据在第三方、需外网脚本且可能被广告拦截；与「clone 下来就能跑」和零依赖约定冲突，用户明确要求保存用户 IP。 |
| 自建 Umami / Plausible | 需要额外数据库/容器与部署成本，远超本项目单进程 Node + 内置 SQLite 的边界。 |
| 每条事件直接写 SQLite | 高频点击同步落盘阻塞事件循环；用户明确要求「存到缓存，定时异步刷到 db」。 |
| 只存聚合 PV/UV 不存原始访问 | 无法满足「浏览记录」与「保存用户 IP」；因此增加 `analytics_visits` 原始访问记录（含 IP/UA/referer/theme）。 |
| 用 IP 直接当 UV 唯一键 | NAT/同网段会低估 UV；采用前端持久 visitorId 为主、IP+UA 哈希兜底，IP 单独字段完整保存。 |
| 在每页内联埋点代码 | 违反单一来源约定；统一抽到 `public/site-analytics.js` 并写入 16 页加载清单。 |
| 主题排行包含 `default` 或显示次数 | `default` 是所有新访客的初始主题会长期霸榜；用户明确要求「不要显示数字，默认的排除掉」。 |
| 页脚继续垂直居中 / 保留大上下 padding | 正文与页脚叠加后上方出现大段空白，用户指出「上面的空间太大了」「搞不定垂直居中，就靠上对齐」，改紧凑靠上并收敛主容器底部 padding。 |
| 用 DOM 选择器/页面 id 作为模块 key | 跨主题同名模块 DOM id 不同、无法聚合 CTR，也无法区分不同主题同一模块；改为 `SITE_CONFIG.ANALYTICS_MODULES` 统一映射 + 主题前缀的点分模块全名。 |
| 模块命名写死固定三段或仅按页面/主题各自命名 | 用户明确「A.B.C.D.E 也行的，无限扩展」「大模块一定是统一的」；实现按点分字符串无限层级，大模块前缀全站统一，仅靠后细分子模块允许主题差异，禁止写死段数。 |
| 直接以曝光/点击原始计数或全站点击绝对数排「最受欢迎模块」 | 大模块曝光多会天然占优，用户要求「点击率最高」；采用 clicks/exposures 的 CTR，且要求 clicks>0、exposures>0 避免 0 曝光脏数据。 |

## 风险与回滚

- 风险：`analytics_visits` 随时间增长；通过 180 天保留清理控制，SQLite 单机看板量级可控。
- 风险：静态 HTML 新增脚本引用需 16 页同步；已批量写入并由 `verify-ui.js` 断言守门。
- 风险：`sendBeacon` 在部分老浏览器不可用；已降级 `fetch(..., { keepalive: true })`，失败静默不影响页面。
- 回滚：删除 `lib/analytics.js`、`public/site-analytics.js` 及 16 页引用与 `server.js` 路由/统计字段，恢复 `site-footer.{js,css}` 为版本号单行；db 新表可保留或手动 `DROP`。

## 验收

见 `docs/REQ-2026-12-18-全站埋点PV-UV-点击与IP保存.md` 与 `tasks.md`。
