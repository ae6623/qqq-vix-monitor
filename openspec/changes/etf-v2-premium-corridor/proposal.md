# 提案：纳指 ETF 预判 V2 溢价走廊与杀溢价回归专版

- 状态：已实现
- 日期：2026-12-23
- 关联需求：[docs/REQ-2026-12-23-纳指ETF预判V2溢价走廊回归专版.md](../../../docs/REQ-2026-12-23-纳指ETF预判V2溢价走廊回归专版.md)
- 方案来源：[docs/PLAN-2026-12-23-纳指ETF预判V2溢价走廊与杀溢价回归专版方案.md](../../../docs/PLAN-2026-12-23-纳指ETF预判V2溢价走廊与杀溢价回归专版方案.md)

## 为什么做

120 日线上 `dynPremHist` 数据验证了三条规律：三只标的各有清晰溢价天花板（513100 `≥20%` 次日回落 80%、513300 `≥18%` 强杀、159509 `≥38%` 次日回落 63%）；高溢价筹码盘“涨不动、跌抗跌”（高溢价 QQQ 上涨日跑输、下跌日跑赢）；513100-513300 价差长期恒正（120 日中位 +2.45pp、无倒挂）。旧 V2 没有按标的建走廊，而且把高溢价下跌日继续加罚，12-23 下跌日 MAE 偏高。本次在不改动 V1 与既有配置化因子架构的前提下，将 V2 升级为「溢价走廊与杀溢价回归专版」。

## 设计决策

1. **正交输入优先**：`resolvePremiumInfo` 严格以 `iopvSource === 'eastmoney'` 判定 IOPV 可用，缺失时只回退静态 `navPremiumPct` / `closeIopvPremHist` / 历史末值；`fair.dynamicPremiumPct` 仅展示，彻底堵死方向性双计。
2. **单一配置来源**：`premiumCorridors` 与 `peerSpreadCorridor` 只写在 `lib/etf-v2-factors.config.js`，引擎与因子只读配置；新增 `high_premium_beta`、`premium_corridor_reversion`、`peer_spread_100_300` 三个因子注册在 `lib/etf-v2-factors.js`，沿用 `GROUP_CAPS.microstructure` 封顶与 `clip` 机制，不修改引擎特判逻辑。
3. **旧因子默认关闭保留实现**：`premium_structure_ou` / `premium_history_regime` 保留源码但 `enabled:false`，避免与走廊双重计算；测试通过 `legacyConfig` 独立回归旧因子行为。
4. **高溢价非对称 Beta + 下跌日阻尼**：`prem >= warnLine` 时按 `D_pre` 正负切换 `highPremBetaUp/Down`；天花板杀溢价在 `D_pre < -0.5%` 时乘 `0.35`，且 `fx_usdcny` 信号与 `high_premium_beta` 贡献闭合为 `β_eff × D_pre`。
5. **共享前端零复制**：警示胶囊由 `site-forecast.js` 根据 `premiumAlert` 统一输出，颜色走 `--sfc-*` token；五主题页与旧页共用同一渲染，不逐页写特判。
6. **可复验资产**：新增 `scripts/validate-etf-v2-corridor.js` 做 120 日走廊校验，`scripts/test-etf-v2-factors.js` 扩至 35 条断言；回放脚本复用既有 `scripts/replay-etf-v2-fix.js`。

## 放弃的方案

- **直接在旧 `premium_structure_ou` / `premium_history_regime` 上打补丁，同时保持它们启用**：会让两套溢价回归叠加产生双计和参数互相遮挡，也无法清晰解释每个因子的贡献；放弃。改为新增走廊因子 + 旧因子默认关闭。
- **删除旧因子实现只剩新因子**：会丢失既有 20+ 条回归测试覆盖，也会让历史行为不可对照；放弃。保留实现并通过 `legacyConfig` 做回归。
- **把 V2 降级回 V1 或把走廊逻辑塞进 V1**：用户明确“老规矩，不动 V1”；V1 继续做 QQQ 净值传导基线，V2 才表达溢价走廊，二者正交互补；放弃。
- **为 12-21 late 的个别误差重新拟合阈值/削弱天花板**：该日是高溢价继续加速扩张的少数样本，针对单日回调会损害 120 日统计上的主要规律；放弃。保留方案阈值并在 REQ 如实披露该时点误差。
- **IOPV 缺失时用 `dynamicPremiumPct` 补溢价、或按盘中时间衰减降权**：动态溢价已含当日海外涨跌，继续使用就是双计来源；放弃。统一使用静态回退。
- **在旧页与五主题页各自复制胶囊/文案样式**：违反单一来源铁律，主题适配成本高；放弃。走 `site-forecast.js/.css` 共享组件与 `--sfc-*` token。
- **运行全量 `scripts/verify-ui.js` 作为本次门槛**：默认会消耗额外积分，用户未要求全量回归；放弃。改用定向 Playwright 覆盖改动的 6 页 × 双视口。

## 风险与回滚

- 风险：高溢价继续加速扩张的交易日（如 12-21 late）走廊会提前压制开盘/收盘预判，存在规则性误差；已在 REQ 说明。
- 风险：`premiumAlert.breachDropProbPct` 对 `513300` 按方案保留 `100%`，120 日 `dynPremHist` T+1 实测为 `83%`（N=6），前端 title 展示的是配置值，验收文档已记录两口径。
- 风险：`factorBreakdown` 中启用因子数变为 11（旧 2 因子默认关闭），旧快照缺少新字段时前端通过 `premiumAlert` 判空降级，不影响复盘。
- 回滚：将 `premiumCorridors` 切回旧两因子启用/新三因子禁用即可恢复旧模型；整体回退可 revert 本次提交；`schemaVersion` 仍为 4，快照结构兼容。
