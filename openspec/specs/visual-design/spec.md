# 视觉规范（Visual Design Spec）

> 所有页面的视觉改动先读本文件；与 `ui-layout/spec.md`（区块顺序/口径）和 `etf-themed/spec.md`（五风格主题页）冲突时，以更具体的那份为准并先改规范再改代码。

## 1. 配色

- **全宽铺满（强制）**：全站 18 页主容器 `.wrap` 与共享顶部栏 `.topbar.site-header` / `.ticker.site-header` 不得设置 `max-width: 1440px` 等居中上限，统一 `max-width:none; width:100%`（保留左右内边距），宽屏下内容与顶部栏均铺满视口且左右对齐。

- **涨跌色遵循 A 股习惯（强制）**：涨红 `#f87171`、跌绿 `#34d399`（默认暗色）。浅色主题使用各自深色可读变体（V1 `#cf1322`/`#147a50`、V3 `#b4232b`/`#1d6f42`、V4 `#c2333e`/`#087a52`），但语义永远是「涨 = 红、跌 = 绿」。
- **五套主题 token 必须走 CSS 变量**：
  - 默认暗色 + 旧页主题层：`public/themes.css` 的 `html[data-theme]`；
  - 五风格主题页：`public/etf-themed/theme-chrome.css` 的 `html[data-pack="v1".."v5"]` 的 `--tc-*`；
  - 语义别名层（全站 18 页）：`public/styles/tokens.css` 的 `--c-up/--c-down/--c-bg/--c-surface/--c-text/--c-muted/--c-border/--c-accent/--c-warn/--c-danger/--c-ok`（只引用既有主题变量，不重复定义色值）与间距 `--s-1..6`、圆角 `--r-sm/md/lg`、字体 `--font-sans/--font-mono`；级联层顺序在 `public/styles/layers.css`；组件只允许引用 `tokens.css` 已定义的 `--c-*` 语义 token（未定义变量如 `--c-text-muted`/`--c-surface-alt` 禁止使用；SVG 属性 `stroke`/`fill` 写 `var(--c-*)` 无回退时会导致 `none` 不可见）；五主题页 `html[data-pack]` 的 `--c-*` 由 `tokens.css` 统一桥接 `--tc-*`，不得在组件内另写主题特判；
  - ETF 模块隔离变量：`site-forecast.css`（`--sfc-*`）、`etf-peers.css`（`--etp-*`）。
  - 禁止在组件 JS 中写死主题色（档位色等业务语义色除外，且必须同时保证浅色主题可读）。
