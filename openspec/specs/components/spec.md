# 组件规范（Component Spec）

> 原则：**一个组件只有一个事实来源**。新增/修改前先在本文件登记，禁止复制粘贴常量、渲染逻辑或样式到另一处。

## 1. 共享组件清单

| 组件 | 文件 | 作用域 | 关键契约 |
|---|---|---|---|
| 全站配置 | `public/site-config.js` | 全部页面 | `window.SITE_CONFIG`：`APP_VERSION`、`THEME_KEY`、`DEFAULT_THEME`、`THEMES`、`PACK_THEME_PATHS`、`TABS`、`PACKS`、`RAILS`（旧页页内锚点，键为 Tab href）。版本号/Tab/主题/页内锚点配置只改这里。 |
| 全站页脚组件 | `public/site-footer.js` + `public/site-footer.css` | 全部 16 页 | `window.SiteFooter.mount()`：唯一页脚实现，旧页与主题页均生成 `footer#tcFooter.site-foot > .site-foot-inner > .ver-pill#appVer`（页脚只保留版本号，不附加风格/数据说明等话术）；版本号唯一来源 `SITE_CONFIG.APP_VERSION`，页脚免责声明唯一来源 `SITE_CONFIG.FOOTER_DISCLAIMER`，组件按 `版本号（免责声明）` 拼接（禁止把免责声明写进 `APP_VERSION` 或组件常量）；页脚样式为纯文本一句话：无背景色、无边框、无胶囊底色，字体灰色（旧页 `var(--muted)` / 主题页 `var(--tc-muted)`），≤720px 自动换行。禁止再维护 `.tc-footer/.tc-ver/.ver-pill` 第二套或按主题覆盖页脚底色/边框。 |
| 全站顶部组件 | `public/site-header.js` + `public/site-header.css` | 全部 16 页 | `window.SiteHeader.topbarHtml(opts)` + `formatAsof(value)`：唯一顶部栏 DOM 模板（品牌行 + `.top-actions`，控件顺序固定 LIVE/asof/QQQ 开关/设置/刷新/主题下拉，按 opts 能力开关；全部 16 页完整操作栏，主题页用 `tc*` 独立 id 避免重复），旧页 `nav.js` 与主题页 `theme-chrome.js` 必须复用，禁止各自拼接模板；`titleSub` 为空时不输出空 `<span>` 与多余空格。样式唯一来源 `public/site-header.css`：`header.topbar.site-header` + `div.ticker.site-header`，按 `html[data-theme="editorial\|terminal\|briefing\|tqqq\|cyberhud"]` 提供五主题品牌/导航/控件样式；旧页与主题页必须渲染同一套 class/DOM，禁止再维护第二套 `.tc-topbar/.tc-brand/.tc-nav` 样式。 |
| 全站设置面板 | `public/site-settings.js` + `public/site-settings.css` | 全部 16 页 | `window.SiteSettings.mount(cfgBtn)` + `runAfterConfigLoad({ refreshId, cfgId })`：旧页与主题页共用同一 `#cfgModal` 设置面板与 API Key/运行配置交互，禁止在页面脚本复制弹窗实现；全部 16 页按 `site-header.{css,js}` 之后加载。 |
| 策略置顶条 | `public/pin-banner.js` + `public/pin-banner.css` | 旧页（`nav.js`）与五风格主题页（`theme-chrome.js`） | `window.SitePinBanner.mount(el, { variant: 'legacy'\|'theme' })`；内部 DOM `.pin-tag` + `.pin-text`（含 `.pin-num`、`.pin-tier`、`.pin-pct.pos/.neg` 绿涨红跌）；数据固定 `/api/state`；跑马灯类 `.pin-marquee-host`/`.pin-track`/`.pin-copy`。 |
| 旧页公共壳层 | `public/nav.js` + `public/ui-kit.js` + `public/components.css` + `site-header.css` | 旧页 11 个 HTML | `header.topbar.site-header`、`nav.top-nav.ticker-nav`、`#globalPinBanner`、`footer.site-foot`；只负责容器与视觉，不重复置顶条/配置逻辑。 |
| 主题页公共壳层 | `public/etf-themed/theme-chrome.js` + `theme-chrome.css` + `site-header.css` | 5 个主题 HTML | `#tcTopbar.tc-shell-head` 内渲染与旧页同构的 `header.topbar.site-header` + `div.ticker.site-header`（独立第二行导航 + `#tcTicker`），随后 `nav.tc-subnav` 页内锚点、`section#globalPinBanner.tc-pin`、`footer#tcFooter`；`theme-chrome.js` 设置 `documentElement.dataset.theme = pack.theme` 复用旧页五主题变量；品牌文案读 `SITE_CONFIG.TABS` 的 `/etf` 项；交付包自带旧 header/topbar 用 `.topbar:not(.site-header)` 隐藏。 |
| 页内导航栏 | `public/page-rail.js` + `public/page-rail.css` | 旧页 11 个（`nav.js` 读 `SITE_CONFIG.RAILS`，含 `/etf?theme=default`）与五风格主题页（`theme-chrome.js` 读 `PACKS[pack].subs`） | `window.SitePageRail.mount(items, opts)`：宽屏（≥1180px）左侧悬浮竖向纯图标栏 `#pageRail`（主题化半透明毛玻璃圆角框 `--rail-bg/--rail-border/--rail-fg/--rail-active-*`，宽 56px、`left: 14px` 垂直居中，38×38 图标按钮，仅 `title`/`aria-label` 提供文字提示，不显示可见标签），点击/滚动高亮；窄屏隐藏侧栏，主题页沿用顶部 `.tc-subnav` 横向换行锚点，旧页由组件生成 `.page-rail-mobile` 文字胶囊条；`html.has-page-rail` 给五主题主容器与旧页 `.wrap` 预留左侧安全区。 |
| ETF 实时预判 | `public/site-forecast.js` + `site-forecast.css` | 旧默认页（`#etfForecastMain`）与 5 主题页（`#etfForecastModule`） | 全站唯一预判实现，暴露 `window.SiteForecast = { render, mountTheme }`；数据 `/api/etf`；三行预判（场景/带日期依据/方向/三只 ETF）+ 10:00–15:00 历史折线（`details.sfc-history[open]` 始终渲染，9 点前服务端回退上一交易日）+ 主题页统一每日复盘；主题差异只走 `--sfc-*` 变量；旧实现 `etf-themed/etf-forecast.*` 已删除。 |
| ETF 全市场对比 | `public/etf-peers.js` + `.css` | 旧页与 5 主题页 | 唯一 `#etfPeersModule`；数据 `/api/etf.nasdaqEtfs`；走势图 + 汇总 + 可排序对比表；LOF 置灰不进走势图。 |
| 主题页数据缓存 | `public/etf-pack-cache.js` | 5 主题页 + 旧页预热 | `window.EtfPackCache.fetchApi/peekApi/onApi/warmAll`；sessionStorage 5 分钟、in-flight 去重；强制刷新必须绕过缓存。 |
| 通用 UI 工具 | `public/ui-kit.js` | 旧页与主题页（可选） | `UIKit.$ / esc / fmtNum / pctStr / toneCls` 等；跑马灯实现已迁到 `SitePinBanner.mountMarquee`，`UIKit.mountPinMarquee` 仅保留兼容委托。 | `renderDetailChart(container, item, opts)` 支持 `opts.maLines = [{key,label,color,strokeColor?,width?,opacity?,tipColor?}]` 自定义均线（图例/路径/tooltip 统一按 `maDefs` 渲染，未传时保持默认 MA20/MA60）；Mag7 展开图使用 `m5/m20/m200` 均线。

