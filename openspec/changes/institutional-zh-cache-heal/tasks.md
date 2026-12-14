# Tasks — institutional-zh-cache-heal

- [x] 1. 定位根因：失败条目被快照缓存固化（`readCache` 不校验中文）
- [x] 2. 写需求文档 `docs/REQ-2026-12-14-机构新闻翻译失败条目缓存锁死.md`
- [x] 3. 写 openspec 提案
- [x] 4. `lib/institutional.js` 新增 `healUntranslated(snapshot)`
- [x] 5. `getInstitutional` 在 mem / disk 缓存命中时限时自愈（`withTimeout` 8s）
- [x] 6. `translateNewsItems` 标题/正文分开翻译，任一成功即用
- [x] 7. 修 `server.js` 响应级缓存指纹，加入新闻中文标题条数
- [x] 8. 修 pending 判定：只看缺中文，不信 `translated` 字段
- [x] 9. 识别百度 `20003` 敏感词，标记 `untranslatable` 落盘，不再重试
- [x] 10. 本地端到端验证：标题 20/20，二次请求 20ms 不重复打接口
- [x] 11. 提交并推送（`7c533e6` 初版 → `840fafb` 完整修复）
- [x] 12. 部署并验证线上：标题 20/20，正文 19/20（1 条敏感词跳过）

## 已知限制

- 正文命中百度敏感词的条目（如中美领导人会面类）无法翻译，标记 `untranslatable` 跳过，前端按原文展示。
