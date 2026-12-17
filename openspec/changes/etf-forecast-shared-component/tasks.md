# 任务清单：etf-forecast-shared-component

## 阶段 1：组件抽取与全主题接线

- [x] 新增共享组件 `public/site-forecast.js`（`window.SiteForecast.render/mountTheme`，自包含表格、历史折线图、主题页自动挂载与 60s 轮询）
- [x] 新增共享样式 `public/site-forecast.css`（`--sfc-*` token、旧页 `data-theme` 浅色覆盖、五主题 `data-pack` 容器适配、≤880px 分组列表、无 `min-width`/无横向滚动）
- [x] `public/etf.html` 接入 `/site-forecast.css` 与 `/site-forecast.js`，`#etfForecastMain` 挂 `.sfc-root`，保留 `#etfReviewBox`/`#etfFcGrid`
- [x] `public/etf.js` 删除旧历史折线实现，`renderForecast` 调用 `SiteForecast.render`
- [x] 5 个主题 HTML 替换引用为 `/site-forecast.css` 与 `/site-forecast.js`
- [x] 删除旧实现 `public/etf-themed/etf-forecast.{js,css}`，清理 `etf.css`/`themes.css`/`etf-peers.css`/`theme-chrome.css` 旧样式与注释
- [x] V1 移动端 `theme-chrome.css` ≤720px 隐藏 `.hero`、收紧 `.cat-bar` 顶部间距

## 阶段 2：数据与日期

- [x] `lib/etf.js` `forecast.liveHistory` 当日无小时数据时回退最近有数据交易日，输出 `isPreviousDay/fallback`
- [x] 前端历史价格锚点在回退日使用 `etfs[].hist` 相应交易日行计算，不误用当日 `live` 收盘
- [x] 预判依据行加日期；历史 summary 加历史日期及「（上一交易日）」；x 轴两行日期+时点/收盘；图例/tooltip/圆点 title 加完整日期
- [x] 历史区始终输出 `details.sfc-history[open]`，无数据也显示空态提示
- [x] 修复 `.sfc-key span` nowrap 导致移动端历史/图表内部横向溢出（改 `flex-wrap:wrap; max-width:100%`）

## 阶段 3：测试与文档

- [x] `scripts/verify-ui.js` 增加预判历史展开可见、summary 含日期、basis 含日期、预判模块无横向溢出、主题页预判模块首位断言
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过（退出码 0）
- [x] Playwright 桌面/手机 6 条 ETF 路由实测：溢出 0、历史展开、日期齐全、主题页首位、0 console error
- [x] 写 `docs/REQ-2026-12-18-预判模块抽共享组件与全主题适配.md`
- [x] 更新 `openspec/specs/`（components / etf-themed / visual-design / development / testing / ui-layout / data-and-cache）
- [x] 更新 `README.md` 与 `AGENTS.md` 更新说明（精简版）顶部
- [x] 语义化 commit 并直接 push（不 force、不跳 hooks）
