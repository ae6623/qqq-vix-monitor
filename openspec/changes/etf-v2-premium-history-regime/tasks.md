# 任务：V2 溢价历史轨迹与条件回归因子

## 文档与规范

- [x] REQ `docs/REQ-2026-12-23-纳指ETF预判V2溢价历史轨迹因子.md` 完成并补实测验收
- [x] `openspec/changes/etf-v2-premium-history-regime/{proposal,tasks}.md` 建立
- [x] 更新 `openspec/specs/data-and-cache/spec.md` V2 因子契约（bjtDate/analyticsItem/regimeKey/clip/clipBounds 与新因子口径）
- [x] 更新 `openspec/specs/components/spec.md` 共享因子展示/算法说明（10 因子与动态裁剪提示）
- [x] 更新 `docs/README.md`、`docs/CHANGELOG.md`、README/AGENTS 顶部 2026-12-23 摘要行

## 实现（不修改 V1）

- [x] `lib/etf-v2-factors.config.js` 增加 `premium_history_regime` 配置与子信号参数
- [x] `lib/etf-v2-engine.js` 通用扩展：`bjtDate`、`analyticsItem`、`regimeKey`、数组/对象 `clip`、`clipBounds`
- [x] `lib/etf-v2-factors.js` 注册 `premium_history_regime` 纯函数（无前视历史、相似次日漂移、5 日斜率、live IOPV 超调、降权与 meta）
- [x] `lib/etf.js` V2 调用传入 `bjtDate`（V1 不变）
- [x] `public/site-forecast.js` 更新共享静态说明为 10 因子与动态裁剪边界提示

## 测试与验收

- [x] 扩充 `scripts/test-etf-v2-factors.js`：配置/注册、过热 vs 超跌方向、live 冲高 vs 急跌方向、低样本衰减、低历史置信度、IOPV 缺失不造假、无前视过滤、独立权重/拆解闭合
- [x] `node --check` 与单测全部通过
- [x] 隔离端口起服务，`/api/health` 200，`/api/etf` V2 含新因子拆解且旧字段/V1 不变
- [x] Playwright 桌面 1440×900 + 手机 390×844 实测旧页与主题页：console/pageerror 0、无横向溢出、新因子行可见
- [x] 发布门槛 G1–G8 自检，语义化 commit 并 push origin main（不 force、不跳 hook）
