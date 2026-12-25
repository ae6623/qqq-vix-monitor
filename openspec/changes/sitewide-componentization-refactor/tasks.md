# Tasks: 全站组件提取与组件化重构

> **续做交接提示词（若中断可交由下一位 Agent 直接续做）**
> ```markdown
> 请继续完成 `openspec/changes/sitewide-componentization-refactor/tasks.md` 中所有未勾选 `- [ ]` 项：
> 1. 先 `git pull --rebase` 并阅读 `proposal.md` 与 `tasks.md`；
> 2. 严格遵守 `AGENTS.md`（零 npm 依赖、零构建器、禁止开启子 Agent、改动通过 `node scripts/lint-arch.js` 与全量单测）；
> 3. 完成后回填 REQ 验收数据、更新 `proposal.md` 为「已实现」、同步 `README.md`/`AGENTS.md` 2026-12-26 精简摘要并 commit + push。
> ```

- [x] **C1** 完善 `public/core/dom-utils.js`（`esc` 补全单引号 `&#39;` 转义并导出 CommonJS 兼容）与收敛全站 24 个前端文件重复 `esc()` 实现，将 `scripts/lint-arch.js` 门禁 `maxEscDefs` 从 `25` 永久收紧至 `1`
- [x] **C2** 抽取全站通用 UI 复合原语组件 `public/core/ui-primitives.js`（`stateBox` / `pillGroup` / `kpiStrip` / `termTip`）与纯语义样式 `public/styles/ui-primitives.css`，接入 `server/html-shell.js`（旧页与五主题页统一注入），并编写离线单测 `scripts/test-ui-primitives.js`
- [x] **C3** 将 `public/chandong-signal.js` 与 `public/etf-midterm.js` 的底部时间框胶水代码收敛至共享组件 `window.ChartTimeBrush.sync(...)`
- [x] **C4** 更新全站组件库单一注册表 `lib/component-library.js`，登记 `svg-chart-kit`、`chart-time-brush`、`ui-primitives`、`page-modules`（共 32 个共享组件），跑通 `scripts/test-component-library.js`
- [x] **C5** 运行全量离线单测、合并包语法检查与 `node scripts/lint-arch.js`，回填 REQ 验收数据、更新 OpenSpec 与 `README.md`/`AGENTS.md` 并 commit + push
