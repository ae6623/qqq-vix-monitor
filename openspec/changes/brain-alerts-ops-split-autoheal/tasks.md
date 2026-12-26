# Tasks: brain-alerts-ops-split-autoheal

## 1. 服务端全自动拉新自愈与数据分离
- [x] `lib/ai/autopilot.js`：新增 `triggerProactiveAutoHeal(world, opts)` 与 `getAutoHealState()`（Single-Flight + 5 分钟单模块冷却），巡检发现陈旧模块立即自动后台拉新并归档
- [x] `server/scheduler.js`：首次 AI 心跳延迟至 `65s` 避开冷启动预热窗口误报
- [x] `lib/factory-state.js` & `server/routes/ai-api.js`：分离 `marketEventAlerts` / `opsAlerts`，接入 `opsAutoHeal` 状态，页面访问检测到陈旧缓存自动后台触发拉新

## 2. 前端双模块彻底拆分
- [x] `public/factory.html` & `public/factory.js` & `public/factory.css`：拆分为独立「大盘指标预警中心（`#facAlertsSection`）」与「技术链路与全自动自愈中心（`#facOpsSection`）」，技术运维区只放 `ops`、顶部展示全自动拉新状态、历史已自愈默认折叠收纳（0 `!important`、0 硬编码 Hex、0 重复 `esc()`）
- [x] `public/site-config.js`：`RAILS['/factory']` 与 `ANALYTICS_MODULES` 登记 `#facOpsSection`

## 3. 测试、截图验收与文档同步
- [x] 运行 `lint-arch.js`、`test-ai-autopilot.js`、`test-indicator-brain.js`、`test-cio-desk.js`、`test-quant-radar.js`
- [x] Playwright 多视口实测 `/factory`（1440×900 / 2560×1440 / 390×844）并截图目视验收两个独立模块分离效果
- [x] 更新 REQ 实测数据、勾选 tasks、proposal 置已实现、同步 `README.md` 与 `AGENTS.md`，语义化提交并 push
