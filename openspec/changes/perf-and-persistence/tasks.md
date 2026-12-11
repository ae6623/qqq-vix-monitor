# 任务拆解：加载性能与数据持久化

对应提案：`openspec/changes/perf-and-persistence/proposal.md`

## 任务列表

### 阶段一：存储层

- [x] **1.1** 新建 `lib/db.js`，用 `node:sqlite` 建 `kv` / `daily_closes` / `daily_meta` 三表
- [x] **1.2** 实现 `kvGet` / `kvSet` / `dailyGet` / `dailyPut`
- [x] **1.3** 实现 `migrateFromJsonFiles()`，把 `data/vol/*.json` 迁进库
- [x] **1.4** 加降级：`node:sqlite` 不可用时退回 JSON 文件
- [x] **1.5** 验证迁移结果（1507 行日线 + 2 条 kv）

### 阶段二：缓存层

- [x] **2.1** 新建 `lib/mem-cache.js`，实现 `ttl` / `stale` / single-flight
- [x] **2.2** 加 `json()` 方法缓存序列化结果
- [x] **2.3** 新建 `lib/api-cache.js`，编排"内存 → 库 → 网络"三层
- [x] **2.4** 实现 `warmup()`：启动时把库里数据灌进内存
- [x] **2.5** 实现 `stats()` 运维统计

### 阶段三：数据采集改造

- [x] **3.1** `lib/vol-core.js`：`loadDaily` 改走库，TTL 12 小时
- [x] **3.2** `lib/vol-core.js`：`loadMinuteVolume` 加 30 分钟内存缓存
- [x] **3.3** `lib/vol-core.js`：`collect` 改为写库
- [x] **3.4** `lib/fear-greed.js`：改用 db 存储，修复 `at=0` 缓存失效 bug

### 阶段四：服务端路由

- [x] **4.1** `server.js` 导入 `api-cache`，替换 `getVolState`
- [x] **4.2** `/api/vol/state` 加序列化快路径
- [x] **4.3** `/api/vol/overlay` 走缓存
- [x] **4.4** 删除旧 `volCache` / `warmVol` / `degradedVol` 代码块
- [x] **4.5** 启动预热链：0s 库 → 1s 情绪 → 3s 波动率 → 30s 叠加图
- [x] **4.6** M5+ 页从 `state-cache.json` 预热内存

### 阶段五：限流

- [x] **5.1** 新建 `lib/rate-limit.js`
- [x] **5.2** 接入 `server.js`，仅作用于 `/api/*`
- [x] **5.3** 运维接口白名单
- [x] **5.4** 修 `res.on('close')` / `res.on('finish')` 双触发导致并发计数错误

### 阶段六：前端

- [x] **6.1** `vol.html` 加进度条 DOM + 骨架占位
- [x] **6.2** `vol.css` 加骨架动画、进度条样式
- [x] **6.3** `vol.js` 改并行加载（`Promise.all` + 15 秒超时）
- [x] **6.4** `vol.js` hover 加 rAF 节流 + 布局缓存
- [x] **6.5** `vol.js` 加触摸事件支持
- [x] **6.6** `vol.css` 加 `touch-action: pan-y`
- [x] **6.7** 修 `LB.timer` 未置 null 导致空转

### 阶段七：验收

- [x] **7.1** 接口耗时测量（4 个接口全部 < 5ms）
- [x] **7.2** 首屏渲染测量（0.83s）
- [x] **7.3** 200 / 500 并发压力测试
- [x] **7.4** 桌面 1440 + 手机 390 截图验收
- [x] **7.5** 冷启动（删库）测试
- [x] **7.6** 清理 `tmp/` 调试脚本
- [x] **7.7** 清理残留 Node 进程

### 阶段八：交付

- [x] **8.1** 写需求文档 `docs/REQ-2026-12-11-性能与持久化.md`
- [x] **8.2** 写 openspec 提案与任务
- [x] **8.3** 加 `.gitignore`
- [ ] **8.4** 发布上线
- [ ] **8.5** 更新工作区记忆

## 未做 / 后续可做

- [ ] M5+ 页也加骨架屏（目前只有波动率页有）
- [ ] `/api/state` 接入 `MemCache` 统一管理（目前是独立实现）
- [ ] 日线数据增量更新（目前每次回源拉 2 年全量）
- [ ] 快照历史归档（用于回看某天的市场状态）
