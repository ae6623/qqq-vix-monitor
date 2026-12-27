# OpenSpec Proposal: `analog-fib-and-frames`

- 状态：已实现
- 日期：2026-12-27
- 关联需求：`docs/REQ-2026-12-27-相似K线斐波那契与双栏外框及设置面板优化.md`

## 背景与问题

1. 相似 K 线组件只渲染 `levels.items`（斐波那契仅 0.618），后端已算出的 `levels.fibAll` 其余档位在日 K/15m 图表和点位卡均不可见；用户要求斐波那契数值用黑色字体并显示全部档位。
2. `/etf` 与五主题页相似 K 线双栏中，`.ka-dual-pane` 为透明边框，左右两个小模块没有各自外框。
3. 设置面板只有整块 `.ka-dual-grid` 外框与 `min(1120px)` 宽，新增布局页签后仍偏挤（单独由 `settings-panel-wider` 变更处理）。

## 方案

1. 后端不改计算；前端 `public/kline-analog.js` 新增 `fibEntries()` / `fibStripHtml()`，日 K 与 15m 图表遍历全部 `fibAll` 画水平线 + 右侧黑字胶囊标签，日 K/15m 点位卡追加 `.ka-fib-strip` 全档位条。
2. `public/styles/tokens.css` 新增 `--c-fib-bg` 亮琥珀底色与 `--c-fib-ink` 黑字 token；SVG 与卡片 chip 均引用 token，跨五主题保持黑字高对比。
3. `public/kline-analog.css` 中 `.ka-dual-pane` 将原有 1px 透明边框改为 `var(--c-accent)`，保留 `.ka-dual-grid` 统一外框与原有边框占位，不改变画布宽度。
4. `scripts/test-kline-analog.js` 补充 `fibAll` 断言；同步 `openspec/specs/visual-design/spec.md` / `components/spec.md`。

## 放弃的方案

1. **直接把斐波那契标签 `fill` 改成黑色**：暗色主题下黑字直接叠在深色画布上不可读；改为亮琥珀底 + 黑色字胶囊，既满足黑字又保证对比度。
2. **把每个斐波那契档位都塞进 `levels.items` 列表**：会打乱压力/支撑/量度/失效的语义分组，且与图表水平线重复；保持 `items` 不变，另加 `.ka-fib-strip` 全档位条。
3. **扩展后端 `items` 或新接口字段**：`fibAll` 已存在并下发，无需新增接口或缓存变更。
4. **给 `.ka-dual-pane` 新增 border + padding 做独立卡片**：新增 border 会占布局宽度、缩窄 390px 画布；利用原有 1px 边框占位直接上色，零宽度变化。
5. **按主题/页面写斐波那契黑色字特判**：违反单一来源；用新增语义 token 统一解决。

## 风险与回滚

- 风险：日 K 图表右侧同时出现多档斐波那契标签时，`layoutRightLabels` 可能隐藏部分标签；已由 `.ka-fib-strip` 全档位条兜底，且右侧标签按纵向避让优先保留不重叠项。
- 风险：扩展位 `1.272/1.618` 超出当前 y 轴范围时仅在档位条显示，不强行拉伸 y 轴。
- 回滚：仅改 `public/kline-analog.{js,css}`、`public/styles/tokens.css` 与相关测试/规范/文档，可单独 revert。
