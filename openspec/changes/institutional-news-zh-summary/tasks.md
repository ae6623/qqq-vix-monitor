# Tasks: 机构最新新闻中文翻译与摘要（`institutional-news-zh-summary`）

- [x] 在 `lib/institutional.js` 扩展 `parseRss()` 提取 `<description>`，实现 `translateNewsItems()` 批量英译中（标题 + 摘要）并随快照缓存
- [x] 更新 `public/institutional.js` 与 `public/institutional.css`，展示中文标题、中文摘要与英文原题
- [x] 重启本地 `node server.js` 冒烟验证 `/api/institutional?refresh=1`
- [x] 真实浏览器双端验收 `/institutional`（1440×900 & 390×844），确认中文翻译与摘要清晰展示、零 console error、零横向溢出
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
