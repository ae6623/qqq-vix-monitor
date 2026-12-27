# Tasks: `layout-registry-m5-order`

## Phase 1：修复与防回归
- [x] `lib/layout-registry.js` 的 `m5` 默认 `modules` 顺序改为 `pulse` → `m5ChandongSignal` → `m5RetreatRadar` → `m5StrategyLab` …
- [x] `scripts/test-retreat-radar.js` 增加布局注册表默认顺序断言
- [x] 同步 `openspec/specs/ui-layout/spec.md` 三处顺序一致性约束

## Phase 2：验证与归档
- [x] 本地 `node scripts/test-retreat-radar.js`、`node scripts/lint-arch.js` 通过
- [x] 本地与线上浏览器实测 `/m5` 顺序为 ① pulse → ② m5ChandongSignal → ③ m5RetreatRadar，0 error / 0 溢出
- [x] 回填 REQ 验收数据，更新 README / AGENTS / CHANGELOG，提交推送并部署验证
