# Proposal: 美债回购长端监控 Tab（`treasury-buybacks-tab`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

复刻并增强 `tftc.io/treasury-buybacks` 的核心监控维度，独立成「美债回购」Tab（`/buybacks`），让用户直观追踪美国财政部在 10Y–30Y 长端美债上的流动性支持回购规模、一级交易商抛压（Offer-to-Max）以及累计买回与 QQQ 的联动。

## 设计决策

1. **直连美国财政部官方 API**：不爬取 `tftc.io` 二手页面，直接请求其底层官方数据源 `api.fiscal.treasury.gov/ap/exp/v1/marketable-securities/buybacks`（近 2 年全量结果），零反爬、字段权威。
2. **全面复用公共组件**：前端 100% 复用 `components.css` 与 `UIKit`（`renderVerdictCard` + `renderDetailChart`），保持全站一致风格与移动端零溢出。

## 放弃的方案

- **放弃抓取 `tftc.io` HTML 页面**：第三方前端页面结构易变且可能带 Cloudflare 限制，直连美国财政部官方 JSON API 更稳定可靠。

## 风险与回滚

- **风险**：财政部 API 偶发超时。
  - 缓解：30 分钟缓存 + 失败降级旧 SQLite 快照，不抛 500。
- **回滚**：移除 `lib/buybacks.js`、`public/buybacks.*`、`server.js` 路由及导航第 9 项即可。
