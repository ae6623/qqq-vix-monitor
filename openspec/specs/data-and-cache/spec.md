# 数据存储与缓存规范

## 目的

定义本项目的数据分层、刷新频率与缓存策略，避免再次出现"每次请求都打上游"的问题。

## 数据分层

```
┌─────────────────────────────────────────┐
│ L1 内存（MemCache）                       │  µs 级，命中即返回
│    波动率快照 / 情绪指数 / 叠加图          │
└─────────────────────────────────────────┘
              ↓ 未命中
┌─────────────────────────────────────────┐
│ L2 SQLite（data/dashboard.db）           │  ms 级
│    kv / daily_closes / daily_meta       │
└─────────────────────────────────────────┘
              ↓ 无数据或已过期
┌─────────────────────────────────────────┐
│ L3 上游（Yahoo Finance / FRED / CNN）     │  秒级，有限流
└─────────────────────────────────────────┘
```

## 刷新频率（强制）

| 数据 | TTL | 存储位置 | 说明 |
|---|---|---|---|
| 波动率快照 | 30 分钟 | kv + 内存 | 用户指定，含 VIX/VVIX/VXN/期限结构/QQQ/SPY |
| 情绪指数 | 10 分钟 | kv + 内存 | CNN Fear & Greed |
| 日线 | 12 小时 | daily_closes + 内存 | QQQ/SPY/VIX 按天数据 |
| 分钟线 | 30 分钟 | 内存 | 仅用于日内 RV 和量比 |
| M5+ 状态 | 2 分钟 | state-cache.json + 内存 | 价格类，实时性要求高 |

**新增数据源必须在本表登记 TTL，禁止使用"每次请求都回源"的实现。**

## 缓存规则

### 必须做

1. **读路径不阻塞**：有旧值就返回旧值，后台刷新。用户不该为"数据刚好过期"等网络。
2. **并发合并**：同一个 key 的并发请求必须共享一个 Promise（`MemCache` 已实现）。
3. **失败降级**：上游失败时返回库里的旧数据并标记 `stale: true`，不要抛 500。
4. **大对象缓存序列化结果**：响应体超过 10KB 时，用 `json()` 缓存字符串，避免重复 `JSON.stringify`。

### 禁止做

1. ❌ 在请求处理函数里直接调采集函数
2. ❌ 用 `new Date(obj).getTime()` 给非字符串字段当时间戳（`asOf` 是对象，不是字符串）
3. ❌ 启动预热时用 `force: true`（日线本来 12 小时有效，强制回源会触发 429）
4. ❌ 缓存时间戳硬编码为 `0`（曾导致缓存永不命中）

## 数据库

### Schema

```sql
CREATE TABLE kv (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE daily_closes (
  symbol TEXT NOT NULL,
  day TEXT NOT NULL,        -- YYYY-MM-DD
  close REAL NOT NULL,
  PRIMARY KEY (symbol, day)
);

CREATE TABLE daily_meta (
  symbol TEXT PRIMARY KEY,
  fetched_at INTEGER NOT NULL
);
```

### 约定

- `daily_closes` 只增不改（同一天重复写入时 update，用于修正 Yahoo 的空值）
- `kv.updated_at` 用毫秒时间戳
- 首次启动自动从 `data/vol/*.json` 迁移，迁移后原文件可删
- `data/dashboard.db` 不提交到 git（见 `.gitignore`）

### 排查命令

```bash
# 查看缓存状态
curl http://127.0.0.1:8787/api/cache/stats

# 直接查库
node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('data/dashboard.db',{readOnly:true});
console.log(db.prepare('select symbol, count(*) from daily_closes group by symbol').all());
"
```

## 限流

| 项 | 值 |
|---|---|
| 单 IP 每分钟 | 300 次 |
| 并发上限 | 100 |
| 白名单 | `/api/health`、`/api/cache/stats` |

正常页面加载约 4 次请求，30 分钟内不刷新，300/分钟阈值有 75 倍余量。

## 发布注意

- 云端首次部署若不带 `data/dashboard.db`，会自动从 JSON 重建
- 若连 JSON 都没有（完全空盘），首次启动需要联网采集约 20 秒，前端有骨架屏覆盖
- 想零等待首次部署：打包时带上 `data/dashboard.db`（约 245KB）

## 踩坑

1. `node:sqlite` 会打印 `ExperimentalWarning`，属正常，不影响功能
2. Windows Git Bash 下 `pkill -f "node server.js"` 无效，需 `taskkill //F //PID <pid>`
3. 旧代码 `fngCache.at = 0` 的 bug 说明：**缓存恢复时务必用真实时间戳**
