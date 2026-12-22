# 组件规范（Component Spec）

> 原则：**一个组件只有一个事实来源**。新增/修改前先在本文件登记，禁止复制粘贴常量、渲染逻辑或样式到另一处。

## 1. 共享组件清单

| 组件 | 文件 | 作用域 | 关键契约 |
|---|---|---|---|
| 全站配置 | `public/site-config.js` | 全部页面 | `window.SITE_CONFIG`：`APP_VERSION`、`FOOTER_DISCLAIMER`、`FOOTER_NOTICE`、`THEME_KEY`、`DEFAULT_THEME`、`THEMES`、`PACK_THEME_PATHS`、`TABS`、`PACKS`、`RAILS`（旧页页内锚点，键为 Tab href）、`ANALYTICS_MODULES`。版本号/Tab/主题/页内锚点/页脚声明配置只改这里。 |
| 全站埋点组件 | `public/site-analytics.js` | 全部 16 页 | `window.SiteAnalytics = { visitorId, track, trackExposure, flush }`：唯一埋点实现；`localStorage.__site_vid_v1` 访客标识（UV 依据）、`sessionStorage.__site_sid_v1` 会话 ID、`sessionStorage.__site_prev_path_v1` 上一页路径；加载即上报 PV（`path` 去 query/hash、`title`、`referer`、`prev`）；捕获阶段收集可交互元素点击（`target` 稳定选择器/`data-track` + `label`，并附带最近模块容器的 `module`/`moduleLabel` 用于模块点击率）；`IntersectionObserver` 自动曝光 `[data-exposure], main section[id], main > section, [id$="Module"], .mag7-card`（每页每 target 一次，阈值 0.35，动态 DOM 500ms 重扫），曝光与点击的模块标识统一走 `SITE_CONFIG.ANALYTICS_MODULES` 的点分名称 `主题.一级.二级.三级（可继续 .四级.五级…无限扩展）`；`copy` 事件上报复制来源 target/label 与复制内容（≤2000 字）；队列满 30 条或 4s 批量上报 `/api/analytics/collect`，`visibilitychange(hidden)`/`pagehide`/`beforeunload` 用 `sendBeacon` 兜底，不支持时 `fetch keepalive`。禁止页面内联埋点或另写第二套上报。 |
| 全站页脚组件 | `public/site-footer.js` + `public/site-footer.css` | 全部 16 页 | `window.SiteFooter.mount()`：唯一页脚实现，旧页与主题页均生成 `footer#tcFooter.site-foot > .site-foot-inner > .ver-pill#appVer + .visit-count#visitCount + .top-module#topModule + .top-theme#topTheme + .foot-notice#footerNotice` 五行；版本号唯一来源 `SITE_CONFIG.APP_VERSION`，免责声明唯一来源 `SITE_CONFIG.FOOTER_DISCLAIMER`，组件按 `版本号（免责声明）` 拼接；底部声明唯一来源 `SITE_CONFIG.FOOTER_NOTICE`，渲染为最下方 `#footerNotice`（`role="note"`，文案「⚠️本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议」，字号 10.5px、max-width 960px）；`#visitCount` 读取 `GET /api/analytics/count` 显示 `访问次数：pv · 访问人数：uv · 当前在线：online`（访问次数=累计 PV，访问人数=累计去重 UV，当前在线=近 5 分钟有访问的去重访客），其中 `.visit-online` 高亮（旧页 `var(--sky, #38bdf8)`、主题页 `var(--tc-accent)` 且 `font-weight:700`，全主题对比度 ≥4.5）；`#topModule` 位于 `#topTheme` 之前，读同一接口 `topModule`（按模块点击率 CTR = 模块内点击次数 / 模块曝光次数最高，仅统计 clicks>0 且 exposures>0，并列按点击次数、曝光次数、名称排序）并显示 `最受欢迎的模块：{中文名} · {主题.一级.二级.三级…}（点击率 {ratePct}%）`（模块名层级不限，无数据为「暂无」）；`#topTheme` 位于 `#topModule` 之后、`#footerNotice` 之前，读同一接口 `topTheme`（按主题维度累计访问次数最高，排除 `default` 默认主题）并以 `SITE_CONFIG.THEMES` 映射名称显示 `最受欢迎的主题：{name}`（无数字，无数据时为「暂无」），mount 后请求并在 2s 后刷新一次；页脚纯文本五行：无背景色、无边框、无胶囊底色，字体灰色（旧页 `var(--muted)` / 主题页 `var(--tc-muted)`），`.site-foot` 采用 flex 水平居中、靠上对齐（`align-items:flex-start`，桌面 padding `8px 16px 10px`、≤720px `8px 12px 10px`，不再使用大留白/垂直居中），≤720px 文本自动换行。禁止再维护 `.tc-footer/.tc-ver/.ver-pill` 第二套或按主题覆盖页脚底色/边框。 |
| 全站顶部组件 | `public/site-header.js` + `public/site-header.css` | 全部 16 页 | `window.SiteHeader.topbarHtml(opts)` + `formatAsof(value)`：唯一顶部栏 DOM 模板（品牌行 + `.top-actions`，控件顺序固定 LIVE/asof/QQQ 开关/设置/刷新/主题下拉，按 opts 能力开关；全部 16 页完整操作栏，主题页用 `tc*` 独立 id 避免重复），旧页 `nav.js` 与主题页 `theme-chrome.js` 必须复用，禁止各自拼接模板；`titleSub` 为空时不输出空 `<span>` 与多余空格。样式唯一来源 `public/site-header.css`：`header.topbar.site-header` + `div.ticker.site-header`，按 `html[data-theme="editorial\|terminal\|briefing\|tqqq\|cyberhud"]` 提供五主题品牌/导航/控件样式；旧页与主题页必须渲染同一套 class/DOM，禁止再维护第二套 `.tc-topbar/.tc-brand/.tc-nav` 样式。 |
| 全站设置面板 | `public/site-settings.js` + `public/site-settings.css` | 全部 16 页 | `window.SiteSettings.mount(cfgBtn)` + `runAfterConfigLoad({ refreshId, cfgId })`：旧页与主题页共用同一 `#cfgModal` 设置面板与 API Key/运行配置交互，禁止在页面脚本复制弹窗实现；全部 16 页按 `site-header.{css,js}` 之后加载。 |
| 壳层就绪门 | `public/site-header.css` + `public/etf-node.js` | 全部 16 页 | `html:not(.site-ready) body { visibility: hidden; animation: site-ready-failsafe 0s linear 3s forwards; }`；`etf-node.js` 在 `DOMContentLoaded`（底部同步脚本 nav/theme-chrome/模块折叠/节点挂载执行完）执行 `mountSummaries()` 后添加 `html.site-ready`，首帧不绘制未样式化裸顶栏/未折叠页面；脚本异常时 3 秒 CSS failsafe 自动显示；禁止逐页加内联 gate 或复制规则。 |
| 策略置顶条 | `public/pin-banner.js` + `public/pin-banner.css` | 旧页（`nav.js`）与五风格主题页（`theme-chrome.js`） | `window.SitePinBanner.mount(el, { variant: 'legacy'\|'theme' })`；内部 DOM `.pin-tag` + `.pin-text`（含 `.pin-num`、`.pin-tier`、`.pin-pct.pos/.neg` 绿涨红跌）；数据固定 `/api/state`；跑马灯类 `.pin-marquee-host`/`.pin-track`/`.pin-copy`。 |
| 旧页公共壳层 | `public/nav.js` + `public/ui-kit.js` + `public/components.css` + `site-header.css` | 旧页 11 个 HTML | `header.topbar.site-header`、`nav.top-nav.ticker-nav`、`#globalPinBanner`、`footer.site-foot`；只负责容器与视觉，不重复置顶条/配置逻辑。 |
| 主题页公共壳层 | `public/etf-themed/theme-chrome.js` + `theme-chrome.css` + `site-header.css` | 5 个主题 HTML | `#tcTopbar.tc-shell-head` 内渲染与旧页同构的 `header.topbar.site-header` + `div.ticker.site-header`（独立第二行导航 + `#tcTicker`），随后 `nav.tc-subnav` 页内锚点、`section#globalPinBanner.tc-pin`、`footer#tcFooter`；`theme-chrome.js` 设置 `documentElement.dataset.theme = pack.theme` 复用旧页五主题变量；品牌文案读 `SITE_CONFIG.TABS` 的 `/etf` 项；交付包自带旧 header/topbar 用 `.topbar:not(.site-header)` 隐藏。 |
| 页内导航栏 | `public/page-rail.js` + `public/page-rail.css` | 旧页 11 个（`nav.js` 读 `SITE_CONFIG.RAILS`，含 `/etf?theme=default`）与五风格主题页（`theme-chrome.js` 读 `PACKS[pack].subs`） | `window.SitePageRail.mount(items, opts)`：宽屏（≥1180px）左侧悬浮竖向纯图标栏 `#pageRail`（主题化半透明毛玻璃圆角框 `--rail-bg/--rail-border/--rail-fg/--rail-active-*`，宽 56px、`left: 14px` 垂直居中，38×38 图标按钮，仅 `title`/`aria-label` 提供文字提示，不显示可见标签），点击/滚动高亮；窄屏隐藏侧栏，主题页沿用顶部 `.tc-subnav` 横向换行锚点，旧页由组件生成 `.page-rail-mobile` 文字胶囊条；`html.has-page-rail` 给五主题主容器与旧页 `.wrap` 预留左侧安全区。 |
| 编号节点组件 | `public/etf-node.js` | 旧页 `/etf` 预判节点、五主题页与 `etf-peers.js` / `site-forecast.js` / `etf-diff.js` | 唯一节点标题/头部/折叠动效入口 `window.EtfNode = { formatIdx, summaryHtml, headHtml, mountSummaries, animateFold, expandRelated }`：`summaryHtml/headHtml` 输出编号徽标 `.etp-node-idx` + 标题 `.etp-node-title` + 可选 pill/KPI + 状态提示 `.etp-fold-hint`（仅折叠节点）+ 箭头 `.etp-fold-caret`（仅折叠节点）+ 次行说明 `.etp-node-sub`，**禁止输出类型标签（模块/子模块）**；`formatIdx(key, prefix)` 支持前缀层级（旧页全市场对比 `⑥` → `⑥-1…`，未来一周固定无前缀 `③ / ③-x`，主题页全市场对比无前缀 → `①…④`）；旧页静态节点用 `data-etf-node` + `data-node-idx/title/sub` 由 `mountSummaries()` 统一填充，页面与模块不得手写重复 summary 结构；`animateFold(det, opening, duration, done)` 是全站 `.etp-fold` 折叠/展开默认动效（WAAPI 动画 `.etp-fold-body` 高度/内边距/透明度，默认 620ms，`prefers-reduced-motion` 或无 WAAPI 直接落终态）；文档级捕获 `click` 委托拦截 `.etp-fold > summary` 统一走该动效，展开前同步派发 `toggle` 与 `site:foldopen`，禁止各页重写动画/点击拦截；用户点击展开动画结束后自动展开同层下个兄弟节点与父节点首个子节点（`foldLane / nextSiblingFold / firstChildFold / autoExpandRelated`，顶层节点统一以 `main` 为同层容器按文档顺序衔接、可跨展示包装容器，嵌套子节点在自身父折叠容器内查找），用户点击收起动画结束后自动展开同层下个兄弟节点（`autoExpandNext`，不展开子节点）；任意被自动激活的父节点展开后也会沿首子链自动展开第一个子节点（`autoOpenFirstChild`，动态子节点通过 `MutationObserver` 接力，目标收起时断开观察器），不展开同层兄弟、不级联；`prefers-reduced-motion` / 无 WAAPI 时同步立即触发。 |
| 全站模块折叠增强 | `public/site-module-fold.js` | 7 个非 ETF 旧页（`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo`）与 5 个五风格主题页（`/etf/editorial`、`/etf/terminal`、`/etf/briefing`、`/etf/tqqq`、`/etf/cyberhud`） | 依赖 `etf-node.js` 与 `etf-peers.css`；扫描 `main.wrap` 直接子级顶层 `<section>`（跳过 `#globalGlossary` / `.global-glossary`）包装为 `details.etp-fold.etp-node-fold.site-fold-node`（`data-site-fold=<section.id>`），复用 `EtfNode.summaryHtml` 生成编号标题；Tab 首次打开时首个顶层节点默认展开（`open=true`）并在 DOMContentLoaded 后调用 `EtfNode.expandRelated(first)` 自动展开第二个兄弟模块，其余默认收起；优先 `data-fold-title`，否则取首个 `h2`；单卡 section 隐藏 body 内重复 eyebrow/h2 标题块并保留右侧控件，容器型 section 保留子卡片标题；hash 指向折叠内模块时自动展开并滚动；展开时把 `site:foldopen` 转为同步 `site:moduleexpand`（带模块 id），各页既有渲染函数按真实宽度重绘隐藏图表。禁止在页面重复写折叠包裹或标题提取逻辑。 | 主题页按 `html[data-pack]` 读取 `SITE_CONFIG.PACKS[pack].fold`（`host`：v1 `.main-wrap` / v2 `main.desk` / v3 `main.page` / v4 `main.wrap` / v5 `main.shell`；`skip`：v1/v5 的隐藏 `sec-forecast`）解析宿主，标题优先 `data-fold-title` → 单 `h2` → `aria-label` → `eyebrow`；`tidyThemeHeader` 仅在 section 只有 1 个 `h2` 时隐藏重复标题与前置 kicker/序号，多列容器保留两列标题；包装 `#etfPeersModule` 时调用 `window.setEtfPeersPrefix(②)` 使其内部子节点编号为 ②-1/②-2…；五主题节点 token 由 `html[data-pack="v1".."v5"] .site-fold-node` 提供，V1 主容器无 flex gap 用 pack 外边距规则预留留白。
| ETF 实时预判 | `public/site-forecast.js` + `site-forecast.css` | 旧默认页（`#etfForecastMain`）与 5 主题页（`#etfForecastModule`） | 全站唯一预判实现，暴露 `window.SiteForecast = { render, mountTheme }`；数据 `/api/etf`（`forecast` + `forecastV2`）；在同一宿主容器内通过参数化 `renderPanel` 上下并列渲染 `.sfc-panel[data-sfc-ver="v1"]`（V1 经典版）与 `.sfc-panel[data-sfc-ver="v2"]`（V2 夜盘双擎升级版：叠加 QQQ 夜盘 + NQ00Y 当月连续 + 停牌锁定胶囊），每面板含版本徽标头、三行预判表与各自独立绑定 `ChartZoom` 的 10:00–15:00 历史折线（`details.sfc-history[open]` 始终渲染，零重复 `id`）；主题差异只走 `--sfc-*` 变量（V4 纯黑白灰零黄色）；旧实现 `etf-themed/etf-forecast.*` 已删除。旧页传 `opts.nodes = { v1:{idx:'①'}, v2:{idx:'②'} }`，五主题页由 `renderTheme()` 传 `nodes: themeNodeConfig()`（取外层 ① 徽标前缀生成 `①-1` / `①-2`）时两者均为 `details.sfc-node-fold` 并回写 `_sfcOpen`；旧页与五主题页首次加载（`!introPlayed`，且 `prefers-reduced-motion` 未开启）均自动播放引导动效：V1 先展开显示约 0.48s → 900ms 缓慢折叠（高度/透明度过渡）→ 间隔 180ms → V2 1000ms 缓慢展开；结束后 V1 收起、V2 展开，并通过 `window.scrollTo({ behavior: 'smooth' })` 平滑滚动将 V2 顶部定位到视口（sticky 顶栏偏移自动扣除；`prefers-reduced-motion` 直接瞬时定位），两个节点之后均可手动折叠/展开，引导状态封装在 `SiteForecast` 内全站共享、每页只播放一次，`_sfcIntroDone`/`_sfcIntroRunning` 防止刷新重入；`opts.nodes.v1.staticOpen` 仍保留给需要静态常显的调用方，但旧页与五主题页均不使用；主题页 `#etfForecastModule` 声明 `data-fold-managed-children`，外层 ① 自动展开时不得覆盖预判组件自身 V1/V2 展开态。 |
| V1 / V2 预判与现价差异对照 | `public/etf-diff.js` + `etf-diff.css` | 旧默认页 `/etf` 宿主 `#etfDiffBox`（可扩展主题页） | 唯一三版本差异对照组件，暴露 `window.EtfDiff = { render, repaint }`；`render(host, { forecast, forecastV2, etfs, updatedAt, review })` 生成 ④ 折叠节点 `#etfDiffCard`（复用 `EtfNode.summaryHtml`，保留 `wasOpen` 展开态；摘要次行附 `review.compareHistory.overlapDays` 共同样本信息）。数据口径：核心 ETF × 开盘 / 收盘 / 实时三场景（`live.items` 缺失不出实时行）；中枢优先 `adj*Pct` 否则区间中点；`V2−V1 = V2 中枢 − V1 中枢`；偏差 = `|中枢 − etf.chgPct|`，区间命中 `lo ≤ chgPct ≤ hi`，逐行偏差四舍五入到 0.01pp 相等记持平。展示拆两组：`.ed-now-group`「即时贴近度（盘中动态）」沿用当前现价偏差，主结论仅按实时平均绝对偏差判定（无实时退回收盘并标注主判定），必须注明是即时贴近度不是历史胜率；`.ed-hist-group`「历史累计对照（已收盘日同口径交集）」读取 `review.compareHistory`，输出共同样本 `N` 日徽章（`<20` 日标「样本累积中」并转义显示 `&lt;20`）、开盘/收盘/实时 `V1 vs V2` MAE 与方向/区间率；`daily.length >= 2` 时渲染可折叠 `<details class="ed-hist-daily">` 逐日回溯表（日期 / 开盘 V1 vs V2 / 收盘 V1 vs V2 / 实时 V1 vs V2 / 当日胜者，窄屏在 `.ed-hist-table-wrap` 容器内横向滚动，不撑破页面）。输出 KPI / 场景 chip / 9 列对照表 / 三张手写 SVG：图 0 位于展开区最上方，读取 `forecast.liveHistory` / `forecastV2.liveHistory` 逐小时点位（过滤 09 点按小时升序合并，每标的 `pts` 保留全部 `live.hours` 槽位以 `live.hours` 索引对齐，`liveMid` 优先 `adjLivePct` 否则区间中点），按标的独立面板（纵轴为该标的涨跌幅 %）：V1 实线 + 圆点、V2 虚线 + 菱形、现价水平虚线 + 右侧菱形；每面板头部直标标的代码名称、现价价格与涨跌幅（红涨绿跌）、最新 V1 / V2 及与现价绝对偏差 `(xxpp)`，右侧现价标注；**每个 V1/V2 小时点位直标版本号 + 价格 + 涨跌幅**（点位价格 = `price / (1 + chgPct / 100) × (1 + pct / 100)` 保留 3 位小数，涨跌红涨绿跌；桌面 `W ≥ 720` 单行 `V1 ¥2.184 +1.84%`，窄屏 `W < 720` 两行 `V1 ¥2.184` / `+1.84%` 基线间距 13px，头部两行布局；标签按字符宽度与矩形碰撞自动避让且 `pointer-events: none` 不挡热区）；逐小时透明热区 `data-ed-live` 悬停读数含代码名称、小时、V1、V2（百分比带换算价格）、`V2−V1`、现价、当前偏差与胜者；图 1 每场景 V1、V2 双泳道（左侧 V1/V2 标签，V1 实心区间 + 圆点中枢，V2 斜纹 pattern 区间 + 菱形中枢，行间连线 + `V2−V1` 带色标注，现价竖向虚线 + 菱形，窄屏隐藏数值标签保留形状纹理）、图 2 每场景 V1/V2 偏差条（泳道标签、胜者描边加粗败者半透明、条末直标数值）、悬停读数（事件委托绑定在宿主 `#etfDiffBox` 防重渲染丢失，`data-ed-row` 对应行、`data-ed-live` 对应实时点位）、口径脚注；`viewBox` 宽度按容器真实宽度（扣除 `#etfDiffRangeWrap` padding）自适应。文档捕获 `toggle` 在 `#etfDiffCard` 展开同步阶段 `paintCharts()`（先于折叠高度测量，同时重绘实时折线、区间图与偏差图），`resize` rAF 合并重绘；配色只走 `--ed-*` 语义 token（默认映射 `--etp-*`，tqqq 覆盖，涨跌走 `--etp-up/--etp-down`），禁止在 JS 写死颜色。 |
| 中期选举走势对比 | `public/etf-midterm.js` + `etf-midterm.css` | 旧默认页 `/etf` 节点 ⑥ 宿主 `#etfMidtermBox` 与五主题页 `#etfMidtermThemeBox` | 唯一实现 `window.EtfMidterm = { mount, mountTheme, repaint, refresh }`，数据 `/api/etf-midterm`（12h 缓存，旧页刷新按钮 `refresh(true)` 强制回源）；旧页渲染编号折叠节点 `details#etfMidtermCard`（复用 `EtfNode.summaryHtml`，编号 `⑥`，默认收起，位于 `#etfReviewBox` 之后），五主题页 `mountTheme()` 在 `#etfForecastModule` 所在外层折叠节点之后插入 `#etfMidtermThemeBox.mt-theme-box.etp-chart-scope` 并渲染 `.mt-node.mt-theme-node`（不新增顶层编号；通过共享 `.etp-chart-scope` 继承 `etf-peers.css` 的 `--etp-*` 主题 token，禁止另写一套）；控件：QQQ / 标普 500 多选 chip（默认 QQQ + 标普 500、至少保留一个）、完整走势 / 同期对比切换，状态持久化 `localStorage['__etf_midterm_ui_v2']`（v2 起默认双选，旧 v1 单 QQQ 缓存不迁移）；手写 SVG 折线按各自选举日收盘 = 100 归一化、横轴选后交易日 `D+0…`（2026 实线 / 2018，标普 500 虚线；QQQ 红/蓝、标普 500 琥珀/紫）；**所有已选标的**的 2018 历史线绘制两行标注——低点「回撤 -x.xx%」+「日期 · 点位 点」与修复点「修复所有跌幅，共 N 天」+「日期 · 点位 点」（按线色着色 `.mt-anno.mt-c-*`，按基线排序推开、触底整组上推防重叠），**所有已选标的**的 2026 当前线绘制末端「点位 点 · 较选举日 ±x.xx%」（含标普 500 价格；按 y 排序推开并与标注块跨类避让，错位超 1px 画 `.mt-leader` 虚线引线，标签被推离原点时仍保持在绘图区内）；逐可视交易日热区 `rect.mt-hit[data-mt-i]` 悬停十字线与 `.mt-rd-*` 胶囊读数（`D+n` 胶囊 + 名称按线色 / 点位加粗 / 回撤红涨绿跌、`flex-wrap` 窄屏换行；rAF 合并）、统计卡与口径脚注；**共享缩放与时间轴（强制）**：工具栏用 `ChartZoom.toolbar({ showX: true, showY: true })`，手势/按钮用 `ChartZoom.bind(wrap, { svgSelector: 'svg.mt-svg', hitSelector: '.mt-plot-hit', getTotal, minPoints: 6, onChange: repaint })`（SVG 内含全绘图区透明矩形 `rect.mt-plot-hit` 作为横轴比例基准），持久 `.mt-stage` 内只替换工具栏 + SVG、底部 `.mt-brush` 兄弟节点挂 `UIKit.mountTimeBrush({ dates: D+0…D+maxIdx, minSpan: 6, onChange })` 且拖动时不重建刷选 DOM；刷选区间与「标的+模式+maxIdx」共同组成 `baseKey`（变化时经 `ChartZoom.ensureBase` 重置横轴缩放），纵轴缩放按 `H = padT + padB + round(basePlotH × yZoom)` 加高 SVG，横轴缩放/刷选后按可见区间 `[vStart, vEnd]` 重算 y 值域/刻度/热区/十字线/标注与末端标签（低点/修复点不在可视区间时隐藏其标注与关键点；末端标签取可视末点价格），禁止另写第二套缩放按钮或滑带；配色只走 `--mt-*` token（映射 `--etp-*`，旧页浅色 `html[data-theme="editorial|briefing|tqqq"]` 与五主题 `html[data-pack="v1".."v5"]` 覆盖，文字/折线对比度 ≥ 4.5），标注带 `--mt-bg-2` 背景描边光晕；工具栏/刷选带颜色跟随 `.etp-chart-scope` 的 `--ui-chart-*` 映射；`viewBox` 宽度随容器真实宽度（桌面基准高 300 / `<560` 基准高 250，纵轴缩放按倍率加高）；展开时文档级 `toggle` / `resize` 调 `EtfMidterm.repaint()` 按真实宽度重绘。 |
| ETF 全市场对比 | `public/etf-peers.js` + `.css` + 共享 `UIKit.renderCompareChart` / `ui-chart.css` | 旧页与 5 主题页 | 唯一 `#etfPeersModule`；数据 `/api/etf.nasdaqEtfs`；250 日走势图复用共享 `UIKit.renderCompareChart`（对齐原始值模式 + 内建 `.ui-brush` 时间轴滑块 + `#etpChartRange` `.liq-range` 3M/6M/1Y/全部 日期按钮 + `[data-ui-zoom]` 纵轴缩放 `+`/`−`/`重置`/`.ui-zoom-val`，纵轴缩放按倍率自适应加高画布、始终全量 y 范围不裁切折线、不改变日期范围）+ 主走势图独立筛选 `#etpChartPicker`（状态 `chartHidden`，首次加载默认仅勾选 `core` 标的，其余非核心隐藏）+ 图例下方 `#etpProject` 多标的追赶与交叉预测（≥2 只可见且有历史时显示，复用同一 `UIKit.renderCompareChart` 绘制历史相对起点变化 + 未来 20 个工作日推算 + `markers` 触底/触顶/关键相遇/预计相遇标记及日期竖线/A-B 价差连线，OU 均值回归预测区 `forecastFrom/forecastLabel`、预测虚线系列（`role:'forecast'`、`noEndLabel`、`dash:'5 4'`、`opacity:0.8`），`#etpProjFocus` 聚焦单对，`#etpProjForecast` 预测摘要条，趋势芯片 + 两两预测卡含「下一次相遇预测（OU）/相遇后趋势」（两行 `stacked` 分行，趋势方向与幅度按 `.tone-up/.tone-down/.tone-flat` 复用 `--etp-*` token 红涨绿跌）；预测图独立筛选 `#etpProjPicker`，状态 `projHidden`，首次加载同样默认仅核心标的，与主图互不影响；两套筛选器均提供「全选」「仅核心 N 只」展开其他标的）+ 汇总 + 可排序对比表；LOF 置灰不进走势图与筛选器。`refreshEtfPeers` 渲染后经 `App.bus.emit('data:updated', { endpoint: '/api/etf', source: 'etf-peers', force })` 广播，并注册 `App.registry` 组件 `etf-peers`（`data:updated` / `theme:changed` / `viewport:resized` 触发重绘），保留 `window.refreshEtfPeers` / `window.repaintEtfPeers` / `window.setEtfPeersPrefix` / `window.EtfStackChart` 兼容导出。 |
| 主题页数据缓存 | `public/etf-pack-cache.js` | 5 主题页 + 旧页预热 | `window.EtfPackCache.fetchApi/peekApi/onApi/warmAll`；sessionStorage 5 分钟、in-flight 去重；强制刷新必须绕过缓存。 |
| 全站折线缩放 | `public/chart-zoom.js` + `public/ui-chart.css` | 全部 16 页折线图 | `window.ChartZoom` 是横/纵轴缩放唯一实现：`state/ensureBase/view/applyX/stepX/stepY/applyYFactor/resetX/resetY/resetAll/fmt/toolbar/mountBar/bind/sync/destroy`；宿主 `_czState = {xZoom,xCenter,yZoom,baseKey}`；档位 `[1,1.5,2,3,4,6,8]`；输入：滚轮/ctrl+滚轮横轴、Shift+滚轮纵轴、鼠标拖动平移、双击重置横轴、触屏双指捏合/单指平移、工具栏 `[data-cz-x="in|out|reset"]`/`[data-cz-y="in|out|reset"]` 与 `[data-cz-val="x|y"]`（纵轴兼容 `data-ui-zoom`/`.ui-zoom-val`），事件用 `AbortController` 持久绑定；`baseKey` 变化重置横轴，纵轴保留；纵轴画布按 `H = T + B + max(minPlot, baseH−T−B)×yZoom` 自适应加高，全量 y 值域不裁切；横轴按可见区间重算 y 范围/刻度/标记/tooltip；`public/ui-chart.css` 提供工具栏换行、提示省略、平移光标与 ≤640px 隐藏提示；禁止各图/各页复制手势或按钮逻辑，样式不新增第二套工具栏类。 |
| 分标的堆积折线对照图 | `public/etf-peers.js` + `public/etf-peers.css` | 5 主题页 `#etpWeekOutlookPoint`（价格模式）与旧页 `#etfKillPremiumChart`（溢价模式） | `window.EtfStackChart = { render, bindHover, coreColors }` 是「核心 3 只纵向堆叠面板 + 共享日期轴 + 逐点直标数值两行（`.wk-pt-plabel` / `.wk-pt-clabel`）+ 历史预测淡虚线 + 日期列 tooltip（rAF 合并、点击固定）」的唯一实现：模型支持 `.val/.chg`（回退 `.price/.chgPct`）、`mode:'premium'`（数值 `xx.xx%`、变动 `±x.xxpp`）、`domId/title/legend/ariaLabel/rowHint`、`archives[{baseDate,anchor,points}]`、`actualByDate/actualChgByDate/currentByDate`；`rowHit + onRowClick(code)` 模式按「标的行 × 日期列」拆分 `.wk-pt-rowhit[data-row-code][data-pt-idx]` 热区并点击触发回调（不固定 tooltip）；悬停事件按宿主用 `WeakMap` 独立 `AbortController`，同页可多图共存；`--etp-*` token 作用域为 `.etp-module, .etp-chart-scope`（含五风格与旧页浅色主题）；禁止在页面里复制第二套堆积面板 SVG/悬停实现。 |
| 跨 Tab 复用面板 | `public/market-panels.js` + `market-panels.css` | `/leading`（风格因子 `#leadStyle`）、`/vol`（金融与 AI 动态 `#volNews`）、`/flows`（CFTC 持仓 `#cftc`） | `window.MarketPanels = { mountStyle, mountNews, mountCftc }`：唯一面板实现，分别挂载 `#instFactorTable` / `#instNewsTabs + #instNewsList` / `#instCotTable + #cotAsOfChip`，数据统一来自 `/api/institutional`（`factors` / `news` / `cot`），行点击展开共享 `UIKit.renderDetailChart`（沿用 `instOverlayQQQ` localStorage 与 QQQ 叠加），禁止在各页复制渲染/交互逻辑。 |
| 前端运行时 | `public/core/app-runtime.js` | 全部 16 页 + 五主题页 | `window.App = { bus, registry }`：轻量事件总线 `on/once/off/emit` 与组件注册表 `register/get/has/list/repaint`；统一事件契约 `app:refresh`（手动/定时刷新广播）、`data:updated`（数据刷新完成，载荷 `{ endpoint, mode, meta }` 或 `{ source }`）、`node:expanded`、`theme:changed`、`viewport:resized`；`emit('site:*')` 同步派发同名 DOM `CustomEvent` 兼容旧监听方；订阅回调异常隔离不中断其他订阅者。新增跨模块协作优先走 `App.bus`，禁止再建第二套事件总线。 |
| 前端 DOM/格式化工具 | `public/core/dom-utils.js` | 全部 16 页 + 五主题页 | `window.AppDom = { $, esc, fmtNum, pctStr, signedStr, toneCls, pad2, fmtDate, fmtTime, ... }` 唯一实现并挂回 `window.UIKit` 兼容；页面脚本禁止再复制同名工具函数（新代码直接用 `AppDom` 或 `UIKit`）。 |
| 前端 API 客户端 | `public/core/api-client.js` | 全部 16 页 + 五主题页 | `window.AppApi = { getJson, createCachedClient, clear, ... }`：`getJson(url, { refresh, timeoutMs, signal })` 统一 `fetch` JSON、`refresh=true` 追加 `refresh=1`、in-flight 去重（同 URL 复用 Promise）与 `AbortController` 超时；`createCachedClient({ keyPrefix, ttlMs })` 提供 `peek/on/set/fetch/clear` sessionStorage 缓存；新代码与迁移模块统一走 `AppApi`，禁止重复写 fetch 去重样板。 |
| 样式分层与语义 token | `public/styles/layers.css` + `public/styles/tokens.css` | 全部 16 页（旧页经壳层注入，主题页在包 CSS 之后、`theme-chrome.css` 之前加载） | `layers.css` 声明级联层顺序 `@layer reset, tokens, base, components, modules, pages, themes, overrides;`；`tokens.css` 是语义别名层唯一来源（`--c-up/--c-down/--c-bg/--c-surface/--c-surface-2/--c-text/--c-muted/--c-muted-2/--c-border/--c-border-strong/--c-accent/--c-warn/--c-danger/--c-ok`、间距 `--s-1..6`、圆角 `--r-sm/md/lg`、字体 `--font-sans/--font-mono`），颜色值只引用既有主题变量（`--rose/--emerald/--bg/--text/...`），不重复定义颜色；新组件优先用语义 token，禁止新增重复颜色常量。`themes.css` 既有 `!important` 暂保留，需按计算样式基线分批迁移。 |
| 服务端 HTML 壳层 | `server/html-shell.js` | 8 个旧页 HTML（`public/*.html`） | `PAGE_SHELL` 单一声明每页 `css/postThemeCss/preJs/omitJs/js/etfPeers`；`BASE_CSS = ['styles/layers.css','styles/tokens.css','styles.css','components.css','ui-chart.css','pin-banner.css','page-rail.css']`、`THEME_CSS = ['themes.css','site-header.css','site-settings.css','site-footer.css','site-fold.css']`、`ETF_CSS = ['etf-peers.css']`（仅 `etf.html` 置 `etfPeers: true` 追加，7 个非 ETF 旧页不加载 `etf-peers.css`）、`BASE_JS = ['core/app-runtime.js','core/dom-utils.js','core/api-client.js','chart-zoom.js','ui-kit.js','site-config.js','site-header.js','site-settings.js','site-footer.js','site-analytics.js','pin-banner.js','page-rail.js','nav.js','etf-node.js','site-module-fold.js']`；旧页 HTML 只保留 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->` 占位与页面私有资源，新增/调整公共资源只改本清单，禁止逐页手写重复标签。 |
| ETF 纯工具子模块 | `public/modules/etf-peers/peers-utils.js` | `etf-peers.js`、五主题页 | `window.EtfPeersUtils`：自 `etf-peers.js` 原样抽出的纯工具/统计/几何函数（`linReg/normCdf/nextCnTradingDates/sigmaROf/robustDiffStats/hash32/seededNormal/medianOfArr/estimateTextW/scaleForValues/...` 与 `CN_HOLIDAYS/WEEKDAY_CN`），算法零改动；`etf-peers.js` 顶部解构引用，须在其之前加载。 |
| ETF 旧页渲染子模块 | `public/modules/etf/etf-{format,render,forecast,kill5d,charts}.js` | 旧页 `/etf`（经 `server/html-shell.js` 按序注入，`public/etf.js` 门面消费） | 自 `public/etf.js` 原样拆出的单一职责子模块：`etf-format.js`（`window.EtfFormat`：`fmtP/fmtYi/premCls/sgStateCls/SG_STATE_LABEL/premVal/premTxtOf/isPremNum/premDateMs`）；`etf-render.js`（`window.EtfRender`：ticker/verdict/analytics/研究横向条形图/cards/table，`renderCards(etfs, activeCardCode)` 与 `renderTable(etfs, activeSrCode)` 显式接收选中态）；`etf-forecast.js`（`window.EtfForecast`：预判/复盘/V1V2 差异盒渲染，复用 `SiteForecast`/`EtfNode`/`EtfDiff`）；`etf-kill5d.js`（`window.EtfKill5d`：5 日杀溢价表格/堆积图/明细展开/防抖 resize 重绘，`killOpenCodes`/`lastKillAn` 自持，模型 `onRowClick` 走导出 `toggleDetail`）；`etf-charts.js`（`window.EtfCharts`：kline/compare/溢价比/资金流/SR 图表与 `renderMultiLineChart`，`showQqq`/`qqqHist`/选中态全部经参数传入，不读页面私有状态）；`etf.js` 仅保留页面状态、事件绑定、15 分钟整点对齐刷新、`App.bus.emit('data:updated', { endpoint:'/api/etf', source:'etf-page', stale })` 广播与 `App.registry` 组件 `etf-page`（`viewport:resized` 重绘已加载图表）；模块内禁止复制第二套渲染/格式化实现，主题页仍走 packs 不加载这些子模块。 |
| 顶层折叠节点样式 | `public/site-fold.css` | 全部 16 页（旧页经壳层注入，主题页在 `/etf-midterm.css` 之后、`/etf-peers.css` 之前） | 自 `etf-peers.css` 拆出的 `.site-fold-node` token（默认暗色 + `html[data-pack="v1".."v5"]` + `html[data-theme="cyberhud|editorial|briefing|tqqq"]`）与折叠节点结构规则（`.site-fold-node*`、`.etp-fold`、`.etp-node-fold`、`.etp-node-idx/title/sub`、`.etp-node-static`、`.etp-fold-hint/caret/body`），是 `site-module-fold.js` 生成节点的唯一视觉来源；`etf-peers.css` 只保留 `.etp-module/.etp-chart-scope` 的 `--etp-*` token 与 ETF 对比模块专属样式，禁止把折叠节点规则写回 `etf-peers.css` 或在页面重复定义。 |
| 主题页交付包外置 | `public/etf-themed/packs/v{1..5}-*.{css,js}` | 5 个主题页 HTML | 原页内联 `<style>`/`<script>` 原样外置为同目录同步文件，HTML 在原先内联位置以 `<link>`/`<script>` 引用，保持样式与执行时序不变；主题页扩展仍只放 `theme-chrome.*` / `etf-peers.*` / 共享组件，不修改 packs 内既有渲染逻辑。 |
| 通用 UI 工具与共享图表样式 | `public/ui-kit.js` + `public/ui-chart.css` | 全部 16 页 | `UIKit.$ / esc / fmtNum / pctStr / toneCls` 等；跑马灯实现已迁到 `SitePinBanner.mountMarquee`，`UIKit.mountPinMarquee` 仅保留兼容委托；`renderDetailChart(container, item, opts)` 支持 `opts.maLines = [{key,label,color,strokeColor?,width?,opacity?,tipColor?}]` 自定义均线（图例/路径/tooltip 统一按 `maDefs` 渲染，未传时保持默认 MA20/MA60）；Mag7 展开图使用 `m5/m20/m200` 均线；`renderCompareChart(container, rawSeries, opts)` 支持 hist 归一化模式与对齐原始值模式（`dates` + series `values`、`normalize:false`、`includeZero:false`、`yFormat/valueFormat/tooltipTitle/tooltipRow`）、末端标签（`endLabels/endLabelOf/labelFontSize`）、内建底部时间轴滑块（`mountTimeBrush`，`onBrushChange(d0,d1,s,e,total)`）、纵轴缩放（`zoomable` 生成 `.ui-chart-tools`/`[data-ui-zoom="in|out|reset"]`/`.ui-zoom-val` `×N`，状态存容器 `_uiCompareState.yZoom`，支持 `opts.yZoom`/`onZoomChange`；始终使用可见区间全量 y 范围（含 `includeZero` 与 padding），画布高度按 `H = round(T + B + (baseH − T − B) × yZoom)` 自适应增高，SVG viewBox 与渲染高度同步变化，折线纵向拉开且不被裁切，不改日期范围；返回对象含 `height`）与通用标记（`opts.markers = [{date, value|seriesKey, text|label|icon, kind?, tip?, color?, spanTo?}]`：绘制 `.ui-chart-marker` 圆点/文本/`<title>`、贯穿绘图区的日期竖线 `.ui-chart-marker-line`（`x = 标记点 x`，`y1 = 绘图区顶`、`y2 = 绘图区底`）以及可选 `spanTo` 对应 `.ui-chart-marker-span` 竖直价差连线（从 `value` 连到 `spanTo`，夹紧在绘图区内；默认 `opacity:0`，悬停标记时显示；`spanTo` 有效即渲染连线，不因像素距离小省略）；标记层必须位于 `.ui-chart-hit` 命中层之后以支持悬停提示与连线，按已放置矩形做防重叠上下错位并钳制在绘图区内，颜色走 `--ui-chart-marker-color` 变量，kind 生成 `.ui-chart-marker-{kind}` 供模块用 token 映射）、预测区与预测系列（`opts.forecastFrom` + `opts.forecastLabel` 在绘图区绘制 `.ui-chart-forecast-band` 浅灰背景与顶部 `.ui-chart-forecast-label` 标签；系列 `noEndLabel:true` 跳过末端标签，`role:'forecast'` 供模块 tooltip 输出 `[预测]` 行，`dash/width/opacity` 原样渲染虚线），并导出 `resolveCompareWindow(dates, { rangeMonths, startIdx, endIdx })` 供模块复用日期窗口计算；`public/ui-chart.css` 是 `.ui-chart-*`/`.ui-zoom*`/`.ui-brush*`/`.liq-range`/`.ui-chart-marker*`/`.ui-chart-forecast-*` 唯一来源（`components.css` 与 `liquidity.css` 不再重复定义），模块只映射 `--ui-chart-*` token。 |

## 2. 加载顺序（强制）

旧页（`public/*.html`）：公共 `<link>`/`<script>` 由 `server/html-shell.js` 注入 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->` 占位，输出顺序固定为：
```html
<link rel="stylesheet" href="/styles/layers.css">
<link rel="stylesheet" href="/styles/tokens.css">
<link rel="stylesheet" href="/styles.css">
<link rel="stylesheet" href="/components.css">
<link rel="stylesheet" href="/ui-chart.css">
<link rel="stylesheet" href="/pin-banner.css">
<link rel="stylesheet" href="/page-rail.css">
<!-- 页面私有 css（PAGE_SHELL[page].css） -->
<link rel="stylesheet" href="/themes.css">
<link rel="stylesheet" href="/site-header.css">
<link rel="stylesheet" href="/site-settings.css">
<link rel="stylesheet" href="/site-footer.css">
<link rel="stylesheet" href="/site-fold.css">
<!-- 可选 postThemeCss；仅 etf.html 追加 /etf-peers.css -->
...
<script src="/core/app-runtime.js"></script>
<script src="/core/dom-utils.js"></script>
<script src="/core/api-client.js"></script>
<script src="/chart-zoom.js"></script>
<script src="/ui-kit.js"></script>
<script src="/site-config.js"></script>
<script src="/site-header.js"></script>
<script src="/site-settings.js"></script>
<script src="/site-footer.js"></script>
<script src="/site-analytics.js"></script>
<script src="/pin-banner.js"></script>
<script src="/page-rail.js"></script>
<script src="/nav.js"></script>
<script src="/etf-node.js"></script>
<script src="/site-module-fold.js"></script>
<!-- 页面私有 js（可选 preJs + PAGE_SHELL[page].js） -->
```

五风格主题页（`public/etf-themed/*.html`）：
```html
<link rel="stylesheet" href="/etf-themed/packs/<pack>.css">
<link rel="stylesheet" href="/etf-themed/pack-overrides.css">
<link rel="stylesheet" href="/styles/layers.css">
<link rel="stylesheet" href="/styles/tokens.css">
<link rel="stylesheet" href="/etf-themed/theme-chrome.css">
<link rel="stylesheet" href="/site-header.css">
<link rel="stylesheet" href="/site-settings.css">
<link rel="stylesheet" href="/site-footer.css">
<link rel="stylesheet" href="/pin-banner.css">
<link rel="stylesheet" href="/page-rail.css">
<link rel="stylesheet" href="/site-chart.css">
<link rel="stylesheet" href="/ui-chart.css">
<link rel="stylesheet" href="/site-forecast.css">
<link rel="stylesheet" href="/etf-midterm.css">
<link rel="stylesheet" href="/site-fold.css">
<link rel="stylesheet" href="/etf-peers.css">
...
<script src="/etf-pack-cache.js"></script>
<script src="/core/app-runtime.js"></script>
<script src="/core/dom-utils.js"></script>
<script src="/core/api-client.js"></script>
<script src="/etf-themed/data.js"></script>
<script src="/etf-themed/bundled-live-data.js"></script>
<script src="/etf-themed/live-adapter.js"></script>
<script src="/chart-zoom.js"></script>
<script src="/site-chart.js"></script>
<script src="/etf-themed/common-modules.js"></script>
<script src="/etf-themed/theme-sync.js"></script>
<script src="/etf-themed/packs/<pack>.js"></script>
<script src="/site-config.js"></script>
<script src="/site-header.js"></script>
<script src="/site-settings.js"></script>
<script src="/site-footer.js"></script>
<script src="/site-analytics.js"></script>
<script src="/pin-banner.js"></script>
<script src="/page-rail.js"></script>
<script src="/etf-themed/theme-chrome.js"></script>
<script src="/etf-node.js"></script>
<script src="/site-forecast.js"></script>
<script src="/ui-kit.js"></script>
<script src="/modules/etf-peers/peers-utils.js"></script>
<script src="/etf-peers.js"></script>
<script src="/site-module-fold.js"></script>
<script src="/etf-midterm.js"></script>
```

旧页 `public/etf.html` 额外在 `etf.css` 后加载 `/site-forecast.css`，在 `etf-peers.css` 后加载 `/etf-diff.css` 与 `/etf-midterm.css`（其余 7 个旧页只由壳层加载 `/site-fold.css`，不加载 `/etf-peers.css`），在 `/etf.js` 前依次加载 `/etf-node.js`、`/etf-diff.js`、`/site-forecast.js`、`/modules/etf/etf-format.js`、`/modules/etf/etf-render.js`、`/modules/etf/etf-forecast.js`、`/modules/etf/etf-kill5d.js`、`/modules/etf/etf-charts.js`（`etf-format.js` 为 render/kill5d/charts 提供格式化与日期 helper，必须最先加载；`etf.js` 门面最后执行），在 `/etf-peers.js` 之后加载 `/etf-midterm.js`；五主题页同样在 `/site-forecast.js` 前加载 `/etf-node.js`，否则 `EtfNode` 未定义时节点 summary 会退化为无提示/无箭头的旧结构；五主题页在 `/etf-peers.js` 之后加载 `/site-module-fold.js`，使脚本执行时动态预判/对比模块已同步插入 DOM；五主题页 `/etf-midterm.css` 位于 `/site-forecast.css` 之后，`/site-fold.css` 位于 `/etf-midterm.css` 之后、`/etf-peers.css` 之前，`/etf-midterm.js` 位于 `/site-module-fold.js` 之后（依赖 `etf-peers.css` 的 `.etp-chart-scope` token 与 `EtfNode`）。

- `site-header.css` 与 `site-footer.css` 全部 16 页必载：旧页放在 `themes.css` 之后，主题页放在 `theme-chrome.css` 之后，保证五主题样式最后生效；`site-footer.js` 必须在 `site-config.js` 之后、`nav.js` / `theme-chrome.js` 之前加载；`site-analytics.js` 全部 16 页在 `site-footer.js` 之后、`nav.js` / `theme-chrome.js` 之前加载；
- `site-config.js` 必须先于 `site-header.js` 加载，`site-header.js` 必须先于 `nav.js` / `theme-chrome.js` 加载（顶部栏 DOM 统一由 `SiteHeader.topbarHtml` 生成）；`pin-banner.js` / `page-rail.js` 必须先于 `nav.js` / `theme-chrome.js` 执行；旧页 `page-rail.css` 在 `pin-banner.css` 之后加载，主题页在 `theme-chrome.css` 之后加载以覆盖主容器左侧安全区。
- 新增公共脚本/样式必须同步更新全部相关 HTML（11 旧页 + 5 主题页），不得只改单页。
- `ui-chart.css` 全部 16 页必载（旧页放在 `components.css` 之后，主题页放在 `site-chart.css` 之后、`etf-peers.css` 之前）；5 个主题页必须加载 `/ui-kit.js` 且位于 `/etf-peers.js` 之前，否则共享图表组件不可用。
- 旧页 `/etf.html` 之外的非 ETF 旧页（7 个）在 `/nav.js` 后依次加载 `/etf-node.js`、`/site-module-fold.js`，并在 `/site-footer.css` 后由壳层加载 `/site-fold.css`（不加载 `/etf-peers.css`）；五主题页在 `/etf-peers.js` 后加载 `/site-module-fold.js`；`/etf.html` 自身已有节点系统，不加载 `site-module-fold.js`。
- `chart-zoom.js` 全部 16 页必载（旧页在 `/ui-kit.js` 之前，主题页在 `/site-chart.js` 之前；实际与 `ui-kit.js` 相邻加载），必须早于所有折线图渲染与 `SiteChart.line` 调用；主题页不得依赖 UIKit 才获得缩放能力。

## 3. 组件行为约定

### 顶部组件 `SiteHeader`
- 唯一 DOM 模板：`window.SiteHeader.topbarHtml(opts)`（`public/site-header.js`），生成品牌行（logo + `落雨 · <title> <titleSub?>` + 副标题）与 `.top-actions`；旧页 `nav.js` 与主题页 `theme-chrome.js` 只传 opts（标题/主题/是否显示 LIVE、QQQ 开关、设置、刷新 id、主题下拉 id），禁止再各自拼接顶部栏 HTML 或各写覆盖规则。旧页与五主题页均渲染完整操作栏（LIVE / 时间 / QQQ 开关 / 设置 / 刷新 / 主题下拉），主题页 ID 使用 `tcLivePill/tcLiveText/tcAsof/tcQqqToggle/tcCfgBtn/tcRefreshBtn/tcThemeSelect` 并挂载共享 `SiteSettings`。
- 更新时间统一走 `SiteHeader.formatAsof(value)` 输出 `更新 YYYY-MM-DD HH:MM:SS`（本地时间）；桌面端 `.asof` 绝对定位在顶栏右上角、无边框/无底色，手机端隐藏。
- QQQ 开关使用 `currentColor` 轨道/滑块，底色/边框/圆角/阴影必须与同主题最右侧主题选择按钮保持一致（复用同一主题规则，禁止写死黄色/主题色常量）；旧页与主题页交互均驱动各自图表。
- 旧页与五主题页使用同一套 DOM：`header.topbar.site-header > .brand + .top-actions`，`div.ticker.site-header > nav.top-nav.ticker-nav + ticker`；旧页由 `nav.js` 给静态 `header.topbar` / `.ticker` 加 `.site-header` 类并渲染 11 Tab，主题页由 `theme-chrome.js` 生成同构 DOM 且设置 `html[data-theme]`。
- 五主题顶部（logo/字号/字重/圆点/顶栏底色/分隔线/导航带/激活态）只写在 `public/site-header.css`；`theme-chrome.css` 仅保留主题页独有 `.tc-ticker`/`.tc-subnav`/`.tc-pin`，禁止恢复 `.tc-topbar/.tc-inner/.tc-navrow/.tc-brand*/.tc-nav*/.tc-pagebar` 旧样式。
- 右上角 `.top-actions` 固定 `display:flex; align-items:center; flex-wrap:wrap; justify-content:flex-end; flex:1 1 auto; min-width:0`，整组控件始终贴右对齐；禁止给单个按钮写 `margin-left:auto` 分摊剩余空间。`.refresh-btn` 与 `.theme-select-wrap` 统一桌面 34px（V2 32px）、`width:auto; white-space:nowrap`、纵向居中，覆盖交付包内联 `.refresh-btn{width:40px;height:40px}`；`.live-text` 截断规则只写在 `site-header.css`。
- 移动端 LIVE：隐藏背景/边框，固定贴操作栏最左（`margin-right:auto` 吃掉剩余空间，其余控件仍贴右），在 390px 必须完整显示 `LIVE · 15 分钟更新` 不截断；≤380/≤340 才允许收缩省略或隐藏文本。
- 移动端（≤720px）：`.top-actions` 占满整行、`flex-wrap:nowrap`、`justify-content:flex-end`，操作栏控件（`live-pill` / `qqq-toggle` / `cfg-btn` / `refresh-btn` / 主题选择框）统一 32px 高且垂直居中，`cfg-btn` 固定 32×32 方形；≤380/≤340 断点仅收紧 padding/gap 与截断 liveText，不得改变对齐与高度。
- 口径：同主题 `/etf?theme=x` 与 `/etf/x` 的 `.topbar.site-header/.brand/.brand-logo/h1/.brand-sub/.brand-dot/.ticker.site-header/.top-nav/nav a/active` 以及 `.top-actions` 的 y/h/w/font/color/bg/padding/border/shadow 必须一致（实测 diffs=0）。

### 置顶条 `SitePinBanner`
- `mount` 负责占位文案、请求 `/api/state`、失败降级「策略数据暂不可用」、渲染公式、挂载 `ResizeObserver` 跑马灯。
- `variant: 'legacy'` 时档位 chip 使用 `tier.color` 内联样式（旧页暗色）；`variant: 'theme'` 不加内联色，配色走 `--tc-*`。
- 置顶条颜色：主题页通过 `--tc-pin-accent/--tc-pin-sky/--tc-pin-warn`（V5 另有 `--tc-pin-up/--tc-pin-down`）着色，旧页浅色主题在 `themes.css` 覆盖可读深色；所有 chip 与 `.pin-pct` 在合成半透明背景后对比度必须 ≥ 4.5。
- 200/250 日线「还差/高出」后的百分比由 `maGapTxt()` 输出 `<span class="pin-pct pos|neg">`：`pos` 绿、`neg` 红（与页面涨红跌绿 token 对应：`--emerald`/`--down` 为绿，`--rose`/`--up` 为红）。
- 容器由壳层创建：旧页 `section#globalPinBanner.card.global-pin-banner`（插在 `.ticker` 之后），主题页 `section#globalPinBanner.tc-pin`（插在 `#tcTopbar` 之后）。全站只能有一个 `#globalPinBanner`。
- 文案必须包含 `QQQ 现价 / 200日线（还差/高出 X / ±Y%） / 250日线（…）`；`/api/state.market.qqq` 缺字段显示 `--`。
- 视觉样式（容器/配色）分别在 `components.css` 与 `theme-chrome.css`；结构/跑马灯只在 `pin-banner.css`。

