# 架构设计文档：AI-Native 指标大脑、QQQ/ETF 全链路预警地图、报表大脑与自愈闭环升级

- 日期：2026-12-26
- 状态：设计定稿（待按 Phase A → B → C 分期实施）
- 关联基线：
  - 数据底仓物理固化（Phase 1–3 已合入 `27aff3e` / `dc11758`）：44 项 L0–L4 数据资产、89 条无环 DAG 依赖边、5 张 SQLite 物理表、`/factory` 动态数据血缘图
  - 策略与风控模块 ②（已合入 `693d1c4` / `d05f0aa`）：本次反弹撤退雷达（含中国境内直连东财股吧与 CNN `put_call_options`）
- 硬约束：**零第三方 npm 依赖、零构建工具、Node 22 原生 `node:sqlite`、严禁改动冻结的纳指 ETF V1 预判核心算法、禁止开启子 Agent**

---

## 一、用户核心诉求（原文留档）

> 停止一切任务，
> 1. 刚才我们已经搞完了数据层链路，现在需要在 ai-大脑，增加 ai-native 闭环，也就是在数据底仓、数据可视化基础上，开搞指标的可视化，你看所有 tab 都是一堆杂乱无章的各种监控项，并没有形成一个大脑的整体，你根据我们已有的数据和各种监控，再做一个全链路的预警大脑、链路大脑、报表大脑，qqq 指标的预警链路，etf 的预警链路（就像 ai 哨兵一样，看到完整链路，同时 ai 哨兵也可以利用这一些改动做改进），这样我们的大脑就不再是单点，而是活的地图导航；
> 2. 预警归因与一键处置中心里面不应该只是技术链路的问题，应该是增加对大盘监测的预警，比如我们的这些指标，已经是一盘整体了，那它哪里出问题，怎么得出的这些预警，出一个可回溯的链路才是；
> 3. 有一些小 bug 改进，比如如果检测出有问题，比如一键自愈刷新，应该去自动执行；老规矩

---

## 二、现状深度诊断与已实锤 Bug 定位

### 2.1 架构层面三大缺口

| # | 现状问题 | 具体表现 | 必须达到的终态 |
|---|---|---|---|
| 1 | **10 个 Tab 是“指标孤岛”，缺少顶层“活地图导航”** | `/etf`、`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo` 各自罗列几十个监控项，用户看不出全站指标如何层层传导并最终决定 QQQ 与纳指 ETF 的仓位/杠杆动作。 | 在工厂大脑构建 **指标大脑（QQQ 预警链路 + 纳指 ETF 预警链路）**：一图看清 `底层数据源 → 中间指标 → 策略评分 → 最终裁决`，点击任一亮警节点既可看证据链，又可**一键导航直达原 Tab 对应模块（带 `#anchor` 自动展开）**。 |
| 2 | **预警归因中心偏“运维”缺“大盘研判”** | 当前 `/factory` 的「预警归因与一键处置中心」里充斥着 `ops:stale:*` 缓存陈旧告警，缺少针对大盘、QQQ、纳指三 ETF 的**系统性市场预警**，更缺少“为何得出这条大盘预警”的**可回溯因果推导链**。 | 预警中心拆分为 **「大盘与标的预警（主区）」+「数据链路运维自愈（辅区）」**；每条大盘预警自带结构化 **`evidenceChain[]`（输入指标值 → 阈值规则 → 权重/子项贡献 → 反向冲突点 → 最终结论与纪律动作）**。 |
| 3 | **AI 哨兵与工厂大脑各自为战，未形成共享闭环** | `lib/data/fact-snapshot.js` 的 `diffFacts()` 只看少数离散阈值，工厂大脑的 `factory-state.js` 单独拼了一套描述，两者未共享统一的「指标预警与报表大脑引擎」。 | 抽出单一核心引擎 **`lib/ai/indicator-brain.js`**，由工厂大脑、AI 哨兵 `autopilot.js`、全站抽屉 `SiteAiDrawer`、企业微信推送 `notify.js` **共同消费**——改一处规则，全站地图、哨兵急报与复盘报表全部同步进化。 |

### 2.2 已定位的具体小 Bug（含精确源码位置）

