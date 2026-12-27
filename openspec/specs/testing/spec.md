# 测试规范与发布门槛（Testing & Release Gate Spec）

> **没有实测输出 = 没有完成。** 任何 commit/push 前必须通过本文件的发布门槛；失败项必须修到通过或明确记录为环境限制并获用户确认。

## 1. 测试环境

- 启动：`node server.js`，端口 `127.0.0.1:8787`（Windows 杀进程用 `taskkill //F //PID <pid>`，先 `netstat -ano | grep 8787`）。
- 接口冒烟：
  ```bash
  curl -s http://127.0.0.1:8787/api/health
  curl -s http://127.0.0.1:8787/api/cache/stats
  ```
- 浏览器：真实 Chrome（Playwright，使用本机已安装的全局 playwright 模块，不加入 `package.json` 依赖），无头模式。
- 离线缓存单测：`node scripts/test-cache-init.js`（离线、不写运行时库，monkeypatch `db` kv/日线存储；覆盖本地历史合并/回写、`kv-cache` SWR/失败降级/normalize 回写/single-flight 与 cache-registry 汇总）。
- 架构/前端共享组件离线测试：`node scripts/lint-arch.js`（必跑门禁：10 旧页 + 5 主题页壳层接入、核心 JS 语法、`esc()`/`!important`/硬编码 Hex 零增量）、`node scripts/test-svg-chart-kit.js`、`node scripts/test-ui-primitives.js`、`node scripts/test-chart-time-brush.js`、`node scripts/test-component-library.js`、`node scripts/test-strategies.js`。
- 一键回归脚本：`node scripts/verify-ui.js`（可加 `--base=http://127.0.0.1:8787`、`--shots=<dir>`）。脚本自动加载全局 Playwright，检查既有旧页与五主题页矩阵（12 旧页口径 + 5 主题页 × 桌面 1440×900 / 手机 390×844）；组件库页 `/api` 不套用业务页断言，由 `node scripts/test-component-library.js`（离线）与浏览器桌面/手机两视口单独验收。

## 2. 必测矩阵（强制）

| 范围 | 页面 |
|---|---|
| 旧页 12 个 | `/etf?theme=default`、`/leading`、`/vol`、`/m5`、`/ashare`、`/liquidity`、`/flows`、`/commodities`、`/lihuo`（`/institutional`、`/cta`、`/fed`、`/buybacks` 为客户端跳转兼容路由，已并入 `/flows`、`/liquidity`） |
| 五风格主题页 5 个 | `/etf/editorial`、`/etf/terminal`、`/etf/briefing`、`/etf/tqqq`、`/etf/cyberhud` |
| 组件库页 1 个 | `/api`（组件库与文档页，旧页壳层；桌面 1440×900 + 手机 390×844 单独验收，默认不纳入 `verify-ui.js` 业务矩阵） |
| 视口 2 个 | 桌面 `1440×900`、手机 `390×844` |

改动只涉及单页时，该页及其共享组件影响的所有页面必测；改 `site-config.js` / `pin-banner.*` / `nav.js` / `theme-chrome.*` / `ui-kit.js` / `components.css` 时**全矩阵必跑**。

## 3. 每个页面的硬性断言

