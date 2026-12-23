# 任务：ETF V2 溢价走廊与杀溢价回归专版

## 阶段一：文档与配置
- [x] 创建 `docs/REQ-2026-12-23-纳指ETF预判V2溢价走廊回归专版.md`（原始诉求/根因/方案/验收）
- [x] 创建 `openspec/changes/etf-v2-premium-corridor/{proposal,tasks}.md`（含放弃方案与回滚）
- [x] `lib/etf-v2-factors.config.js` 新增 `premiumCorridors` / `peerSpreadCorridor` 单一来源配置
- [x] 新增启用因子 `high_premium_beta` / `premium_corridor_reversion` / `peer_spread_100_300`，旧 `premium_structure_ou` / `premium_history_regime` 默认关闭

## 阶段二：引擎与因子实现
- [x] `lib/etf-v2-engine.js` 抽出 `resolvePremiumInfo`，严格 `iopvSource === 'eastmoney'`，IOPV 缺失仅回退静态溢价
- [x] `corridorDriverPct` / `effectiveBeta` / `rawEst` / `premiumAlert` 输出，保留 161130 0.34/0.45、组上限、pendingResume/停牌锁定
- [x] `lib/etf-v2-factors.js` 实现高溢价钝化 Beta、天花板/警示/扩张/修复走廊（下跌日 ×0.35）、国泰-华夏价差因子；`fx_usdcny` 与 Beta 贡献闭合
- [x] 旧 `premium_history_regime` IOPV 判定同步严格化

## 阶段三：共享前端
- [x] `public/site-forecast.js` 状态条与表格单元格渲染 `触XX%天花板·防杀溢价` 胶囊，title 带历史回落概率
- [x] `public/site-forecast.css` 新增 `.sfc-ver-chip.corridor-warn` / `.sfc-corridor-pill`，只用 `--sfc-*` token
- [x] 更新 `V2_DESC` / 节点标题 / metaTxt / 算法说明（走廊模型、新因子、161130 0.34/0.45、旧因子默认关闭）
- [x] `public/etf-review.js` 标签与 `β_eff` / 天花板提示同步

## 阶段四：测试与验收
- [x] `scripts/test-etf-v2-factors.js` 扩展走廊/正交/价差/胶囊测试并通过 35/35
- [x] 新增 `scripts/validate-etf-v2-corridor.js` 并跑通 120 日走廊校验
- [x] `node scripts/replay-etf-v2-fix.js` 完成三日同口径 MAE 回放并记录
- [x] 重启 `node server.js`，`/api/health` 与 `/api/etf?refresh=1` 200 冒烟，新字段与快照一致
- [x] Playwright 实测旧页 `/etf?theme=default` + 五主题页 × 1440×900/390×844：12/12 通过、0 error/0px 溢出、折叠交互正常（未跑全量 `verify-ui.js`）

## 阶段五：规范与收尾
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（正交输入、走廊配置/因子、premiumAlert 字段）
- [x] 更新 `openspec/specs/components/spec.md`（V2 因子拆解/警示胶囊/token 约束与算法说明）
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-23 单行摘要与 `docs/CHANGELOG.md` 详细记录、`docs/README.md` 索引
- [x] `git status` 检查无运行时产物，语义化 commit 并 push main
