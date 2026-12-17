# 图表统一为共享组件 SiteChart

- 状态：已实现
- 日期：2026-12-18

## 为什么做

用户明确要求「只认组件，不管是不是不同的 HTML」：五个主题页虽然共用了 `etf-themed/charts.js`，但每页各传高度/主题色，V5 的因子柱状图与漏斗图仍内联在 HTML 里，尺寸与 tooltip 不是组件级单一来源，违反组件规范。

## 设计决策

1. 新增 `public/site-chart.js` + `public/site-chart.css`：`window.SiteChart = { config, theme, tip, line, bars, funnel }`，五主题页统一引入并调用。
2. 尺寸与配色配置统一放 `site-chart.css` 全局 `:root --chart-*`（主折线 270px、柱状 164px、tick 10px、label 11px、legend 10.5px、四边 margin、tooltip 字号），主题差异只用 `html[data-pack="v1".."v5"]` 覆盖颜色变量；页面不再写高度/颜色对象。
3. 所有组件图表用统一 `.sc-chart-tip` 即时浮层，`bars`/`funnel` 用 `.sc-bars-svg`/`.sc-funnel-svg` + 透明命中层；`line` 保留 `.chart-svg` 与 `.chart-tooltip` 十字线。
4. 组件内置 `ResizeObserver` 自动重建：首屏布局宽度变化后按真实 `clientWidth` 重建 viewBox，避免 1440 下出现 1300/1362 的不等比拉伸。
5. 删除 `public/etf-themed/charts.js`；`verify-ui.js` 增加主题页组件守门（必须有 SiteChart、无旧 renderLineChart、无旧图表节点、至少渲染一个 SiteChart 图表）。

## 放弃的方案

- **保留 `etf-themed/charts.js` 并包装成 `SiteChart` 别名**：仍有两套文件/两处尺寸配置，后续还会分叉；放弃，直接删除旧文件。
- **把 V5 的 `CHART_CFG`/`bindChartTip` 复制到 V1–V4**：复制实现，违反单一事实来源；放弃。
- **只靠 CSS 变量统一颜色，保留各页传 `height/theme`**：主题页仍有页面级图表配置，用户明确不认可；放弃。
- **只在加载后延迟 re-render（setTimeout）修宽度错位**：时序脆弱；改用 `ResizeObserver` 按实际容器宽度重建。

## 风险与回滚

- 风险：删除 `charts.js` 后若仍有页面引用会 404；已全量 grep + `verify-ui.js` 32/32 覆盖。
- 风险：V5 主折线高度从 282 变为全局 270；影响轻微且符合统一尺寸要求，tail 断言通过。
- 回滚：恢复 `public/etf-themed/charts.js` 与五页引用即可；`site-chart.*` 为独立新增文件，无服务端数据变更。

## 验收

见 `docs/REQ-2026-12-18-图表组件统一.md` 第四节：`verify-ui.js` 32/32 通过；五主题页 1440/390 渲染尺寸=viewBox；V5 因子/漏斗/折线悬停浮层实测可见。
