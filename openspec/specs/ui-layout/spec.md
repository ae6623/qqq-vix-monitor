# 页面布局与图表交互规范

## 目的

固定 8 个非 ETF 旧页（`/m5` 策略与风控、`/ashare` A股监控、`/vol` 波动率与情绪、`/leading` 纳指先行与结构、`/flows` 资金流与仓位、`/liquidity` 美元流动性与利率、`/commodities` 宏观大宗定价、`/lihuo` 九紫离火）与 5 个五风格主题页的区块顺序、信息层级与图表悬停行为，避免后续改动再次把主次颠倒或退化成"只有数字没有语义"。

## 导航（强制）

全站共用同一条顶部导航（由 `public/nav.js` 读取 `public/site-config.js` 单一配置源渲染），共 9 个 Tab，顺序固定（2026-12-22 分析师视角 Tab 重组；2026-12-24 第 3 位新增 A股监控）：

```
纳指ETF（/etf） → 策略与风控（/m5） → A股监控（/ashare） → 波动率与情绪（/vol） → 纳指先行与结构（/leading） → 资金流与仓位（/flows） → 美元流动性与利率（/liquidity） → 宏观大宗定价（/commodities） → 九紫离火（/lihuo）
```

**A股监控（/ashare，2026-12-24 新增）**：唯一内容是外部 A队监控页的 iframe 原样嵌入（`https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA`，外链无 `X-Frame-Options`/`frame-ancestors`，无需跨域代理）。页面 `public/ashare.{html,css,js}` 复用共享壳层（SiteHeader/SiteFooter/SitePinBanner/SitePageRail/SiteAnalytics），`main.wrap > section#ashareShell[data-no-fold]` 只承载嵌入容器（`data-no-fold` 使 `site-module-fold.js` 跳过折叠包装，首屏直接展示）；iframe 容器桌面高度 `clamp(640px, calc(100vh - 280px), 1400px)`、手机 `78vh / min 520px`，始终 `width:100%` 无横向溢出。嵌入页外层只加「新窗口打开」链接与来源/口径脚注；刷新按钮给 iframe `src` 追加 `_ts` 重载并保持 sharecode；顶栏 LIVE 显示「嵌入页 · A队监控」，`asof` 为嵌入页重载完成时间；本站不代理、不改写外链数据，也不读取 iframe 内部 DOM。`SITE_CONFIG.RAILS['/ashare']` 提供 3 个锚点（`#ashareShell` / `#ashareFrameWrap` / `#globalGlossary`），`ANALYTICS_MODULES.ashareFrame` 登记埋点模块。禁止在本站重写 A股监控业务或复制外链脚本/接口。

**旧路由兼容（强制）**：`/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks`（均由服务端 `server/routes/pages.js` 的 `sendClientRedirect` 返回 200 客户端跳转壳页，不用 `302 Location`，保留 query 且拼接顺序固定为 `路径 + 查询串 + hash`）；旧独立页面 `institutional.html/js/css`、`cta.html`、`fed.html`、`buybacks.html` 已删除，禁止恢复第二套实现。模块归属：`/m5` 顶部新增「波动率核心告警摘要」`#m5VolAlerts`（`/api/vol/alerts`）；`/vol` 底部新增「最新金融与 AI 动态」`#volNews`（`/api/institutional.news`）；`/leading` 内部广度之后新增「机构风格与 Smart Money 因子」`#leadStyle`（`/api/institutional.factors`）；`/flows` 含 CTA 趋势总览/跨资产温度/品种信号与 CFTC 持仓 `#cftc`；`/liquidity` 在原有 7 个流动性节点之后增加 `#fed`（美联储路径与双重使命）与 `#buybacks`（美债回购与长端托底）两个折叠节点，hash 自动展开。

**首页自动跳转（强制）**：根路径 `/` 由服务端 `sendClientRedirect` 返回 200 客户端跳转壳页（内联脚本执行 `location.replace('/etf' + location.search + location.hash)`，不返回 `302 Location`——线上网关会剥离 Location 中的 `sharecode`），前端 `nav.js` 再按已保存主题把 `/etf` 落到对应主题页或默认旧页；波动率页仅通过 `/vol` 访问，Tab 链接、页内锚点与模块下拉均指向 `/vol`。

当前页必须带 `class="active"`。新增页面插在尾部，禁止调整已有顺序（2026-12-16 起 ETF 固定首位）。

**查询参数不得丢失**：线上通过 `?sharecode=` 分享访问，站点任意站内跳转（顶部 9 个 Tab、主题切换、模块下拉、静态内容链接、JS 跳转、根路径 `/` 与旧路由兼容跳转）必须携带当前 `sharecode`（以及 `token` 等既有参数），由单一来源 `public/site-query.js`（`window.SiteQuery`）在全部旧页与 5 个五风格主题页统一处理，并用 `sessionStorage['__dashboard_share_qs']` 兜底；服务端路由跳转禁止再返回 302，统一走 `sendClientRedirect` 客户端壳页；`nav.js`、`theme-chrome.js`、`common-modules.js` 禁止各自重复实现，禁止硬编码裸路径或只修单页导致分享链接失效。透传时剔除 `theme`/`cfg_*` 等一次性查询参数。

**移动端 9-Tab 导航与公共组件（强制）**：
- 顶部全站导航 `.top-nav` / `.ticker-nav` 必须允许 `flex-wrap: wrap`（Tab 自身 `flex: none; white-space: nowrap`，只在 Tab 间换行不拆字），禁止用 `overflow-x: auto` 单行横向裁切隐藏右侧 Tab；视口变窄时自动换行铺开。
- `≤ 768px` 移动端 `.ticker` 采用纵向两行排布：`.ticker-nav` 独占首行整宽并自动换行，行情条独占第二行横向滚动，避免 Tab 被挤压。
- 主题页公共壳层（`theme-chrome.css`）的 `.tc-nav` 与 `.tc-subnav` 同样必须允许换行、不得裁切；v4 激活态 Tab 保留与非激活态一致的边框占位（`1.5px solid transparent`），避免切换时高度跳动；壳层高度变化须同步 `--tc-h`（`ResizeObserver`）保证页内锚点滚动留白。
- 全站四维判定卡、分类标签、可滑动历史 K 线图与多序列归一化对比图统一由 `public/components.css` 与 `public/ui-kit.js`（`window.UIKit`）提供，新增页面禁止再复制粘贴判定卡 CSS 或手写无滑动交互的静态 SVG 图。

## 全站策略置顶条（强制）

- 旧页由 `public/nav.js` 注入 `section#globalPinBanner`，五主题页由 `theme-chrome.js` 注入同 id 的 `.tc-pin`；文案开头固定显示 `QQQ 现价`、`200日线`、`250日线` 数值及现价距离均线还差/高出多少点与百分比（`均线 - 现价`，正数「还差 X 点（+Y%）」，负数「高出 X 点（-Y%）」，均线缺失显示 `--`）。
- 置顶条文案须压缩到桌面 1440 常规宽度可完整单行显示（不触发自动滚动遮住开头 QQQ 现价）；主题页 `.tc-pin` 拉满宽度不设 1384 上限。真放不下（手机等窄屏）时才启用 `pin-track/pin-copy` 双份无缝跑马灯（hover 暂停），不得折行或裁切；数据来自 `/api/state`（`market.qqq.adjClose/ma200/ma250`），不得在请求里直连上游。

## 主题切换（强制）

全站 11 页右上角（`.top-actions` 末尾）提供主题切换按钮 `#themeBtn`，由 `public/nav.js` 统一注入，按 `默认暗色 → V1 研究年鉴 → V2 精密终端 → V3 私人财富简报 → V4 TQQQ 十年 → V5 赛博 HUD` 循环切换。

- **纯展示层**：主题样式只放在 `public/themes.css`（各页 `<head>` 仅一行 `<link rel="stylesheet" href="/themes.css">`），只重定义站点 CSS 变量与公共表面色；禁止改页面 DOM 结构、业务脚本、接口、路由与计算口径。
- **默认不改老页面**：`default` 不输出任何覆盖规则（`html` 无 `data-theme` 属性），老页面默认外观保持不变。
- **持久化**：切换结果写入 `localStorage['__dashboard_theme']`，页面加载时读取并写入 `html[data-theme]`；支持 `?theme=<id>` 直选（优先级高于 localStorage）。
- **语义色不随主题变**：涨红 `#f87171` / 跌绿 `#34d399`、误差正橙 `#fbbf24` / 负蓝 `#60a5fa` 保持全站统一。
- **按钮响应式**：复用 `.refresh-btn` 样式；≤720px 隐藏主题名文案仅保留图标，桌面与手机均不得产生横向溢出。
- **验收**：全部旧页与组件库页 `/api` 两视口切换各主题后 `body` 计算背景/文字色与对应 token 一致，刷新后保持，console 零 error。

## 页脚（强制）

全站 18 页（旧页 + 组件库页 `/api` + 五风格主题页）共用同一条底部页脚，由共享组件 `public/site-footer.{js,css}` 统一注入 `<footer id="tcFooter" class="site-foot">`，内容为部署版本号 `#appVer`（`APP_VERSION` + 括号免责声明）、策略说明 `#footStrategyGuide` 与组件库 `#footComponentLibrary` 入口（共用 `.foot-guide-links` 分组）、访问统计 `#visitCount`、最受欢迎模块/主题与最下方免责声明 `#footerNotice`，灰色纯文本、无背景色无边框。新增页面**不需要也不允许**手写版本号、入口或重复页脚；版本号变更只改 `public/site-config.js` 一处。