| Bug | 现象（用户截图实锤） | 代码根因 | 根治方案 |
|---|---|---|---|
| **Bug 1：`m5-state` 假陈旧刷屏 + 自动自愈失败死循环** | 截图报错：`核心缓存异常：M5+ 决策状态（已陈旧 10 分钟）`，处置记录：`自动自愈模块「m5-state」失败：仍处于 stale 状态，已升级人工关注` | ① `lib/m5-state.js:18` 定义 `CACHE_TTL_MS = 2 分钟`，`2.5 × TTL = 5 分钟`即判陈旧，但 `server/scheduler.js` 并未每 2 分钟定时刷 `m5-state`，而 AI 哨兵心跳每 10 分钟跑一次，必然次次触发假陈旧；休市/周末更无新收盘价；<br>② `lib/ai/tools.js:132` 给 `heal_module` 设了 20s 超时，而 `m5-state.getState(true)` 强拉全部 Yahoo+FRED 内部容忍 75s，经常超时返回 `stale: true` 被判自愈失败；<br>③ `lib/ai/autopilot.js:461` 仅对新事件自愈 1 次，失败变 `escalated` 后**永远不再自动重试**，挂在界面等人手工点。 | ① **交易时段感知动态阈值**：美股盘中 10m、休市/周末自动放宽至 6h（不产生无意义假告警）；<br>② **`m5-state` 轻量优先自愈**：`heal_module('m5-state')` 优先复用已新鲜的物理 `market_bars` + `vol-snapshot` + `macro_series` 秒级重建，必要回源超时放宽至 35s；<br>③ **自动退避重愈闭环**：`runMonitorTick()` 与工厂状态巡检发现处于 `open`/`escalated` 且到退避时间（15m → 30m → 60m，上限 3 次）的可自愈 `ops` 告警时，**后台自动执行 `heal_module` 刷新并回写血缘账本**，恢复即自动归档为 `self_healed`。 |
| **Bug 2：`/factory` 页面卡顿** | 2560px 超宽屏拖动/滚动掉帧明显 | ① `public/data-lineage-graph.css` 对几十条大跨度 SVG 贝塞尔边同时开启 60fps `stroke-dashoffset` 无限 CSS 动画；<br>② `public/factory-3d.js` 的 3D Canvas 在滚出视口时仍在后台 60fps 重绘整块 `2560×460` 画布。 | ① 血缘图默认关闭全量常驻流转动画，仅在选中单条 `Trace` 或单节点直接关联边（≤20 条）时按需流动，并加 `contain: layout style paint`；<br>② `factory-3d.js` 接入 `IntersectionObserver` + `visibilitychange`，3D 离屏自动停帧、`dpr` 封顶 `1.5`、2D 降级限帧 `30fps`。 |
| **Bug 3：3D 工厂退化后“只剩圈圈”** | 截图左下角显示 `渲染引擎：3D-Canvas（零依赖透视引擎）`，8 个工位变成 8 个扁平圆圈 | Three.js CDN（`cdn.jsdelivr.net`）在用户网络下 4s 超时退回 `createCanvas3DEngine`，而该兜底引擎仅画了 `ctx.arc()` 圆圈。 | ① Three.js 加载增加双 CDN（jsDelivr + 境内 BootCDN 镜像）与 6s 超时；<br>② 彻底重绘内置零依赖 `createCanvas3DEngine`：用纯数学 3D 透视投影绘制**带顶面/左右明暗侧面的 3D 工业立方机柜、玻璃数据圆柱塔、发光底座与双环轨道 AI 大脑核心球**，离线同样震撼立体。 |

---

## 三、目标架构：AI-Native 四脑合一闭环（活体地图导航）

在已固化的 **L0–L4 物理数据底仓** 之上，新增统一的 **「指标大脑引擎（`lib/ai/indicator-brain.js`）」**，将全站能力整合为 **四脑合一** 的活体闭环：

