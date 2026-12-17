# Proposal：预判模块抽共享组件并全主题适配（etf-forecast-shared-component）

- change-id：`etf-forecast-shared-component`
- 日期：2026-12-18
- 状态：已实现

## 背景

用户截图指出两处问题：① V1 主题移动端首屏被交付包 `.hero` 等冗余信息占满；② 主题页预判模块是独立 `etf-forecast.{js,css}` 实现（`efc-` 前缀大表 + `min-width` + `overflow-x:auto`），字段比旧默认页多、出现横向滚动条。用户明确要求：按以前默认主题老代码（图 2）精简字段、一屏直观看到涨跌预判；模块放最前；实时预判历史一直显示，9 点前不能隐藏（可展示昨天数据）；预判时间加日期；抽成共享组件全主题适配（主题只配颜色）；不要有任何滚动条。

## 设计决策

1. **单一组件**：新增 `public/site-forecast.{js,css}`，暴露 `window.SiteForecast = { render, mountTheme }`；旧默认页 `etf.js` 与五主题页 `site-forecast.js` 自动挂载共用同一渲染逻辑与 CSS token（`--sfc-*`）。删除 `public/etf-themed/etf-forecast.{js,css}` 及 `etf.css`/`themes.css` 中旧 `.etf-fc-*`/`.etf-hist-*`/`.fc-*` 死样式。
2. **原样沿用旧默认页结构**：三行预判（场景 / 带日期的预判依据 / 方向档位 / 三只 ETF 数值）；桌面 6 列，≤880px 隐藏表头降为两行分组列表（数值前显示基金简称），不设 `min-width`、不使用 `overflow-x:auto`，因此无任何横向滚动条。
3. **历史始终渲染**：`<details class="sfc-history" open>` 无条件输出；有数据画折线，无数据也显示空态提示。服务端 `forecast.liveHistory` 在当日无任何小时数据（如开盘前）回退到最近有数据交易日，并输出 `isPreviousDay/fallback`；前端据此取 `etfs[].hist` 历史行计算收盘价/前收盘。
4. **日期全链路写入**：预判依据行含 `YYYY-MM-DD`；历史 summary 显示历史日期及「（上一交易日）」；折线图 x 轴两行（日期 + 时点/收盘）、图例 `<em>`、圆点/收盘点 `<title>` 均带完整日期。
5. **主题只做颜色/容器变量**：五风格主题通过 `html[data-pack]` 与旧页 `html[data-theme]` 覆盖 `--sfc-*` token；JS 不写主题色。
6. **V1 移动端**：`theme-chrome.css` ≤720px 隐藏交付包 `.hero`，首屏直达预判模块。
7. **回归守门**：`scripts/verify-ui.js` 增加历史展开可见/含日期/依据含日期/模块及历史无横向溢出/主题页模块首位断言。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 保留主题页 `efc-` 独立实现，只改字段和样式 | 仍有两套预判实现，违反单一事实来源；旧默认页与主题页继续漂移，下次还要双改。 |
| 保留主题页大表并允许容器内横向滚动 | 用户明确要求「不要有任何滚动条，一屏看完」；横向滚动在手机上无法一眼对比三只 ETF。 |
| 重新设计卡片头 / 徽标 / KPI 卡片 | 用户明确「不要添油加醋了」「按照图 2 以前默认主题老代码」；旧默认页三行表格 + 分组列表已是用户认可的直观形态。 |
| 9 点前只显示空历史占位、不展示昨日数据 | 用户明确要求 9 点前可展示昨天数据；仅显示空占位会丢失上一交易日参考。 |
| 仅前端在 9 点前拿昨日数据伪造 | 会与 `liveHistory` 语义/接口字段不一致；服务端做回退并输出 `isPreviousDay/fallback`，前端只按字段渲染。 |
| 用 `overflow-x:hidden` 掩盖溢出 | 隐藏滚动条不代表内容不溢出，仍会裁掉右侧数值；必须从布局上消除 `min-width` 与长文案 nowrap。 |
| 删除旧默认页每日复盘 / 分标的卡片 | 用户只要求精简预判表格字段、模块置前，未要求删旧模块；保留 `#etfReviewBox` 与 `#etfFcGrid`。 |

## 风险与回滚

- **风险**：五主题页均替换脚本/样式引用，若某主题 HTML 漏改会导致预判模块缺失；`verify-ui.js` 已对所有 `/etf*` 路由（旧页 + 5 主题）断言预判历史存在可见，可拦截漏改。
- **风险**：服务端回退读取 `hourlySnaps` 历史日期，旧缓存若含 09 点或空对象会被过滤（仅接受 `LIVE_HOURLY_HOURS=['10'..'15']` 内存在数据）。
- **回滚**：还原 `lib/etf.js`、`public/etf.html`、`public/etf.js`、`public/etf.css`、`public/themes.css`、`public/etf-peers.css`、5 个主题 HTML、`theme-chrome.css`、`scripts/verify-ui.js`，删除 `public/site-forecast.{js,css}` 并恢复 `public/etf-themed/etf-forecast.{js,css}` 及其引用。