1. **零错误**：`console.error` = 0、`pageerror` = 0、失败请求（`requestfailed` 或状态 ≥ 400）= 0（本机 `/favicon.ico` 若已被页面 icon 规避则不应出现）。
2. **无横向溢出**：`document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1`。
2.1 **共享埋点组件**：全部 18 页（含组件库页 `/api`）已加载 `window.SiteAnalytics.track` 与合法 `visitorId`（`/^[A-Za-z0-9_.:-]{6,64}$/`）；页面加载自动产生 1 条 `pv`、可见模块产生 `exposure`；`/api/analytics/collect` 返回 200 且无 console/pageerror；`scripts/verify-ui.js` 断言 `analyticsReady`。
3. **公共壳层完整**：
   - 全站导航 9 个 Tab 可见、无裁切（`.site-header .top-nav a` 数量 ≥ 9）；组件库页 `/api` 标题为「组件库」、无 LIVE/asof 与刷新按钮空占位（`AUX_PAGES` 配置）；
   - 只有一个 `#globalPinBanner`，可见，渲染后文本包含「策略置顶」「QQQ 现价」「200日线」「250日线」，未停留在占位/不可用文案；
   - 页脚存在且包含统一版本号（`v1.2.0`）、策略说明入口 `#footStrategyGuide[data-strategy-guide-open]`、组件库入口 `#footComponentLibrary[href]`（href 指向 `/api` 且保留 `sharecode/token`，`#footStrategyGuide` 与 `#footComponentLibrary` 位于 `.foot-guide-links` 内）、访问统计 `#visitCount`（文本匹配 `访问次数：\d+ · 访问人数：\d+ · 当前在线：\d+`，与 `/api/analytics/count` 的 `pv/uv/online` 一致；`.visit-online` 计算颜色与其余统计文字不同且 `font-weight >= 600` 高亮）、`#topModule`（文本匹配 `最受欢迎的模块：(暂无|名称（点击率 N%）)`，与 `/api/analytics/count` 的 `topModule` 的 `label/target/ratePct` 一致，A.B.C 点分模块名带主题前缀且层级不限）及 `#topTheme`（文本匹配 `最受欢迎的主题：(暂无|名称)` 且不含数字括号，与 `/api/analytics/count` 的 `topTheme` 一致，`topTheme` 排除 `default` 主题）、最下方 `#footerNotice`（`role="note"` 且为 `.site-foot-inner` 最后一个子元素，文案与 `SITE_CONFIG.FOOTER_NOTICE` 一致并包含「本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议」）；页脚紧凑靠上对齐（顶部 padding 8px / 底部 10px），不再要求垂直居中。
