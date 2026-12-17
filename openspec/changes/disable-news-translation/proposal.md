# Change: 停用机构新闻翻译，展示层返回原文

## Why
百度翻译账户欠费（54004 Please recharge），机构页中文译文全部失效且不再计划恢复。翻译实现需保留以便日后恢复，但展示层应直接输出英文原文，避免每次请求打失效接口、避免缓存自愈反复重试。

## What Changes
- `lib/institutional.js` 的 `translateNewsItems()`：函数开头提前 return，输出 `titleZh=title`、`contentZh=contentEn`、`translated=true`；原翻译逻辑保留在 return 之后。
- `lib/institutional.js` 的 `healUntranslated()`：提前 `return Promise.resolve(snapshot)`，不再补译；原实现保留。
- `lib/institutional.js` 的 `readCache()`：读旧缓存时把 `titleZh`/`contentZh` 覆盖回英文原文。
- 前端、`lib/translate.js`、`lib/config.js`、`server.js` 均不改动。

## Impact
- 机构页新闻标题与正文改为英文原文展示。
- 不再调用百度翻译接口，无外部配额消耗。
- 恢复翻译：删除两处提前 return 即可。

## 放弃方案
- 删除 translate.js / 凭据配置：用户要求保留翻译方法，故不删。
- 前端改成读 `title`/`contentEn`：改动面更大，后端短路即可覆盖，无需动前端。
