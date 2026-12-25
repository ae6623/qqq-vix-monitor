# Tasks：全 Tab 模块缓存巡检与空数据初始化

## 阶段一：共享缓存与本地历史源
- [x] 新增 `lib/local-history.js`：多源本地历史合并、空日线回写 `daily_closes`、腾讯日线启动预热
- [x] 新增 `lib/kv-cache.js`：内存 + SQLite `kv`、single-flight、stale-while-revalidate、normalize 回写、`warmup/info`
- [x] `lib/db.js` 新增 `kvMeta/kvMetaKeys` 只读元信息接口

## 阶段二：模块接入与空数据初始化
- [x] `fed` / `institutional` / `cta` / `leading` / `commodities` 接入共享缓存层并补齐 `qqq`
- [x] `liquidity` 接入共享缓存层并补齐 `qqq` 与 `stocks.{nvda,googl,orcl}.hist`
- [x] `buybacks` 接入共享缓存层并补齐 `qqqHist` / `summary.qqq`
- [x] `lihuo` 接入共享缓存层并补齐 `qqqHist`
- [x] `vol-alerts` 增加内存 + `kv('vol-alerts')` 缓存与 `warmupAlerts`
- [x] `m5-state` 增加 `kv('m5-state')` 双写与启动恢复；`etf-pack-feed` 同步支持 SQLite 状态兜底

## 阶段三：启动预热与缓存总览
- [x] `server/scheduler.js` 预热各模块缓存、预警缓存与本地历史；刷新前等待本地历史
- [x] 新增 `lib/cache-registry.js` 并接入 `GET /api/cache/stats` 的 `modules` 字段

## 阶段四：测试与验收
- [x] 新增并运行 `node scripts/test-cache-init.js`
- [x] 回归既有离线单测（`test-rally-driver` / `test-qqq-top3-strategy` / `test-strategy-lab` / `test-strategies` / `test-component-library`）
- [x] 重启服务，接口冒烟所有 Tab 接口：空数组已初始化、缓存状态总览完整、过期缓存秒回且后台刷新
- [x] 浏览器实测桌面 1440×900 / 手机 390×844：各 Tab 0 console error / 0 pageerror / 0 失败请求、无横向溢出、数据与接口一致
- [x] 回填 REQ 验收数据

## 阶段五：规范与提交
- [x] 更新 `openspec/specs/{data-and-cache,development,testing}/spec.md`
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 2026-12-25 说明行
- [x] proposal 状态改为「已实现」、tasks 全勾
- [x] 语义化 commit 并 push `main`