## 2. 加载顺序（强制）

旧页（`public/*.html`）：
```html
<link rel="stylesheet" href="/components.css">
<link rel="stylesheet" href="/pin-banner.css">
<link rel="stylesheet" href="/page-rail.css">
<link rel="stylesheet" href="/themes.css">
<link rel="stylesheet" href="/site-header.css">
<link rel="stylesheet" href="/site-settings.css">
<link rel="stylesheet" href="/site-footer.css">
...
<script src="/ui-kit.js"></script>
<script src="/site-config.js"></script>
<script src="/site-header.js"></script>
<script src="/site-settings.js"></script>
<script src="/site-footer.js"></script>
<script src="/page-rail.js"></script>
<script src="/pin-banner.js"></script>
<script src="/nav.js"></script>
```

五风格主题页（`public/etf-themed/*.html`）：
```html
<link rel="stylesheet" href="/etf-themed/pack-overrides.css">
<link rel="stylesheet" href="/etf-themed/theme-chrome.css">
<link rel="stylesheet" href="/site-header.css">
<link rel="stylesheet" href="/site-settings.css">
<link rel="stylesheet" href="/site-footer.css">
<link rel="stylesheet" href="/pin-banner.css">
<link rel="stylesheet" href="/page-rail.css">
<link rel="stylesheet" href="/site-forecast.css">
...
<script src="/etf-pack-cache.js"></script>
<script src="/site-config.js"></script>
<script src="/site-header.js"></script>
<script src="/site-settings.js"></script>
<script src="/site-footer.js"></script>
<script src="/pin-banner.js"></script>
<script src="/page-rail.js"></script>
<script src="/etf-themed/theme-chrome.js"></script>
<script src="/site-forecast.js"></script>
<script src="/etf-peers.js"></script>
```

旧页 `public/etf.html` 额外在 `etf.css` 后加载 `/site-forecast.css`，在 `/etf.js` 前加载 `/site-forecast.js`。

