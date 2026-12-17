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

- 5 个主题页的脚本/样式一律走 `/etf-themed/*` 绝对路径；共享脚本（`live-adapter.js` / `charts.js` / `common-modules.js` / `bundled-live-data.js` / `data.js`）尽量保持交付包原样；本站扩展一律以独立文件 `theme-chrome.{css,js}`、`etf-forecast.{css,js}`、`etf-peers.{css,js}` 注入，不改交付包原有渲染逻辑。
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
- 主题页前端缓存（强制）：5 个主题 HTML 必须在 `/etf-themed/data.js` 前引入 `/etf-pack-cache.js`（`window.EtfPackCache`，sessionStorage TTL 5 分钟缓存 feeds 与 `/api/etf`，in-flight 去重）；`live-adapter.js` 启动同步 hydrate feeds 首屏，缓存有效时首次 `loadLiveEtfData('live')` 跳过网络，回源成功写缓存；`etf-forecast.js`/`etf-peers.js` 初始化非强制并共享缓存，同一 `/api/etf` 不重复下载；`theme-chrome.js` ticker 复用同一缓存；刷新按钮/force 必须回源。旧页/首页由 `nav.js` load 后空闲预取 `warmAll()`。
- 性能验收：首页转入主题页时 `/api/etf` 与 `/data/public_*` 请求数 0（走缓存 hydrate）；`#tcRefreshBtn` 后重新请求 `public_*.json` 与 `/api/etf`。

## 实时预判模块（`etf-forecast.css` / `etf-forecast.js`）

- 所有 5 个主题页必须渲染 `#etfForecastModule`（独立 `efc-` 前缀样式，按 `data-pack` 套用五风格配色），数据来自 `/api/etf` 的 `forecast` / `review` / `etfs`；交付包原有不完整预判区（V1/V5 `#sec-forecast`）隐藏。
- 内容必须包含三块：
  1. 今日预判矩阵（`.efc-table`）：开盘预判 / 收盘预判 / 实时预判三行 × 三只 ETF，区间与依据同 `/api/etf`；
  2. 10:00→15:00 实时预判历史折线图（09:00 无盘中数据已剔除，服务端 `LIVE_HOURLY_HOURS` 与前端均不含 `09`）（`.efc-chart-svg`，`details.efc-history` 默认展开）：三只 ETF 各色实线预测价、最后一段虚线实际收盘价（菱形 `.efc-chart-close-dot` + 标签）、缺失小时不补点、误差正橙负蓝、悬停 rAF 合并十字线与 `.efc-tip`；SVG 的 `viewBox` 宽度必须等于容器实际可用宽度（不得设 1400 等上限），桌面高度固定约 310px、手机约 230px，严禁宽屏下高度被等比放大（旧页 `etf.js` 同口径）；
  3. 每日复盘条（`.efc-review` + `.efc-chip` / `.efc-chip-live`）。
- 60s 轮询 + 页面可见时才请求；`refreshEtfForecast(force)` 按数据签名跳过无变化重绘；新增渲染值一律 `esc()` 转义。
- 悬停/触摸交互必须自包含（缓存 `getBoundingClientRect`、`requestAnimationFrame` 合并、resize 更新缓存），不依赖交付包脚本。
- 折线图标签（强制）：点位标签与收盘标签在价格后紧跟全角括号涨跌百分比 `<tspan class="efc-chart-pct up|down|flat">（±x.xx%）</tspan>`（收盘标签后仍带 ETF 简称）；涨跌沿用 A 股习惯涨红跌绿（`--efc-up/--efc-down`）；SVG `<text>` 显式声明 sans 字体栈（Inter/PingFang SC/Microsoft YaHei/sans-serif），右侧留白 `mR` 需容纳加长标签且收盘标签间距 ≥ 12 防重叠。旧页 `etf.js`/`etf.css` 同口径（类前缀 `etf-chart-*`，默认暗色涨跌 `#f87171/#34d399`）。

## 主题视觉约束（V1/V3/V4）

