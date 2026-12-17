# 共享顶部组件 site-header 与主题外观修复

- 状态：已实现
- 日期：2026-12-18

## 为什么做

用户反复指出旧页与五主题页顶部「高度不一样、字体不一样、样式不一样」，要求做成共享组件；同时反馈切主题后点纳指 ETF Tab 跳回默认主题、M5+ 模块不等宽、V1 区块白茫茫无分隔、主题页置顶条颜色丢失且 200/250 日线百分比需绿涨红跌、V1 杀溢价评估模块默认应三只并排。

## 设计决策

- 把旧页顶部样式从 `styles.css`/`themes.css` 抽成 `public/site-header.css`（`.site-header` 作用域），全部 16 页加载；旧页 `nav.js` 与主题页 `theme-chrome.js` 渲染同一套 DOM（`header.topbar.site-header` + `div.ticker.site-header`），主题页补充 `documentElement.dataset.theme = pack.theme` 复用旧页五主题 token。
- `/etf` Tab 的 href 在 `nav.js` 与 `theme-chrome.js` 中统一按当前主题从 `SITE_CONFIG.PACK_THEME_PATHS` 映射；`nav.js` 用 `history.replaceState` 清理 `?theme=`，避免旧查询参数覆盖点击后的主题路径。
- 置顶条百分比由共享 `pin-banner.js` 输出 `.pin-pct.pos/.neg`；主题页配色走 `--tc-pin-*` 变量，旧页浅色主题用 `themes.css` 覆盖，全部按透明背景合成后校验对比度 ≥ 4.5。
- V1 分隔线统一黑（2px 上下）+ 灰（`#8b92a0` 边框/内部结构），主题页 V1 token、ETF 预判/全市场对比 token 同步。
- V1 杀溢价默认 `killAllMode = true`，保留单只切换按钮，复用既有 `renderKillAll()`。

## 放弃的方案

- 继续分别在 `styles.css`/`themes.css` 与 `theme-chrome.css` 维护两套顶部 CSS：已被多次证明会漂移，用户明确要求共享组件。
- 在旧页和主题页各写一份导航主题映射：改为在 `nav.js` 与 `theme-chrome.js` 共用 `PACK_THEME_PATHS` 配置；不新增配置项。
- 用 CSS 滤镜/整体加深 V1 背景：会破坏纸张风格；只对边框与分隔线加深并逐项核对对比度。
- 只在 V1 主题页内联补颜色修置顶条：旧页浅色主题同样存在低对比；通过共享 CSS 变量和主题覆盖一次修全站。
- 把「三只并排」做成新视图：沿用交付包已有 `renderKillAll()` 仅改默认状态，减少分叉。

## 风险与回滚

- 风险：`site-header.css` 从旧全局样式抽离后选择器收敛到 `.site-header`，旧页 `nav.js` 必须给两个容器加类；已通过全矩阵 32/32 与五主题顶部逐项 0 diff 校验。
- 回滚：还原 `public/site-header.css`、`public/nav.js`、`public/etf-themed/theme-chrome.{js,css}`、`public/styles.css`、`public/themes.css`、`public/components.css`、`public/pin-banner.js`、`public/etf-themed/*.html`、`public/etf-peers.css`、`public/etf-themed/etf-forecast.css` 本次提交。
