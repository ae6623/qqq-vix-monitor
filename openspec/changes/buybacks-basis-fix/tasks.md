# 美债基差套利监控修复 tasks

- [x] 新增 `lib/cftc.js` 解析 CFTC 官方 ZIP，带内存缓存与 Socrata 兜底
- [x] `lib/institutional.js` 改用 `lib/cftc.js`
- [x] `lib/buybacks.js` 修正字段映射、MOVE/SOFR 分组查找与兜底、输出 conclusion
- [x] `public/buybacks.html` / `buybacks.js` / `buybacks.css` 增加高亮结论条
- [x] 本地接口与浏览器验收
