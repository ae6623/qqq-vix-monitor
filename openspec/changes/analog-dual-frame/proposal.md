# OpenSpec Proposal: `analog-dual-frame`

- 状态：已实现
- 日期：2026-12-27
- 关联需求：`docs/REQ-2026-12-27-相似K线双栏整块加统一外框.md`

## 背景与问题

`/etf` 与五主题页 V2 折叠内的相似 K 线双栏（`.ka-dual-grid`）由 `.ka-dual-pane` 各自带边框/背景，整块缺少统一外框，用户要求「把这整块标个框」。

## 方案

1. `.ka-dual-grid` 作为整块外框：圆角 `--r-md`、背景 `--c-surface-2`、`box-shadow: 0 0 0 1px var(--c-border-strong)` 描边（不占布局宽度）。
2. `.ka-dual-pane` 背景透明、边框透明（保留占用位，零宽度变化）。
3. 只改 `public/kline-analog.css`，同步 `openspec/specs/visual-design/spec.md` 与 `components/spec.md`。

## 放弃的方案

1. **只在 `.ka-dual-pane` 加深边框**：仍是两块分离的盒子，没有「整块一个框」的边界，用户诉求未满足。
2. **给 `.sfc-v2-15m-host` 加 border + padding**：会改变移动端画布宽度（338px/314px 恰为规范下限），且五主题页与默认页宿主规则分裂，违反单一来源。
3. **给 `.ka-dual-grid` 加真实 border**：左右各占 1px 布局宽度，390px 下画布会退到 336px 以下；改用不占位的 `box-shadow` 描边保持宽度不变。
4. **用 `outline`**：老主题下圆角跟随性不如 `box-shadow`，统一用 `box-shadow`。

## 风险与回滚

- 风险：`.ka-dual-pane` 背景透明后与 `.ka-hero` 同为 `--c-surface-2`，卡片依赖边框/左色条区分；实测仍清晰。
- 回滚：仅 `public/kline-analog.css` 与规范/文档，可单独 revert。