### 页内导航 `SitePageRail`
- `mount(items, opts)` 接收 `[label, href, iconKey]` 列表，生成 `nav#pageRail.page-rail`；仅渲染图标（label 用于 `title`/`aria-label`，不渲染可见文字），图标按显式 `iconKey` 从 `page-rail.js` 内置 `ICONS` 表取（37 个具名图标，禁止关键词正则推断），同一页面 rail 图标必须互不重复，禁止各页面自写图标/锚点渲染。
- 全站单一配置源：旧页锚点登记在 `SITE_CONFIG.RAILS[tabHref]`（键覆盖 `/etf`、`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo`），由 `nav.js` 统一挂载，页面不得自行判断/收集锚点；每个 `href` 必须指向页面内现有区块的稳定 id；主题页锚点来自 `PACKS[pack].subs`。`/etf` 旧页（默认主题）与 `/etf/<theme>` 都必须有页内导航。
- 断点 `1180px`：`>=1180px` 显示左侧悬浮栏并隐藏顶部 `.tc-subnav`；`<1180px` 隐藏侧栏，主题页保留顶部 `.tc-subnav` 换行锚点，旧页由组件在 `main.wrap` 顶部生成 `nav.page-rail-mobile` 文字胶囊条（`flex-wrap: wrap`），避免手机窄屏挤压正文。
- 激活态：点击立即高亮 rail 与移动锚点对应项（旧页 `.is-active`，主题 `.tc-active`）；滚动用 `requestAnimationFrame` 节流，**每次实时 `getElementById` 解析目标**（`#etfForecastModule`/`#etfPeersModule` 等模块在挂载后异步插入，禁止缓存节点），在 `top <= headerH + 120` 的目标中取 `top` 最大者高亮，触底高亮最后一项。`site-config.js` 中 `RAILS` 与 `PACKS[*].subs` 每项必须带显式第三项 `iconKey`，同页唯一。
- 视觉（强制）：宽屏栏宽 56px、`left: 14px`、`padding: 8px`、`gap: 6px`、圆角 20px、按钮 38×38、圆角 11px；`backdrop-filter: blur(18px) saturate(1.15)`。
- 主题化配色（强制，禁止全站写死单一深色栏）：通过 `--rail-bg/--rail-fg/--rail-border/--rail-shadow/--rail-hover-*/--rail-active-*/--rail-focus` 变量按 `html[data-pack="v1".."v5"]` 与旧页 `html[data-theme="editorial|terminal|briefing|tqqq|cyberhud"]` 覆盖；默认暗色与 V2/V5 用深色毛玻璃 + 亮图标（默认 `rgba(22,32,36,0.66)` + `#f1f5f9` + web 红 `#ff0000/#000000` 激活，5.25:1 / 7.11:1），V1/V3/V4 浅色主题必须用浅色透明框 + 深色图标并匹配各自强调色（V1 `rgba(255,255,255,0.78)` + `#4758e0` 激活 5.61:1；V3 `rgba(255,253,248,0.8)` + `#23468c` 激活 9.03:1；V4 黑框硬阴影 + `#111510/#ffffff` 激活（约 17:1））；V2 激活 `#3b82f6/#06121f` 5.13:1，V5 金色 `#f59e0b/#1a1200` 8.65:1。所有常驻图标与激活态对比度必须 ≥ 4.5，禁止再出现浅色低对比图标或浅色页配深色栏。
- 主容器避让集中在 `page-rail.css`：`html.has-page-rail[data-pack="v1".."v5"]` 对应主容器与 `html.has-page-rail:not([data-pack]) .wrap` 统一 `padding-left: calc(var(--page-rail-w) + 26px)`；旧页 `.wrap` 只改 `padding-left`，不改顶栏/置顶条/页脚全宽，不得在各页面内联复制。

