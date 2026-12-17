# Tasks

## 组件与布局
- [x] `theme-chrome.js` 读取 `SITE_CONFIG.TABS` 的 `/etf` 标题/副标题/说明
- [x] `#tcTopbar` 改为 `.tc-inner` + 全宽 `.tc-navrow` + `.tc-pagebar`，导航独立第二行
- [x] 五主题顶部品牌/导航样式按 `html[data-pack]` 对齐旧页 `themes.css`
- [x] 品牌 logo/标题/副标题/圆点/导航带按 V1–V5 主题差异化

## 全站横向溢出
- [x] 删除 `nav.js` 的 `scrollIntoView` 与 `components.css` 的 `can-scroll` 遮罩
- [x] 移动端 `.top-actions` 压缩（flex-shrink、隐藏 QQQ 文本、liveText 截断、主题选择框限宽）
- [x] `.pulse`/`.hero`/`.grid-2`/`.charts-grid` 改 `minmax(0,1fr)`，`.card`/brand 子项 `min-width:0`
- [x] `.fng-hero` 装饰圆裁剪（`vol.css` + `themes.css` V4 高优先级 `overflow:hidden`）
- [x] `leading.css` `.mag7-summary-chip` 限宽省略

## 验证与文档
- [x] 6 主题 × 全路由 × 6 宽度横向溢出扫描 0 问题
- [x] 五主题页桌面/手机截图核对品牌行与导航行
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 更新 `docs/REQ-2026-12-18-主题页导航独立行与顶部样式统一.md`
- [x] 更新 `openspec/specs/components|visual-design|testing/spec.md`
- [x] 追加 `README.md` 与 `AGENTS.md` 更新说明行