- V1 `v1-editorial.html`：`.hero` 必须透明背景（不得用深色渐变大块），文字用页面深色变量；`.hero-pill` 用浅色表面 `var(--bg-section)` + `var(--border)`，`.hp-val` 涨跌/警告用深色可读值（涨 `#cf1322`、跌 `#147a50`、警告 `#8a5300`）。
- V1 桌面端首屏利用率（≥961px）：`.hero` 拉满宽度时 `.hero-inner` 必须用两列 grid（左 kicker/标题/副标题，右 `.hero-badges` 两列铺满、奇数末项跨两列、垂直居中），避免右侧约 700px 空白；上下 padding 约 20/18px；≤960px 退回单列堆叠。
- V3 `v3-briefing.html`：`--font-serif` 必须指向清晰 sans 栈（`Microsoft YaHei`/`PingFang SC` 优先，不得用 Songti/Noto Serif/Georgia 衬线），body 不得 `-webkit-font-smoothing: antialiased`；`etf-forecast.css` V3 `.efc-title` 同步 sans。
- V4 `v4-tqqq.html`：`.execution-strip` 与 `.broker-panel` 用浅色半透明表面 `rgba(17,21,16,0.05)` + `var(--line)` 边框，文字/涨跌色用 `var(--ink)/var(--muted)/var(--red)/var(--green)`，禁止大面积纯黑硬编码块与深色主题浅字色（含 JS 内联 `style` 颜色）。
- 浅色三主题（editorial/briefing/tqqq）：`.error-banner/.err-banner/#etfQualityBanner` 警告横幅在 `themes.css` 浅色段统一深琥珀色（实测对比度 ≥ 4.5，`!important` 压过样式层）；`etf.html` 的 `#etfQualityBanner` 不得带内联黄色。

## 全市场对比模块（`etf-peers.css` / `etf-peers.js`）

