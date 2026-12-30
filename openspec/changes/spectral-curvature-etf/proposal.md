# Proposal: spectral-curvature-etf

- 状态：已实现
- 需求文档：`docs/REQ-2026-12-30-spectral-curvature-etf.md`

## 为什么做
借鉴极简频域曲率分类器（二阶导曲率 `X * gradient(gradient(X))` + 低频 DFT 骨架过滤高频噪声 + 极简线性点积推理）的数学先验，在不引入任何第三方依赖的前提下，增强：
1. 相似 K 线匹配的形态去噪与拐点识别能力；
2. 纳指 ETF V2 预判引擎的频域曲率微分类器校验能力（自动通过 `factorBreakdown` 进入前端 V2 日志）。

## 设计决策
- 数学变换全部封装在单一共享模块 `lib/strategies/spectral-features.js`，供相似 K 线、ETF V2 与离线回测脚本共同复用。
- 相似 K 线匹配新增可配置权重 `spectralWeight`（经 Walk-forward 回测验证不劣化覆盖率与 MAE）。
- ETF V2 新增因子 `spectral_micro_clf`，遵循 `lib/etf-v2-factors.config.js` 扩展约定，无需改前端代码即可在 V2 横向三标的算法日志中展示详细贡献与概率。

## 放弃的方案及理由
1. **放弃引入 Python / NumPy / ONNX / TensorFlow.js**：违反仓库零第三方依赖与「clone 即跑」原则，且运维复杂度高；窗口长度 20~60 的低频 DFT 在原生 JS 中耗时 < 0.05ms，无需外部库。
2. **放弃把权重硬压缩成 ASCII 字节串（如 154 字节）**：金融模型强调可审计与可解释性，明文保存 8~10 个浮点权重可读性远高于字节混淆，且体积仅 ~200B。
3. **放弃直接用黑盒分类器替代 V2 现有因子体系**：市场结构非平稳，保留原有可解释物理因子（海外双擎、汇率、溢价走廊、量价），新分类器仅作为低权重/Shadow 校验因子并接受样本外回测约束。

## 风险与回滚
- 风险：频域特征权重过高可能改变既有相似 K 线匹配列表；微分类器在极端单边市可能滞后。
- 控制：Walk-forward 样本外回测验证后再定权重；微分类器单日贡献硬上限 ±0.25pp（或在无显著 OOS 优势时仅走 Shadow 0 贡献）。
- 回滚：在 `kline-analog.config.js` 将 `spectralWeight` 置 `0`、在 `etf-v2-factors.config.js` 将 `spectral_micro_clf.enabled` 置 `false` 即可零风险回退。
