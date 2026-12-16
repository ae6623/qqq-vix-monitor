# 任务清单：etf-hourly-history-line-chart

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] `public/etf.js`：在 `#etfLiveHistory` 展开区顶部渲染 09:00 → 15:00 正序预测中枢折线图（手写 SVG）
- [x] 同图叠加三只 ETF 实际收盘线（仅 `anchor === 'close'` 且 `etfChgPct` 有效时绘制）
- [x] 线型/颜色语义：实线 = 预测价、虚线 = 实际收盘价，同 ETF 同色，红涨绿跌仅用于数值文字
- [x] 价格换算与展示：前收盘 ×（1 + 涨跌幅），点位/收盘价标签、图例、悬停 tooltip 均显示价格
- [x] 图表清晰度优化：桌面图高 310 / 移动端 220；收盘价标签置于菱形右侧留白区；收盘虚线仅从最新预测点连到收盘槽；标签重叠自动错位
- [x] 鼠标 / 触摸悬停：rAF 合并、缓存 rect、缺失小时显示未采集、收盘槽显示误差
- [x] 每个点位 / 图例 / 悬停展示误差（收盘 − 预测，价差与 pp），误差正负独立配色（正橙 `#fbbf24` / 负蓝 `#60a5fa`），与涨跌红绿区分
- [x] `public/etf.html`：`#etfLiveHistory` 改为默认展开（`hidden open`）
- [x] 字号与自适应：viewBox 上限 1400、刻度 9.5px/图例 10.5px/key 9.5px/图注 10px/tooltip 10.5px；窄屏隐藏静态标签
- [x] `public/etf.css`：折线图、图例、key、tooltip、价格标签样式及桌面/移动端适配
- [x] 更新 `openspec/specs/ui-layout/spec.md` 历史区折线图约定（默认展开、线型语义、价格与悬停）
- [x] 更新 README / AGENTS 更新说明与 docs/README 索引
- [x] 验收：桌面 1440×900 + 手机 390×844 折线/线型/价格/悬停/正序横轴/缺失小时/默认展开/刷新保留/收起/无溢出/console 零 error + 真实接口冒烟
- [x] 提交并 push main
