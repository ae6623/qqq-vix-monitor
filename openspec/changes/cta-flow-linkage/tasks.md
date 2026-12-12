# 任务清单：CTA 买卖流向与 QQQ 联动

## 一、后端

- [x] `lib/cta.js` 新增 `flowAction()`：5 日流向 → 强力/温和买入、强力/温和卖出、观望
- [x] 新增 `flowDriver()`：`|Δscore| ≥ 2` 趋势驱动，否则 `|Δweight| ≥ 0.08` 波动率驱动
- [x] 新增 `pearson()`：样本 < 2 或零方差返回 `null`
- [x] `analyzeAsset()` 逐日重算 `posSeries`，输出 `effectivePos`、`flow1d`、`flow5d`、`action`、`driver`、`distMa20Pct`、`dpRecent`
- [x] 新增 `qqqLinkage()`：1 日 / 5 日 QQQ 涨跌 + 20 日仓变相关性 + 权益品种联动状态
- [x] 新增 `linkageRegime()` 四象限状态机（顺风助涨 / 共振杀跌 / 被动压制 / 回补托底 / 中性震荡）
- [x] `regime` 仅对 `assetClass === '股指'` 输出，其余 `null`
- [x] `collect()` 汇总 `equityFlow5d`、`equitySignal`、`qqqRet5dPct`、`qqqRegime`
- [x] `/api/cta` 实测 `errors=[]`，字段齐全

## 二、前端

- [x] 趋势温度卡新增 `#ctaFlowBanner` 流向横幅（流向 + 信号 + QQQ 5 日 + 联动）
- [x] 品种表 6 列 → 7 列，新增「有效仓位 · 流向」列（仓位、动作、驱动）
- [x] 详情统计格 8 → 10 格，补有效仓位 / 5 日流向 / 买卖动作 / 驱动 / 距 MA20
- [x] 详情新增触发位说明（MA20 / MA60 数值与距离）
- [x] 详情新增 QQQ 联动行（无 `regime` 时只显示相关性）
- [x] ticker 增加权益 CTA 流向与联动状态
- [x] 页脚计算口径补公式、阈值与联动规则
- [x] 着色：买入/顺风/回补红，卖出/杀跌/压制绿，中性灰

## 三、验收

- [x] 桌面 1113 宽 `scrollWidth === clientWidth`，表头 7 列
- [x] 390 宽 iframe `scrollWidth = clientWidth = 371`，无横向溢出
- [x] console error = 0
- [x] ES 详情显示「中性震荡」，ZB 详情无联动状态词
- [x] `equityFlow5d −0.004` 显示 `0.00`，无 `−0.00`
- [x] QQQ 开关状态持久化正常

## 四、文档

- [x] `docs/REQ-2026-12-12-CTA买卖流向与QQQ联动.md`
- [x] `docs/README.md` 索引
- [x] `openspec/specs/data-and-cache/spec.md` 补流向 / 联动字段与口径
- [x] `openspec/specs/ui-layout/spec.md` 补 7 列、横幅、详情与配色约定
