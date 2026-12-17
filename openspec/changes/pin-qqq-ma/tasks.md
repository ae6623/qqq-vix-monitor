# tasks：pin-qqq-ma

- [x] 服务端 `/api/state` 输出 `market.qqq.ma250` / `ma250GapPct`，兜底字段补齐
- [x] `public/nav.js` 置顶条开头拼接 QQQ 现价、200/250 日线及距离（缺失显示 `--`）
- [x] 实测 `/api/state` 字段与页面置顶条文本一致，桌面 1440 + 手机 390 无溢出无 console error
- [x] 补需求文档验收结果、勾选 tasks、更新 README / AGENTS 更新说明
- [x] 五主题页 `theme-chrome.js/css` 补齐同口径 `#globalPinBanner.tc-pin`（含 QQQ 现价/200/250 日线）