### 顶部导航 / 主题切换
- 全站 11 个 Tab 由 `SITE_CONFIG.TABS` 提供，顺序固定：纳指ETF / 纳指监控 / 机构 / 波动率 / M5+ 策略 / 全球流动性 / CTA 动量 / 大宗 / 美联储 / 美债回购 / 九紫离火。新 Tab 只加在配置里。
- 主题切换 6 项：默认暗色 + V1–V5；写 `localStorage['__dashboard_theme']`；旧页 `/etf` 选中主题时自动跳对应 `/etf/<theme>`；`?theme=` 直选优先但解析后必须用 `history.replaceState` 清除，避免残留参数把后续 Tab 点击拉回默认主题。
- 全站 `/etf` Tab 的 href 必须随当前主题映射：`nav.js` 与 `theme-chrome.js` 统一用 `PACK_THEME_PATHS[curTheme.id]`（默认回 `/etf`），切换主题时同步更新已渲染导航链接。
- 导航/锚点必须可换行（`flex-wrap: wrap`），不得裁切；禁止任何 `scrollIntoView`/横向滚动遮罩把导航裁掉或带动整页滚动。
- 主题页顶部与旧页同构：直接复用 `site-header.css` 的 `header.topbar.site-header` 与 `div.ticker.site-header`（品牌行 + 独立第二行导航），不再使用 `.tc-navrow`；V1–V5 背景/分隔线/导航带/激活态与旧页完全一致。

