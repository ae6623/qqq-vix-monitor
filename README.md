# QQQ / VIX 波动率与策略监控台

> 一个零依赖的 Node.js 全站监控台：从美股波动率、M5+ 仓位策略，到纳指先行、ETF 溢价/申赎、机构持仓与新闻、全球流动性、CTA、大宗商品、美联储路径、美债回购与九紫离火，全部放在一组页面里。

[![Release](https://img.shields.io/badge/release-v1.2.0-22c55e)](https://github.com/ae6623/qqq-vix-monitor/releases)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-online-22c55e)](https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP)

**在线体验** → https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP

---

## 全站模块一览

| # | 模块 | 路由 | 回答的问题 |
|---|---|---|---|
| 1 | 纳指 ETF 监控 | `/etf` | 513100 / 513300 / 159509 溢价多高？未来 5 日杀溢价概率多大？ |
| 2 | 策略与风控（M5+） | `/m5` | 波动率告警亮了几条？现在该拿多少仓位？五个灯里几个亮着？ |
| 3 | 波动率与情绪 | `/vol` | 现在市场有多怕？波动率风险与金融/AI 动态指向哪边？ |
| 4 | 纳指先行与结构 | `/leading` | 半导体、Mag7、广度与风格因子是否支持 QQQ 继续走强？ |
| 5 | 资金流与仓位 | `/flows` | CTA 在做多还是做空？CFTC 资管与对冲基金仓位如何？ |
| 6 | 美元流动性与利率 | `/liquidity` | 美联储放水还是收水？路径与双重使命、收益率曲线、信用、日元套息、美债回购如何？ |
| 7 | 宏观大宗定价 | `/commodities` | 原油/黄金/白银/铜如何给纳指定价？ |
| 8 | 九紫离火 | `/lihuo` | 水命 × 离火运的干支择日与离火核心资产强弱（命理研究模块） |

> 2026-12-22 起旧路由兼容：`/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks`（302 保留 query）。

顶部导航由共享组件 [public/site-header.css](./public/site-header.css)（DOM 由 `nav.js` / `theme-chrome.js` 渲染）统一控制，页脚、置顶条、页内导航与图表分别由 `SiteFooter` / `SitePinBanner` / `SitePageRail` / `SiteChart` 共享组件渲染；支持跨页面携带 `?sharecode=`。

---

## 模块介绍与截图

以下截图均为本机 1440×900 真实页面采集（`docs/screenshots/`）。

### 1. 纳指 ETF 监控（`/etf`）

![纳指 ETF 监控](./docs/screenshots/04-nasdaq-etf.png)

- **三只场内 QDII 纳指 ETF**：国泰 513100、华夏 513300、景顺纳指科技 159509
- **综合判定**：场内溢价风险、申赎额度与套利、场内资金拥挤度、相对 QQQ 20 日偏离
- **三行预判与每日复盘**：开盘 / 收盘 / 实时预判以场景×标的表格呈现；每日复盘展示真实收盘价、方向/区间命中与误差，并单列实时预判复盘
- **历史与资金流**：三只 ETF 归一化走势、官方净值溢价（事后口径）历史、场内净申购/赎回资金流估算、成交拥挤度与申赎/限购/暂停状态
- **5 日杀溢价评估卡**：防前视动态公允价值口径；逻辑回归通过样本外门控时输出模型概率，未通过时改用历史类比回测概率（80% 区间 + 置信度 + 滚动 Brier/ECE）
- **多源容错**：东财 → 腾讯 / 新浪 / FRED / Yahoo / 本地 SQLite 缓存逐级兜底，实时 IOPV 与官方净值口径严格分离、不编造数据

### 2. 策略与风控（`/m5`）

![M5+ 策略看板](./docs/screenshots/02-m5-strategy.png)

- **波动率核心告警摘要**：盘前风控告警（当前触发与最近记录，链接到 `/vol#volAlerts`）
- **五维信号灯**：2 技术灯（价格 vs 200 日均线、30 日年化波动）+ 3 宏观灯（DFF 63 日变化、BAA 利差 63 日变化、DFII10 63 日变化）
- **五档仓位**：从进攻、顺势持股到左侧试仓、彻底防守，输出目标配置（QQQ / TQQQ / SGOV 权重）
- **左侧试仓共振**：QQQ 反弹 + CNN 极度恐慌 + VIX 期限正价差，三项共振触发档位 4 试仓
- **收盘核对清单与自动价位**：QQQ / TQQQ / SGOV 买入卖出触发价、利润安全池、再平衡规则
- **模拟账本**：净值曲线与安全池变化，30 分钟定时刷新

### 3. 波动率与情绪（`/vol`）

![波动率总览](./docs/screenshots/01-volatility-overview.png)

- **四维风控判定**：一眼给出当前波动率风险状态与操作提示
- **CNN Fear & Greed**：仪表盘 + 近 120 天走势，悬停显示「分数 + 中文评级」并按评级着色
- **VIX × QQQ 双轴叠加**：VIX 抬升通常对应 QQQ 回落，快速识别背离
- **关键报价卡**：QQQ / SPY / VIX / VVIX / VXN / 期限结构
- **分钟级图表**：VIX 日内走势、VIX9D→VIX→VIX3M→VIX6M 期限曲线、QQQ / SPY 分钟内价格与成交量
- **告警规则**：VIX 急涨、绝对水平、期限倒挂、高位回落放量反弹
- **最新金融与 AI 动态（36 条）**：多源 RSS/Atom 聚合，中文标题与摘要、原文长正文，点击就地展开，翻译失败自动自愈补译

### 4. 纳指先行与结构（`/leading`）

![纳指先行监控](./docs/screenshots/03-leading-monitor.png)

- **QQQ 趋势先行预判**：四维先行指标综合判定
- **半导体先锋**：SOXX（1x）与 SOXL（3x）联动专项监控，含波动损耗与领先相关性
- **科技七巨头（Mag7）趋势站位**：纳指权重核心结构动量
- **内部广度、跨市场先行与估值压制**：QQQE / IWM / XLY / XLP / TLT / HYG / LQD / 铜金 / 实际利率等交叉验证
- **机构风格与 Smart Money 因子轮动**：进攻/防御、动量、质量、AI 主题等风格监控（点击展开历史走势与 QQQ 叠加）

### 5. 资金流与仓位（`/flows`）

![CTA 动量监控](./docs/screenshots/07-cta-momentum.png)

- **CTA 做多/做空趋势综合判定**：四维指标综合打分
- **跨资产趋势温度**：股指 / 利率 / 商品 / 外汇
- **7 品种信号**：趋势分、突破通道、波动目标仓位、1/5 日流向、买卖动作与驱动归因
- **CFTC 官方周度持仓**：华尔街机构真实持仓（资管 vs 对冲基金）近 55 周，点击展开 52 周对冲基金净头寸与 QQQ 叠加

### 6. 美元流动性与利率（`/liquidity`）

![全球流动性](./docs/screenshots/06-global-liquidity.png)

- **美联储放水/收水四层判定**：数量（资产负债表与回购）→ 驱动 → 价格 → 传导
- **指标行展开**：点击任意指标展开历史曲线与变化解读，顶栏可开关 QQQ 逐日/累计叠加
- **美债收益率曲线**：名义 / 实际 / 通胀曲线
- **信贷周期**：信用利差与利率波动率（含 CDS 公开源与自动代理估算）
- **美元/日元利差套利**：美日 2Y/10Y 利差、USD/JPY 与顺风套息/中性震荡/警惕拆仓信号
- **跨境美元流动性与财政期限调节**：欧美短端、离岸美元溢价、财政部 Buyback 与 10Y 拍卖
- **美联储路径与双重使命**：降息/加息政策路径预判、ZQ=F 期货定价与短端预期曲线、双重使命明细
- **美债回购与长端托底**：传导逻辑、长端托底综合判定、基差套利利差、累计买回 vs QQQ、期限桶统计、近期操作明细

### 7. 宏观大宗定价（`/commodities`）

![大宗商品](./docs/screenshots/08-commodities.png)

- **对纳指的宏观定价**：通胀 / 避险 / 景气四维锚
- **跨资产归一化走势对比**：原油、黄金、白银、铜等区间累计涨跌
- **跨品种价差与裂解利润**：金银比、金油比、铜金比、Brent−WTI、3-2-1 裂解价差，含 2 年分位与 Z-Score
- **监控表**：1D/5D/20D/YTD、14 日 RSI、52 周区间与 QQQ 相关性

### 8. 九紫离火（`/lihuo`）

![九紫离火](./docs/screenshots/11-lihuo.png)

- **九紫离火 × 五行强弱趋势**：水·木·金·火·土趋势图与五角星雷达图
- **四维断卦总览**：水命（坎水）× 离火运（离卦）今日水火既济判定与命理量化分析
- **阴历干支与择时**：今日农历、黄道吉日、水命交易吉时
- **离火核心资产（8 只）**：NVDA / SOXX / TSLA / SMH / META / MSFT / GOOGL / ANT（Anthropic）强度卡片可展开 K 线（含均线与逐日离火分），以及归一化强弱对比
- 命理模块仅作研究与娱乐参考，不构成任何投资建议

---

## 快速开始

环境要求：**Node.js 22+**（用到内置 `node:sqlite`，零第三方依赖，无需 `npm install`）。

```bash
git clone https://github.com/ae6623/qqq-vix-monitor.git
cd qqq-vix-monitor
node server.js
```

打开 http://127.0.0.1:8787/ 即可（根路径自动跳转到纳指 ETF，波动率页走 `/vol`）。

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口（平台注入的同名变量优先于 `.env`） |
| `HOST` | `0.0.0.0` | 监听地址 |
| `HTTPS_PROXY` | 空（直连） | 可选。仅访问受限网络时设置；配置后先走代理，失败自动回退直连 |
| `FRED_API_KEY` | 内置只读 key | 可选。覆盖 FRED 默认 key |

> 首次启动会从 `data/seed/` 复制一份真实数据基线（缺失才复制，不覆盖），页面立刻有数据可看。之后所有请求走内存 + SQLite 缓存，毫秒级响应。

### 内置种子数据（初次构建兜底）

仓库自带 `data/seed/` —— 一份抓取于 **2026-12-11** 的真实数据快照，共约 936KB：

| 文件 | 内容 |
|---|---|
| `base.db` | SQLite 基线（波动率快照 + 情绪指数 + QQQ/SPY/^VIX 各约 500 个交易日） |
| `raw-yahoo-*.txt` | QQQ / TQQQ / SGOV 2 年日线原始 JSON |
| `raw-fred-*.txt` | DFF / BAA10Y / DFII10 序列 CSV |
| `vol/*.json` | 波动率快照、情绪指数、叠加图逐日收盘价 |

**为什么需要**：上游首次拉取可能失败（Yahoo 429、网络不通、代理没配）。有种子兜底时，页面仍渲染真实数据，而不是空白或假数据。

启动时 `lib/seed.js` 检查运行时文件，**缺失才复制，存在绝不覆盖**：

```bash
# 删掉数据库重启 → 自动拿回种子基线
rm data/dashboard.db && node server.js
```

种子文件本身不会被运行时改动（mtime 保持不变），可以直接当回归基线。细节见 [`data/seed/README.md`](./data/seed/README.md)。

### 配置与跨部署持久化

页面右上角「设置」可配置数据源凭据（FRED / Treasury）、翻译服务（百度翻译 APPID / 密钥）与运行参数（PORT / HOST / HTTPS_PROXY）。保存时按分组写入运行实例的 SQLite（`app-config`）、本地 `.env` 与历史快照；这些文件都在 `.gitignore` 中，**重新部署按仓库重建容器/文件系统后会被清空**（`data/seed/base.db` 不包含配置）。密钥不应提交进仓库，跨部署请任选：

1. **平台环境变量**（云端长期部署推荐）：在部署平台设置同名环境变量（如 `BAIDU_TRANSLATE_APPID`、`BAIDU_TRANSLATE_SECRET`、`FRED_API_KEY`），实例启动即可读取，且自动恢复不会覆盖已有值。
2. **本浏览器自动备份恢复**：设置面板打开/保存时会把当前非空配置备份到当前浏览器 `localStorage`（仅同源本浏览器可见，不提交仓库、不发第三方）。新部署后在同一浏览器打开页面，会自动恢复服务端缺失的**非重启项**（数据源凭据 / 翻译服务），并在下次打开设置面板时提示恢复条目数；端口等需重启项不自动恢复，已有值不覆盖。清空某项并保存会同步移除备份，不会被错误恢复。
3. **导出 / 导入备份文件**：设置面板底部「导出备份」下载 `luoyu-config-backup-YYYYMMDD.json`（含明文密钥，勿分享或提交仓库）；「导入备份」选择该 JSON，按配置 schema 过滤后整包保存，含需重启项时走原有重启验证/失败回滚流程，可用于跨浏览器或跨设备迁移。

保存需重启配置时可网页触发服务自重启（失败自动回滚）。

---

## 架构

### 系统架构图

![系统架构图](./docs/assets/architecture.svg)

- **① 浏览器层**：11 个旧页（`html[data-theme]` + `themes.css`）与 5 个五风格主题页（`public/etf-themed/v1..v5.html`），共 16 页；全部加载同一套共享配置与组件。
- **② 共享配置与组件层**：`site-config.js`（含 `ANALYTICS_MODULES` 点分模块映射）、`site-header.css`、`site-settings.{js,css}`、`site-footer.{js,css}`、`site-analytics.js`、`site-forecast.{js,css}`、`pin-banner.{js,css}`、`page-rail.{js,css}`、`site-chart.{js,css}`、`themes.css`、`ui-kit.js`，单一来源，禁止逐页复制常量或重复实现。
- **③ 数据入口**：旧页 / 主题页走 `/api/*` JSON；五风格主题页同时通过 `/data/public_etf.json | public_vol.json | public_m5.json` 数据桥读取同一份缓存（只读，不触发上游）；全站埋点以 `POST /api/analytics/collect` 批量上报（`sendBeacon`/`fetch keepalive`）。
- **④ 服务端分层**：Node.js 原生 `http`，零框架、CommonJS；`server.js` 仅做入口装配、重启握手与监听；`server/routes/*` 按运维 / 波动率-M5 / 市场数据 / 页面分组路由（保持原匹配顺序），`server/middleware.js` 提供响应、ETag、静态文件与 JSON 缓存路由工厂，`server/scheduler.js` 编排启动预热与定时刷新，`server/html-shell.js` 为旧页注入公共 `<link>`/`<script>`；`lib/m5-state.js` 独立承载 M5 状态构建与抓取解析；自然刻度定时调度、配置读写 / 备份 / 自重启回滚、埋点采集与统计接口均按原契约保留。
- **⑤ 业务模块层**：`lib/*` 按职责分为波动率与情绪、纳指先行与 ETF、宏观与机构、利率与大宗、基础设施（含 `lib/analytics.js` 埋点内存缓存与 30 秒异步落库）五组（见图中模块清单）。
- **⑥ 持久化与上游**：SQLite `data/dashboard.db`（`kv` / `daily_closes` / `daily_meta` / `analytics_*` 7 张埋点表）、`data/state-cache.json`、只读基线 `data/seed/`；外部数据源全部经 `lib/api-cache.js` 访问。

### 数据流转与工作流

![数据流转与工作流](./docs/assets/data-flow.svg)

**一次数据请求（前后端交互）**：

1. 浏览器（页面 JS / 共享组件 / 主题页 `theme-chrome`）发起 `GET /api/*`（可带 `?refresh=1`；`token` / `sharecode` 随请求）。
2. `server/routes/*` 路由调用 `lib/api-cache.js` 的 `cache.get(key, ttl, loader, { force, token })`（或经 `server/middleware.js` 的 `createCachedJsonRoute` 封装），**禁止在请求处理函数内直连上游**。
3. 依次查 L1 内存（µs）→ L2 SQLite（ms）；命中直接返回，过期先返回旧值并后台刷新（stale-while-revalidate）。
4. 未命中 / 过期 / `force` → 调用对应 `lib/*` 模块的 `loader()`；同一 key 并发请求共享一个 Promise（single-flight）。
5. `lib/*` 采集并派生（快照 / 预判 / 全市场对比 / Mag7 均线等），需要时访问上游（腾讯日 K 走共享串行队列）；上游失败则保留旧数据并标记 `stale: true`，不抛 500。
6. 结果写回 L1 + L2（`at` 写入真实时间戳），再经 `server/middleware.js` 以 JSON 返回；页面渲染 KPI / 表格 / `SiteChart`，`SitePinBanner` 读 `/api/state`。
7. 五风格主题页不直连上游：`/data/public_*.json` → `lib/etf-pack-feed.js` 直接读取同一份缓存快照 → `live-adapter.js` 注入交付包；`EtfPackCache` 用 `sessionStorage` 缓存 5 分钟并在旧页空闲时预取。
8. 埋点链路独立于行情缓存：`SiteAnalytics` 队列满 30 条或 4 秒（离开页面用 `sendBeacon`）→ `POST /api/analytics/collect` 只写 `lib/analytics.js` 内存桶 → 每 30 秒交换快照单事务批量 upsert 到 SQLite `analytics_*` 7 张表（失败并回内存）→ `GET /api/analytics/count` 汇总累计 PV/UV、近 5 分钟在线、模块 CTR 与主题排行供共享页脚渲染，`GET /api/analytics/summary` 支持按日时间序列、页面流转与明细查询。

**关键工作流**：

| 工作流 | 触发 | 流程 |
|---|---|---|
| 手动刷新 | 旧页 `#refreshBtn` / 主题页 `#tcRefreshBtn` | 旧页 `load(true)` → `/api/…?refresh=1` 强制回源；主题页 `refreshAll()` → 交付包刷新 / `loadLiveEtfData` → `refreshEtfForecast(true)` → `refreshEtfPeers(true)` → `EtfPackCache.fetchApi({force:true})` → 行情轮播 |
| 定时调度与预热 | `server/scheduler.js` + `lib/schedule.js` | `scheduleAligned(refreshEtf, 15min)` 自 09:00 起整点对齐刷新并写 SQLite slot；启动预热分阶段恢复 SQLite / 各模块快照，**不带 `force`** 回源避免 Yahoo 429；埋点 30 秒 `setInterval` 异步刷库 + 进程退出同步兜底 |
| 埋点采集与统计 | 全站 16 页 `SiteAnalytics` | 自动 PV（含 theme/prev/referer）+ 捕获阶段点击（归属最近模块）+ `IntersectionObserver` 曝光（点分模块名）+ `copy` 事件（含复制内容）→ 批量 `POST /api/analytics/collect` → 内存缓存 30 秒异步刷 SQLite（失败回缓存，保留 180 天）→ `/api/analytics/count` 驱动页脚 PV/UV/在线/最受欢迎模块（CTR）/最受欢迎主题（排除 `default`） |
| 主题切换 | `#themeSelect` / `#tcThemeSelect` | 旧页 `applyTheme` 写 `html[data-theme]` + `localStorage[THEME_KEY]` 并重映射 `/etf` 链接；主题页直接 `location.href = /etf/<theme>`；`PACK_THEME_PATHS` 统一映射五风格路由 |
| 配置保存与重启 | 设置面板 `#cfgBtn` | 先备份当前配置（保留 2 份历史）→ 写 SQLite + `.env`；含需重启项时 `POST /api/restart` 启动新进程并校验 `/api/health`，失败自动回滚 |
| 失败降级 | 上游超时 / 429 / HTML 拦截 | 返回旧数据 `stale: true`；读缓存失败回退 `data/state-cache.json` 或 `data/seed/`；配置读取优先级：环境变量 > SQLite > `.env` > 默认值 |

### 组件交互

![前端组件交互](./docs/assets/component-interaction.svg)

- **装配顺序**：旧页公共资源由 `server/html-shell.js` 按页面清单注入——样式 `styles/layers.css → styles/tokens.css → styles.css → components.css → ui-chart.css → pin-banner.css → page-rail.css → 页面 CSS → themes.css → site-header.css → site-settings.css → site-footer.css → site-fold.css`（仅 `/etf` 追加 `etf-peers.css`，再 `etf-diff.css`、`etf-midterm.css`）；脚本 `core/app-runtime.js → core/dom-utils.js → core/api-client.js → chart-zoom.js → ui-kit.js → site-config.js → site-header.js → site-settings.js → site-footer.js → site-analytics.js → pin-banner.js → page-rail.js → nav.js → etf-node.js → site-module-fold.js → 页面.js`（`/etf` 前置 `etf-pack-cache.js`、跳过 `site-module-fold.js`，页面段为 `etf-diff.js → site-forecast.js → modules/etf/etf-format.js → modules/etf/etf-render.js → modules/etf/etf-forecast.js → modules/etf/etf-kill5d.js → modules/etf/etf-charts.js → etf.js → modules/etf-peers/peers-utils.js → etf-peers.js → etf-midterm.js`）。主题页样式 `etf-themed/packs/<pack>.css → pack-overrides.css → styles/layers.css → styles/tokens.css → theme-chrome.css → 共享组件 CSS → site-fold.css → etf-peers.css`，脚本 `etf-pack-cache.js → core/app-runtime.js → core/dom-utils.js → core/api-client.js → etf-themed/data.js → bundled-live-data.js → live-adapter.js → chart-zoom.js → site-chart.js → common-modules.js → theme-sync.js → etf-themed/packs/<pack>.js → site-config.js → 共享组件脚本 → theme-chrome.js → etf-node.js → site-forecast.js → ui-kit.js → modules/etf-peers/peers-utils.js → etf-peers.js → site-module-fold.js → etf-midterm.js`；完整清单见 `openspec/specs/components/spec.md`。
- **配置单一来源**：`SITE_CONFIG` 向 `SiteHeader`（`THEMES` / `TABS` / 主题）、`SiteFooter`（`APP_VERSION` + `FOOTER_DISCLAIMER`）、`SiteAnalytics`（`ANALYTICS_MODULES` 点分模块映射 `主题.一级.二级.三级…`，层级无限扩展、大模块跨主题统一、靠后细分层可主题差异）、`SitePageRail`（`RAILS`）、导航与主题路由（`PACK_THEME_PATHS` / `PACKS`）下发配置；新增页面 / 主题只改配置或 CSS 变量，不改共享组件逻辑。
- **主题页壳层**：`theme-chrome.js` 复用 `SiteHeader` DOM/CSS 注入 `.tc-shell-head`，依次挂载 `SitePageRail`、`SitePinBanner`、`SiteFooter`，通过 `ResizeObserver` 回写 `--tc-h`；交付包自带重复头部 / 侧栏 / 导航由 `theme-chrome.css` 隐藏。
- **页面事件**：主题下拉切换换肤 / 跳主题页；刷新按钮调用页面 `load(true)` 或 `refreshAll()`；设置弹窗读写 `/api/config` 并触发 `/api/restart`；图表 hover 经 rAF 合并、尺寸变化由 `ResizeObserver` 重建；Meg7 / 指标表格行点击复用 `UIKit.renderDetailChart`（MA5 / MA20 / MA200）；`SiteAnalytics` 在捕获阶段统一记录点击 / 复制 / 曝光，点击与曝光按最近模块容器归属，页脚 `SiteFooter` 读取 `/api/analytics/count` 渲染版本号、访问统计（当前在线高亮）、最受欢迎的模块（点击率最高）与最受欢迎的主题（排除默认、不显示数字）。
- **主题页数据**：`EtfPackCache` 在 `theme-chrome` 行情轮播、`site-forecast`、`etf-peers`、`live-adapter` 之间共享，避免重复请求；离线时回退 `bundled-live-data.js`。

### 模块与接口对照

| 页面路由 | 页面 / 脚本 | 数据接口 / 数据桥 | 核心 lib 模块 |
|---|---|---|---|
| `/etf` | `etf.html` + `etf.js`（门面）+ `modules/etf/*` | `/api/etf` | `etf.js`、`modules/etf/*`、`etf-peers.js`、`tencent-kline.js` |
| `/etf/editorial|terminal|briefing|tqqq|cyberhud` | `etf-themed/v1..v5.html` + 公共壳层 | `/data/public_etf.json`、`/data/public_vol.json`、`/data/public_m5.json`、`/api/etf`（ticker） | `etf-pack-feed.js` + 上述 ETF 模块 |
| `/m5` | `index.html` + `app.js` | `/api/state`、`/api/vol/alerts`、`/api/vol/state`、`/api/fear-greed` | 状态缓存（`state-cache.json`）+ `vol-core.js` + `vol-alerts.js` |
| `/vol` | `vol.html` + `vol.js` + `market-panels.js` | `/api/vol/state`、`/api/fear-greed`、`/api/vol/overlay`、`/api/vol/alerts`、`/api/institutional`（news） | `vol-core.js`、`vol-data.js`、`fear-greed.js`、`vol-alerts.js`、`institutional.js` |
| `/leading` | `leading.html` + `leading.js` + `market-panels.js` | `/api/leading`、`/api/institutional`（factors） | `leading.js`（SOXX/SOXL · Mag7+MU · 四维先行）、`institutional.js` |
| `/flows` | `flows.html` + `cta.js` + `flows.js` + `market-panels.js` | `/api/cta`、`/api/institutional`（cot） | `cta.js`、`institutional.js`（CFTC） |
| `/liquidity` | `liquidity.html` + `liquidity.js` + `fed.js` + `buybacks.js` | `/api/liquidity`、`/api/fed`、`/api/buybacks` | `liquidity.js`、`fed.js`、`buybacks.js` |
| `/commodities` | `commodities.html` + `commodities.js` | `/api/commodities` | `commodities.js` |
| `/lihuo` | `lihuo.html` + `lihuo.js` | `/api/lihuo` | `lihuo.js` |
| 旧路由 302 | `/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks` | 同上 | `server/routes/pages.js` 兼容重定向 |
| 全站公共 | `core/app-runtime` / `core/dom-utils` / `core/api-client` / `site-header` / `site-settings` / `site-footer` / `site-analytics` / `site-forecast` / `pin-banner` / `page-rail` / `site-chart` / `ui-kit` / `market-panels` | `/api/state`（置顶条）、`/api/analytics/collect`、`/api/analytics/summary`、`/api/analytics/count`、`/api/config*`、`/api/restart`、`/api/health`、`/api/cache/stats` | `server/routes/*`、`server/middleware.js`、`server/scheduler.js`、`server/html-shell.js`、`api-cache.js`、`analytics.js`、`config.js`、`rate-limit.js`、`schedule.js`、`seed.js` |

### 缓存分层

| 数据 | TTL | 位置 |
|---|---|---|
| 波动率快照 / 各模块快照（流动性、先行、机构、CTA、大宗、美联储、美债回购、九紫离火） | 30 分钟 | 内存 + SQLite `kv` |
| 纳指 ETF 快照 | 15 分钟（09:00 起整点对齐） | 内存 + SQLite `kv` |
| 情绪指数 | 10 分钟 | 内存 + SQLite |
| 日线 | 12 小时 | 内存 + SQLite `daily_closes` |
| 分钟线 | 30 分钟 | 内存 |
| M5+ 状态 | 2 分钟 | 内存 + `state-cache.json` |
| ETF 每日 / 预判快照 | 随 ETF 快照写入 | SQLite `kv`（按日期/slot 不可覆盖） |
| 访问埋点（PV / 点击 / 曝光 / 复制 / 访客 / 模块点击） | 内存缓存 30 秒定时异步刷库；保留 180 天 | 内存 + SQLite `analytics_*` 7 张表（无 SQLite 降级 `kv(analytics-store)`） |

三条关键设计：

1. **Stale-while-revalidate**：数据过期先返回旧值，后台刷新，用户不为「刚好过期」等网络
2. **Single-flight**：同一 key 的并发请求共享一个 Promise，防止刷接口打穿上游
3. **启动预热**：启动后分阶段读取 SQLite / 预热各模块快照，首屏直接命中缓存

实测首屏 20s+ → **0.83s**；缓存接口 1–4ms。完整 TTL 登记见 [`openspec/specs/data-and-cache/spec.md`](./openspec/specs/data-and-cache/spec.md)。

---

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查（不限流） |
| GET | `/api/cache/stats` | 缓存、限流与埋点缓冲状态（不限流，含 `analytics` 字段） |
| GET | `/api/vol/state` | 波动率快照 + 情绪指数 |
| GET | `/api/fear-greed` | CNN 情绪指数（含 120 天历史） |
| GET | `/api/vol/overlay?days=126` | VIX × QQQ 叠加序列 |
| GET | `/api/vol/alerts?limit=30` | 告警记录 |
| GET | `/api/state?refresh=1` | M5+ 策略状态 |
| GET | `/api/leading` | 纳指先行监控快照 |
| GET | `/api/etf` | 纳指 ETF 行情、预判、分析（`analytics`）与研究（`research`） |
| GET | `/api/institutional` | 机构持仓、风格因子与 36 条动态 |
| GET | `/api/liquidity` | 全球流动性、收益率曲线、信贷周期与套息 |
| GET | `/api/cta` | CTA 动量与跨资产趋势 |
| GET | `/api/commodities` | 大宗商品监控快照 |
| GET | `/api/fed` | 美联储政策路径与双重使命 |
| GET | `/api/buybacks` | 美债回购与基差套利 |
| GET | `/api/lihuo` | 九紫离火快照 |
| POST | `/api/analytics/collect` | 埋点批量上报（PV / 点击 / 曝光 / 复制；48KB 上限、单批最多 80 条；仅写内存缓存并立即返回 `{ok, accepted}`） |
| GET | `/api/analytics/summary?days=7&recent=100` | 埋点汇总：日时间序列（PV/UV/点击/曝光/复制）、页面/点击/曝光/复制明细、浏览记录（含 IP/UA/theme）、主题排行（排除 `default`）、模块 CTR 排行（`modules/topModule`）与页面流转路径 |
| GET | `/api/analytics/count` | 页脚统计：累计 PV、累计去重 UV、近 5 分钟在线去重访客、主题排行（排除 `default`）与模块 CTR 排行（`topModule` 含 `target/label/clicks/exposures/ratePct`）；叠加未落库内存缓存 |
| GET | `/api/config` | 读取/保存运行配置（脱敏返回） |
| GET/POST | `/api/config/backup` | 配置导出/导入备份 |
| POST | `/api/restart` | 网页触发服务自重启（配合 `/api/restart/status`） |

各模块接口支持 `?refresh=1` 强制回源刷新；上游失败时返回旧数据并标记 `stale: true`，不抛 500。埋点接口写内存缓存、30 秒定时异步刷 SQLite（失败并回缓存，保留 180 天），不访问上游。限流：单 IP 300 次/分钟、并发 100，超限返回 429/503 + `Retry-After`。

---

## 数据来源

| 来源 | 数据 |
|---|---|
| Yahoo Finance | VIX / VVIX / VXN / VIX9D / VIX3M / VIX6M 分钟线，QQQ / SPY / TQQQ / SGOV 日线，全球流动性 / CTA / 先行 / 大宗 / 美联储 / 美债回购 / 九紫离火相关指数与资产 |
| 东方财富 / 腾讯 / 新浪 | 纳指 ETF 实时行情与 IOPV、日 K、官方净值（天天基金 F10）、基准指数（NDX / NDXT 代理）、QQQ / NQ=F 兜底 |
| CNN | Fear & Greed Index（当前值 + 120 天历史） |
| FRED | DFF、BAA10Y、DFII10、WALCL / TGA / RRP / SOFR、收益率曲线、信用利差、PCE / 就业、DEXCHUS 等 |
| 美国财政部 Fiscal Data / TreasuryDirect / 日本财务省 | 美债回购操作明细、10Y 拍卖、日本 JGB 2Y/10Y 收益率 |
| CFTC | 官方周度 TFF 持仓与年度 ZIP 历史报告 |
| 多源 RSS/Atom | 36 条金融与 AI 动态（翻译使用百度翻译，可配置密钥） |

所有模块遵循「服务端采集 + 缓存 + 前端只渲染」原则；缺失数据明确显示「未获取 / 数据不足」，不编造历史 IOPV、PCF 额度或概率。

---

## 参与开发

**这是一个欢迎多 Agent 协作的项目。** 不论你是人类开发者还是 AI Agent，接入方式相同：

1. 先读 [`AGENTS.md`](./AGENTS.md) —— 里面定义了强制的开发流程与边界
2. 再看 [`openspec/`](./openspec) —— 每个需求都有提案、任务清单与验收标准
3. 历史决策在 [`docs/`](./docs) —— 需求记录、踩坑记录、性能数据

### 开发流程（强制）

```
拉最新代码 → 写需求文档 → openspec 拆解 → 开干 → 测试 → 完成 openspec → 提交 → push
```

**跳过文档或 openspec 的 PR 不予合入。**

### 核心规范（精简版）

| 规范 | 要点 | 原文（GitHub） |
|---|---|---|
| 视觉规范 | A 股习惯涨红 `#f87171`、跌绿 `#34d399`；主题 token 统一、文字/控件对比度 ≥ 4.5；响应式 1440/390（320 起无横向溢出）；图表尺寸统一且 `viewBox` 跟随容器宽度；跑马灯/置顶条/顶部控件与页脚样式规则 | [visual-design/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/visual-design/spec.md) |
| 组件规范 | 单一事实来源：配置/顶部/页脚/置顶条/页内导航/图表/ETF 模块全部共享组件化，禁止复制常量、样式或渲染逻辑；改公共组件须同步 16 页并跑全矩阵回归 | [components/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/components/spec.md) |
| 开发规范 | 零第三方依赖（Node 22+ 原生 `http` / `node:sqlite`，CommonJS + 原生 HTML/CSS/JS + 手写 SVG）；上游请求必须走缓存层，失败返回旧数据标 `stale`；能抽组件不允许硬编码，禁止屎上雕花/逐页补丁；改动附 REQ + openspec 提案与任务清单 | [development/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/development/spec.md) |
| 发布规范 | 发布门槛 G1–G8：文档齐全（REQ/提案/放弃方案/tasks 全勾）、规范与组件无重复实现、`/api/health` 冒烟、改动页面浏览器冒烟（默认不跑 `scripts/verify-ui.js`，用户明确要求时才跑全量回归）、针对性尺寸/交互/对比度实测、工作区无运行时产物、同步 README/AGENTS 更新说明、语义化提交并直接 push（不 force、不跳 hooks） | [testing/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/testing/spec.md) |
| Agent 协作约定 | 强制流程（pull → REQ → openspec → 读规范/查组件 → 实现 → 全矩阵测试 → 完成 openspec → 提交 → push）、架构铁律、禁止操作与常见陷阱 | [AGENTS.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/AGENTS.md) |

完整规范索引：`openspec/specs/`（[data-and-cache](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/data-and-cache/spec.md) · [ui-layout](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/ui-layout/spec.md) · [etf-themed](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/etf-themed/spec.md)）。

---

## 项目结构

```
.
├── server.js                # HTTP 服务入口（装配、重启握手、监听）
├── server/                  # 服务端分层：middleware.js / routes/* / scheduler.js / html-shell.js
├── lib/                     # 各模块采集、派生与缓存（m5-state.js 承载 M5 状态；analytics.js 埋点内存缓存与 30s 刷库）
├── public/                  # 11 个旧页 + etf-themed/ 5 个主题页（packs/* 外置）
│   ├── core/                # App 运行时（bus/registry）、DOM 工具、API 客户端
│   ├── modules/etf/         # 旧页 ETF 渲染子模块（format/render/forecast/kill5d/charts）
│   ├── modules/etf-peers/   # ETF 对比模块纯工具子模块
│   ├── styles/              # layers.css / tokens.css 语义分层
│   └── …                    # 共享组件（site-* / site-fold.css / pin-banner / page-rail / ui-kit / nav）
├── scripts/vol-monitor.js   # 命令行监控（一次性 / 循环）
├── data/
│   └── seed/                # 种子基线（真实数据快照，随仓库分发）
├── docs/                    # 需求记录、效果图（screenshots/）
├── openspec/                # 变更提案与规范
│   ├── changes/             # 每个需求一个目录
│   └── specs/               # 沉淀后的长期规范
└── AGENTS.md                # Agent 协作约定
```

---

## 更新说明（精简版）

按日期倒序记录核心迭代变化（最新在上）；同一日期只能有一行、只写大方向摘要，小细节统一归为「细节优化」，与 `AGENTS.md` 同步维护。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-23 | 纳指 ETF 预判 V2 完成防抄袭/同质化审计并重构为配置化多因子引擎（配置/纯函数注册表/通用合成引擎三层解耦，连续因子合成、动态区间并保留停牌/临盘/NQ00Y 锚点，schemaVersion 4 兼容旧字段与存储 key）；接入 161130 纳斯达克100LOF 场内均价因子（超额偏离+15 分钟动量+±2.5% 裁剪+流动性置信度加权，常规 0.22/核心早盘临停 0.35/停牌与非交易零权重，跨标的 β）与 15 分钟采样持久化；旧页与五主题页共享前端 161130 芯片与可折叠因子贡献拆解；新增零依赖因子引擎单测与双视口实测；细节优化 |
| 2026-12-22 | 归档组件化重构交接文档、现代化架构技术方案与分析师视角 Tab 模块重组方案；重构前创建 v1.3.0-pre-refactor 备份标签与 Release；新增线上 SQLite 备份下载能力（DB_BACKUP_TOKEN 配置、GET /api/db/backup 令牌鉴权 + WAL checkpoint + VACUUM INTO + integrity_check + SHA-256 响应头、scripts/pull-live-db.js 拉取脚本，设置面板新增「数据备份」分组）；细节优化 ；按分析师视角完成非 ETF Tab 模块重组为 8 个 Tab（纳指ETF / 策略与风控 / 波动率与情绪 / 纳指先行与结构 / 资金流与仓位 / 美元流动性与利率 / 宏观大宗定价 / 九紫离火），新增 `/flows` 合并 CTA 与 CFTC 持仓、`/liquidity` 整合美联储与美债回购折叠节点，`/m5` 新增波动率核心告警摘要、`/vol` 迁入金融与 AI 动态、`/leading` 迁入风格因子，抽取共享 `market-panels.{js,css}`，旧路由 `/institutional` `/cta` `/fed` `/buybacks` 302 兼容并删除独立旧页；新增纳指 ETF 预判 V1/V2 同口径准确度对比分析文档（基于线上最新 DB 备份）；完成架构分层重构 Phase 1–6（服务端路由/中间件/调度/M5 状态分层与旧页 HTML 壳层注入，前端 core 运行时/工具/API 客户端与 @layer 语义 token，etf-peers 与旧页 ETF 拆分为 modules/etf/* 薄门面并接入 App.bus/registry，五主题页 packs 外置与 App.bus 接线，重复告警样式收敛单一来源）；拆分全站折叠节点样式为共享 site-fold.css、非 ETF 旧页剥离 etf-peers.css；纳指 ETF V1/V2 校准与复盘增强（V1 QQQ 日线新鲜度校验与自动补齐、V2 状态感知校准、V2 同口径复盘与共同交易日历史对照、差异对照双口径与逐日回溯表、≥20 日分行情桶回测）；纳指 ETF 实时预判历史 V1/V2 增加半点槽位（11 槽 10:00–15:00 含半点、共享槽位排序/标签、图表标签自适应抽稀与碰撞避让）；纳指 ETF 预判方向判断列改为红涨绿跌箭头（V1/V2 仅红上/绿下 SVG 箭头无文字与中性胶囊）、每日复盘抽为共享 etf-review.{js,css} 并使五主题页补齐 ①-3 差异对照与 ①-4 每日复盘；细节优化 |
| 2026-12-21 | 纳指 ETF 预判面板新增页面打开引导动效（① 经典预判 V1 先缓慢折叠 900ms，再缓慢展开 ② 夜盘双擎 V2 1000ms，终态 V1 收起/V2 展开且两节点均可手动切换；支持 reduced-motion 直接落终态与刷新保持状态；引导动效结束后平滑滚动自动定位到 ② 夜盘双擎顶部）；旧页未来一周上移至每日复盘之上（③ 未来一周独立页面节点含 ③-1/③-2/③-2-1/③-3、④ 每日复盘、⑤ 全市场对比含 ⑤-1/⑤-2/⑤-3，五主题页保持 ③ 内嵌），今日/明日/未来一周方向数据手机端改为紧凑四列真表格；全站其他 10 个旧页 Tab 顶层模块补齐编号折叠节点（按 DOM 顺序 ①… 编号、展开同步重绘隐藏图表、hash 自动展开、标题去重与 token 适配），折叠/展开统一复用 EtfNode.animateFold 缓慢高度动效（默认 620ms，reduced-motion 直接落终态）；模块展开后默认自动展开同层下个兄弟模块，父模块同时自动展开首个子模块（动画结束后衔接、不级联、reduced-motion 同步落终态）；Tab 首次打开首个模块默认展开并自动衔接第二个模块，收起模块后自动展开同层下个兄弟模块；纳指 ETF 引导完成后 ② 自动联动展开 ③ 未来一周及其首子 ③-1（终态激活 ②③③-1，自动激活的父节点统一沿首子链展开第一个子节点）；全站 16 页增加壳层就绪门（`site-ready` 标记 + 3 秒 CSS failsafe）消除 Tab 切换未样式化闪烁与偏左回弹；五风格主题页接入共享编号折叠节点（`SITE_CONFIG.PACKS[].fold` 宿主/跳过配置、动态预判与对比模块 ①/② 前置、②-1 等前缀编号、主题标题去重、五套 token 与 V1 外边距）；五主题页同步预判 V1 折叠 → V2 展开引导动效与滚动定位（外层 ① 下 ①-1/①-2、共享 `site-forecast.js` 统一实现、reduced-motion 瞬时定位、`data-fold-managed-children` 防外层自动展开覆盖）；修复纳指 ETF 预判 V2 在 CME 期货每日 07:00 切入新交易日后重复扣减隔夜美股涨跌幅导致预判偏低的跨日基准错位（新增 NQ00Y 美股收盘锚点落库与三层跨日状态机、绝对溢价+60日Z分位双因子弹性与 OU 回吐、09:30 前盘前快照动态刷新自愈及休市接棒公式闭合展示）；纳指 ETF 每日复盘上方新增 ④ V1 / V2 预判与现价差异对照共享折叠节点（默认折叠；展开区最上方新增实时预判点位 V1 / V2 折线图，按标的分面板并直标代码名称、现价价格涨跌幅、最新 V1/V2 偏差及每个 V1/V2 点位价格与涨跌幅（桌面单行/手机两行避让），保留三场景 9 列表格 + 区间/偏差双 SVG 图，V1 实心圆点 ↔ V2 斜纹菱形泳道、行间连线直标 V2−V1，即时贴近度判定谁更准，旧页后续模块顺延 ⑤–⑮）；修复纳指 ETF 预判 V2 在 09:30–10:30 早盘例行 1 小时临停期间误锁 0.00% 与 10:00 实时历史断档（区分 `pendingResume` 待 10:30 复牌与 10:35+ 真全天/跨日停牌锁定、隔离未开盘 0% 伪现价、修正双擎真实 UTC 时钟与白天切日容灾、联动校准未来一周早盘外生引导及历史周存档防盘中覆盖）；纳指 ETF 每日复盘下方新增中期选举走势对比图（QQQ/标普 500 按选举日归一 100，2026 vs 2018 完整/同期切换、多选与回撤/修复天数标注，共享 SVG 组件旧页 ⑥ 与五主题页同源接入，`/api/etf-midterm` 12h 缓存）；首页根路径 `/` 自动 302 跳转到纳指 ETF（保留 sharecode 等参数，前端再按主题落到对应主题页），波动率页独立为 `/vol` 并同步 Tab/锚点/页内导航；九紫离火当令强弱监控新增谷歌 Alphabet（GOOGL）与 Anthropic（ANT，2026-11-19 纳斯达克上市），资产 8 只、网格自适应列数、标题/均分动态化，日线采集补新浪美股日 K 与东财实时报价兜底；中期选举走势对比图默认双选 QQQ + 标普 500，全部已选标的补充高点回撤/修复两行标注与末端价格标签并做标签/标注跨类防重叠（虚线引线），悬停读数胶囊颜色高亮（名称线色、点位加粗、回撤红涨绿跌），接入共享 ChartZoom 工具栏/手势与 UIKit 时间轴刷选带（刷选为基线、纵轴自适应加高、缩放后按可见区间重算刻度与标注，状态键升级 v2）；细节优化 |
| 2026-12-20 | 纳指 ETF 价格预测新增 V2 夜盘双擎版（保留 V1 同屏对照，叠加 QQQ 夜盘 + NQ00Y 当月连续与停牌自动锁定）；多标的追赶与交叉预测算法升级（对称价差残差 ZigZag、分层收缩 OU + Brownian Bridge 首达、640 日 OHLC Walk-Forward Split-Conformal 80% 区间与 A 股节假日日历），新增未来一周核心 ETF 扇形图/交叉概率柱状图/15 格逐日点位列表及点击展开预测折线图；未来一周预测补充今日/明日/未来一周方向结论表与逐日预测涨跌，概率文案统一为上涨概率/涨概率，折线图读数增加逐日涨跌与累计涨跌（红涨绿跌）及点击固定；研究区图表改为手写 SVG 横向条形图（条末直标数值、零轴分正负、标签不截断），未来一周预测区精简为结论→逐日列表→折叠统计，去除「累/累计」改为较锚点并加白话图例，点击逐日行/格展开定位折线图、固定当天读数并高亮；未来一周核心 ETF 折线图改为分标的独立价格轴面板并逐点直标价格与预测涨跌（Tooltip 去掉区间/区间涨跌），预测结论区新增过去 5 日实际 + 未来 5 日预测 + 历史周预测点位对照图（服务端按锚点存档每周预测、逐日回填实际收盘并保留跨周预测），点位对照图每个实际/预测点直标价格与涨跌（实际=当日实际涨跌、预测=预测涨跌，红涨绿跌，手机端交错排布），预测区间图锚点补价格标签；未来一周逐日预测列表/预测区间图与多标的追赶预测（含两两组合挪至追赶预测图下方）改为默认收起的共享折叠区，点位对照图保持常显，刷新重绘保留展开状态；5 日杀溢价评估整合为整体块并复用共享堆积折线图（过去 5 日实际动态溢价 + 未来 5 日预测 + 历史预测存档逐日回填实际），点击图中标的行展开/收起对应明细（默认收起），概率结论换算为实际溢价目标（如回落至 ≤13.53%）；全市场对比模块统一为编号折叠节点（①走势/②追赶/③未来一周含③-1结论/③-2逐日列表/③-2-1区间图/③-3更多统计/④汇总对比），收起虚线中性态与展开强调色实线/左强调条区分并持久化展开状态；纳指 ETF 全页适配编号折叠节点（①经典预判模型常显不折叠、②–⑬及全页其余模块默认自动折叠，去除「模块/子模块」类型字样），全市场对比内部 ④-1走势/④-2追赶/④-3未来一周/④-4汇总改为同级可见卡片并全部默认收起，抽取共享节点组件 etf-node.js 统一旧页与五风格主题页编号/标题/提示/箭头并在展开时按需重绘隐藏图表，节点样式适配全主题 token 且对比度 ≥4.5；细节优化 |
| 2026-12-19 | 纳指 ETF 每日复盘折叠区并入分标的开盘 / 收盘区间预判（随折叠默认隐藏）；细节优化 |
| 2026-12-18 | 全站折线图复用缩放与手势（共享 `ChartZoom`）；纳指 ETF 对比与预测升级（250 日走势、多标的追赶/OU 预测与事件标记）；纳指 ETF 每日复盘默认折叠；全站组件化、埋点统计与视觉细节优化 |
| 2026-12-17 | 全站右上角新增主题切换按钮（默认暗色 + 其他 Tab 沿用 `public/themes.css` 五套主题样式层，localStorage 持久化与 `?theme=` 直选）；纳指 ETF 的 V1–V5 改为直接使用交付包 5 套完整 HTML（`/etf/editorial|terminal|briefing|tqqq|cyberhud`，`public/etf-themed/`），新增服务端数据桥 `/data/public_etf.json|public_vol.json|public_m5.json` 注入本站实时缓存，旧 `/etf` 按选中主题自动跳转，主题页切换到对应 HTML 并拉满页面宽度；五风格 ETF 页接入公共顶部栏/底部栏（全站 11 Tab + 右上角统一主题切换 + 页内锚点，配色随主题）、修复模块链接 404、五风格统一保留实时预判矩阵/09:00–15:00 折线图/每日复盘模块（`/api/etf` 实时渲染 + 悬停）、修复 V1/V3/V4 浅色主题对比度；纳指 ETF Tab 新增 A 股全市场纳指 ETF 对比模块（动态发现 14 只：代码/名称/价格/涨跌/IOPV/实时溢价/份额/成交量/成交额/换手率，东财主源+腾讯兜底，`/api/etf.nasdaqEtfs` 随 15 分钟快照刷新，旧页与五风格主题页共用并适配主题、排序与刷新联动）；全市场对比表升级为 9 列表头点击排序（升/降序切换、`aria-sort` 与方向指示，与成交额/份额/溢价/涨跌快捷按钮同步，缺失值置底）；全市场对比表新增日内/周内/月内/今年涨幅列（日内沿用行情、周/月/今年按腾讯日 K 自然周期基准计算并随周期缓存，12 列表头均可升降序排序）；主题页公共顶栏改为三行（页面标题独立行 + 右上角行情轮播补齐），折线图点位/收盘标签新增全角括号涨跌幅（红涨绿跌）并统一 sans 字体，修复 V1 浅色警告色与透明 hero、V3 字体发虚、V4 深色块改浅色半透明，主题切换新增静态/数据桥 ETag 304 与 sessionStorage 5 分钟预取缓存（首页空闲预热、主题页 hydrate 零重复请求）；V5 设为缺省主题（`?theme=default` 仍可用）；V5 顶部沙漏改为实时「溢价收敛漏斗」（当前溢价/分位、5日杀溢价概率/样本、压力位/收敛目标、扣费切换优势，随选中标的联动）；每日复盘改为 KPI+三标的卡片并接入 `/api/etf.review` 实时日期与命中（开盘 3/3、实时方向 3/3、区间 1/3、MAE 0.27pp），V1–V4 隐藏旧 12-16 静态复盘；条件统计/回测/替代 ETF 对比与 V5 因子表新增手写 SVG 柱状图；腾讯日 K 改用 `newfqkline` 解析换手率/成交额恢复 `flowHist`，旧页默认展开 513100 资金流、V5 净申赎页签真实折线；M5+ 图表等宽；全市场对比顶部新增近 60 日走势折线（累计涨幅/成交额/换手率/份额可切换，图例显隐 + 悬停逐日读数，服务端周期缓存同日留存历史序列）；修复 V5 移动端星轨矩阵内联网格定位压过媒体查询导致圆环遮挡 01 卡、04/05 挤入窄列的问题（640px 以下单列纵向 + 圆环置顶）；全市场对比走势图指标选项补齐对比表全部 11 个数值表头（默认最新价，图例直出最新值并按降序、IOPV 标注无历史、实时溢价按最新快照溢价锚定每日收盘价估算绘制（今日无收盘落到昨日）），对比池剔除 513290（纳指生物科技）；折线图折线末端与图例直接标注 `名称 (代码) 最新值`（自动避让、点击显隐）；场内基金 LOF（161130）纳入对比表并置灰标注「场内基金」、汇总不计入，走势图剔除场内基金并加高图表与标签间距；顶部全站导航与页内锚点窄屏自动换行不再裁切（旧页 `.top-nav` / `.ticker-nav` 与主题页 `.tc-nav` / `.tc-subnav` 均 `flex-wrap: wrap`，v4 激活态不跳行、`--tc-h` 锚点留白自适应）；确认 159696 纳指ETF易方达为场内 ETF（161130 为其联接 LOF，置灰剔除折线），表内正常参与对比与走势图并在口径注释说明；走势图核心 3 只（513100/513300/159509）折线加粗虚线、其余非核心标的实线（图例/末端标签不变），图表再调高至桌面 440 / 手机 330、末端标签最小间隔 字号+8 ；对比表核心监控 3 行与图例核心芯片新增主题化背景突出色与左侧强调条（文字沿用原主题色，对比度 ≥ 4.5） ；修复实时预判历史折线图 viewBox 宽度封顶 1400 导致宽屏下高度被等比放大的问题（改为跟随容器实际宽度，桌面 310 / 手机 230） ；实时预判历史折线图去掉 09:00 空刻度（服务端与前端小时槽改为 10:00–15:00、范围标签与口径注释同步） ；主题页第二行标题只保留「纳指 ETF」，去掉标题/Tab 旁多余的「· Vx 主题名」 ；全站「策略置顶」条开头新增 QQQ 现价/200日线/250日线及还差点数与百分比（`/api/state.market.qqq` 补 `ma250/ma250GapPct`），五主题页经 `theme-chrome.js` 统一补齐置顶条；修复 V1 桌面首屏 hero 右侧大片空白（两列 grid 放 badges，高度 238→175） ；修复主题页策略置顶条宽屏限宽居中与桌面宽度下跑马灯裁掉开头的问题（置顶条拉满宽度、文案压缩到 12px 桌面完整显示，仅窄屏滚动）；收整视觉/组件/开发/测试四份规范并写入 AGENTS 规范索引、9 步流程与 G1–G8 发布门槛；抽取全站配置 site-config.js 与策略置顶条共享组件 pin-banner.{js,css}（旧页/五主题页/跑马灯单一来源，删除 ui-kit/theme-chrome 重复实现）；新增 scripts/verify-ui.js（16 页×桌面/手机）自动回归，32/32 通过；修复九紫离火 tooltip 边缘溢出 ；全站页内锚点导航抽取共享组件 `page-rail.{js,css}`：宽屏（≥1180px）左侧 56px 主题化半透明毛玻璃纯图标栏（38×38；默认暗色/V2/V5 深色玻璃 + 亮图标，V1/V3/V4 浅色透明框 + 深色图标，激活色分别匹配各主题强调色，对比度 4.89–13.02:1），11 个旧页（含 `/etf?theme=default`）读 `SITE_CONFIG.RAILS`（57 个锚点 id 校验 0 缺失）、主题页读 `PACKS`，窄屏主题页沿用 `.tc-subnav`、旧页自动生成 `.page-rail-mobile` 换行胶囊；纳指监控半导体模块新增 MU/NVDA 指标卡、MU/NVDA 与 SOXX/SOXL 60 日同日收益相关及 5/20 日超额联动与对比折线，Mag7 站位扩为 8 只含美光 MU 且预判阈值/计数按列表长度动态化；修复 `lib/liquidity.js` `curlGet` 直连回退被 `HTTPS_PROXY` 隐式代理导致 FRED 超时的问题（`--noproxy '*'`）。 |
| 2026-12-16 | ETF 实盘预测提速为 09:00 起按整点 15 分钟对齐刷新（服务端 TTL/调度与前端自动刷新同步，页脚与缓存规范更新）；ETF 页每日复盘上移至实时预判下方，分标的区间预判卡片下移；预判与每日复盘模块整体置顶首屏可见；ETF Tab 置首，ETF 数据质量提示移至页底；ETF 实时预判新增 9–15 点历史值（时间按 15:00 → 09:00 倒序展示）；历史区默认展开并新增 09:00 → 15:00 正序手写 SVG 折线图：实线预测价 + 最后一段虚线实际收盘价（同 ETF 同色、红涨绿跌仅数值），点位/图例/悬停显示预测 / 收盘 / 误差（误差正橙负蓝，缺失小时不补点），最右侧最终收盘价后标 ETF 名称；预判历史模块仅保留折线图，移除下方倒序小时表格 |
| 2026-12-15 | 发布 Release 1.2.0（全站 11 模块源码包 + 含 DB/配置的脱敏完整包）；全站设置面板与跨部署配置备份恢复；机构新闻正文与 36 源；美债基差套利监控；纳指 ETF 杀溢价算法 P0–P2 重构（三口径、动态公允价值、传导对齐、归因、研究模块）、5 日杀溢价评估卡与历史类比回测概率/目标价位/回撤统计；README 补全 11 个模块介绍与截图、更新说明改倒序 |
| 2026-12-14 | 新增「九紫离火」Tab；ETF 预判改为场景×标的表格并增强多源容错；全站统一页脚版本号/底部说明/跑马灯与移动端适配 |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 组件并预热 SQLite 缓存 |
| 2026-12-12 | 新增全球美元流动性监控页（指标展开历史曲线、CDS、收益率曲线、信贷周期、净流动性四层判定） |
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node + 原生前端 + SQLite 缓存 + 内置种子数据基线） |

---

## 免责声明

本项目是**个人风险观察工具**，所有指标与信号仅供研究与记录，**不构成任何投资建议**。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议。

盘中数据可能延迟，极端行情下请以交易所与券商行情为准。使用本项目做出的任何投资决策，风险自负。

---

## License

[MIT](./LICENSE) © 2026 LuoYu
