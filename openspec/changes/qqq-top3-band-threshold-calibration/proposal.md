# Proposal：QQQ 波段阈值校准后的全链路一致性与门控修复

- 日期：2026-12-26
- 状态：已实现

## 为什么做

用户反馈「改完之后信号少了好多」。`8b53a2b` 已校准 `lib/strategies/qqq-top3-core.js` 的三策略通道阈值并补充 `MA20 ≥ MA50` 多头排列门控、`+2%` 盈利门槛、`MA200×1.0`、`MA20×0.985` 深度超卖与 `v7` 缓存键，但只改了核心、适配器与核心单测三个文件；契约说明、前端门控与文案、`scripts/test-strategies.js`、三份规范与 v7 缓存仍停留旧阈值，页面展示与策略说明会与真实信号矛盾，且共用门控在低吸区存在提前返回导致成本回撤补仓失效的分支缺陷。

## 设计决策

1. **核心常量为唯一来源**：阈值与门控只保留在 `lib/strategies/qqq-top3-core.js`；`buildRules`、`decidePosition` reason、适配器 `params/sharedFormula`、契约 4 个定义、前端门控文案全部由常量派生或消费服务端参数。
2. **多头排列门控统一**：过热减半条件统一为 `MA20 ≥ MA50`（均线缺失视为通过）且盈利 ≥ `+2%` 且收盘 ≥ `MA200×1.0`；状态定调、规则检查项、前端 ✅/❌ 与左侧卡片保持一致。
3. **修复低吸区兜底分支**：`signal=+1` 未达到前次止盈价回踩/深度超卖时，不再提前返回 hold，继续检查 `close ≤ cost×0.95` 成本回撤补满。
4. **缓存键维持 v7**：`8b53a2b` 已将 `KV_KEY` 升级到 `qqq-top3-strategy-v7`，本次保持不升级；重启并 `?refresh=1` 写入带多头排列文案与新参数的新快照，旧 v6 不再被读取。
5. **契约与前端不复制阈值**：`lib/strategies/qqq-top3.js` 用核心导出的常量插值生成说明；`public/qqq-top3-strategy.js` 读取 `params.profitGate`、`positionPlan.profitGate`、`coverMul` 动态渲染，不写死 `+5% / 1.02 / 0.96`。

## 放弃的方案

- **放弃回退 `8b53a2b` 回到旧阈值（2.0/1.6、1.045/1.06、1.04/0.97）**：用户明确反馈信号过少；回退会重新导致 50-20 均线全年仅 2 次信号，无法解决诉求。
- **放弃再次大幅放宽阈值（如全部回到 1.00 附近）**：会重新引入高频震荡和过度交易，违背稳健波段策略定位；本次采用 `8b53a2b` 校准参数并补齐一致性，不改变校准方向。
- **放弃保留旧 `v6` 缓存兼容读取**：旧快照的 `params/rules/sharedFormula` 仍是旧阈值与旧门控，兼容分支会让接口同时存在两套口径；继续用 `v7` 隔离最干净。
- **放弃只改 `scripts/test-strategies.js` 让测试通过、不改前端/契约/规范**：页面会继续显示 `+5% / MA200×1.02` 且缺少 `MA20 ≥ MA50`，策略说明弹窗与真实信号矛盾，属于用户可见错误。
- **放弃把阈值复制到前端或契约文案中逐处手改**：容易在下次调参时再次漂移，违反单一事实来源与组件复用铁律。

## 风险与回滚

- 风险：v7 快照首次生成需要回源腾讯日线；若上游失败且无 v7 旧值，接口可能返回错误态。已在本机验证 `?refresh=1` 200 且 `errors=[]`，重启后预热命中 v7。
- 风险：新增 `MA20 ≥ MA50` 门控会进一步减少空头反弹初期的减半动作，符合「不卖飞」定位；核心单测与回测回归锁会校验净值/回撤不意外漂移。
- 风险：`decidePosition` 兜底分支修复可能改变极少数低吸区成本大幅回撤样本的仓位路径；将通过核心单测与回归锁验证影响范围。
- 回滚：回退本次 commit 即可回到 `8b53a2b` 状态；`v7` 行可保留（旧代码不读取或读取旧核心），无数据迁移与种子基线变更。

## 影响文件

- 修改：`lib/strategies/qqq-top3-core.js`、`lib/qqq-top3-strategy.js`、`lib/strategies/qqq-top3.js`、`public/qqq-top3-strategy.js`、`scripts/test-qqq-top3-strategy.js`、`scripts/test-strategies.js`
- 规范：`openspec/specs/data-and-cache/spec.md`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/ui-layout/spec.md`
- 文档：`docs/REQ-2026-12-26-QQQ三大稳健策略波段阈值校准与全链路一致性.md`、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md`、`openspec/changes/qqq-top3-band-threshold-calibration/{proposal,tasks}.md`
