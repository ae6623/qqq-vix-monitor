# QQQ / VIX 波动率与策略监控台

> 一个零依赖的 Node.js 实时看板，把「市场情绪」「波动率结构」「仓位档位」三件事放在同一屏。

[![Release](https://img.shields.io/badge/release-v1.1.0-22c55e)](https://github.com/ae6623/qqq-vix-monitor/releases/tag/v1.1.0)
[![Node](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)
[![Live Demo](https://img.shields.io/badge/demo-online-22c55e)](https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP)

**在线体验** → https://luoyu.app.workbuddy.host/?sharecode=OAILIT5XPP

---

## 两页效果

### 1. 波动率总览

情绪仪表盘、VIX × QQQ 双轴叠加、六张关键报价卡、日内分钟线。

![波动率总览](./docs/screenshots/01-volatility-overview.png)

### 2. M5+ 策略看板

五盏灯（2 技术 + 3 宏观）判定 → 四档仓位 → 利润安全池与自动价位。

![M5+ 策略看板](./docs/screenshots/02-m5-strategy.png)

---

## 它解决什么问题

盯盘的人真正需要的不是「更多指标」，而是**一个能直接指向动作的结论**。这个项目把两件事拆开做：

| 页面 | 回答的问题 |
|---|---|
| `/` 波动率总览 | 现在市场有多怕？恐惧情绪是在升温还是降温？ |
| `/m5` M5+ 策略 | 我现在该拿多少仓位？五个灯里几个亮着？ |

### 波动率总览

- **CNN Fear & Greed**：仪表盘 + 近 120 天走势，悬停显示「分数 + 中文评级」并按评级着色
- **VIX × QQQ 双轴叠加**：VIX 抬升通常对应 QQQ 回落，一眼看背离
- **六张卡片**：QQQ / SPY（持仓标的前置）、VIX / VVIX / VXN（波动率三维）、期限结构（是否倒挂）
- **分钟级图表**：VIX 日内走势、VIX9D→VIX→3M→6M 期限曲线、QQQ 分钟价量、SPY 日内
- **告警规则**：VIX 急涨、绝对水平、期限倒挂、高位回落放量反弹

### M5+ 策略看板

- **五盏灯**：2 技术灯（趋势 / 波动）+ 3 宏观灯（政策利率 / 信用利差 / 实际利率）
- **四档仓位**：满血进攻（1.5x TQQQ）→ 减速进攻（100% TQQQ）→ 普通回调（100% QQQ）→ 彻底防守（SGOV）
- **自动价位**：买入 / 卖出触发价、利润安全池、再平衡规则

---

## 快速开始

环境要求：**Node.js 22+**（用到内置 `node:sqlite`，零第三方依赖，无需 `npm install`）。

```bash
git clone https://github.com/ae6623/qqq-vix-monitor.git
cd qqq-vix-monitor
node server.js
```

打开 http://127.0.0.1:8787/ 即可。

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `8787` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `HTTPS_PROXY` | 空（直连） | 可选。仅访问受限网络时设置；配置后先走代理，失败自动回退直连 |
| `FRED_API_KEY` | 内置只读 key | 可选。覆盖 FRED 默认 key |

> 首次启动会从 `data/seed/` 复制一份真实数据基线（缺失才复制，不覆盖），页面立刻有数据可看。之后所有请求走内存缓存，毫秒级响应。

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

页面右上角「设置」可配置数据源凭据（FRED / Treasury）、翻译服务（百度翻译 APPID / 密钥）与运行参数（PORT / HOST / HTTPS_PROXY）。保存时按分组写入运行实例的 SQLite（`app-config`）、本地 `.env` 与历史快照；但这些文件都在 `.gitignore` 中，**重新部署按仓库重建容器/文件系统后会被清空**（`data/seed/base.db` 不包含配置）。密钥不应提交进仓库，跨部署请任选：

1. **平台环境变量**（云端长期部署推荐）：在部署平台设置同名环境变量（如 `BAIDU_TRANSLATE_APPID`、`BAIDU_TRANSLATE_SECRET`、`FRED_API_KEY`），实例启动即可读取，且自动恢复不会覆盖已有值。
2. **本浏览器自动备份恢复**：设置面板打开/保存时会把当前非空配置备份到当前浏览器 `localStorage`（仅同源本浏览器可见，不提交仓库、不发第三方）。新部署后在同一浏览器打开页面，会自动恢复服务端缺失的**非重启项**（数据源凭据 / 翻译服务），并在下次打开设置面板时提示恢复条目数；端口等需重启项不自动恢复，已有值不覆盖。清空某项并保存会同步移除备份，不会被错误恢复。
3. **导出 / 导入备份文件**：设置面板底部「导出备份」下载 `luoyu-config-backup-YYYYMMDD.json`（含明文密钥，勿分享或提交仓库）；「导入备份」选择该 JSON，按配置 schema 过滤后整包保存，含需重启项时走原有重启验证/失败回滚流程，可用于跨浏览器或跨设备迁移。

---

## 架构

```
浏览器
  │
  ├─ /                 → public/vol.html + vol.js  （波动率总览）
  └─ /m5               → public/index.html + app.js（M5+ 策略）

server.js (HTTP, 零框架)
  │
  ├─ lib/api-cache.js   三层缓存编排 + 启动预热
  │    ├─ L1 lib/mem-cache.js   内存（µs）+ single-flight 合并并发
  │    ├─ L2 lib/db.js          SQLite（ms）kv / daily_closes / daily_meta
  │    └─ L3 上游                Yahoo Finance / CNN / FRED（秒级，有限流）
  │
  ├─ lib/vol-core.js    波动率快照采集、日线/分钟线加载
  ├─ lib/vol-data.js    Yahoo / FRED 抓取与解析
  ├─ lib/fear-greed.js  CNN Fear & Greed 抓取
  ├─ lib/vol-alerts.js  告警规则与写入
  └─ lib/rate-limit.js  IP 限流 + 并发上限
```

### 缓存分层

| 数据 | TTL | 位置 |
|---|---|---|
| 波动率快照 | 30 分钟 | 内存 + SQLite |
| 情绪指数 | 10 分钟 | 内存 + SQLite |
| 日线 | 12 小时 | 内存 + SQLite |
| 分钟线 | 30 分钟 | 内存 |
| M5+ 状态 | 2 分钟 | 内存 + `state-cache.json` |

三条关键设计：

1. **Stale-while-revalidate**：数据过期先返回旧值，后台刷新，用户不为「刚好过期」等网络
2. **Single-flight**：同一 key 的并发请求共享一个 Promise，防止刷接口打穿上游
3. **启动即预热**：0s 读库 → 内存，1s 情绪，3s 波动率，30s 叠加图，首屏任意时刻都是内存命中

实测：首屏 20s+ → **0.83s**；接口从秒级降到 **1–4ms**。

---

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/vol/state` | 波动率快照 + 情绪指数（组合响应） |
| GET | `/api/fear-greed` | CNN 情绪指数（含 120 天历史） |
| GET | `/api/vol/overlay?days=126` | VIX × QQQ 叠加序列 |
| GET | `/api/vol/alerts?limit=30` | 告警记录 |
| GET | `/api/state?refresh=1` | M5+ 策略状态 |
| GET | `/api/health` | 健康检查（不限流） |
| GET | `/api/cache/stats` | 缓存与限流状态（不限流） |

限流：单 IP 300 次/分钟、并发 100，超限返回 429/503 + `Retry-After`。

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

---

## 项目结构

```
.
├── server.js                # HTTP 服务 + 路由 + M5+ 状态计算
├── lib/
│   ├── api-cache.js         # 三层缓存编排、预热、序列化缓存
│   ├── mem-cache.js         # 内存缓存 + single-flight
│   ├── db.js                # SQLite 存储层（node:sqlite，失败退回 JSON）
│   ├── rate-limit.js        # IP 限流 + 并发上限
│   ├── vol-core.js          # 波动率快照采集
│   ├── vol-data.js          # Yahoo / FRED 抓取解析
│   ├── fear-greed.js        # CNN 情绪指数
│   ├── seed.js              # 种子数据恢复（首次部署兜底）
│   └── vol-alerts.js        # 告警规则
├── public/
│   ├── vol.html / vol.js / vol.css     # 波动率总览页
│   ├── index.html / app.js             # M5+ 策略页
│   └── styles.css                       # 共用样式
├── scripts/vol-monitor.js   # 命令行监控（一次性 / 循环）
├── data/
│   └── seed/                # 种子基线（真实数据快照，随仓库分发）
├── docs/                    # 需求记录、效果图
├── openspec/                # 变更提案与规范
│   ├── changes/             # 每个需求一个目录
│   └── specs/               # 沉淀后的长期规范
└── AGENTS.md                # Agent 协作约定
```

---

## 数据来源

| 来源 | 数据 |
|---|---|
| Yahoo Finance | VIX / VVIX / VXN / VIX9D / VIX3M / VIX6M 分钟线，QQQ / SPY / TQQQ / SGOV 日线与分钟线 |
| CNN | Fear & Greed Index（当前值 + 120 天历史 + 历史对比） |
| FRED | `DFF`（联邦基金利率）、`BAA10Y`（信用利差）、`DFII10`（10 年期实际利率） |

---

## 更新说明（精简版）

按日期记录核心迭代变化，每次更新在表格末尾追加一行（与 `AGENTS.md` 同步维护）。

| 日期 | 核心迭代变化 |
|---|---|
| 2026-12-11 | 开源波动率总览 + M5+ 策略看板基础设施（零依赖 Node + 原生前端 + SQLite 缓存 + 内置种子数据基线） |
| 2026-12-12 | 新增全球美元流动性监控页（指标展开历史曲线、CDS、收益率曲线、信贷周期、净流动性四层判定） |
| 2026-12-13 | 新增 QQQ 先行、机构持仓/新闻、美债回购 Tab；抽取公共 nav/ui-kit 组件并预热 SQLite 缓存 |
| 2026-12-14 | 新增「九紫离火」Tab；ETF 预判改为场景×标的表格并增强多源容错；全站统一页脚版本号/底部说明/跑马灯与移动端适配 |
| 2026-12-15 | 全站设置面板与跨部署配置备份恢复；机构新闻正文与 36 源；美债基差套利监控；纳指 ETF 杀溢价算法 P0–P2 重构（三口径、动态公允价值、传导对齐、归因、研究模块）、5 日杀溢价评估卡与历史类比回测概率/目标价位/回撤统计 |

---

## 免责声明

本项目是**个人风险观察工具**，所有指标与信号仅供研究与记录，**不构成任何投资建议**。

盘中数据可能延迟，极端行情下请以交易所与券商行情为准。使用本项目做出的任何投资决策，风险自负。

---

## License

[MIT](./LICENSE) © 2026 LuoYu