## 区块顺序（强制）

波动率页（`/vol`）自上而下必须是：

| # | 区块 | 说明 |
|---|---|---|
| 1 | `fng-hero` | CNN 情绪仪表盘 + 近 120 天走势 + 历史对比条 |
| 2 | `overlay-card` | VIX × QQQ 双轴叠加 |
| 3 | `vol-cards` | QQQ / SPY / VIX / VVIX / VXN / 期限结构 |
| 4 | `vol-grid` ×2 | VIX 日内 + 期限结构；QQQ + SPY 分钟图 |
| 5 | `alerts-card` / `rules-card` / `footer` | 告警、规则、说明 |

**理由**：情绪 → 趋势印证 → 关键报价 → 明细，符合"先看结论再看过程"的阅读习惯。

禁止调整 1–3 的相对顺序，除非同时更新本规范。

策略与风控页（`/m5`）自上而下固定为（由 `site-module-fold.js` 自动编号，新增模块须顺延序号并同步 `SITE_CONFIG.RAILS['/m5']`、`public/index.html` 与 `lib/layout-registry.js` 默认 `m5` 模块顺序；三处顺序必须一致，否则布局注册表重排会覆盖页面 DOM）：

| # | 区块 | 说明 |
|---|---|---|
| 1 | `#pulse` | 市场情绪与实时波动率 |
| 2 | `#m5ChandongSignal` | 量化 · 美股买卖点分析系统（顶部搜索与 16 只高频快捷条、顶部「大盘买卖力道定锚条」标普/纳指 2.0 + 全市场 McClellan 1.0 与口径/stale 标注、0–100 综合分定调卡与建议仓位上限（广度弱势拐头排雷置顶、建议仓位上限 ×0.70）、周/日/30F 三周期共振矩阵、三阶六级信号 `warn_buy/warn_sell` 预警B/预警S 一阶预警 + `B1/B2/B3/S1/S2/S3` 确认/强信号、主副同步双图 + 6 项叠加开关 + 共享 `ChartZoom` 连续横/纵缩放与 `UIKit.mountTimeBrush` 时间轴区间带（取消固定 65/110/160 窗口）、双栏风控审视/分批计划/点位天梯/5·10·20 根总览与分类型客观回测/信号流水、16 只全池扫描雷达与自定义观察池 + 5 项筛选（全部标的 / 买点/预警B / 卖点/预警S / 力道背离预警 / 站稳红线上方）+ 12 列日线/30F 量化信号） |
| 3 | `#m5RetreatRadar` | 本次反弹撤退雷达 · 多维加权撤退判定（5 维加权 100 分撤退警报、四档杠杆阶梯、三条清融硬红线、个人两融维保/杠杆本地配置、历史反弹实测） |
| 4 | `#m5StrategyLab` | 多策略回测与实盘加减仓引擎 · QQQ / SPY（2011–2026 16 年 11 组 24 套策略研究库、三档杠杆口径默认「杠杆做多（不做空）」、当前指标与四格决策卡、7 档命中区间与精准触发价、行展开规则核对/逐年对比/训练期与样本外校验） |
| 5 | `#m5VolAlerts` | 波动率核心告警摘要 |
| 6 | `#m5RallyDriver` | 上涨驱动力拆解 · 新增买盘 vs 空头回补（5 维量化诊断、5/10/20 日窗口、6 日 SPY 量价卡、可折叠 5 维明细） |
| 7 | `#m5Hero` | 收盘核对清单与五维信号灯 |
| 8 | `#m5Levels` | 买入 / 卖出触发价与模拟账本 |
| 9 | `#m5Charts` | QQQ 趋势与 TQQQ 波动率 |
| 10 | `#m5Macro` | 宏观三灯：利率 / 信用 / 实际利率 |
| 11 | `#m5Paths` | 情景推演：怎么才会重新买回？ |
| 12 | `#m5Tiers` | 五档仓位：条件 → 仓位映射 |

**理由**：第 2 位为量化买卖点分析系统（三周期共振与个股买卖点研判入口），第 3 位为本次反弹撤退雷达（多维加权撤退警报），其后承接多策略回测、波动率告警与上涨资金质量拆解，供仓位决策先判断「新增买盘 vs 空头回补」；其他模块相对顺序不得随意调整，除非同时更新本规范。

## 纳指监控页（/leading）半导体与 Mag7（强制）

- 区块顺序固定：QQQ 趋势预判（`#leadVerdict`）→ 半导体先锋（`#leadSemi`）→ 科技七巨头 Mag7 趋势站位（`#leadMag7`）→ 内部广度、跨市场先行与估值压制（`#leadBreadth`）；`SITE_CONFIG.RAILS['/leading']` 与页面锚点顺序保持一致。
- 半导体先锋模块固定 6 张指标卡：SOXX / SOXL / SMH / MU（美光）/ NVDA（英伟达）/ QQQ；含「成分股联动」区展示 MU、NVDA 与 SOXX/SOXL 的 60 日同日收益相关系数、5 日/20 日相对 SOXX 超额及联动等级；归一化对比折线图须同时包含 MU 与 NVDA。
- 科技七巨头（Mag7）趋势站位固定 8 只：原 7 只 + MU（美光），页面标题/口径标注「含美光 MU（8 只）」；站上 MA20/MA60 的计数分母与预判阈值按列表实际长度动态计算（不得写死 7），chip 计数分母与列表长度一致。
- Mag7 卡片必须可点击/键盘（Enter/Space）展开日线图：`#mag7Detail` 复用共享 `renderDetailChart`，图表含 MA5 / MA20 / MA200 三条均线（`maLines` 传 `m5/m20/m200`，数据由后端 `hist` 下发）；支持 3M/6M/1Y/全部区间、QQQ 叠加与再次点击收起；股价字号按当日涨跌红涨绿跌，V1/V3/V4 浅色主题卡片文字与详情图必须可读（正文/涨跌用主题 token）。
- 数据采集与派生口径见 `data-and-cache/spec.md` 的 QQQ 先行快照。

## 站点品牌标识

三页（`/vol`、`/m5`、`/liquidity`）与 CTA 页（`/cta`）顶栏必须共用同一套品牌标识，禁止各页手写 SVG 方块：

```html
<img class="brand-mark brand-logo" src="/logo.png" alt="落雨" width="46" height="46">
<h1><span class="brand-site">落雨</span><span class="brand-dot"></span>产品标题</h1>
```

### 硬性约定

| 项 | 值 | 说明 |
|---|---|---|
| 图标 | `public/logo.png`，256×256 | 从 `reader.js-dev.cn/favicon.ico` 提取的最大帧，**本地化，禁止热链** |
| 尺寸 | 桌面 46px / 手机 32px | 复用 `.brand-mark` 既有媒体查询，不新增断点 |
| 金点 | 5px 圆、`#f5b942` | CSS 绘制，**禁止用 `·` 字符**（不同字号下偏移量不一致） |
| 对齐 | 桌面 `vertical-align: 0.22em` / 手机 `0.18em` | 按相邻「雨」字墨迹中心校准 |
| 间距 | `margin: 0 6px` | 左右对称 |

**HTML 陷阱**：`</span>` 后不能留空格，否则右侧会多出一个词间距（实测 5.75px vs 14px）。「落雨」是站点前缀，**不得替换产品标题**（`M5+ 策略实时看板` / `美股波动率 实时监控`）。

验收：桌面 1440×900 与手机 390×844 两页均无横向溢出；4× 截图下金点中心与「雨」墨迹中心偏差 <0.5px、左右墨迹间隙差 <1px。

## Live 状态标识（强制）

三页顶栏共用 `.live-pill`，文案与绿点行为统一：

| 状态 | 文案 | 绿点 |
|---|---|---|
| 正常 | `LIVE · 30 分钟更新` | 绿色闪烁（`live-blink`，1.6s） |
| stale / 断连 | `缓存数据` / `连接失败` | 琥珀色常亮，**停闪烁** |
| 后台刷新中 | `缓存已出 · 后台刷新中` | 同上，按 stale 处理 |

### 闪烁要求

- 动画必须同时改 **opacity + 本体色 + 光晕 + 外发光**，只改 `box-shadow` 肉眼不可见（踩过坑）。
- 周期 1.6s，`opacity` 在 1 ↔ 0.35 之间，明显但不刺眼。
- `stale` 状态**必须停闪烁**：数据不新鲜时不能显示"在监控"的假象。
- 尊重 `prefers-reduced-motion: reduce`，该偏好下关闭动画。
- 动画定义在共享 `styles.css`，两页共用，禁止各页复制。

### 定时刷新

- 两页统一 **30 分钟**周期，文案必须与周期一致（禁止写 30 分钟实际 60 秒）。
- 定时器必须调用强制刷新（前端 `load(true)` / `loadVol(true)` → 后端 `?refresh=1`），忽略 raw 缓存直连上游，确保 QQQ 最新价。
- M5 页 5 盏灯信号随 30 分钟节奏更新（用户 2026-12-11 确认接受实时性由 60s 降为 30min）；手动刷新按钮仍为立即强制拉取。
- 流动性页与波动率页同节奏：前端 10 分钟轮询普通接口，服务端每 30 分钟 `force` 刷新上游。

