# tasks：盘中图防重叠 + 顶部控件统一 + 共享页脚组件

## 1. 盘中预测图标签防重叠
- [x] `public/etf-themed/common-modules.js`：0% 线距两端标签至少 86px，动态扩展 minP/maxP
- [x] 5 主题 1440/390 实测标签无重叠、无溢出

## 2. 顶部右上角统一
- [x] `public/site-header.css`：`.site-header .top-actions` flex；`.refresh-btn` 34px/auto/nowrap；`.theme-select-wrap` 34px/nowrap；移动端 32px
- [x] 16 页 1440/390 实测高度/中心对齐 0 diff、无溢出

## 3. 共享页脚组件与文案
- [x] 新增 `public/site-footer.js` + `public/site-footer.css`（唯一页脚实现，移动端版本胶囊自动换行）
- [x] `public/site-config.js`：`APP_VERSION` 改为含「不构成任何投资建议，投资要谨慎再谨慎！」
- [x] `nav.js` / `theme-chrome.js` 改调 `SiteFooter.mount`；删除 `components.css` 与 `theme-chrome.css` 旧页脚样式
- [x] 16 页 HTML 引入 `/site-footer.css` 与 `/site-footer.js`
- [x] 16 页 1440/390、主题页 320、旧页 5 主题配色实测通过

## 4. 规范与验收
- [x] `AGENTS.md` + `development/components/visual-design/etf-themed/testing` specs 更新（架构铁律、页脚组件、顶部控件、图表标签）
- [x] `README.md` 与 `AGENTS.md` 顶部更新说明追加
- [x] `node scripts/verify-ui.js` 32/32 通过
