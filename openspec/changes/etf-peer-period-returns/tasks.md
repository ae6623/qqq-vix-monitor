# 任务清单：etf-peer-period-returns

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 抽取 `lib/tencent-kline.js` 共享腾讯日 K 串行队列并对接 `lib/etf.js`
- [x] 改造 `lib/etf-peers.js`：周期基准计算、kv 周期缓存、`chg1wPct/chg1mPct/chgYtdPct/periodBase` 字段、失败降级
- [x] 更新 `public/etf-peers.js`：12 列（日内/周内/月内/今年涨幅）、排序、缺失显示 `—`、签名、口径脚注
- [x] 更新 `public/etf-peers.css`：表格最小宽度适配 12 列
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（新缓存 TTL + 周期涨幅口径）与 `openspec/specs/etf-themed/spec.md`
- [x] 重启服务，API 校验周期字段与日 K 基准计算一致
- [x] Playwright 验收：旧页 + V1–V5 × 桌面/手机，新列数值/排序、console error 0、无横向溢出、对比度 ≥ 4.5
- [x] 补 REQ 验收结果、勾选 tasks、proposal 状态改已实现、更新 README/AGENTS 更新说明
- [x] 提交并 push main
