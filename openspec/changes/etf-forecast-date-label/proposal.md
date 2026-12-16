# Change: ETF 预判区明确标注当日预判日期

## Why

用户 12-16 9 点多打开 ETF 页看不到"12-16 的预判"。后端数据完整且是当日最新（`snapshot.tradeDate=2026-12-16`、`phase=am`），但页面预判区没有任何一处标注当日日期——依据栏只写"12-15 隔夜 QQQ"，用户据此判断是 12-15 的旧预判。这是展示层日期语义缺失，不是算法问题。

## What Changes

- 预判区顶部新增醒目的"预判日期 YYYY-MM-DD（周X）"徽标，取自 `fc.snapshot.tradeDate`。
- 依据栏文案从"12-15 隔夜 QQQ"改为"隔夜参考 12-15 收盘 QQQ"，明确 12-15 是参考数据日。
- 不改动任何预判计算逻辑。

## Capabilities

- New Behavior: 预判区一眼可见当日预判日期，隔夜数据日与预判日语义分离。

## Impact

- 前端展示：`public/etf.html`、`public/etf.js`、`public/etf.css`
- 无后端、无算法、无数据变更。
