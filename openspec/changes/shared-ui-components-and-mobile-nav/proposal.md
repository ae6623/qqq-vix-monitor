# Proposal: 公共组件重构与移动端导航优化（`shared-ui-components-and-mobile-nav`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

随着网站扩展至 7 个 Tab，一方面移动端顶部导航与行情条挤在同一行导致最右侧 Tab（「大宗」「美联储」）难以看到和点击；另一方面判定卡、表格与可滑动 SVG 图表在多个页面中存在大量复制粘贴代码，维护成本高且容易出现样式不一致。

## 设计决策

1. **零构建工具、原生 JS/CSS 公共层**：新增 `public/components.css` 与 `public/ui-kit.js`（挂载全局 `window.UIKit`），严格遵循 `AGENTS.md` 零 npm / 零打包器原则。
2. **移动端 `.ticker` 两行化 + 激活 Tab 自动居中**：在 `≤ 768px` 下将导航栏独立占满第一行、行情条占第二行，并通过 `nav.js` 自动将 `.active` Tab 滚动到视野中央，彻底解决最右侧 Tab 不可见问题。
3. **图表与判定卡完全收口到 `UIKit`**：`leading.js`、`commodities.js`、`fed.js`、`cta.js`、`vol.js` 复用统一的判定卡与可滑动 SVG 图表组件，大幅精简页面代码量并确保交互与配色 100% 一致。

## 放弃的方案

- **放弃方案 A：移动端将 7 个 Tab 折叠成汉堡抽屉菜单**
  - 理由：看板属于高频切换多维视角的工具，抽屉菜单会增加每次切换的点击次数；独立整行横向滚动 + 激活态自动居中 + 边缘渐隐提示兼顾一屏直达与零溢出。
- **放弃方案 B：引入 Web Components / ES Modules 构建**
  - 理由：项目刻意保持原生脚本直出，全局 `window.UIKit` 与现有 `nav.js` 加载模式最一致、兼容性最好。

## 风险与回滚

- **风险**：重构 `leading.js` / `commodities.js` / `fed.js` / `cta.js` / `vol.js` 时可能遗漏个别页面特有字段格式化（如百分比 vs bp vs 千人 `K`）。
  - 缓解：`UIKit.renderDetailChart()` 支持传入 `digits`、`unit`、`showMa120` 等配置项，并在真实浏览器逐页验收。
- **回滚**：按 git commit 回退即可，不涉及服务端数据结构与数据库变更。
