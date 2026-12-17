# proposal：v1-hero-layout

- 状态：已实现
- 日期：2026-12-17

## 为什么做

V1 研究年鉴主题页 header 拉满宽度后，`.hero` 左侧标题/副标题只占约 530px，右侧约 700px 空白，badges 另起一行，首屏纵向浪费约 63px。

## 设计决策

- 仅桌面 ≥961px 改 `.hero-inner` 为两列 grid（左 kicker/title/sub，右 2 列 hero-pills，末个奇数 pill 跨两列），`align-items:center`，压缩上下 padding。
- 只改 `v1-editorial.html` 内联样式，不动其他主题、不改交付包 JS 与渲染逻辑。
- 手机端（≤640）保持原单列堆叠。

## 放弃的方案

- **提高 hero 限宽居中**：`pack-overrides.css` 明确要求主题页拉满宽度，回退限宽会造成两侧大片留白，违背既有决策。
- **删掉 hero-pills**：pill 里有综合判定/VIX/三只 ETF 溢价，是首屏关键读数，不能删。
- **改 HTML 结构重排 DOM**：CSS grid-area 即可重排视觉顺序，保留原 DOM 供交付包脚本使用，风险更低。

## 风险与回滚

- 风险：中间宽度（961–1100px）右列最小 460px 可能挤压左侧标题换行，实测 1440/390 正常，CSS 有 minmax(0,1fr) 防溢出。
- 回滚：删除 `@media (min-width: 961px)` 块即可恢复原布局。
