# Proposal：修复 V2 美股休市日境内独立定价模式

- change-id：`fix-etf-v2-us-holiday-mode`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

2026-12-25 圣诞节美股/CME 休市而 A 股正常交易，V2 暴露出结构性缺陷：QQQ 夜盘与 NQ00Y 同时冻结时相对滞后 `lagSec≈0` 被误判新鲜，陈旧海外增量仍按满权重驱动预判；美股连休时旧常规收盘已定价仍充当隔夜驱动；境内因子权重未接管；前端无休市标识。需按 `docs/PLAN-2026-12-25-纳指ETF预判V2美股休市日境内独立定价模式优化方案.md` 修复，零 npm 依赖且不改 V1 经典公式。

## 设计决策

1. **墙钟绝对新鲜度**：引擎用 `absAgeSec = nowSec - ts`（秒级，可注入 `nowSec` 便于离线单测），阈值来自 `usHolidayMode.staleThresholdSec`；`extTs/quoteAt` 超过 2 小时或为 `null` 即源 `active=false`、权重 0、`status='holiday_closed'`。
2. **双源门控**：双擎融合仅用 `qExtUsable/nqUsable`（可用 + 有增量 + 绝对新鲜），彻底修复双源同时冻结时相对差失效；`psources` 保留原始输入字段并附加 `absAgeSec/status/active/weight`。
3. **已定价隔离双层保证**：`regBasePricedIn` 同时控制 `qqq_regular_base` 权重 0 与建模有效 `rRegEff=0`；API 顶层 `qqq1dPct` 仍保留原始值，前端按 `regBasePricedIn` 决定是否展示隔夜 QQQ 基准。
4. **配置化休市权重矩阵**：在 `lib/etf-v2-factors.config.js` 新增 `usHolidayMode`（权重覆写、`liveSpotExponent:0.70`、`closeHalfWidthScale:0.85`），引擎按 `usHolidayClosed` 自动覆写；因子实现不写死单页/单主题分支。
5. **以 `isWeekday` 精确激活**：仅工作日且双源均 inactive 时 `usHolidayClosed=true`、`pricingMode='us_holiday_onshore_solo'`；周末仅屏蔽超时夜盘/期货权重，保留周五常规收盘且不进入休市模式。
6. **休市期屏蔽旧快照海外增量**：`usHolidayClosed` 时将 `preLockedDeltaPct/fusedEffDeltaPct/intradayDeltaPct` 置 0，防止部署前旧快照中冻结的海外增量回流。
7. **共享前端组件**：只改 `public/site-forecast.{js,css}`，旧页与五主题页复用同一组件；芯片/依据/因子标签全部由后端语义字段驱动，配色走 `--sfc-*` token；新增状态文案映射（`holiday_closed`、`holiday_boosted`、`priced_in`）。
8. **V1 零改动**：仅 V2 引擎、V2 因子/配置、采集传参与共享展示；不修改 `forecast`（V1）公式或字段。

## 放弃的方案

- **放弃仅放宽相对 `lagSec` 阈值/用 `bjtDate` 近似**：节假日跨日冻结时相对差仍可能接近 0，无法可靠区分；必须用真实 UTC 墙钟绝对差。
- **放弃把旧 QQQ 收盘直接删除/置 0 输出**：`qqq1dPct/qqqDate` 仍是事实展示字段，且平安夜半日市场景（`effQqqDate >= prevCnTradeDate`）需要保留常规收盘驱动；应通过 `regBasePricedIn` 精确隔离。
- **放弃只把 `qqq_regular_base` 权重置 0 而不隔离 `rReg`**：`driverPrePct/corridorDriverPct/161130 excess` 会继续引用旧 `rReg` 产生假驱动；必须同时使用 `rRegEff=0`。
- **放弃在因子函数内写死休市特判**：配置化 `factorWeightOverrides` 由引擎统一应用，新增因子只需配置权重，符合单一来源与组件化约束。
- **放弃改 V1 或在 V1/V2 各自维护一套前端展示**：V1 未要求变更且风险高；前端已共享 `site-forecast`，只改共享组件即可全主题生效。
- **放弃引入第三方依赖或构建步骤**：项目零依赖铁律。
- **放弃默认运行全量 `scripts/verify-ui.js`**：按项目约定避免消耗积分，改为离线单测 + 改动页面双视口 Playwright 实测。

## 风险与回滚

- 风险：`extTs/quoteAt` 字段缺失或上游时间戳漂移可能误判源休市。缓解：仅当 `available && 增量有效` 才参与融合；`null/超 2h` 才判冻结；现有源字段单位均为秒并在单测覆盖。
- 风险：休市权重与实价锚指数改变导致常规日回归。缓解：仅在 `usHolidayClosed=true` 或 `regBasePricedIn=true` 分支生效；常规日单测与 replay 回归验证 `dual_engine` 零变化。
- 风险：旧测试固定时间戳 1000/2000 被判超时。缓解：更新测试基线为固定 `NOW_SEC` 相对时间，不放宽生产逻辑。
- 风险：新增胶囊在部分主题对比度不足或 390px 溢出。缓解：复用 `--sfc-warn/sky/muted` 语义 token，实测六主题对比度与双视口溢出。
- 回滚：单 commit 内改动集中在 `lib/cn-calendar.js`、`lib/etf.js`、`lib/etf-v2-*.js`、`public/site-forecast.{js,css}` 与测试/文档；回滚提交即可恢复原双擎相对新鲜度逻辑，无数据迁移与表结构变更。

## 落地结果

- 代码与配置：`lib/cn-calendar.js`（`prevCnTradingDate`）、`lib/etf-v2-factors.config.js`（`usHolidayMode`）、`lib/etf-v2-engine.js`（绝对墙钟新鲜度、双源门控、`regBasePricedIn`/`rRegEff`、休市模式、权重覆写与半宽收窄）、`lib/etf-v2-factors.js`（`priced_in`/`holiday_closed`/`holiday_boosted`）、`lib/etf.js`（仅 V2 传参，V1 零改动）、`public/site-forecast.{js,css}`（共享休市芯片/依据/因子标签）、`scripts/test-etf-v2-factors.js`、`scripts/replay-etf-v2-fix.js`。
- 离线验证：`node scripts/test-etf-v2-factors.js` **51/51 passed, 0 failed**；`node scripts/replay-etf-v2-fix.js` 常规日回放零回归；`node scripts/validate-etf-v2-corridor.js` **120 日走廊校验全部通过**。
- 实盘接口（2026-12-25 圣诞，`/api/etf`）：`usHolidayClosed=true`、`pricingMode='us_holiday_onshore_solo'`、`prevCnTradeDate='2026-12-24'`、`regBasePricedIn=false`、`sources.qqqExtended.absAgeSec=61435`、`sources.nq00y.absAgeSec=28135`、双海外源 `active=false/weight=0/status='holiday_closed'`、`lof161130.weightEff=0.55`、`fusedPostDeltaPct=0`。
- 浏览器验收：旧默认页 + 五主题页 × 1440×900/390×844 共 **12/12 通过**（14 项/组合）：0 console error / 0 pageerror / 0 失败请求、0 横向溢出、芯片与依据/因子标签正确、折叠交互可见、开/收/实时数值与 API 一致、稳态对比度全部 ≥4.5（最低 5.15）。按约定未运行 `scripts/verify-ui.js`。
- 规范沉淀：`openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/components/spec.md` 已新增休市模式约束。
