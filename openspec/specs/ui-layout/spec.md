# 页面布局与图表交互规范

## 目的

固定波动率页（`/`）、M5+ 策略页（`/m5`）与全球流动性页（`/liquidity`）的区块顺序、信息层级与图表悬停行为，避免后续改动再次把主次颠倒或退化成"只有数字没有语义"。

## 导航（强制）

三页共用同一条顶部导航，顺序固定：

```
波动率（/） → M5+ 策略（/m5） → 全球流动性（/liquidity）
```

当前页必须带 `class="active"`。新增页面插在尾部，禁止调整已有顺序。

## 区块顺序（强制）

波动率页（`/`）自上而下必须是：

| # | 区块 | 说明 |
|---|---|---|
| 1 | `fng-hero` | CNN 情绪仪表盘 + 近 120 天走势 + 历史对比条 |
| 2 | `overlay-card` | VIX × QQQ 双轴叠加 |
| 3 | `vol-cards` | QQQ / SPY / VIX / VVIX / VXN / 期限结构 |
| 4 | `vol-grid` ×2 | VIX 日内 + 期限结构；QQQ + SPY 分钟图 |
| 5 | `alerts-card` / `rules-card` / `footer` | 告警、规则、说明 |

**理由**：情绪 → 趋势印证 → 关键报价 → 明细，符合"先看结论再看过程"的阅读习惯。

禁止调整 1–3 的相对顺序，除非同时更新本规范。

## 站点品牌标识

三页（`/`、`/m5`、`/liquidity`）顶栏必须共用同一套品牌标识，禁止各页手写 SVG 方块：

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
| 1 | 顶部 ticker | 净流动性 / DXY / 准备金 / SOFR，四项内联 |
| 2 | 跨境美元流动性 | 列：指标 / 最新 / 上周 / 变化；行序固定：3M EURIBOR、欧美 3M 短端利差、美元便利收益 Convenience Yield |
| 3 | 财政期限调节 · 买长卖短 | 列：指标 / 最新 / 上一次 / 含义；行序固定：长端 Buyback 实际回购规模、Buyback 期限分布、10Y 拍卖 Tail、10Y 拍卖 Indirect Bids |
| 4 | 核心表 + 准备金表 | 指标 / 最新 / 上周 / 变化；核心表 WALCL、TGA、净流动性、SOFR、SOFR−EFFR、SOFR−IORB、DXY；准备金表 WRESBAL、Fed 持有 T-bills、准备金/银行资产，用 `.liq-split` 分隔；卡片头右侧为五星评级 |
| 5 | 美债收益率曲线 | 列：指标 / 最新 / 上周 / 变化；行序固定：1M、3M、6M、1Y、2Y、5Y、10Y、30Y、2Y–10Y 利差、5Y–10Y 利差、10Y TIPS 实际收益率、10Y BEI；下方 `.liq-split` + 5 列 CDS 子表（期限 / 最新 / 上周 / 周变化 / 状态） |
| 6 | 信贷周期 | 列：指标 / 最新 / 上周 / 变化；行序固定：HY OAS、CCC 及以下 OAS、IG OAS、MOVE；下方 `.liq-split` + 5 列 CDS 子表（公司 / 最新 / 上周 / 变化 / 状态）；CDS 行序固定：英伟达、谷歌、Oracle、CDX IG、Apollo |
| 7 | 页脚 | 计算口径 / 单位约定 / 数据来源 / 风险提示 |

前两块（跨境 / 财政）固定在最上方，卡片间距 16px，使用与核心表相同的 `.liq-table` 样式；禁止把新指标塞回核心表。

### 硬性约定

- **官方单位**：金额 $B（百万美元序列 ÷1000）、利率 %、利差/变化 bp、比率变化 pp。
  禁止为对齐外部截图修改单位或公式（参考图曾把 `RRPONTSYD` 的 0.376 当成 376B）。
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