```mermaid
flowchart TB
  subgraph Base["已固化底座：L0–L4 物理数据底仓 & DataBus & Lineage 账本"]
    DB[("market_bars / macro_series\ndata_assets / data_lineage_runs")]
    STRAT["26+ 策略引擎 & 撤退雷达 & 三 ETF V1(冻结)/V2"]
  end

  subgraph BrainCore["统一内核：lib/ai/indicator-brain.js（单一事实来源）"]
    IB1["QQQ 大盘预警链路\n5 层指标传导图"]
    IB2["纳指 ETF 预警链路\n513100 / 513300 / 159509"]
    IB3["大盘+运维统一预警引擎\n带完整 evidenceChain[]"]
    IB4["全站实时投研总报引擎\nLive Executive Report"]
  end

  subgraph FourBrains["工厂大脑 /factory 四大可视化脑区（活体导航地图）"]
    V1["① 预警大脑\n大盘预警归因(主) + 运维自动自愈(辅)\n点击展开完整可回溯推导链"]
    V2["② 指标大脑（活地图导航）\nQQQ 5层链路图 + ETF 专线链路图\n点击节点一键跳原 Tab 模块"]
    V3["③ 报表大脑\n全站投研总报 / 多空分歧表 / 操盘清单\n一键复制 MD / 推送企微 / DeepSeek 深度解读"]
    V4["④ 链路大脑\n立体 3D 工厂 + 44 资产物理 DAG 血缘\nTrace 瀑布流回溯与局部重跑"]
  end

  subgraph SentinelLoop["AI 哨兵双向赋能闭环（autopilot.js + SiteAiDrawer + 企业微信）"]
    S1["10m 0-Token 哨兵\n消费指标大脑预警链 + 自动退避自愈"]
    S2["DeepSeek 按需裁决 / 问答\n直接引用 evidenceChain 精准回答"]
    S3["企业微信 P0/P1 推送\n附完整 触发因→证据值→建议动作"]
  end

  DB --> STRAT --> BrainCore
  IB1 & IB2 --> V2
  IB3 --> V1
  IB4 --> V3
  DB --> V4
  BrainCore --> S1 --> S2 --> S3
  S1 -.->|"自动退避 heal_module\n写回 data_lineage_runs"| DB
```

---

## 四、核心设计详解

### 4.1 指标大脑：两条核心全链路预警地图（QQQ 专线 + 纳指 ETF 专线）

不再把监控项散落在 10 个 Tab，而是把已有真实数据编织成**两条可直接指导决策的可视化传导链路**，每个节点都携带：`当前实盘读数`、`健康/警戒状态（ok / warn / hit / missing）`、`所属物理资产 ID（可跳血缘 DAG）` 与 `原 Tab 跳转锚点（如 /liquidity#liqCurve，点一下直达原页面展开）`：

#### A. QQQ 大盘全链路预警地图（5 层传导）

| 层级 | 节点（全量复用已有真实数据，缺数诚实标 `missing`） | 关键触发规则 | 活地图跳转锚点 |
|---|---|---|---|
| **Layer 1 · 宏观与利率气候** | `DFF 63日变动` · `10Y 美债 & TIPS 实利` · `HY OAS / BAA 信用利差` · `Fed 净流动性 4周` · `萨姆规则 & 美债基差拥挤` | DFF≥+25bp / 10Y≥5.0% / HY>4.2% / 净流转负 / 萨姆触发 | `/liquidity#liqLens` `/liquidity#liqCurve` `/liquidity#buybacks` |
| **Layer 2 · 波动率与情绪反指** | `VIX 现值 & 3M 期限结构` · `TQQQ/QQQ 30日实际波动` · `CBOE Put/Call (CNN子项)` · `CNN 恐慌贪婪` · `东财股吧(境内直连)` | VIX≥25 或 期限>1.0 / TQQQ 30d>90% / Put-Call≥75 / CNN≥75 / 股吧亢奋≥22% | `/vol#volVerdictCard` `/m5#pulse` |
| **Layer 3 · 微观结构与资金流** | `SOXX 半导体先锋` · `Mag7 站上 MA60 占比` · `QQQE−QQQ 内部广度` · `CFTC NQ 资管拥挤` · `CTA 趋势仓位` · `上涨驱动力(新增买盘 vs 空头回补)` | SOXX 破 MA60 / Mag7≤4/7 / 宽度≤-2.5pp / CFTC≥35% / 空头回补主导 | `/leading#leadVerdict` `/flows#ctaVerdict` `/m5#m5RallyDriver` |
| **Layer 4 · 核心量化策略引擎** | `本次反弹撤退雷达 (0–100分)` · `M5+ 五档仓位灯` · `QQQ 三大稳健策略 (v8)` · `量化美股买卖点 (三周期)` · `16年多策略回测共识` | 撤退雷达≥60 红灯 / M5+ 档位≥4 / 三策略看空共振 / 缠动 S1-S3 卖点 | `/m5#m5RetreatRadar` `/m5#m5Hero` `/etf#qqqTop3StrategyBox` `/m5#m5ChandongSignal` |
| **Layer 5 · QQQ 最终大脑裁决** | **综合风险分 + 仓位/杠杆上限 + 多空冲突提示 + 下一关键生死触发价（MA200 / MA20 / 硬红线）** | 汇总 1–4 层自动产出唯一结论与操作纪律 | 同步输出至 AI 哨兵、报表大脑与企微 |