- **浮层/弹面板跨主题配色（强制，2026-12-27）**：共享设置面板 `.cfg-modal` 等全站弹层必须通过组件局部变量（设置面板 `--cfg-*`）映射 `tokens.css` 语义 Token，显式声明弹层表面色与文字色，随主题自动切换浅底深字/深底浅字；禁止写死深色面板底色、依赖继承主题 body 文字色、复用全局 `.eyebrow` 等页面主题类，或在 `themes.css`/主题页为设置面板另写覆盖；所有可见文字对比度 ≥ 4.5，桌面 1440×900 与手机 390×844 无横向溢出。
- **对比度门槛**：正文/表头/按钮/涨跌数字与背景对比度 ≥ 4.5（WCAG AA）。浅色三主题（V1/V3/V4）禁止出现深底浅字或浅底浅字残留；警告色在浅色主题统一深琥珀（`#8a5300` 一类），不要用亮黄；V4 例外：所有警告/强调改为黑/白/中性灰（无黄色）。
- **QQQ 三策略信号与状态栏 token（强制，2026-12-25）**：多策略合并三角、标签与引线（`.q3s-sig-count-2/3` / `.q3s-sig-halo` / `.q3s-sig-leader` / `.q3s-sig-label-*`）、状态栏 `.q3s-regime*`、浮层 `.q3s-tip-signals/.q3s-tip-note`、左侧对照卡 `.q3s-plan-left*` 配色只走 `--q3s-*` token；新增 `--q3s-warn-bg/text/border` 覆盖默认暗色（实测 warn 胶囊 `rgb(251,191,36)` on `rgb(26,26,26)` 约 10.4:1）、旧页浅色与 V1–V5（浅色文字 `rgb(138,79,0)` on 白底约 7.1:1），三态语义固定 `bull=up` 红 / `rebound=warn` 琥珀 / `defense=down` 绿；策略筛选淡化统一 `--q3s-faded-opacity: 0.15`，不得在 JS 写死颜色；手机 390px 状态栏自动换行、标签不压盖且无横向溢出。
- 核心监控行/芯片的突出色只能用主题化背景 + 左侧强调条，**不得替换文字原 token 颜色**。
- 旧页与主题页的涨跌色语义不得互相污染；主题页 `--tc-up/--tc-down` 按各风格定义。
- **策略置顶条配色（强制）**：主题页 `.tc-pin .pin-num.accent/.sky/.warn` 必须用 `--tc-pin-*` 主题色着色（不得只留透明灰底），浅色主题用深色可读值；200/250 日线还差/高出百分比输出 `.pin-pct.pos`（绿）/`.pin-pct.neg`（红），即绿涨红跌；所有 chip/百分比在合成半透明背景后对比度 ≥ 4.5（实测 editorial 4.59–5.95、terminal/briefing 4.85–8.23、tqqq 4.80–5.95、cyberhud 4.50–6.60）。
- **V1 研究年鉴分隔线（强制）**：V1 中性边框颜色唯一来源是 `public/site-header.css` 的 `html[data-theme="editorial"] { --v1-border: #8b92a0; }`（全站 18 页都加载）；`themes.css` V1 区块与主题页相关 token（`theme-chrome.css`/`site-forecast.css`/`etf-peers.css`/`v1-editorial.html`）必须引用 `var(--v1-border, #8b92a0)`，禁止再硬编码 `#1a1a1a`/`#4b5563`/`#4758e0` 中性边框；卡片上下 2px/3px 主线、`.card-head`/`th`/`.level-row.head`、`.ticker.site-header` 底线与内部结构（`.metric/.tier-card/.rule/.callout/.alert-row/.path/td/.action-box/.liq-table/.level-row/.progress` 等）统一为 `#8b92a0` 灰线；语义色（`action-box` 左侧红条、`.ui-verdict-summary` 左侧蓝条）保持原色。

## 2. 字体与排版

- 全站 sans 字体栈：`"Inter", -apple-system, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif`。
- V3 投行简报风格也必须用清晰 sans 栈，禁止衬线体与 `-webkit-font-smoothing: antialiased`（发虚）。
- 数字统一 `font-variant-numeric: tabular-nums`。
- SVG `<text>` 必须显式声明字体栈，折线标签统一 sans，不用默认 serif。
- 置顶条/预判条/跑马灯正文 12px；工具条按钮 12px；正文说明 12–13px；不靠把字号压到 10px 以下塞内容。

## 3. 间距、圆角与容器

- 主题页宽度拉满：`public/etf-themed/pack-overrides.css` 统一覆盖交付包限宽，仅 `@media screen` 生效，打印保持原限宽。
- 页面主容器左右留白桌面约 28px、窄屏约 12px；策略置顶条与主题页内容边缘对齐、拉满可用宽度（`width: calc(100% - 56px)`，窄屏 `calc(100% - 24px)`）。
- V1 桌面首屏（≥961px）：`.hero-inner` 两列 grid（左 kicker/标题/副标题，右 `.hero-badges` 两列铺满、奇数末项跨两列、垂直居中），不得留出大片空白；≤960px 退回单列。
- 卡片/表格圆角按主题变量（`--tc-radius`、`--radius`），不混用。
- M5+ 两列模块必须等宽：`.hero`、`.grid-2`、`.charts-grid` 使用 `repeat(2, minmax(0, 1fr))`（子项 `min-width:0`），禁止一列被内容撑宽。
- 禁止空占位/空刻度：服务端与前端都不生成无数据的空槽（如预判历史 09:00 无数据直接剔除）。

## 4. 响应式与溢出

