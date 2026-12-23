# OpenSpec Proposal: fix-etf-v2-premium-double-count

- 状态：已实现
- 日期：2026-12-23
- 关联需求：[docs/REQ-2026-12-23-纳指ETF预判V2动态溢价双计修复.md](file:///g:/ai/qcoder/2026-12-09/242bce55/docs/REQ-2026-12-23-%E7%BA%B3%E6%8C%87ETF%E9%A2%84%E5%88%A4V2%E5%8A%A8%E6%80%81%E6%BA%A2%E4%BB%B7%E5%8F%8C%E8%AE%A1%E4%BF%AE%E5%A4%8D.md)

## 为什么做

12-23 线上备份实测暴露 V2 在 IOPV 缺失 + 海外下跌日的结构性失真：动态公允价值已被 QQQ 跌幅下修，却又被当作“更高溢价”再次触发杀溢价因子（方向性双计）；同时溢价结构 OU 下跌扣减过深、暂停申购方向错误、海外双擎同向叠加、161130 抗跌信号被过低流动性置信度淹没。12-21 上涨日也存在对称的动态溢价压低问题。

本次仅修复 V2 因子引擎、配置与 V2 复盘口径，**不修改 V1 预测公式与行为**。

## 设计决策

1. **溢价输入正交化**：IOPV 缺失时 V2 不再读取 `dynamicPremiumPct`，回退滞后静态溢价（`navPremiumPct` 或 `closeIopvPremHist` 末值）；动态溢价保留为 `fairDynamicPremiumPct` 展示/诊断字段。`ctx.iopvAvailable` 显式标记数据质量。
2. **历史因子严格 T-1**：`premium_history_regime` 的 120 日分位、5 日斜率、历史样本与条件回归只使用 T-1 及更早的已收盘历史，当前溢价使用正交后的静态/IOPV 溢价；IOPV 缺失时 live 盘中项归零，且置信度封顶 `0.40`。
3. **配置化通用组上限**：新增 `GROUP_CAPS`（`microstructure`、`overseas_ext`）与因子 `capGroup` 字段；引擎在 additive 因子求和后统一按组等比缩放，避免“逐因子补丁”和未来新增因子再次叠罗汉，同时保持 `factorBreakdown` 与合计闭合。
4. **海外双擎对称阻尼**：强隔夜（`|rReg| >= 1.0%`）同向且夜盘低量/休市时，`overseas_dual_ext` 施加 `0.60` 边际衰减；逆势微扰保持 `0.55`；温和日不衰减。引擎融合与因子 `regimeWeights` 使用同一配置值。
5. **161130 流动性口径**：改用其自身 20 日均成交额按交易进度折算预期成交额，避免把正常 LOF 成交量误判为极低流动性；权重按方案提升到 `0.34 / 0.45`，停牌/零成交严格置 0。
6. **复盘回退链**：`findV2PreItem` 支持 `pre > open > night`，不改 V1 复盘与预测。
7. **边界核查**：当前 `detectEtfHalt` 已有 `bjtMin < 635` 早盘 `pendingResume` 宽限，先以单测锁定三只标的一致性；若锁定失败再改 V2 相关调用，不触碰 V1 公式。
8. **弱驱动噪声门控（配置化）**：三日回放发现 12-22 温和驱动日（`driver≈0.19%`）仍会被开盘溢价弹性、同类次日漂移与超跌斜率误放大，因此新增配置化门控：`openTrendGatePct=0.5 / openTrendFullPct=1.45`、`analogDriverGatePct=0.5 / analogDriverFullPct=1.0`、`oversoldDriverMinPct=0.5`、`ouSupportCloseMult=0.90`。全部来自 `lib/etf-v2-factors.config.js`，并用 12-21/22/23 三日回放与 29 项单测共同门控，非针对 12-23 单日结果拟合。

## 放弃的方案

- **放弃“在 `premium_structure_ou` 里按 QQQ 涨跌手动抵消动态溢价”**：这是把双计问题留在因子内部打补丁，换一个阈值又会过拟合；改为在输入层正交化并从历史序列剔除当日动态点，结构性消除循环依赖。
- **放弃“IOPV 缺失时整体不跑 V2 或把 V2 降级为 V1”**：会丢失双擎、161130 等仍有效的 V2 信号；方案要求保留 V2 并仅对受污染输入做质量门控。
- **放弃“逐因子硬编码同向扣减上限”**：未来新增溢价/微观结构因子会再次叠罗汉；采用通用配置化 `groupCaps`。
- **放弃“直接修改 `dynamicPremiumPct` 定义或让 V1 共用”**：动态公允价值本身是正确展示指标；且用户明确“不动 V1”。
- **放弃“重新调参凑 12-23 结果”**：参数全部按金融机理和方案给定值配置化，并以 12-21/22/23 三日回放门控防过拟合；仅增加通用弱驱动噪声门控避免温和日误放大，不针对单日逐项凑数。

## 风险与回滚

- 风险：静态滞后溢价在 IOPV 长期缺失时可能偏离真实盘中溢价；通过 `iopvAvailable=false` 降权（历史因子置信度 ≤0.40）与 `fairDynamicPremiumPct` 展示提示控制。
- 风险：`groupCaps` 等比缩放可能改变已有温和日的因子贡献结构；用三日离线回放与现有 20+ 单测回归验证。
- 风险：161130 权重提升在极端行情放大信号；保留停牌/零成交归零与 `[-2.5%, +2.5%]` 裁剪。
- 回滚：本次改动集中在 `lib/etf-v2-factors.config.js`、`lib/etf-v2-factors.js`、`lib/etf-v2-engine.js`、`lib/etf.js` 的 V2 路径及文档/测试，可按单个 commit `git revert` 回退，不影响 SQLite 数据结构与 V1。
