# 提案：五风格主题页公共壳层、统一主题入口、失效链接修复与实时预判模块

- 状态：已实现
- change-id：`unified-themed-chrome`
- 需求文档：`docs/REQ-2026-12-17-全站统一顶部导航与五风格预判模块.md`
- 涉及文件：`public/etf-themed/theme-chrome.css`（新增）、`public/etf-themed/theme-chrome.js`（新增）、`public/etf-themed/etf-forecast.css`（新增）、`public/etf-themed/etf-forecast.js`（新增）、`public/etf-themed/v1-editorial.html` … `v5-cyberhud.html`、`public/etf-themed/common-modules.js`、`public/themes.css`、`openspec/specs/etf-themed/spec.md`、`README.md`、`AGENTS.md`

## 为什么做

用户使用五风格主题页后反馈 6 个问题：主题入口不在右上角且各页孤立、切换后没有全站 Tab 入口、浅色主题深浅颜色错乱、模块链接 404、顶/底/主题切换没有公共化、旧页完整预判模块（矩阵 + 09:00–15:00 历史折线图 + 每日复盘）在主题页缺失。根因是交付包 5 个 HTML 各自带独立头部/底部浮条，且本站只桥接了行情字段，没有公共壳层与实时预判模块。

## 设计决策

- **公共壳层由外部脚本注入而非重写交付包 HTML**：新增 `theme-chrome.js` 在 5 个主题页注入同一套 `header.tc-topbar`（品牌 + 全站 11 Tab + 刷新 + 右上角主题下拉 + 页内锚点子导航）与 `footer.tc-footer`；`theme-chrome.css` 用 `html[data-pack="v1".."v5"]` 的 `--tc-*` 变量让顶/底栏适配五种主题。
- **交付包重复头/侧栏/底部浮条改为隐藏**：`.style-dock`、`.site-footer` 与各页自带顶栏/侧栏/底部导航通过 `theme-chrome.css` `display: none !important` 隐藏；对应交互（刷新、锚点）由公共顶栏与 `tc-subnav` 承接，交付包脚本引用的 DOM 节点仍保留，避免改交付包共享脚本的渲染逻辑。
- **主题状态仍以 `localStorage['__dashboard_theme']` 唯一存储**：主题页 `select` 变更写 localStorage 并跳 `/etf/<theme>` / `/etf?theme=default`；旧页 `nav.js` 已按同一键应用主题并支持 `/etf` 自动跳转，因此从主题页点任意全站 Tab 后主题自动跟随，不再需要「回首页→切 Tab→切主题→回来」。
- **预判模块独立成 `etf-forecast.js/.css`**：从 `/api/etf` 读取 `forecast` / `review` / `etfs`，在 5 个主题页统一渲染旧页同款模块（矩阵 + 09:00–15:00 手写 SVG 折线图 + 每日复盘条），按 `data-pack` 套主题配色；60s 轮询 + 公共刷新联动。不改 `lib/etf-pack-feed.js` 与 `live-adapter.js` 的既有数据桥口径。
- **失效链接修复在 `common-modules.js` 内按场景分支**：HTTP 环境指向本站路由，`file:` 环境保留交付包相对 HTML；修复 `/charts/public/index.html#*` 为 `/m5`、`/`、`/leading`、`/etf?theme=default`。
- **浅色主题对比度统一补在 `themes.css`**：不改各页专属 CSS 文件，只在 `html[data-theme="editorial|briefing|tqqq"]` 下覆盖硬编码暗底/浅字；深色主题（default / terminal / cyberhud）保持原样。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只给主题页加一个浮动切换条，保留交付包各页原顶栏 | 用户明确要求「整个顶部栏都公共出来」，且双顶栏 / 底部浮条仍会造成入口分散与主题色不统一 |
| 把 5 套交付包 HTML 手工改造成统一模板/组件 | 每页 900–1500 行内联 CSS/JS，重写成本高且后续交付包更新无法同步；外部注入 CSS/JS 可最小侵入 |
| 直接修改 `live-adapter.js` 让交付包自带预判区展示完整预测 | 交付包预判区只有简表，没有小时历史折线图与复盘校验结构；改共享脚本影响 5 页且难以复现旧页图表交互，独立模块更可控 |
| 修改 `lib/etf-pack-feed.js` 把 forecast 注入原始 JSON 代替独立模块 | 同样只能填充交付包简表，仍需大量改动适配器，且旧页完整图表/复盘逻辑仍需重写 |
| 用 iframe 把旧页 `etf.html` 嵌进主题页来保留预判模块 | 视觉无法融入五风格主题，高度、滚动、主题同步问题多 |
| 把旧页 `etf.js` 整段直接搬进主题页 | 依赖旧页 `UIKit`、`#etfFcStrip` 等 DOM/主题样式，和交付包类名冲突；改为抽出无依赖的独立模块并加 `efc-` 前缀样式 |
| 统一改造 `themes.css` 深色主题也重置所有页面硬编码颜色 | 范围过大且可能改变默认暗色/终端/赛博视觉既定外观；本次只修浅色主题的深浅错乱 |
| 删除 `common-modules.js` 的「全部模块」下拉 | 隐藏顶栏后用户已无入口，但保留并修好链接可避免其他地方/未来复用时再 404 |

## 风险

- 隐藏交付包头部后，部分依赖原按钮位置的功能（V5 设置/数据源选择、V2 QQQ 叠加、V4 底部导航）不再直接可见；刷新与锚点导航由公共顶栏承接，交付包内部 DOM 与脚本仍保留，后续需要可再在公共栏挂按钮。
- 公共顶栏 sticky 高度随视口变化，JS 用 `ResizeObserver` 回写 `--tc-h` 并设置 `scroll-padding-top`，避免锚点被遮挡；不支持 ResizeObserver 的旧环境退化为固定高度。
- `etf-forecast.js` 轮询 `/api/etf` 每次响应体较大（约数百 KB），限 60s 且仅页面可见时请求，避免无谓带宽。
- 浅色主题按审计结果补充覆盖选择器，若后续新增硬编码暗色样式需在 `themes.css` 同步。

## 回滚

删除 `public/etf-themed/theme-chrome.{js,css}`、`public/etf-themed/etf-forecast.{js,css}`，移除 5 个主题页尾部新增的两对 link/script 标签，恢复 `common-modules.js` 原链接与 `themes.css` 浅色补充段落，即可回到「交付包原头部 + 底部切换条」的上一版主题页状态。
