# 提案：纳指 ETF 模块 2 展开后自动激活模块 3

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-纳指ETF模块2展开顺延模块3.md`

## 为什么做

纳指 ETF 旧页打开引导后只激活 ② 夜盘双擎 V2，③ 未来一周没有一起展开，未延续“模块展开后自动激活下个兄弟模块、每次激活两个节点”的浏览链路。需要让 V2 展开后自动联动 ③，并修正跨展示容器的顶层节点层级识别。

## 设计决策

1. **顶层节点统一视为 `main` 车道**：`foldLane(det)` 判断是否存在祖先折叠节点（`det.parentElement.closest('details.etp-fold')`）；顶层节点返回 `det.closest('main') || document.body || document.documentElement`，嵌套子节点保持原最近多折叠容器逻辑。这样 ①/② 即使包在 `#etfForecastMain` 面板中，② 的下个兄弟仍按文档顺序找到 ③，④ 也能找到 ⑤。
2. **引导展开复用 `userInitiated=true`**：`site-forecast.js` 的 `playNodeIntro` 在 V2 展开动画结束时通过 `EtfNode.animateFold` 第 5 参数触发 `autoExpandRelated(d2)`，自动展开 ③ 且不级联展开 ③-1。
3. **reduced-motion 同步联动**：降级分支设置 `d2.open = true` 后调用导出方法 `EtfNode.expandRelated(d2)`，保证无动画场景终态同样激活 ②、③。

## 放弃的方案

- **仅在 `site-forecast.js` 里写死 `document.getElementById('etfWeekCard').open = true`**：绕过统一折叠组件与 `toggle` / `site:foldopen` 重绘事件，且不通用于后续节点；放弃。
- **通过 `#etfForecastMain` 特判向上找下一个外层元素**：页面结构特判且无法覆盖 ④→⑤；放弃，改为顶层节点统一使用 `main` 文档顺序。
- **让自动展开继续级联展开 ③-1 等子节点**：会把整页节点全部激活，违背自动目标不级联的既有规则；放弃。

## 风险与回滚

- 风险：`foldLane` 顶层规则变化会影响其他页面的顶层兄弟判定 → 10 个旧 Tab 顶层节点原本就在 `main` 下，行为不变；五风格主题页冒烟 0 错误。
- 风险：引导终态自动展开 ③ 会触发其 `toggle` / `site:foldopen` 重绘 → 实测 0 console error / 0 pageerror，桌面/手机无横向溢出。
- 回滚：`etf-node.js` 恢复 `foldLane` 旧逻辑，`site-forecast.js` 去掉 `userInitiated=true` 与 reduced 分支 `expandRelated` 调用。