- `site-header.css` 与 `site-footer.css` 全部 16 页必载：旧页放在 `themes.css` 之后，主题页放在 `theme-chrome.css` 之后，保证五主题样式最后生效；`site-footer.js` 必须在 `site-config.js` 之后、`nav.js` / `theme-chrome.js` 之前加载；
- `site-config.js` 必须先于 `site-header.js` 加载，`site-header.js` 必须先于 `nav.js` / `theme-chrome.js` 加载（顶部栏 DOM 统一由 `SiteHeader.topbarHtml` 生成）；`pin-banner.js` / `page-rail.js` 必须先于 `nav.js` / `theme-chrome.js` 执行；旧页 `page-rail.css` 在 `pin-banner.css` 之后加载，主题页在 `theme-chrome.css` 之后加载以覆盖主容器左侧安全区。
- 新增公共脚本/样式必须同步更新全部相关 HTML（11 旧页 + 5 主题页），不得只改单页。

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
- 全站单一配置源：旧页锚点登记在 `SITE_CONFIG.RAILS[tabHref]`（键覆盖 `/etf`、`/`、`/m5`、`/leading`、`/institutional`、`/liquidity`、`/cta`、`/commodities`、`/fed`、`/buybacks`、`/lihuo`），由 `nav.js` 统一挂载，页面不得自行判断/收集锚点；每个 `href` 必须指向页面内现有区块的稳定 id；主题页锚点来自 `PACKS[pack].subs`。`/etf` 旧页（默认主题）与 `/etf/<theme>` 都必须有页内导航。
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
- 唯一实现：`public/site-forecast.js` + `public/site-forecast.css`；旧页 `etf.js` 调 `SiteForecast.render($('etfForecastMain'), { forecast, etfs })`，主题页 `data-pack` 存在时自动 `mountTheme()` 在 `main` 首位插入 `<section id="etfForecastModule" class="sfc-module sfc-root">`；两者共用 `.sfc-` DOM 与样式，禁止恢复 `efc-` 或页面自写预判渲染/历史图表。
- 结构沿用旧默认页：预判行 = 场景 / 带日期依据（`.sfc-basis`）/ 方向档位 / 三只 ETF 数值；桌面 6 列，`≤880px` 隐藏表头降为两行分组列表（`.sfc-val[data-fund]::before` 显示基金简称）；不设 `min-width`、不使用 `overflow-x:auto`，任何视口无横向滚动条。
- 历史区 `.sfc-history` 始终输出 `<details open>`，有数据时手写 SVG 折线（预测实线 + 最后一段虚线收盘 + 菱形收盘点 + 误差正橙负蓝，x 轴两行日期 + 时点/收盘，tooltip/图例/圆点 title 含完整日期），无数据时显示空态提示不隐藏；`viewBox` 宽度随容器 `clientWidth` 重建（`W=Math.max(280, round(containerW-28))`，紧凑态 `<560` 高 236、桌面高 320）。
- 配色只通过 `.sfc-root` 的 `--sfc-*` token 按旧页 `html[data-theme]` 与主题页 `html[data-pack="v1".."v5"]` 覆盖（V1 中性边框引用 `var(--v1-border, #8b92a0)`）；JS 不写死主题色。
- 60s 可见轮询 + `window.refreshEtfForecast(force)`；数据签名跳过无变化重绘；输出经 `esc()` 转义。
- 回归守门见 `scripts/verify-ui.js`：`.sfc-history[open]` 可见、summary 与 `.sfc-basis` 含 `YYYY-MM-DD`、预判模块/历史/图表无横向溢出、主题页 `#etfForecastModule` 位于主内容首位。

### 页脚 `SiteFooter`
- 唯一实现：`public/site-footer.js` + `public/site-footer.css`，全部 16 页加载；旧页由 `nav.js` 与主题页由 `theme-chrome.js` 统一调用 `window.SiteFooter.mount()`；DOM 统一为 `footer#tcFooter.site-foot > .site-foot-inner > .ver-pill#appVer`，禁止添加 `.site-foot-note` 或其它页脚文案。
- 版本号统一 `SITE_CONFIG.APP_VERSION`，禁止在页面/壳层重复写版本号或维护 `.tc-footer/.tc-ver` 第二套样式；≤720px `.ver-pill` 允许换行（`max-width:100%; white-space:normal; line-height:1.45; overflow-wrap:anywhere`），320px 起无横向溢出。
- 配色：统一由 `site-footer.css` 单源控制——透明背景、零边框、灰色文字（旧页 `var(--muted)`、主题页 `var(--tc-muted)`），禁止任何主题在 `themes.css` 等文件再给页脚/版本号加背景色、边框或彩色胶囊；交付包自带 `.site-footer` 继续隐藏。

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