### 预判组件 `SiteForecast`
- 唯一实现：`public/site-forecast.js` + `public/site-forecast.css`；旧页 `etf.js` 调 `SiteForecast.render($('etfForecastMain'), { forecast, forecastV2, etfs }, { nodes: { v1: { idx: '①' }, v2: { idx: '②' } } })`（两节点均为可折叠 `details.sfc-node-fold`；首次 `render` 播放 V1 缓慢折叠 → V2 缓慢展开引导动效，最终 V1 收起、V2 展开，动效结束后平滑滚动定位到 V2 顶部（`prefers-reduced-motion` 下直接落到终态并瞬时定位））；主题页 `data-pack` 存在时自动 `mountTheme()` 在 `main` 首位插入 `<section id="etfForecastModule" class="sfc-module sfc-root" data-fold-managed-children>`，`renderTheme()` 用 `themeNodeConfig()` 按外层 `details.site-fold-node` 的 `.etp-node-idx` 前缀生成 `①-1` / `①-2` 并传 `nodes`（内部同为可折叠 `details.sfc-node-fold`；首次渲染若外层尚未包装且 `document.readyState === 'loading'` 则挂 `DOMContentLoaded` 延迟重绘一次；无 V2 数据时 V1 默认展开）；旧页与五主题页共用同一引导动效/终态/滚动定位/reduced-motion 逻辑（`instant` 滚动临时关闭 `html` 的 `scroll-behavior: smooth`，reduced-motion 无中间滚动帧）；两者共用 `.sfc-` DOM 与样式，在同一容器内持久化渲染 `V1`（上）与 `V2`（下）两个同构 `.sfc-panel[data-sfc-ver="v1|v2"]`（各自独立维护 `ChartZoom` `_czState` 与 `<details>` 展开态，内部零 `id` 属性），禁止复制第二套预判组件文件或页面自写预判渲染。
- V1 面板保持原算法与展示不变；V2 面板头部渲染 `V2` 徽标与 QQQ 夜盘 / `NQ00Y` / 停牌监控实时状态胶囊，停牌标的（`halted: true`）单元格以中性 `.sfc-num.halted` + `.sfc-halt-pill`（`停牌锁定 ¥价格`）展示锁定值与理论参考，禁止标红绿涨跌色。V1 依据栏按 `forecast.qqqDailyBackfilled` / `forecast.qqqStale` 输出 `.sfc-data-hint`（「已补齐最新美股收盘基准」/「QQQ 基准日线滞后」），仅 V1 且仅数据源新鲜度提示，不改预测值。
- 结构沿用旧默认页：预判行 = 场景 / 带日期依据（`.sfc-basis`）/ 方向档位 / 三只 ETF 数值；桌面 6 列，`≤880px` 隐藏表头降为两行分组列表（`.sfc-val[data-fund]::before` 显示基金简称）；不设 `min-width`、不使用 `overflow-x:auto`，任何视口无横向滚动条。
- 历史区 `.sfc-history` 始终输出 `<details open>`，有数据时手写 SVG 折线（预测实线 + 最后一段虚线收盘 + 菱形收盘点 + 误差正橙负蓝，x 轴两行日期 + 时点/收盘，tooltip/图例/圆点 title 含完整日期），无数据时显示空态提示不隐藏；`viewBox` 宽度随容器 `clientWidth` 重建（`W=Math.max(280, round(containerW-28))`，紧凑态 `<560` 高 236、桌面高 320）。
- 配色只通过 `.sfc-root` 的 `--sfc-*` token 按旧页 `html[data-theme]` 与主题页 `html[data-pack="v1".."v5"]` 覆盖（V1 中性边框引用 `var(--v1-border, #8b92a0)`）；JS 不写死主题色。
- 60s 可见轮询 + `window.refreshEtfForecast(force)`；数据签名跳过无变化重绘；输出经 `esc()` 转义。
- 每日复盘 V2 对照（`public/etf.js` 渲染，五主题页复用同源逻辑，禁止主题页复制第二套）：顶部 `.etf-rv-v2kpis` 摘要展示 `review.v2` 的开盘/收盘/实时方向、区间、MAE 与近 5 日命中；每张复盘卡片 `.etf-rv-card` 新增 `.etf-rv-v2-row`，并列显示 V2 开盘/收盘/实时误差、方向/区间标签及与 V1 的当日胜出徽章 `.etf-rv-win(-v1|-v2|-tie)`；无 V2 盘前快照时灰显 `.etf-rv-v2-row.is-empty`「无 V2 盘前快照」，不得补造数值。
- 回归守门见 `scripts/verify-ui.js`：`.sfc-history[open]` 可见、summary 与 `.sfc-basis` 含 `YYYY-MM-DD`、预判模块/历史/图表无横向溢出、主题页 `#etfForecastModule` 位于主内容首位。

