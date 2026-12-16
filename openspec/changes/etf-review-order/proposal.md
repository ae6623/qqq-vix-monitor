# ETF 预判区顺序调整：每日复盘上移至实时预判下方

- 状态：已实现
- change-id：`etf-review-order`
- 需求文档：`docs/REQ-2026-12-16-ETF每日复盘上移至实时预判下方.md`
- 涉及文件：`public/etf.html`、`openspec/specs/ui-layout/spec.md`

## 为什么做

ETF 页预判大模块当前顺序为「开盘 / 收盘 / 实时预判表格 → 分标的开盘 / 收盘区间预判卡片 → 每日复盘」。每日复盘用于核对刚收盘的预判，紧贴实时预判下方更便于对照；目前被分标的卡片隔开。

## 设计决策

- 直接调整 `public/etf.html` 中 `#etfReviewBox` 与 `#etfFcGrid` 所在 `.etf-sub-block` 的 DOM 顺序：预判表格 → 每日复盘 → 分标的区间预判。
- JS 渲染不变：`renderForecast` 仍按 id 填充 `etfFcStrip` / `etfFcGrid` / `etfReviewBox`，无需改动逻辑。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| CSS `order` 仅改变视觉顺序 | DOM/阅读顺序与视觉顺序不一致，移动端降级布局、屏幕阅读器与键盘导航会错位 |
| 把每日复盘移出预判大卡片单独成卡 | 用户只要求往上挪一层露出在实时预判下面，拆成独立卡片会改变视觉层级与间距 |
| 改 JS 动态插入顺序 | 只涉及静态分区顺序，改 HTML 即可，避免无谓的渲染逻辑改动 |

## 风险

- 仅 DOM 顺序调整，无数据/接口/算法变化，风险低；样式类名保持不变。

## 回滚

还原 `public/etf.html` 中两个 `.etf-sub-block` 的位置，并还原 `openspec/specs/ui-layout/spec.md` 的顺序约定即可。
