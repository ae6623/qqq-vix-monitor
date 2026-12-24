# Tasks: strategy-backtest-lab

## 1. 文档与配置
- [x] 创建 `docs/REQ-2026-12-24-策略与风控多策略回测与实盘加减仓引擎.md`
- [x] 创建 `openspec/changes/strategy-backtest-lab/{proposal,tasks}.md`
- [x] 新增 `lib/strategy-lab.config.js`（9 分组 20 套策略 + 引擎常量）
- [x] `public/site-config.js`：`RAILS['/m5']` 第 2 位插入 `['策略回测', '#m5StrategyLab', '...']`，`ANALYTICS_MODULES.m5StrategyLab`

## 2. 服务端引擎
- [x] 新增 `lib/strategy-lab.js`：日线多源采集链 + SQLite/MemCache 缓存（bars 12h / snapshot 30m）
- [x] 指标计算（SMA/EMA/Wilder RSI/Connors RSI/布林/MACD/vol20）
- [x] 统一回测器（防前视、确认天数、周频、MA200 多头保护、逐年/样本外）
- [x] 实盘命中区间分类（7 档）+ 触发价反推 + `buildActionSummary`
- [x] `server/routes/vol-m5-api.js` 新增 `GET /api/strategy-lab`
- [x] `server/scheduler.js` 启动预热 + 30 分钟刷新

## 3. 前端共享组件与挂载
- [x] 新增 `public/strategy-lab.js`（`window.SiteStrategyLab.render`，区域 A/B/C，全转义）
- [x] 新增 `public/strategy-lab.css`（`--sl-*` token，默认暗色 + 5 主题，桌面/手机）
- [x] `public/index.html` 插入 `#m5StrategyLab`（模块 2，`#pulse` 后 `#m5VolAlerts` 前）
- [x] `server/html-shell.js` 注入 `strategy-lab.css` / `strategy-lab.js`
- [x] `public/app.js` 接入 `loadStrategyLab`（首屏 / 刷新 / 30 分钟）

## 4. 测试与验收
- [x] 新增 `scripts/test-strategy-lab.js` 并全部通过
- [x] `node server.js` 冒烟 `/api/health`、`/api/strategy-lab`
- [x] Playwright 桌面 1440×900 / 手机 390×844（暗色 + editorial）：0 error、无横向溢出、切换/筛选/展开交互正常
- [x] 实测数字回填 REQ

## 5. 规范与收尾
- [x] 更新 `openspec/specs/data-and-cache/spec.md`、`ui-layout/spec.md`、`components/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md` 详细记录、`docs/README.md` 索引
- [x] 勾选本 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