### 页脚 `SiteFooter`
- 唯一实现：`public/site-footer.js` + `public/site-footer.css`，全部 16 页加载；旧页由 `nav.js` 与主题页由 `theme-chrome.js` 统一调用 `window.SiteFooter.mount()`；DOM 统一为 `footer#tcFooter.site-foot > .site-foot-inner > .ver-pill#appVer + .visit-count#visitCount + .top-module#topModule + .top-theme#topTheme + .foot-notice#footerNotice` 五行；`#visitCount` 请求 `GET /api/analytics/count` 渲染 `访问次数：{pv} · 访问人数：{uv} · 当前在线：{online}`（近 5 分钟有访问的去重访客），`#topModule` 渲染 `最受欢迎的模块：{label} · {target}（点击率 {ratePct}%）`（读同一接口 `topModule`，按 CTR 排名，无数据为「暂无」），`#topTheme` 渲染 `最受欢迎的主题：{name}`（读同一接口 `topTheme`，排除 `default` 主题，不显示次数，无数据为「暂无」），`#footerNotice` 位于最下方，文案读 `SITE_CONFIG.FOOTER_NOTICE`（`⚠️本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议`），mount 时请求并在 2s 后刷新一次；除版本号、访问统计、最受欢迎的模块、最受欢迎的主题与底部风险声明外禁止添加其它页脚文案或第二套页脚样式。
- 版本号统一 `SITE_CONFIG.APP_VERSION`，禁止在页面/壳层重复写版本号或维护 `.tc-footer/.tc-ver` 第二套样式；≤720px `.ver-pill`/`.visit-count`/`.top-module`/`.top-theme` 允许换行（`max-width:100%; white-space:normal; line-height:1.45; overflow-wrap:anywhere`），320px 起无横向溢出。
- 布局：用户明确取消底部垂直居中，改为紧凑靠上对齐——`.site-foot` flex 水平居中 + `align-items:flex-start`，`.site-foot-inner` 纵向居中排列四行（gap 4px），padding 顶部 8px / 底部 10px（≤720px 左右 12px），同时 `.wrap` 与主题页主容器底部 padding 收敛到 12px，避免正文末尾大段空白。
- 配色：统一由 `site-footer.css` 单源控制——透明背景、零边框、灰色文字（旧页 `var(--muted)`、主题页 `var(--tc-muted)`），`.visit-online` 以 `var(--sky, #38bdf8)`（主题页 `var(--tc-accent)`）加粗 700 高亮且全主题对比度 ≥4.5；禁止任何主题在 `themes.css` 等文件再给页脚/版本号/访问统计加背景色、边框或彩色胶囊；交付包自带 `.site-footer` 继续隐藏。

