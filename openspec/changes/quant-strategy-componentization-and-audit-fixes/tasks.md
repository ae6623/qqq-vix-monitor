# Tasks: quant-strategy-componentization-and-audit-fixes

## 阶段 0：文档与规范准备
- [x] 拉取最新主干并盘点全站策略与离线测试矩阵
- [x] 编写需求文档 `docs/REQ-2026-12-26-全站策略组件化补齐与量化算法优化.md`
- [x] 编写 OpenSpec `proposal.md` 与 `tasks.md`

## 阶段 1：共享底座抽取
- [x] 新增 `lib/strategies/indicators.js`（全站唯一 SMA/EMA/Wilder RSI/Wilder ATR/Bollinger/KDJ/年化波动率/Pearson/分位数/Z-Score/反解触发价）
- [x] 新增 `lib/strategies/macro-thresholds.js`（统一 `SOFR-IORB`、`HY_OAS`、`MOVE`、`VIX/VXN/VVIX`、`NET_LIQ` 阈值）
- [x] 扩展 `lib/strategies/contract.js` 支持 `category`（`quant | macro | thematic`），保持信封 100% 向后兼容

## 阶段 2：Phase A — P0 与核心 P1 量化缺陷修复（不动 ETF V1）
- [x] 修复 `lib/buybacks.js` 美债基差套利 `crowdedShort` 分位反转 + 5 年 `Net % OI` 归一化 + 长端 90 日占比
- [x] 修复 `lib/etf-v2-factors.js` & `lib/etf-v2-engine.js`：`oversold_rebound` 严格读 `T-1` `daily.retPrev`、精确复利溢价预测、无偏样本标准差 `N-1`、清理死引用
- [x] 修复 `lib/strategies/qqq-top3-core.js`：`computeNextTriggers`/`checkNextTrigger`/`buildRegime` 对齐 v8 四档阶梯引擎，清理 v7 死常量与旧文案
- [x] 修复 `lib/strategies/strategy-lab.js` & `lib/strategy-lab.config.js` & `lib/strategy-lab.js`：Connors `RSI(1)` 升级 `RSI(2)`、回测计入交易费/融资息/融券费与 CAGR·Sharpe·Calmar、修复周频周中泄漏、修正 R1 文档
- [x] 修复 `lib/chandong-engine.js` & `lib/chandong-breadth.js`：`netForce` 对数收益率尺度不变化、`backtestSignals` 卖信号方向收益、SPX 代理篮子升级 11 行业 ETF 解耦 NDX、TV 历史落库、McClellan 防零点漂移
- [x] 修复 `lib/vol-core.js`（`VXN − QQQ_RV20` & `VIX − SPY_RV20` + `VVIX` 入分）、`lib/cta.js`（风险/避险资产方向分离 + Wilder ATR + $O(N)$ 波动率）、`lib/leading.js`（SOXL 3× 复利 + 5 日累计领先相关 + Mag7 去重 MU）
- [x] 修复 `lib/m5-state.js` & `lib/strategies/m5-tier.js`（共享 Wilder RSI + `qqqEquivalentBeta`）、`lib/etf-projection.js`（`zIto` 纳入正向收缩漂移）、`lib/etf.js`（`buildEtfVerdict` 停牌过滤 + 走廊归一，严禁触碰 V1）
- [x] 修复 `lib/liquidity.js`（统一阈值 + `±$40B` 死区）、`lib/fed.js`（萨姆规则 + 月频专用统计）、`lib/commodities.js`（有符号净分 + 3-2-1 裂解入分 + 对数比率 Z-score）、`lib/cftc-speculative.js`（`Net % OI` + Post-2023 股指分位）、`lib/institutional.js`（`ΔNet/OI` 归一化 + 修复标普文案）、`lib/lihuo.js`（`AVGO` 替换未上市 `ANT` + 统一五行雷达口径）

## 阶段 3：Phase B — 全站策略组件化补齐（13 → 26）
- [x] 新增 `lib/strategies/etf-extras.js`（注册 `etf_peers_projection`、`etf_kill5d_prob`、`etf_4d_verdict`）
- [x] 新增 `lib/strategies/market-regimes.js`（注册 `vol_regime_verdict`、`leading_qqq_4d`、`cftc_speculative_pos`、`inst_attitude_4d`）
- [x] 新增 `lib/strategies/macro-rates.js`（注册 `liquidity_lens_rating`、`fed_policy_path`、`treasury_buybacks_4d`、`treasury_basis_trade`、`commodities_macro_4d`、`lihuo_wuxing_verdict`）
- [x] 更新 `lib/strategies/index.js` 注册全站 26 个策略组件，并为页脚策略说明支持全 Tab 分组浏览

## 阶段 4：测试、验证与归档
- [x] 更新并跑通全量离线单测（`test-strategies.js` 及全部 13 个 `scripts/test-*.js`）与 `node scripts/lint-arch.js`
- [x] 启动本地服务实测 `/api/health`、`/api/strategies`、`/api/strategies/evaluate` 及核心改动接口
- [x] 浏览器实测改动页面（1440×900 & 390×844，0 console error / 0 pageerror / 0 横向溢出，验证策略说明弹层 26 策略展示）
- [x] 勾选完成 OpenSpec、回填 REQ 验收数据、同步 `openspec/specs/`、`README.md`、`AGENTS.md` 并语义化提交推送
