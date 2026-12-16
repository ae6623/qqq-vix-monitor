# 任务清单：etf-live-forecast-hourly-history

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] `lib/etf.js`：新增 `etf-live-hourly-v1` 小时快照采集（09–14 首次冻结，15 点保留收盘前最后预判，兼容旧快照补全）并输出 `forecast.liveHistory`
- [x] `public/etf.html`：`#etfFcStrip` 下方新增默认折叠的 `#etfLiveHistory`
- [x] `public/etf.js`：渲染 09–15 七行历史值，保留展开状态，未采集小时标注「未采集」
- [x] `public/etf.css`：历史折叠区桌面/移动端样式
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 更新 README / AGENTS 更新说明与 docs/README 索引
- [x] 验收：桌面 1440×900 + 手机 390×844 默认折叠/点击展开/七行历史/无溢出/console 零 error
- [x] 提交并 push main
