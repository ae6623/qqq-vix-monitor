# 美债基差套利监控修复与 QQQ 结论高亮

- 状态：已实现

## 为什么做

`/buybacks` 的「美债基差套利利差对纳指（QQQ）影响监控」卡片中 CFTC 10Y 净头寸与 MOVE 指数为空，底部缺少明确的 QQQ 多空结论。

## 根因

- CFTC Socrata API 返回 403（本地和生产均是），`institutional.cot` 为空。
- `lib/buybacks.js` 读取字段名错误（`levNetK/levPct/name` vs 实际 `lfNet/lfPct1y/label`）。
- MOVE 在流动性 `credit` 分组而非 `rows`；SOFR−IORB 实际 key 为 `sofr_iorb`。

## 方案

- 新增 `lib/cftc.js` 解析 CFTC 官方年度 ZIP（主源）+ Socrata（兜底），缓存 1 小时；机构页和回购页共用。
- `basisTrade` 跨全部流动性分组找 MOVE/SOFR-IORB，缺失时用 CNBC 报价 / FRED 现场兜底。
- 增加 `basisTrade.conclusion`（利多 QQQ / 利空 QQQ / 中性观察）并在卡片底部高亮渲染。

## 放弃的方案

- **放弃只在 buybacks 里再写一套 CFTC 抓取**：机构页同样使用 CFTC，抽到 `lib/cftc.js` 避免两处逻辑分叉。
- **放弃继续修 Socrata 查询参数**：403 是平台侧拒绝，非参数问题，只能不用它当主源。
- **放弃在前端根据展示值临时判断多空**：结论依赖百分位与阈值，放服务端便于复用与审计。

## 风险与回滚

- CFTC 官方 ZIP 约 700KB/年，仅 1 小时一次内存缓存，频率低；失败回退 Socrata 与旧缓存。
- 回滚：删除 `lib/cftc.js`、还原 `lib/buybacks.js`、`lib/institutional.js` 及前端结论节点即可。

## 验收

- `/api/buybacks` 的 `basisTrade.items` 4 项均有值，`conclusion.signal` 为利多/利空/观察之一。
- `/buybacks` 页面结论条高亮显示，无 console error，桌面/移动无横向溢出。