- 旧页 `/etf` 与 5 个主题页都必须引入 `/etf-peers.css` 与 `/etf-peers.js`，并渲染唯一 `#etfPeersModule`（类名 `etp-` 隔离，不改交付包 DOM）；旧页在预判卡下方显式放置节点，主题页由脚本自动插到 `#etfForecastModule` 之后。
- 场内基金（LOF，`items[].lof === true`，如 161130 纳斯达克100LOF）必须纳入对比表并标注「场内基金」标签、整行置灰（涨跌/溢价/价格均改 `--etp-muted` 色，不显示红绿涨跌色），但**不得进入走势图**（折线、图例、末端标签、静态图例均排除）；ETF 汇总统计（合计份额/成交额/平均与最高溢价）只统计 `!lof` 的 ETF，`summary` 输出 `etfCount`/`lofCount`，「纳入标的」卡文案注明场内基金只数。口径注释须说明 161130 是 159696 纳指ETF易方达的联接 LOF（置灰不进走势图），而 159696 本身为深交所上市的场内 ETF（QDII），与其余 ETF 一起正常参与对比表与走势图，不得误标为场内基金或剔除。
- 核心监控行突出（强制）：`items[].core === true` 的 3 只（513100 / 513300 / 159509）在对比表 `tr` 加 `etp-row-core`，整行背景取主题变量 `--etp-core-row-bg`、悬停取 `--etp-core-row-hover`，首列加 3px 左侧 `--etp-core-row-edge` 强调条，名称/价格字重 800；文字颜色不得另设浅色，仍用 `--etp-text` / `--etp-up` / `--etp-down` / `--etp-muted` 原 token，所有浅色与深色主题下核心行文字对比度 ≥ 4.5；图例核心芯片加 `core` 类复用同一组背景/边框变量。
- 数据只读 `/api/etf` 的 `nasdaqEtfs`（不得前端直连东财/腾讯）；展示 5 个汇总卡 + 全部标的对比表（代码/名称/市场/跟踪指数标签、最新价、日内涨幅、周内涨幅、月内涨幅、今年涨幅、IOPV、实时溢价、份额、成交量、成交额、换手率）；周期涨幅取 `nasdaqEtfs.items[].chg1wPct/chg1mPct/chgYtdPct`（null 显示 `—`），单元格 `title` 展示 `periodBase` 基准日。
- 顶部走势图（强制）：模块标题下方、汇总卡上方渲染「近 60 个交易日走势对比」卡，数据取 `nasdaqEtfs.hist`；指标 Tab 与对比表 11 个数值表头一一对应「最新价 / 日内涨幅 / 周内涨幅 / 月内涨幅 / 今年涨幅 / IOPV / 实时溢价 / 份额(亿份) / 成交量(万手) / 成交额(亿元) / 换手率」，默认「最新价」；历史序列取 `hist.byCode[code]` 的 `c/chg/wk/mo/ytd/sh/vol/amt/tr`（涨跌类按自然周期基准收盘口径，与表格一致）；每只 ETF 一条手写 SVG 折线，核心 3 只固定色（513100 红 / 513300 紫 / 159509 琥珀），其余按代码稳定分配调色板；核心 3 只（`items[].core === true`）折线必须加粗虚线（`stroke-width: 3`、`stroke-dasharray: 7 4`），其余非核心标的折线必须为实线（`stroke-width: 1.6`、无虚线），并在图区副标题与口径注释注明；图例芯片必须直出当前指标最新值并按最新值降序排列（隐藏项置灰保留位置），图例与折线末端标签统一为 `名称 (代码) 最新值`（名称 = 基金名称去掉 `ETF`，如 `纳指科技景顺 (159509) 2.631`；用户所说「数字」指 6 位 ETF 代码且数值同时保留），每条折线右端必须直接标注该文本，右侧留白按最长标签估算自适应（手机端字号 8.5px，宽度取容器内容宽），标签按 y 排序做防重叠推开（间距 `字号 + 8`）并用引导线连回末点，隐藏标的时标签同步消失；走势图高度桌面上 440px / 手机 330px 以保证 13 条折线及末端标签间隔可读；悬停 tooltip 每行同样显示 `名称 (代码)` 与数值，IOPV/实时溢价无历史时的静态图例也用同一文本格式；点击图例显隐、悬停高亮单线，图表悬停显示日期竖线与逐日数值 tooltip；价格/份额/成交量/成交额/换手率等非涨跌类指标 y 轴下界不得为负；IOPV 无历史序列，选中时图区显示说明与按最新值降序的静态图例（不绘伪历史折线）；实时溢价以最新快照溢价为锚点、按近 60 日每日收盘价等比估算并绘制折线（`prem_d = ((c_d / c_anchor) × (1 + premiumPct/100) − 1) × 100`，锚点 `c_anchor` 取序列中最后一个有收盘价的交易日——今天没有收盘自动落到昨天，末点等于快照实时溢价；图区副标题须注明估算口径）；无 `hist` 时显示降级提示，不得阻断表格；hover 必须 `requestAnimationFrame` 合并、`getBoundingClientRect` 缓存并在滚动/重绘后失效。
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
- 每日复盘唯一数据源为 `/api/etf.review`：5 个主题页公共 `etf-forecast.js` 渲染 KPI + 三标的卡片；`etf-forecast.js` 拉取后必须写 `window.__etfApiData` 并派发 `etf-api-data` 事件；V5 `#nodeReview`（及隐藏区 `#fcReviewBox/#reviewTbody`）监听事件显示 `cnDate`、开盘/实时方向/区间命中与 MAE；V1–V4 交付包旧「昨日复盘 (12-16)」Tab 与 `#forecastReviewWrap` 由 `theme-chrome.js` 隐藏。
- 研究/回测/对比图表一律手写 SVG 分组柱状图 + 原生 `<title>`：旧页条件统计每维度 1/5/20 日 Δ 中位、回测方向/区间命中率与 MAE、杀溢价信号后 5 日均价/下跌占比、替代 ETF 溢价/成交额；V5 `renderFactors()` 因子表上方同口径柱状图；`common-modules.js renderRollingStatsHtml()` 增加急降后 5 日均涨/下跌占比柱状图。缺失值不补 0，保留原有表格、ID 与文案。
- 资金流：腾讯日 K 统一走 `newfqkline/get`，`lib/tencent-kline.js` 解析第 8/9 列换手率与成交额并派生 `sharesYi/amtYi`；`lib/etf-pack-feed.js` 只读导出 `flow_history`，`live-adapter.js` 映射 `flowHistory/flowSummary`；旧页 `activeSrCode` 默认 `513100` 使资金流柱状图首屏可见；V5 flow 页签用真实 `netAmtYi` 多线折线图，空数据才显示空态；不得用示例数据填充。
- V5 星轨矩阵（`#constellation`）：桌面/平板保持 `1fr 144px 1fr` 三列与卡片内联 `grid-column/grid-row` 定位；`@media (max-width:640px)` 必须用 `!important` 重置 `.constellation > .node-card` 与 `.hub-core` 为 `grid-column:1; grid-row:auto`（内联样式优先级高于类选择器，不加 `!important` 会产生隐式第 3 列并让圆环叠住 01 卡），圆环 `order:-1` 置顶缩至约 124px，卡片 `min-width:0` 单列满宽，圆环与卡片零重叠、页面无横向溢出。
- 布局：`public/styles.css` `.charts-grid` 桌面必须为等宽两列（`repeat(2, minmax(0, 1fr))`），移动端单列。

