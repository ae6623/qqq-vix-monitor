# Proposal：顶部栏操作栏统一、标题精简与顶部/页脚/主题细节收敛（topbar-mobile-actions-unify）

- change-id：`topbar-mobile-actions-unify`
- 日期：2026-12-18
- 状态：已实现

## 背景

用户反馈移动端顶部栏操作区按钮排布混乱，要求全部页面用公共组件统一、靠右对齐、按默认主题操作栏一致；标题去掉「溢价与申赎监控」。后续迭代追加：主题页补齐完整操作栏（LIVE / 时间 / QQQ / 设置 / 刷新 / 主题）、QQQ 开关配色跟随同主题最右侧主题选择按钮且不写死、手机端 LIVE 去背景线框贴最左并完整显示、桌面更新时间挪右上角无边框带日期、V4 去黄（最终改黑白）、页脚去掉背景色和边框只留灰色一句话。

## 设计决策

1. **共享顶部栏 `SiteHeader`**：`public/site-header.js` 提供 `topbarHtml(opts)` 与 `formatAsof(value)`；旧页与五主题页共用同一模板与 `.top-actions`，16 页均渲染完整操作栏，主题页用 `tc*` 独立 ID 并挂载共享 `SiteSettings`（`public/site-settings.{js,css}`）。
2. **共享 CSS 统一右对齐**：`.top-actions` 用 `justify-content:flex-end; flex:1 1 auto; min-width:0`；≤720px `nowrap`、gap 3px、可见控件统一 32px；删除 `.refresh-btn` 的 `margin-left:auto`。
3. **LIVE 与时间**：手机端 LIVE 透明无边框、`margin-right:auto` 贴最左并在 390px 完整显示；桌面 `.asof` 绝对定位右上角、无边框/底色、带日期，统一 `SiteHeader.formatAsof`。
4. **QQQ 开关**：轨道/滑块 `currentColor`，按钮表面与同主题最右侧主题选择按钮共用同一主题规则列表（不写死主题色）。
5. **标题精简**：`SITE_CONFIG.TABS` `/etf` 项 `titleSub` 清空；空值不输出多余空格/空 span。
6. **V4 无黄改黑白**：删除 V4 模板及所有 V4 作用域规则的黄色/金黄/琥珀强调，统一黑白/中性灰；保留原有主题语义红/绿/蓝与涨跌红绿；`site-config.js` 主题提示改为「黑白强调 · 黑框硬阴影」。
7. **页脚单源**：`site-footer.css` 统一透明无边框灰色纯文本；删除 `themes.css` 五主题页脚/版本号背景边框规则。
8. **文档/规范/断言**：同步 REQ、specs（components/visual-design/testing/etf-themed/ui-layout）、`README.md`/`AGENTS.md` 更新说明；`verify-ui.js` 增加对应断言。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只改 `.refresh-btn { margin-left:auto }` 为单控件 `auto` | 仍依赖 DOM 顺序，组件增删控件即错位；容器 `justify-content:flex-end` 才是明确语义。 |
| 给 `.cfg-btn` 单独打 `margin-left:0` 补丁 | 屎上雕花，未消除根因。 |
| 每个页面/主题各写 `top-actions` 覆盖规则 | 违反公共组件单一来源约定。 |
| 主题页不加 LIVE/QQQ/设置按钮，只保留刷新+主题 | 用户明确「其他主题少按钮」，最终要求全站完整操作栏并挂共享设置面板。 |
| QQQ 开关为每个主题写死金色/主题强调色 | 用户明确「主题色不要写死，跟最右侧按钮配色靠齐」；改为 `currentColor` + 复用主题规则。 |
| V4 换柔和黄色 / 换红色强调 | 用户后续明确「不要黄色，一点黄色都不要有」；改红色后又被否「不好看，还是黑白把」，最终黑白/中性。 |
| 页脚保留主题胶囊只调浅色 | 用户明确「不要加背景色和边框，就一句话，字体颜色灰色」；直接单源纯文本并删除主题覆盖。 |

## 风险与回滚

- 风险：新增脚本需同步 16 个 HTML；已通过共享组件与文档/断言约束。
- 风险：V4 去黄涉及多文件多主题作用域，可能遗留旧黄规则；已 grep 扫描 V4 模板与共享文件，保留非 V4 主题规则。
- 回滚：还原本次涉及的 `site-header.*`、`site-settings.*`、`site-footer.css`、`nav.js`、`theme-chrome.*`、`themes.css`、`page-rail.css`、`site-forecast.css`、`etf-peers.css`、`v4-tqqq.html`、`site-config.js`、`verify-ui.js` 及 16 个 HTML/文档。