#### B. 纳指 ETF 场内套利与杀溢价预警链路（513100 / 513300 / 159509 专线）

| 层级 | 节点 | 关键触发规则 | 活地图跳转锚点 |
|---|---|---|---|
| **Layer 1 · 海外定价锚** | `QQQ 收盘 & 日涨跌` · `QQQ 夜盘/盘前增量` · `NQ00Y 期货增量` · `USD/CNY 汇率` · `美股休市状态` | 美股异动 ±1.5% / 美股休市切境内独立定价 | `/etf#etfForecastModule` |
| **Layer 2 · 境内实盘与溢价走廊** | `513100 国泰溢价` · `513300 华夏溢价` · `159509 纳指科技溢价` · `161130 场内均价锚` · `国泰−华夏价差` · `申赎限额/临停状态` | 溢价触及警戒线（18%/16%/20%）/ 价差≥3% / 暂停申购或 10:30 临停 | `/etf#etfCardsGrid` `/etf#etfPeersModule` |
| **Layer 3 · 预测与杀溢价模型** | `V1 经典预判（冻结只读）` · `V2 多因子预判` · `V1 vs V2 偏差对照` · `5 日杀溢价通道评估` · `全市场 OU 追赶预测` | 5 日杀溢价高危 / V2 显著偏离现价 / 溢价冲破走廊上沿 | `/etf#etfDiffBox` `/etf#etfKillCard` |
| **Layer 4 · 三 ETF 逐标操盘裁决** | **严禁追高清单 + 低溢价优选标的 + 借高溢价压降融资窗口提示** | 联动 QQQ 撤退雷达（高溢价+红灯=绝佳还融窗口） | 同步输出至每日 Plan & 企微急报 |

---

### 4.2 预警大脑：大盘预警 + 运维告警双轨与「可回溯证据链」

彻底升级 `/factory` 的「预警归因与一键处置中心」，每一条大盘预警必须遵循统一可回溯契约 `MarketAlert`：

