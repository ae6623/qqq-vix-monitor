# 提案：Tab 首次打开首模块默认展开与收起后自动展开下个兄弟

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-Tab首次打开首模块默认展开与收起顺延.md`

## 为什么做

非 ETF 旧页 Tab 首次打开时所有模块仍全部收起，缺少首屏内容入口；同时关闭一个模块后下个兄弟不会自动展开，无法衔接“展开上一个 → 自动打开下一个”的连续浏览链路。用户要求区分两类互斥行为：Tab 首次打开首模块默认展开并顺延到第二个；非首次打开沿用展开下个兄弟/父首个子模块规则，并支持收起后自动展开下个兄弟。

## 设计决策

1. **首次打开在 `site-module-fold.js` 处理**：包装顶层 section 时把首个节点设为 `open=true`，DOMContentLoaded 后延时 80ms 调用共享 `EtfNode.expandRelated(first)` 自动展开第二个模块，使页面脚本的 `site:foldopen` / `site:moduleexpand` 重绘监听已就绪。
2. **收起顺延收口到 `etf-node.js`**：新增 `autoExpandNext(det)` 取同层下个兄弟并以 `userInitiated=false` 自动展开；用户点击收起动画结束后触发，`prefers-reduced-motion` / 无 WAAPI 时同步触发；不级联、不额外展开子节点。
3. **保持互斥**：首次打开仅通过 `expandRelated(first)` 自动展开第二个（等价于一次展开联动）；之后的用户展开仍走 `autoExpandRelated`（下个兄弟 + 父模块首个子模块），用户收起走 `autoExpandNext`。`/etf` 保留 V1→V2 引导终态，不套用旧页首模块默认展开。
4. **复用导出**：`EtfNode` 增加 `expandRelated` 导出，避免 `site-module-fold.js` 另写一套兄弟查找逻辑。

## 放弃的方案

- **把首模块默认展开写进每个页面 HTML**：10 个页面重复且新增页面易漏；放弃，统一由共享增强脚本处理。
- **首次打开时递归自动展开后续所有模块**：会把整页直接展开，违背只衔接下一个模块的意图；放弃，自动目标仍不级联。
- **收起时同时展开子节点/再触发父级联动**：会在关闭父模块时反向展开其子节点造成冲突；放弃，仅同层下个兄弟。
- **在 `site-module-fold.js` 本地实现收起顺延**：只覆盖 10 个旧页，`/etf` 与主题页的 `.etp-fold` 节点无法复用；放弃，统一放 `etf-node.js`。

## 风险与回滚

- 风险：首次打开自动展开第二个节点触发图表重绘，若页面数据未就绪 → 各页 `site:moduleexpand` 监听已有就绪判空，10 个 Tab 实测 0 错误。
- 风险：关闭节点后自动展开兄弟可能与动画重入 → 沿用 `_foldAnimRunning` 防重入，自动目标不级联。
- 回滚：移除 `site-module-fold.js` 首节点默认展开与 `expandRelated` 调用、`etf-node.js` 的 `autoExpandNext` 及导出、文档改动。
