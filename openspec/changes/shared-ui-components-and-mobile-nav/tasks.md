# Tasks: 公共组件重构与移动端导航优化（`shared-ui-components-and-mobile-nav`）

## 阶段一：公共组件与移动端导航
- [x] 新建 `public/components.css`：抽离统一判定卡、标签、图表容器及移动端两行导航/滚动提示样式
- [x] 新建 `public/ui-kit.js`：抽离格式化工具、`renderVerdictCard`、`renderDetailChart`、`renderCompareChart`（全量支持鼠标悬停 + 手机触摸滑动）
- [x] 增强 `public/nav.js`：移动端自动将 `.top-nav a.active` 居中滚动到可视区，并维护左右渐隐状态

## 阶段二：七页接入与去重重构
- [x] 全部 7 个 HTML 页面引入 `/components.css` 与 `/ui-kit.js`
- [x] 重构 `public/leading.js`、`public/commodities.js`、`public/fed.js`、`public/cta.js`、`public/vol.js` 复用 `UIKit` 并清理各页 CSS 中的重复判定卡样式

## 阶段三：测试与验收
- [x] 语法检查所有修改的 JS 文件，启动本地 `node server.js`
- [x] 真实浏览器验收桌面（1440×900）与手机（390×844）下的关键页面（`/leading`、`/`、`/cta`、`/commodities`、`/fed`），重点确认手机端最右侧「大宗」「美联储」Tab 自动可见且无横向溢出、K 线滑动正常、0 console error
- [x] 更新 `openspec/specs/ui-layout/spec.md`、REQ 文档与 tasks，语义化提交并 push
