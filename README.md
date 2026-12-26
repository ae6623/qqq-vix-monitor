# QQQ / VIX 波动率与策略监控台

> 零第三方依赖的 Node.js 22+ 全站量化监控与智能盯盘看板：覆盖美股波动率、M5+ 五档策略、纳指 ETF 溢价/V2 预判与 QQQ 三策略、缠动买卖点、先行结构、CTA/CFTC 持仓、美元流动性与美债回购、大宗定价及九紫离火；内置 **26 套统一策略引擎 + 统一数据事实层 + 零 Token 哨兵 + DeepSeek 可选推理 + 企业微信主动推送**。

[![Release](https://img.shields.io/badge/release-v1.2.0-22c55e)](https://github.com/ae6623/qqq-vix-monitor/releases)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-online-22c55e)](https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC)

**在线体验** → https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC

---

## 全站模块一览

| # | 模块 | 路由 | 核心能力 |
|---|---|---|---|
| 1 | 纳指 ETF 监控 | `/etf`（及 5 套主题页） | 513100/513300/159509 实时溢价、V1/V2 预判与每日复盘、QQQ 三大稳健策略（四档阶梯波段）、中期选举对比与全市场对比 |
| 2 | 策略与风控（M5+） | `/m5` | 五维信号灯与五档仓位、量化美股买卖点（三周期+预B/预S+全池扫描）、16 年多策略回测库、上涨驱动力拆解 |
| 3 | A 股监控 | `/ashare` | 关联 A 股面板（iframe 嵌入，支持 `sharecode` 透传） |
| 4 | 波动率与情绪 | `/vol` | 四维波动率风控（同标的 VRP）、CNN Fear & Greed、VIX×QQQ 双轴、分钟线与 36 条金融/AI 动态 |
| 5 | 纳指先行与结构 | `/leading` | 半导体（SOXX/SOXL）、Mag7+MU、广度与跨市场先行、Smart Money 风格轮动 |
| 6 | 资金流与仓位 | `/flows` | CTA 趋势与跨资产仓位、CFTC 华尔街周度持仓、CFTC 全球 8 资产投机持仓（金融 TFF + 商品 Disaggregated） |
| 7 | 美元流动性与利率 | `/liquidity` | 美联储净流动性四层判定、收益率曲线、信用/套息、美联储路径与萨姆规则、美债回购与 10Y 基差套利 |
| 8 | 宏观大宗定价 | `/commodities` | 原油/黄金/白银/铜宏观锚、金银/铜金/裂解价差与 QQQ 相关性 |
| 9 | 九紫离火 | `/lihuo` | 五行强弱趋势与雷达图、干支择日与离火核心资产（命理研究参考，非投资建议） |
| 10 | 共享组件库 & 哨兵 | `/api` · 顶栏「AI 哨兵」 | 33 个共享组件注册表与实时预览；全站顶栏「AI 哨兵」抽屉（Plan / 监控自愈 / 简报 / 追问 / 企微与 DeepSeek 连通测试） |

> 兼容旧路由 302：`/institutional` → `/flows#cftc`、`/cta` → `/flows`、`/fed` → `/liquidity#fed`、`/buybacks` → `/liquidity#buybacks`。界面截图存档在 [`docs/screenshots/`](./docs/screenshots/)。

---

## 快速开始

环境要求：**Node.js 22+**（内置 `node:sqlite`，零第三方依赖，无需 `npm install`）。

```bash
git clone https://github.com/ae6623/qqq-vix-monitor.git
cd qqq-vix-monitor
node server.js
```

浏览器打开 http://127.0.0.1:8787/ 即可（首次启动自动从只读种子 [`data/seed/`](./data/seed/) 恢复真实基线，首屏毫秒级出数）。

### 核心配置（环境变量或右上角「设置」面板）

支持环境变量 > SQLite `app-config` > `.env` 读取，设置面板支持导出/导入备份与跨部署本浏览器自动恢复（完整示例见 [`.env.example`](./.env.example)）：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` / `HOST` | `8787` / `0.0.0.0` | 服务端口与监听地址 |
| `WECOM_WEBHOOK_URL` | 空 | **企业微信群机器人 Webhook**（首选 IM 通道，接收 P0 急报与每日简报；**仅存本机 `.env`/环境变量，绝不写入 SQLite 防 fork 泄漏**） |
| `AI_API_KEY` | 空（关闭 LLM） | **留空即关闭 LLM（零 Token 规则哨兵运行）**；填入 DeepSeek Key 自动直连 `deepseek-chat`（**仅存本机 `.env`/环境变量，绝不写入 SQLite**） |
| `AI_BASE_URL` / `AI_MODEL` | DeepSeek 预设 | 可选覆盖渠道与模型（支持 `deepseek-chat` / `deepseek-reasoner` / OpenAI 兼容 / 本机 Ollama） |
| `AI_DAILY_TOKEN_CAP` | `120000` | 启用 LLM 后的每日 Token 硬顶，达上限自动切回规则模式 |
| `FRED_API_KEY` / `BAIDU_TRANSLATE_*` / `HTTPS_PROXY` | 可选 | FRED 数据源、新闻中文翻译、上游代理（留空直连） |

---

## 系统架构

```mermaid
flowchart TB
  subgraph Browser["① 浏览器层（10 旧页 + 5 主题页 + /api 组件库，共 16 页 · 33 共享组件）"]
    Runtime["window.App（app-runtime / dom-utils / api-client / ui-primitives / svg-chart-kit / chart-time-brush）"]
    ShellUI["共享壳层（SiteHeader + AI 哨兵抽屉 SiteAiDrawer / SiteFooter + 策略说明 StrategyGuide / SitePinBanner / SitePageRail）"]
    Runtime --> ShellUI
  end

  subgraph Edge["② 服务端接入与零构建合并（Node 22+ 原生 http）"]
    Middleware["server/middleware.js（Brotli/Gzip + ETag/304 + 限流）"]
    HtmlShell["server/html-shell.js（16 页统一壳层注入 & /assets/bundle/* 内存合并）"]
    Routes["server/routes/*（pages / market / vol-m5 / strategy / component / ai-api / ops）"]
    Scheduler["server/scheduler.js（预热 + 15m 刷新 + 10m 零 Token 哨兵心跳 + 08:30/21:00 定策 + 15:15/05:30 简报）"]
    Middleware --> Routes --> HtmlShell
  end

  subgraph Core["③ 统一数据层 · 26 策略核心 · AI-Native 闭环（零依赖 CommonJS）"]
    DataHub["lib/data/（market-hub 多源降级与健康追踪 + fact-snapshot 2KB WorldState & 0-Token diffFacts）"]
    Strategies["lib/strategies/（26 策略 / 14 分组 + indicators.js 共享指标库 + macro-thresholds.js 统一阈值）"]
    AiLoop["lib/ai/（llm-client DeepSeek 开箱/未配即关闭 + 6 白名单工具 tools + 单智能体 agent + autopilot 全链路）"]
    Notify["lib/notify.js（企业微信首选 Markdown + errcode 校验，兼容飞书/钉钉/Telegram）"]
    Cache["lib/api-cache.js + lib/kv-cache.js（L1 内存 + L2 SQLite · SWR + Single-Flight）"]
    AiLoop --> DataHub
    AiLoop --> Strategies
    AiLoop --> Notify
    DataHub --> Cache
  end

  subgraph Storage["④ 持久化与外部数据源"]
    SQLite["SQLite data/dashboard.db（kv / daily_closes / analytics_* 7 表 / market_facts · agent_events · agent_runs 3 表）+ data/seed/"]
    Upstreams["腾讯 / 东财 / 新浪 / Yahoo / FRED / CFTC / 美国财政部 / CNN / RSS"]
  end

  Browser -- "HTML · /assets/bundle/* · /api/*" --> Edge
  Routes --> Core
  Scheduler --> Core
  Cache --> SQLite
  AiLoop --> SQLite
  DataHub --> Upstreams
```

- **AI-Native 极简闭环**：26 套策略负责确定性算账 → `fact-snapshot.js` 压缩为 ~2KB `WorldState` → 每 10 分钟零 Token `diffFacts` 巡检 → 工程故障优先 `heal_module` 自动自愈 → 交易冲突/高优急报按需唤醒 DeepSeek（未配 Key 时 0 Token 规则引擎无缝兜底）→ 企业微信推送。
- **零构建高性能**：`server/html-shell.js` 统一接管旧页与五主题页壳层注入，`/assets/bundle/*` 内存合并核心静态资源 + 原生 `zlib` Brotli/Gzip（调试单文件可设 `NO_ASSET_BUNDLE=1`）；首屏 20s+ → **0.83s**，缓存命中 1–4ms。

---

## 核心 API 与目录结构

| 接口分组 | 主要路径 |
|---|---|
| 运维与配置 | `/api/health` · `/api/cache/stats` · `/api/config` · `/api/config/backup` · `/api/restart` |
| 市场与策略 | `/api/etf` · `/api/qqq-top3-strategy` · `/api/state` · `/api/chandong/signal` · `/api/strategy-lab` · `/api/vol/state` · `/api/leading` · `/api/cta` · `/api/cftc-speculative` · `/api/liquidity` · `/api/fed` · `/api/buybacks` · `/api/commodities` · `/api/lihuo` |
| 契约与组件库 | `GET /api/strategies` · `POST /api/strategies/evaluate` · `GET /api/components` · `GET /assets/bundle/:name` |
| AI 哨兵与企微 | `GET /api/ai/overview` · `POST /api/ai/run` · `POST /api/ai/ask` · `POST /api/ai/events/dismiss` · `GET/POST /api/ai/config` · `POST /api/ai/notify/test` · `POST /api/ai/llm/test` |

```text
.
├── server.js & server/      # HTTP 入口、middleware（br/gzip）、html-shell（统一壳层/bundle）、routes/*、scheduler
├── lib/
│   ├── data/                # market-hub（统一多源/健康度）+ fact-snapshot（WorldState & 0-Token diffFacts）
│   ├── strategies/          # 26 策略契约、共享指标库 indicators.js、统一宏观阈值 macro-thresholds.js
│   ├── ai/                  # llm-client（DeepSeek 预设/未配关闭）、tools（6 白名单）、agent、autopilot
│   ├── notify.js & db.js    # 企业微信首选推送器、SQLite（含 3 张 AI 运维表）与 JSON 降级
│   └── ...                  # etf / vol / liquidity / fed / buybacks / cta / cftc / leading / commodities / lihuo
├── public/                  # 10 旧页 + etf-themed/ 5 主题页 + core/（window.App）+ 33 个共享组件
├── scripts/                 # lint-arch.js 架构门禁 + 14 套离线单测（scripts/test-*.js）
├── data/seed/               # 只读真实种子基线（初次启动零空白）
├── docs/ & openspec/        # 需求记录（REQ）、变更提案（changes）与长期规范（specs）
└── AGENTS.md                # 协作契约、强制流程与架构铁律
```

---

## 参与开发与规范

无论人类或 AI Agent，动手前必读 [`AGENTS.md`](./AGENTS.md) 与 [`openspec/specs/`](./openspec/specs/)：

- **强制流程**：`git pull --rebase` → `docs/REQ-*.md` → `openspec/changes/<id>/{proposal,tasks}.md` → 实现 → 架构门禁（`node scripts/lint-arch.js`）+ 单测 + 浏览器实测 → 完成 openspec → 语义化提交 & push。
- **核心规范**：[视觉规范](./openspec/specs/visual-design/spec.md)（涨红 `#f87171` 跌绿 `#34d399`、对比度 ≥ 4.5）· [组件规范](./openspec/specs/components/spec.md)（单一事实来源、严禁复制）· [开发规范](./openspec/specs/development/spec.md) · [数据与缓存](./openspec/specs/data-and-cache/spec.md) · [测试与发布门槛 G1–G8](./openspec/specs/testing/spec.md)。

---

## 更新说明（精简版）

按日期倒序记录核心迭代变化（最新在上）；同一日期只能有一行、只写大方向摘要，小细节统一归为「细节优化」，与 `AGENTS.md` 同步维护。完整历史细节与验收记录见 [docs/CHANGELOG.md](docs/CHANGELOG.md)。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-26 | QQQ 三大稳健策略升级为四档阶梯波段「高抛低吸」引擎（40%/60%/80%/100% 永不清仓，缓存 v8）；完成架构现代组件化 P0–P3 首阶段（Brotli/Gzip 与 5 零构建资产包、15 页统一 html-shell、lint-arch 门禁与统一 App 运行时）；全站组件去重与策略组件化补齐（13→26 策略 / 14 分组，新增共享指标库与统一宏观阈值，完成除 ETF V1 外全站量化算法深度优化）；落地 AI-Native 极简智能盯盘全链路重构（统一数据底座 `market-hub` + 2KB `WorldState` 事实层 + 纳指国泰/华夏/纳指科技三标的监控 Plan + 零 Token 哨兵 Diff + 6 白名单工具与分阶段专业量化 Prompt + DeepSeek 开箱即用且未配即关闭零 Token + 企业微信首选通道 + 全站五页签 `SiteAiDrawer` 含 SVG 图表复盘简报、问/答气泡流与不落库 `.env` 专属配置面板，精简 README 并同步 AGENTS 与 33 组件库）；细节优化 |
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

## 免责声明 & License

本项目是**个人风险观察工具**，所有指标、策略与 AI 简报仅供研究与记录，**不构成任何投资建议**；九紫离火模块为命理研究与娱乐模块，同样不构成投资建议。盘中数据可能延迟，交易请以交易所与券商行情为准。

[MIT](./LICENSE) © 2026 LuoYu
