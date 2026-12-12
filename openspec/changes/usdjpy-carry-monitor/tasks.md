# 任务清单：美元/日元利差套利监控

## 1. 后端

- [x] `fetchJgbYields()`：MOF 历史 CSV + 当月 CSV 合并，取 2Y / 10Y 日频
- [x] `Promise.allSettled` 增加 `fetchJgbYields()` 与 `fetchYahooChart('JPY=X')`
- [x] `rateRow` 支持 `pctChange`（USD/JPY 周涨跌 %）
- [x] 快照新增 `carry`：`carry_2y` / `carry_10y` / `usdjpy` / `carry_signal`
- [x] 信号规则：≤ −10bp 且汇率 ≤ −1% 判「警惕拆仓」；两者 ≥ 0 判「顺风套息」；其余「中性震荡」
- [x] 信号行给出一周前状态；JGB/JPY 缺失回退 `❓`，不伪造数值

## 2. 前端

- [x] 信贷周期之后新增「美元 / 日元利差套利监控」区块与 `carryTable`
- [x] 展开曲线与 LIQ_META：美日 2Y/10Y 利差、USD/JPY、Carry 信号
- [x] `QQQ_IMPACT` 补充新 key
- [x] `TAG_IMPACT` 补充「日元贬值/日元升值」
- [x] 区块说明：公式、信号阈值、数据源

## 3. 规范与文档

- [x] `docs/README.md` 索引
- [x] `openspec/specs/data-and-cache/spec.md` TTL 与数据源
- [x] `openspec/specs/ui-layout/spec.md` 区块顺序与口径

## 4. 验收

- [x] `/api/liquidity?refresh=1` errors=0，`carry` 四行有值
- [x] 2Y/10Y 利差与手算一致（US 2Y − JP 2Y、US 10Y − JP 10Y，×100）
- [x] USD/JPY 周涨跌与手算一致；信号与阈值一致
- [x] 桌面 + 390×844 无横向溢出，console error = 0
- [x] 语义化 commit 并 push main