4. **主题页/ETF 页额外**：主题页 `#etfForecastModule` 可见且位于主内容首位、旧页 `.etf-forecast-card` 可见（两者共用 `SiteForecast` 的 `.sfc-history`/`.sfc-basis`），且都有 `#etfPeersModule`；全市场对比走势图含主图筛选 `#etpChartPicker`（摘要 `#etpPickSummary`）与预测图独立筛选 `#etpProjPicker`（摘要 `#etpProjPickSummary`），两摘要文本均为 `选择显示标的：已选 checked/M` 且各自默认仅核心勾选（checked=核心数，非核心隐藏；`verify-ui.js` 断言两筛选器存在、摘要与 checked/core 一致、默认仅核心，目标性验收实测两侧筛选/全选互不影响）；走势图复用共享 `UIKit.renderCompareChart`：含 `.ui-chart-svg`、`.ui-chart-line` ≥2 条且默认数量等于已选核心数、`.ui-brush` 底部时间轴滑块且起止日期匹配 `YYYY-MM-DD`、`#etpChartRange` 4 个 `.liq-range` 日期按钮且默认高亮「全部」、副标题含 `显示 250/250 个交易日`、`[data-ui-zoom]` 纵轴缩放按钮 ≥3 个（`+`/`−`/`重置`）、`.ui-zoom-val` 匹配 `×N`（`verify-ui.js` 实际点击 `+` 断言倍率 `×1.5`、viewBox 高度增高、绘图区比例约 1.5、全部 `.ui-chart-line` 路径 y 在绘图区内、重置恢复基准高度与 `×1`，并断言上述共享组件与 250 日）；追赶交叉预测区 `#etpProject` 可见、`#etpProjectBody .ui-chart-svg` 存在且 `.ui-chart-line` ≥2（默认核心折线 + 当前配对 2 条 OU 虚线）、趋势芯片数量等于预测图已选核心数、两两预测卡存在且每卡含「当前差距/追平估算/未来 20 日再相遇概率/下一次相遇预测（OU）/相遇后趋势/最近信号」、每卡「下一次相遇预测（OU）」「相遇后趋势」两行带 `stacked`（纵向 column，值区左对齐）、预测行 `.forecast-line` ≥1、趋势行 `.trend-line` ≥3 且 `.tone-*` ≥3、探针 `.tone-up/.tone-down/.tone-flat` 计算色两两不同（`verify-ui.js` 断言）、`.ui-chart-marker` ≥1 且 class 含 `ui-chart-marker-(bottom|top|cross)`、默认多对不含 `ui-chart-marker-cross`、`ui-chart-marker-forecast` 数量 ≤1、每个标记有日期竖线 `.ui-chart-marker-line`（数量 ≥ 标记数，`verify-ui.js` 断言）、`bottom/top` 标记的 `.ui-chart-marker-span` 价差连线数量等于 `bottom/top` 标记数（`verify-ui.js` 断言）、标记层位于 `.ui-chart-hit` 之后（`verify-ui.js` 断言）、`#etpProjForecast` 摘要条与 `.ui-chart-forecast-label` 均含「OU 均值回归预测区（非历史数据）」、预测图含 ≥2 条 `data-key$="~ou"` 虚线且 `stroke-dasharray="5 4"`、`opacity="0.8"`（`verify-ui.js` 断言）、`#etpProjFocus` 聚焦下拉存在且默认空值「全部」（`verify-ui.js` 实测选择第二项后该对 `bottom/top` 1–12 个、`cross` ≤4 个、`forecast` ≤1 个，标签精简含「触底/触顶/相遇」并显示「标记聚焦单对」、预测虚线 ≥2 且预测区背景存在、切回全部恢复原数量）、`.etp-project-foot` 含「触底/触顶/不构成任何投资建议」、`#etpProjectSub` 含「未来 20 个工作日推算」、预测区 `scrollWidth - clientWidth <= 1`（`verify-ui.js` 断言预测区、标记与口径）；共享 `UIKit.renderCompareChart` 的 `opts.markers` 必须按已放置标签防重叠错位并钳制在绘图区内，颜色走 `--ui-chart-marker-color`；核心数值（现价/涨跌/溢价/预判）与 `/api/etf` 返回值一致；**预判模块断言**：`.sfc-history` 带 `open` 且可见（9 点前后都必须显示），历史 summary 与 `.sfc-basis` 均含 `YYYY-MM-DD`，预判模块/历史/折线容器 `scrollWidth - clientWidth <= 1`（无横向滚动）；主题页桌面（1440）`#pageRail` 可见、锚点数 ≥3 且 `.tc-subnav` 隐藏，手机（390）`#pageRail` 隐藏且 `.tc-subnav` 可见。
   - **顶部操作栏断言（全 18 页）**：已加载共享 `window.SiteHeader.topbarHtml` 与 `SiteHeader.formatAsof`；`.site-header .brand` 只含 `.brand-logo` 且无可见 `h1`/`.brand-sub` 文本（`innerText` 为空），Logo `alt` 不含「溢价与申赎监控」，`/etf*` 路由 Logo `alt` 含「纳指 ETF」；`.site-header .top-actions` 至少 1 个可见控件，最后一个控件右边缘与 `.top-actions` 右边缘差 ≤1px（整组贴右），相邻非绝对定位控件间距极差 ≤1px；`.ver-badge[data-site-version]` 位于 `.site-header-corner` 且贴页面最右上角（右边缘差 ≤1px），不位于 `.top-actions` 内；手机（390）所有可见控件高度均为 32±1px、LIVE 贴最左（左侧间距 ≤1px）且无背景/边框、文本无截断（`scrollWidth <= clientWidth + 1`）；桌面 `.asof` 位于 `.site-header-corner` 且无边框/底色，文本含 `YYYY-MM-DD HH:MM:SS`；QQQ 开关与同主题主题选择按钮的底色/边框/圆角/阴影一致。V4 全页扫描不得出现黄色（`#f2da1d/#fff3b8/#fffbe6/#b96508` 等）。
   - **顶部共享组件断言**：旧页与主题页均使用 `header.topbar.site-header` + `div.ticker.site-header`（无 `.tc-topbar/.tc-navrow/.tc-nav`）；`#tcTopbar` 内 `.topbar.site-header` 与 `.ticker.site-header` 为上下两行（`ticker.top >= topbar.bottom`），导航 9 项；同主题 `/etf?theme=x` 与 `/etf/x` 的 topbar/brand/logo/corner/badge/ticker/nav/navA/active 的 y/h/w/font/color/bg/padding/border/shadow 逐项 diff 必须为 0（V4 导航带为中性浅色 `#f7f8f3`，全主题无黄色）；全页 `scrollWidth <= clientWidth + 1` 且 `window.scrollX === 0`；全站外壳对齐：同一视口下各主题顶部导航/置顶条/正文卡片左右边缘一致（桌面 1920 为 82/1906，≤720 为 12/378）。
   - **窄屏溢出回归**：320px 宽度下旧页、5 主题页与组件库页 `/api` 均不得出现 `scrollWidth > clientWidth`（覆盖 5 主题登录态）。
   - **全站页内导航断言**：全部旧页（含 `/etf?theme=default`），桌面（1440）`#pageRail` 可见、left ≥0、可见锚点数 ≥3 且 `.page-rail-mobile` 隐藏；手机（390）`#pageRail` 隐藏、`.page-rail-mobile` 可见且锚点数 ≥3。主题页桌面 rail 必须使用浅色透明框（V1/V3/V4）或深色玻璃（V2/V5）且锚点目标均存在；桌面 rail 可见图标去重数必须等于锚点数（同页图标不得重复），`#` 锚点目标元素必须存在。