## 验收要点

- 5 个主题页 × 桌面 1440×900 + 手机 390×844：console error 0、失败请求 0、`documentElement.scrollWidth === clientWidth`。
- 5 个主题页均显示公共顶栏（11 Tab + 右上角主题下拉 + 刷新）与公共页脚，无交付包重复头部/浮条残留。
- 页面展示的核心数值（现价、涨跌幅、实时溢价、官方溢价、VIX、QQQ、M5 档位）与 `/api/etf` / `state-cache.json` 一致；预判矩阵/折线图/复盘条与 `/api/etf` 一致，5 主题悬停 tooltip 均可用。
- 旧页 + 5 主题页均显示全市场对比模块 14 行（13 只 ETF + 1 只场内基金 161130 置灰标注「场内基金」，不含 513290）、走势图 13 条折线且不含 161130、5 张汇总卡（不含场内基金）与排序交互，数值（含日内/周内/月内/今年涨幅与基准日 title）与 `/api/etf.nasdaqEtfs` 逐项一致；12 列表头与快捷按钮升降序切换后顺序与 API 数据同规则排序一致；公共刷新与旧页刷新后数据保留，浅色/深色主题对比度审计（含量化排序表头/按钮与周期涨跌文字）≥ 4.5；顶部走势图 11 个指标 Tab 切换、13 条折线、折线末端 13 个 `名称 (代码) 数值` 标签无重叠/不出界、图例直出最新值并按降序（隐藏 13→12 条）、悬停日期 + 逐日 tooltip（含代码）与竖线均验证通过，实时溢价 Tab 按快照溢价锚定收盘价估算绘制 13 条折线（末点与 API `premiumPct` 一致）、IOPV 显示无历史说明 + 静态图例，排序后指标/显隐状态保持，桌面/手机无横向溢出。
- 主题页内站内链接与模块下拉链接 0 个 404；`/etf?theme=editorial` → `/etf/editorial`、`/etf?theme=default` 回旧页；主题页点任意全站 Tab 后主题在旧页继续生效，旧页右上角切主题再进入 ETF 自动打开对应风格页。
- 浅色三主题下不存在「浅底浅字 / 深底深字」残留：对比度审计脚本输出 0 个真实低对比元素。
- 5 主题页顶栏显示 ticker 滚动行情、页面标题独立一行不挤 logo 行；折线图标签含全角括号涨跌幅且字体为 sans；V1 hero 透明、V3 无衬线/无 antialiased、V4 无纯黑块；桌面/手机均无横向溢出。
