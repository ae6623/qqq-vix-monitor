# Proposal: 全站组件提取与组件化重构

- **Change ID**：`sitewide-componentization-refactor`
- **日期**：2026-12-26
- **状态**：已实现
- **关联 REQ**：[REQ-2026-12-26-全站组件提取与组件化重构.md](../../../docs/REQ-2026-12-26-全站组件提取与组件化重构.md)

## 一、为什么做

在完成 P0–P3 架构基础设施升级后，业务前端脚本中仍遗留大量历史重复实现（25 份 `esc()`、多处手写 `mountTimeBrush`↔`ChartZoom` 胶水、散落的状态/胶囊/提示 UI 模板），且组件库注册表尚未登记最新抽取的核心共享组件。需要做一次系统性的全站组件提取与去重收敛。

## 二、设计决策

1. **单一来源收敛 `esc()`**：`public/core/dom-utils.js` 保持全站唯一 `esc()` 实现（补全 `'` → `&#39;`），其余 24 个文件统一走 `window.AppDom.esc`（保留安全兜底引用但不重复定义函数），并把 `lint-arch.js` 门禁压至 `maxEscDefs = 1`。
2. **新增 `public/core/ui-primitives.{js}` + `public/styles/ui-primitives.css`**：沉淀高频通用 UI 原语（`stateBox` / `pillGroup` / `kpiStrip` / `termTip`），全部基于 `tokens.css` 语义 Token，零硬编码 Hex、零 `!important`，通过 `server/html-shell.js` 自动注入全部旧页与五主题页。
3. **时间框胶水统一归口 `ChartTimeBrush`**：将 `chandong-signal.js` 与 `etf-midterm.js` 迁移到 `window.ChartTimeBrush.sync(...)`，删除重复状态管理与区间换算代码。
4. **同步全站组件库注册表 `lib/component-library.js`**：将 `svg-chart-kit`、`chart-time-brush`、`ui-primitives`、`page-modules` 全部入库，确保 `/api` 组件库文档与代码 100% 一致。

## 三、放弃的方案与理由

- **放弃引入 Web Components（Shadow DOM）全面重写 15 个页面**：Shadow DOM 会隔断全站 `themes.css` 与五套主题页的 CSS 变量/层叠体系，改造成本高且破坏现有 DOM 契约；采用轻量无依赖纯函数模板 + 语义 CSS Token 组件，100% 兼容 6 套主题。

## 四、风险与回滚

- 全量替换 `esc()` 时需保证在 Node 离线单测环境（无 `window.AppDom`）下各支持 CommonJS 导出的脚本（如 `qqq-top3-strategy.js`、`ui-kit.js`）仍可正常转义；采用 `const esc = (...args) => (window.AppDom ? window.AppDom.esc(...args) : ...)` 写法或在模块内引用 `global.AppDom.esc` 安全调用，确保单测与浏览器 100% 兼容。
- 按里程碑独立 commit，支持单步 `git revert`。
