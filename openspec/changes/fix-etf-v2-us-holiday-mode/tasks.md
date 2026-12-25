# Tasks：修复 V2 美股休市日境内独立定价模式

## 阶段 1：文档与规范

- [x] 创建 `docs/REQ-2026-12-25-纳指ETF预判V2美股休市日境内独立定价模式.md`
- [x] 创建 `openspec/changes/fix-etf-v2-us-holiday-mode/{proposal,tasks}.md`
- [x] 阅读相关 specs 并确认共享组件/单一来源约束

## 阶段 2：服务端实现

- [x] `lib/cn-calendar.js` 新增并导出上一 A 股交易日 helper
- [x] `lib/etf.js` 计算并传入 `prevCnTradeDate` / `nowSec`（不改 V1）
- [x] `lib/etf-v2-factors.config.js` 新增并导出 `usHolidayMode`
- [x] `lib/etf-v2-engine.js` 墙钟绝对新鲜度、双源门控、`regBasePricedIn`、`usHolidayClosed`、`pricingMode`
- [x] 引擎应用休市权重覆写、`liveSpotExponent`、收盘半宽 -15%、旧 pre 快照隔离
- [x] `lib/etf-v2-factors.js` 因子休市/已定价状态、161130 提权标记
- [x] API 新增向后兼容字段（absAgeSec/status/regBasePricedIn/usHolidayClosed/pricingMode）

## 阶段 3：共享前端实现

- [x] `public/site-forecast.js` 休市芯片置灰、模式胶囊、依据栏、因子标签与休市文案
- [x] `public/site-forecast.css` 新增状态样式（`--sfc-*` token，兼容旧页 + 五主题页）

## 阶段 4：测试与浏览器验收

- [x] 更新 `scripts/test-etf-v2-factors.js` 时间戳基线并新增休市/连休/常规/周末/临停/指数/半宽单测
- [x] 适配并运行 `scripts/replay-etf-v2-fix.js` 与 corridor 回归脚本
- [x] 启动服务冒烟 `/api/health`、`/api/cache/stats`、`/api/etf?refresh=1` 圣诞实盘字段
- [x] Playwright 实测 `/etf?theme=default` + 五主题页 1440×900 / 390×844（0 error、0 溢出、对比度 ≥4.5、数值一致）

## 阶段 5：收尾与发布

- [x] 回填 REQ 验收数据并改状态「已实现」
- [x] 勾选 tasks、proposal 改状态「已实现」、沉淀 specs
- [x] 更新 CHANGELOG / docs/README 索引 / README / AGENTS 当日单行摘要
- [x] `git status` 卫生检查、语义化 commit、push main、提醒重新部署
