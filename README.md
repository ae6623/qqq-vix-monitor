# QQQ / VIX 波动率与策略监控台

> 零第三方依赖的 Node.js 22+ 全站量化监控与智能盯盘看板：覆盖美股波动率、M5+ 五档策略、纳指 ETF 溢价/V2 预判与 QQQ 三策略、缠动买卖点、先行结构、CTA/CFTC 持仓、美元流动性与美债回购、大宗定价及九紫离火；内置 **27 套统一策略引擎 + 统一数据事实层 + 零 Token 哨兵 + DeepSeek 可选推理 + 企业微信主动推送**。

[![Release](https://img.shields.io/badge/release-v1.3.0-22c55e)](https://github.com/ae6623/qqq-vix-monitor/releases)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-online-22c55e)](https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC)

**在线体验** → 

https://qqq-luoyu.app.workbuddy.host/?sharecode=4YNRSKESKE (v2)

https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC （v1）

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
| 10 | 工厂大脑（3D 工厂） | `/factory` | Three.js WebGL 3D 生产工厂、AI 指标活体地图（QQQ 5 层 / 三 ETF 4 层）、华尔街 CIO 决策台（四象限/5 暗线/统一配仓/双杀压测）、大盘可回溯预警中心、报表大脑与 L0–L4 血缘图 |
| 11 | 共享组件库 & 哨兵 | `/api` · 顶栏「AI 哨兵」 | 39 个共享组件注册表与实时预览；全站顶栏「AI 哨兵」抽屉（Plan / 监控自愈 / 简报 / 追问 / 配置） |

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
| `DEPLOY_TOKEN` | 空（关闭） | 热更新部署接口令牌（请求头 Bearer 或路径令牌 `/api/admin/t/<token>/*`；仅存本机 `.env`/环境变量，绝不入库与配置备份） |
| `DB_BACKUP_TOKEN` | 空（沿用现有备份鉴权） | 数据库快照列表/下载/手动触发令牌 |

### 热更新部署与数据库备份

- 完整操作指南（原理、首次启用、令牌保存、发布/回滚、备份与排障）：[docs/热更新部署与数据库备份指南.md](./docs/热更新部署与数据库备份指南.md)。**`DEPLOY_TOKEN` 不要提交或写入文档/聊天**，请通过右上角「设置 → 数据备份 → 热更新部署令牌」保存（或平台环境变量）；保存后仅显示掩码 `••••••••`、无显示按钮、`reveal` 返回 403，遗失只能重新输入覆盖。
- 发布（需先提交干净工作区并配好本机 `DEPLOY_TOKEN`）：`DEPLOY_TOKEN=<DEPLOY_TOKEN> node scripts/release.js --url "https://<host>/etf?sharecode=<sharecode>"`；分享网关剥离鉴权头时加 `--path-token`（令牌编码进 `/api/admin/t/<token>/*` 路径、省略 `Authorization`，上传改用 multipart 表单字段不依赖 `X-*` 自定义头）。`--url` 也可只填域名，`--url` 中的 `sharecode` 会自动附加到全部接口请求。脚本自动打包当前 commit、上传制品、触发部署并轮询 `/api/version` 验证新版本存活；失败自动回滚到上一版本，也可 `POST /api/admin/deploy/rollback` 手动回滚；`--check` 仅预演校验，`--pack-only` 仅生成归档。
- 接口：`POST /api/admin/artifacts` · `POST /api/admin/deploy` · `GET /api/admin/deploy/status` · `POST /api/admin/deploy/rollback` · `GET /api/version`。
- 数据库持久快照存于 `data/backup-db/snapshots/`（含 sha256 与完整性校验元数据）：部署前自动快照、每日 23:50 自动快照；`GET /api/db/backups` 列表、`POST /api/db/backups` 立即生成、`GET /api/db/backups/<name>` 下载。保留策略：自动快照最多 7 份 / 14 天，手动与部署前快照 30 天，总上限 24 份。
- 版本目录与共享数据目录分离：设置 `APP_DATA_DIR` / `APP_CONFIG_DIR` 可让多个版本复用同一份数据与配置；详见 [openspec/specs/deploy-backup/spec.md](./openspec/specs/deploy-backup/spec.md)。

---

## 系统架构

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontFamily":"system-ui, -apple-system, 'PingFang SC', 'Microsoft YaHei', sans-serif","fontSize":"13px","primaryColor":"#ffffff","primaryTextColor":"#0f172a","primaryBorderColor":"#93c5fd","lineColor":"#3b82f6","clusterBkg":"#f8fbff","clusterBorder":"#bfdbfe","titleColor":"#1e3a8a","edgeLabelBackground":"#ffffff"}}}%%
flowchart LR
  subgraph Browser["① 浏览器层 · 16 页 / 37 组件"]
    direction TB
    Runtime["<b>window.App 运行时</b><br/>app-runtime · api-client<br/>ui-primitives · svg-chart-kit"]
    ShellUI["<b>共享壳层</b><br/>SiteHeader · SiteFooter<br/>SiteAiDrawer · StrategyGuide<br/>SitePinBanner · SitePageRail"]
    Runtime --> ShellUI
  end

  subgraph Edge["② 服务端接入 · 零构建资产包"]
    direction TB
    Middleware["<b>middleware.js</b><br/>Brotli / Gzip<br/>ETag / 304 · 限流"]
    Routes["<b>routes/*</b><br/>pages · market · strategy<br/>vol-m5 · ai-api · ops"]
    HtmlShell["<b>html-shell.js</b><br/>16 页统一壳层注入<br/>/assets/bundle/* 内存合并"]
    Scheduler["<b>scheduler.js</b><br/>预热 · 15m 刷新<br/>10m 哨兵 · 定策 · 简报"]
    Middleware --> Routes --> HtmlShell
    HtmlShell ~~~ Scheduler
  end

  subgraph Core["③ 数据 · 26 策略 · AI 闭环"]
    direction TB
    Strategies["<b>lib/strategies</b><br/>26 策略 / 14 分组<br/>indicators · macro-thresholds"]
    AiLoop["<b>lib/ai</b><br/>llm-client · tools · agent<br/>autopilot（未配即关闭）"]
    DataHub["<b>lib/data</b><br/>market-hub 多源降级<br/>fact-snapshot · WorldState<br/>0-Token diffFacts"]
    Cache["<b>缓存层</b><br/>api-cache · kv-cache<br/>L1 内存 · L2 SQLite · SWR"]
    Notify["<b>lib/notify.js</b><br/>企业微信 · 飞书<br/>钉钉 · Telegram"]
    Strategies --> AiLoop
    AiLoop --> DataHub
    DataHub --> Cache
    Cache ~~~ Notify
  end

  subgraph Storage["④ 持久化与外部数据源"]
    direction TB
    SQLite["<b>SQLite · dashboard.db</b><br/>kv · daily_closes<br/>analytics_* · AI 运维表<br/>+ data/seed/"]
    Upstreams["<b>外部数据源</b><br/>腾讯 · 东财 · 新浪 · Yahoo · FRED<br/>CFTC · 财政部 · CNN · RSS"]
    SQLite ~~~ Upstreams
  end

  Browser -- "HTML / bundle / API" --> Edge
  Edge -- "路由 / 调度" --> Core
  Core -- "SQLite / 上游" --> Storage

  classDef blue fill:#eff6ff,stroke:#3b82f6,stroke-width:1.5px,color:#1e3a8a
  classDef sky fill:#e0f2fe,stroke:#0284c7,stroke-width:1.5px,color:#075985
  classDef steel fill:#dbeafe,stroke:#2563eb,stroke-width:1.5px,color:#1e40af
  classDef deep fill:#f0f9ff,stroke:#0369a1,stroke-width:1.5px,color:#0c4a6e
  class Runtime,ShellUI blue
  class Middleware,Routes,HtmlShell,Scheduler sky
  class Strategies,AiLoop,DataHub,Cache,Notify steel
  class SQLite,Upstreams deep

  style Browser fill:#f8fbff,stroke:#bfdbfe,stroke-width:1.5px,color:#1e3a8a
  style Edge fill:#f8fbff,stroke:#bfdbfe,stroke-width:1.5px,color:#1e3a8a
  style Core fill:#f8fbff,stroke:#bfdbfe,stroke-width:1.5px,color:#1e3a8a
  style Storage fill:#f8fbff,stroke:#bfdbfe,stroke-width:1.5px,color:#1e3a8a
  linkStyle default stroke:#3b82f6,stroke-width:1.5px
```

- **AI-Native 极简闭环**：26 套策略负责确定性算账 → `fact-snapshot.js` 压缩为 ~2KB `WorldState` → 每 10 分钟零 Token `diffFacts` 巡检 → 工程故障优先 `heal_module` 自动自愈 → 交易冲突/高优急报按需唤醒 DeepSeek（未配 Key 时 0 Token 规则引擎无缝兜底）→ 企业微信推送。
- **零构建高性能**：`server/html-shell.js` 统一接管旧页与五主题页壳层注入，`/assets/bundle/*` 内存合并核心静态资源 + 原生 `zlib` Brotli/Gzip（调试单文件可设 `NO_ASSET_BUNDLE=1`）；首屏 20s+ → **0.83s**，缓存命中 1–4ms。

---

## 核心 API 与目录结构

| 接口分组 | 主要路径 |
|---|---|
| 运维与配置 | `/api/health` · `/api/cache/stats` · `/api/config` · `/api/config/backup` · `/api/restart` · `/api/version` · `/api/db/backup` · `/api/db/backups` · `/api/db/backups/<name>` |
| 热更新部署 | `POST /api/admin/artifacts` · `POST /api/admin/deploy` · `GET /api/admin/deploy/status` · `POST /api/admin/deploy/rollback`（网关场景等价路径令牌 `/api/admin/t/<token>/*`） |
| 市场与策略 | `/api/etf` · `/api/qqq-top3-strategy` · `/api/state` · `/api/retreat-radar` · `/api/chandong/signal` · `/api/strategy-lab` · `/api/vol/state` · `/api/leading` · `/api/cta` · `/api/cftc-speculative` · `/api/liquidity` · `/api/fed` · `/api/buybacks` · `/api/commodities` · `/api/lihuo` |
| 契约与组件库 | `GET /api/strategies` · `POST /api/strategies/evaluate` · `GET /api/components` · `GET /assets/bundle/:name` |
| AI 哨兵与大脑 | `GET /api/ai/overview` · `GET /api/ai/factory` · `GET /api/ai/brain/overview` · `GET /api/ai/brain/report` · `POST /api/ai/brain/report/push` · `POST /api/ai/run` · `POST /api/ai/ask` · `POST /api/ai/events/dismiss` · `GET/POST /api/ai/config` · `POST /api/ai/notify/test` · `POST /api/ai/llm/test` |

```text
.
├── server.js & server/      # HTTP 入口、middleware（br/gzip）、html-shell（统一壳层/bundle）、routes/*、scheduler
├── lib/
│   ├── data/                # market-hub（统一多源/健康度）+ fact-snapshot（WorldState & 0-Token diffFacts）
│   ├── strategies/          # 26 策略契约、共享指标库 indicators.js、统一宏观阈值 macro-thresholds.js
│   ├── ai/                  # llm-client（DeepSeek 预设/未配关闭）、tools（6 白名单）、agent、autopilot(-rules)、brain/*（指标/CIO/量化补盲模块化子引擎）
│   ├── notify.js & db.js    # 企业微信首选推送器、SQLite（含 3 张 AI 运维表）与 JSON 降级
│   └── ...                  # etf / vol / liquidity / fed / buybacks / cta / cftc / leading / commodities / lihuo
├── public/                  # 11 旧页 + etf-themed/ 5 主题页 + core/（window.App）+ vendor/（Three.js）+ 39 个共享组件
├── scripts/                 # lint-arch.js 架构门禁 + 20 套离线单测（scripts/test-*.js）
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
| 2026-12-29 | 修复纳指 ETF V2 盘前实时预判跳水与华夏 513300 下跌日过度看空（量价因子前置回退、警示区下跌日阻尼 ×0.45、默认关闭静态价差割裂因子）；修复 QQQ 扩展时段新浪时间解析滞后 16h 误判并新增 Webull/CNBC 免登备源，调优 161130 早盘成交额门槛至 0.01 亿；新增 V2 横向三标的默认折叠算法日志；全站共享页脚新增数据源连通状态红绿点与一键重测（`/api/sources/status`）；`/m5` 与 `/etf`（含五主题页）新增首屏极简「模块 0」红/绿 B/S 信号大屏（上总 B/S + 下三栏分项，震荡归 B）；新增一键热更新部署 `scripts/deploy-live.js`、零 Token 线上版本自愈巡检 `scripts/watch-live-deploy.js` 与部署 skill；发布 Release 1.3.0（版本号同步 1.3.0，提供源码 tar.gz/zip 与 SHA-256 校验）；细节优化 |
| 2026-12-28 | 修复相似 K 线三只纳指 ETF 日线停在上一交易日（收盘后不更新）：抓取统一 curl 优先并拒绝 HTML/空响应、按 A 股交易日 15:05 收盘判定新鲜度并自动补齐、腾讯失败始终走新浪兜底且不覆盖 qfq 历史、stale 结果 60 秒自动重试；细节优化 |
| 2026-12-27 | 策略与风控与纳指 ETF（含五主题页）新增共享「相似 K 线形态匹配与关键点位推演」模块（压力/0.618/支撑/量度/失效、去趋势四维匹配、MA200 体制加权与经验贝叶斯收缩、Walk-Forward 自检）；纳指 ETF V2 新增每 15 分钟预测 K 图（兼容 10:30 停牌模板、线性终点锚定/纯形态切换与 Shadow 因子，V1 零改动）；策略增至 27 套、共享组件增至 38 个；新增接口推送式热更新部署与自动回滚（上传校验→不可变版本目录→健康/版本握手→失败自动回滚与手动回滚、发布脚本），以及数据库持久快照（部署前自动备份、每日定时快照、列表/下载/手动触发）；部署令牌设置只写脱敏（保存后仅掩码、不可查看明文）与自动更新使用指南；部署接口新增路径令牌兼容网关剥离请求头；共享相似 K 线日 K / 15m 升级统一悬停十字准星、高亮点、浮层四边翻转与鼠标/触控读数（并修复移动端摘要换行溢出）；共享相似 K 线日 K / 15m 接入共享横纵缩放与底部时间轴、重做头部信息层级并加宽移动端画布（M5 362px / 主题页 338px）、修复主题页嵌套缩放被外层容器重绘重置；相似 K 线顶部收敛为单一状态卡（左色条 + 实心方向胶囊 + 3 行键值）并将切换控件独立成行；相似 K 线双栏整块加统一外框（左右双栏共用单一外框、内部去重复边框且不缩窄移动端画布）；M5 策略与风控页模块重排（量化买卖点由模块 ③ 挪至 ②、撤退雷达顺延 ③，页内导航同步）；修复相似 K 线悬停准星、价格刻度等读数颜色不可见（未定义语义 token 收敛至 canonical token，并补齐五主题页 `--c-*` 语义 token 桥接）；新增全站 Tab（10 个）与模块（71 个）结构化注册表、数据源定义及设置面板动态排序（SQLite 持久化 + 内存缓存首屏注入与热生效）；相似 K 线双栏统一外框改用主题强调色 1px 描边提升各主题可见性；设置面板桌面弹窗由 720px 加宽至 1120px（移动端保持全宽）；修复布局注册表默认顺序覆盖 M5 模块重排（② 量化买卖点 / ③ 撤退雷达）；共享相似 K 线全档位斐波那契（0.382/0.5/0.618/0.786 及扩展 1.272/1.618）以亮琥珀底黑字胶囊与档位条完整展示、左右双栏分模块各自加主题强调色外框；设置面板桌面弹窗加宽至 1380px、加高至 calc(100vh - 24px) 并增大行内留白与输入宽度；全站新增共享 Aa 视图偏好面板（右上角入口，页面缩放默认 80% 三档、字体大小与模块间隔三档，localStorage 持久化，固定浮层反比缩放）；纳指 ETF 相似 K 线新增溢价走势半参数 OU+相似波段引擎与一核双视图（主图正交叠加开关 + 同步溢价副图 + 双 0.618 共振 + 可折叠独立溢价详图）；共享设置面板配色统一收敛到规范 `--c-*` 语义 Token（删除 `themes.css` 设置面板覆盖与 `.eyebrow` 类泄漏），修复白/黑主题下标题、未选中 Tab 与排序页文字不可见；全站顶栏新增运行时版本徽标（自动读取 `/api/version` 显示版本号+commit/旧版警示，支持移动端收敛与接口失败兜底）；顶栏精简为左上角纯 Logo（删除 Logo 旁全部介绍文字与静态兜底标题）、版本徽标移至最右上角独立角标区与更新时间同排、操作栏独占第二行不拥挤；相似 K 线双栏模块自适应等高（桌面顶部区与含溢价副图的图表按双栏最大值统一高度，脚注逐行对齐无底部空白，移动端保持单列自然高度）；PL/PA 期货改用腾讯数据源（`hf_XPT`/`hf_XPD` 实时行情 + 新浪 XPT/XPD 历史合并、北京时间转美盘交易日，消除 `yahoo:PL=F`/`PA=F` 连续失败告警）；已恢复数据源的旧 `ops:source:*` 告警自动归档；全站相似 K 线模块（M5 / 纳指 ETF 双栏 / 五主题页 / 独立溢价 / 接口与策略校准默认）默认推演周期统一为未来5日；相似 K 线解释说明按多空/方向语义着色（多红空绿、向上红+⬆️、向下绿+⬇️）并高亮判定价格、日K/15m压力线绿/支撑线红；细节优化 |
| 2026-12-26 | QQQ 三大稳健策略升级为四档阶梯波段「高抛低吸」引擎；完成架构现代组件化 P0–P3（Brotli/Gzip、零构建资产包、统一壳层与 App 运行时、架构门禁）；策略补齐至 26 套 / 14 分组；落地 AI-Native 智能盯盘闭环、L0–L4 物理数据底仓与尾 Tab `/factory` Three.js 3D 生产工厂、全站动态数据血缘图、AI 指标活体导航地图、华尔街 CIO 跨市场联动决策台（四象限政体/5 暗线/统一配仓/双杀压测/6 项量化微结构补盲雷达）、指标预警与技术全自动拉新自愈双模块拆分及报表大脑，并完成 AI 大脑前后端模块化重构；全站六大 Tab 反哺华尔街微结构指标、去 Yahoo 单点拦截兜底与 P0 漏读/MA20 空值修复；策略与风控模块 2 新增「本次反弹撤退雷达」（含境内东财股吧情绪源与诚实缺数标注）；新增全站可配置信息提示弹框；修复腾讯行情兜底未解析 IOPV；修复核心缓存长期陈旧与休市误报；细节优化 |
| 2026-12-25 | 资金流新增 CFTC 全球资产投机持仓；纳指 ETF V2 支持美股休市日境内定价；策略与风控新增量化美股买卖点分析系统；QQQ 三大稳健策略组件上线并统一全站模块编号折叠；共享组件库与 `/api` 组件库页发布；细节优化 |
| 2026-12-24 | 新增多策略回测与实盘加减仓引擎；策略库新增仅做多 Tab；顶部导航新增 A 股监控；修复 sharecode 透传回归；细节优化 |
| 2026-12-23 | 纳指 ETF V2 重构为配置化多因子引擎（溢价走廊与杀溢价回归、161130 均价因子）；策略与风控新增上涨驱动力拆解；补充 V1/V2 算法说明；细节优化 |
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
