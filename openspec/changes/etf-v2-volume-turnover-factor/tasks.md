# Tasks: etf-v2-volume-turnover-factor

## 1. 建档
- [x] 创建 `docs/REQ-2026-12-23-纳指ETF预判V2成交额与盘中量价拟合因子.md`
- [x] 创建 `openspec/changes/etf-v2-volume-turnover-factor/{proposal,tasks}.md`

## 2. 配置与实现
- [x] `lib/etf-v2-factors.config.js` 增加 `GROUP_CAPS.volume_flow` 与 `volume_turnover_regime`
- [x] `lib/etf-v2-factors.js` 实现 Layer A 量价四象限/天量拥挤/量能趋势、Layer B `paceCurve` / `paceRatio` / `burst15m` 与安全门控并导出 `paceCurve`
- [x] `lib/etf-v2-engine.js` 构建 `volumeByCode` 上下文并在 sceneCtx 注入
- [x] `lib/etf.js` 复用 `etf-intraday-ticks-v2` 上一 15 分钟成交额并传入 V2 上下文，零新增上游请求
- [x] `public/site-forecast.js` 透出 `volume_turnover_regime` 白话依据（通用 factorBreakdown 渲染）

## 3. 测试与验收
- [x] 单测覆盖缩量上涨/放量大跌/缩量下跌/天量拥挤、U 型曲线常规/复牌、天花板分流、停牌/零成交门控、`groupCaps.volume_flow` 封顶
- [x] 用 `data/backup-live/dashboard-online-20261223.db` 跑三日回放并记录误差变化
- [x] 重启 `node server.js`，`/api/health` 与 `/api/etf?refresh=1` 冒烟
- [x] Playwright 实测旧页与 5 主题页 × 桌面/手机视口 0 error / 0px 溢出（不跑全量 verify-ui.js）

## 4. 文档与收尾
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/components/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 单行摘要、`docs/CHANGELOG.md`、`docs/README.md`
- [ ] `git status` 检查无运行时产物，语义化 commit 并 push main
