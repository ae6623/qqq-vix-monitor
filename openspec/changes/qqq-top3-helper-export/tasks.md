# Tasks：修复 QQQ 三大稳健策略采集入口 ReferenceError

- [x] 核心 `lib/strategies/qqq-top3-core.js` 导出 `shiftDateStr`、`utcWeekday`
- [x] `lib/qqq-top3-strategy.js` 解构导入 `shiftDateStr`、`utcWeekday`
- [x] `scripts/test-qqq-top3-strategy.js` 增加 `latestCompletedUsTradingDate()` 回归用例
- [x] 离线单测通过（`test-qqq-top3-strategy.js` 23/23、`test-strategies.js` 13/13、`test-cache-init.js` 14/14）
- [x] 重启服务验证 `/api/qqq-top3-strategy?refresh=1` 200、`errors=[]`、SQLite 快照更新
- [x] 浏览器实测 `/etf?theme=default` 与五主题页 QQQ 三策略模块 12/12 通过、0 console error / 0 pageerror / 0 溢出
- [x] 补齐 REQ 验收数据、更新文档与状态
