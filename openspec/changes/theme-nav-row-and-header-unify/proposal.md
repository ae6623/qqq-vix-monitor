# 主题页导航独立行 + 顶部样式统一 + 全站横向溢出修复

- 状态：已实现

## 为什么做
1. 旧页与主题页顶部结构不一致：旧页为「品牌行 + 第二行导航带」，五主题页把品牌、11 个 Tab、刷新/主题选择塞在同一行；用户要求五主题页与旧页（图2）一致。
2. 主题页补齐品牌后，品牌/导航配色仍与旧页五主题不同（V4 缺 `#f2da1d` 黄带与黑框偏移 logo 等），必须 1:1 对齐旧页样式才能「保持样式统一」。
3. 窄屏全站存在横向溢出（`nav.js` 的 `scrollIntoView` + 遮罩、格子和顶栏控件未限宽、V4 `.card { overflow: visible }` 让 fng 装饰圆撑破 320px）。

## 设计决策
- 复用 `SITE_CONFIG.TABS` 的 `/etf` 项生成主题页品牌标题/副标题，不复制常量。
- `theme-chrome.js` 在 `.tc-inner` 与 `.tc-pagebar` 间插入全宽 `.tc-navrow`，导航永远独立第二行；不再靠 `order` 仅窄屏换行。
- 五套顶部样式在 `theme-chrome.css` 中按 `html[data-pack]` 复刻 `themes.css` 旧页顶部规则（品牌字号/字重/圆点色/logo 边框阴影/背景/分隔线/导航激活态/导航带背景），并保留移动端 `html[data-pack]` 高优先级覆盖。
- 窄屏只允许 `flex-wrap` 换行展示导航，彻底移除横向滚动/居中滚动逻辑。

## 放弃的方案
- 继续用 CSS 只微调 `.tc-inner` 的 flex/gap 让导航「挤到下一行」：宽度充足时仍会与品牌同行，且无法处理样式统一，已失败过。
- 把旧页 `styles.css` / `themes.css` 整包引入主题页复用 `.topbar`：全局选择器（`body`、`.card`、`h1` 等）会大面积污染五风格交付包，回滚成本高。
- 只给 V4 单独打补丁：用户要求「保持样式统一」，仅修 V4 会让 V1/V2/V3/V5 继续不一致。

## 风险与回滚
- 风险：品牌行增高约 20px，主题页 `--tc-h` 由 `ResizeObserver` 自动更新，锚点滚动留白自适应；已跑全矩阵与多宽度扫描。
- 回滚：还原 `public/etf-themed/theme-chrome.{js,css}`、`nav.js`、`components.css`、`styles.css`、`themes.css`、`vol.css`、`leading.css` 本次提交即可。
