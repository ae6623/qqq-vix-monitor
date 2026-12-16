# Change: 预判历史模块仅保留折线图

## Why

`#etfLiveHistory` 展开区在折线图下方仍保留 15:00 → 09:00 倒序小时表格，与折线图信息重复，用户明确要求只保留折线图。

## What Changes

- `public/etf.js`：`renderForecast` 中历史区只渲染 `summary` + 折线图，删除表头 `head`、表格行 `rows`、`clockTxt`。
- `public/etf.css`：移除 `.etf-hist-table` 相关样式。
- 保留：默认展开、点击收起/展开、刷新不重置、折线图（实线预测价 + 虚线收盘 + 误差配色 + 悬停 tooltip）、`summary` 的 `已记录 N/M` 计数。
- 文档：`openspec/specs/ui-layout/spec.md`、`docs/README.md`、`README.md`、`AGENTS.md` 同步。

## Impact

- 仅前端 ETF 预判历史折叠区；服务端接口、`liveHistory` 采集、预判算法不变。

## 放弃方案

- 保留表格但折叠成二级 `<details>`：用户明确说“下面的那些列表不要了”，直接移除更干净。
