# 需求记录：借鉴极简频域曲率分类器思想升级纳指 ETF 监控（相似 K 线 + V2 极简校验因子）

- 日期：2026-12-30
- 状态：已实现

## 一、用户原始诉求
> 这个可以用到我们的纳指etf监控上吗（附 Miles Cranmer 154 字节 MNIST 分类器截图：`X * gradient(gradient(X))` 二阶曲率 + `fft.irfftn` 低频频域压缩 + 极简线性权重）
> 我觉得你分析的很棒，反正我也看不懂，你把能用上的都用上吧，先写个文档，再开干

## 二、问题根因与现状
1. **相似 K 线匹配（`lib/strategies/kline-analog-core.js`）**：当前相似度主要依赖窗口归一化价格、收益率序列与成交量结构，对「二阶涨跌加速度（曲率拐点）」与「低频主波形骨架（去除高频毛刺噪声）」尚无显式频域表达。
2. **纳指 ETF V2 预判引擎（`lib/etf-v2-factors.js`）**：现有 12 个因子覆盖海外双擎、汇率、溢价走廊、量价四象限与 161130 锚点，但缺少一个基于本地 SQLite 历史日线离线校验的**频域曲率 + 多维特征极简线性校验器**（零依赖、微秒级点积推理、可独立观测与样本外验证）。

## 三、解决方案
1. **新增共享纯算法模块 `lib/strategies/spectral-features.js`（零第三方依赖）**：
   - `secondOrderCurvature(series)`：计算归一化序列的离散二阶差分加权曲率（对应 `X * gradient(gradient(X))`，捕捉加速见顶与减速筑底拐点）。
   - `lowFreqDftSkeleton(series, k)`：计算实数离散傅里叶变换（DFT）前 `k` 个低频谐波（实部 + 虚部），滤除高频毛刺噪音，保留形态主骨架。
   - `extractSpectralVector(series, k)`：组合曲率与低频频域特征，输出 L2 归一化特征向量；提供 `spectralSimilarity(a, b)` 计算余弦相似度。
   - `evalMicroClassifier(features, model)`：纯 JS 极简正则化线性/Logistic 点积分类器（`sigmoid(bias + w · x)`），零依赖、微秒级推理、完全可解释。
2. **升级 1：相似 K 线匹配接入频域曲率维度（`lib/strategies/kline-analog-core.js` & `kline-analog.config.js`）**：
   - 在 `matchDailyAnalogs` 中计算查询窗口与候选历史窗口的 `spectralSimilarity`，以可配置权重融入综合相似度评分（先通过 Walk-forward 离线回测校准最优权重），并在每条匹配结果中输出 `spectralSim` 便于诊断。
3. **升级 2：纳指 ETF V2 新增极简频域曲率校验因子 `spectral_micro_clf`（`lib/etf-v2-factors.config.js` & `lib/etf-v2-factors.js`）**：
   - 基于本地 SQLite `market_bars`（QQQ + 513100 / 513300 / 159509）运行 Walk-forward 样本外离线回测脚本 `scripts/backtest-spectral-etf.js`，拟合 8 维标准化的正则化岭 Logistic 极简权重。
   - 若样本外方向命中率优于基准则以小权重温和平滑介入（严格受组上限约束），并在前端 V2 算法日志中自动透明展示（前端通用渲染 `factorBreakdown`，零硬编码）；若某标的样本不足或无显著超额则自动降级为 `shadow` 观测模式（0 贡献、只展示概率与信号）。
4. **严格零依赖与可回滚**：全部采用原生 JS 数学实现，不引入任何 npm 包；因子开关与频域权重均收敛在单一配置文件中，随时可一键关闭回滚。

## 四、验收结果
1. **相似 K 线匹配 Walk-forward 离线对比（`scripts/backtest-spectral-etf.js`，`spectralWeight = 0.10` vs `0`）**：
   - `QQQ`（261 点）：方向命中率 `50.6% → 51.3%`（+0.7pp），MAE 比 `1.044 → 1.041`
   - `513100`（261 点）：方向命中率 `52.1% → 52.1%`，MAE 比 `1.032 → 1.022`
   - `513300`（261 点）：方向命中率 `47.9% → 48.7%`（+0.8pp），覆盖率 `43.3% → 44.4%`，MAE 比 `1.016 → 1.015`
   - `159509`（141 点）：方向命中率 `47.5% → 49.6%`（+2.1pp），覆盖率 `38.3% → 40.4%`，MAE 比 `1.037 → 1.030`
   - `w = 0.10` 在全部 4 个标的上实现全面帕累托改进，最终锁定 `spectralWeight: 0.10`。
2. **极简频域曲率微分类器 Walk-forward 样本外回测（horizon=1d，8 维特征）**：
   - `513300`（587 OOS）：全量 `52.8% vs 50.3%`（+2.5pp），高置信（|p-0.5|≥0.06，n=159）**59.1%**（+8.8pp）→ `activeWeight: 1.0`，硬上限 ±0.18pp。
   - `159509`（318 OOS）：高置信（n=62）**53.2% vs 50.9%**（+2.3pp）→ `activeWeight: 0.75`，硬上限 ±0.18pp。
   - `513100`（1014 OOS）：`51.5% vs 53.5%`（无显著超额）→ 诚实降级为 `activeWeight: 0.0`（Shadow 观测，仅在 V2 日志展示概率与曲率）。
3. **静态与运行验收**：
   - 全部 6 个新建/改动 JS 经 `node --check` 通过；`node scripts/lint-arch.js` 通过（零新增 `!important` 与硬编码 Hex）。
   - 实盘因子调用 `513100 / 513300 / 159509` 均毫秒级返回有效概率与可读归因日志。
