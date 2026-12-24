# 提案：策略库「信号确认」明确确认信号并高亮已满足条件

- 状态：已实现
- 日期：2026-12-24
- 关联需求：[REQ-2026-12-24-策略库信号确认展示与高亮](../../../docs/REQ-2026-12-24-策略库信号确认展示与高亮.md)

## 为什么做

策略库展开详情的「信号确认」只显示 `连续 3 个交易日（当前进度 3/3） 已满足`，没有说明确认了什么信号；且 `pendingTarget == null` 同时代表“今日刚确认”和“无新信号、长期维持已确认状态”，导致 LL1 当前 RSI 买卖条件均未满足时该行仍显示已满足，误导用户。用户要求写明确认的信号并高亮符合条件的条件。

## 设计决策

1. **在回测器记录确认事件而非前端猜测**：`simulate()` 在连续确认满 `confirmDays` 时记录 `lastConfirm = { from, target, day }`，`analyzeSymbol → buildLive → buildRuleChecks` 透传；确认对象与确认日来自真实回测，不按当前 RSI 反推。
2. **确认行分三态并给出方向 + 触发条件**：`pending`（确认中，`met:false`）、`confirmed`（今日确认或已确认维持，`met:true`）、`idle`（无待确认且尚无确认记录，`met:false`）；同时保留 `met` 布尔字段兼容既有消费方与旧快照回退。
3. **前端五态渲染 + token 高亮**：`met / confirmed / pending / idle / unmet` 对应 `.is-met / .is-confirmed / .is-pending / .is-idle / .is-unmet`；`met` 与 `confirmed` 整行使用 `--sl-sky-bg` 背景 + `--sl-sky` 左边线高亮，`pending` 使用 `--sl-warn-bg` / `--sl-warn`，全部走既有 `--sl-*` 主题 token，不新增硬编码颜色。
4. **快照键升为 `strategy-lab-v3`**：旧 `strategy-lab-v2` 快照不含 `lastConfirm` 与修正文案，升级后自动重建，避免部署后 30 分钟内展示旧误导文本。

## 放弃的方案

- **仅修改确认行文案、不记录确认事件**：只能写“当前进度 3/3”，无法回答“确认了什么、何时确认”；若用当前 RSI 推测会与已确认持仓方向矛盾。
- **无待确认时隐藏确认行**：策略规则里明确有连续确认要求，隐藏会让用户看不到确认规则与当前维持状态的来源。
- **把 `pendingTarget == null` 一律判为未满足**：今日刚确认时会被错标为未满足，丢失“已确认”的正向信号。
- **前端用颜色硬编码高亮**：会绕过 `--sl-*` 主题 token，在浅色/五主题下对比度不可控，违反视觉规范。
- **保留 `strategy-lab-v2` 快照键**：部署后 30 分钟内仍可能返回旧 `ruleChecks`，无法确认修复生效。

## 风险与回滚

- 风险：`ruleChecks` 每行新增可选 `state` 字段，旧缓存缺省时前端按 `met` 回退为 `met/unmet`，不影响渲染；快照重建一次，无数据库结构变更。
- 回滚：还原 `simulate`/`buildRuleChecks` 的 `lastConfirm` 与状态文案、前端 `ruleChecksHtml` 状态映射、CSS 高亮规则与 `SNAP_KEY` 即可。
