# 需求记录：Phase B — AI-Native 指标大脑核心引擎（QQQ/ETF 全链路预警、大盘证据链、报表大脑与哨兵融合）

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

> 1. 刚才我们已经搞完了数据层链路，现在需要在 ai-大脑，增加 ai-native 闭环，也就是在数据底仓、数据可视化基础上，开搞指标的可视化，你看所有 tab 都是一堆杂乱无章的各种监控项，并没有形成一个大脑的整体，你根据我们已有的数据和各种监控，再做一个全链路的预警大脑、链路大脑、报表大脑，qqq 指标的预警链路，etf 的预警链路（就像 ai 哨兵一样，看到完整链路，同时 ai 哨兵也可以利用这一些改动做改进），这样我们的大脑就不再是单点，而是活的地图导航；
> 2. 预警归因与一键处置中心里面不应该只是技术链路的问题，应该是增加对大盘监测的预警，比如我们的这些指标，已经是一盘整体了，那它哪里出问题，怎么得出的这些预警，出一个可回溯的链路才是；
> Three.js 已经很好用了，允许引用这个依赖，不要自己造轮子

## 二、问题根因

1. 全站 10 个 Tab 指标分散，缺乏统一的 QQQ 5 层传导链路与纳指 ETF 4 层预警链路编排引擎。
2. 预警中心长期只有技术运维（ops）告警，缺少大盘/QQQ/ETF 实时市场预警及可回溯的 `evidenceChain[]` 因果推导链。
3. AI 哨兵的问答、Plan 与企微推送未复用统一大盘证据链；Three.js 走公网 CDN 在弱网下易超时退回 Canvas。

## 三、解决方案

1. **本地内置 Three.js（`public/vendor/three.min.js`）**：按用户授权引入本机静态 `three.min.js`（走原生 Brotli/Gzip 压缩秒开），彻底消除 CDN 超时退化。
2. **新建统一指标大脑核心引擎 `lib/ai/indicator-brain.js`**（纯本地读 `DataBus`/SQLite，零新增外部请求，严守缺数标 `missing`）：
   - **`qqqChain`（5 层活地图）**：宏观利率与流动性 → 波动率与情绪反指 → 微观结构与资金流 → 核心量化策略 → QQQ 仓位与杠杆总裁决，每节点自带实盘值、灯号、物理资产 ID 与原 Tab 锚点（`/liquidity#liqCurve` 等）。
   - **`etfChain`（4 层活地图）**：海外定价锚 → 境内实盘与溢价走廊 → V1(冻结只读)/V2 预测与杀溢价通道 → 三 ETF 逐标操盘裁决。
   - **`marketAlerts[]`（10 类大盘/标的实时预警）**：每条严格包含可回溯 `evidenceChain[]`、`counterEvidence[]`、`recommendedActions[]`、`navHref` 与 `lineageAssetId`。
   - **`executiveReport`（报表大脑）**：全站五维热力表、多空分歧表、操盘纪律清单与一键导出 Markdown。
3. **双向赋能 AI 哨兵与 API**：
   - `lib/data/fact-snapshot.js` 纳入 `indicatorBrain` 摘要；
   - `lib/ai/autopilot.js` 问答直接引用大盘 `evidenceChain[]`；
   - `server/routes/ai-api.js` 新增 `GET /api/ai/brain/overview`、`GET /api/ai/brain/report`、`POST /api/ai/brain/report/push`。

## 四、验收结果

- `public/vendor/three.min.js`（669,884 bytes）已本地内置，`factory-3d.js` 优先从本机加载。
- `node scripts/lint-arch.js`：通过（跳过 vendor 目录，零增量债务）。
- `node scripts/test-indicator-brain.js`：5/5 PASS（QQQ 5 层链、ETF 4 层链、30+ 带原 Tab 锚点的指标节点、全站大盘预警完整 `evidenceChain[]`、报表大脑 Markdown 与 `/api/ai/brain/*` 200）；`test-ai-autopilot.js`：9/9 PASS。