- 必须同时验收两个视口：桌面 **1440×900**、手机 **390×844**。
- `document.documentElement.scrollWidth === document.documentElement.clientWidth`（允许 1px 误差），桌面与手机都不能横向溢出。
- 顶部全站导航（旧页与主题页统一 `.site-header .top-nav`）与窄屏页内锚点（`.tc-subnav`）必须 `flex-wrap: wrap` 换行铺开，不能横向滚动裁掉右侧 Tab。
- 顶部右上角控件（刷新按钮、主题选择框）：所有 18 页/主题必须同一高度且纵向中心对齐（桌面 34px，V2 32px，手机 32px）；刷新按钮文字必须单行 `white-space:nowrap`、宽度随内容自适应，禁止被交付包内联 `40×40` 规则压成竖排两行。
- 全站视图偏好 Aa（强制，2026-12-27）：全部 18 页默认按 80% 页面缩放（`html.site-view-prefs { zoom: var(--site-page-scale, 0.8) }`），右上角统一由共享顶栏提供 `Aa` 按钮（`[data-view-prefs-open]`，位于 AI 哨兵按钮之后）打开右上角浮层 `#siteViewPrefsPanel`，三组三段可选：页面缩放 `小 70% / 中 80% / 大 100%`、字体大小 `小 90% / 中 100% / 大 115%`、模块间隔 `小 0.75× / 中 1× / 大 1.5×`；偏好仅保存在本机 `localStorage['__site_view_prefs_v1']` 并提供「恢复默认」；固定浮层（`.cfg-modal` / `.sn-modal` / `.sg-modal` / `.ai-drawer` / `.view-prefs-modal`）必须使用 `--site-page-scale-inv` 反比缩放保持物理视口尺寸；样式全部 `.vp-*` 前缀与语义 Token，零硬编码 Hex / 零 `!important`；禁止逐页复制 Aa 入口、面板或针对单主题写缩放补丁。
- 顶部操作栏统一（强制）：全部 18 页的 `.top-actions` 由共享 `SiteHeader` 组件生成，整组控件（LIVE 状态 / QQQ 开关 / AI 哨兵 / Aa / 设置 / 刷新 / 主题下拉）在 Logo 与右上角版本角标下方独占一行、统一靠右对齐（`justify-content:flex-end`），禁止单按钮 `margin-left:auto` 或逐页覆盖；手机端各控件统一 32px 高、间距一致、`cfg-btn` 32×32，操作栏控件数量按页面能力由同一模板 opts 决定；手机端 LIVE 无背景/无边框、贴最左并完整显示，更新时间桌面位于右上角角标区、无边框/底色且带 `YYYY-MM-DD HH:MM:SS`，版本徽标贴页面最右上角。
- QQQ 叠加开关配色（强制）：轨道/滑块用 `currentColor`，按钮底色/边框/圆角/阴影必须与同主题最右侧主题选择按钮一致（复用主题规则），禁止为主题逐个写死黄色或其他强调色。
- V4（TQQQ）配色（强制）：严禁黄色/金黄色/酸黄系（`#f2da1d`、`#fff3b8`、`#fffbe6`、`#fff1db`、`#b96508`、`#f5b942` 等），原黄色强调位统一改为黑白（黑底白字或白底黑框/中性灰），语义涨跌红/绿与既有主题色保持；覆盖主题页、旧页 V4、预判/对比模块与共享壳层。
- 顶部组件统一（强制）：旧页与五主题页使用同一套 `public/site-header.css` 与 DOM（`header.topbar.site-header` + `div.ticker.site-header`），品牌区只保留左上角 Logo（禁止渲染 Logo 旁站名/标题/副标题介绍文字），运行时版本徽标位于最右上角并与更新时间组成 `.site-header-corner`，操作栏独占下一行，导航保持独立第二行；V1–V5 的 logo 边框阴影/顶栏底色/分隔线/导航带与激活态/角标配色只由 `site-header.css` 按 `html[data-theme]` 提供，同主题 `/etf?theme=x` 与 `/etf/x` 顶部逐项属性必须 0 diff（V4 为黑框偏移 logo + 中性浅色顶带/导航带 + 黑底白字激活，全主题**禁止黄色**）。窄屏顶栏控件必须可压缩（QQQ 标签文案隐藏、liveText 截断、主题选择框限宽），grid 子项用 `minmax(0,1fr)`/`min-width:0`，装饰性元素必须被容器裁剪，确保 320px 起无横向溢出。
- 全站页内导航宽屏（≥1180px）为左侧悬浮竖向纯图标栏 `#pageRail`（宽 56px、38×38 按钮、圆角 20px、blur(18px)，仅悬停 title/aria-label），覆盖五风格主题页、全部 12 个旧页与组件库页 `/api`（含 `/etf?theme=default`）；窄屏隐藏侧栏，主题页保留顶部 `.tc-subnav`，旧页显示正文顶部 `.page-rail-mobile` 可换行胶囊锚点。侧栏必须与正文保持 ≥12px 间距且不遮挡内容；**配色必须跟随主题**：默认暗色与 V2/V5 用深色毛玻璃 + 亮图标（默认 `rgba(22,32,36,0.66)` + `#f1f5f9` + 薄荷绿 `#46dba2` 激活，4.89:1 / 7.11:1），V1/V3/V4 浅色主题必须用浅色透明框 + 深色图标 + 对应主题强调色激活（对比度 5.61 / 9.03 / 13.02）；V2/V5 分别用蓝/金主题强调色（5.13 / 8.65）。禁止浅色主题配深色栏，禁止浅色低对比图标。
- 宽表格在窄屏用容器内横向滚动或列折叠，页面级不得溢出；折叠摘要的长标题/副标题在 ≤640px 必须允许换行（`white-space: normal; overflow-wrap: anywhere`），禁止 `nowrap` 撑宽布局视口导致触摸坐标偏移。
- 图表尺寸：同页同类图表高度一致；SVG `viewBox` 宽度必须等于容器实际可用宽度（按容器 `clientWidth` 重建，容器尺寸变化由 `SiteChart` 的 `ResizeObserver` 自动重建），禁止固定 1400/460 等固定宽度后靠 CSS 拉伸导致宽屏文字与柱体被等比放大。全站折线/柱状/漏斗统一由 `public/site-chart.{js,css}` 的 `SiteChart` 组件渲染，尺寸只读 `site-chart.css` 的全局 `--chart-*`（主折线 `--chart-main-height: 270px`、柱状/漏斗 `--chart-height: 164px`、tick 10px、label 11px、legend 10.5px；主题差异仅在 `html[data-pack="v1".."v5"]` 覆盖颜色变量，包括浅色主题 `--chart-label-color`），新增/调整图表只改变量。ETF 预判历史折线图由共享 `site-forecast.css`/`site-forecast.js` 渲染，桌面约 320px / 手机约 236px；全市场走势图桌面 440px / 手机约 330px。预判模块禁止横向滚动条：不设 `min-width`、不使用 `overflow-x:auto`，`≤880px` 表头隐藏降为分组列表。
- 盘中预测折线图标签防重叠：0%（昨收）基准虚线与两端最小/最大百分比标签之间至少保留 86px 横向间距（不足时动态扩展 minP/maxP 域），不得出现标签/虚线重叠。
- 图表悬停：读数采用 `SiteChart` 统一自绘即时浮层 `.sc-chart-tip` / `.chart-tooltip`（含标题 + 色点/名称/数值行 + 口径说明），鼠标与触摸均可用、贴容器边缘自动翻转；禁止原生 `<title>` 延迟提示；命中区域不得被文字遮挡（`funnel` 文本 `pointer-events: none`）。
- 相似 K 线悬停（强制，2026-12-27）：共享组件 `public/kline-analog.js` 的日 K 与 15m 预测 K 图必须复用同一悬停控制器，显示竖向+横向虚线准星与当前数据点高亮点、`requestAnimationFrame` 节流、浮层随指针四边翻转钳制；支持鼠标与触控横向滑动（命中区 `touch-action: pan-y`，不得阻断页面纵向滚动）；提示浮层只用语义 token（`--c-bg/--c-border/--c-text/--c-up/--c-down/--c-accent`），禁止原生 `<title>` 与固定单边定位。
- 相似 K 线双栏整块外框（强制，2026-12-27）：`/etf` 与五主题页 V2 折叠内的相似 K 线双栏必须以 `.ka-dual-grid` 为一整块统一外框（`background: var(--c-surface-2)`、`border-radius: var(--r-md)`、1px `--c-accent` 主题强调色不占位 `box-shadow` 描边，保证默认与五主题下清晰可见）；内部左右两个 `.ka-dual-pane` 必须各自成框：保留原有 1px 占位边框并改为 `border: 1px solid var(--c-accent)`（透明背景），不得新增 border/padding 或缩小 390px 移动端画布（M5 ≥362px、默认/主题页 ≥338px、`editorial` ≥314px）。
- 相似 K 线双栏等高（强制，2026-12-27）：桌面 >1100px 并排双栏 `.ka-dual-grid` 内，`.ka-pane-top` 须用布局像素 `offsetHeight` 取两栏最大值统一 `min-height`（不得用受页面 `zoom` 影响的 `getBoundingClientRect().height`）；日 K 图表以 `targetH` 取两栏 `max(naturalH)` 统一 SVG 总高并自适应扩展主绘图区（含左栏溢价副图与悬停热区），使两栏顶部、图表、时间轴、底部脚注逐行对齐且无空白留白；缩放/时间轴重绘须保留 `targetH`；≤1100px 单列保持自然高度不强等高；禁止固定像素高度或逐页/逐主题特判。
- 相似 K 线斐波那契全档位（强制，2026-12-27）：日 K 与 15m 预测 K 图及关键点位卡必须渲染后端 `levels.fibAll` 全部档位（`0.382 / 0.5 / 0.618 / 0.786`，满足扩展条件时含 `1.272 / 1.618`），禁止只显示 `fib618`；图表水平线右侧标签使用亮琥珀底 `var(--c-fib-bg)` + 黑色字 `var(--c-fib-ink)` 胶囊，关键点位卡内附 `.ka-fib-strip` 全档位条（`.ka-fib-chip` 同上配色，0.618 加内描边），组件 CSS 禁止写死 Hex。
- 相似 K 线上方信息区与移动端宽度（强制，2026-12-27，二次重构为状态卡）：顶部不得把标题/现价/徽章/日期/窗口按钮/结论/样本/校准/图例堆成一团；必须收敛为单一 `.ka-hero` 状态卡（左 3px 方向色条 + 标题/副行 + 右上实心方向胶囊 + 元信息行 + 3 行 `.ka-kv` 键值行 + 虚线脚注），其后为警告条 → 独立 `.ka-controls` 控件行 → 虚线分隔图例 → 缩放工具条 → 图表 → 时间轴；15m 预测 K 图复用同一状态卡；缩放工具条不再重复长手势提示（说明放脚注）；390px 移动端相似 K 线画布须通过 `--ka-bleed-x` 向宿主内边距借宽（M5 ≥362px，默认/主题页 ≥338px，`editorial` ≥314px），不得造成页面横向溢出或标签裁切；窄屏缩放工具栏保持单行 24px，不得折成两行。
- 主题页移动端（640px 以下）单列纵向，圆环/矩阵等装饰元素不得遮挡卡片。

