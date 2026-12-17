# 纳指监控页模块顺序调整

- 状态：已实现
- 日期：2026-12-18

## 为什么做

用户要求纳指监控 Tab 将「内部广度、跨市场先行与估值压制」下移一格，让下一格「科技七巨头（Mag7）趋势站位」提上来，使权重核心结构紧跟半导体先锋，广度/估值表放到其后。

## 设计决策

- 仅调整 `public/leading.html` 中 `#leadMag7` 与 `#leadBreadth` 两个 `<section>` 的先后顺序，并更新注释编号；不改任何渲染逻辑与数据接口。
- 同步调整 `SITE_CONFIG.RAILS['/leading']` 锚点顺序，保持页内导航与页面视觉顺序一致。
- 在 `openspec/specs/ui-layout/spec.md` 固化顺序，防止回归。

## 放弃的方案

- 用 CSS `order` 交换视觉位置：会与 DOM/页内锚点顺序不一致，也不利于无障碍与阅读器。
- 只改 HTML 不改 rail 配置：页内导航顺序会与页面区块错位，用户点击后高亮顺序混乱。

## 风险与回滚

- 风险：低。仅 DOM 顺序变化，无数据计算改动。
- 回滚：还原 `public/leading.html`、`public/site-config.js` 与 `openspec/specs/ui-layout/spec.md` 本次提交。