## 卡片顺序

`vol-cards` 内固定顺序：

```
QQQ → SPY → VIX → VVIX → VXN → 期限结构
```

前半是交易标的（用户持仓关注），后半是波动率指标（风险观察）。新增卡片插入尾部。

## 历史对比区

- 位置：紧贴 120 天走势图下方，属于 `fng-hero` 内部
- 结构：单块网格，不是多行列表
- 内容：4 项（前一日 / 一周前 / 一个月前 / 一年前），每项 `分数 · 评级`
- 数值按评级着色，`ratingOf()` 为唯一来源

```css
.fng-compare { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; }
@media (max-width: 640px) { .fng-compare { grid-template-columns: repeat(2, 1fr); } }
```

高度预算：桌面 ≤45px，手机 ≤90px（2 行）。超出即视为回归。

## 情绪评级

`ratingOf(score)` 是**唯一**评级来源，禁止在别处重复写区间判断。

| 分数 | 中文 | 色值 |
|---|---|---|
| 0–24 | 极度恐惧 | `#ef4444` |
| 25–44 | 恐惧 | `#f97316` |
| 45–55 | 中性 | `#94a3b8` |
| 56–75 | 贪婪 | `#22c55e` |
| 76–100 | 极度贪婪 | `#16a34a` |

口径与 CNN Fear & Greed 官方一致。

## 图表悬停

### 通用要求

1. `mousemove` 必须经 `requestAnimationFrame` 合并，不得逐帧重排
2. `getBoundingClientRect()` 结果需缓存，仅在 scroll / resize / mouseenter 时失效
3. 同一数据点不重复重建 `innerHTML`（用 `lastKey` 比对）
4. 触摸端 `touchmove` 支持横滑看数据，`touchend` 收起

### 带评级图表

情绪图通过 `cfg.tipRating` 声明评级语义，tooltip 必须同时显示：

- 日期
- 分数（加粗，评级色）
- 中文评级（同色描边胶囊）

浮层边框与日期标题通过 `--tt-accent` 跟随评级色。

**禁止**只显示裸数字。评级是用户判断"当前情绪冷热"的关键语义，不能省略。

### 涨跌配色

沿用 A 股习惯：**涨用红 `#f87171`，跌用绿 `#34d399`**。与欧美相反，不要照搬 TradingView 默认配色。

## M5+ 收盘核对清单卡片

M5+ 页（`/m5`）的五盏灯每盏必须是三层结构，缺任一层即视为回归：

| 层 | 内容 | 要求 |
|---|---|---|
| 徽章 | 状态词 | 圆角胶囊，色随状态（跌破/红灯 = 危险色，站上/绿灯 = 安全色，超限 = 警告色） |
| 大值 | 当前值 | 字号明显大于明细行，`font-variant-numeric: tabular-nums` |
| 明细 | 辅助信息 | 次一级灰度，单行不换行，超长省略 |

**徽章必须由既有布尔状态派生，禁止新增判断逻辑**：

| 灯 | 条件 | 徽章 |
|---|---|---|
| 技术灯 1 | `price >= ma200` | 站上 / 跌破 |
| 技术灯 2 | `vol30 <= 90` | 合规 / 超限 |
| 宏观灯 | `!triggered` | 绿灯 / 红灯 |

明细行内容约定：

- 技术灯 1：均线点位、**明晚线**点位及百分比差
- 技术灯 2：风控上限、当前距上限的空间
- 宏观灯：63 日变化 + 阈值 `（≤+limit）`、FRED `obsDate`

### 明晚线必须在服务端算

```
nextMa = (maLast * 200 - rows[-200].adj + last.adj) / 200
```

前端只拿状态 JSON，不含 200 根原始日线，**禁止**为算一条滚动均线把整段序列下发浏览器。

### 观测日期

宏观灯标注 FRED `obsDate`，不得默认等于页面 `asOf` —— FRED 序列天然滞后，混淆会让用户误判"数据已更新"。`obsDate` 为空时降级显示 `asOf.fred` 兜底。

### 渲染复用

5 盏灯结构完全一致，必须走统一的 `lightRow()`，禁止复制 5 份模板。

## 全球流动性页（`/liquidity`）

自上而下：

| # | 区块 | 说明 |
|---|---|---|
| 1 | 放水 / 收水判定（`.lens-card`） | 四层漏斗：数量方向、驱动源、资金价格、信用传导；右上答案徽章 + 数据截至日期，底部一句结论 |
| 2 | 顶部 ticker | 净流动性 / DXY / 准备金 / SOFR，四项内联 |
| 3 | 跨境美元流动性 | 列：指标 / 最新 / 上周 / 变化；行序固定：3M EURIBOR、欧美 3M 短端利差、美元便利收益 Convenience Yield |
| 4 | 财政期限调节 · 买长卖短 | 列：指标 / 最新 / 上一次 / 含义；行序固定：长端 Buyback 实际回购规模、Buyback 期限分布、10Y 拍卖 Tail、10Y 拍卖 Indirect Bids |
| 5 | 核心表 + 准备金表 | 指标 / 最新 / 上周 / 变化；核心表 WALCL、TGA、净流动性、SOFR、SOFR−EFFR、SOFR−IORB、DXY；准备金表 WRESBAL、Fed 持有 T-bills、准备金/银行资产，用 `.liq-split` 分隔；卡片头右侧为五星评级 |
| 6 | 美债收益率曲线 | 列：指标 / 最新 / 上周 / 变化；行序固定：1M、3M、6M、1Y、2Y、5Y、10Y、30Y、2Y–10Y 利差、5Y–10Y 利差、10Y TIPS 实际收益率、10Y BEI；下方 `.liq-split` + 5 列 CDS 子表（期限 / 最新 / 上周 / 周变化 / 状态） |
| 7 | 信贷周期 | 列：指标 / 最新 / 上周 / 变化；行序固定：HY OAS、CCC 及以下 OAS、IG OAS、MOVE；下方 `.liq-split` + 5 列 CDS 子表（公司 / 最新 / 上周 / 变化 / 状态）；CDS 行序固定：英伟达、谷歌、Oracle、CDX IG、Apollo |
| 8 | 美元 / 日元利差套利监控 | 列：指标 / 最新 / 上周 / 变化；行序固定：美日 2Y 利差、美日 10Y 利差、USD/JPY 汇率、Carry 息差-汇率张力（状态行） |
| 9 | 页脚 | 计算口径 / 单位约定 / 数据来源 / 风险提示 / 标签说明与配色 |

「放水 / 收水判定」固定在所有区块最上方（结论优先），跨境 / 财政紧随其后；卡片间距 16px，使用与核心表相同的 `.liq-table` 样式；禁止把新指标塞回核心表。

### 硬性约定

- **官方单位**：金额 $B（百万美元序列 ÷1000）、利率 %、利差/变化 bp、比率变化 pp。
  禁止为对齐外部截图修改单位或公式（参考图曾把 `RRPONTSYD` 的 0.376 当成 376B）。
- **放水 / 收水判定**：由服务端 `buildLens()` 生成 `lens`，前端只渲染，禁止在浏览器重算阈值。
  - 数量方向：净流动性 4 周变化 > +$5B 放水、< −$5B 收水，准备金 vs $2.9T 只进文字；
  - 驱动源：WALCL>0 且 Bills>0 → 美联储扩表；TGA 4 周<0 → 财政释放；>0 → 财政抽水；RRP 下降 → 逆回购释放；
  - 资金价格：`SOFR−IORB` > +3bp（或 `SOFR−EFFR` > +5bp）偏紧、< −2bp 偏松，其余中性；
  - 信用传导：HY OAS 周变与 DXY 周变双降 → 顺畅、双升 → 受阻，其余分化；
  - 答案五档：有效放水（红）/ 数量放水 · 传导受阻（琥珀）/ 边际收水（绿）/ 数量收水 · 价格仍松（灰）/ 中性 / 混合（灰）；关键序列缺失输出「数据不足」，禁止硬编码。
- **净流动性按周三截面**：最新与上期均取 WALCL 的周三日期，RRP 取当日值，禁止用日频 RRP 的日期做“伪日度”最新值。
- **SOFR 精度**：核心表与 ticker 统一两位小数，禁止一位/两位混用。
- **同日对齐**：利差与比率只在两序列都有观测的同一天计算，禁止跨日相减。
- **红涨绿跌**：变化列、ticker、曲线末点、解读文字只按数值正负着色
  （涨 `#f87171`、跌 `#34d399`）；利好/利空由文字解读表达，不改变颜色。