```js
{
  id: 'mkt:qqq:retreat_redline',             // 稳定去重 ID
  track: 'market',                           // 'market'（大盘与标的预警，主栏） | 'ops'（数据链路运维，辅栏）
  line: 'qqq',                               // 'qqq' | 'etf' | 'macro' | 'ops'
  severity: 'P0',                            // 'P0' | 'P1' | 'P2'
  title: 'QQQ 撤退雷达突破 60 分红灯清融线（当前 61/100）',
  summary: '高利率压顶 + QQQ 位于 MA200/MA60 下方 + TQQQ 高波 + CBOE 期权极度贪婪共振，触发清零融资纪律',
  score: 61,
  threshold: '≥ 60 分触发红灯清融',
  // 【核心】可回溯的完整因果推导链（前端渲染为可视化步骤链 + 点击直达原 Tab / 血缘节点）
  evidenceChain: [
    { step: 1, stage: '宏观利率', assetId: 'std.macro.liquidity', metric: 'US10Y / DFF 63日', value: '5.02% / +26bp', rule: '≥5.0% & ≥+25bp', status: 'hit', contribution: '+17/30分', navHref: '/liquidity#liqCurve' },
    { step: 2, stage: '技术波动', assetId: 'derived.m5_state', metric: 'QQQ vs MA200 / TQQQ 30d', value: '$680.8 vs $686.6 / 109.1%', rule: '低于MA200 & >90%', status: 'hit', contribution: '+19/25分', navHref: '/m5#m5Hero' },
    { step: 3, stage: '微观宽度', assetId: 'std.leading.structure', metric: 'SOXX / Mag7 / QQQE', value: 'SOXX -7.7% / Mag7 4/7', rule: '破MA60背离', status: 'hit', contribution: '+13/20分', navHref: '/leading#leadSemi' },
    { step: 4, stage: '场内溢价', assetId: 'std.etf.nasdaq_core', metric: '513300 / 513100 溢价', value: '+18.8% / +20.3%', rule: '>18.8% 高溢价通道', status: 'hit', contribution: '+6/15分', navHref: '/etf#etfCardsGrid' },
    { step: 5, stage: '期权情绪', assetId: 'std.sentiment.cnn_fng', metric: 'CBOE Put/Call / CNN', value: '98(极度贪婪) / 54', rule: 'Put/Call ≥75', status: 'hit', contribution: '+5/10分', navHref: '/vol#fngHero' },
  ],
  // 反向对冲/分歧证据（避免片面误判）
  counterEvidence: [
    '信用利差 HY OAS 3.55% 与 Fed 净流动性 4 周 +$66B 仍未恶化，属于高利率估值杀而非系统性信用危机',
    'VIX 14.82 且期限结构 0.79 处于正向 Contango，尚未发生恐慌踩踏',
  ],
  recommendedActions: [
    '严格执行「只清融资、绝不卖 1x 底仓」纪律，借助 513300/513100 高溢价分批卖券还款，将杠杆压至 ≤1.0x',
    '紧盯三条硬红线：QQQ 回破 MA20($656) 或 10Y 破 5.25% 或 SOXX 破 $138',
  ],
  navHref: '/m5#m5RetreatRadar',
  lineageAssetId: 'derived.retreat_radar',
}
```

#### 全站首批内置 10 条大盘/标的实时预警规则（0 Token 确定性产出，全部带完整 `evidenceChain[]`）

1. **QQQ 撤退雷达警戒/红灯/黑灯**（`≥35` P2 / `≥60` P0 / `≥75` P0，直出 5 维完整贡献链）
2. **QQQ 均线生死位与 M5+ 防守换档**（QQQ 位于 MA200 下方 / 跌破 MA20 / M5+ 第 4–5 档）
3. **跨模块剧烈多空冲突预警**（全站共识冲突度 `≥ 0.45`，列出所有看多阵营 vs 看空阵营具体指标）
4. **波动率体制与期权极端拥挤预警**（VIX ≥ 25 / 期限倒挂 > 1.0 / CNN Put-Call ≥ 75 极度贪婪）
5. **微观半导体与广度背离预警**（QQQ 反弹但 SOXX 破 MA60 且 QQQE−QQQ 走弱）
6. **宏观高利率与美债基差挤压预警**（10Y ≥ 5.0% 或 DFF 63日 ≥ +25bp 或 10Y 杠杆空头极度拥挤 + MOVE 飙升）
7. **纳指三 ETF 溢价天花板预警**（513100 ≥ 18% / 513300 ≥ 16% / 159509 ≥ 20%，含 5 日杀溢价通道概率）
8. **国泰(513100) vs 华夏(513300) 套利价差偏离预警**（`|spread| ≥ 3%` 或低溢价切换机会）
9. **上涨驱动力“伪反弹”预警**（空头回补占比 > 65% 且 SPY 缩量）
10. **境内散户社群 FOMO 狂热反指预警**（东财股吧 `usQQQ`/`usTQQQ` 亢奋帖占比 ≥ 22% 且净亢奋 ≥ 12pp）

---

### 4.3 报表大脑（Live Executive Report Brain）

在 `/factory` 中新增独立可视化板块 **「全站投研决策总报（Report Brain）」**，支持**实时生成（零 Token）+ 可选 DeepSeek 深度润色 + 一键复制 Markdown + 一键推送企业微信**：

