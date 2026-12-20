# Spec：纳指 ETF 五风格主题页（etf-themed）

本规范记录「直接复用交付包 V1–V5 HTML + 服务端数据桥」的长期约束，后续改主题页或数据桥前先读。

## 路由与页面

| 路径 | 页面文件 | 风格 |
|---|---|---|
| `/etf` | `public/etf.html` | 默认暗色旧页（`themes.css` 主题层） |
| `/etf/editorial` | `public/etf-themed/v1-editorial.html` | V1 研究年鉴（5 日杀溢价评估默认三只并排 `killAllMode=true`） |
| `/etf/terminal` | `public/etf-themed/v2-terminal.html` | V2 精密终端 |
| `/etf/briefing` | `public/etf-themed/v3-briefing.html` | V3 财富简报 |
| `/etf/tqqq` | `public/etf-themed/v4-tqqq.html` | V4 TQQQ 十年 |
| `/etf/cyberhud` | `public/etf-themed/v5-cyberhud.html` | V5 赛博视觉 |

- 5 个主题页的脚本/样式一律走 `/etf-themed/*` 绝对路径；共享脚本（`live-adapter.js` / `charts.js` / `common-modules.js` / `bundled-live-data.js` / `data.js`）尽量保持交付包原样；本站扩展一律以独立文件 `theme-chrome.{css,js}`、共享预判组件 `site-forecast.{css,js}`（`/site-forecast.css`、`/site-forecast.js`）、`etf-peers.{css,js}` 注入，不改交付包原有渲染逻辑。
- 宽度拉满规则集中在 `public/etf-themed/pack-overrides.css`，只写在 `@media screen` 内，打印样式保持交付包原限宽。
- 每个主题页必须带 `<link rel="icon" href="/logo.png" />`，避免 `/favicon.ico` 404 控制台报错。

## 数据桥（`lib/etf-pack-feed.js`）

交付包 `live-adapter.js` 的 `loadLiveEtfData()` 只请求三个接口，服务端由数据桥提供：

| 接口 | 内容 | 来源 |
|---|---|---|
| `/data/public_etf.json` | `generated_at / fx / verdict / switch_calc / etfs[]` | SQLite kv `etf` |
| `/data/public_vol.json` | `fear_greed / vol_metrics.vix_live / left_side_reference` | kv `vol-snapshot` + `fear-greed` + `state-cache.json` |
| `/data/public_m5.json` | `current.latest_completed_us_trading_day / target / target_label` | `data/state-cache.json` + ETF 最新美股交易日 |

约束：

- **只读缓存**：不得在数据桥里调用任何上游采集函数；缓存未就绪时返回 404。
- **M5 日期口径**：`latest_completed_us_trading_day` 取 `etf.forecast.qqqDate`，缺失时取 `qqqHist` 最后一条日期；不要用 `state.asOf.qqq`（该字段可能停留在更早的交易周）。
- **QQQ 隔夜映射**：A 股交易日（如 2026-12-17）在 `qqqHist` 中没有当日美股收盘时，`history[].qqq` 沿用最近一个已知收盘价。
- **溢价口径**：`live_premium` 优先实时 IOPV 溢价（`premiumPct`），无则动态公允价值模型溢价（`dynamicPremiumPct`），再则官方事后溢价；`expost_premium` 恒为官方净值溢价；`premium_source` 标注来源。
- **缓存**：`getPackFeedsJson()` 按 `etf` / `vol-snapshot` / `fear-greed` / `state` 的时间戳指纹缓存三个已序列化 JSON 字符串，指纹不变直接复用。
- **归因**：`attribution_5d/20d` 用 `nav = close / (1 + premium)`，`premium_contrib = (1 + price_ret) / (1 + nav_ret) - 1`，`vs_qqq = price_ret - qqq_ret`。

## 公共壳层（`theme-chrome.css` / `theme-chrome.js`）

- 5 个主题页必须同时引入 `/etf-themed/theme-chrome.css` 与 `/etf-themed/theme-chrome.js`（head 中样式、body 末尾脚本）。
- `theme-chrome.js` 注入：
  - 顶部统一使用共享组件 `public/site-header.css`：`#tcTopbar.tc-shell-head` 内为与旧页同构的 `header.topbar.site-header`（品牌行，文案读 `SITE_CONFIG.TABS` `/etf` 项）与独立第二行 `div.ticker.site-header`（`nav.top-nav.ticker-nav` 11 Tab + `#tcTicker` 行情），随后 `nav.tc-subnav` 页内锚点（仅窄屏显示）；`theme-chrome.js` 设置 `html[data-theme]=pack.theme` 复用旧页 token；删除 `.tc-topbar/.tc-inner/.tc-navrow/.tc-brand*/.tc-nav*/.tc-pagebar/.tc-page-title`；`.top-nav`/`.tc-subnav` 必须 `flex-wrap: wrap` 换行、不裁切 Tab；
  - `footer#tcFooter.site-foot`：由共享组件 `public/site-footer.js` 渲染，只显示版本号（`APP_VERSION`），不显示当前风格/数据说明等多余话术，禁止在 `theme-chrome.js` 重复写页脚模板/样式。
