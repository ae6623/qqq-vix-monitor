# 提案：父节点展开时首个子节点默认展开

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-父节点展开默认首个子节点展开.md`

## 为什么做

“关闭 ① → 打开 ② → 自动激活 ③”链路中，③ 属于被自动激活的父模块，但其首个子模块 ③-1 没有被一起展开。用户要求所有父节点展开时第一个子节点默认展开（用户点击展开、自动激活、默认展开均适用），且不级联展开同级其它子模块。

## 设计决策

1. **在共享 `autoOpenFold` 补齐首子激活**：目标模块自动展开动画结束后调用 `autoOpenFirstChild(target)`，存在首个子节点则 `autoOpenFold(child)` 沿首子链展开；不调用 `autoExpandRelated` 因而不会级联展开同层兄弟。
2. **动态子节点用观察器接力**：ETF ③ 内容由 `etf-peers.js` 异步渲染，reduced-motion 下 ③ 打开时 ③-1 可能尚未插入；对目标 `.etp-fold-body` 挂 `MutationObserver`，首个子节点出现即自动展开并断开；目标被用户收起时在 `animateFold` 入口断开观察器。
3. **统一时序**：普通动画下父模块动画 finish 后再展开首子，避免父高度测量与子高度动画冲突；reduced-motion / 无 WAAPI 同步沿首子链落终态。
4. **覆盖所有父节点入口**：用户点击展开 `autoExpandRelated` 已展开父首子；自动激活走 `autoOpenFirstChild`；Tab 首次打开 `expandRelated(first)` 同样生效。

## 放弃的方案

- **仅修改 `site-forecast.js` 在引导后手动打开 `etpWeekOutlook`**：只修当前页面当前节点，其他父节点（如 ⑤→⑤-1）仍漏；放弃。
- **固定延时轮询等待子节点渲染**：依赖接口耗时，慢时仍漏、快时浪费；放弃，改用 `MutationObserver` 事件接力。
- **自动目标递归 `autoExpandRelated`**：会沿兄弟链把整页同级模块全部打开；放弃，只沿首子链展开。

## 风险与回滚

- 风险：观察器残留导致额外回调 → 子节点出现后立即断开，目标收起时入口断开；旧 Tab `/m5` 冒烟正常 0 错误。
- 风险：首子链过长连续动画 → 逐级动画结束后衔接，每级默认 620ms，reduced-motion 立即落终态。
- 回滚：`etf-node.js` 移除 `autoOpenFirstChild` 调用与观察器、文档改动。
