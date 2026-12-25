# QQQ / VIX 波动率与策略监控台

> 一个零依赖的 Node.js 全站监控台：从美股波动率、M5+ 仓位策略，到纳指先行、ETF 溢价/申赎、机构持仓与新闻、全球流动性、CTA、大宗商品、美联储路径、美债回购与九紫离火，全部放在一组页面里。

[![Release](https://img.shields.io/badge/release-v1.2.0-22c55e)](https://github.com/ae6623/qqq-vix-monitor/releases)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-online-22c55e)](https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP)

**在线体验** → https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC

---

## 全站模块一览

| # | 模块 | 路由 | 回答的问题 |
|---|---|---|---|
| 1 | 纳指 ETF 监控 | `/etf` | 513100 / 513300 / 159509 溢价多高？未来 5 日杀溢价概率多大？ |
| 2 | 策略与风控（M5+） | `/m5` | 波动率告警亮了几条？现在该拿多少仓位？五个灯里几个亮着？ |
| 3 | 波动率与情绪 | `/vol` | 现在市场有多怕？波动率风险与金融/AI 动态指向哪边？ |
| 4 | 纳指先行与结构 | `/leading` | 半导体、Mag7、广度与风格因子是否支持 QQQ 继续走强？ |
| 5 | 资金流与仓位 | `/flows` | CTA 在做多还是做空？CFTC 资管与 Leveraged Funds 投机仓位如何？ |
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
- **CFTC 全球资产投机资金持仓（双口径 8 标的）**：金融组（Leveraged Funds · TFF Futures Only）纳斯达克100 / 标普500 / BTC / 10 年期美债 + 大宗商品组（Managed Money · Disaggregated Futures Only）WTI原油 / 天然气 / 钯金 / 玉米，顶部胶囊按「全部 (8) / 金融资产 (4) / 大宗商品 (4)」切换分组，含增减仓拆解、5 年分位、最近 52 周净头寸折线与悬停明细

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

```mermaid
flowchart TB
  subgraph Browser["① 浏览器层（10 旧页 + 5 五风格主题页 + /api 组件库，共 16 页）"]
    OldPages["旧页 /etf /m5 /ashare /vol /leading /flows /liquidity /commodities /lihuo /api"]
    ThemedPages["五风格主题页 /etf/{editorial,terminal,briefing,tqqq,cyberhud}"]
    Runtime["统一前端运行时 window.App（app-runtime / dom-utils / api-client / svg-chart-kit / page-modules）"]
    SharedUI["共享组件与样式（site-config / site-header / site-footer / site-forecast / qqq-top3-strategy / chandong-signal / cftc-speculative / styles/tokens.css）"]
    OldPages --> Runtime
    ThemedPages --> Runtime
    Runtime --> SharedUI
  end

  subgraph Edge["② 服务端接入、壳层与零构建打包层（Node 22+ 原生 http）"]
    Middleware["server/middleware.js（原生 zlib Brotli/Gzip + ETag/304 + 限流）"]
    HtmlShell["server/html-shell.js（旧页 + 五主题页统一壳层注入 & /assets/bundle/* 内存合并）"]
    Routes["server/routes/*（pages / market-api / vol-m5-api / strategy-api / component-api / ops-api）"]
    Scheduler["server/scheduler.js（启动预热 + 15 分钟整点刷新 + 埋点 30s 刷库）"]
    Middleware --> Routes
    Routes --> HtmlShell
  end

  subgraph Domain["③ 业务与纯策略核心层（CommonJS 零依赖）"]
    Strategies["lib/strategies/*（13 策略统一契约 · QQQ 三策略四档阶梯波段引擎等）"]
    MarketMods["lib/*（etf / etf-v2-engine / qqq-top3-strategy / chandong / cftc-speculative / liquidity / fed / buybacks / cta / leading / commodities / lihuo）"]
    HttpClient["lib/http-client.js（统一 curl -4 / fetch 降级与代理回退客户端）"]
    CacheLayer["lib/api-cache.js + lib/kv-cache.js（L1 内存 + L2 SQLite · SWR + Single-Flight）"]
    MarketMods --> Strategies
    MarketMods --> CacheLayer
    MarketMods --> HttpClient
  end

  subgraph Storage["④ 存储与外部数据源"]
    SQLite["SQLite data/dashboard.db（kv / daily_closes / analytics_* 7 表）+ data/seed/ 只读种子"]
    Upstreams["外部数据源（腾讯 / 东财 / 新浪 / Yahoo / FRED / CFTC / 美国财政部 / CNN）"]
  end

  Browser -- "HTML / /assets/bundle/* (br/gzip immutable) / /api/* / /data/public_*.json" --> Edge
  Routes --> Domain
  Scheduler --> Domain
  CacheLayer --> SQLite
  HttpClient --> Upstreams
```

![系统架构图（静态版）](./docs/assets/architecture.svg)

- **① 浏览器层与统一运行时**：10 个旧页（`html[data-theme]` + `themes.css`）与 5 套五风格主题页（`public/etf-themed/v1..v5.html`）+ `/api` 共享组件库；统一通过 `window.App`（`app-runtime` / `dom-utils` / `api-client` / `svg-chart-kit` / `page-modules`）提供事件总线、DOM/格式化工具、请求去重、共享 SVG 图表原语与声明式模块清单。
- **② 共享配置与样式体系**：`site-config.js` 为全站唯一配置源，`styles/layers.css` + `styles/tokens.css` 提供统一语义 Token（涨红跌绿、背景、图表网格与浮层变量）；共享组件覆盖顶栏、页脚、置顶条、页内导航、实时预判 V1/V2（含视图切换胶囊）、QQQ 三大稳健策略、禅动买卖点、CFTC 投机持仓与多策略回测库。
- **③ 服务端接入、统一壳层与零构建核心包合并**：Node.js 22+ 原生 `http`，零框架、CommonJS。`server/middleware.js` 提供原生 `zlib` Brotli/Gzip 压缩与 ETag/304；`server/html-shell.js` 统一接管全部 10 个旧页与 5 套主题页壳层注入，并通过 `/assets/bundle/{core.css,theme-ui.css,core.js,themed-common.css,themed-post.js}?v=<hash>` 零构建内存合并（主题页首屏请求 **52 → 16**，核心包体积 **-70%~-83%**，`NO_ASSET_BUNDLE=1` 可一键回退）。
- **④ 业务与纯策略核心层**：`lib/strategies/*` 收敛全站核心策略纯算法（含 QQQ 三大稳健策略四档阶梯波段引擎 `qqq-top3-core.js`、禅动、M5+、V2 因子引擎等），`lib/http-client.js` 独立承载统一上游 HTTP 客户端，解除业务模块间的反向耦合。
- **⑤ 持久化与静态门禁**：SQLite `data/dashboard.db`（`kv` / `daily_closes` / `daily_meta` / `analytics_*` 7 张埋点表）、`data/state-cache.json`、只读基线 `data/seed/`；配套零依赖架构门禁 `scripts/lint-arch.js` 锁死壳层接入与前端债务基线。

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
| 埋点采集与统计 | 全站 17 页 `SiteAnalytics` | 自动 PV（含 theme/prev/referer）+ 捕获阶段点击（归属最近模块）+ `IntersectionObserver` 曝光（点分模块名）+ `copy` 事件（含复制内容）→ 批量 `POST /api/analytics/collect` → 内存缓存 30 秒异步刷 SQLite（失败回缓存，保留 180 天）→ `/api/analytics/count` 驱动页脚 PV/UV/在线/最受欢迎模块（CTR）/最受欢迎主题（排除 `default`） |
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
| `/flows` | `flows.html` + `cta.js` + `cftc-speculative.js` + `flows.js` + `market-panels.js` | `/api/cta`、`/api/institutional`（cot）、`/api/cftc-speculative` | `cta.js`、`cftc-speculative.js`、`institutional.js`（CFTC） |
| `/liquidity` | `liquidity.html` + `liquidity.js` + `fed.js` + `buybacks.js` | `/api/liquidity`、`/api/fed`、`/api/buybacks` | `liquidity.js`、`fed.js`、`buybacks.js` |
| `/commodities` | `commodities.html` + `commodities.js` | `/api/commodities` | `commodities.js` |
| `/lihuo` | `lihuo.html` + `lihuo.js` | `/api/lihuo` | `lihuo.js` |
| 旧路由 302 | `/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks` | 同上 | `server/routes/pages.js` 兼容重定向 |
| 全站公共 | `core/app-runtime` / `core/dom-utils` / `core/api-client` / `site-header` / `site-settings` / `site-footer` / `site-analytics` / `site-forecast` / `pin-banner` / `page-rail` / `site-chart` / `ui-kit` / `market-panels` | `/api/state`（置顶条）、`/api/analytics/collect`、`/api/analytics/summary`、`/api/analytics/count`、`/api/config*`、`/api/restart`、`/api/health`、`/api/cache/stats` | `server/routes/*`、`server/middleware.js`、`server/scheduler.js`、`server/html-shell.js`、`api-cache.js`、`analytics.js`、`config.js`、`rate-limit.js`、`schedule.js`、`seed.js` |

### 缓存分层

| 数据 | TTL | 位置 |
|---|---|---|
| 波动率快照 / 各模块快照（流动性、先行、机构、CTA、大宗、美联储、美债回购、九紫离火） | 30 分钟 | 内存 + SQLite `kv` |
| CFTC 全球资产投机资金持仓（年度 ZIP + 聚合快照，TFF / Disaggregated 双组） | 快照 / 当年分片 6 小时；历史年份分片 30 天 | 内存 + SQLite `kv`（`cftc-speculative-v1` / `cftc-tff-year-<year>` / `cftc-disagg-year-<year>`） |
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
| GET | `/api/cftc-speculative?refresh=1` | CFTC 双组 8 标的持仓（`groups` 含 TFF Leveraged Funds 金融组 + Disaggregated Managed Money 大宗商品组，`items` 合并兼容）、增减仓拆解、5 年分位与 52 周历史 |
| GET | `/api/commodities` | 大宗商品监控快照 |
| GET | `/api/fed` | 美联储政策路径与双重使命 |
| GET | `/api/buybacks` | 美债回购与基差套利 |
| GET | `/api/lihuo` | 九紫离火快照 |
| POST | `/api/analytics/collect` | 埋点批量上报（PV / 点击 / 曝光 / 复制；48KB 上限、单批最多 80 条；仅写内存缓存并立即返回 `{ok, accepted}`） |
| GET | `/api/analytics/summary?days=7&recent=100` | 埋点汇总：日时间序列（PV/UV/点击/曝光/复制）、页面/点击/曝光/复制明细、浏览记录（含 IP/UA/theme）、主题排行（排除 `default`）、模块 CTR 排行（`modules/topModule`）与页面流转路径 |
| GET | `/api/analytics/count` | 页脚统计：累计 PV、累计去重 UV、近 5 分钟在线去重访客、主题排行（排除 `default`）与模块 CTR 排行（`topModule` 含 `target/label/clicks/exposures/ratePct`）；叠加未落库内存缓存 |
| GET | `/api/qqq-top3-strategy` | QQQ 三大稳健策略（BOLL+RSI 拐头 / KDJ 拐点 / 20 日极值分位反转，四档阶梯波段仓位 40%–100%） |
| GET | `/api/chandong/signal?symbol=QQQ` | 量化 · 美股买卖点分析系统（单票深度三周期 + 预B/预S + 大盘广度定锚；`/api/chandong/scan` 全池 16 股扫描） |
| GET | `/api/strategies` | 全站 13 个策略统一契约说明与参数（支持 `POST /api/strategies/evaluate`） |
| GET | `/api/components` | 共享组件库单一注册表（28 组件 / 5 分类 / 调用示例与截图，驱动 `/api` 页） |
| GET | `/assets/bundle/:name?v=<hash>` | 零构建核心静态资产内存合并端点（`core.css` / `theme-ui.css` / `core.js` / `themed-common.css` / `themed-post.js`，Brotli/Gzip + immutable） |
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
| CFTC | 官方周度 TFF / Disaggregated 持仓、年度 ZIP（TFF `fut_fin_txt_<year>.zip` 与 Disaggregated `fut_disagg_txt_<year>.zip` 五年历史）与 Socrata 兜底（金融组 `gpe5-46if`：纳斯达克100 / 标普500 / BTC / 10 年期美债；大宗商品组 `72hh-3qpy`：WTI原油 `067651` / 天然气 `023651` / 钯金 `075651` / 玉米 `002602`） |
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
| 组件规范 | 单一事实来源：配置/顶部/页脚/置顶条/页内导航/图表/ETF 模块全部共享组件化，禁止复制常量、样式或渲染逻辑；改公共组件须同步 17 页并跑全矩阵回归 | [components/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/components/spec.md) |
| 开发规范 | 零第三方依赖（Node 22+ 原生 `http` / `node:sqlite`，CommonJS + 原生 HTML/CSS/JS + 手写 SVG）；上游请求必须走缓存层，失败返回旧数据标 `stale`；能抽组件不允许硬编码，禁止屎上雕花/逐页补丁；改动附 REQ + openspec 提案与任务清单 | [development/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/development/spec.md) |
| 发布规范 | 发布门槛 G1–G8：文档齐全（REQ/提案/放弃方案/tasks 全勾）、规范与组件无重复实现、`/api/health` 冒烟、改动页面浏览器冒烟（默认不跑 `scripts/verify-ui.js`，用户明确要求时才跑全量回归）、针对性尺寸/交互/对比度实测、工作区无运行时产物、同步 README/AGENTS 更新说明、语义化提交并直接 push（不 force、不跳 hooks） | [testing/spec.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/testing/spec.md) |
| Agent 协作约定 | 强制流程（pull → REQ → openspec → 读规范/查组件 → 实现 → 全矩阵测试 → 完成 openspec → 提交 → push）、架构铁律、禁止操作与常见陷阱 | [AGENTS.md](https://github.com/ae6623/qqq-vix-monitor/blob/main/AGENTS.md) |

完整规范索引：`openspec/specs/`（[data-and-cache](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/data-and-cache/spec.md) · [ui-layout](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/ui-layout/spec.md) · [etf-themed](https://github.com/ae6623/qqq-vix-monitor/blob/main/openspec/specs/etf-themed/spec.md)）。

---

## 项目结构

```
.
├── server.js                # HTTP 服务入口（装配、重启握手、监听）
├── server/                  # 服务端分层：middleware.js（Brotli/Gzip + ETag）/ html-shell.js（15 页统一壳层与零构建 bundle）/ routes/* / scheduler.js
├── lib/                     # 采集、派生与缓存（http-client.js 统一上游客户端；strategies/* 策略纯算法核心；analytics.js 埋点）
├── public/                  # 10 个旧页 + etf-themed/ 5 个主题页（全部接入 html-shell）
│   ├── core/                # window.App 运行时（app-runtime / dom-utils / api-client / svg-chart-kit）
│   ├── config/              # page-modules.js 声明式页面模块注册表
│   ├── modules/etf/         # 旧页 ETF 渲染子模块（format/render/forecast/kill5d/charts）
│   ├── modules/etf-peers/   # ETF 对比模块纯工具子模块
│   ├── styles/              # layers.css / tokens.css 语义分层与变量
│   └── …                    # 共享组件（site-* / qqq-top3-strategy / chandong-signal / cftc-speculative / pin-banner / page-rail / ui-kit / nav）
├── scripts/                 # lint-arch.js 架构门禁 + 各模块离线单测（test-qqq-top3-strategy / test-svg-chart-kit 等）+ vol-monitor.js
├── data/
│   └── seed/                # 种子基线（真实数据快照，随仓库分发）
├── docs/                    # 需求记录、架构方案、效果图（screenshots/）
├── openspec/                # 变更提案与规范
│   ├── changes/             # 每个需求一个目录
│   └── specs/               # 沉淀后的长期规范
└── AGENTS.md                # Agent 协作约定
```

---

## 更新说明（精简版）

按日期倒序记录核心迭代变化（最新在上）；同一日期只能有一行、只写大方向摘要，小细节统一归为「细节优化」，与 `AGENTS.md` 同步维护。完整历史细节与验收记录见 [docs/CHANGELOG.md](docs/CHANGELOG.md)。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-26 | QQQ 三大稳健策略升级为四档阶梯波段「高抛低吸」引擎（40%/60%/80%/100% 永不清仓，三大严格因果拐点引擎 BOLL+RSI 拐头 / KDJ 超买超卖 / 20 日极值分位反转，精准捕获大顶大底、Calmar 跑赢基准，缓存升级 v8）；完成架构现代组件化与页面体验升级 P0–P3 首阶段（服务端原生 Brotli/Gzip 压缩与 5 个资产包零构建合并、五套主题页统一接入 html-shell 首屏静态请求 52→18、架构静态门禁、统一 App 运行时与页面模块配置声明、共享 SVG 图表原语与独立 HTTP 客户端基础，以及 V1/V2 视图切换、禅动自定义观察池筛选、A 股页 100dvh 加载态；JSON 压缩/懒加载/移动端卡片/全量解耦迁移等遗留见 REQ）；全站组件提取与去重（esc 25→1、UiPrimitives、ChartTimeBrush 复用与 32 组件库同步）、折线缩放防穿透；修复策略单测陈旧断言并同步 QQQ v8 契约定义；细节优化 |
| 2026-12-25 | 资金流与仓位新增模块 5「CFTC 全球资产投机资金持仓」并扩展大宗商品组（金融组 TFF Leveraged Funds 纳斯达克100 / 标普500 / BTC / 10 年期美债 + 大宗商品组 Disaggregated Managed Money WTI原油 / 天然气 / 钯金 / 玉米共 8 标的、分组胶囊与分节口径说明，年度 ZIP 按年缓存 + Socrata 兜底，多空增减仓拆解 / 5 年分位 / 近 52 周净头寸折线，全主题共享组件）；纳指 ETF 预判 V2 新增美股休市日境内独立定价模式（绝对墙钟新鲜度屏蔽冻结海外源、已定价隔离与配置化境内权重矩阵，休市芯片/依据/因子拆解全主题适配）；策略与风控模块 2 新增「量化 · 美股买卖点分析系统」（周/日/30F 三周期共振定调、主副同步双图 6 图层、风控/分批计划/点位天梯/2 年无未来函数回测、16 只全池扫描雷达与观察池，零依赖共享组件全主题适配）并补齐三阶六级预B/预S 一阶预警信号与大盘广度定锚（主图中性胶囊、回测独立统计、风控/分批计划及全池扫描 12 列联动、SPX/NDX 买卖力道 2.0 与 McClellan 1.0 定锚条、弱势拐头排雷置顶与仓位 ×0.70、主图共享缩放与时间轴、量化日线腾讯主源与全池扫描首屏自动加载、深度拆解双栏自动均衡排布）；纳指 ETF 预判 V2 实时预判历史补齐 15:00 与收盘尾段（共享盘前末笔兜底与 V1/V2 实际收盘价）；纳指 ETF 模块 1 下方新增「QQQ 三大稳健策略」共享组件（超级趋势 / 50-20 均线 / 海龟突破，腾讯主源近期日线、近端样本净值回撤对照、下一触发点位与自定义成本仓位计划，旧页编号折叠 ⑥ 与五主题页同步适配，并完善看多红/看空绿高亮、时间轴与大号信号三角点位价、仓位计划公式与条件 ✅/❌、主题页图表加大与指标/策略筛选；量化买卖点首屏新增本地快照与广度/单票旧缓存先返，接口毫秒返回；ETF 与全部非 iframe Tab 统一模块编号与父子折叠层级（旧页与五主题页 ① 预判→② QQQ 三策略→③ 中期选举→④ 全市场对比，动态插入自动重排、子节点父前缀派生，其余 Tab 顶层编号折叠全量回归）；QQQ 三策略折线图新增信号归属与同日共振合并标注、按宽高错位防重叠与单策略筛选淡化高亮，「反弹 vs 反转」MA200 状态栏，浮层与仓位计划联动右侧减仓纪律及只读本地快照的左侧防洗盘参考（零新增请求）；QQQ 三策略核心信号算法调优（超级趋势 2 日确认、50-20 双均线条件与下一触发价闭合、海龟非周五 2ATR 硬止损、MA200 下超卖暂缓割肉与成本止盈仅在转弱/过热触发，规则/参数/缓存 v3 同步）；策略核心算法统一模块化与底部策略说明弹窗（`lib/strategies/` 统一契约 13 个策略 / 7 分组、纯核心拆分与 `GET /api/strategies` + `POST /api/strategies/evaluate`，全站页脚入口动画弹层展示定义/标准/公式/示例/参数/代码入口与 Tab/主题页锚点，支持筛选搜索与 sharecode 透传）；共享组件库文档与 `/api` 组件库页（`lib/component-library.js` 单一注册表、`GET /api/components`、28 组件/5 分类/20 张真实截图与调用说明、页脚「组件库」入口、全主题适配与返回首页 sharecode 透传）；全 Tab 模块缓存巡检与空数据初始化（共享 `kv-cache`/`local-history`/`cache-registry`、38 项缓存 38/38 命中、M5 状态与告警双写 SQLite、过期快照与全池扫描 SWR 不阻塞）；修复 QQQ 三大稳健策略采集入口 shiftDateStr 未定义导致 HTTP 500（核心导出日期辅助函数）；细节优化 |
| 2026-12-24 | 策略与风控模块 2 新增「多策略回测与实盘加减仓引擎」（2011–2026 16 年 11 组 24 套策略、四格决策卡 / 精准触发价 / 逐年与样本外校验，共享组件全主题适配）；策略库新增「杠杆做多（不做空）」Tab 并默认选中（4 套仅做多策略真实回测、仓位恒 ≥ 0%）；策略库信号确认写明方向/触发条件并整行高亮已满足条件；策略库样本外校验改 ✅/❌ 并通过行加温柔浅红底；策略库逐年收益对比默认仅列跑赢年份并支持展开全部与全年涨跌列；修复不加杠杆口径下全部筛选点不动；全站顶部导航第 3 位新增「A股监控」Tab（`/ashare`，iframe 嵌入）；修复全站（含五风格主题页、根路径与旧路由跳转）sharecode 透传回归；细节优化 |
| 2026-12-23 | 纳指 ETF 预判 V2 重构为配置化多因子引擎并接入 161130 场内均价因子，升级为溢价走廊与杀溢价回归专版（按标的溢价天花板与高溢价钝化 Beta、国泰-华夏价差走廊、161130 均价锚、实时天花板警示胶囊，旧溢价轨迹/结构因子默认关闭），新增成交额区间与盘中 U 型量价拟合因子（5/10/20 日均额四象限 + 15 分钟进度拟合与天花板分流 + 停牌/零成交安全门控），旧页与五主题页共享因子贡献拆解；修复 V2 动态溢价双计与因子权重（正交溢价输入、T-1 历史、暂停申购去惩罚与组上限、双擎同向阻尼、161130 置信度提权、V2 复盘回退）；旧页底部新增 V1/V2 实时预判算法说明、昨日整点实例与逐步代入计算说明；策略与风控新增上涨驱动力拆解模块（5 维模型、三窗口切换、多源日线交集与 VIX 复用、全主题共享组件）；新增因子引擎单测与双视口验收；精简 README/AGENTS 更新说明并归档详细记录；细节优化 |
| 2026-12-22 | 非 ETF Tab 重组为 8 个并完成架构分层重构 Phase 1–6；新增线上 SQLite 备份下载；纳指 ETF V1/V2 校准、半点槽位、方向箭头与共享复盘增强；细节优化 |
| 2026-12-21 | 全站编号折叠节点与默认展开动效、预判 V1/V2 引导及差异对照、中期选举走势对比图、首页跳转 ETF、九紫离火扩员与 V2 停牌/跨日修复；细节优化 |
| 2026-12-20 | 纳指 ETF 预测升级（V2 夜盘双擎、未来一周与追赶预测、杀溢价评估）、全页编号折叠与共享节点组件、研究图表精简；细节优化 |
| 2026-12-19 | 纳指 ETF 每日复盘折叠区并入分标的开盘/收盘区间预判；细节优化 |
| 2026-12-18 | 全站折线图共享缩放与手势；纳指 ETF 对比与预测升级、每日复盘默认折叠；全站组件化与视觉优化；细节优化 |
| 2026-12-17 | 全站主题切换与五风格 ETF 主题页落地；新增全市场纳指 ETF 对比与走势图、共享顶栏/配置/置顶条/页内导航/自动回归与规范体系；细节优化 |
| 2026-12-16 | 纳指 ETF 实盘预测改为 15 分钟整点刷新，预判历史改为折线图并调整页面顺序与导航；细节优化 |
| 2026-12-15 | 发布 Release 1.2.0；新增设置面板与跨部署配置备份、机构新闻与美债基差监控；重构纳指 ETF 杀溢价算法与研究模块；细节优化 |
| 2026-12-14 | 新增九紫离火 Tab；ETF 预判改为场景×标的表格并增强多源容错；统一页脚与移动端适配；细节优化 |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 并预热 SQLite 缓存；细节优化 |
| 2026-12-12 | 新增全球美元流动性监控页（指标历史曲线、CDS、收益率曲线、信贷周期、净流动性判定） |
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node、原生前端、SQLite 缓存与种子基线） |

---

## 免责声明

本项目是**个人风险观察工具**，所有指标与信号仅供研究与记录，**不构成任何投资建议**。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议。

盘中数据可能延迟，极端行情下请以交易所与券商行情为准。使用本项目做出的任何投资决策，风险自负。

---

## License

[MIT](./LICENSE) © 2026 LuoYu