### 埋点组件 `SiteAnalytics`
- 唯一实现：`public/site-analytics.js`，全部 16 页在 `/site-footer.js` 之后加载，暴露 `window.SiteAnalytics = { visitorId, track, trackExposure, flush }`；禁止在页面脚本内联埋点或复制上报逻辑。
- 事件模型（发往 `POST /api/analytics/collect`，单批 ≤30 条、单事件 ≤80 条由服务端兜底）：
  - `pv`：`path`（仅 pathname，去 query/hash/token）、`prev`（同会话上一页 path，刷新同页置空）、`title`、`referer`、`theme`、`ts`；`theme` 由 `currentTheme()` 依次从 `html[data-theme]`、`html[data-pack]` 映射、`/etf/<theme>` 路径、`?theme=`、localStorage `SITE_CONFIG.THEME_KEY`、`SITE_CONFIG.DEFAULT_THEME` 解析（埋点脚本早于 nav/theme-chrome 加载，必须多源解析）；`visitorId` 存 `localStorage.__site_vid_v1`，`sessionId` 存 `sessionStorage.__site_sid_v1`。
  - `click`：捕获阶段监听可交互元素（`a/button/summary/select/input/textarea/label/[role=button|tab|link]/[onclick]/[data-tab|pane|sort|metric|m|track|chart]/.mag7-card/.etf-row/.level-row`），`target` 优先 `data-track`（前缀 `track:`）否则 `tag#id` / `tag.class` + data 属性，`label` 取 `data-track-label`/`aria-label`/`title`/文本（≤90）；若点击元素位于最近模块容器（`EXPOSURE_SEL`）内，事件附带 `module`（点分模块全名）与 `moduleLabel`（规范中文名）用于模块点击率统计。
  - `exposure`：`IntersectionObserver` 自动观察 `[data-exposure], main section[id], main > section, [id$="Module"], .mag7-card`，可见比例 ≥0.35 触发一次（同页同 target 去重），动态插入节点由 `MutationObserver` 500ms 防抖重扫；`target` 为点分模块全名（`主题.一级.二级.三级…`，层级不限）、`label` 为规范中文名；`trackExposure(name,label)` 可手动补报。
  - `copy`：捕获 `copy` 事件，读取选区文本（≤2000 字，保留换行）与来源元素（`section[id]/[id$="Module"]/[data-track]/.card/.mag7-card/table/pre/code/...`）的 `target`/`label`，服务端保存复制内容与 IP。