- 页内导航（2026-12-17 起）：锚点配置来自 `SITE_CONFIG.PACKS[pack].subs`，由共享组件 `public/page-rail.js` + `page-rail.css` 渲染。宽屏（≥1180px）顶部 `.tc-subnav` 隐藏，改为左侧垂直居中悬浮纯图标栏 `#pageRail`（宽 56px、38×38 图标按钮、圆角药丸毛玻璃框 + blur(18px)、仅悬停 title 提示、不显示可见文字）；配色跟随主题：V1/V3/V4 浅色主题用浅色透明框 + 深色图标 + 各自强调色激活，V2/V5 用深色玻璃 + 各自蓝/金强调色；默认主题旧页 `/etf?theme=default` 也通过 `SITE_CONFIG.RAILS['/etf']` 使用同一组件（深色毛玻璃 + 薄荷绿激活）。五主题主容器在 `page-rail.css` 内统一预留左侧安全区；窄屏（<1180px，含 390px 手机）隐藏 `#pageRail`，保留顶部 `.tc-subnav` 横向换行锚点，不挤压正文。禁止在 `theme-chrome.js` 里重复写锚点高亮逻辑。
- 五主题页必须与旧页一致显示全站「策略置顶」条：`theme-chrome.js` 在顶栏后注入 `section#globalPinBanner.tc-pin`，由共享组件 `public/pin-banner.js` 请求 `/api/state` 并渲染（`variant: 'theme'`），文案开头固定为 `QQQ 现价 <adjClose> · 200日线 <ma200>（还差/高出 X / ±Y%） · 250日线 <ma250>（…）`（`/api/state.market.qqq` 提供 `ma250`/`ma250GapPct`），再接既有策略公式；内部结构统一 `.pin-tag` + `.pin-text`（`.pin-num`/`.pin-tier`），配色全部走 `--tc-*` 变量；`.tc-pin` 必须拉满宽度（不得限宽 1384 居中），文案压缩到 12px 字号、常规桌面 1440 下完整单行显示且不触发跑马灯，仅确实放不下（手机）时使用共享 `pin-banner.css` 的 `.pin-marquee-host`/`.pin-track`/`.pin-copy` 双份跑马灯（hover 暂停、`ResizeObserver` 重算），打印隐藏。版本号/主题/TAB/页内锚点配置统一来自 `public/site-config.js` 的 `window.SITE_CONFIG`，禁止在 `theme-chrome.js` 里重复定义。
- ticker 口径与默认主题 `etf.js renderTicker()` 一致：纳指期货 `$价格 ±x.xx%` + 每只 ETF `名称 价格 ±x.xx% · 溢价 ±x.xx%`（`premiumPct` 优先，否则 `navPremiumPct` 标「净值溢价 …（IOPV 缺失）」）；双份内容 CSS `translateX(-50%)` 无缝滚动、hover 暂停、`prefers-reduced-motion` 停动画；数据优先复用 `EtfPackCache.fetchApi`，60s 可见轮询与 `#tcRefreshBtn` 联动；涨跌色走 `html[data-pack]` 的 `--tc-up/--tc-down`，移动端不产生页面横向溢出。
- 主题切换统一入口：右上角 `#tcThemeSelect`。选中 V1–V5 写 `localStorage['__dashboard_theme']` 并跳 `/etf/<theme>`，选「默认暗色」跳 `/etf?theme=default`；保留当前 URL 的 `token`。
- 交付包自带重复头部/侧栏/底栏/浮条（`.style-dock`、`.site-footer`、V1 `.sidebar/.cat-bar`、V2 `.topbar/.tape`、V3 `.masthead`、V4 `.topbar/.bottom-nav`、V5 `.top-sticky`）统一在 `theme-chrome.css` 隐藏，其 DOM 保留给交付包脚本引用；配色通过 `html[data-pack="v1".."v5"]` 的 `--tc-*` 变量随主题变化。
- 顶栏为 sticky，`ResizeObserver` 回写 `--tc-h` 并设置 `scroll-padding-top`，锚点跳转不能被顶栏遮挡。
- 公共刷新按钮先触发交付包原刷新逻辑（隐藏按钮），再依次调用 `window.refreshEtfForecast(true)` 与 `window.refreshEtfPeers(true, EtfPackCache.peekApi())`。
- 主题页前端缓存（强制）：5 个主题 HTML 必须在 `/etf-themed/data.js` 前引入 `/etf-pack-cache.js`（`window.EtfPackCache`，sessionStorage TTL 5 分钟缓存 feeds 与 `/api/etf`，in-flight 去重）；`live-adapter.js` 启动同步 hydrate feeds 首屏，缓存有效时首次 `loadLiveEtfData('live')` 跳过网络，回源成功写缓存；`site-forecast.js`/`etf-peers.js` 初始化非强制并共享缓存，同一 `/api/etf` 不重复下载；`theme-chrome.js` ticker 复用同一缓存；刷新按钮/force 必须回源。旧页/首页由 `nav.js` load 后空闲预取 `warmAll()`。
- 性能验收：首页转入主题页时 `/api/etf` 与 `/data/public_*` 请求数 0（走缓存 hydrate）；`#tcRefreshBtn` 后重新请求 `public_*.json` 与 `/api/etf`。

## 实时预判模块（共享组件 `site-forecast.css` / `site-forecast.js`）

