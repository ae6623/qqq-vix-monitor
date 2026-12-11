# tasks：情绪指数请求补浏览器 UA

## 阶段一：定位

- [x] 查看 `/api/cache/stats`：`fng.fresh=true`，但 `fetchedAt` 停在 15:09
- [x] 查看 `/api/vol/state` 的 `fearGreed.error`：`HTTP 418 for .../graphdata`
- [x] 确认缓存 TTL 为 10 分钟（非用户记忆的 30 分钟），缓存层正常失效
- [x] 实测定位：无 UA → 418，加浏览器 UA → 200 且数据最新
- [x] 确认根因在云端 `fetch` 分支不带 UA，且 `fear-greed.js` headers 缺 UA

## 阶段二：修复

- [x] `lib/fear-greed.js` 的 `doFetch()` headers 加浏览器 User-Agent
- [x] 确认不改 `curlGet()` 通用逻辑、不改抓取/缓存/容错链路

## 阶段三：验收

- [x] Node `fetch` 带新 headers 直连 CNN：HTTP 200，`timestamp` 为当天最新
- [x] 确认 stale-while-revalidate 自愈链路：部署后旧缓存会后台刷新
- [x] 部署后线上 `fetchedAt` 推进、`error` 消失、`fng.fresh=true`
- [x] 补齐 `docs/REQ-2026-12-11-情绪指数418反爬修复.md`
