# 机构新闻每条抓取更多正文内容 tasks

- [x] `lib/institutional.js`：正文上限 2800、段落边界截断、JSON-LD/`<article>` 原文正文抽取与样板过滤、选中条目并发抓取 + 失败回退 RSS
- [x] `lib/institutional.js`：`news-zh` 增加 `enLen`、旧短译文升级重译、`contentStale` 增量自愈、快照 `newsVersion=2`
- [x] `server.js`：`/api/institutional` 响应缓存指纹加入中文正文总长度
- [x] `public/institutional.html`：口径说明同步原文正文抓取与回退
- [x] 本地验收：刷新接口统计正文长度提升、旧缓存触发重采、桌面/移动展开长正文无溢出且零 console error
- [x] 文档与版本：REQ 验收结果、openspec 状态、specs 更新、APP_VERSION 更新