- 每行数值后必须带观测日期 `(M/D)`，让读者知道 FRED 的发布滞后。
- 元素 id 与 JS 取值必须大小写完全一致（曾因 `asof`/`asOf` 误报「连接失败」）。
- **页面宽度与其余两页统一**：共用 `.wrap`（max-width 1440px、左右 28px），禁止给 `/liquidity` 单独加更窄的 `max-width`（曾限死 1100px 导致与波动率页错位）。
- 顶部两块与核心表同样遵循「最新值 / 上一期」两列 + 含义列，文本行允许没有数值（如 Buyback 期限分布），但必须有 `latestText` / `prevText`。
- 美元便利收益为状态行：最新列显示「已触发 / 未触发」，含义列给出 SOFR−EFFR 当前值与 >30bp 判定，不展示伪数值。
- Tail 必须标注「WI 以 DGS10 收盘近似」，不得展示为精确 when-issued。
- **收益率曲线口径**：名义收益率取 FRED `DGS1MO/3MO/6MO/1/2/5/10/30`；利差 = 同日 `DGS10 − DGS2` / `DGS10 − DGS5` ×100（bp）；BEI = 同日 `DGS10 − DFII10` 自算。2Y–10Y 变化为负标「牛平」、为正标「熊陡」。
- **信贷周期口径**：HY/IG OAS 由 FRED 百分数 ×100 显示为 bp；CCC OAS 保留 2 位小数百分数、变化用 bp；MOVE 取 Yahoo `^MOVE` 收盘，单位点（pt）。
- **CDS 数据口径**：**禁止人工录入历史或伪造数值**。美国主权 5Y 取 World Government Bonds 日度收盘、Oracle 5Y 取 Investing.com 日度收盘，均为数值行，状态列写「已接入」；周末重复值在服务端剔除，最新值取最近工作日。
- **CDS 自动估算**：英伟达 `IG OAS + 48bp − 0.8×NVDA 5日涨跌`，谷歌 `IG OAS − 12bp − 0.5×GOOGL 5日涨跌`，CDX IG `IG OAS − 34bp`，Apollo `round(IG×1.15 + (HY−IG)×0.25)`。行名**不得带「代理」后缀**（用户明确「把代理俩字删掉」），估算行状态列写「估算 · 口径」；`code` 必须显示 `AUTO_PROXY` 与完整公式，风险提示注明不是真实成交价。
- **CDS 失败回退**：估算所需的 IG/HY OAS 或个股日线缺失时，对应行回退 `❓` / 「待接入」，不得保留旧值伪装成实时。
- **5 列子表**：`.liq-table.cds-table` 首列宽 34%，中间列 14%/14%/16%，末列 18%；手机端 `min-width: 620px`，由 `.liq-table-wrap` 横向滚动，禁止撑破页面。
- **美日利差套利口径**：美日 2Y / 10Y 利差 = 同日 `DGS2/DGS10 − JGB 2Y/10Y` ×100（bp），变化用 bp；USD/JPY 用百分比周变（`%`），不得用 bp。
- **Carry 信号三档**：2Y 利差周变 ≤ −10bp 且 USD/JPY 周跌 ≥ 1% →「警惕拆仓」；利差与汇率周变均 ≥ 0 →「顺风套息」；其余「中性震荡」。「上周」列显示一周前状态，「变化」列给触发特征（利差收窄 + 日元升值 等），状态色按利好看红、利空看绿。
- **禁止伪造**：JGB 或 JPY 序列缺失时对应行回退 `❓`，信号不硬编码；页面文案称「日本财务省（MOF）日频 CSV」，不出现「代理」字样。

### 行点击展开（强制）

- **所有区块的指标行都可点击**（含顶部跨境 / 财政、收益率曲线、信贷周期与两张 CDS 子表）；选中行底色高亮 + 左侧 2px 蓝条 + 箭头旋转；再次点击收起。
- 每行带 `data-key` 与 `data-cols`（4 或 5）；展开区插在**当前行下方**，`colspan` 必须等于 `data-cols`，禁止硬编码 4。
- 展开区包含：
  1. 手写 SVG 历史曲线（折线 + 面积；FRED 只有单值，禁止伪蜡烛 K 线）；事件型 / `❓` 行无历史时显示「暂无免维护公开日度序列」说明，不显示空图；
  2. 有历史数据的行显示区间切换 3M / 6M / 1Y / 全部，默认 1Y；
  3. 四段说明：本次变化（动态）、指标含义、会导致什么、**对 QQQ 的影响**。
- **「对 QQQ 的影响」整行必须高亮**：浅蓝底 `rgba(56,189,248,.08)` + 左侧 2px 蓝条 + 蓝色标签，与其余三段明显区分。
- **图表交互必须与其余两页一致**：十字线 + 悬浮读数浮层（`.chart-tip`），鼠标移动即可横向滑动读数；`mousemove` 经 `requestAnimationFrame` 合并、`getBoundingClientRect` 缓存、同一数据点不重复重建浮层；触摸端 `touchmove` 横滑、`touchend` 收起。
- 浮层内容：日期 + 指标值，并显示相对前一观测点的变化（红涨绿跌）。
- 「对 QQQ 的影响」按本次变化方向取文案（`QQQ_IMPACT[key].up/down`），持平或数据缺失时给中性说明；禁止只写「利多/利空」而不给传导逻辑。
- 数据刷新后（10 分钟轮询）必须保持展开状态与所选区间；`allRows()` 汇总所有区块行，刷新后据此校验选中 key 是否仍存在。
- 历史数据随 `/api/liquidity` 内嵌返回（`hist: [{d,v}]`），禁止为图表新增独立接口。

### QQQ 叠加开关（强制）

- 开关固定放在顶栏 `#asof` 与刷新按钮之间（`#qqqToggle`），一次控制**所有展开图**，禁止逐图单独开关。
- 状态写入 `localStorage.liqOverlayQQQ`，`aria-pressed` 同步；刷新页面、10 分钟轮询后都必须保持开关与展开状态。
- **默认开启**：没有存储键时按开启处理；只有用户主动关闭（存储为 `'0'`）才保持关闭，禁止每次加载强制覆盖用户选择。
- QQQ 数据随 `/api/liquidity` 内嵌为 `qqq: [{d,v}]`（Yahoo 1 年日线，TTL 30 分钟），禁止新增接口。
- 口径为**当日涨跌**：每个交易日 `pct = (close_t / close_{t-1} - 1) * 100`，前收取**完整序列**的上一交易日，禁止用可视窗口首日当基准。
- 图上只叠加**累计涨跌红线**：`cum = (close / 当前可视窗口首日收盘 - 1) * 100`，切换 3M / 6M / 1Y / 全部时基准随窗口重算。无个股叠加时两条线 = 指标（蓝、左轴）+ QQQ 累计（红 `#f87171`、右轴）；有 CDS 个股叠加时三条线（详见下节）。
- 当日涨跌数字只进十字线浮层，**禁止再画当日金线、当日右轴或零轴**（用户明确「当日涨幅的k线不要了」）。
- 累计右轴刻度取 max / 中间 / min，右对齐；禁止把 QQQ 原始价格画到左轴。无个股叠加时刻度用红色；有 CDS 个股叠加时改用中性灰 `#94a3b8`，表示刻度服务于多条累计线。
- 有 QQQ 或 CDS 个股叠加时，图表右留白从 18px 扩到 64px；图例按存在情况标注指标、「QQQ 累计涨跌（右轴）」与个股「股价累计涨跌（右轴）」。
- 十字线浮层追加「QQQ：收盘价 ±x.xx%（当日） ±x.x%（累计）」，当日按红涨绿跌着色，累计固定红色。
- 关闭开关后 QQQ 红色累计线与 QQQ 图例必须移除；若该行有个股叠加，白线与右轴保留，刻度保持中性灰。上游失败 `qqq` 为空时开关可切换但不画线，不得报错。
- 切换区间（3M/6M/1Y/全部）只改变显示窗口；累计线基准随窗口重算，当日涨跌点含义不变。

### CDS 个股叠加（强制）

- 仅英伟达、谷歌、Oracle 三行叠加各自正股（`row.stockKey = nvda / googl / orcl`）；CDX IG、Apollo 无单一个股，禁止叠加。
- 个股日线随 `/api/liquidity` 内嵌为 `stocks: { nvda|googl|orcl: { label, hist: [{d,v}] } }`（Yahoo 1 年日线），禁止新增独立接口或前端直连 Yahoo。
- 口径与 QQQ 一致：`cum = (close / 当前可视窗口首日收盘 - 1) * 100`，切区间时基准重算；禁止把原始股价画到左轴。
- 个股线与 QQQ 共享右轴，域取两者累计值的并集；只有个股时右轴归个股使用。
- 线型固定为**白色实线**：`stroke:#fff`、`stroke-width:1.5`、`opacity:.9`；禁止使用虚线（用户明确「虚线不好看，换成实线」）。
- 个股线不受 QQQ 开关控制：关闭 QQQ 后白线仍显示。
- 图例标注「NVDA / GOOGL / ORCL 股价累计涨跌（右轴）」；十字线浮层追加个股收盘价、当日涨跌（红涨绿跌）与累计涨跌。
- 个股日线缺失时只隐藏白线与个股图例，CDS 与 QQQ 正常显示；不得报错或留空图。

## CTA 动量页（`/cta`）

自上而下：

| # | 区块 | 说明 |
|---|---|---|
| 1 | 跨资产趋势温度（`.cta-regime-card`） | 右上 regime 徽章 + 一句 regimeNote；四格统计：平均趋势分、方向分布（多/空/中性）、突破通道（20 日与 55 日）、宏观背景（HY OAS 与 10Y）；底部流向横幅 `#ctaFlowBanner`：权益 CTA（ES + NQ）5 日流向 + 信号 + QQQ 5 日涨跌 + 联动状态 |
| 2 | 品种信号表（`.cta-table`） | 7 列：品种（name + symbol · 资产类别）/ 最新收盘 + 日期 / 5 日涨跌 / 趋势分 + bias + MA20/60/120 箭头 / 有效仓位 + 买卖动作 + 驱动 / 年化波动 + 仓位权重 / 20 日突破 + 20 日高低点；7 行固定顺序：ES、NQ、ZB、CL、GC、DX、JPY |
| 3 | 页脚 | 计算口径 / 单位约定 / 数据来源 / 风险提示 / 标签说明与配色 |

