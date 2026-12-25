# Proposal：QQQ 三大稳健策略波段引擎全链路一致性修复

- 日期：2026-12-26
- 状态：已实现

## 为什么做

`024fa03` 将 QQQ 三策略核心切换为左侧波段「低买高卖」引擎，但只改核心与缓存键，规则输出、触发价、参数、策略说明、前端文案、测试与规范仍停留在旧右侧趋势口径，导致页面展示与实际信号互相矛盾、单测 12/23 与 12/13 失败，且旧缓存可能携带旧规则快照。

## 设计决策

1. **以 `lib/strategies/qqq-top3-core.js` 为算法单一来源**：集中定义通道/乖离/通道极值/共用门控常量，`buildRules`、`params`、`positionPlan`、`computeNextTriggers` 全部由这些常量派生。
2. **触发价闭合**：均线使用解析式 `nextMaBound`，超级趋势与海龟输出合成触发位，并以单测追加次日收盘验证阈值与实际信号一致。
3. **缓存隔离升级 v6**：`KV_KEY` 从 `v5` 升至 `qqq-top3-strategy-v6`，旧 v5 及更早快照不再被读取；启动预热与刷新均写回带新 `params/rules/profitGate` 的 v6 快照。
4. **前端只消费服务端数据**：`public/qqq-top3-strategy.js` 的触发价、公式、阈值、✅/❌ 条件全部读取 `nextTrigger` / `params` / `positionPlan.profitGate` / `sharedFormula`，不在页面复制常量。
5. **测试与规范同步**：重写离线单测覆盖新引擎与回归锁；策略契约测试更新新门控；三份 specs 更新为 2026-12-26 新口径并登记 v6。

## 放弃的方案

- **放弃回退 `024fa03` 回到旧右侧趋势引擎**：用户诉求是新的左侧波段低买高卖规则，回退会丢失新引擎；正确做法是把其余链补全到新口径。
- **放弃保留 `qqq-top3-strategy-v5` 并在读取时兼容旧规则**：旧快照里 `params`、`rules`、`nextTrigger` 结构不同，兼容分支会让同一接口同时出现两套文案与触发价，后续难以判断页面口径来源；直接升 v6 隔离最干净。
- **放弃只修测试、不改前端/策略说明/规范**：页面会继续显示「右侧纪律」「MA200 防线」「看多/看空」，与实际低吸/过热信号及止盈门控冲突，属于用户可见的错误。
- **放弃在前端硬编码新阈值只改文案**：会破坏单一事实来源，后续调参（如 1.6 / 1.045 / +5%）需逐处修改，违反组件与配置复用铁律。

## 风险与回滚

- 风险：升级 v6 后旧 v5 快照不再读取，首次启动/刷新需回源腾讯日线；若上游失败，`kv-cache` 对 v6 无旧值时会返回错误态而非旧规则快照。已实测本地 `?refresh=1` 200 且无错误；重启后第二次预热命中 v6。
- 风险：低吸/过热标签与配色语义变化，可能影响习惯旧「看多/看空」文案的使用者；已同步更新策略说明、规范与测试。
- 回滚：回退本次 commit 即可恢复 `024fa03` 状态；SQLite v6 行可保留（旧代码不读取），无数据迁移或种子变更。

## 影响文件

- 修改：`lib/strategies/qqq-top3-core.js`、`lib/qqq-top3-strategy.js`、`lib/strategies/qqq-top3.js`、`public/qqq-top3-strategy.js`、`scripts/test-qqq-top3-strategy.js`、`scripts/test-strategies.js`
- 规范：`openspec/specs/data-and-cache/spec.md`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/ui-layout/spec.md`
- 文档：`docs/REQ-2026-12-26-QQQ三大稳健策略波段引擎一致性修复.md`、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md`、`openspec/changes/qqq-top3-band-engine-consistency/{proposal,tasks}.md`
