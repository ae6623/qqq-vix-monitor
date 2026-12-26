# Proposal: 工厂大脑升级——8 工位数据血缘链路图、三 ETF 深度因子、沙盘推演与预警处置中心

- Change ID: `factory-brain-lineage-sim-alerts`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

用户认可新版 Three.js 3D 工厂的视觉质感，但指出当前页面作为“云脑驾驶舱”还过于单薄：
1. 看不到每个工位“抽取了什么数据 → 经过什么公式加工 → 产出了什么字段”的输入输出链路图；
2. 纳指三 ETF 专线数据过于空虚；
3. 无法选择任意起点模块模拟推演全链路计算过程；
4. 顶部告警只给了数字，用户不知道为何预警、也不知如何一键处置。

## 2. 设计决策

1. **真实数据驱动的 3 列 SVG 血缘图**：每个工位在 `lib/factory-state.js` 定义结构化 `lineage`（`inputs` / `transforms` / `outputs`），绑定实时真实数值样本与代码入口；前端用手写原生 SVG 绘制带 Bézier 连线的三列血缘图，零外部依赖、纯语义 Token。
2. **三 ETF 专线直读完整 `kv('etf')` 快照**：把海外基准（QQQ/夜盘/NQ00Y/USDCNH/161130）、V1/V2 预判、因子逐项贡献与 5 日杀溢价全部纳入工位 4 的血缘图与深度因子拆解卡。
3. **零污染 Dry-Run 沙盘推演接口**：`POST /api/ai/factory/simulate` 复用真实的 `buildWorldState` / `evaluateStrategy` / `buildEtfWatchPlan` / `diffFacts`，`persist: false` 绝不污染 SQLite，逐步输出计算公式与前后 diff。
4. **预警归因 + 白名单一键自愈**：按事件类型/dedupKey 生成精准根因与处理步骤，B 类工程陈旧直接调用白名单 `heal_module` 一键刷新自愈，A 类交易告警一键联动 `SiteAiDrawer.ask()` 深度裁决。

## 3. 放弃的方案与理由

- **方案 B：引入 D3 / Mermaid / AntV G6 画数据血缘图**
  - 放弃理由：违反零依赖铁律；手写原生 SVG 三列血缘图代码不足 100 行，主题 Token 适配度与加载速度更优。
- **方案 C：纯前端伪造沙盘推演假数据**
  - 放弃理由：与后端真实策略/哨兵公式脱节；走服务端真实函数 dry-run 才能保证推演结论与实盘哨兵 100% 同源。

## 4. 风险与回滚

- **风险**：新 SVG 与沙盘/预警样式须严格遵守零硬编码 Hex、零 `!important`、移动端 390px 0px 横向溢出。
- **缓解**：所有新 CSS 使用 `var(--c-*)` 语义变量，SVG 血缘图使用 `viewBox` 自适应宽度 + 容器内横向滚动保护；独立 commit 可随时 `git revert`。