5. **主题切换与 Tab 映射**：主题页 `#tcThemeSelect` 存在且当前主题选中；切默认暗色回 `/etf?theme=default`，切 V1–V5 进对应 `/etf/<theme>`；旧页切换主题后（含 `?theme=` 场景）点击纳指 ETF Tab 必须进对应 `/etf/<theme>` 而非默认主题，`?theme=` 解析后需从地址清除。
6. **置顶条适配与配色**：桌面 1440 下 `#globalPinBanner .pin-text` 无 `.pin-track`（不跑马灯、不裁切，`scrollWidth <= clientWidth + 1`），内容完整可读；390 下若溢出则出现 `.pin-track` 且页面无横向滚动；`.pin-num` 五类（accent/sky/warn/up/down）与 `.pin-pct.pos/.neg` 必须着色且与合成背景对比度 ≥ 4.5，`pos` 为绿、`neg` 为红。
7. **无重复壳层**：主题页交付包旧头部/侧栏/底部栏已隐藏；旧页无主题页 `#tcTopbar` 混入。

8. **共享折线缩放（全站折线改动必测）**：`verify-ui.js` 通过 `info.sharedZoom` 审计各页可见 `[data-cz-tools]`（ETF 页 ≥3、其余折线页 ≥2、liquidity/cta 展开详情 1、buybacks 折线周期图 1；`/institutional` 允许 0），逐图断言 `[data-cz-x]` 与 `[data-cz-y]` 按钮各 ≥3、横轴 `+` 改变折线/刻度且 `重置` 精确恢复、纵轴 `+` 倍率 >×1 且 SVG 高度增加 >5px、重置恢复高度与 ×1、滚轮横轴缩放生效、放大后拖动平移改变路径、双击重置横轴、Shift+滚轮纵轴加高；`buybacks` 切柱状图后不得残留缩放工具栏、切回折线图恢复；`liquidity/cta` 切换日期区间后详情图仍带 3+3 按钮。浏览器实测须覆盖桌面 1440×900 与手机 390×844，确认 0 console error / 0 pageerror / 0 失败请求且无横向溢出。

## 4. 针对性验收（按改动类型必做）

