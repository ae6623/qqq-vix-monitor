# OpenSpec Proposal: `fix-etf-v2-preopen-live-and-513300-bias`

- **标题**：修复纳指 ETF V2 盘前实时预判跳水与华夏下跌日过度看空
- **日期**：2026-12-29
- **状态**：已实现
- **关联需求**：`docs/REQ-2026-12-29-修复ETF-V2盘前实时预判跳水与华夏下跌日过度看空.md`

## 1. 为什么做

2026-12-29 08:31 盘前实盘快照暴露 V2 预判的三个联动问题：
1. 盘前尚未开盘（`phase='pre'`、海外盘中增量 `0%`）时，`volume_turnover_regime` 在 `live` 场景直接丢弃 `open/close` 的 T-1 昨日量价信号并归零，导致华夏 513300 实时预判凭空比收盘预判多跌 `-0.12% ~ -0.13%`、纳指科技多跌 `-0.16%`；
2. `premium_corridor_reversion` 警示区缺少下跌日防重复看空阻尼，在下跌日对华夏 `16.99%` 扣 `-0.35pp`（且在 `17.99%` 扣 `-0.50pp` 反而重于 `18.01%` 触天花板的 `-0.39pp`，存在数学倒挂）；
3. `peerSpreadCorridor`（`reversionSpeed1d=0.22, maxAdjPp=0.45`）在价差 `1.21pp` 时单日机械给国泰 `+0.27pp`、华夏 `-0.27pp`，造成同指数双标的过度割裂。

## 2. 设计决策

1. **单一来源配置修改**：所有新增/调整参数（`warnDownDayDamp: 0.45`、`reversionSpeed1d: 0.12`、`maxAdjPp: 0.22`）全部收敛在 `lib/etf-v2-factors.config.js`，引擎与因子实现不写死常量。
2. **Layer A 安全回退而非放开 Layer B**：在 `volume_turnover_regime` 内部抽取 `buildLayerAResult` 共享函数，仅在 `off_session / pending_resume / early_session` 三种“盘中量额尚未形成”的门控态回退 Layer A（`meta.layer = 'A_fallback'`、`meta.gatedLayerB = reason`），彻底保持 Layer B 零误判缩量的安全特性，同时消除盘前/临停/刚开盘的 `live` vs `close` 断崖。
3. **保持 `halted` 与 `zero_turnover` 归零**：全天停牌与盘中成交额缺失/为 0 仍返回 `available: false, signalPct: 0`。
4. **严格零改动 V1**：不触碰任何 V1 预测代码。

## 3. 放弃的方案与理由

| 放弃方案 | 为什么不选 |
|---|---|
| **方案 B：在 `open/close` 里也把 `volume_turnover_regime` 关掉** | 昨日缩量/放量四象限在 321 日实证中对次日开收盘有明确正增益，仅因 `live` 盘前未继承就删掉 `open/close` 是因噎废食。 |
| **方案 C：直接把 `peer_spread_100_300` 整体关闭** | 国泰-华夏溢价差长期在 `[1.5, 3.5]pp` 走廊内震荡（120 日实证中位 `2.45pp`、倒挂 0 日），方向性有效，只是单日回归速度和上限过大，适度减半（`0.12 / 0.22`）比一刀切删除更稳健。 |
| **方案 D：在前端 `site-forecast.js` 盘前直接用 `close` 覆盖显示 `live`** | 违反“前端只展示后端算账结果”的单源原则，且盘前若 NQ00Y 有新的实时盘中增量仍需反映在 `live` 中，必须从服务端因子层根治。 |

## 4. 风险与回滚

- **风险**：更新既有 `scripts/test-etf-v2-factors.js` 中针对 `peerSpreadCorridor` 旧常量与 `off_session/pending_resume/early_session` 旧归零行为的断言，需同步更新 `openspec/specs/data-and-cache/spec.md` 以维持规范一致。
- **回滚**：仅涉及 `lib/etf-v2-factors.config.js`、`lib/etf-v2-factors.js` 与测试/规范文件，单个 commit 可随时 `git revert`。
