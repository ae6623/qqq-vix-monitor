# Proposal: CTA 列表重构 + 机构持仓与金融/AI 动态 Tab（`cta-table-fix-and-institutional-tab`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

1. CTA 页移动端仍保留旧版卡片布局且展开图未接入 `UIKit`，需统一为全站一致的标准列表和公共可滑动图表组件。
2. 新增「机构」Tab（置于导航第二位），引入 CFTC 官方周度 TFF 机构真实持仓、华尔街风格因子与 20 条最新金融 & AI 动态聚合，补齐机构资金面与实时资讯视角。

## 设计决策

1. **CFTC 官方 Socrata JSON API**：直接抓取免费公开的 `publicreporting.cftc.gov/resource/gpe5-46if.json`，获取资管机构（Asset Managers）与杠杆基金（Leveraged Funds）真实期货持仓与周变化，比纯价格代理更具权威性。
2. **多源 RSS 聚合 20 条金融 & AI 动态**：采用原生正则解析 RSS `<item>`（零 XML npm 依赖），聚合 Yahoo Finance / CNBC（金融）与 TechCrunch AI / VentureBeat AI（AI），保证总量稳定 20 条、单源失败自动降级。
3. **严格遵守 0 第三方依赖与公共组件规范**：全部 UI 复用 `components.css` 与 `UIKit`。

## 放弃的方案

- **放弃抓取付费终端（Bloomberg/13F API）**：需昂贵 API Key 且 13F 滞后 45 天；CFTC 周度 TFF 报告免费、权威且仅滞后 3 个交易日。

## 风险与回滚

- **风险**：个别 RSS 源偶发超时或结构变化。
  - 缓解：多源并发 `Promise.allSettled` + 兜底合并，新闻抓取失败不影响机构持仓主表展示。
- **回滚**：还原 `cta.css`/`cta.js`、移除 `lib/institutional.js`、`public/institutional.*` 与导航第 2 项即可。