- 上报：队列满 30 条或 4s 定时批量；`visibilitychange(hidden)`/`pagehide`/`beforeunload` 用 `navigator.sendBeacon`（`Blob application/json`），不支持时退回 `fetch(..., { keepalive: true })`；失败静默不触发页面报错。
- **点分模块命名（A.B.C.D.E…，强制）**：唯一配置源 `public/site-config.js` 的 `SITE_CONFIG.ANALYTICS_MODULES`（DOM id → `{code:"一级.二级.三级[.四级.五级…]", name:"中文名"}`）。模块全名 = `${currentTheme()}.${code}`，如 `briefing.etf.realtime.forecast`；第一段为主题前缀，同一语义模块在不同主题下 code 后缀一致、由主题前缀区分。**层级可无限扩展**（`主题.一级.二级.三级.四级.五级…`），代码与文档不得写死段数；**大模块（靠前的公共层级，如一级/二级）跨主题/跨页必须统一**（如 `etf.overview.verdict`、`etf.realtime.forecast`、`etf.realtime.kill`、`etf.charts.history`、`etf.research.conditions` 等），仅允许靠后的细分子模块按主题页面布局存在差异；禁止在页面内写死模块名或复制映射表。`.mag7-card` 动态命名 `主题.leading.mag7.<key>`；未登记模块回退 `主题.页key.unknown.<slug>`。
- 回归守门：`scripts/verify-ui.js` 断言全部 16 页均存在 `window.SiteAnalytics.track` 与合法 `visitorId`，并断言页脚 `#topModule` 格式。

