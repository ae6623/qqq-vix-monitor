# Tasks: cache-freshness-multisource

## 文档与规范

- [x] 编写 `docs/REQ-2026-12-26-缓存多源实时刷新与陈旧修复.md`
- [x] 编写 openspec `proposal.md` / `tasks.md`
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 多源日线/TTL/降级/刷新节奏/旧告警归档口径

## 实现

- [x] 抽离 `lib/data/yahoo-ohlc.js`，`cta` 兼容导出
- [x] 扩展 `lib/data/market-hub.js`：新浪美股、腾讯美股、新浪全球期货（HG 换算/一致性校验/NG 排除）、腾讯外汇、CBOE 历史 CSV（5/2 列）、拆股前复权、FRED `getMacroSeries`、fallbackRows 不写库不推进时间戳
- [x] `lib/leading.js` 改走 `market-hub` + 旧快照 fallback
- [x] `lib/cta.js` 改走 `market-hub` + 旧快照 fallback
- [x] `lib/commodities.js` 改走 `market-hub` + 旧快照 fallback
- [x] `lib/vol-core.js` 增加 CBOE/多源降级构建并改造 `loadDaily`
- [x] `lib/m5-state.js` 删除独立 Yahoo/FRED 抓取链，改走 `market-hub`（保留同日期 Yahoo 复权原始行 + 旧快照降级）
- [x] `server/scheduler.js` 增加 M5 每 2 分钟 `refreshNow(false)` 刷新；情绪指数刷新间隔 10m → 5m
- [x] `lib/ai/autopilot.js` 增加已恢复 `ops:stale:*` 告警自动归档
- [x] 新增离线单测 `scripts/test-market-data-fallback.js`

## 测试与发布门槛

- [x] 运行离线单测（8/8、5/5、14/14、9/9）与 `node scripts/lint-arch.js` OK
- [x] 服务启动冒烟：`/api/health`、`/api/cache/stats`、`/api/state`、`/api/leading`、`/api/cta`、`/api/commodities`、`/api/vol/state`、`/api/ai/overview`
- [x] 验证 `updated_at` 推进、38/38 全模块 fresh、`staleCoreModules=[]`、五个核心模块 `heal_module` 自愈成功
- [x] 浏览器实测桌面 1440×900 + 手机 390×844（5 页 × 2 视口）：0 console error / 0 pageerror / 0 失败请求 / 无横向溢出 / 数值与接口一致 / `/m5` 降级横幅消失
- [x] 更新 REQ 验收结果、README / AGENTS 顶部摘要、`docs/CHANGELOG.md`
- [x] 语义化 commit 并 push
