# Proposal：全 Tab 模块缓存巡检与空数据初始化

- 日期：2026-12-25
- 状态：已实现

## 为什么做

用户要求检查所有 Tab 模块的缓存数据：没有缓存的加缓存，没有初始化数据（数据空）的初始化并写入数据库与缓存。巡检发现：

- `fed` / `institutional` / `buybacks` / `liquidity` 快照里的 QQQ 历史（及流动性页个股叠加）为空，但本地 `daily_closes` 与其它 Tab 快照已有可用日线；
- `/api/vol/alerts` 只有文件读取，无内存/SQLite 缓存；M5+ 状态只落 JSON 文件未入 SQLite；
- `liquidity/cta/leading/commodities/fed/institutional` 过期缓存同步阻塞回源（leading 超时、cta/commodities 13–28s），违反读路径不阻塞规则；
- `/api/cache/stats` 只统计波动率三项，没有覆盖所有 Tab 模块缓存状态；
- 快照缓存 `mem/memAt/inflight` 样板在多个模块重复实现。

## 设计决策

1. **新增 `lib/local-history.js` 作为本地历史单一来源**：按 `daily_closes` → `etf.qqqHist` → 市场快照 `qqq` → `lihuo`/`chandong`/`liquidity` 个股历史合并去重；缺失的初始化标的用既有腾讯美股日线源（`lib/tencent-kline.js`）启动预热并写入 `daily_closes`。不新增外部依赖、不新增未登记数据源。
2. **新增 `lib/kv-cache.js` 统一 SQLite 快照缓存层**：L1 内存 + L2 `kv` + single-flight；过期有旧值立即返回并后台刷新；`normalize` 统一修补空字段并回写（旧快照用 `db.kvSetAt` 保留原时间戳），不再逐模块复制缓存样板。
3. **模块只保留业务采集与 normalize**：`fed` / `institutional` / `cta` / `leading` / `commodities` / `liquidity` / `buybacks` / `lihuo` 接入共享缓存层，空字段统一通过本地历史修补后入 DB 与内存。
4. **缺失缓存补齐**：
   - `vol-alerts`：内存 + `kv('vol-alerts')`，文件 mtime/size 校验，写入/启动预热同步；
   - `m5-state`：`state-cache.json` + `kv('m5-state')` 双写，启动预热兼容两种来源；`etf-pack-feed` 状态读取同步支持 SQLite 兜底。
5. **缓存巡检可观测**：`lib/cache-registry.js` 登记所有 Tab 模块缓存 key/TTL/Tab；`db.kvMeta/kvMetaKeys` 提供只读元信息；`/api/cache/stats` 增加 `modules` 字段且兼容原有字段。
6. **启动初始化**：`server/scheduler.js` 启动即预热各模块磁盘缓存与预警缓存；等待 `warmLocalHistories()` 后再执行各市场模块后台刷新，保证 ORCL 等缺失历史能进入首次刷新后的快照。

## 放弃的方案

- **放弃在 `/api/cache/stats` 请求里解析全部大快照逐个查空**：`etf` 等快照单份 700KB+，每次统计解析会拖慢运维接口；统计只读 `kv` 元信息（key/updated_at），空字段初始化由模块 normalize 与离线测试/验收脚本保证。
- **放弃给每个模块单独复制“空数组则读 daily_closes”补丁**：会造成 6 份重复逻辑和后续分叉；统一抽到 `lib/local-history.js` + `lib/kv-cache.js`。
- **放弃把 ORCL/NVDA/GOOGL 空历史写死假数据**：只使用真实本地缓存或既有腾讯日线源真实收盘价，失败保持空并保留错误信息，不伪造。
- **放弃直接改动 `data/seed/base.db` 预置新快照**：种子基线只读且运行时数据不入种子；运行时首次启动由崩溃恢复/预热逻辑写入 `data/dashboard.db`。
- **放弃把 `vol-alerts` 做成仅内存缓存**：重启会丢失；统一写 `kv('vol-alerts')` 并在启动预热，与其它 Tab 缓存一致。
- **放弃只改 `getX` 增加 `if (disk) return disk` 的临时补丁**：无法统一 normalized 回写、single-flight、失败降级与统计信息，仍会存在多套缓存实现。

## 风险与回滚

- 风险：共享缓存层切换后，各接口 `cached/stale/refreshing/errors` 字段语义与旧实现略有差异（过期首请求返回 stale 旧值 + 后台刷新）。前端已按 stale 标签兼容；需浏览器冒烟确认各 Tab 不报错。
- 风险：`local-history` 启动预热会额外请求腾讯日线（仅缺失标的，已有本地日线时跳过）；腾讯接口失败只忽略并记录，不阻塞服务监听。
- 风险：`m5-state` 同时写 JSON 与 SQLite，写入量 ~36KB/2min，可接受；SQLite 写失败时保留 JSON 行为，不影响主流程。
- 风险：`cache-registry` 引用各模块导出的 key/TTL，要求各模块导出 `KV_KEY/TTL_MS`；仅在模块加载时读取常量，无额外网络/DB 写。
- 回滚：回退本次 commit 即可；不改种子目录、不新增 npm 依赖、不删除旧路由；`data/dashboard.db` 中新增 `m5-state`/`vol-alerts` 两个 kv key 与已被 normalise 的旧快照字段，向后兼容。

## 影响文件

- 新增：`lib/local-history.js`、`lib/kv-cache.js`、`lib/cache-registry.js`、`scripts/test-cache-init.js`
- 修改：`lib/fed.js`、`lib/institutional.js`、`lib/buybacks.js`、`lib/liquidity.js`、`lib/cta.js`、`lib/leading.js`、`lib/commodities.js`、`lib/lihuo.js`、`lib/vol-alerts.js`、`lib/m5-state.js`、`lib/etf-pack-feed.js`、`lib/db.js`、`server/routes/ops-api.js`、`server/scheduler.js`、`server.js`
- 文档/规范：`docs/REQ-2026-12-25-Tab模块缓存检查与初始化.md`、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md`、`openspec/specs/{data-and-cache,development,testing}/spec.md`
