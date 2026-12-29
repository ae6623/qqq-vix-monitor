# OpenSpec Tasks: `fix-qqq-ext-ts-and-161130-gate`

- [x] 更新 `openspec/specs/data-and-cache/spec.md` 中 `161130` `minTurnoverYi` 门槛与 QQQ 扩展时段多源口径
- [x] 在 `lib/etf.js` 修复 `sina_usr_qqq` 时间戳解析（`parseUsExtTimeLabel`）并接入 Webull + StockAnalysis 免登备源
- [x] 在 `lib/etf-v2-factors.config.js` 将 `lof_161130_anchor.minTurnoverYi` 调整为 `0.01`
- [x] 更新 `scripts/test-etf-v2-factors.js` 并运行全量单测 + `lint-arch.js`
- [x] 重启本地服务刷新 `/api/etf?refresh=1` 验证 `qqqExtended.active === true` 且 `lof161130.available === true`
- [x] 补齐 REQ 验收数据、更新 `README.md` / `AGENTS.md`、提交推送并执行 `node scripts/deploy-live.js` 热更新上线
