# 任务清单：etf-premium-algo-overhaul

## Phase 0 — 文档与准备

- [x] 逐条核实 GPT 6.3 六个问题（对照 `lib/etf.js`）
- [x] 写优化文档 `docs/REQ-2026-12-15-纳指ETF杀溢价算法审查与优化.md`（含优先级、放弃方案、验收标准）
- [x] 建 openspec change（proposal + tasks）
- [ ] 更新 `docs/README.md` 索引

## Phase 1 — P0 口径修正与可信度

- [ ] P0-1 溢价三口径分离：`premiumPct` 仅真实东财 IOPV；回退输出 `navPremiumPct` + `iopvSource`；`premHist` 改「官方净值溢价（事后口径）」并加前视说明；15:00 后写入 `etf-daily-snapshots-v1` 每日快照
- [ ] P0-2 数据质量状态：解析 `f124`，输出 `quality`（quoteAt/iopvAt/navDate/quoteSource/iopvSource/usableForForecast/warnings）；不可用时预判 `paused`；前端警示条与来源小字
- [ ] P0-3 申赎状态枚举：open/limited/paused/secondary_only/unknown，统一 `sgScore`、`paused30d/limited30d`、`buildEtfVerdict` 统计与前端标签；「额度未获取」提示
- [ ] P0-4 预判/复盘时间冻结：`etf-forecast-snapshots-v1` 按 tradeDate+slot 不可覆盖；复盘只评估已收盘交易日；`dirHit/rangeHit/MAE/基线`；净值日期对齐；复牌首笔时间
- [ ] P0-5 资金流估算降级：`netSharesYiEst/netAmtYiEst`、`flowEstimated`，金额按净值；暂停日正净申购标 anomaly；按交易日补齐/标注不完整；盘中不计当日份额
- [ ] P0 本地冒烟：`GET /api/etf?refresh=1` 校验字段语义与 mock 降级场景
- [ ] P0 浏览器验收：1440×900 + 390×844，console 0 error，无横向溢出，历史图例/警示条/交互点过
- [ ] P0 更新 specs（data-and-cache ETF 口径、ui-layout 页面口径）并补验收数字

## Phase 2 — P1 算法重构

- [ ] 验证 `CNY=X` 与纳指科技指数数据源（走 `fetchYahooOhlc`/东财兜底）
- [ ] P1-1 动态公允价值净值与动态溢价（含误差带、口径分歧警示、动态溢价历史回填标注「模型估算」）
- [ ] P1-2 杀溢价进度卡（四情景目标、完成度边界条件、剩余价格压力公式）
- [ ] P1-3 传导模型时间对齐（拆两段、去直接相减、纳入汇率与基准、beta 来源标注、缺失不补 0、modelVersion）
- [ ] P1-4 PCF/申赎额度数据源可行性验证（稳定则接入，不稳定则记录并显示「未获取」）
- [ ] P1-5 每日收益归因 `1+r = (1+r_underlying)×(1+prem_end)/(1+prem_start)`
- [ ] P1 冒烟 + 浏览器验收 + specs 更新

## Phase 3 — P2 统计模型与扩展

- [ ] P2-1 条件历史统计 + 逻辑回归（walk-forward 样本外，未通过前不展示概率）
- [ ] P2-2 滚动回测与预测评估看板（方向/区间覆盖/MAE/相对 QQQ 基线）
- [ ] P2-3 替代 ETF 对比与切换成本
- [ ] P2 验收 + specs 更新