1. **总览定调卡**：今日市场体制（进攻 / 震荡分化 / 防守清融）、QQQ 撤退雷达分、M5+ 档位、全站 26 策略多空比、数据底仓健康度；
2. **五维雷达健康热力表**：宏观利率 / 波动与情绪 / 微观结构 / QQQ 趋势策略 / 纳指三 ETF 溢价 一表横排，每行带实时读数、灯号、一句话解读与原 Tab 快捷跳转；
3. **QQQ 与三 ETF 操盘纪律执行清单**：今日必做动作（按 P0→P1→P2 排序）+ 严禁踩坑清单 + 下一关键触发价表；
4. **今日大盘预警 & 运维自愈台账汇总**：大盘触发几条、工程自动自愈几条、是否仍有待关注缺数项。

---

### 4.4 AI 哨兵的双向联动升级（`lib/data/fact-snapshot.js` + `lib/ai/autopilot.js`）

1. **`WorldState` 纳入指标大脑摘要**：新增 `world.indicatorBrain = { qqqVerdict, retreatScore, retreatTier, etfVerdict, marketAlertCount, topAlerts[] }`（保持总大小仍 `< 3.5KB`）；
2. **哨兵 `diffFacts()` 接入大盘预警状态跃迁**：新增检测 `撤退雷达跨过 60 分红线`、`CBOE Put/Call 冲破 75`、`微观宽度背离触发` 等事件，并把完整的 `evidenceChain` 随事件落盘进 `agent_events.payload`；
3. **AI 问答（`askQuestion`）与企业微信推送增强**：
   - 用户在顶栏 AI 哨兵抽屉问“为什么现在红灯？”或“大盘哪里出问题了？”，规则引擎与 DeepSeek 直接引用 `indicatorBrain.marketAlerts` 的逐条 `evidenceChain` 回答，做到**有理有据、精确到具体指标和数值**；
   - 企业微信推送 P0/P1 急报时附带 3–5 条精简证据链（`指标: 实盘值 (阈值)`），不再只发一句空泛标题。
4. **运维告警自动执行自愈闭环（解决用户第 3 点）**：
   - 在 `lib/ai/autopilot.js` 新增 **`autoHealPendingOpsEvents(world)`**：
     - 每次 10 分钟哨兵心跳 + `/api/ai/factory` 巡检（带 3 分钟最小防重入节流）时，扫描处于 `open` / `escalated` 的 `ops:stale:*` 告警；
     - 若模块在白名单内、且未达最大自动重试次数（默认 3 次）且已过退避间隔（第 1 次立即、第 2 次 +15m、第 3 次 +30m），**服务端自动静默触发 `heal_module` 刷新**；
     - 成功则立即将事件置为 `self_healed` 并写入 `data_lineage_runs`（`triggerType: 'ai_auto_heal'`）；失败才记录退避次数与真实上游错误，展示下次自动重试倒计时。
   - **修复 `m5-state` 假陈旧与自愈失败**：
     - 交易时段感知：美股休市/周末时 `fact-snapshot.js` 对 `m5-state` 采用休市宽容阈值（`6 小时`而非 `5 分钟`）；交易时段采用 `15 分钟`阈值；
     - `lib/ai/tools.js` 中 `HEALABLE_MODULES['m5-state']` 优先调用 `m5State.refreshNow(false)` 或带 `35s` 超时的轻量回源，只要本地已有今日收盘或刷新成功即更新 `updated_at` 恢复新鲜，不再卡死在 `stale` 状态！

---

## 五、新增接口与共享组件清单

