# 任务清单：etf-15min-clock-refresh

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] `lib/etf.js`：TTL 改 15 分钟并导出 `TTL_MS`
- [x] 新增 `lib/schedule.js`：整刻对齐调度辅助（`nextAlignedDelay` / `scheduleAligned`）
- [x] `server.js`：ETF 定时刷新改为 15 分钟整点对齐递归调度
- [x] `public/etf.js`：整刻对齐自动刷新、stale 重试、`LIVE · 15 分钟更新` 状态文案
- [x] `public/etf.html`：页脚缓存/更新频率文案同步
- [x] 更新 `openspec/specs/data-and-cache/spec.md`、`openspec/specs/ui-layout/spec.md`
- [x] 更新 README / AGENTS 更新说明倒序表与 docs/README 索引
- [x] 验收：调度公式单测、`node --check`、服务端 `/api/etf` 冒烟、浏览器桌面+手机双视口
- [x] 提交并 push main
