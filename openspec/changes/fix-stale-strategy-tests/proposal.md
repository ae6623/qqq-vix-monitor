# Proposal: 修复策略陈旧单测断言并同步 QQQ 策略契约为 v8 口径

- 状态：已实现
- 日期：2026-12-26

## 为什么做

`scripts/test-strategies.js` 当前 11/14，三条失败均来自 `4712f4c`（QQQ v8 四档阶梯波段）与 P0–P3 壳层/资产包改造后的测试/元数据未同步：

1. `lib/strategies/qqq-top3.js` 的 4 个 QQQ 策略定义仍是 v7 文案/参数（ATR、均线乖离、10H/5L、50%/100%），与核心 v8 算法矛盾；
2. QQQ 契约与门控测试仍断言 v7 阈值与 50% 半仓门控；
3. 策略说明挂载测试仍检查旧页/主题页 HTML 直接包含 `strategy-guide.css/js`，未适配 `server/html-shell.js` 的资产包与主题页占位符机制。

## 设计决策

- **直接同步真实口径，不迁就旧测试**：以 `lib/strategies/qqq-top3-core.js` v8 常量为唯一事实来源，重构 4 个定义文案/公式/示例/参数，避免策略说明弹窗继续误导。
- **四档门控用行为断言**：通过 `qqq_position_overlay` 公开求值入口覆盖减仓/加仓/边界/冷却场景，不依赖内部函数。
- **壳层测试双模式**：默认验证资产包链接与清单登记；`NO_ASSET_BUNDLE=1` 验证单文件回退；主题页统一通过 `htmlShell.renderThemedPage` 检查渲染结果。

## 放弃的方案

- **只把断言改成旧文案通过**：会让 `scripts/test-strategies.js` 继续保护错误契约，`/api/strategies` 与核心算法持续矛盾，不采用。
- **直接删掉 QQQ 门控旧测试**：失去共用仓位回归保护，不采用。
- **按旧 `<link>/<script>` 检查主题页源 HTML**：与 P0–P3 壳层单一来源架构冲突且无法验证实际输出，不采用。

## 风险与回滚

- 风险：`qqq_position_overlay` 的入参适配改为 v8 字段后，旧输入中的 `cost/profitPrice` 不再影响结果（核心 v8 本就不使用）；当前仓库调用方仅测试与策略 API，`scripts/test-strategies.js` 已覆盖新旧输出信封。
- 回滚：回退 `lib/strategies/qqq-top3.js` 与 `scripts/test-strategies.js` 两个文件即可恢复原状态，不涉及缓存键、数据结构或前端渲染变更。
