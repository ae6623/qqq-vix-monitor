# Tasks: fix-etf-v2-premium-double-count

## 阶段 1：文档与规范

- [x] 创建 REQ 文档 `docs/REQ-2026-12-23-纳指ETF预判V2动态溢价双计修复.md`
- [x] 创建 `openspec/changes/fix-etf-v2-premium-double-count/proposal.md`
- [x] 创建 `openspec/changes/fix-etf-v2-premium-double-count/tasks.md`
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 的 V2 因子口径

## 阶段 2：V2 配置与因子

- [x] `lib/etf-v2-factors.config.js` 新增 `GROUP_CAPS`、`strongTrendSameDir`、161130 新权重/置信度参数、溢价 OU 新参数、历史缺失 IOPV 上限
- [x] `lib/etf-v2-factors.js`：161130 流动性置信度改用自身 20 日均成交额
- [x] `lib/etf-v2-factors.js`：`premium_structure_ou` 下跌分支移除暂停申购惩罚、`downAmp` 收敛、增强收盘 `ouSupport`
- [x] `lib/etf-v2-factors.js`：`premium_history_regime` 严格 T-1、重算分位/斜率、IOPV 缺失关闭盘中项并封顶置信度 0.40
- [x] `lib/etf-v2-factors.js`：`overseas_dual_ext` 接入同向强趋势衰减权重

## 阶段 3：V2 引擎与数据接入

- [x] `lib/etf-v2-engine.js`：正交化 `effPrem`、`iopvAvailable`、`fairDynamicPremiumPct`、`premiumSource`
- [x] `lib/etf-v2-engine.js`：通用 `groupCaps` 等比缩放并保持闭合
- [x] `lib/etf-v2-engine.js`：`strongTrendSameDir` 双擎融合与锁定锚一致阻尼
- [x] `lib/etf.js`：161130 近 20 日均成交额计算并传入 V2
- [x] `lib/etf.js`：`findV2PreItem` 回退链 `pre > open > night`
- [x] 核实 `detectEtfHalt` 10:30 边界一致性（单测锁定）

## 阶段 4：回放、单测与验收

- [x] 编写离线三日回放脚本并执行 12-21/22/23 A/B 对照
- [x] 回放满足 PLAN 第三节全部门槛
- [x] 更新并运行 `scripts/test-etf-v2-factors.js`
- [x] 启动 `node server.js`，`/api/health` 与 `/api/etf` 冒烟
- [x] 浏览器实测 `/etf?theme=default` 与 5 主题页桌面/手机（0 error / 0px 溢出）
- [x] 回填 REQ 验收数据、勾选 tasks、proposal 状态改已实现
- [x] 更新 README/AGENTS 2026-12-23 单行摘要并提交推送