### 硬性约定

- **服务端派生**：趋势分、bias、突破、ATR20、年化波动、波动权重、有效仓位、流向、买卖动作、驱动、QQQ 联动、avgTrendScore、regime 全部由 `lib/cta.js` 计算，前端禁止重算阈值。
- **趋势分与配色**：趋势做多（≥ +2）与向上突破标红 `#f87171`；趋势做空（≤ −2）与向下跌破标绿 `#34d399`；中性观望 / 区间震荡为灰。沿用 A 股涨红跌绿。
- **流向与配色**：买入动作 / 顺风助涨 / 回补托底标红，卖出动作 / 共振杀跌 / 被动压制标绿，观望 / 中性震荡为灰；有效仓位正负沿用同一涨跌色。5 日流向显示 3 位小数，`−0.00` 必须归一化为 `0.00`（不带负号）。
- **波动权重**：`clip(12 ÷ 年化波动率, 0.2, 1.5)`，显示两位小数并带 `×`；不得省略截断区间。
- **联动状态只给权益品种**：表格驱动列与展开区联动行仅对 ES / NQ 显示 regime 状态词；ZB / CL / GC / DX / JPY 只显示 1 日 / 5 日 QQQ 涨跌与相关性，禁止套用四象限状态。
- **行展开**：所有 7 个品种行可点击；展开区含收盘 + MA20/60/120 手写 SVG、3M/6M/1Y/全部区间（默认 1Y）、QQQ 累计涨跌右轴、十字线浮层与 10 格统计（有效仓位、5 日流向、买卖动作、驱动、距 MA20、距 MA60、MA20/MA60、ATR20、55 日突破、5 日涨跌/年化波动）。
- **触发位文案**：统计格下方输出「趋势触发位：MA20 x（再跌 y% 触及） · MA60 x」，收盘已越过均线时写「已低/已高 y% 触及」；不新增结构化字段，用已有 `ma20/ma60/distMa20Pct/distMa60Pct` 渲染。
- **移动端卡片布局（≤640px）**：CTA 表必须转卡片，禁止横向滚动。隐藏 `thead`，`.cta-table` 改 `display: block` 且 `min-width: 0`（覆盖流动性页的 560px 下限）；每个 `tr.liq-row` 用两列 grid，区域固定为 `name` / `price + chg` / `trend + vol` / `pos` / `bo` 五行；单元格标签由 `data-label` + `td::before` 渲染，品种格不显示标签；选中态铺在行上，详情行与 td 改 `display: block`。641px 以上保持 7 列表格。
- **QQQ 叠加默认开**：顶栏 `#qqqToggle` 控制全部展开图，状态写入 `localStorage.ctaOverlayQQQ`；没有存储键按开启处理，只有用户主动关闭才保持关闭。
- **QQQ 口径**：与流动性页一致，`cum = (close / 可视窗口首日收盘 - 1) × 100`，右轴共享；关闭后红线与 QQQ 图例移除。
- **期货换月**：页脚必须提示"Yahoo 连续合约非复权，换月跳空会污染均线与突破信号"，禁止把跳空包装成真实趋势。
- **不是真实持仓**：页面任何位置不得表述为 CTA 机构实际仓位；COT 周度数据未纳入，页脚注明为价格推导的方向与仓位代理。
- **禁止新增接口**：展开图数据随 `/api/cta` 内嵌返回（`items[].hist` 与 `qqq`），TTL 30 分钟，禁止前端直连 Yahoo。

## 纳指 ETF 页（`/etf`）