- **布局/样式改动**：截图对比桌面+手机；读取 DOM 实测尺寸/溢出/换行/标签间距，写进 REQ。
- **视觉/主题改动**：浅色主题（V1/V3/V4）对比度审计，所有关键文字/表头/按钮/置顶条对比度 ≥ 4.5；深色主题（默认/V2/V5）无低对比残留；V1 需核对卡片上下/左右边框与内部结构分隔线统一为灰色 `#8b92a0`（来自 `--v1-border` 单一 token），无 `#1a1a1a`/`#4b5563`/`#4758e0` 中性边框残留；置顶条对比度按半透明背景合成后计算。
- **等宽布局改动**：M5+ `#m5Hero/#m5Levels/#m5Charts/#m5Macro` 实测列宽相等（两列或三列同宽）、gap 一致、无溢出。
- **V1 杀溢价默认视图**：`/etf/editorial` 初始即「三只并排」3 张等宽 KPI 卡（同 top），点击单只/三只按钮可切换，390 手机单列且无溢出。
- **图表改动**：折线图缩放交互须覆盖横轴/纵轴按钮、滚轮（及 Shift+滚轮纵轴）、拖动平移、双击重置、触屏捏合/平移，实测倍率与画布高度变化写入 REQ（共享实现见 `public/chart-zoom.js`）。接入 canvas 图表时须额外验证 `opts.maxZoom` 生效（量化 `32`）、`getSurface()/surfaceSelector` 命中 canvas、滚轮缩放不带动页面滚动、拖拽平移与十字线读数联动、时间轴 `UIKit.mountTimeBrush` 手柄拖拽/滑块平移更新日期标签与可见根数、缩放后读数取最后可见根且重置回 `×1`；`maxZoom` 动态档位与 SVG 表面回归（滚轮/工具栏 `+` 倍率、页面滚动不变）。`viewBox` 宽度等于容器宽度、同页图表高度一致、渲染尺寸与 viewBox 比例误差 ≤2%、有效字号 `computedFontSize × 渲染宽 / viewBox 宽 ≤ 13.5px`（由 `verify-ui.js` 硬断言）、图例/末端标签无重叠、悬停/显隐交互实际点过（自绘 tooltip 可见且含数值）、无数据空刻度已删。图表组件化改动必须额外断言：主题页已加载 `window.SiteChart`（line/bars/funnel/tip）、不再暴露 `window.renderLineChart`、无 `.v5-chart-tip/.v5-bar-slot/.funnel-hit/.funnel-svg` 等旧图表节点、至少渲染一个 `.chart-svg/.sc-bars-svg/.sc-funnel-svg`；共享图表样式只允许来自 `public/site-chart.css` 的 `--chart-*` 变量。
- **表格/排序改动**：点击表头与快捷按钮双向同步、升/降序切换、缺失值置底、表头 `aria-sort` 正确，排序结果与 API 数据同规则核对。
- **数据/接口改动**：`curl` 实测 `/api/*` 字段与页面显示一致；上游失败路径确认返回旧数据并标 `stale`，不抛 500；TTL 已登记到 `data-and-cache` 规范。
- **缓存/初始化改动**：`node scripts/test-cache-init.js` 14 项全部通过（parseSeries 三种格式、本地历史合并去重/DB 覆盖/回写 `daily_closes`、`kv-cache` 首次采集/缓存命中、过期 SWR 立即返回并后台刷新、force 失败回退 stale+errors、无可用数据抛错、normalize 回写保留 `updated_at`、`renormalizeAll`、single-flight、非法磁盘重采、cache-registry 汇总）；`GET /api/cache/stats.moduleSummary.total === present` 且 `missing=[]`；各 Tab 接口空字段已初始化并入 SQLite/内存（`liquidity.qqq/stocks.*`、`buybacks.qqqHist/summary.qqq`、`fed.qqq`、`institutional.qqq`、`cta/leading/commodities.qqq`、`lihuo.qqqHist`）；过期缓存接口实测毫秒返回 stale 旧值并后台刷新；浏览器实测旧页 9 个 + 主题页 5 个 × 1440×900 / 390×844：0 console error / 0 pageerror / 0 失败请求、0 横向溢出、页面与接口数值一致。
- **埋点改动**：`curl` 实测 `POST /api/analytics/collect`（带 `X-Forwarded-For` 与 `theme`）→ `GET /api/analytics/summary?days=1`：PV/UV/点击/曝光/复制计数、`recent[0].ip` 与 UA 与 `theme`、`copies[].content`、`pageFlow.transitions/paths`、`days[]` 五指标字段、`themes/topTheme`（排除 `default`）、`modules/topModule`（CTR 排名）齐全；`GET /api/analytics/count` 返回累计 `pv/uv`、近 5 分钟 `online`、排除 `default` 的 `themes/topTheme` 与模块 CTR 排行 `modules/topModule`（新访客上报后 `uv/pv/online` 同步 +1）；模块曝光 target 必须为点分模块全名（`主题.一级.二级.三级…`，层级可无限扩展，大模块前缀跨主题一致），模块内点击后 `topModule` 含 `{path,target,label,clicks,exposures,ratePct}`；等待 flush 周期后 `analytics_pv/analytics_clicks/analytics_visitors/analytics_visits/analytics_exposures/analytics_copies/analytics_module_clicks` 行数 >0，且 summary 在 flush 前后数值不重复；Playwright 真实页面点击/复制（`window.getSelection` + `document.execCommand('copy')` 或 `dispatchEvent(new ClipboardEvent('copy'))`）/滚动曝光后校验 summary；页脚 `#visitCount` 显示「访问次数 · 访问人数 · 当前在线」（当前在线高亮）且 `#topModule` 显示「最受欢迎的模块：{label} · {主题.一级.二级.三级…}（点击率 {ratePct}%）」、`#topTheme` 位于最下方显示「最受欢迎的主题：{name}」（无数字），紧凑靠上对齐；无 console error、无横向溢出。
- **共享组件改动**（`site-config`/`pin-banner`/`site-header`/`site-footer`/壳层）：全矩阵 + 顶部/置顶条/页脚文本/样式在旧页与 5 主题页逐一核对；检查无重复 `#globalPinBanner` 或脚本报错；改 `site-header.css`/`nav.js`/`theme-chrome.*` 必须跑顶部同主题 0 diff 比对；页脚必须唯一（每页仅 1 个 `footer.site-foot#tcFooter`），`#appVer` 文本包含 `SITE_CONFIG.APP_VERSION`，`#footStrategyGuide` 存在且点击可打开 `#strategyGuideModal`，`#footComponentLibrary` 存在且点击进入 `/api`（保留当前 `sharecode/token`），`#footerNotice` 仍为 `.site-foot-inner` 最后一个子元素，`#visitCount` 文本匹配 `访问次数：\d+ · 访问人数：\d+ · 当前在线：\d+`；页脚与 `#appVer`/`#visitCount` 计算样式必须无背景色（透明）、无边框（`border-width:0`）、文字为灰色、`.visit-online` 高亮（颜色不同且加粗）、紧凑靠上对齐（顶部 padding 8px / 底部 10px）、无横向溢出；`#topModule` 匹配 `最受欢迎的模块：(暂无|名称（点击率 N%）)` 且与 `/api/analytics/count.topModule` 一致（含点分模块全名，层级不限）；`#topTheme` 匹配 `最受欢迎的主题：(暂无|名称)` 且无数字括号；`#footerNotice` 位于 `.site-foot-inner` 最下方且文本与 `SITE_CONFIG.FOOTER_NOTICE` 一致。
- **交互改动**：悬停/切换/刷新/展开/滚动在真实浏览器实际触发并验证结果，不只看静态截图。
- **服务端壳层/资产包/压缩改动**（`server/middleware.js`/`server/html-shell.js`/`server/routes/pages.js`/`BASE_CSS`/`BASE_JS`/`THEMED_*` 清单）：必跑 `node scripts/lint-arch.js`；`curl` 验证 `/api/health` 200、壳层 HTML 与静态资源按 `Accept-Encoding: br, gzip` 返回压缩及 ETag/304/`Vary: Accept-Encoding`；5 个 `/assets/bundle/*?v=<hash>` 校验 raw/br/gzip、正确 hash 返回 `public, max-age=31536000, immutable`、错误 hash 返回 `no-cache`、`NO_ASSET_BUNDLE=1` 逐文件回退；核对主题页本地静态请求数（当前 2 CSS + 17 JS = 19，旧页不受影响）；修改壳层清单后同步更新 `scripts/test-strategies.js` 等脚本中依赖页面 HTML 独立 `<link>/<script>` 的旧断言。
- **组件库/组件文档改动**：`node scripts/test-component-library.js` 全部通过；`curl -s http://127.0.0.1:8787/api/components` 返回 200 且 `components.length`/`categories.length` 与 `/api` 页面显示数量一致（当前 32 / 5），`HEAD` 200、`POST` 405；`GET /api` HTML 200 且注入公共壳层（含 `component-library.css/js`）；浏览器实测 `/api` 桌面 1440×900 与手机 390×844：0 console error / 0 pageerror / 0 失败请求、`scrollWidth === clientWidth`、组件卡 32 张与 20 张截图（`naturalWidth > 0`）、搜索命中/空态/分类筛选/清空筛选、`#cl-card-<id>` 锚点、返回首页 `/etf` 保留 `sharecode`、策略说明在 `/api` 可打开；页脚 `#footComponentLibrary` 从旧页与主题页进入 `/api` 后返回首页可用；抽查默认深色与 V1 浅色主题布局与对比度 ≥ 4.5。
- **策略层/策略说明改动**：`node scripts/test-strategies.js` 全部通过并回归受影响的既有策略单测（`test-qqq-top3-strategy` / `test-strategy-lab` / `test-chandong-engine` / `test-rally-driver` / `test-etf-v2-factors`）；`GET /api/strategies` 200 且策略数/分组/锚点与注册表一致，`POST /api/strategies/evaluate` 返回统一信封（400/404/405 边界正确）；浏览器实测页脚“策略说明”按钮打开/关闭动画（ESC/遮罩/✕/焦点恢复）、分组筛选、搜索/空态、策略卡定义/标准/公式/示例/变体/代码入口、桌面 1440 与手机 390 无溢出、对比度 ≥4.5；同页与跨页锚点跳转、折叠展开、五主题页 `themeAnchor` 映射与 `sharecode` 透传均通过。