### 图表
- 手写 SVG，零图表库；`viewBox` 宽度跟随容器实际宽度（按实际 `clientWidth` 重建，禁止固定宽度后靠 `width:100%;height:auto` 拉伸）；悬停 `requestAnimationFrame` 合并、缓存 `getBoundingClientRect`；折线末端/图例统一 `名称 (代码) 数值`。
- **共享图表组件 `SiteChart`（唯一实现，禁止页面内联图表代码）**：`public/site-chart.js` + `public/site-chart.css`，暴露 `window.SiteChart = { config, theme, tip, line, bars, funnel }`。
  - 尺寸/配色配置唯一来源是 `site-chart.css` 的全局 `:root --chart-*`（`--chart-main-height: 270px`、`--chart-height: 164px`、`--chart-tick-font: 10px`、`--chart-axis-font: 11px`、`--chart-label-font: 11px`、`--chart-label-color`、`--chart-legend-font: 10.5px`、`--chart-ml/mr/mt/mb`、`--chart-tooltip-font: 12px`、网格/坐标轴/浮层/十字线颜色）；主题差异只允许通过 `html[data-pack="v1".."v5"]` 覆盖颜色变量，页面禁止再传 `height`/`theme` 或写 `CHART_CFG`。
  - `line(container, opts)`：多序列折线，`.chart-svg` 按容器实际 `clientWidth` 重建 viewBox（1:1），统一高度与 `.chart-tooltip` 十字线；`bars(container, opts)`：分组柱状图 `.sc-bars-svg`，窄槽按宽度估算截断标签，透明命中层 `.sc-bar-slot`；`funnel(container, opts)`：`.sc-funnel-svg` + `.sc-funnel-hit`，文本 `pointer-events: none`；`tip(container, selector, htmlOf)`：统一即时 `.sc-chart-tip`（鼠标/触摸/贴边翻转，支持 `.t-title/.t-row/.t-note`）。
  - 组件内置 `ResizeObserver` 自动重建（`autoRelayout`）：容器宽度变化 >1px 时按真实宽度重新渲染，禁止页面自行写 setTimeout re-render。
  - 五风格主题页 HTML 必须加载 `/site-chart.css` 与 `/site-chart.js` 并调用 `SiteChart.*`；`public/etf-themed/charts.js` 已删除，不得恢复或复制折线引擎；`verify-ui.js` 断言主题页存在 `window.SiteChart`、无 `window.renderLineChart`、无旧图表节点。
- 涨跌标签/数值颜色按视觉规范；误差/警告用主题化语义色。

### 表格
- 表头排序用 `button` + `th[aria-sort]`，升降序切换，缺失值置底；排序纯前端，不加接口。
- 长表窄屏必须容器内滚动，不撑破页面。

## 4. 抽取与复用规则（强制）

0. **架构铁律**：能抽组件的一概不允许硬编码；任何需求迭代先判断该块能否抽出/复用共享组件，颜色走 token、文案走配置、交互走组件；禁止在重复实现上叠补丁（屎上雕花），抽组件后删除旧实现并同步全部 16 页与 specs。
1. 改公共行为前先 `grep` 是否已有实现/本文件登记；发现第二处复制实现，**先抽成共享文件并迁移调用方**，再改需求。
2. 禁止在页面 JS 中复制 `THEMES/TABS/APP_VERSION/PACKS/PACK_THEME_PATHS` 或置顶条渲染/跑马灯代码。
3. 共享脚本使用 IIFE + `window.*` 暴露，不引入 ESM/打包器；只读配置不修改全局业务状态。
4. 新共享样式放独立 `.css` 并登记到本文件与 HTML 加载清单；旧的选择器若被替换，必须同步更新规范文档（如 `etf-themed/spec.md`）。
5. 组件行为变更必须跑 `scripts/verify-ui.js` 全页面矩阵 + 受影响页面真实交互验证；只改调用方不验证视为未完成。

### 全站外壳对齐（强制）
- 共享 `public/page-rail.css` 定义外壳 token：`--shell-pad-x`（桌面 14px / ≤720px 12px）、`--shell-left`（有竖条导航时 = pad + 56px rail + 12px gap = 82px）、`--shell-right` = pad；外层左右对称居中，`.page-rail` 固定贴 `--shell-pad-x` 最左。
- 顶部栏/行情条（`site-header.css`）、置顶条（`components.css` / `theme-chrome.css`）、主题页 `.tc-subnav`、桌面 `.asof` 右侧、旧页 `.wrap` 与五主题页主容器（`.main-wrap/.desk/.page/.wrap/.shell`）必须统一引用 `--shell-left/--shell-right`，禁止各主题写独立左右内边距；V1 内部 `.panel-inner/.hero-inner/.cat-bar-inner` 与 V4 外层 margin/width 需贴齐内容列。

### 纳指 ETF 编号折叠节点系统（`public/etf-node.js` / `public/site-fold.css` / `public/etf-peers.css` / `public/etf.css`）
- `public/etf-node.js` 的 `EtfNode.summaryHtml/headHtml` 是全站节点标题唯一生成入口：输出 `.etp-node-idx` + `.etp-node-title` + 可选 pill/KPI + `.etp-node-sub`，折叠节点追加 `.etp-fold-hint`（`.etp-fold-when-closed/.etp-fold-when-open`）+ `.etp-fold-caret`；**禁止 `.etp-node-kind` 或「模块/子模块」文案**；禁止页面/模块再手写第二套折叠标题/提示/箭头结构。
- 节点卡统一复用 `.etp-fold.etp-node-fold`：收起态虚线边框 + `--etp-bg-2` 底 + 中性徽标/提示，展开态 `--etp-accent` 实线 + `inset 3px 0 0` 左强调条 + 强调浅底 summary + 实心强调徽标；静态常显节点 `.etp-node-static` 复用同一展开态视觉（`.etp-node-head`），无 summary/hint/caret；新增状态类/颜色只走 `--etp-*` token，所有主题（默认暗色、旧页浅色、V1–V5）对比度 ≥ 4.5。
- 旧页 `/etf` 全页 ①–⑮ 统一节点化：① 经典预判模型 V1 与 ② 夜盘双擎 V2 均为可折叠节点，页面打开后播放引导动效（V1 缓慢折叠 → V2 缓慢展开），终态 V1 收起、V2 展开，动效结束后平滑滚动将 ② 顶部定位到视口，且 V2 展开后按联动规则自动展开 ③ 未来一周及其首个子节点 ③-1（终态 ②、③、③-1 展开，③-2/③-3 保持收起），之后均可手动切换；③ 未来一周（`#etfWeekCard` 独立页面级节点）、④ V1 / V2 预判与现价差异对照（`#etfDiffBox` 动态节点 `#etfDiffCard`，位于每日复盘之上）、⑤ 每日复盘、⑥ 全市场对比及 ⑦–⑮ 其余模块默认收起。旧页 `<main>` 挂 `.etp-chart-scope` 以复用 `--etp-*` 与 `--ui-chart-*`；旧页 `#etfPeersModule` 内部通过 `data-node-prefix="⑥"` 派生 ⑥-1 走势 / ⑥-2 追赶 / ⑥-3 汇总表（未来一周已移出模块，由 `externalWeekHost` 模式直接渲染进页面级 `#etfWeekForecast` 单层内容，内部编号固定 ③-1 / ③-2 / ③-2-1 / ③-3）；无前缀主题页保持 ①–④（③ 未来一周仍内嵌在 `#etfWeekModuleFold`），且全部默认收起。
- 主题页 ① / ② 等顶层节点同样复用 `EtfNode`；其中主题页预判内部 `①-1` / `①-2` 由 `site-forecast.js` 的 `themeNodeConfig()` 动态派生并播放与旧页相同的引导动效（V1 折叠 → V2 展开 → 平滑滚动定位），外层 ① 声明 `data-fold-managed-children` 交由预判组件管理子节点展开态。
- 隐藏节点展开后按需重绘图表（文档级捕获 `toggle` 调 `paintKillChart / renderAnalytics / renderResearch / renderCompare / renderPremChart / renderFlowCompareChart / renderTable / repaintEtfPeers / EtfDiff.repaint` 等），V2 用 `_sfcOpen`、每日复盘用 `[open]` 读取、全市场对比用模块状态变量持久化展开态；④ `etf-diff.js` 在展开同步阶段按真实容器宽度绘制三张 SVG（实时折线、区间、偏差），历史共同样本逐日表只在 `daily.length >= 2` 时输出且随卡片重绘保留展开态，15 分钟自动刷新重建节点时通过 `wasOpen` 保持展开态并立即重绘。
- 用户点击展开模块时，`EtfNode.animateFold` 在展开动画结束后自动展开下个兄弟模块，父模块同时自动展开其第一个子模块；用户点击收起模块时，收起动画结束后自动展开同层下个兄弟模块（不展开子节点）；自动目标以 `userInitiated=false` 调用不再级联；引导动效、hash 自动展开与程序化展开不触发自动关联展开；父节点带 `data-fold-managed-children`（如主题页 ① `#etfForecastModule` 内部 ①-1/①-2 由预判组件自行管理）时，自动展开跳过其首子节点、仅保留同层兄弟联动，`site-module-fold.js` 包装时透传该属性。
- 折叠/展开默认动效统一由 `EtfNode.animateFold` 提供：WAAPI 按真实内容高度动画 `.etp-fold-body` 的 height / paddingTop / paddingBottom / opacity（`cubic-bezier(0.4, 0, 0.2, 1)`，默认 620ms），展开前先置 `det.open = true` 并同步派发 `toggle` 与 `site:foldopen`，结束后清理内联样式恢复自适应；`prefers-reduced-motion: reduce` 或不支持 WAAPI 时直接切换 `det.open`；`.etp-node-fold` 边框/背景/阴影与 summary/编号/提示/箭头仍走 0.45s CSS 过渡；禁止页面/WAAPI 动效复制第二套实现。
- 10 个非 ETF 旧页与 5 个五风格主题页的顶层模块统一由 `public/site-module-fold.js` 包装为同名 `.etp-fold.etp-node-fold.site-fold-node` 节点：旧页取 `main.wrap`，主题页取 `SITE_CONFIG.PACKS[pack].fold.host` 并跳过 `fold.skip`（V1/V5 隐藏 `sec-forecast`）；首次打开时首个模块默认展开并自动展开第二个模块，其余默认收起；节点样式/token 作用域包含 `.site-fold-node`（统一定义在 `public/site-fold.css`：默认暗色、五风格浅色与 cyberhud 及 `html[data-pack="v1".."v5"]` 映射），`.site-fold-body` 内重置原 `section` 的外框与内边距，展开后以 `site:moduleexpand` 同步重绘各页图表；主题页重复标题只在 `site-module-fold.js` 的 `tidyThemeHeader` 处理（单 `h2` 才去重）并由 `etf-peers.css` 统一隐藏 `.site-fold-dup`；`#etfPeersModule` 外层徽标通过 `setEtfPeersPrefix` 同步到内部编号前缀；折叠节点专属规则已自 `etf-peers.css` 拆至 `site-fold.css` 并由全部 16 页加载。
