# OpenSpec Tasks: `fix-etf-v2-preopen-live-and-513300-bias`

## Phase 1：规范同步
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 同步警示区下跌日阻尼、`peerSpreadCorridor` 参数与 `volume_turnover_regime` 前置时段 Layer A 回退口径

## Phase 2：服务端配置与因子修复
- [x] 在 `lib/etf-v2-factors.config.js` 补充 `warnDownDayDamp: 0.45`，调整 `peerSpreadCorridor` 为 `reversionSpeed1d: 0.12`、`maxAdjPp: 0.22`
- [x] 在 `lib/etf-v2-factors.js` 修复 `premium_corridor_reversion` 警示区下跌日阻尼（消除与天花板边界倒挂）
- [x] 在 `lib/etf-v2-factors.js` 修复 `volume_turnover_regime` 的 `live` 前置时段（`off_session / pending_resume / early_session`）回退沿用 Layer A，保持 `halted / zero_turnover` 安全归零

## Phase 3：单测、架构门禁与实盘验证
- [x] 更新并扩展 `scripts/test-etf-v2-factors.js`（修复 15 因子基线断言 + 覆盖 3 项新回归场景），确保全绿
- [x] 运行 `node scripts/validate-etf-v2-corridor.js` 与 `node scripts/lint-arch.js` 全绿
- [x] 重启/刷新本地服务验证 `/api/health` 与 `/api/etf?refresh=1`，确认盘前 `live` 与 `close` 零跳变且 513300 偏置收敛
- [x] 浏览器实测 `/etf`（1440×900 与 390×844）确认 0 console error / 0 pageerror / 0 横向溢出且页面数值与接口一致

## Phase 4：文档闭环与提交推送
- [x] 补齐 `docs/REQ-2026-12-29-修复ETF-V2盘前实时预判跳水与华夏下跌日过度看空.md` 实测验收数据，状态置为「已实现」
- [x] 更新 `openspec/changes/fix-etf-v2-preopen-live-and-513300-bias/proposal.md` 状态为「已实现」并勾选全部 tasks
- [x] 同步 `README.md` 与 `AGENTS.md` 更新说明行（2026-12-29 单行），按单一改动语义化提交并推送
