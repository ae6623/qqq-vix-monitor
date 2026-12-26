# Proposal: 核心缓存多源实时刷新与陈旧修复

- status: 已实现
- change-id: cache-freshness-multisource
- date: 2026-12-26
- req: docs/REQ-2026-12-26-缓存多源实时刷新与陈旧修复.md

## 为什么做

多模块有 30 分钟 TTL 与 scheduler 定时刷新，但唯一上游 Yahoo 返回 403，导致 `leading / cta / commodities / vol-snapshot` 采集持续失败、旧快照长期 stale、AI 自愈反复失败并升级人工关注；同时 `m5-state` 保留独立 Yahoo/FRED 旧链且无周期刷新、情绪指数刷新间隔等于 TTL、历史 `ops:stale:*` 事件恢复后未归档。需要在不新增依赖、不改变前端契约的前提下，把核心行情采集统一收敛到可降级的多源底座并恢复自动刷新、周期保活与自愈。

## 设计决策

1. 在统一数据底座 `lib/data/market-hub.js` 内实现多源提供者与口径校验，各业务模块（含 `lib/m5-state.js`）只调用 `getDailyBars / getMacroSeries`，不各自维护 Yahoo/FRED 解析。
2. 数据源优先级：
   - 美股/ETF：新浪美股日线 → 腾讯美股日线 → Yahoo；
   - 期货：新浪全球期货 → Yahoo；
   - 外汇：腾讯外汇日线 → Yahoo；
   - 波动率指数：CBOE 官方 CSV（Node fetch 直连优先）→ Yahoo/Tencent/Fred；
   - 宏观：FRED（经 `getMacroSeries` 缓存 6h）。
3. 统一标准行 `{date,open,high,low,close,volume}`；历史快照 fallback 只作为降级读取，**不写库、不推进 `updated_at/fetchedAt`**，成功回源才推进缓存时间。
4. 期货类源做最新重叠日收盘一致性校验（偏差 > 20% 拒绝），HG 做美分→美元单位换算，NG 不接入新浪映射；美股/ETF 整数拆股/反向合股历史价前复权折算。
5. `vol-core` 保留 Yahoo spark 为主路径，失败时以 CBOE 日线 + 新浪实时报价构建 `fallback-daily` 降级快照，缺失的分钟量能字段诚实置空。
6. `lib/m5-state.js` 删除独立 Yahoo/FRED 抓取与 raw 写入，改走 `market-hub`；本地 Yahoo 复权原始行日期不早于 hub 最新日期时保留原始复权行，否则使用 hub 收盘；旧 raw 仅作降级读取并按文件新鲜度判 stale。
7. `server/scheduler.js` 新增 M5 状态每 2 分钟 `refreshNow(false)` 后台刷新（启动 15s 后首刷），并将情绪指数刷新间隔由 10 分钟调整为 5 分钟（TTL 10 分钟），避免无访问或单次瞬时失败导致超过陈旧阈值；不改 `lib/db.js`，不触碰并发 Agent 正在修改的模块。
8. `lib/ai/autopilot.js` 在每 10 分钟巡检开始时自动归档已恢复新鲜度的旧 `ops:stale:*` 告警为 `self_healed`（`mode:'auto-recovered'`），避免历史陈旧事件继续占用人工关注列表。

## 放弃的方案

- **只提高 TTL / 放宽 2.5× 告警阈值**：掩盖数据不更新问题，页面继续展示陈旧数据，AI 自愈仍失败；拒绝。
- **仅修 Yahoo 请求头/代理**：本机被网络侧 403，属于单源外部依赖，无法保证部署环境稳定；拒绝。
- **各模块各自补新浪/腾讯解析与 fallback**：重复实现数据源解析、降级与健康度统计，违反单一事实来源与组件化铁律；拒绝。
- **用 FRED VIXCLS 作为波动率主源**：日频且延迟大，缺少 VIX9D/3M/6M 期限结构实时性，仅可作备用；不作为主方案。
- **在 scheduler 增加失败后的短周期重试以替代多源**：根因是上游不可达而非刷新频率不足，且可能放大上游请求；本次只对 M5/情绪做周期保活，根因由多源底座解决。
- **新浪 NG 直接拼接旧序列**：实测新浪 NG（2.339）与旧快照（3.125）口径不一致且比例不恒定，混用会扭曲分析；改为一致性校验拒绝并沿用旧快照。
- **保留 `m5-state` 独立抓取再补 Yahoo 请求头/重试**：会形成第二套日线与 FRED 解析、回退和健康度口径，且旧 raw 文件继续造成假新鲜/假降级；拒绝，统一收敛到 `market-hub`。
- **让 scheduler 调用 `getState(false)` 而非 `refreshNow(false)` 保活 M5**：内存快照未过期时直接返回旧值，不会重建并推进 `kv.updated_at`；拒绝，改为直接重建。
- **前端隐藏 stale 横幅或直接清空告警表**：掩盖事实且丢失审计轨迹；改为真实修复数据源＋旧事件自动归档留痕。

## 风险与回滚

- 风险：新浪/腾讯/CBOE 接口格式或限频变化。应对：每源独立 try/catch、行数/字段/一致性校验、`recordSource` 追踪，失败自动下一源或回退旧快照。
- 风险：多源请求增加首轮耗时。应对：沿用 `mapPool` 并发限流、腾讯串行队列；日线本地 12 小时缓存，多模块共享 `market-hub` single-flight。
- 风险：M5 每 2 分钟重建状态增加本地计算。应对：`buildState` 只读 `market-hub` 12h/6h 缓存，不强制回源，实测启动首刷约 4.6s，常规本地构建毫秒级。
- 回滚：快照 schema 与前端字段不变；回滚需恢复 `lib/data/market-hub.js`、`lib/data/yahoo-ohlc.js`（删除）、`lib/vol-core.js`、`lib/leading.js`、`lib/cta.js`、`lib/commodities.js`、`lib/m5-state.js`、`server/scheduler.js`、`server.js`、`lib/ai/autopilot.js`，并还原本次规范/文档变更。

## 验收

- 离线单测：`test-market-data-fallback.js` 8/8、`test-data-lineage.js` 5/5、`test-cache-init.js` 14/14、`test-ai-autopilot.js` 9/9；`node scripts/lint-arch.js` OK。
- `/api/cache/stats` `moduleSummary {total:38,present:38,fresh:38,missing:[]}`；`/api/ai/overview` `staleCoreModules:[]`、`freshCaches:38/38`，历史 `ops:stale:*` 已自动归档 `self_healed`。
- `/api/state` `stale:false, errors:[]`，`asOf.fred=2026-12-22`，QQQ 680.84 / MA200 686.63；`heal_module` 对 `m5-state / vol-snapshot / leading / cta / commodities` 均 `ok:true, stale:false`。
- 桌面 1440×900 与手机 390×844 对 `/m5 /leading /flows /commodities /vol` 实测：0 console error / 0 pageerror / 0 失败请求 / 无横向溢出，数值与接口一致，`/m5` 不再显示数据源降级横幅。
