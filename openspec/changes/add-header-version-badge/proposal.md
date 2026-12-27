# proposal：右上角运行时版本号徽标

- 日期：2026-12-27
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-27-右上角版本号显示.md`

## 为什么做

线上多次出现平台重启用旧版常驻进程覆盖热更新版本的情况，而页面没有任何运行时版本提示；用户无法快速判断当前线上运行的是最新热更版本还是 legacy 旧版。需要把运行时版本（含 commit / legacy 状态）放到右上角共享顶栏，全站所有页面统一可见。

## 设计决策

1. **单一来源**：版本徽标由共享 `SiteHeader.topbarHtml()` 生成，`public/site-header.js` 统一拉取 `/api/version` 并更新所有 `[data-site-version]`，`nav.js` / `theme-chrome.js` / 各页面不新增第二套实现。
2. **数据来源**：优先 `/api/version` 的 `version + commit + releaseId + builtAt + legacy`；接口失败时保留 `SITE_CONFIG.APP_VERSION` 的静态短版本号，页面不空白。
3. **位置与响应式**：放在 `.top-actions` 最右侧（右上角）；桌面显示 `vX.Y.Z · commit`，移动端隐藏 commit 仅保留版本号（legacy 仍显示「旧版」）。
4. **主题与 Token**：徽标样式加入 `site-header.css` 既有五主题控件分组，复用主题变量与现有配色，不新增 Hex / `!important` / 卡片特判。
5. **旧版警示**：`legacy:true` 时徽标加 `.is-legacy` 语义色边框并显示「旧版」，标题栏写明未使用热更新版本目录。

## 放弃的方案

- **方案 A：只在页脚 `#appVer` 显示 commit**
  - 放弃理由：页脚在页面最底部，无法一眼确认线上版本；用户明确要求放到右上角。
- **方案 B：仅在页面加载时输出静态 `SITE_CONFIG.APP_VERSION`**
  - 放弃理由：静态版本号无法反映线上实际运行的 release/commit，也无法识别 `legacy:true` 旧进程，失去本次排障意义。
- **方案 C：每页脚本自行请求 `/api/version` 并写 DOM**
  - 放弃理由：重复请求与渲染逻辑，新增页面还需复制，违反单一来源与组件化约束。
- **方案 D：把版本塞进设置面板或 AI 抽屉**
  - 放弃理由：需要点击展开才能看到，不能作为线上版本一眼识别标识。
- **方案 E：桌面/手机都显示完整 releaseId / builtAt**
  - 放弃理由：文案过长会挤压移动端顶栏造成溢出，完整信息通过 `title` 提供即可。

## 风险与回滚

- 风险：顶栏新增一个控件，移动端 390px 可能拥挤；通过移动端仅显示短版本号并实测 `scrollWidth === clientWidth` 验证。
- 回滚：仅涉及共享顶栏 JS/CSS 与文档，可整体 revert 对应 commit，无数据与接口改动。

## 验收要点

- 桌面 1440×900 与手机 390×844：旧页与五主题页显示版本徽标，文本与线上 `/api/version` 一致，0 console/pageerror/失败请求，无横向溢出。
- `legacy:true` 场景可显示「旧版」；接口失败时保留静态短版本号。
- 桌面/手机 `.top-actions` 高度、对齐与原有控件不回归。
- `node scripts/lint-arch.js` 通过，无硬编码 Hex / `!important` 增量。