| 层级 | 文件 | 职责 |
|---|---|---|
| **核心引擎** | `lib/ai/indicator-brain.js`（新增） | 全站指标大脑唯一核心：生成 `qqqChain`（5 层）、`etfChain`（4 层）、`marketAlerts[]`（带完整 `evidenceChain[]` 与 `counterEvidence[]`）、`executiveReport`（含 Markdown 导出） |
| **自愈与哨兵** | `lib/ai/autopilot.js`、`lib/ai/tools.js`、`lib/data/fact-snapshot.js`、`lib/m5-state.js` | 交易时段感知陈旧阈值、修复 `m5-state` 自愈超时、`autoHealPendingOpsEvents()` 自动退避自愈闭环、`WorldState` & 问答/企微接入证据链 |
| **API 路由** | `server/routes/ai-api.js` | 新增 `GET /api/ai/brain/overview`（双专线链路图 + 大盘预警 + 运维自愈状态）、`GET /api/ai/brain/report`（报表大脑 JSON + Markdown）、`POST /api/ai/brain/report/push`（一键推企微） |
| **共享前端组件** | `public/indicator-brain.js` + `public/indicator-brain.css`（新增，第 37 组件） | 渲染 **指标活地图（QQQ / ETF 双专线切换 + 1:1 实宽传导图 + 一键跨 Tab 锚点导航）**、**大盘预警可回溯证据链卡片** 与 **报表大脑总报工作台**；纯 `tokens.css` 语义变量，零硬编码 Hex、零 `!important`、零重复 `esc()` |
| **3D 与性能修复** | `public/factory-3d.js`、`public/data-lineage-graph.{js,css}`、`public/factory.{html,js}` | 3D Canvas 立体工业建筑升级 + 离屏自动停帧；血缘 DAG 默认去 60fps 全量动画消卡顿；预警中心改为「大盘预警(主) + 运维自愈(辅)」双栏 |
| **离线单测** | `scripts/test-indicator-brain.js`（新增） | 覆盖 QQQ/ETF 双专线链路产出、大盘预警 `evidenceChain` 完整性、缺数诚实标注、`m5-state` 休市不假陈旧、自动退避自愈闭环与零债务检查 |

---

## 六、分阶段实施路线图（3 个独立可验收 Phase + 防中断接力提示词）

### Phase A：小 Bug 根治 + 自动自愈闭环 + 3D/性能优化（优先清障，立即变丝滑）
- 改动：`lib/ai/tools.js`、`lib/ai/autopilot.js`、`lib/data/fact-snapshot.js`、`lib/m5-state.js`、`public/factory-3d.js`、`public/data-lineage-graph.{js,css}`
- 验收：`m5-state` 不再休市假陈旧、可自愈告警自动执行刷新并归档 `self_healed`；`/factory` 滚动丝滑不掉帧；即使断网/无 Three.js CDN，3D 工厂仍呈现立体工业机柜/圆柱仓/双环大脑球。

### Phase B：指标大脑核心引擎 + AI 哨兵双向融合 + API
- 改动：`lib/ai/indicator-brain.js`、`lib/data/fact-snapshot.js`、`lib/ai/autopilot.js`、`server/routes/ai-api.js`、`scripts/test-indicator-brain.js`
- 验收：`GET /api/ai/brain/overview` 与 `GET /api/ai/brain/report` 200 返回真实 QQQ 5 层链、ETF 4 层链、带完整 `evidenceChain[]` 的大盘预警与 Markdown 投研总报；AI 问答与企微推送引用真实证据链。

### Phase C：工厂大脑 `/factory` 全面升级为「四脑合一活体导航地图」
- 改动：`public/indicator-brain.{js,css}`、`public/factory.{html,js,css}`、`server/html-shell.js`、`public/site-config.js`、`lib/component-library.js`、`openspec/specs/components/spec.md`、`scripts/test-component-library.js`
- 验收：Playwright `1440×900` / `2560×1440` / `390×844` 三视口实测 `0 console error`、`0px` 溢出、实拍复核指标活地图（QQQ/ETF 双专线）、大盘预警可回溯证据链卡片、报表大脑与一键跨 Tab 导航；全量单测与 `lint-arch.js` 通过后提交推送。

---

### 防中断接力提示词（按阶段直接复制即可开干）

