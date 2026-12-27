# proposal：顶栏精简为纯 Logo 与右上角版本徽标

- 日期：2026-12-27
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-27-顶栏精简与纯Logo.md`

## 为什么做

顶栏当前同时展示 Logo、站名标题、副标题、操作按钮组和版本徽标，信息过多且横向拥挤；用户明确要求整个头部只保留左上角 Logo，删除 Logo 旁全部介绍文字，并把版本胶囊放到最右上角。

## 设计决策

1. **单一来源**：只修改共享 `SiteHeader`（`public/site-header.js` / `public/site-header.css`），旧页（`nav.js`）与五主题页（`theme-chrome.js`）自动生效，不逐页/逐主题写特判。
2. **纯 Logo 品牌区**：`.brand` 保留 `<img class="brand-mark brand-logo">`，移除可见的 `<h1>` 与 `.brand-sub`；通过 `alt`/`title`/`aria-label` 保留可访问语义。
3. **右上角版本胶囊**：从 `.top-actions` 移出，改为独立的顶栏右上角元信息区域；桌面与 `.asof` 分层贴右上角，移动端仍显示简洁版本徽标且不挤压操作按钮，不产生横向溢出。
4. **Token 与主题**：配色继续沿用 `site-header.css` 现有五主题控件分组与语义 Token，不新增硬编码 Hex / `!important`。

## 放弃的方案

- **方案 A：仅删除 ETF 页副标题，其他页面保留**
  - 放弃理由：用户进一步明确“整个头部只保留左上角logo，那些logo旁边的介绍文字很多余，都不要”，必须全局收敛。
- **方案 B：版本徽标继续留在 `.top-actions` 最右侧**
  - 放弃理由：用户明确要求胶囊不占操作行空间、放到最右上角；保留在操作行仍会拥挤。
- **方案 C：在各页面模板分别删除文字与移动版本号**
  - 放弃理由：违反共享组件单一来源，新增页面/主题会再次回退。

## 风险与回滚

- 风险：右上角定位在桌面 `.asof` 与移动端操作行附近可能重叠或溢出；通过桌面 1440×900 / 手机 390×844 实测各页面 `scrollWidth === clientWidth`、元素矩形无重叠验证。
- 回滚：仅涉及共享顶栏 JS/CSS、组件说明与文档，可整体 revert。

## 验收要点

- 旧页 11 个与五主题页 5 个共用同一 `SiteHeader`，仅显示左上角 Logo，不再显示 Logo 旁标题/副标题。
- 版本徽标位于页面最右上角，不占用 `.top-actions`，桌面与手机均可见且对比度 ≥ 4.5、无溢出。
- 0 console error / 0 pageerror / 0 失败请求；`node scripts/lint-arch.js` 通过，无 Hex / `!important` 增量。