## 5. 发布门槛（Release Gate）

提交/推送前逐条打勾，**任一不通过 = 禁止 commit/push**：

- [ ] G1 文档：REQ 已完成（含原文诉求、根因、方案、实测验收数字），openspec proposal 已写且状态「已实现」，tasks 全部勾选。
- [ ] G2 规范：涉及的新约束已沉淀到 `openspec/specs/`；共享组件/配置无重复实现（已 grep 确认）；`node scripts/lint-arch.js` 退出码 0（`esc()`/`!important`/硬编码 Hex 零增量）。
- [ ] G3 接口：`/api/health` 200，改动涉及的接口字段经 `curl` 校验与页面一致。
- [ ] G4 页面冒烟（默认）：打开改动页面检查 0 console error / 0 pageerror / 0 失败请求、无横向溢出、关键交互正常；涉及组件库改动必须运行 `node scripts/test-component-library.js`；涉及壳层/静态资产/运行时改动必须运行 `node scripts/lint-arch.js`；**默认不运行 `node scripts/verify-ui.js`**，仅用户明确要求全量回归时执行并作为门槛。
- [ ] G5 针对性验收：第 4 节对应项全部实测通过并记录数字/截图结论。
- [ ] G6 变更卫生：`git status` 无运行时产物/`.db`/临时文件；`git diff` 只含本次改动；一次 commit 只做一件事。
- [ ] G7 同步：`README.md` 与 `AGENTS.md` 顶部更新说明行已追加本次核心变化；未引入依赖/构建工具。
- [ ] G8 提交：语义化 commit message；push 到 `main`（不 force）；不跳过 hooks。

## 6. 失败处理

- 验证脚本报错时先定位是页面真实缺陷还是脚本误报，不得直接放宽断言或删除检查。
- 同一类问题第二次出现：停止增量修补，按 `development/spec.md` 第 5 节做根因复盘与全量同类扫描。
- 验收输出（通过数量、失败明细、关键实测数字）必须写进 `docs/REQ-*.md`，不能只口头说「通过」。

- 纳指监控 Mag7 点击展开：Playwright 点击 `.mag7-card` 断言 `#mag7Detail` 含 `liq-chart`、图例含 MA5/MA20/MA200、切换/收起正常、桌面与手机无横向溢出、console error 0；V1/V3/V4 浅色主题 `mag7-sym` 与 `mag7-price.up/down` 对比度可读。