- **自动刷新（强制）**：页面按自然整点 15 分钟刻度自动拉取 `/api/etf`（每个 `:00/:15/:30/:45` 后 15 秒，避开服务端采集窗口）；返回 `stale`、缺少 `updatedAt` 或请求失败时每 10 秒重试最多 3 次；正常态状态灯文案为 `LIVE · 15 分钟更新`，页脚注明「每 15 分钟更新（09:00 起整点对齐）· 15 分钟缓存」。
- **旧开盘 / 收盘 / 实时预判展示保持原样（强制）**：三行预判不暂停、不折叠、不被快照覆盖；新口径预判只能放在旧预判下方新增模块，不得改写老逻辑。
- **溢价与 IOPV 展示**：卡片与表格「参考净值 IOPV」仅在真实实时 IOPV（`iopvSource` 为 `eastmoney` 或 `tencent`）时显示数值，表格副标题按来源标「东财 IOPV」或「腾讯 IOPV」；回退官方净值或缺失时显示 `—`，官方净值与「净值溢价」单独显示，不重复展示官方净值；存在质量告警（如 IOPV 缺失回退）时页面最下方（`</main>` 前）显示 `#etfQualityBanner` 警示条，卡片内保留质量小字；页面底部尾序固定为「… → `#globalGlossary` 口径说明 → `#etfAlgoDoc` V1/V2 实时预判算法说明 → `#etfQualityBanner` 数据质量提示」，`etf.js` 将质量提示移到 `main` 末尾后必须把 `#etfAlgoDoc` 插到其正前方，算法说明不得被口径说明或质量提示隔开；算法说明内部固定为「V1 / V2 算法步骤卡 → 昨日实测数据逐步代入计算说明（V1/V2 各一算例，桌面两列 / ≤880px 单列）→ 昨日整点结果表 → 对照结论」。
- **历史溢价图**：标题为「官方净值溢价（事后口径）」并带前视/滞后说明；`closeIopvPremHist` 累积点标注为上线后每日快照。
- **预判大模块位置与分区顺序（强制）**：旧默认页与五主题页统一为「① 今日预判与实时预判历史」顶层父模块（旧页 `#etfForecastModule`、主题页 `section#etfForecastModule.sfc-module.sfc-root` 由 `site-forecast.js` 自动插到主内容首位），置于主内容区最上方（错误横幅之后）；模块内自上而下固定为「共享预判组件 `#etfForecastMain.sfc-root`（V1 `①-1`、V2 `①-2`：三行预判表格 + 历史折线）→ V1 / V2 预判与现价差异对照（`#etfDiffBox` 动态节点 `#etfDiffCard`，`①-3`，默认折叠）→ 每日复盘（`#etfReviewBox` / `#etfReviewFold`，`①-4`，默认折叠；展开区内含三张标的复盘卡与分标的开盘 / 收盘区间预判 `#etfFcGrid`）」；② QQQ 三大稳健策略（`#qqqTop3StrategyBox` / `#qqqTop3StrategyThemeBox`，默认折叠，位于 ① 之后、③ 之前）、③ 中期选举走势对比（`#etfMidtermBox` / `#etfMidtermThemeBox`，默认折叠）与 ④ A 股纳指 ETF 全市场对比（`#etfPeersModule`）为 ① 之后的独立顶层折叠模块，不再嵌在预判模块内部。预判字段沿用精简结构：场景 / 带日期依据 / 方向判断箭头 / 三只 ETF 数值，不新增冗余列；方向判断列只显示红涨绿跌箭头（涨 `#f87171` / 跌 `#34d399` 对应主题 token），不输出文字或中性胶囊，每行必为涨或跌；桌面 6 列，`≤880px` 隐藏表头降为分组列表，无横向滚动条。五主题页预判模块 `#etfForecastModule` 内同步渲染共享 `etf-diff`（`#etfDiffThemeBox`，编号 `①-3`）与 `etf-review`（`#etfReviewThemeBox`，编号 `①-4`），与旧页同源。
- **实时预判历史区（`.sfc-history`，强制）**：位于预判表格下方，始终输出原生 `<details open>` 且默认展开，自动刷新重绘不得隐藏/重置展开状态；无数据时保留折叠区并显示「暂无历史记录，A 股交易日开盘后 10:00 起每半小时自动记录。」。展示内容为手写 SVG 折线图（横轴 `10:00 → 15:00` 整点+半点 11 槽正序，有收盘数据时追加「收盘」槽，09 点无数据已剔除），不展示倒序小时表格。折线图规则：同一张图中，**实线 + 圆点 = 各 ETF 预测价**（点位取该小时实时预判区间中枢 `adjLivePct`，缺失时取 `liveLowPct` / `liveHighPct` 均值），**虚线 + 菱形 = 各 ETF 实际收盘价**（版本无关共享解析：按标的合并本版本与另一版本当日非回退 `forecast.live.items[].anchor === 'close'` 且 `etfChgPct` 有效值，再逐标的回退 `etfs[].hist` 当日行，任一来源有值即绘制，V1/V2 均不得因本版本缺少 close 锚点丢弃尾段；预测折线的最后一段从最新已采集预测点连到「收盘」槽菱形并改为虚线，不另画全宽水平收盘参考线以免与预测线交叉干扰）；回退上一交易日（`isPreviousDay`/`fallback`）或历史日期 ≠ 快照交易日时禁用 live close，收盘价/前收盘改从 `etfs[].hist` 对应日期行及前一行计算，不误用当日实时收盘。预测线与收盘线统一使用各 ETF 识别色（国泰 `#38bdf8`、华夏 `#a78bfa`、纳指科技 `#f5b942`），红涨绿跌（`#f87171` / `#34d399`）仅用于涨跌数值文字，不得用于画线；误差使用独立配色：正误差橙黄 `#fbbf24`、负误差蓝色 `#60a5fa`，不得与涨跌红绿混用。价格口径：`价格 = 前收盘 × (1 + 涨跌幅 / 100)`（前收盘取 `etfs[].hist` 中严格早于 `liveHistory.tradeDate` 的最后一条 `v`，缺失时回退 `price / (1 + chgPct / 100)`），保留 3 位小数；误差 = 收盘 − 预测（价差 `收盘价 − 预测价` 与 pp `收盘涨跌 − 预测涨跌`，每个已采集时点均可计算）。日期标注：预判依据行 `.sfc-basis` 含 `YYYY-MM-DD`；历史 summary 显示历史日期（回退时追加「（上一交易日）」）与 `已记录 n/11`；x 轴两行刻度上行日期 `MM-DD`、下行 `HH:00`/`HH:30`/`收盘`（窄屏按宽度自适应抽稀文字并保证首尾可见）；图例 `<em>` 与圆点/收盘点 `<title>` 含完整日期；9 点前/当日无盘中小时时服务端 `liveHistory` 回退最近有数据交易日。展示要求：桌面端在预测点上方绘制预测价标签（标签居中且利用左留白不裁剪、同槽重叠自动错位、相邻槽不重叠），收盘价标签放在菱形右侧专用留白区（格式 `收盘价 简称` 如 `2.083 国泰纳指`）；窄屏（容器宽 < 560）隐藏静态标签；图例展示每只 ETF 最新预测价/涨跌/时点、收盘价/涨跌、误差（价格与 pp，正橙负蓝）；key 说明「实线 = 预测价、虚线 = 最后一段（最新预测 → 实际收盘价）、误差 + 橙 / − 蓝、线色区分 ETF、涨跌数值红涨绿跌、悬停查看预测 / 收盘 / 误差」；鼠标与触摸悬停自包含（rAF 合并 + 缓存 rect）按「预测 → 收盘 → 误差」顺序显示各小时 `预测 价格 涨跌% · 收盘 价格 涨跌% · 误差 ±价格 (±pp)`、收盘槽 `收盘 … · 误差 …`，缺失小时显示「未采集」不得补造或沿用数值；缺失小时不绘点、折线仅连接已采集时点。尺寸与字号约束：SVG viewBox 宽度随容器实际宽度 `max(280, 容器宽 - 28)`（不得封顶 1400），桌面高 320、移动端（容器宽 < 560）高 236；桌面宽容器不得放大字号。
- **V1 / V2 预判与现价差异对照（旧页 ④，默认折叠，强制）**：位于 `#etfForecastMain` 之下、`#etfReviewBox`（每日复盘，顺延为 ⑤）之上，宿主 `#etfDiffBox` 由共享 `public/etf-diff.js` 渲染为编号折叠节点 `#etfDiffCard`（摘要含胜者 pill、主场景平均偏差、平均 `|V2−V1|`、区间命中与行情时间；展开状态刷新后保持）。展开区固定为「图 0 实时预判点位 V1 / V2 折线对照（最上方）→ 3 张 KPI（当前更贴近现价 / 版本差异 / 区间命中）+ 分场景胜负 chip → 9 列对照表（标的 / 场景 / V1 预判 / V2 预判 / V2−V1 / 现价 / V1 偏差 / V2 偏差 / 更贴近现价；窄屏仅表格容器内横向滚动）→ 图 1 预判区间与现价对照 → 图 2 预判中枢偏差对照 + 悬停读数 + 口径脚注」。图 0 读取 `forecast.liveHistory` / `forecastV2.liveHistory` 逐整点/半点点位（过滤 09 点、按共享 `forecastSlotMinutes` 升序合并，缺失槽位保留槽位不补造、按 `live.hours` 索引对齐，标签走 `forecastSlotLabel`），按标的独立面板（纵轴为该标的预判 / 现价涨跌幅 %）：V1 实线 + 圆点、V2 虚线 + 菱形、现价涨跌幅水平虚线 + 右侧菱形；每面板头部直标代码名称、现价价格与涨跌幅（红涨绿跌）、最新 V1 / V2 及与现价绝对偏差 `(xxpp)`，右侧现价标注；**V1/V2 点位直标版本号 + 价格 + 涨跌幅（桌面槽位 > 6 时按 `labelStep = 2` 抽稀价格标注并保留偶数槽/末槽，窄屏 `W < 720` 按至多 4 个等距时点（含首尾，如 11 槽取 0/3/7/10）进一步抽稀，窄屏两行标签在纵向范围内按碰撞避让排布，单点热区/悬停仍覆盖整点与半点）**（点位价格 = `price / (1 + chgPct / 100) × (1 + pct / 100)` 保留 3 位小数，涨跌红涨绿跌；桌面 `W ≥ 720` 单行 `V1 ¥2.184 +1.84%`/`V2 ¥2.189 +2.05%`，窄屏 `W < 720` 两行 `V1 ¥2.184` / `+1.84%`，基线间距 13px，头部改两行：标题 + 右对齐现价 / 次行 V1·V2 汇总；标签按字符宽度与矩形碰撞自动避让且 `pointer-events: none` 不挡热区）；逐槽位热区悬停读数含代码名称、槽位标签（`HH:00`/`HH:30`）、V1、V2（百分比带换算价格）、`V2−V1`、现价、当前偏差与胜者。数据口径：核心 3 只 ETF × 开盘 / 收盘 / 实时三场景（实时取 `live.items`，缺失不出该行）；中枢优先 `adj*Pct` 否则区间中点；`V2−V1 = V2 中枢 − V1 中枢`；偏差 = `|中枢 − etf.chgPct|`，区间命中 = `lo ≤ chgPct ≤ hi`，逐行偏差四舍五入到 0.01pp 相等记持平；主结论优先按盘中实时预判平均绝对偏差判定（无实时退回收盘并标注「主判定」），文案明确为当前时点即时贴近度而非历史胜率。图 1 按 ETF 分组、每场景占 V1 / V2 两条独立泳道：左侧固定标注 V1 / V2，V1 区间 = 实心色带 + 圆点中枢，V2 区间 = 斜线纹理色带 + 菱形中枢，行间连线连接两中枢并直接标注带正负色的 `V2−V1` pp（窄屏隐藏数值标签保留形状/纹理/连线），现价用竖向虚线 + 菱形标记；图 2 每场景上下两条偏差条，同样带 V1 / V2 泳道标签，胜出条描边加粗、败者降透明度并在条末直标数值。配色只走 `etf-diff.css` 语义 token `--ed-v1 / --ed-v2 / --ed-spot / --ed-up / --ed-down`（默认映射 `--etp-*`，tqqq 单独覆盖），图表手写 SVG、viewBox 宽度随容器真实宽度自适应。
- **每日复盘（默认折叠，强制）**：唯一实现为共享 `public/etf-review.js` + `etf-review.css`（`window.EtfReview`），旧默认页宿主 `#etfReviewBox` 编号 `⑤`、五主题页宿主 `#etfReviewThemeBox` 编号 `①-4`，均渲染 `details#etfReviewFold.etp-fold.etp-node-fold.etf-rv-collapse` 且默认不带 `open`，仅显示标题/日期/依据/汇总 KPI 的 `summary` 折叠入口与展开/收起提示；点击后展开三张标的复盘卡片，自动刷新重绘不得丢失用户已展开状态（写回 `open`）。只展示已收盘交易日；每条 ETF 必须同时亮出实际收盘价（如 `¥2.090`）与收盘涨跌幅；除开盘复盘 chip 外，新增「实时预判」复盘行（`.rv-chip-live` + `.rv-live-tag`），展示收盘前最后盘中快照（`late` 优先）的预判区间 → 实收、收盘方向/区间命中与误差；无盘中快照时显示「盘中快照未捕获」，不补造。汇总徽标写「开盘预判 X/X · 实时预判 X/X」。分标的开盘 / 收盘区间预判（`.etf-rv-subcards` + `#etfFcGrid`）位于展开区 `.etf-rv-body` 的三张复盘卡之后（上虚线分隔），随 `<details>` 默认折叠、不另占常显区块；无复盘数据兜底分支同样并入展开区，`#etfFcGrid` 必须始终存在并渲染 `fc.items` 卡片。
- **资金流估算**：标题与面板文案标注「估算」，暂停日异常正净申购与不完整窗口有显式提示。
- **5 日杀溢价评估卡（`#etfKillCard`，旧预判下方、分析卡上方）**：整体为一个 `.kl-ov.etp-chart-scope` 块，顺序固定为：顶部口径 `.kl-top` → 共享堆积折线对照图 `#etfKillPremiumChart`（复用 `window.EtfStackChart` 溢价模式：核心 3 只 `513100/513300/159509` 纵向面板、各自动态溢价纵轴 + 共享日期横轴；时间轴 = 最近 5 个交易日实际动态溢价 ∪ 未来 5 个 A 股交易日预测 ∪ 最近 2 个历史锚点预测存档日期；实线 = 过去 5 日实际动态溢价、粗虚线 = 未来 5 日预测中位 q50、淡虚线 = 历史预测保留并逐日追加实际；逐点直标溢价 `xx.xx%` 与当日变动 `±x.xxpp`（红涨绿跌），悬停 tooltip 含本周预测 80% 区间 `q10–q90` 与历史预测实际偏差 pp，手机端紧凑标签交错排布）→ 提示「点击图中任意标的行展开 / 收起该标的明细（图1）」→ 3 份明细 `.kl-item.kl-detail[data-code]` 默认全部收起（`hidden`），点击图中任意标的行切换对应明细展开/收起（可多行同时展开，展开集合 `killOpenCodes` 刷新/重绘/缩放后保留，图中面板 `.is-open` 同步高亮），窗口尺寸变化防抖重绘。每份明细呈现：结论（逻辑回归通过样本外门控时显示「模型概率」`X%` + 80% 区间 + 置信度；未通过但历史类比样本 ≥5 时显示「历史回测概率（目标溢价 ≤xx.xx%）」`X%`（`backtestProb5d.pointEst`）+ 80% 区间 + 置信度 + 命中/样本数，并说明逻辑回归未过检原因；样本不足显示 `—` 与原因；当前溢价 ≤1% 显示「无溢价可杀」）；**概率结论必须换算为实际溢价目标（强制）**：目标溢价 = 当前动态溢价 − 触发阈值（默认 2.0pp），标题与结论写明「未来 5 个交易日溢价回落至 ≤xx.xx%（当前 xx.xx% − x.xpp）[的] [历史回测]概率约 X%」，不得只写「回落 ≥2.0pp」的 pp 口径（`Probability to Levels` 各档同样展示目标溢价水平）；当前动态溢价/近 120 日分位/近 5 日变动/纯溢价收敛价格压力（2.5pp 与 3.5pp）、近 5 日动态溢价路径、目标价位概率区 `Probability to Levels`（5 档 `targetMoves`：下探 1/2/3pp、上冲 3/5pp，显示目标溢价水平、触及占比与命中/样本数，并标注为样本内触及比例而非模型概率）、2–4 条驱动因子（压制/缓冲/信息）、历史相似场景（样本数、回落与强回落次数、最大/中位/P90 回撤 pp 与占当时溢价比例、最大上冲 pp 与比例、5 日后/最低/最高中位）+ 全部历史对照 + 近 5 日路径相似统计、触发/缓解条件与风险失效说明、上次 5 日前判断复盘（标注来源：逻辑回归/历史回测）与诊断行（逻辑回归与历史类比回测的样本、Brier/基线、ECE、方向命中、是否通过回测）。禁止再展示旧四情景「目标进度条」（10% 固定目标等）；旧预判/复盘不得被改写。
- **新增分析卡（旧预判下方独立区块 `#etfAnalyticsCard`）**：依次展示每只 ETF 的动态公允价值与误差带、动态溢价及与 IOPV 分歧警示、传导对齐（隔夜/期货/汇率/beta/对齐预期）、每日收益归因；显示「额度未获取」与模型估算声明，数据不足显示未获取原因，不得填 0 或改写旧预判区。
- **研究卡（`#etfResearchCard`，位于分析卡下方）**：展示每只 ETF 的条件历史统计（6 维度分组 × 1/5/20 日 Δ溢价中位数与下降占比）、逻辑回归状态（未通过样本外检验时只显示未通过原因与样本/准确率/基线，不显示概率数字；通过才显示概率）、滚动回测与预测评估（开盘/实时预判方向命中、区间覆盖、MAE、基线 MAE 与改善、杀溢价信号表现；<20 个交易日显示「样本不足，仅供参考」）、替代 ETF 对比与切换成本（费率未获取、假设成本 0.10%、159509 跨基准不可直接切换）；表格使用 `.rs-table-wrap` 横向滚动容器，不得撑破页面宽度。

