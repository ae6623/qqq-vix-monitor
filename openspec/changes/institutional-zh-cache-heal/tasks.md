# Tasks — institutional-zh-cache-heal

- [x] 1. 定位根因：失败条目被快照缓存固化（`readCache` 不校验中文）
- [x] 2. 写需求文档 `docs/REQ-2026-12-14-机构新闻翻译失败条目缓存锁死.md`
- [x] 3. 写 openspec 提案
- [x] 4. `lib/institutional.js` 新增 `healUntranslated(snapshot)`
- [x] 5. `getInstitutional` 在 mem / disk 缓存命中时按需自愈
- [x] 6. 语法检查 `node --check` 通过
- [x] 7. 单测自愈逻辑：英文条目补成中文、已译条目不变
- [ ] 8. 部署并验证中文 20/20
- [ ] 9. 提交
