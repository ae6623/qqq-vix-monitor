# Tasks: 纳指 ETF 实时预判历史 V1 / V2 增加半点位

## 阶段 1：文档与规范

- [x] 编写 `docs/REQ-2026-12-22-纳指ETF实时预判历史半点位.md`
- [x] 编写 `openspec/changes/etf-live-history-halfhour/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 实时历史槽位与半点规则
- [x] 更新 `openspec/specs/components/spec.md` 共享槽位工具与图表展示规则

## 阶段 2：服务端采集与存储

- [x] `lib/etf.js` 新增 `LIVE_HISTORY_SLOTS` 与槽位时钟/标签辅助
- [x] V1 实时历史支持整点/半点槽位采集、15 点回退、旧快照补槽与输出
- [x] V2 实时历史支持整点/半点槽位采集、15 点回退、旧快照补槽与输出，保持独立 KV

## 阶段 3：前端共享工具与展示

- [x] `public/site-config.js` 暴露 `FORECAST_HISTORY_SLOTS` / `forecastSlotMinutes` / `forecastSlotLabel`
- [x] `public/site-forecast.js` 接入共享槽位排序、标签、摘要与空态文案，窄屏横轴标签抽稀
- [x] `public/etf-diff.js` 接入共享槽位排序与标签，密集点位标注抽稀并更新说明文案

## 阶段 4：验证与收尾

- [x] `node --check` 检查改动脚本
- [x] 重启服务，`/api/health` 200，`/api/etf` 的 `forecast.liveHistory.hours` 与 `forecastV2.liveHistory.hours` 均为 11 槽
- [x] 用带半点历史的数据在真实浏览器验证 `/etf` 与 `/etf/briefing`（V3）桌面 1440×900 + 手机 390×844：0 console error / pageerror / 失败请求、无横向溢出、图表/悬停正常
- [x] 更新 REQ 验收结果、proposal 状态、`docs/README.md`、`README.md` 与 `AGENTS.md` 当日摘要
- [x] 提交并推送
