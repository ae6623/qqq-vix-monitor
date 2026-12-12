# 任务：跨境流动性与财政期限调节两块

## 阶段一：数据源

- [x] `fetchEuribor()` 接东财 `RPT_IMP_INTRESTRATEN`（EUR / 203）
- [x] 接入 FRED `DGS3MO`、`DGS10`，与 EURIBOR 同日配对
- [x] `fetchBuybacks()` 走财政部 experimental API，带公开只读头
- [x] `fetchTaws10y()` 走 TA_WS，按 `type=Note` + 10Y 期限过滤
- [x] `curlGet()` 支持自定义请求头
- [x] FRED 加 4 路并发闸门，修复成批超时

## 阶段二：组装

- [x] `snapshot.cross`：EURIBOR、欧美 3M 利差、便利收益状态行
- [x] `snapshot.fiscal`：Buyback 规模 / 期限分布 / Tail / Indirect
- [x] Tail 用 DGS10 收盘近似 WI 并标注
- [x] 单源失败隔离，不影响核心表与 stale 兜底

## 阶段三：前端

- [x] 顶部两张卡片（跨境 / 财政），行序与列口径按参考图
- [x] 文本行支持 `latestText/prevText`，数值行支持 `digits`
- [x] 红涨绿跌（涨 #f87171、跌 #34d399）
- [x] 删除 `.liq-wrap` 的 1100px 覆盖，宽度与其余两页统一
- [x] 展开图加十字线 + 读数浮层（rAF、rect 缓存、touchmove）
- [x] 展开解读新增「对 QQQ 的影响」，按变化方向切换文案

## 阶段四：验收与沉淀

- [x] `/api/liquidity?refresh=1` 返回 10 行核心数据 + cross/fiscal，`errors: []`
- [x] 1440 视口三卡等宽、390 视口无横向溢出
- [x] 鼠标悬停出现浮层，控制台 0 error
- [x] 更新 `openspec/specs/ui-layout/spec.md`（区块顺序、宽度、悬停、QQQ）
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（TTL 与上游约定）
- [x] 写 `docs/REQ-2026-12-12-跨境流动性与财政期限调节.md`
- [x] 更新 `docs/README.md` 索引
