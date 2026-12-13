# Tasks: 机构新闻翻译线上失效修复（`institutional-news-zh-fix`）

## 一、问题定位

- [x] 复现线上英文：部署后 `/institutional` 仍全英文
- [x] 排除网络封锁：线上 factors(7)/qqq(320 点) 有数据，出网正常
- [x] 排除 Node fetch 与 curl 差异：本地原生 fetch 6 并发全成功
- [x] 诊断探针铁证：云端 MyMemory `429` 配额耗尽；Bing `cn.bing.com/translator` 页面 200 但 `ttranslatev3` 返回 `401 {"ShowCaptcha":false}`
- [x] 穷举备选：Google 全域名、Edge、有道/腾讯/彩云/火山、libretranslate/lingva/simplytranslate、中文原生资讯源——云端全灭或质量不足
- [x] 从 `server.js` 删除全部 `/api/_diag-*` 诊断端点并还原至 HEAD

## 二、翻译源替换（Bing → 百度通用翻译，两次迭代）

- [x] 迭代 1：新增 `lib/translate.js` 用 Bing 翻译——本地通过，线上 401 机房 IP 封禁，废弃
- [x] 迭代 2（最终）：改用百度通用文本翻译 `api/trans/vip/translate`，MD5 签名
- [x] 排除坑：大模型接口 `ait/api/aiTextTranslate` 未开通（52003），凭据不可混用
- [x] 凭据走环境变量 `BAIDU_TRANSLATE_APPID` / `BAIDU_TRANSLATE_SECRET`，内置默认值兜底
- [x] 5000 字节 + 句子边界切块，任一块失败返回 `null`
- [x] 全局串行队列 + 260ms 间隔规避 QPS=1，`54003` 退避重试 3 次
- [x] Node 原生 `fetch`，不读代理环境变量，本地/云端一致
- [x] 已是中文的输入原样返回，空输入返回 `null`

## 三、缓存与持久层改造（`lib/institutional.js`）

- [x] 新增持久层 `kv('news-zh')`，键为新闻 `link`，保存 `{ titleZh, contentZh, at }`，上限 300 条
- [x] `translateNewsItems()` 改三级取数：持久层 → 上次快照 → 实时翻译
- [x] 实时翻译失败时保留旧中文，不覆盖为英文，仅完全无旧值时才英文占位并标记 `translated: false`
- [x] `readCache()` 移除 `zhCount < 5` 硬门槛，打断「翻译失败→缓存失效→全量重采」死循环
- [x] 移除旧的 `translateEnToZh`（MyMemory + Google）实现

## 四、验证

- [x] 无代理单条：`"3 Stocks I am Never Selling"` → `"我从未卖出的三只股票"`
- [x] 6 条并发：2.3s 全部成功，无 429/54003
- [x] 572 字符长正文：0.4s 全文完整翻译，无截断
- [x] `node --check` 通过：`lib/translate.js`、`lib/institutional.js`

## 五、交付

- [x] 更新 `docs/REQ-2026-12-13-机构新闻翻译线上失效修复.md`
- [x] 更新 `openspec/changes/institutional-news-zh-fix/{proposal,tasks}.md`
- [x] 语义化提交并 push（a698e39）
- [x] 部署并线上验证 `/institutional` 新闻为中文（20/20 标题 + 20/20 正文，含缓存访问）