#### 接力提示词 A（执行 Phase A：Bug 根治 + 自动自愈 + 3D 立体与性能）
```text
请阅读 AGENTS.md 与 docs/ARCH-2026-12-26-AI-Native指标大脑与全链路预警地图架构设计.md，执行「Phase A：小 Bug 根治 + 自动自愈闭环 + 3D/性能优化」：
1. 新建 REQ 与 openspec/changes/factory-autoheal-and-perf/{proposal,tasks}.md。
2. 修复 m5-state 假陈旧与自愈失败：lib/data/fact-snapshot.js 增加休市/交易时段感知动态陈旧阈值；lib/ai/tools.js 优化 heal_module('m5-state') 轻量重建与 35s 超时；lib/ai/autopilot.js 新增 autoHealPendingOpsEvents()，对处于 open/escalated 的白名单 ops 告警按退避策略（15m/30m/60m，最多 3 次）自动执行自愈刷新并记入 data_lineage_runs。
3. 修复 /factory 卡顿与 3D 降级只剩圈圈：public/data-lineage-graph.{js,css} 默认关闭全量 60fps 虚线动画（仅选中 Trace 或聚焦关联边开启）并加 CSS contain；public/factory-3d.js 接入 IntersectionObserver + visibilitychange 离屏停帧、dpr≤1.5、2D 限帧 30fps，并重绘 createCanvas3DEngine 为带顶面/明暗侧面的立体 3D 工业建筑/圆柱仓/双环大脑球（绝不只画扁平圆圈）。
4. 补单测、跑 lint-arch.js、Playwright 实测 /factory 并截图复核，更新文档后提交推送。严禁改动 ETF V1 算法，禁止开启子 Agent。
```

#### 接力提示词 B（执行 Phase B：指标大脑引擎 + QQQ/ETF 预警链路 + AI 哨兵融合）
```text
请阅读 AGENTS.md 与 docs/ARCH-2026-12-26-AI-Native指标大脑与全链路预警地图架构设计.md，执行「Phase B：指标大脑引擎与 AI 哨兵融合」：
1. 新建 REQ 与 openspec/changes/ai-indicator-brain-core/{proposal,tasks}.md。
2. 新建 lib/ai/indicator-brain.js（纯本地读 DataBus/SQLite，零额外上游请求、缺数严标 missing）：输出 QQQ 5 层全链路预警地图、纳指三 ETF 4 层预警链路、首批 10 条带完整 evidenceChain[] 与 counterEvidence[] 的大盘/标的预警、以及实时投研决策总报（含 Markdown 导出）。
3. 融合进 lib/data/fact-snapshot.js（WorldState 摘要）、lib/ai/autopilot.js（哨兵 Diff、AI 问答与企微推送直接引用 evidenceChain），并在 server/routes/ai-api.js 新增 GET /api/ai/brain/overview、GET /api/ai/brain/report、POST /api/ai/brain/report/push。
4. 新增 scripts/test-indicator-brain.js，跑通 lint-arch.js 与全量单测后提交推送。严禁改动 ETF V1 算法，禁止开启子 Agent。
```

#### 接力提示词 C（执行 Phase C：工厂大脑可视化落地 — 活地图导航 + 大盘预警中心 + 报表大脑）
```text
请阅读 AGENTS.md 与 docs/ARCH-2026-12-26-AI-Native指标大脑与全链路预警地图架构设计.md，执行「Phase C：工厂大脑可视化落地」：
1. 新建 REQ 与 openspec/changes/factory-indicator-brain-ui/{proposal,tasks}.md。
2. 新建共享组件 public/indicator-brain.js 与 public/indicator-brain.css（window.SiteIndicatorBrain，纯 tokens.css 语义变量，零硬编码 Hex、零 !important、零重复 esc()）：
   - 指标大脑活地图：QQQ 5 层传导链 / 纳指三 ETF 4 层传导链切换，点击任意节点就地展开证据详情或一键跳转原 Tab 模块（带 #anchor 自动展开）；
   - 预警归因与一键处置中心升级：改为「大盘与标的预警（主区，展开完整可回溯 evidenceChain[] + 反向冲突 + 纪律动作 + 原 Tab 导航）」+「数据链路运维自愈（辅区，展示自动退避自愈状态与一键重刷）」双栏；
   - 报表大脑工作台：展示全站五维热力总报、操盘纪律清单、一键复制 Markdown 与一键推送企业微信。
3. 接入 public/factory.html、public/factory.js、server/html-shell.js、public/site-config.js，并登记组件库第 37 组件（lib/component-library.js、openspec/specs/components/spec.md、scripts/test-component-library.js）。
4. 跑通 lint-arch.js、全量单测与 Playwright 三视口（1440/2560/390）实拍验收，同步 README/AGENTS 后提交推送。
```
