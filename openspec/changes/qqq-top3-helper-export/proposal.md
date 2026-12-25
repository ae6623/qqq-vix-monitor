# Proposal：修复 QQQ 三大稳健策略采集入口 ReferenceError

- 日期：2026-12-25
- 状态：已实现

## 为什么做

`lib/qqq-top3-strategy.js` 的 `latestCompletedUsTradingDate()` 引用了已迁移到 `lib/strategies/qqq-top3-core.js` 但未导出的 `shiftDateStr` / `utcWeekday`，导致 `collect()` 必抛 `ReferenceError: shiftDateStr is not defined`，`/api/qqq-top3-strategy` 在冷缓存或强制刷新链路返回 HTTP 500，页面显示「QQQ 三大稳健策略数据加载失败：HTTP 500」。

## 设计决策

1. 在 `lib/strategies/qqq-top3-core.js` 的 `module.exports` 增加 `shiftDateStr`、`utcWeekday`。
2. 在 `lib/qqq-top3-strategy.js` 的解构导入中加入这两个函数，保持核心算法单一来源。
3. 在 `scripts/test-qqq-top3-strategy.js` 增加 `latestCompletedUsTradingDate()` 回归用例，防止再次出现抽离后漏导入。

## 放弃的方案

- **放弃在 `lib/qqq-top3-strategy.js` 内复制一份 `shiftDateStr` / `utcWeekday`**：会与 `qqq-top3-core.js` 内的同名实现形成双份逻辑，违反单一来源规则，后续周末/交易日规则改动容易分叉。
- **放弃仅依赖旧快照兜底把 500 改成 200**：旧快照数据永远无法更新，且 `errors` 持续报错，没有修复根因。
- **放弃在路由层 `try/catch` 返回空快照**：掩盖采集错误，页面仍无有效数据。

## 风险与回滚

- 风险：极低，仅恢复核心已有函数的导出/引用；`latestCompletedUsTradingDate()` 逻辑与原实现一致。
- 风险：需重启服务以清除内存中已带 `errors` 的旧策略快照，重启后由调度预热重新采集并写回 SQLite。
- 回滚：回退本次 commit 即可；不涉及数据迁移、种子基线或接口字段变化。

## 影响文件

- 修改：`lib/strategies/qqq-top3-core.js`、`lib/qqq-top3-strategy.js`、`scripts/test-qqq-top3-strategy.js`
- 文档：`docs/REQ-2026-12-25-QQQ三大稳健策略数据加载失败修复.md`、`openspec/changes/qqq-top3-helper-export/{proposal,tasks}.md`
