# 任务清单：disable-news-translation

- [x] 写需求文档与 openspec change
- [x] `translateNewsItems()` 出口短路为原文，保留原实现
- [x] `healUntranslated()` 短路，不再打翻译接口
- [x] `readCache()` 覆盖旧缓存译文为原文
- [x] 语法检查与本地 collect 验证（36 条，titleZh=title、contentZh=contentEn）
- [x] 部署 skill：中文校验改为非阻断
- [x] 提交并 push main
