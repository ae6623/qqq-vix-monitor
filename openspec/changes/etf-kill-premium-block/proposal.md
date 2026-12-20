# 提案：5 日杀溢价评估整合为整体块（溢价预测对照折线图 + 行展开明细）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-20-5日杀溢价整体块与溢价预测对照图.md`

## 为什么做

1. 旧页 5 日杀溢价评估把 3 只标的完整明细常显平铺，信息层级不清，且缺少与其他预测区一致的「过去 5 日实际 + 未来 5 日预测 · 历史预测保留并逐日追加实际」的折线对照图。
2. 现有 `kill5d` 仅输出历史相似样本统计，没有未来 5 日动态溢价路径预测，也没有按锚点存档并逐日回填实际。
3. 明细结论的「未来 5 日回落 ≥2.0pp 的历史回测概率约 18%」是 pp 口径，需要直接换算为实际溢价目标（如当前 15.53% → 回落至 ≤13.53%）。

## 设计决策

1. **溢价预测复用历史相似样本池**：与 `backtestProb5d` 使用同一 `btSim` 样本池与 ±1.5pp（不足 5 条放宽 ±3pp）口径，把每条历史样本的 `futurePathPp` 相对锚点平移至当前溢价，逐日取 `q10/q50/q90`，保证折线预测与概率口径不打架。
2. **未来交易日走 A 股日历**：`nextCnTradingDates(bjtDate, 5)` 跳过周末与法定节假日（复用 `lib/cn-calendar.js`），避免周末锚点把预测日算到非交易日。
3. **存档回填照搬周预测模式**：独立 kv key `etf-premium-forecast-archive-v1`，最多 6 条、保留 60 天；每次刷新写入当前锚点条目，并用最近 120 日动态溢价序列回填历史预测点的实际值，供折线图「历史预测保留并逐日追加实际」。
4. **折线图泛化复用，不复制第二套渲染**：将现有 `renderOutlookPointSvg` / `bindOutlookPointHover` 改为支持 `mode:'premium'`（数值/涨跌格式、tooltip 文案、按行热区与行点击回调），通过 `window.EtfStackChart` 暴露；`--etp-*` token 作用域从 `.etp-module` 扩到 `.etp-module, .etp-chart-scope`，杀溢价块复用 `.wk-pt-*` / `.etp-stack-*` 样式。
5. **整体块 + 行展开明细**：`.kl-ov` 包裹折线图与 3 份默认可折叠 `.kl-detail`，点击图中标的行切换对应明细；展开集合 `killOpenCodes` 保存在模块状态，重绘/窗口缩放不丢。
6. **概率换算实际溢价**：结论标题与概率主标签都输出目标溢价（`currentPremiumPct - thresholdPp`），保留 pp 说明与 80% 区间。

## 放弃的方案

- **单独写一套溢价折线图渲染/悬停**：会与 `#etpWeekOutlookPoint` 产生两份 SVG 坐标、标签、热区、tooltip 实现，违反单一样式/组件来源原则；故泛化现有组件。
- **新增 `public/etf-premium-chart.js` 并接入全部主题页**：本次诉求仅针对旧页 5 日杀溢价评估卡；主题页 V1–V5 有各自交付包 kill 渲染器且数据源不同，强行接入会扩大改动面；复用 `window.EtfStackChart` 已为后续主题页接入留出共享能力。
- **新增后端接口**：数据已随 `/api/etf.analytics.items[].kill5d` 返回，无需新路由；只扩字段与 kv 存档，保持 15 分钟快照缓存。
- **用 `<details>` 包整段图表做折叠**：需求是每行点开各自明细，不是折叠整张图；行点击回调 + 明细 `hidden` 更贴合且保留图表常显。
- **把概率 80% 区间也硬换算成溢价区间**：80% 区间是概率估计的 Wilson 区间，不是未来溢价分布区间，硬换算会误导；只换算明确的触发条件（目标溢价 ≤ 当前 − 2pp）。

## 风险与回滚

- 风险：泛化共享折线图可能影响 `#etpWeekOutlookPoint` 既有断言；通过保留原字段并新增 `.val/.chg`、默认 `mode` 仍为价格分支，回归验证 6 路由全部断言。存档数据结构版本新 key，不影响旧数据。周日等非交易日锚点预测日期由 `nextCnTradingDates` 兜底到下一交易日。
- 回滚：还原 `lib/etf.js`（`futurePathPp`、`premiumForecast5d`、存档函数）、`public/etf-peers.js`（泛化渲染/导出）、`public/etf-peers.css`（token 作用域）、`public/etf.js` / `public/etf.css`（布局与文案）即可；kv 新 key 可保留不读。
