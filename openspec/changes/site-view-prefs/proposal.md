# OpenSpec Proposal: `site-view-prefs`

- 状态：已实现
- 日期：2026-12-27
- 关联需求：`docs/REQ-2026-12-27-全站Aa视图偏好面板.md`

## 背景与问题

1. 用户要求右上角新增 Aa 面板，可调页面缩放（小 70% / 中 80% / 大 100%，默认 80%）、字体大小与模块间隔，并全站统一生效。
2. 全站 18 页共享同一顶栏 `SiteHeader`，但此前没有任何视图偏好组件；`public/site-header.js` 的操作栏按钮、固定浮层（设置/提示/策略说明/AI 抽屉）与主题/交付包间距各自为政，需要单一来源实现。

## 方案

1. 新增共享组件 `public/site-view-prefs.js` + `public/site-view-prefs.css`（`window.SiteViewPrefs`）：
   - 根节点 `html.site-view-prefs { zoom: var(--site-page-scale, 0.8) }`，JS 维护 `--site-page-scale/-inv/--site-font-scale/--site-gap-scale` 与 `dataset.vpPage/vpFont/vpGap`；
   - `localStorage['__site_view_prefs_v1']` 持久化 `{ page, font, gap }`，支持恢复默认；
   - 固定浮层 `.cfg-modal/.sn-modal/.sg-modal/.ai-drawer/.view-prefs-modal` 应用反比 zoom 保持物理尺寸；
   - 字体缩放通过 CSSOM 遍历与 `MutationObserver` 将 px 字号改写为 `calc(Npx * var(--site-font-scale, 1))`，覆盖动态内容与 SVG；
   - 模块间隔通过各主题/交付包基线 `--site-gap-base` / `--site-panel-pad` × `--site-gap-scale` 统一驱动页面容器、网格与相似 K 线双栏（含移动端断点）。
2. `public/site-header.js` 在 `showSettings` 的 AI 哨兵按钮之后增加 Aa 按钮 `[data-view-prefs-open]`，全部 18 页自动获得入口。
3. `server/html-shell.js` 四处壳层清单在 `site-notice.{css,js}` 之后加入 `site-view-prefs.{css,js}`；`lib/component-library.js` 登记新组件并更新加载顺序与计数（39 组件）；同步 `scripts/test-component-library.js`、`openspec/specs/components/spec.md`、`openspec/specs/visual-design/spec.md`。

## 放弃的方案

1. **只对 `body` 做 `zoom`**：固定定位浮层以视口为参照，缩放后会错位或缩小；改为根 `html` 缩放并对固定浮层做反比 zoom，页面布局宽度随缩放自然扩展且 `documentElement.scrollWidth === clientWidth`。
2. **用 `-webkit-text-size-adjust` 或改 `html` 根字号**：前者只影响移动端文本膨胀，桌面无效；后者无法改变全站大量 `font-size: Npx` 硬编码与 SVG 属性；采用 CSSOM + MutationObserver 统一改写为 `calc(... * var())`，不修改各页面/主题样式。
3. **逐页/逐主题写缩放补丁或复制间距常量**：违反架构铁律单一来源；统一收敛到共享组件 CSS 变量与 `data-pack/data-theme` 基线，新增页面/主题只加基线变量。
4. **在设置面板（`#cfgModal`）里加一个页签**：该面板由服务端配置驱动且是居中大弹窗，与用户要求的「右上角 Aa 面板」不符，也增加打开成本；独立轻量浮层更直接。
5. **把偏好保存到服务端 SQLite/配置**：属于本机显示偏好、非业务配置，写服务端会污染配置/备份且跨设备语义不明确；仅存 `localStorage`，与主题偏好一致。
6. **固定浮层不做反比还原**：设置面板在默认 80% 缩放下会缩小到 1104px、AI 抽屉变窄，用户刚调宽的设置面板等于失效；采用 `--site-page-scale-inv` 反向缩放，实测 1440 下仍为 1380×876。

## 风险与回滚

- 风险：`zoom` 为 Chromium/WebKit 支持的非标准属性，Firefox 现代版本已支持；旧浏览器不支持时只是不缩放，不影响页面可用。
- 风险：CSSOM 改写跨域样式表会抛异常，已 `try/catch` 跳过；动态嵌入的第三方样式可能不被缩放。
- 风险：间隔缩放只覆盖主要容器/网格与相似 K 线，其余局部固定间距不随 `gap` 变化，属预期范围。
- 回滚：删除 `public/site-view-prefs.{js,css}` 与壳层/顶栏/注册表引用即可完整回退，无数据与接口变更。
