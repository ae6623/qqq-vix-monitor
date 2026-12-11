# 变更提案：波动率看板加载性能与数据持久化

## 状态

- 提案日期：2026-12-11
- 状态：已实现（Implemented）
- 影响范围：`242bce55` 全部服务端数据链路 + 波动率页前端

## 为什么做

波动率监控页存在四个叠加的性能问题，导致首屏 20 秒以上、且经常超时失败：

1. **磁盘缓存失效 bug**：`fear-greed.js` 里 `fngCache.at` 从磁盘恢复时被硬编码为 `0`，导致 `Date.now() - at < TTL` 永不成立。上线以来缓存**从未生效过**。
2. **上游 429 限流**：Yahoo Finance 对高频请求限流，失败后要等 20 秒超时才降级。
3. **数据不持久**：每次进程重启都要重新抓取所有数据源。
4. **串行加载**：前端三条数据链路严格 `await`，首屏等最慢的一条。

## 变更内容

### ADDED：SQLite 存储层（`lib/db.js`）

使用 Node 22 内置 `node:sqlite`，零依赖、免编译。提供三张表：

- `kv(key, payload, updated_at)` — 存波动率快照和情绪指数
- `daily_closes(symbol, day, close)` — 日线收盘价
- `daily_meta(symbol, fetched_at)` — 日线最后回源时间

首次启动自动从历史 JSON 文件迁移，迁移后 JSON 文件可删除。

**降级策略**：`require('node:sqlite')` 失败时自动退回 `data/kv/*.json`，功能不中断。

### ADDED：内存缓存与 single-flight（`lib/mem-cache.js`）

`MemCache` 类提供：

- `ttl` / `stale` 双层有效期
- stale-while-revalidate：过期先返回旧值，后台刷新
- single-flight：并发请求共享同一个 Promise
- `json()`：缓存序列化字符串，避免重复 `JSON.stringify`

### ADDED：三层缓存编排（`lib/api-cache.js`）

```
内存 → SQLite → 上游网络
```

对外暴露 `getVolState` / `getFearGreed` / `getOverlay` / `warmup` / `stats`。

`warmup()` 在进程启动时把库里的数据全部灌进内存，之后所有请求零网络等待。

### ADDED：防刷限流（`lib/rate-limit.js`）

- 单 IP 每分钟 300 次
- 同时处理并发上限 100
- 超限返回 429 / 503 + `Retry-After`
- `/api/health`、`/api/cache/stats` 白名单放行

### MODIFIED：`lib/vol-core.js`

- `loadDaily(symbol, {force})`：改为优先读库，TTL 12 小时
- `loadMinuteVolume(symbol, {force})`：加 30 分钟内存缓存
- `collect({force})`：写库替代写 `latest.json`

### MODIFIED：`lib/fear-greed.js`

- 删除有 bug 的磁盘缓存逻辑，改用 `db.kvGet/kvSet`
- 修复 `at` 恒为 0 导致缓存永不命中的问题

### MODIFIED：`server.js`

- 路由改为调用 `api-cache`，不再直接访问采集函数
- `/api/vol/state` 增加快路径：内存命中直接吐已序列化字符串
- 启动预热链：0s 读库 → 1s 情绪指数 → 3s 波动率 → 30s 叠加图
- 新增限流中间件（仅作用于 `/api/*`，运维接口除外）
- 新增 `/api/cache/stats` 运维接口
- M5+ 页启动时从 `state-cache.json` 预热内存

### MODIFIED：前端（`public/vol.js` / `vol.html` / `vol.css`）

- 三条链路并行加载，不再串行
- 骨架屏（ticker / 卡片 / 图表位）
- 顶部 2px 渐变进度条，自动爬升 + 15 秒超时保护
- 图表分批渲染（VIX 同步，其余 rAF 分帧）
- hover 用 rAF 节流、缓存布局、数据点无变化不重建 DOM
- 触摸拖动支持，`touch-action: pan-y`

## 验收标准（已全部通过）

| 检查项 | 目标 | 实测 |
|---|---|---|
| `/api/vol/state` 响应 | < 100 ms | 3 ms |
| `/api/fear-greed` 响应 | < 100 ms | 1.4 ms |
| `/api/vol/overlay` 响应 | < 100 ms | 1.5 ms |
| 首屏图表全部渲染 | < 3 s | 0.83 s |
| 加载条正常结束 | 不残留 | 通过 |
| 桌面 1440 无横向溢出 | 无 | 通过 |
| 手机 390 无横向溢出 | 无 | 通过 |
| 控制台无报错 | 0 | 0 |
| 冷启动（无 DB） | 同样毫秒级 | 1–4 ms |
| 500 并发 | 按阈值拦截 | 300 放行 / 200 拦截 |

## 风险与缓解

| 风险 | 缓解 |
|---|---|
| `node:sqlite` 是实验特性，未来 API 可能变化 | 自动降级到 JSON 文件 |
| 云端首次部署无历史数据 | 骨架屏 + loading 覆盖 20 秒采集过程 |
| Yahoo 429 限流 | 日线 12 小时 TTL，失败时返回库里的旧数据并标记 `stale` |
| 限流误伤正常用户 | 阈值 300/分钟，是正常用量的 30 倍以上 |

## 回滚方式

删除 `lib/db.js`、`lib/mem-cache.js`、`lib/api-cache.js`、`lib/rate-limit.js`，把 `server.js` 路由恢复为直接调用 `collect` 和 `fetchFearGreed` 即可。数据结构仍兼容原有 `data/vol/*.json`。
