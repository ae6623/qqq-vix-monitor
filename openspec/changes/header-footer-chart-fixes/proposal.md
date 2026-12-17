# proposal：主题页盘中图防重叠 + 顶部控件统一 + 抽取共享页脚组件

- 状态：已实现
- 日期：2026-12-18

## 为什么做

1. V4 盘中预测图在窄幅数据下 0% 昨收虚线与端部百分比标签重叠。
2. 主题页顶部右上角刷新按钮与主题选择器未对齐，V4 交付包内联 40×40 规则把「刷新」挤成竖排；用户反馈「几乎全部都有问题」。
3. 页脚版本号改文案后主题页移动端溢出，且页脚存在旧页/主题页两套实现（`.site-foot/.ver-pill` 与 `.tc-footer/.tc-ver`），违背单一来源；用户要求「能抽出组件的一概不允许硬编码」。

## 设计决策

- 盘中图在 `renderIntradayForecastSvg` 内统一扩展 minP/maxP 域，保证 0% 线距两端 ≥86px，五主题共用。
- 顶部控件只改共享 `public/site-header.css`：`.top-actions` flex + 刷新/主题选择器同高/不换行，通过更高优先级覆盖交付包内联样式。
- 新建 `public/site-footer.js` + `site-footer.css` 作为唯一页脚实现，`SiteFooter.mount({ note? })`；旧页与主题页删除各自页脚渲染与样式；版本号只读 `SITE_CONFIG.APP_VERSION`；移动端换行规则写在共享 CSS 一处。
- 规范新增架构铁律：能抽组件的一概不允许硬编码；迭代先判断组件化；禁止屎上雕花/重复实现上叠补丁。

## 放弃的方案

- **只修 V4 刷新按钮**：用户明确指出 V3/V1 等主题也有对齐问题，逐页补丁会把 `.refresh-btn` 硬编码散落到各交付包，弃用；改为共享 `.site-header` 规则一次覆盖全部 16 页。
- **只给 `.tc-ver` 加媒体查询**：能暂时止住 390 溢出，但页脚仍是两套实现，以后文案/样式改动仍要改两处，弃用；直接抽 `SiteFooter` 组件并删除旧实现。
- **复用 `.site-footer` 类名作为共享页脚**：交付包自带 `.site-footer` 被 `theme-chrome.css` 隐藏（`html[data-pack] .site-footer { display:none !important }`），复用会误伤，弃用；共享组件使用既有 `.site-foot` 类并保留 `#tcFooter` id。
- **在 V4 HTML 里删内联样式**：交付包 HTML 模板保持原样，由共享 `site-header.css` 覆盖，避免每次更新交付包再手工删改；弃用直接改交付包内联规则。

## 风险与回滚

- 旧页页脚由 `nav.js` 改调 `SiteFooter`，颜色依赖 `themes.css` 的 `html[data-theme] .site-foot/.ver-pill` 覆盖；已实测 5 主题旧页配色一致。回滚只需恢复 `nav.js`/`theme-chrome.js` 旧渲染块与 CSS，并移除 `site-footer.*` 引用。
- 主题页顶部控件高度统一后 V2 保持 32px、其余 34px；已全 16 页实测无溢出。
