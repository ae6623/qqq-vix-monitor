# Tasks：配对卡趋势换行与红绿配色

- [x] 阅读相关 spec 与 `etf-peers.{js,css}` 配对卡渲染逻辑
- [x] `fitSeriesTrend` / `analyzePair` 输出结构化 `postTrend` 与 tone 字段
- [x] 配对卡「下一次相遇预测（OU）」「相遇后趋势」改为 stacked 分行 + 语义色 class
- [x] CSS 使用 `--etp-*` token 补齐 stacked/分行/tone 样式
- [x] `verify-ui.js` 增加 stacked 行/预测行/趋势行/tone 断言
- [x] 更新 `etf-themed`、`testing` 规范与 README/AGENTS 更新说明
- [x] 运行 `node scripts/verify-ui.js` 全矩阵 32/32 与针对性桌面/手机颜色/换行实测，写入 REQ
- [x] 提交并推送
