# Tasks

## 共享顶部组件
- [x] 抽取 `public/site-header.css`（旧页顶部样式迁出，16 页加载）
- [x] `nav.js` 给 `header.topbar` / `.ticker` 加 `.site-header` 类，清理 `?theme=`
- [x] `theme-chrome.js` 渲染旧页同构顶部 DOM（`header.topbar.site-header` + `.ticker.site-header`），设置 `data-theme`
- [x] `theme-chrome.css` 删除重复顶部样式，修复交付包旧 header 隐藏选择器
- [x] `/etf` Tab href 按当前主题映射到 `PACK_THEME_PATHS`（`nav.js` + `theme-chrome.js`）

## 视觉修复
- [x] M5+ `.hero/.grid-2/.charts-grid` 改 `repeat(2, minmax(0, 1fr))`
- [x] V1 卡片黑/灰分隔线、内部结构边框加深（`themes.css` + V1 主题页/预判/对比 token）
- [x] 置顶条主题页 `--tc-pin-*` 配色 + 浅色主题可读覆盖 + `.pin-pct` 绿涨红跌
- [x] V1 `v1-editorial.html` 杀溢价默认 `killAllMode = true`（三只并排）

## 验证与文档
- [x] 五主题 `/etf?theme=x` vs `/etf/x` 顶部 11 项属性 0 diff（diffs=0 × 5）
- [x] 置顶条 10 页对比度合成审计全部 ≥ 4.5
- [x] V1 杀溢价桌面 3 列等宽 / 手机单列 / 单只切换回归
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 新增 REQ 与 openspec change（含放弃方案）
- [x] 更新 components / visual-design / testing / etf-themed 规范
- [x] 追加 `README.md` 与 `AGENTS.md` 更新说明行