- 旧默认页 `/etf?theme=default` 与 5 个主题页共用唯一实现 `public/site-forecast.{js,css}`（禁止恢复 `etf-themed/etf-forecast.{js,css}` 或另建 V2 副本文件）：旧页渲染进 `#etfForecastMain.sfc-root`（保留 `#etfReviewBox`/`#etfFcGrid`，分标的卡同步对照 V1/V2），主题页自动在 `main` 首位插入 `section#etfForecastModule.sfc-module.sfc-root`（位于主内容首个模块位），数据来自 `/api/etf` 的 `forecast`（V1）/ `forecastV2`（V2）/ `review` / `etfs`，在同一宿主内上下同构渲染 `V1` 经典版与 `V2` 夜盘双擎版（标注 `V1`/`V2` 徽标，停牌标的显示中性 `停牌锁定` 胶囊，各自独立绑定 `ChartZoom`）；交付包原有不完整预判区（V1/V5 `#sec-forecast`）隐藏。
- 结构沿用旧默认页并精简字段：三行预判（场景 `.sfc-scene` / 带日期依据 `.sfc-basis` / 方向档位 `.sfc-dir` / 三只 ETF 数值 `.sfc-val`），桌面 6 列、`≤880px` 隐藏表头降为两行分组列表（`data-fund` 显示基金简称）；不设 `min-width`、不使用 `overflow-x:auto`，任何视口都不出现横向滚动条。
- 实时预判历史（`.sfc-history`）必须**始终**输出原生 `<details open>`：有数据时展示手写 SVG 折线图，无数据时保留折叠区并显示空态提示（「暂无历史记录，开盘后 10:00 起自动记录。」）；自动刷新重绘不隐藏。
- 历史折线图口径（自包含 SVG，不依赖交付包脚本）：10:00→15:00（服务端 `LIVE_HOURLY_HOURS` 与前端均不含 `09`，有收盘数据时追加「收盘」槽），三只 ETF 各色实线预测价 + 最后一段虚线实际收盘价（菱形收盘点 + 标签），缺失小时不补点；误差正橙负蓝（`--sfc-err-up/--sfc-err-down`），线色区分 ETF、涨跌数值红涨绿跌。x 轴刻度两行：上行日期 `MM-DD`、下行 `HH:00` 或 `收盘`；图例 `<em>`、圆点/收盘点 `<title>` 均含完整日期（如 `2026-12-17 收盘 国泰纳指 实际收盘 2.108 +1.20%`）。SVG `viewBox` 宽度跟随容器实际宽度（`W=Math.max(280, round(containerW-28))`，不得设 1400 等上限），桌面高约 320px、手机（容器 <560）约 236px，严禁宽屏下高度被等比放大；悬停/触摸自包含（缓存 `getBoundingClientRect`、`requestAnimationFrame` 合并、`.sfc-tip`）。
- 日期标注（强制）：预判依据行 `.sfc-basis` 含 `YYYY-MM-DD`（`2026-12-18 预判 · 隔夜参考 2026-12-17 QQQ ...` / `2026-12-18 实时 · ...`）；历史 summary 显示历史日期，回退上一交易日时追加「（上一交易日）」并标注 `已记录 n/6`。
- 9 点前 / 当日无盘中小时时：服务端 `forecast.liveHistory` 回退到最近有数据的交易日并输出 `isPreviousDay/fallback`；前端历史仍展示该交易日完整数据，价格锚点从 `etfs[].hist` 对应当日及前一行计算，不误用当日实时收盘。
- 主题差异只走 `.sfc-root` 的 `--sfc-*` token（旧页 `html[data-theme]` 浅色覆盖、主题页 `html[data-pack="v1".."v5"]` 容器/边框/背景覆盖；V1 边框 `var(--v1-border,#8b92a0)`），JS 不写死主题色。60s 可见轮询 + `window.refreshEtfForecast(force)` 按数据签名跳过无变化重绘；新增渲染值一律 `esc()` 转义。
- V1 移动端（`≤720px`）：`theme-chrome.css` 隐藏交付包 `.hero` 并收紧 `.cat-bar` 顶部间距，首屏直接呈现统一预判模块（场景/依据/方向/三只 ETF + 历史折线）。

## 主题视觉约束（V1/V3/V4）

- V1 `v1-editorial.html`：`.hero` 必须透明背景（不得用深色渐变大块），文字用页面深色变量；`.hero-pill` 用浅色表面 `var(--bg-section)` + `var(--border)`，`.hp-val` 涨跌/警告用深色可读值（涨 `#cf1322`、跌 `#147a50`、警告 `#8a5300`）。
- V1 桌面端首屏利用率（≥961px）：`.hero` 拉满宽度时 `.hero-inner` 必须用两列 grid（左 kicker/标题/副标题，右 `.hero-badges` 两列铺满、奇数末项跨两列、垂直居中），避免右侧约 700px 空白；上下 padding 约 20/18px；≤960px 退回单列堆叠。
- V3 `v3-briefing.html`：`--font-serif` 必须指向清晰 sans 栈（`Microsoft YaHei`/`PingFang SC` 优先，不得用 Songti/Noto Serif/Georgia 衬线），body 不得 `-webkit-font-smoothing: antialiased`；`site-forecast.css` V3 预判模块文字同步 sans。
- V4 `v4-tqqq.html`：`.execution-strip` 与 `.broker-panel` 用浅色半透明表面 `rgba(17,21,16,0.05)` + `var(--line)` 边框，文字/涨跌色用 `var(--ink)/var(--muted)/var(--red)/var(--green)`，禁止大面积纯黑硬编码块与深色主题浅字色（含 JS 内联 `style` 颜色）。
- 浅色三主题（editorial/briefing/tqqq）：`.error-banner/.err-banner/#etfQualityBanner` 警告横幅在 `themes.css` 浅色段统一深琥珀色（实测对比度 ≥ 4.5，`!important` 压过样式层）；V4（tqqq）例外：警告/强调/置顶条/预判/对比模块全部使用黑白/中性灰，不得出现任何黄色，`etf.html` 的 `#etfQualityBanner` 不得带内联黄色。

## 全市场对比模块（`etf-peers.css` / `etf-peers.js`）

