# 盘中实时预判误判为非交易日

## Why
`tradedToday` 依赖当日日 K 落库，盘中 K 线未生成 → 判为 false → `phase=off`，实时预判消失、快照不写入。用户在 9 点多看不到当日预判。

## What Changes
- `lib/etf.js` 的 `tradedToday` 判定改为：`isWeekday && 存在有效实时价`，不再依赖历史 K 线日期。
- 保留周末/节假日 `isWeekday=false` 的非交易日判定。

## Impact
- 交易时段正常产出实时预判行与 open/mid/late 快照。
- 盘前/盘后时段行为不变（`session.phase` 仍返回 `pre`/`post`）。

## Acceptance
- 交易时段 `phase != 'off'`。
- 9 点多页面显示当日实时预判。
