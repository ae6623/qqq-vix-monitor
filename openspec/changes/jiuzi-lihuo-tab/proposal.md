# Proposal: 九紫离火监控 Tab（`jiuzi-lihuo-tab`）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-14-九紫离火监控Tab.md`

## 为什么做

新增置于导航尾部的「九紫离火」监控 Tab，以专业易经分析师视角结合量化行情，为水命（坎水）投资者提供当日农历干支、黄道吉日/吉时择日、水火既济/未济仓位心法，以及九紫离火六大核心美股资产的强弱监控与可叠加 QQQ 的交互 K 线。

## 设计决策

1. **零依赖农历与干支历法**：使用 Node.js 22+ 原生 `Intl.DateTimeFormat('zh-CN-u-ca-chinese')` 获取准确农历，配合纯算法干支与建除推演，严格遵守零 npm 依赖原则。
2. **实盘量化锚定离火强弱**：用 6 只高流动性美股离火代表资产（`NVDA`/`SOXX`/`ICLN`/`XLU`/`META`/`BTC-USD`）相对 `QQQ` 的趋势与动量计算 0–100 离火强弱指数，点击任意卡片展开 `UIKit.renderDetailChart` 交互 K 线（支持 QQQ 叠加与时间轴缩放）。

## 放弃的方案

- **放弃引入 `lunar-javascript` 等 npm 包**：违反 `AGENTS.md` 零第三方依赖约束，Node 内置 `Intl` 农历已足够精准。

## 风险与回滚

- 风险：部分 Yahoo 资产偶发限流时，允许单资产降级不影响整页出图；旧缓存兜底标记 `stale: true`。
- 回滚：移除 `nav.js` 尾部项与 `server.js` 路由即可。
