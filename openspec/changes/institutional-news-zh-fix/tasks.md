# Tasks: 机构新闻翻译线上失效修复（`institutional-news-zh-fix`）

## 一、问题定位

- [x] 复现线上英文：部署后 `/institutional` 仍全英文
- [x] 排除网络封锁：线上 factors(7)/qqq(320 点) 有数据，出网正常
- [x] 排除 Node fetch 与 curl 差异：本地原生 fetch 6 并发全成功
- [x] 用诊断探针取得铁证：云端 MyMemory 返回 `429` + 每日配额耗尽告警
- [x] 并发测 8 个免费源：Google 429 / youdao 401 / baidu errno1000 / tencent 超时 / libretranslate 403
- [x] 从 `server.js` 删除全部 `/api/_diag-*` 诊断端点并还原至 HEAD

## 二、翻译源替换

- [x] 新增 `lib/translate.js`，主源 Bing 翻译（`cn.bing.com/ttranslatev3`）
- [x] 令牌抓取：`IG` + `params_AbusePreventionHelper`，缓存 50 分钟，失效自动重取一次
- [x] 固定完整 Chrome UA（UA 不一致会 401 `{"ShowCaptcha":false}`）、`Referer`、`Origin`
- [x] 使用 Node 原生 `fetch`，不读代理环境变量，保证本地/云端一致
- [x] `splitChunks()` 按句子边界切块（≤480 字符），块内并发，任一块失败返回 `null`
- [x] 已是中文的输入原样返回，空输入返回 `null`

## 三、缓存与持久层改造（`lib/institutional.js`）

- [x] 新增持久层 `kv('news-zh')`，键为新闻 `link`，保存 `{ titleZh, contentZh, at }`，上限 300 条
- [x] `translateNewsItems()` 改三级取数：持久层 → 上次快照 → 实时翻译
- [x] 实时翻译失败时保留旧中文，不覆盖为英文，仅完全无旧值时才英文占位并标记 `translated: false`
- [x] `readCache()` 移除 `zhCount < 5` 硬门槛，打断「翻译失败→缓存失效→全量重采」死循环
- [x] 移除旧的 `translateEnToZh`（MyMemory + Google）实现

## 四、验证

- [x] 无代理单条翻译：1.0–1.4s，译文准确
- [x] 6 条并发：1.23s 全部成功，无 429
- [x] 695 字符长正文：2.2s 全文完整翻译，无截断
- [x] 930 字符超长文本：自动分 2 块并正确拼接
- [x] 端到端 3 条新闻（标题+正文）3 路并发：1.66s，6 条译文全部中文
- [x] `node --check` 通过：`lib/translate.js`、`lib/institutional.js`

## 五、交付

- [x] 编写 `docs/REQ-2026-12-13-机构新闻翻译线上失效修复.md`
- [x] 编写 `openspec/changes/institutional-news-zh-fix/{proposal,tasks}.md`
- [ ] 语义化提交并 push
- [ ] 部署并线上验证 `/institutional` 新闻为中文