## 5. 信息条 / 跑马灯

- 长文本信息条（顶部行情、策略置顶、预判条）保持**单行不换行**；内容超出容器时才启用双份无缝跑马灯（`pin-marquee-host`/`pin-track`/`pin-copy`，`translateX(-50%)`，hover 暂停，`prefers-reduced-motion` 停动画），并随窗口缩放实时重算。
- 桌面 1440 下策略置顶条必须完整单行显示、不触发跑马灯（压缩文案/字号，而不是裁掉开头）。窄屏放不下才滚动。
- 置顶条开头固定包含：`QQQ 现价 / 200日线（距离）/ 250日线（距离）`，再接策略公式。
- 页脚必须由共享组件 `public/site-footer.{js,css}` 统一渲染并全站显示版本号（`APP_VERSION`，单一来源 `public/site-config.js`），禁止各页/各壳层维护第二套页脚样式；页脚是一句灰色纯文本，**禁止背景色、禁止边框、禁止胶囊底色**；≤720px 自动换行且不产生横向溢出。

## 6. 文案与标签

- 主题只在切换控件与页脚出现；禁止在 Tab/页面标题旁附加「· V5 赛博 HUD」之类主题名词。
- 主题页与旧页顶部共用同一纯 Logo 品牌区与右上角版本角标（`SiteHeader` 单点生成，不渲染站名/标题/副标题介绍文字，不另设 `.tc-page-title` 第二行标题，不在标题/Tab 旁追加主题名或“溢价与申赎监控”文案）；页面标题仅保留在 `opts.title` 供 Logo `alt`/`title` 可访问语义与文档 `<title>`。
- 数值必须带单位/百分比/代码标签；图表图例与末端标签格式统一 `名称 (代码) 数值`。
- 缺失值显示 `—` 或 `--`，不伪造 0 或历史。

## 7. 验收（视觉类改动必做）

- 桌面 + 手机两个视口截图自查（主要卡块、首屏、图表、信息条）。
- 对比度审计：浅色主题下核心文字/表头/按钮/置顶条 ≥ 4.5；用脚本遍历可见元素计算对比度，输出低对比清单（应为 0）。
- 跑马灯断点：1440 下置顶条 `marquee=false`，390 下如溢出则 `marquee=true` 且无页面横向滚动。
- 图表尺寸：读取 SVG `getBoundingClientRect()`，同页图表宽度一致、无高度异常放大。
- 视觉验收结果要写入 `docs/REQ-*.md` 的验收结果（含实测数字）。