- 旧页 `/etf` 与 5 个主题页都必须引入 `/etf-peers.css` 与 `/etf-peers.js`，并渲染唯一 `#etfPeersModule`（类名 `etp-` 隔离，不改交付包 DOM）；旧页在预判卡下方显式放置节点，主题页由脚本自动插到 `#etfForecastModule` 之后。
- 场内基金（LOF，`items[].lof === true`，如 161130 纳斯达克100LOF）必须纳入对比表并标注「场内基金」标签、整行置灰（涨跌/溢价/价格均改 `--etp-muted` 色，不显示红绿涨跌色），但**不得进入走势图**（折线、图例、末端标签、静态图例均排除）；ETF 汇总统计（合计份额/成交额/平均与最高溢价）只统计 `!lof` 的 ETF，`summary` 输出 `etfCount`/`lofCount`，「纳入标的」卡文案注明场内基金只数。口径注释须说明 161130 是 159696 纳指ETF易方达的联接 LOF（置灰不进走势图），而 159696 本身为深交所上市的场内 ETF（QDII），与其余 ETF 一起正常参与对比表与走势图，不得误标为场内基金或剔除。
- 核心监控行突出（强制）：`items[].core === true` 的 3 只（513100 / 513300 / 159509）在对比表 `tr` 加 `etp-row-core`，整行背景取主题变量 `--etp-core-row-bg`、悬停取 `--etp-core-row-hover`，首列加 3px 左侧 `--etp-core-row-edge` 强调条，名称/价格字重 800；文字颜色不得另设浅色，仍用 `--etp-text` / `--etp-up` / `--etp-down` / `--etp-muted` 原 token，所有浅色与深色主题下核心行文字对比度 ≥ 4.5；图例核心芯片加 `core` 类复用同一组背景/边框变量。
- 数据只读 `/api/etf` 的 `nasdaqEtfs`（不得前端直连东财/腾讯）；展示 5 个汇总卡 + 全部标的对比表（代码/名称/市场/跟踪指数标签、最新价、日内涨幅、周内涨幅、月内涨幅、今年涨幅、IOPV、实时溢价、份额、成交量、成交额、换手率）；周期涨幅取 `nasdaqEtfs.items[].chg1wPct/chg1mPct/chgYtdPct`（null 显示 `—`），单元格 `title` 展示 `periodBase` 基准日。
- 顶部走势图（强制）：模块标题下方、汇总卡上方渲染「近 250 个交易日走势对比」卡（标题按 `hist.days` 动态显示），数据取 `nasdaqEtfs.hist`；指标 Tab 与对比表 11 个数值表头一一对应「最新价 / 日内涨幅 / 周内涨幅 / 月内涨幅 / 今年涨幅 / IOPV / 实时溢价 / 份额(亿份) / 成交量(万手) / 成交额(亿元) / 换手率」，默认「最新价」；历史序列取 `hist.byCode[code]` 的 `c/chg/wk/mo/ytd/sh/vol/amt/tr`（涨跌类按自然周期基准收盘口径，与表格一致）；每只 ETF 一条手写 SVG 折线，核心 3 只固定色（513100 红 / 513300 紫 / 159509 琥珀），其余按代码稳定分配调色板；核心 3 只（`items[].core === true`）折线必须加粗虚线（`stroke-width: 3`、`stroke-dasharray: 7 4`），其余非核心标的折线必须为实线（`stroke-width: 1.6`、无虚线），并在图区副标题与口径注释注明；图例芯片必须直出当前指标最新值并按最新值降序排列（隐藏项置灰保留位置），图例与折线末端标签统一为 `名称 (代码) 最新值`（名称 = 基金名称去掉 `ETF`，如 `纳指科技景顺 (159509) 2.631`；用户所说「数字」指 6 位 ETF 代码且数值同时保留），每条折线右端必须直接标注该文本，右侧留白按最长标签估算自适应（手机端字号 8.5px，宽度取容器内容宽），标签按 y 排序做防重叠推开（间距 `字号 + 8`）并用引导线连回末点，隐藏标的时标签同步消失；走势图高度桌面上 440px / 手机 330px 以保证全选 13 条折线及末端标签间隔可读（默认仅核心 3 条）；走势图必须复用共享 `UIKit.renderCompareChart`（对齐原始值模式：`dates` + series `values`、`normalize:false`、`includeZero:false`、`yFormat/valueFormat/tooltipTitle/tooltipRow`、`zoomable:true`、`endLabels:true`、`yZoom/onZoomChange/onBrushChange`），折线/末端标签/悬停 tooltip 由共享组件生成（`.ui-chart-line` / `.ui-chart-line-label` / `.ui-chart-box .chart-tip`），禁止在 `etf-peers.js` 内自写 SVG 绘制、hover 或第二套时间轴；标的颜色由唯一 `CORE_COLORS` 固定（513100 红 `#ef4444`、513300 紫 `#8b5cf6`、159509 橙 `#f59e0b`、159941 黑 `#000000`），其余按 `PALETTE`；悬停 tooltip 每行同样显示 `名称 (代码)` 与数值，IOPV/实时溢价无历史时的静态图例也用同一文本格式；点击图例显隐、悬停高亮单线，图表悬停显示日期竖线与逐日数值 tooltip；价格/份额/成交量/成交额/换手率等非涨跌类指标 y 轴下界不得为负；IOPV 无历史序列，选中时图区显示说明与按最新值降序的静态图例（不绘伪历史折线）；实时溢价以最新快照溢价为锚点、按近 250 日每日收盘价等比估算并绘制折线（`prem_d = ((c_d / c_anchor) × (1 + premiumPct/100) − 1) × 100`，锚点 `c_anchor` 取序列中最后一个有收盘价的交易日——今天没有收盘自动落到昨天，末点等于快照实时溢价；图区副标题须注明估算口径）；无 `hist` 时显示降级提示，不得阻断表格；hover 必须 `requestAnimationFrame` 合并、`getBoundingClientRect` 缓存并在滚动/重绘后失效。
- 多选标的筛选（强制，两图各自独立）：主走势图右上角 `#etpChartPicker`（摘要 `#etpPickSummary`）与追赶预测图头部 `#etpProjPicker`（摘要 `#etpProjPickSummary`）均为 `<details>` 下拉 + 复选框列表，摘要显示 `选择显示标的：已选 N/M`（M 为非 LOF ETF 数），列出全部 `!lof` 标的（色点 + 名称(代码) + 核心标签）并提供「全选」「仅核心 N 只」快捷按钮；两套筛选器由通用 `pickerHtml` / `syncPickers` 生成同步，以 `data-picker="main|project"` 区分，显隐状态分别为 `chartHidden` 与 `projHidden` 两个独立 Set，**禁止共用同一显隐状态**；首次加载数据时将非 LOF 且 `core !== true` 的代码一次性写入两套隐藏集合（默认仅核心标的勾选，摘要 `已选 core数/总数`），之后刷新/重绘不得覆盖用户手动选择；主图只渲染 `allSeries.filter(!chartHidden)`，预测图始终接收全部非 LOF 标的 `allSeries` 并按 `projHidden` 过滤，取消主图标的只重绘主图（主图全隐藏时保留/重算预测图），预测图筛选只调用 `repaintProjection()` 重绘预测图，互不影响；未选标的的折线、末端标签、悬停 tooltip 与 IOPV 无历史静态图例均不渲染，图例保留并按隐藏态置灰，点击图例与筛选器状态双向同步；选择在切换指标、表格排序与定时刷新后保持；手机 390px 下两处按钮均占满一行、面板左对齐且不产生横向溢出。
- 日期范围与纵轴缩放（强制）：走势图必须复用共享 `UIKit.renderCompareChart` 与 `mountTimeBrush`（`public/ui-kit.js` + `public/ui-chart.css`，全部 16 页必载，5 主题页在 `etf-peers.js` 前加载 `ui-kit.js`）：头部日期范围复用 `.liq-range` 按钮组 `#etpChartRange`（`data-etp-range` 3M / 6M / 1Y / 全部，默认「全部」显示 250 个交易日，状态 `chartRangeMonths`）；底部时间轴滑块由共享组件生成 `.ui-brush`（左右手柄改起止、拖选区平移），禁止自写 `#etpRangeSvg` 迷你范围图或第二份滑块；纵轴缩放 `+` / `−` / `重置` 为共享工具栏 `[data-ui-zoom="in|out|reset"]` 与 `.ui-zoom-val`（`×N`，档位 `[1,1.5,2,3,4,6,8]`），语义为**保持可见区间全量 y 范围（`min..max`，含 `includeZero` 与 padding）并按倍率自适应加高画布**（`H = round(T + B + (baseH−T−B)×yZoom)`，SVG viewBox/渲染高度同步增高，折线纵向拉开且不被 `clipPath` 裁切，全部折线路径 y 始终在绘图区内），**不得收窄 y 范围裁掉峰谷，也不得改变日期范围/可见交易日数**；日期区间（`chartBrush` 索引或 `chartRangeMonths`）与纵轴倍率（`chartYZoom`，经 `opts.yZoom`/`onZoomChange` 重建后保持）在切换指标、多选筛选、排序、定时刷新后保持；IOPV 无历史时隐藏 `#etpChartRange` 与滑块；手机 390px 下按钮/滑块/工具栏无横向溢出。
- 多标的追赶与交叉预测（强制）：图例下方新增 `#etpProject`（标题「多标的追赶与交叉预测」），仅当走势图可见且未隐藏标的 ≥2 只、区间至少 5 个交易日、当前指标有历史序列时显示（少于 2 只、IOPV `noHist` 或无历史时 `hidden`），并随指标切换、`#etpChartRange` 日期范围、`.ui-brush` 滑块、多选筛选、排序、刷新与窗口尺寸变化重算（滑块拖动经 `requestAnimationFrame` 合并）。未来交易日推算统一使用中国 A 股交易所法定节假日日历（2024–2027，跳过周末与元旦/春节/清明/五一/端午/中秋/国庆休市日），禁止仅跳过周末。两两相对差距必须以区间起点归一：正值两序列用 `x_t = ln(A_t/A_0) − ln(B_t/B_0)`，其余用 `x_t = (A_t−A_0) − (B_t−B_0)`，`x_t=0` 即归一化走势相遇；零附近格式化须消除 `-0.00pp/-0.00%` 负零。单标的趋势由区间稳健 Theil-Sen/OLS 收缩斜率与 Garman-Klass/EWMA 波动率判定「上行 / 下行 / 震荡」；两两配对模型统一采用**分层经验贝叶斯收缩 AR(1)/OU + 800 对偶路径 Brownian Bridge 首达模拟**（稳定配对哈希种子 `hash32(codeA|codeB|lastDate)`，同指数 NDX 对向 `0.90` 收缩、跨指数 NDXT/NDX 对向 `0.965` 收缩；`-0.40 ≤ phi < 0.985` 均走均值回归，仅 `phi ≥ 0.985` 进入 `trend_rw` 漂移随机游走，修复 `phi ≤ 0.05` 快回归误判发散；步内用布朗桥穿越概率 `exp(−2|x_{h-1}x_h|/σ_ε²)` 修正离散采样漏计），两两卡上的「追平估算」「未来 20 日再相遇概率」与「下一次相遇预测（OU）」必须同源读取该统一首达分布（中位首达 ETA、`P(τ≤20)`、`P(τ≤60)`），严禁同一张卡出现两套互相打架的漂移/ETA 数字；两两卡须含「当前差距 / 追平估算 / 未来 20 日再相遇概率 / 下一次相遇预测（OU）/ 相遇后趋势」与底部最新点位事件行（日期 + 图标 + 名称，不得出现「最近信号」文案），按追平时间优先、再按概率降序最多展示 10 组并注明总组数；「下一次相遇预测（OU）」与「相遇后趋势」两行必须为上下堆叠布局（`.etp-project-pair-row.stacked`，标题一行、内容全宽左对齐），预测内容拆为 ETA 行与 `20日/60日` 概率行（`.forecast-line` / `.forecast-metric`），趋势内容拆为相对趋势、A 标的趋势、B 标的趋势三行（`.trend-line`）；方向与幅度必须红涨绿跌（`.tone-up` → `--etp-up` 红、`.tone-down` → `--etp-down` 绿、震荡 `.tone-flat` → `--etp-muted`，带符号相对幅度按正负着色），禁止整段单色。预测图使用专用 `.etp-proj-svg` 组件（历史相对区间起点变化 + 未来 20 个工作日外推，预测日期 tooltip 标注「预测」），不复用共享 `UIKit.renderCompareChart`，但缩放状态/手势/工具栏必须复用共享 `chart-zoom.js`（`window.ChartZoom`，保留专用类名与选择器）；必须支持横轴缩放：工具栏「横轴缩放」`[data-etp-proj-xzoom]` −/+ /重置 与倍率 `×N`（档位 `[1,1.5,2,3,4,6,8]`、最小可见 12 个交易日），图区滚轮/ctrl+wheel 捏合以光标位置为锚点缩放、按住拖动平移、触屏双指捏合与放大后单指横向平移、双击重置；视图按 `[vs,ve]` 重算 y 值域、X 映射、折线、预测区、x 刻度、标记与 tooltip，缩放只重绘图表不重算配对卡，缩放后无横向溢出；对称事件标记（强制）：`detectPairEvents` 必须基于**两两相对价差序列 `x_t` 的 OLS 去趋势残差 `r_t = x_t − (alpha + beta·t)`**（严禁只对 `A` 单序列做 ZigZag，确保交换 `(A,B)↔(B,A)` 时拐点日期完全对称不变、`top↔bottom` 互换）计算残差标准差 `sigmaR`（`<1e-6` 或跨度 `<1e-6` 返回空），运行波动率自适应 ZigZag：反转阈值 `revThresh = max(1.25σR, 1.8σ_Δr, floor)`（对数模式 `floor=0.0035`、线性模式 `rSpan·0.12`），最小波段间隔 `minBars = max(3,min(8,floor(n/35)))`，需反向达阈值且距上一确认极值 ≥ minBars 才确认（历史事后确认拐点），仅 `prominence ≥ 1.2` 输出 `bottom/top`，`n<10` 不生成事件；`cross`（◆ 关键相遇）只在已确认极值之后的关键回归记录（`deadband = max(0.35σR, log?0.0015:rSpan·0.02)`、`minExcursion = 0.8σR`）；同日去重 `bottom/top` 优先于 `cross`。标记锚定与样式：`bottom/top y=R_A(t)` 并附 `spanTo=R_B(t)`，颜色读取当前主题 `--etp-up` / `--etp-down` / `--etp-muted` token（禁止硬编码暗色十六进制）；`#etpProjFocus` 只列当前展示的具体配对（禁止「全部配对」选项），默认选中第一组；只展示聚焦单对的 `bottom/top`（≤12）+ 最近最多 4 个 `cross` + 最新点位 1 个，标签为 `⬆️ 触底（价差）`/`⬇️ 触顶（价差）`/`◆ 相遇（反转回归）`（最新点位标签不得含「最近信号」，行内 SVG `<text>` 不得含 `σ` 或 `后续震荡`，完整详情放 `<title>`）；预测图当前有效配对在未来段用两条同色虚线（`stroke-dasharray="5 4"`、`opacity=0.8`）绘制 OU 路径并在 20 日内相遇时追加 `◇ 预计相遇` 标记；预测图通过 `opts.forecastFrom=最新历史日`、`opts.forecastLabel='OU 均值回归预测区（非历史数据）'` 绘制浅灰预测背景与顶部标签；标记层必须在 `.etp-proj-hit` 之上，每个标记含贯穿绘图区的日期虚线 `.etp-proj-marker-line`，`bottom/top` 与最新点位含 A-B 价差连线 `.etp-proj-marker-span`。未来一周（5 个交易日）走势预测图与核心 ETF 预测列表（强制）：在 `#etpProject` 内、`#etpProjectBody` 下方独立渲染兄弟容器 `#etpWeekForecast`（不得放进 `#etpProjectBody` 以保持 `.etp-proj-svg` 专用隔离），读取 `/api/etf` 的 `nasdaqEtfs.projection.weekForecast`（缺失或前端单测注入空历史时自动由前端同源降级推算，永不空白）：(1) 上半区按当前已选标的（默认核心 3 只）并排展示未来 5 个 A 股交易日价格扇形小图（`T` 最新收盘锚点 + 虚线衔接 → 5 个交易日 `q50` 中位折线 + `q10–q90` 80% 校准置信带多边形 + 逐日点位与 `涨 XX%` 概率标注 + `[预测]` 悬停 Tooltip）；(2) 中部左列展示当前 `#etpProjFocus` 聚焦配对未来 5 日逐日首次交叉概率柱状图（当日 `crossProbDaily` + 累计 `crossProbCum`），右列展示周五目标点位、3 日 Embargo 无前视今日阶段顶/底/收盘及盘中交叉实时概率与 Walk-Forward 样本外校准指标（80% 区间实测覆盖率、Brier）；(3) 底部固定展示核心监控 3 只 ETF（`513100` 国泰 / `513300` 华夏 / `159509` 纳指科技，不受主图指标切换影响）未来 5 个交易日逐日预测列表 `#etpWeekTable`（`5 日期 × 3 ETF = 15` 单元格 + 周五汇总行），每格同时输出预测点位 `q50`、当日 80% 区间 `q10–q90`、当日涨跌范围 `chgLowPct~chgHighPct`（`T+1` 相对 `T` 收盘、`T+2..T+5` 相对前一日预测中位 `q50`）与上涨概率 `upProb`，数值与扇形图及 Tooltip 100% 同源一致，历史不足或 `null` 时显示 `—` 与降级徽标且零报错；全部配色严格遵循 A 股红涨绿跌与 `--etp-*` token（V4 `tqqq` 纯黑白灰零黄色，浅色主题对比度 ≥ 4.5；预测列表概率胶囊 `.wk-prob` 须使用中性 `--etp-bg` 底色 + `--etp-border-soft` 边框，禁止叠加涨跌色底导致在核心汇总行上对比度低于 4.5），桌面 `1440×900` 与手机 `390×844` 零横向溢出。核心列表折线图交互（强制）：`#etpWeekTable` 标题按钮 `#etpWeekChartToggle` 与任意日期/标的格（`td[data-date][data-code]` / `th[data-code]`）点击后展开或聚焦 `#etpWeekChartPanel` 内手写 SVG 组合折线图（T 锚点 → 5 个预测交易日，核心 3 只 `513100 / 513300 / 159509` 各一条 `q50` 折线 + `q10–q90` 80% 区间阴影带 + 末端点位标签；桌面端显示 3 个末端标签，手机端隐藏末端标签防重叠）；图例芯片直出 `周五 ¥q50 · 涨XX%`，点击图例聚焦单只/再次点击取消聚焦并淡化其余；悬停/触摸按 rAF 合并显示日期竖线与逐日读数 Tooltip，锚点列标 `[锚点] ... T 日收盘（非预测）`，预测列标 `[预测] ... T+n` 且点位/区间/涨跌范围/上涨概率与 `#etpWeekTable` 及扇形图 100% 同源；再次点击标题按钮收起并清空面板，展开状态在指标切换/图例筛选/重绘后保持；样本不足或历史置空时该系列图例与提示标 `样本不足·降级` 且其余可绘系列正常显示，全部不可绘时显示 `样本不足 · 降级` 空态提示不得报错或留白。
- 排序（强制）：12 列表头均可点击排序（`button.etp-th-btn[data-sort]`，`th[aria-sort]`），代码列按代码升序默认、数值列默认降序（含日内/周内/月内/今年涨幅列），再次点击同列切换升/降序；顶部成交额/份额/溢价/涨跌快捷按钮与表头状态双向同步并显示 `↑/↓`；缺失值无论升降序始终置底，同值按成交额/份额降序兜底；默认 `turnoverYi desc` 保持首屏顺序不变；排序为纯前端重排，不新增接口、不改动 `/api/etf` 缓存。
- 60s 可见轮询，暴露 `window.refreshEtfPeers(force, data)`；旧页 `renderAll` 复用同一份 `/api/etf` 响应；数据签名需包含 `sortKey`、`sortDir`、`chg1wPct/chg1mPct/chgYtdPct`、`periodBase` 与 `hist`（`days`/首末日期）。
- 主题配色按 `html[data-pack="v1".."v5"] .etp-module` 五套变量（V1/V3/V4 浅色、V2/V5 深色，V5 用更亮涨跌/溢价色）；溢价徽标与文字对比度须 ≥ 4.5；表格仅容器内横向滚动，桌面 1440×900 / 手机 390×844 页面无横向溢出。
- `theme-chrome.js` 的 5 套 `PACKS[].subs` 必须包含 `['全市场对比', '#etfPeersModule']`，公共刷新联动 `refreshEtfPeers(true)`。

