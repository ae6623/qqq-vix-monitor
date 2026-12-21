# 提案：五主题页同步预判 V1 折叠 → V2 展开引导动效

- 日期：2026-12-21
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-21-主题页预判引导动效统一.md`

## 为什么做

旧页 `/etf` 已具备 V1 缓慢折叠 → V2 缓慢展开 → 滚动定位的打开引导动效与 V1/V2 编号折叠节点，但五风格主题页走 `renderTheme()` 未传 `nodes`，只渲染扁平 V1/V2 面板，同一套预判模块在不同主题下动效不一致。用户要求动效统一同步到所有主题。

## 设计决策

1. **在共享 `public/site-forecast.js` 内解决，不改五份主题 HTML/JS**：`renderTheme()` 为每次渲染补充 `nodes: themeNodeConfig()`，复用旧页相同的 `renderPanel` 节点分支、`playIntro`、`playNodeIntro`、`EtfNode.animateFold`、`scrollToPanel` 和 reduced-motion 逻辑，避免复制动画代码。
2. **编号从外层节点动态推导**：主题页 `#etfForecastModule` 是 `site-module-fold.js` 的首个顶层节点 ①，内部预判节点用 `EtfNode.formatIdx('1'|'2', prefix)` 生成 `①-1` / `①-2`，不把 `①` 写死；保留任意层级前缀能力。
3. **等待顶层包装就绪**：若缓存命中导致 `renderTheme` 在 `site-module-fold.js` 执行前同步重入且节点尚在 `loading` 状态，则延迟到 `DOMContentLoaded` 统一重绘一次，保证编号与旧页/主题页结构一致。
4. **保留旧页既有路径**：旧页继续由 `etf.js` 显式传 `nodes`，不改变旧页结构；共享 `render` 增加无 V2 时的 V1 默认展开兜底。

## 放弃的方案

- **在五个主题页分别写引导定时器/复制 `etf.js` 节点调用**：五份重复实现，违反单一来源，后续动效调整还会再次漏主题；放弃。
- **把主题页 `#etfForecastModule` 从顶层折叠中跳过，改造成与旧页相同的顶层 V1/V2 节点**：需改 `SITE_CONFIG.PACKS[].fold` 与每个主题主体结构，且会改变主题页既有 ①/② 编号与已验证布局；当前嵌套 ①-1/①-2 层级更符合共享编号节点规则；放弃。
- **只在 `mountTheme` 里延迟所有主题脚本加载**：影响全站主题页首屏注入时机，改动面过大；仅对尚未就绪的首次渲染延迟；放弃。
- **用固定字符串 `'①-1'` / `'①-2'` 硬编码**：失去层级扩展性，未来首模块顺序调整会错号；放弃。

## 风险与回滚

- 风险：首次渲染延迟到 `DOMContentLoaded`（仅缓存命中抢在包装前时）→ 只延后毫秒级，仍早于用户交互，且 `site-ready` 就绪门保证无未样式化闪动。
- 风险：主题页外层 ① 展开高度随内部 V2 展开变化，滚动目标用 `scrollToPanel(p2)` 计算实时 `rect` + sticky 顶栏高度，不受上方折叠影响。
- 回滚：`site-forecast.js` 移除 `themeNodeConfig()` 与 `renderTheme` 的 `nodes` 传参，回退到扁平 V1/V2 渲染；`etf-peers.css` 去掉 `.sfc-module` 扩展选择器；撤回 specs/docs。
