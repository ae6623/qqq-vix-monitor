# 提案：纳指 ETF 预判 V1/V2 校准、复盘对照与差异双口径

- 日期：2026-12-22
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-22-纳指ETF预判V1V2校准与复盘优化.md`
- 依据：`docs/ANALYSIS-2026-12-22-纳指ETF预判V2与V1差异分析.md`、`docs/PLAN-2026-12-22-纳指ETF预判V1V2校准与复盘优化方案.md`

## 为什么做

1. V1 在 QQQ 日线源断连回退 SQLite 时无新鲜度校验，本地库滞后 2 个交易日仍按旧隔夜基准预判；需要在不动 V1 公式的前提下补齐权威最新收盘并显式标记极端过期。
2. 每日复盘与 `win5` 仅覆盖 V1，V2 无同口径历史对比；必须用 V1/V2 共同交易日交集而不是拿 6 天比 1 天。
3. 模块 ④ 只显示即时贴近度，容易被当作历史胜率；需要与历史累计对照在视觉和口径上彻底分离。
4. 12-21 强趋势日 V2 逆势噪声、非拥挤高溢价回吐与偏窄开盘区间导致落后；需要状态感知校准且不能损害 12-22 震荡日优势。
5. 20 日共同样本前不应继续盲调参数，需要先落分行情桶汇总字段供自然积累后评估。

## 设计决策

1. **V1 只改数据源新鲜度**：`collect()` 用 `emQqqMeta / qqqExtended` 的 `usTradeDate` 校验 `qqqHist` 末日；仅美股非交易时段补齐单日收盘并写回 `daily_closes`（先合并已有 closes），输出 `qqqDailyBackfilled / qqqStale / dataQuality`；V1 预测公式、评分与既有字段一律不动。
2. **校准参数集中到 `V2_CALIB`**：逆势微扰阻尼、趋势回吐阻尼、OU 回吐上下限、开/收盘最小半宽与 `sigma20` 回退全部冻结在一处常量，门控条件显式，弱隔夜/震荡日与高拥挤日不触发。
3. **V2 快照只存有效驱动并记阻尼标记**：V2 时段快照写入 `fusedEffDeltaPct`，并记 `counterNoiseDampApplied: true`，盘前锚点锁定时不再重复乘 0.55，避免双重阻尼。
4. **复盘严格共同交易日交集**：`review.compareHistory` 只纳入 V1 与 V2 均有快照的已收盘交易日；`overlapDays < 20` 时 `sufficient: false`，`daily` 保留最近 15 日；无 V2 盘前快照不伪造，标 `no_v2_snapshot`。
5. **分桶优先 `halt`**：同一交易日只要 V2 快照出现 `haltedCodes` 就归入 `halt`，其余按 QQQ 当日涨跌分为 `strong_up / strong_down / range`；每桶沿用同一 `finalizeMetric` 字段结构。
6. **UI 走共享组件**：每日复盘 V2 行在 `public/etf.js` 的同一卡片渲染路径中输出，五主题页经 `etf-peers` 共享逻辑复用；差异对照双组与逐日表全部收在 `public/etf-diff.{js,css}`，不新增页面级重复实现；QQQ 提示收在 `SiteForecast` 并只对 V1 显示。
7. **窄屏不撑破页面**：逐日历史表保留表格语义，在 `.ed-hist-table-wrap` 内横向滚动（手机 500/322），页面根节点无横向溢出。

## 放弃的方案

- **直接修改 V1 预判公式或 Beta 来追平 12-21**：用户明确要求除 QQQ 日线新鲜度外不动 V1；且会破坏 V1 历史基线与既有快照可比性；放弃。
- **让 V1 在美股盘中用未收盘价补齐日线**：会把盘中价格写成收盘价污染 `daily_closes`；仅 `tradeStatus !== 2 && session !== 'regular'` 时补齐；放弃。
- **把 V1 的 6 天历史直接与 V2 的 1 天历史对比**：样本天数不同，MAE/命中率不可比；改用共同交易日交集；放弃。
- **给 V2 历史补造盘前快照以填满对比样本**：伪造历史会污染回测，且 12-22 前 V2 未上线；无快照就标 `no_v2_snapshot`；放弃。
- **全局放大 V2 开盘/收盘区间或整体降低 `ouFade`**：会同时牺牲 12-22 震荡日精度与高拥挤日风险提示；改为按 `sigma20 / zPrem / driverPrePct` 条件门控；放弃。
- **在模块 ④ 新增第二套历史图表库/表格渲染组件**：项目零依赖且历史逐日表只需原生 `<details>` + 表格；复用 `etf-diff` 自身 DOM/CSS 即可；放弃。
- **在五个主题页分别复制 V2 复盘行或 QQQ 提示**：违反单一来源铁律；复盘在共享逻辑渲染，提示在 `SiteForecast` 与 `etf-diff` 共享组件内；放弃。
- **在 `overlapDays < 20` 时输出显著性结论**：样本不足会误导；只输出 `sufficient: false` 与分桶原始汇总；放弃。

## 风险与回滚

- 风险：补齐 QQQ 日线时 SQLite JSON 降级路径整表覆盖导致历史丢失 → 写回前读取并合并 `prevQqqDaily.closes`；写回异常只 `console.warn`，不影响预判主流程。
- 风险：V2 校准在极端行情误触发阻尼 → 逆势项要求 `wQqq===0` 且 `0.005<|delta|<=0.45`，趋势回吐项要求 `driverPrePct>=1.0 && zPrem<0.8`；快照记录 `counterNoiseDampApplied` 防重复。
- 风险：V2 复盘与 V1 共用 `evalVersionDay` 但取快照结构不同 → 读取 V2 专用 `etf-forecast-snapshots-v2`，无数据返回 null 不算入均值。
- 风险：共同样本不足时 UI 被误读 → 两组标题、说明与「样本累积中」徽章显式提示非历史胜率/样本不足。
- 回滚：单独回退 `lib/etf.js` 服务端改动与前端四个模块文件即可恢复原行为；SQLite 既有 V1/V2 快照 schema 未变，补齐写入的 `daily_closes` 为真实收盘数据，无需回滚。