## 链接与浅色主题约束

- `common-modules.js` 的模块下拉在 HTTP 环境只能使用本站路由：`/etf?theme=default`、`/etf/editorial|terminal|briefing|tqqq|cyberhud`、`/m5`、`/`、`/leading`；禁止出现 `/charts/public/...` 与交付包相对 `.html` 链接（`file:` 场景除外）。
- V1/V3/V4 浅色主题下，组件内硬编码的亮色涨跌/警告文字必须由 `themes.css` 浅色段统一改深：涨 `.up/.tkr-up/.lg-up` → `var(--rose)`，跌 `.down/.tkr-down/.lg-down` → `var(--emerald)`，`.warn` 与 warn 徽标 → `var(--amber)`（V1 `--amber` 为 `#9a5b00` 保证对比度）；深底组件（`.vol-ticker`、`.fng-cell`、`.global-glossary`、`.lh-radar-wrap` 等）改 `var(--bg-2)` / `var(--card-solid)` 浅底。
- 新增浅底硬编码颜色时，应同步在 `themes.css` 浅色段按 `:is(html[data-theme="editorial"], html[data-theme="briefing"], html[data-theme="tqqq"])` 覆盖，并用对比度审计脚本复验。

## 主题状态同步

- 唯一存储键：`localStorage['__dashboard_theme']`。
- 优先级：URL `?theme=` > localStorage > `cyberhud`（缺省 V5）；读到 `?theme=` 时写回 localStorage。显式 `?theme=default` 仍进入默认暗色旧页。
- 主题页：`theme-sync.js` 仍按 pathname 写入当前主题；底部 `#styleDock` 已隐藏，主题入口由公共顶栏右上角 `#tcThemeSelect` 承接，选中即写 localStorage 并跳转。
- 旧页面（`nav.js`）：缺省主题回退 `cyberhud`；在 `/etf` 上若当前主题属于 V1–V5，立即 `location.replace('/etf/<theme>')`（无保存主题时即 `/etf/cyberhud`）；右上角 `.theme-select` 选中 V1–V5 时直接跳转对应主题页；选「默认」留在/回到旧页（`/etf?theme=default`）。`theme-sync.js` 只在主题页路径写 localStorage，非主题页不得写入 `default` 覆盖用户选择。