## 响应式断点

| 断点 | 变化 |
|---|---|
| ≤1200px | `vol-cards` 3 列，`fng-hero` 收窄左栏 |
| ≤980px | `vol-grid`、`fng-hero` 单列，仪表盘居中 |
| ≤640px | `vol-cards` 2 列，`fng-compare` 2×2，`fng-chart` 降高到 132px |

**任何断点下 `documentElement.scrollWidth` 必须等于 `clientWidth`**，出现横向溢出即视为缺陷。

## 验收脚本要点

```js
// 卡片顺序
await page.$$eval('#volCards .vc-name', els => els.map(e => e.textContent.trim()));
// 期望 ["QQQ","SPY","VIX","VVIX","VXN","期限结构"]

// 情绪 tooltip
await page.$eval('#fngChart .chart-tip', el => ({
  shown: el.classList.contains('show'),
  accent: el.style.getPropertyValue('--tt-accent'),
  html: el.innerHTML,
}));
// 期望 html 含 tt-rated、<b>分数</b>、中文评级

// 横向溢出
await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
// 期望 0

// 五盏灯三层结构（/m5）
// 注意：明细可能有多行，每行一个 .light-detail，必须用 querySelectorAll
await page.$$eval('.light', els => els.map(e => ({
  badge: e.querySelector('.light-badge')?.textContent.trim(),
  value: e.querySelector('.light-value')?.textContent.trim(),
  details: [...e.querySelectorAll('.light-detail')].map(d => d.textContent.trim()),
})));
// 期望 5 项，每项 badge / value 非空、details 至少 1 条；
// 技术灯 1 的 details 必须含「明晚线」，宏观灯的 details 必须含「观测」
```

## 九紫离火页（`/lihuo`）

- 离火核心资产固定 8 只：NVDA（英伟达）/ SOXX（费城半导体）/ TSLA（特斯拉）/ SMH（半导体算力 ETF）/ META（Meta 视觉传媒）/ MSFT（微软云算力）/ GOOGL（谷歌 Alphabet）/ ANT（Anthropic，Claude 大模型，2026-11-19 纳斯达克上市）。
- 卡片网格用自适应列数（`auto-fit minmax(240px, 1fr)`），标题/均分/对比图标题按 `assets.length` 动态显示，不得写死「六大」；ANT 上市不足 20 个交易日时 20 日涨幅/相对 QQQ 显示 `--`，不补造历史。

## 纳指 ETF 全页编号节点与全市场对比节点

