# Tasks

- [x] 新增 `public/site-chart.js`（`window.SiteChart = { config, theme, tip, line, bars, funnel }`）
- [x] 新增 `public/site-chart.css`（全局 `:root --chart-*` + `v1..v5` 主题颜色覆盖 + `.sc-chart-tip/.sc-bars-svg/.sc-funnel-svg`）
- [x] 组件加入 `ResizeObserver` 自动重建（容器宽度变化 >1px 重新渲染）
- [x] V1–V5 五页引入 `/site-chart.css` 与 `/site-chart.js`，折线改调 `SiteChart.line`，移除各自 theme/height 参数
- [x] V5 删除内联 `CHART_CFG` / `bindChartTip` / `buildFactorChart` / `.v5-chart-tip` / `:root --chart-*` / `.funnel-svg`
- [x] V5 因子柱状图改调 `SiteChart.bars`，漏斗改调 `SiteChart.funnel`
- [x] 删除 `public/etf-themed/charts.js`
- [x] `scripts/verify-ui.js` 选择器更新为 `.chart-svg/.sc-bars-svg/.sc-funnel-svg`，新增主题页 SiteChart 守门断言
- [x] 回归 `node scripts/verify-ui.js` 32/32 通过
- [x] 实测五主题页 1440/390 图表尺寸与 viewBox 一致、V5 因子/漏斗/折线悬停浮层可见
- [x] 更新 `openspec/specs/{components,visual-design,testing}/spec.md`
- [x] 编写 `docs/REQ-2026-12-18-图表组件统一.md` 与 `openspec/changes/site-chart-unification/`
- [x] 更新 `README.md` / `AGENTS.md` 顶部更新说明
- [x] 提交并推送
