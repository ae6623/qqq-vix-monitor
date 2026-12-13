# Tasks: 机构新闻点击就地展开与空内容过滤（`institutional-news-inline-read`）

- [x] 升级 `lib/institutional.js`：提取 `<content:encoded>` / `<description>`，自动过滤无实质内容的新闻并让位，补充优质金融 RSS 源，翻译完整正文 `contentZh`，并加固 CFTC 重试与局部缓存合并
- [x] 升级 `public/institutional.js` 与 `public/institutional.css`：改为点击行就地展开阅读中文内容（不跳转），展开区附可选「查看英文原文 ↗」链接
- [x] 重启本地 `node server.js` 冒烟验证 `/api/institutional?refresh=1`（确认 20 条全部有实质中文正文）
- [x] 真实浏览器双端验收 `/institutional`（点击行展开不跳转、4 维判定无缺失、0 console error、0px 横向溢出）
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
