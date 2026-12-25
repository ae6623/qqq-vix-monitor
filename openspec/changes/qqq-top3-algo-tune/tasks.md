# Tasks：QQQ 三策略核心信号算法调优

## 阶段一：文档与交接
- [x] 编写 `docs/HANDOFF-2026-12-25-QQQ三策略核心算法优化.md`（三个算法入口 + 共用下游 + 接口出入参 + 本地完整路径）
- [x] 编写 `docs/REQ-2026-12-25-QQQ三策略核心算法优化.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`

## 阶段二：核心算法与元数据
- [x] 超级趋势确认常量统一为 `ST_CONFIRM_DAYS = 2`，同步 `params` / `buildRules` / 前端说明
- [x] `runMa5020` 改为双均线同时条件，并重算 `computeNextTriggers` 的 50-20 多空阈值
- [x] 抽出 `runTurtle`，保留周检查并新增非周检查日日频 2×ATR 硬止损
- [x] `decidePosition` 增加 MA20×0.95 超卖暂缓割肉，成本 +20% 止盈仅在趋势转弱或 MA20×1.08 过热时触发
- [x] `KV_KEY` 升至 `qqq-top3-strategy-v3`，`params` 暴露 `oversoldMul` / `overheatedMul`，`sharedFormula` 与规则检查项同步新口径
- [x] 前端共享组件阈值标签改为均线多头/空头阈值，条件卡增加超卖/过热与动态确认天数

## 阶段三：测试与验收
- [x] 更新并运行 `node scripts/test-qqq-top3-strategy.js`（22/22 passed）
- [x] 接口冒烟：`/api/health` 200；`/api/qqq-top3-strategy?refresh=1` 200 并核对 `params`、规则与 2026 信号
- [x] 真实浏览器双视口（1440×900 / 390×844）+ 主题页 `/etf/editorial` 桌面：0 error / 0 溢出 / 文案同步
- [x] 回填 REQ 第四节验收数据与已知现象

## 阶段四：规范与提交
- [x] 更新 `openspec/specs/{data-and-cache,components,etf-themed,ui-layout}/spec.md` 长期约束
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 2026-12-25 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 当前分支
