# Tasks: spectral-curvature-etf

## 阶段一：文档与共享数学底座
- [x] 编写需求文档 `docs/REQ-2026-12-30-spectral-curvature-etf.md`
- [x] 编写 OpenSpec `proposal.md` 与 `tasks.md`
- [x] 实现零依赖共享模块 `lib/strategies/spectral-features.js`（二阶曲率、低频 DFT 骨架、余弦相似度、极简线性 Logistic 分类器）

## 阶段二：离线 Walk-forward 回测与校准
- [x] 编写离线回测脚本 `scripts/backtest-spectral-etf.js`（基于本地 SQLite `market_bars`）
- [x] 实测对比：基线相似 K 线 vs 频域曲率增强相似 K 线（QQQ + 513100/513300/159509），锁定最优权重 `spectralWeight = 0.10`
- [x] 实测 Walk-forward 样本外极简频域曲率分类器胜率与权重校准

## 阶段三：接入相似 K 线与 ETF V2 引擎
- [x] 在 `lib/strategies/kline-analog.config.js` 与 `lib/strategies/kline-analog-core.js` 接入频域曲率相似度与 `sSpec` 诊断字段
- [x] 在 `lib/etf-v2-factors.config.js` 与 `lib/etf-v2-factors.js` 注册 `spectral_micro_clf` 因子（经 `factorBreakdown` 自动进入前端 V2 算法日志）

## 阶段四：验证、文档收尾与热部署
- [x] 运行离线单测、`node scripts/lint-arch.js` 与 `node scripts/backtest-spectral-etf.js`
- [x] 补齐 REQ 验收实测数据、勾选 tasks、更新 proposal 状态
- [x] 提交推送并执行 Watchdog 热更新部署，验证线上 `/api/version`、`/api/etf`、`/etf`
