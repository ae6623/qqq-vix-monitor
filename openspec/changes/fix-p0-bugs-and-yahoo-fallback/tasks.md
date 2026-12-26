# Tasks: fix-p0-bugs-and-yahoo-fallback

## 1. P0 真 Bug 修复
- [x] 修复 `lib/data/fact-snapshot.js`、`lib/ai/brain/chains.js`、`lib/ai/brain/alerts.js`、`lib/ai/indicator-brain.js` 解包 `rally-driver-v1`（`snapshot.windows`）与 `chandong-sym-QQQ`（`payload`）
- [x] 修复 `lib/qqq-top3-strategy.js` 中 `sims[k].signalArr[last]` / `ind.ma.ma20[last]` 下标误用（改 `n - 1`）

## 2. P1 五大 Tab 去 Yahoo 单点拦截升级
- [x] 增强 `lib/data/market-hub.js`：`DX-Y.NYB` 失败回退 FRED `DTWEXBGS`，`ZB=F` 失败回退 `TLT` 代理
- [x] `lib/institutional.js`、`lib/fed.js`、`lib/buybacks.js` 美股日线统一改走 `marketHub.getDailyBars()`，`fed.js` 中 `ZQ=F` 失败走 FRED 短端兜底
- [x] `lib/liquidity.js`：`fetchDxy()` 失败回退 FRED `DTWEXBGS`，`JPY=X`/`QQQ`/`NVDA`/`GOOGL`/`ORCL` 优先走 `marketHub.getDailyBars()`

## 3. 回归验证与文档同步
- [x] 运行 `lint-arch.js`、`test-qqq-top3-strategy.js`、`test-indicator-brain.js`、`test-cio-desk.js`、`test-quant-radar.js`、`test-ai-autopilot.js` 及实盘接口刷新冒烟验证
- [x] 填写 REQ 实测数据、勾选 tasks、proposal 置已实现并提交
