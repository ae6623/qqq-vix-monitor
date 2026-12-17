# tasks：drop-09-history

- [x] `lib/etf.js` 移除 `LIVE_HOURLY_HOURS` 的 `09`，采集/回退循环与注释同步
- [x] `etf-forecast.js` / `etf.js` 默认小时与接口 `hist.hours` 过滤 `09`，文案改为 10:00–15:00
- [x] 浏览器实测：x 轴 10:00–15:00 + 收盘、计数 6/6、无 09:00 文案、无溢出无报错
- [x] 更新 spec、需求文档、proposal 与更新说明