- 共享组件：节点标题/头部/编号统一由 `public/etf-node.js`（`window.EtfNode`）生成，禁止手写第二套 summary 结构；**禁止 `.etp-node-kind` 及「模块 / 子模块」字样**（层级用编号表达：`④` → `④-1`…）。
- 旧页 `/etf?theme=default` 与五主题页共享统一 ①–④ 顶层模块与父子层级：① 今日预判与实时预判历史（父模块 `#etfForecastModule`，内部 `①-1` 经典预判 V1、`①-2` 夜盘双擎 V2、`①-3` 差异对照、`①-4` 每日复盘）、② QQQ 三大稳健策略（`#qqqTop3StrategyBox`）、③ 中期选举走势对比（`#etfMidtermBox`）、④ A 股纳指 ETF 全市场对比（`#etfPeersModule`，内部 `④-1` 走势 / `④-2` 追赶 / `④-3` 未来一周含 `④-3-1` 预测结论、`④-3-2` 逐日列表含 `④-3-2-1` 区间图、`④-3-3` 更多统计 / `④-4` 汇总对比表）；旧页其余静态模块由共享折叠器按 DOM 顺序续编号 ⑤–⑬（⑤ verdict、⑥ kill、⑦ analytics、⑧ research、⑨ cards、⑩ compare、⑪ prem、⑫ flow、⑬ volume），`#etfAlgoDoc` 标 `data-no-fold`；旧页与主题页均由共享 `public/site-module-fold.js` 动态同步器包装折叠节点、`MutationObserver` + `window.SiteModuleFold.sync()` 在动态插入后重排编号并同步 `#etfPeersModule.dataset.nodePrefix=④`；`<main>` 挂 `.etp-chart-scope` 以复用 `--etp-*` / `--ui-chart-*` token；展开时由文档级捕获 `toggle` / `site:foldopen` 重绘隐藏图表（④ 展开时 `etf-peers.js` 按真实宽度重绘图表；`etf-diff.js` 展开同步阶段按真实宽度绘制三张 SVG；QQQ / 中期选举展开调用 `repaint()`）。禁止旧页或主题页手工静态编号、硬编码 `⑥/⑦/③`、渲染非折叠游离卡片或外部 `#etfWeekCard` 特例。
- **QQQ 三大稳健策略（②，默认折叠，强制）**：旧页宿主 `#qqqTop3StrategyBox`（位于 ① 预判折叠节点之后、③ 中期选举之前）与主题页宿主 `#qqqTop3StrategyThemeBox` 均为带 `data-fold-title/sub` 的顶层 `SECTION`，由共享折叠器统一包装为可折叠节点并编号 ②；组件共享 `public/qqq-top3-strategy.js` + `.css`（`window.SiteQqqTop3Strategy`）只渲染内部内容，不再输出 `⑥` 编号头 / `#qqqTop3StrategyCard` / 非折叠 `.q3s-theme-node`；数据 `/api/qqq-top3-strategy`（腾讯主源近期 900 根日 K，60 分钟缓存）；内容为三策略状态与下一交易日触发价卡（低吸区红 / 过热区绿高亮，卡片/策略胶囊可筛选，数据源显示腾讯 / 新浪 / Yahoo / 东方财富 / SQLite）+ 双视图手写 SVG（近期走势 6M/1Y/2Y，桌面 440px / 手机 300px，自适应 3–8 个时间刻度与横轴基线，默认全开 7 条指标线与右侧 6 条参考位，历史加减仓信号按 `date+action` 合并为单策略 `超趋/均线/海龟` 或 `2/3共振` / `3/3全共振` 单个标记（2 策略稍大三角、3 策略光环、标签按宽高错位并带细引线，禁止叠三角与压盖），图例按钮点击保留/去掉指标 + 策略筛选保留全部绘制但未选策略淡化至 0.15、公共基线（收盘/MA200）不淡化；共享 `ChartZoom`、rAF 悬停；图表标题下方、图例上方固定渲染「反弹 vs 反转」状态栏（`regime` 三态与确认/防守点位）；tooltip 顶部列当日触发策略与仓位变化（低吸区/过热区 + 当日仓位）、三策略状态并列，仅信号日附波段纪律柔和提示；近期样本周频净值与水下回撤 + 4 列统计 年化 / 最大回撤 / 年化÷回撤 / 跑赢年数）+ 自定义成本仓位计划（顶部共用规则说明、每策略计算公式与逐条 ✅/❌、成本纪律动态条件，`localStorage['__qqq_top3_cost_v1']`，MA200 门控线（×1）提示与当前共识（满仓/半仓计数）；条件卡下方紧凑「左侧防洗盘对照卡」（波段纪律 · 左侧防误杀）：永不清仓/仅 50%–100% 滚动/过热须多头排列 MA20 ≥ MA50、盈利 ≥ +2% 且站稳 MA200×1 减半/回踩前次止盈价 2% 或 ≤ MA20×0.985 或较成本 -5% 补满 + 只读本地禅动 QQQ 快照或 `/m5#m5ChandongSignal` 静态链接，零新增请求）+ 近期样本口径免责声明；不展示 2006–2010 / 2011 分段或长历史回测结论；配色走 `--q3s-*` token，涨红 `#f87171` / 跌绿 `#34d399`，桌面 1440×900 / 手机 390×844 无横向溢出。三策略口径（强制，2026-12-26）：左侧波段低买高卖引擎（永不清仓，50%–100% 滚动做 T）；超级趋势 MA20 ± ATR(7) 波动率通道（上轨 MA20 + 1.5×ATR 过热减半、下轨 MA20 − 1.1×ATR 低吸补满，区间滞回）；50-20 均线正乖离过热（收盘 ≥ MA20×1.026 且 ≥ MA50×1.028）/ 负乖离超卖（收盘 ≤ MA20×0.982 或 ≤ MA50×0.98）；海龟 10H/5L（收盘 > 前 10 日高且 ≥ MA20×1.022 过热 / 收盘 < 前 5 日低且 ≤ MA20×0.988 低吸，无周度检查与 ATR 止损）；共用仓位门控为过热减半须多头排列 MA20 ≥ MA50、盈利 ≥ +2% 且收盘 ≥ MA200×1.0、低吸补满须低于前次止盈价 2% 或收盘 ≤ MA20×0.985 或较持仓成本 ≤ -5%、目标仓位仅 50% / 100%；`params` 暴露 `supertrend.{multiplier=1.5,lowerMultiplier=1.1}`、`ma.{overheatShort=1.026,overheatLong=1.028,oversoldShort=0.982,oversoldLong=0.98}`、`turtle.{overheatMa20=1.022,oversoldMa20=0.988}`、`profitGate.{minProfitPct=0.02,ma200Guard=1.0,reentryDiscount=0.98,deepOversoldMul=0.985}`，服务端 `rules` / `positionPlan.sharedFormula` 为文案单一来源，前端仓位计划与左侧纪律展示 MA20 ≥ MA50 多头排列检查，缓存键 `qqq-top3-strategy-v7`。
- **中期选举走势对比（③，默认折叠）**：旧页宿主 `#etfMidtermBox` 与主题页宿主 `#etfMidtermThemeBox` 均为带 `data-fold-title/sub` 的顶层 `SECTION`，由共享折叠器统一包装为可折叠节点并编号 ③（位于 ② QQQ 之后、④ 全市场对比之前）；组件共享 `public/etf-midterm.js` 只渲染内部内容，不再输出 `⑦` 编号 / `#etfMidtermCard` / 非折叠 `.mt-theme-node`；主题页 `mountTheme()` 优先插入 QQQ 外层折叠节点之后并调用 `SiteModuleFold.sync()`；数据 `/api/etf-midterm`（12h 缓存）；展开区自上而下为标题/说明 + 完整走势/同期对比分段切换 → QQQ / 标普 500 多选 chip（默认双选、至少保留一个）+ 口径提示 → 图例（色条 + 名称 + 关键数值）→ 图表区（共享 `ChartZoom` 工具栏「横轴缩放 / 纵轴缩放 + − 重置 ×N」+ 手写 SVG 归一化折线 + 持久底部 `UIKit.mountTimeBrush` 时间轴刷选带）→ 悬停读数条（`.mt-rd-*` 胶囊颜色高亮）→ 选中标的统计卡（2026 最新/回撤、2018 低点回撤/修复、2026 状态）→ 脚注（选举日基准收盘 + 「D+0 为选举日。回撤以选后高点为基准，修复用时从低点起按自然日计。」）。折线图：各自选举日收盘 = 100，横轴选后交易日 `D+0…`，2026 实线 / 2018 线、标普 500 虚线；**每个已选标的**都标注 2018 低点「回撤 -x.xx%」与修复点「修复所有跌幅，共 N 天」（各带日期与点位两行、线色区分）及 2026 末端「点位 点 · 较选举日 ±x.xx%」（含标普 500），标签/标注/跨类零重叠（`estTextW` 估算宽度 + 按 y 推开 + 跨类避让 + `.mt-leader` 虚线引线）；缩放/刷选后按可见区间重算刻度、y 值域、热区、十字线与标注；宿主带 `.etp-chart-scope` 继承 `etf-peers.css` 的 `--etp-*` 主题 token。
- 旧页与主题页 `#etfPeersModule`（④）内部通过 `EtfNode.deriveIdx` 随父前缀派生：④-1 近 250 日走势 `#etpChartFold`、④-2 多标的追赶 `#etpProjectFold`、④-3 未来一周 `#etpWeekModuleFold`（含 ④-3-1 预测结论 `#etpWeekOutlook`（点位对照图随结论常显）、④-3-2 逐日列表 `#etpWeekTableCard` 含 ④-3-2-1 区间图 `#etpWeekChartFold`、④-3-3 更多统计 `#etpWeekMore`）、④-4 汇总对比表 `#etpTableFold`，为同级节点卡，全部默认收起；未来一周统一在 `#etfPeersModule` 内，不再有页面级 `#etfWeekCard` 外部特例，`#etpWeekForecast` 为 `#etpProject` 之后的兄弟容器。
- 每个 summary 必须含编号徽标 `.etp-node-idx`、标题 `.etp-node-title`、可选 pill/次行 `.etp-node-sub`；折叠节点另含状态提示 `.etp-fold-hint` 与箭头 `.etp-fold-caret`，静态节点不含提示/箭头。收起态使用虚线边框 + 中性徽标/提示，展开态与静态常显态使用 `--etp-accent` 实线边框 + 左 3px 强调条 + 强调浅底 summary + 实心强调徽标；颜色只读 `--etp-*` token，五风格与旧页浅色主题对比度 ≥ 4.5。
- 所有节点展开状态持久化：全市场对比由模块根节点捕获 `toggle` 同步 `chartFoldOpen / projectFoldOpen / weekModuleOpen / outlookOpen / weekTableOpen / weekChartOpen / weekMoreOpen / tableBlockOpen` 并回写模板；排序/定时刷新/重绘后保持；图表节点重新展开时重绘按真实容器宽度排版（`repaintEtfPeers` / 页面文档级重绘回调）。

## 其他旧页 Top 模块编号折叠

- 7 个折叠非 ETF 旧页（`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo`；`/ashare` 为 `section[data-no-fold]` 嵌入页不参与折叠）与 ETF 旧页 `/etf?theme=default` 的顶层模块均由共享 `public/site-module-fold.js` 动态同步器自动包装为 `.etp-fold.etp-node-fold.site-fold-node` 编号折叠节点（`data-no-fold` 显式排除）；同步器按 DOM 顺序重排编号并可通过 `window.SiteModuleFold.sync()` / `MutationObserver` 在动态模块插入后立即重排；Tab 首次打开时首个模块默认展开并自动展开第二个模块，其余默认收起；折叠/展开统一使用 `EtfNode.animateFold` 默认动效，展开后用 `site:moduleexpand` 同步重绘隐藏图表；用户展开某模块后，下个兄弟模块默认自动展开，父模块展开后其第一个子模块也自动展开；用户收起模块后，同层下个兄弟模块自动展开（自动目标不再级联）。
- 模块编号按 DOM 顺序 `①…` 生成，标题优先读取 `data-fold-title` 否则取 section 首个 `h2`；单卡 section 隐藏 body 内重复原副标题/标题块并保留右侧控件，容器型 section 保留子卡片标题；`#globalGlossary` 词典与 `#etfAlgoDoc` 不参与模块折叠；页面 hash 锚点指向折叠内模块时自动展开并滚动；所有非 iframe Tab（`/etf`、五主题页、`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo`）顶层模块必须具备编号与折叠，桌面 1440×900 与手机 390×844 均无横向溢出。