## V5 漏斗 / 每日复盘 / 图表（theme-ux-round2）

- V5 Zone 2 必须使用动态 `#funnelBox`（手写 SVG 四层漏斗 + `#funnelTop/#funnelBot`），展示当前选中标的实时溢价与 1 年分位、5 日杀溢价概率/样本、2.5pp 压力位/收敛目标、扣费切换净优势；`renderAll` 与 `selectEtf` 必须联动刷新，禁止恢复静态装饰文案。
- 每日复盘唯一数据源为 `/api/etf.review`：5 个主题页公共 `site-forecast.js` 渲染 KPI + 三标的卡片（旧默认页由 `etf.js` 渲染 `#etfReviewBox`）；`site-forecast.js` 拉取后必须写 `window.__etfApiData` 并派发 `etf-api-data` 事件；V5 `#nodeReview`（及隐藏区 `#fcReviewBox/#reviewTbody`）监听事件显示 `cnDate`、开盘/实时方向/区间命中与 MAE；V1–V4 交付包旧「昨日复盘 (12-16)」Tab 与 `#forecastReviewWrap` 由 `theme-chrome.js` 隐藏。
- 研究/回测/对比图表一律手写 SVG 分组柱状图 + 原生 `<title>`：旧页条件统计每维度 1/5/20 日 Δ 中位、回测方向/区间命中率与 MAE、杀溢价信号后 5 日均价/下跌占比、替代 ETF 溢价/成交额；V5 `renderFactors()` 因子表上方同口径柱状图；`common-modules.js renderRollingStatsHtml()` 增加急降后 5 日均涨/下跌占比柱状图。缺失值不补 0，保留原有表格、ID 与文案。
- 资金流：腾讯日 K 统一走 `newfqkline/get`，`lib/tencent-kline.js` 解析第 8/9 列换手率与成交额并派生 `sharesYi/amtYi`；`lib/etf-pack-feed.js` 只读导出 `flow_history`，`live-adapter.js` 映射 `flowHistory/flowSummary`；旧页 `activeSrCode` 默认 `513100` 使资金流柱状图首屏可见；V5 flow 页签用真实 `netAmtYi` 多线折线图，空数据才显示空态；不得用示例数据填充。
- V5 星轨矩阵（`#constellation`）：桌面/平板保持 `1fr 144px 1fr` 三列与卡片内联 `grid-column/grid-row` 定位；`@media (max-width:640px)` 必须用 `!important` 重置 `.constellation > .node-card` 与 `.hub-core` 为 `grid-column:1; grid-row:auto`（内联样式优先级高于类选择器，不加 `!important` 会产生隐式第 3 列并让圆环叠住 01 卡），圆环 `order:-1` 置顶缩至约 124px，卡片 `min-width:0` 单列满宽，圆环与卡片零重叠、页面无横向溢出。
- 布局：`public/styles.css` `.charts-grid` 桌面必须为等宽两列（`repeat(2, minmax(0, 1fr))`），移动端单列。

