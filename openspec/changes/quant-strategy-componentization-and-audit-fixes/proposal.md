# OpenSpec Proposal: quant-strategy-componentization-and-audit-fixes

- 状态：已实现
- 日期：2026-12-26
- 需求文档：`docs/REQ-2026-12-26-全站策略组件化补齐与量化算法优化.md`
- 审查依据：`docs/AUDIT-2026-12-26-全站策略组件化合规性与量化算法深度审查报告.md`

## 1. 为什么做

全站目前仅 13/25（52%）策略模型接入 `strategy-contract-1.0`；剩余 12 个量化/宏观/风控引擎与 1 个文化主题择时页散落在业务采集文件中，无法通过 `GET /api/strategies`、`POST /api/strategies/evaluate` 与全站页脚策略说明弹窗溯源与离线评测。同时，深度量化审查发现 8 项 P0 级数学/符号/错配缺陷（含美债基差套利空头拥挤度分位反转、ETF V2 昨日超跌误读盘中价、QQQ v8 触发价失配、Strategy Lab `RSI(1)` 退化与零费率零融资息、量化买卖点 `netForce` 非尺度不变与卖信号回测符号反了、大盘广度 SPX/NDX 重合 90%、波动率跨指数 `VIX − QQQ_RV20` 错配、CTA 避险资产同号求和等）。

本次一次性落地共享底座 + Phase A（全部 P0/核心 P1 修复）+ Phase B（全站策略组件化补齐至 26 个策略），**严格排除并冻结纳指 ETF V1 预判算法不动**。

## 2. 设计决策

1. **先建共享指标与宏观阈值单一来源**：新增 `lib/strategies/indicators.js` 与 `lib/strategies/macro-thresholds.js`，终止 8+ 文件重复实现 RSI/SMA/EMA/波动率与 3 处 `SOFR-IORB` 阈值打架。
2. **契约向后兼容扩展**：`lib/strategies/contract.js` 保持 `strategy-contract-1.0` 输出信封字段不变（`OUTPUT_FIELDS` 零破坏），仅新增可选元数据 `category`（`'quant' | 'macro' | 'thematic'`，默认 `'quant'`）以便前端策略说明区分量化策略与文化主题模块。
3. **非破坏性扩展字段**：在修复 `chandong-engine.js`、`strategy-lab.js`、`m5-tier.js`、`buybacks.js`、`vol-core.js`、`cta.js`、`leading.js`、`cftc-speculative.js` 时，保留既有 API 响应键位（前端不崩），通过新增字段或修正错误语义提升准确性（如 `m5_tier` 保留 `exposure` 兼容原测试/前端同时新增 `qqqEquivalentBeta`，或清晰标注语义；`backtestSignals` 保留 `avgRet` 兼容并修正为有向收益或新增 `avgDirRet`/`buyAvgRet`/`sellAvgRet`）。
4. **严格边界保护**：不触碰 `lib/etf.js` 中 V1 预判算法函数，不引入任何 npm 依赖或构建工具。

## 3. 放弃的方案与理由

- **方案 B1（重写全站数据采集层合并成单一大框架）**：放弃。改动面过大易引发线上数据源回归，本次仅剥离纯算法核心与共享指标/阈值，采集层仅对必须修复的数据点（如 `chandong-breadth` SPX 代理篮子、`lihuo` `AVGO` 替换 `ANT`）做精准收敛。
- **方案 B2（删除 `m5_tier` / `strategy_lab` / `chandong` 既有字段直接改协议）**：放弃。现有 12 个旧页与 5 套主题页以及离线回归测试依赖现有字段结构，采用向后兼容增强可保证零前端回归。
- **方案 B3（把 ETF V1 也纳入策略契约重写）**：放弃。用户明确指令「除了纳指etf的V1算法不动」，严守边界。

## 4. 风险与回滚

- **风险 1**：部分既有单测（`test-strategies.js`、`test-qqq-top3-strategy.js`、`test-chandong-engine.js`、`test-strategy-lab.js`、`test-etf-v2-factors.js`、`test-cftc-speculative.js`）断言旧策略数或旧算法数值。
  - **缓解**：逐一运行全部 13 个离线单测，确认数值变化确由 P0 缺陷修复引起后同步更新合理基线断言。
- **风险 2**：修改 `strategy-lab` 费率/融资息或 `chandong` `netForce` 尺度后，缓存旧快照与新逻辑混杂。
  - **缓解**：提升受影响模块缓存 schema/版本键或在 `normalize` 中兼容旧快照，接口冒烟验证 `?refresh=1` 与冷启动读取。
- **回滚**：所有改动聚焦于纯函数与策略契约层，单次 `git revert` 即可完整无损回滚。
