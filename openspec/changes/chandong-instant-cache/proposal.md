# 量化买卖点首屏缓存与秒开

- 状态：已实现
- 日期：2026-12-25

## 为什么做

用户打开策略与风控 Tab 时仍看到「量化买卖点加载中… 正在读取 QQQ 周 / 日 / 30F 行情并计算…」，质疑没有缓存。实际单票 QQQ 快照已命中 LRU/SQLite（约 3ms），但接口被大盘广度 30 分钟过期后的同步刷新（TradingView 超时 3.2s + 代理日线）阻塞；此外定时刷新 `inflight` 期间普通请求会等待回源，前端也没有跨刷新页面保留的快照。

## 设计决策

1. **首屏接口与广度刷新解耦**：`getChandongBreadth` 新增 `allowStale`，普通 `/api/chandong` 在存在旧广度缓存时立即返回旧值并在后台刷新；`force` 仍严格等待，保持「强制刷新」语义。
2. **单票 stale-while-revalidate**：缓存过期但已有后台 `inflight` 刷新时，非强制 `getChandong` 直接返回旧快照，不重复等待上游。
3. **前端 localStorage 快照**：`public/app.js` 持久化最近一次有效单票快照（`chandong-snapshot-v1`），`loadChandong` 先画本地快照再拉网络，失败回退本地并标 stale；仅保存 `available !== false` 的结果，任何存储异常静默忽略。
4. **不修改 TTL 与缓存键**：仍为单票 15 分钟 / 广度 30 分钟，仅改变过期瞬间的返回策略。

## 放弃的方案

- **放弃把单票 TTL 改成永久/大幅加长**：行情会陈旧，且规范要求明确 TTL；问题在阻塞而非缓存时长。
- **放弃前端只等接口、不做本地快照**：即使后端毫秒返回，首屏仍会闪一下加载占位；本地快照可覆盖服务端冷启动/真慢回源场景。
- **放弃直接去掉 HTML 里的「加载中」占位**：首次访问无任何缓存时仍需要加载提示，不能伪装空白。
- **放弃让 `/api/chandong` 去掉广度字段**：前端已有定锚条，需要保留数据；采用旧值先返 + 后台刷新即可。

## 风险与回滚

- 风险：旧广度快照最多比当前晚 30 分钟显示，后台刷新完成后下一次请求更新；响应标 `refreshing: true` 便于诊断。
- 风险：localStorage 写入异常（隐私模式/配额）不影响主流程，已 try/catch。
- 回滚：回退本次 commit 即可恢复同步等待与纯内存缓存。

## 影响文件

- `lib/chandong.js`
- `lib/chandong-breadth.js`
- `server/routes/vol-m5-api.js`
- `public/app.js`
- `docs/REQ-2026-12-25-量化买卖点首屏缓存.md`、`docs/CHANGELOG.md`
- `openspec/changes/chandong-instant-cache/*`、`openspec/specs/{components,data-and-cache}/spec.md`
- `README.md`、`AGENTS.md` 更新说明行