## 验收要点

- 5 个主题页 × 桌面 1440×900 + 手机 390×844：console error 0、失败请求 0、`documentElement.scrollWidth === clientWidth`。
- 5 个主题页均显示公共顶栏（11 Tab + 右上角主题下拉 + 刷新）与公共页脚，无交付包重复头部/浮条残留。
- 页面展示的核心数值（现价、涨跌幅、实时溢价、官方溢价、VIX、QQQ、M5 档位）与 `/api/etf` / `state-cache.json` 一致；预判矩阵/折线图/复盘条与 `/api/etf` 一致，5 主题悬停 tooltip 均可用。
- 旧页 + 5 主题页均显示全市场对比模块 14 行（13 只 ETF + 1 只场内基金 161130 置灰标注「场内基金」，不含 513290）、走势图 13 条折线且不含 161130、5 张汇总卡（不含场内基金）与排序交互，数值（含日内/周内/月内/今年涨幅与基准日 title）与 `/api/etf.nasdaqEtfs` 逐项一致；12 列表头与快捷按钮升降序切换后顺序与 API 数据同规则排序一致；公共刷新与旧页刷新后数据保留，浅色/深色主题对比度审计（含量化排序表头/按钮与周期涨跌文字）≥ 4.5；顶部走势图 11 个指标 Tab 切换、13 条折线、折线末端 13 个 `名称 (代码) 数值` 标签无重叠/不出界、图例直出最新值并按降序（隐藏 13→12 条）、悬停日期 + 逐日 tooltip（含代码）与竖线均验证通过，实时溢价 Tab 按快照溢价锚定收盘价估算绘制 13 条折线（末点与 API `premiumPct` 一致）、IOPV 显示无历史说明 + 静态图例，排序后指标/显隐状态保持，桌面/手机无横向溢出；多选筛选器 `#etpChartPicker` 存在且默认摘要 `选择显示标的：已选 3/13`、仅核心 3 个复选框勾选（checked=core 数，非核心默认隐藏），取消勾选后仅所选标的渲染 `.ui-chart-line` 与末端标签，点击「仅核心」/「全选」摘要与折线数同步变化；历史序列 250 个交易日，走势图复用共享 `.ui-chart-svg` + `.ui-brush` 时间轴滑块，`#etpChartRange` 4 个 `.liq-range` 按钮默认高亮「全部」且副标题显示 `显示 250/250 个交易日`；纵轴缩放 `[data-ui-zoom]` ≥3 个、`.ui-zoom-val` 匹配 `×N`：点 `+` 后倍率 `×1→×1.5`、viewBox 与渲染高度增高、绘图区高度比约 1.5、全部 `.ui-chart-line` 路径 y 仍在绘图区内且日期区间/`250/250` 不变，切指标后倍率保持，点「重置」恢复 `×1` 与基准高度；点 `3M` 后副标题与时间轴显示近 3 个月（约 60 个交易日）、点「全部」恢复 `250/250`；拖动 `.ui-brush` 手柄后副标题可见交易日数与滑块起止同步变化；IOPV 图表仅显示无历史说明与静态图例；追赶交叉预测区 `#etpProject` 可见、预测图复用 `.ui-chart-svg` 且 `.ui-chart-line` ≥2（默认核心 3 条 + 当前配对 2 条 OU 虚线）、趋势芯片数量等于预测图已选核心数（默认 3）、两两预测卡含「当前差距/追平估算/未来 20 日再相遇概率/相遇后趋势」与最新点位事件行（不得出现「最近信号」）、存在 `.etp-proj-marker` 标记（类型含 `bottom|top|cross|signal`）且每个标记有日期虚线 `.etp-proj-marker-line`（数量 ≥ 标记数）、非 cross 标记均有 `.etp-proj-marker-span` A-B 价差连线且标记位于 `.etp-proj-hit` 之后、`#etpProjFocus` 下拉只含具体配对（禁止「全部配对」）且默认选中首个配对（仅显示该对触底/触顶 ≤12、相遇 ≤4、最新点位 1 与预计相遇 ≤1，副标题含「标记聚焦单对」）、预测图横轴缩放按钮/滚轮/重置后刻度与折线路径变化且重置恢复、口径说明含触底/触顶/不构成投资建议且区域无横向溢出；主图 `#etpChartPicker` 与预测图 `#etpProjPicker` 各自摘要 `选择显示标的：已选 N/M` 且默认仅核心勾选（`已选 3/13`）、各自「仅核心」/「全选」只改自身折线数（主图全选 13 条时预测图仍为 3 核心 + 2 OU 虚线，预测图全选时主图仍保持自身选择），主图少选至 1 只或切 IOPV 时预测图仍按自身筛选显示，预测图自身少于 2 只或切 IOPV 时隐藏；3M 切换与滑块拖动后预测同步重算。
- 主题页内站内链接与模块下拉链接 0 个 404；`/etf?theme=editorial` → `/etf/editorial`、`/etf?theme=default` 回旧页；主题页点任意全站 Tab 后主题在旧页继续生效，旧页右上角切主题再进入 ETF 自动打开对应风格页。
- 浅色三主题下不存在「浅底浅字 / 深底深字」残留：对比度审计脚本输出 0 个真实低对比元素。
- 5 主题页顶栏显示 ticker 滚动行情、页面标题独立一行不挤 logo 行；折线图标签含全角括号涨跌幅且字体为 sans；V1 hero 透明、V3 无衬线/无 antialiased、V4 无纯黑块；桌面/手机均无横向溢出。
