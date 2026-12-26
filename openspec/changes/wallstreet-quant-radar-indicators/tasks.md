# Tasks: wallstreet-quant-radar-indicators

## 1. 华尔街高级量化补盲引擎
- [x] 创建 `lib/ai/quant-radar.js`：基于物理 `market_bars` 实现 6 项机构指标（股债相关性、Mag7 两两相关/离散度、VXN/VIX9D 与 VaR/CVaR 肥尾、TQQQ 波动损耗/滑点、O'Neil 25 日机构派发日与 RV 压缩比、5 只跨资产金丝雀含 USD/JPY 补盲）及高置信度告警生成
- [x] 集成至 `lib/ai/cio-desk.js`、`lib/ai/indicator-brain.js`（注入 `quantRadar`、合并告警、升级 Markdown 研报）与 `lib/ai/autopilot.js`（扩展 AI 哨兵问答）

## 2. 工厂大脑前端可视化集成
- [x] 升级 `public/indicator-brain.js` 与 `public/indicator-brain.css`：在「🏛️ 华尔街 CIO 决策台」新增 Panel ⑥「华尔街高级量化补盲雷达（6 机构指标 + 5 金丝雀 Z-Score 条带）」，零 `!important`、零硬编码 Hex、严格涨红跌绿

## 3. 测试、多视口验收与文档同步
- [x] 新增离线单测 `scripts/test-quant-radar.js` 并跑通 `lint-arch.js` 与相关单测
- [x] Playwright 多视口实测 `/factory`（1440×900 / 2560×1440 / 390×844）并截图目视验收
- [x] 更新 REQ 实测数据、勾选 tasks、proposal 置已实现、同步 `README.md` 与 `AGENTS.md`（保持 `2026-12-26` 单行），语义化提交并 push
