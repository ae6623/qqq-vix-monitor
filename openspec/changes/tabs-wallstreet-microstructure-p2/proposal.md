# Proposal: 全站 Tab 算法与华尔街微结构联动升级（P2）

- **Change ID**: `tabs-wallstreet-microstructure-p2`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

将工厂大脑已验证的华尔街量化微结构指标（`VXN/VIX`、`VIX9D/VIX`、`95% CVaR`、Mag7 两两相关性与离散度、O'Neil 25 日机构派发日、CTA×CFTC 拥挤轧空矩阵）按单一事实来源反哺到 `/vol`、`/leading`、`/flows`、`/m5`、`/etf`（仅 V2 只读归因，V1 绝对冻结）、`/lihuo` 六大业务 Tab，并消除 `/vol` 休市误报 `DEGRADED` 与 `/m5` 缠动 30m 单源 Yahoo 报错。

## 二、核心设计决策

1. **100% 复用单一来源算子**：所有微结构算子直接调用 `lib/ai/brain/quant-indicators.js`，严禁在 6 个业务模块复制公式。
2. **复用共享 `UIKit.renderVerdictCard` 渲染**：`/vol`、`/leading`、`/flows`、`/lihuo` 均直接通过 `verdict.indicators[]` / `verdict.dims[]` 驱动共享判定卡组件，零新增页面特判 CSS、零 `!important`、零硬编码 Hex。
3. **非破坏性兼容**：不修改撤退雷达 100 分权重、不修改 M5+/QQQ 三策略回测锁、绝不触碰纳指 ETF V1 冻结算子。

## 三、放弃的方案与理由

1. **方案 B：把 O'Neil 派发日强行塞入撤退雷达 100 分权重重排**
   - **放弃理由**：会破坏撤退雷达既有 16 项条件的 100 分配置与 9 年 38 次反弹历史回测基线；以非破坏性参考附注方式接入最安全。
2. **方案 C：在 6 个前端页面各自手写新卡片 DOM 和新 CSS**
   - **放弃理由**：违反 `AGENTS.md` 架构铁律，增加维护负担和移动端溢出风险；共享 `UIKit.renderVerdictCard` 天然支持任意数量子卡自适应网格。

## 四、风险与回滚

- **风险**：既有单测可能断言 `verdict.indicators.length === 4`（需检查 `scripts/test-strategies.js` / `test-vol*`）。运行全部离线单测确认无破坏。
- **回滚**：单 commit 原子回滚即可。
