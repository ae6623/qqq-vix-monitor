# Tasks: 工厂大脑升级——8 工位数据血缘链路图、三 ETF 深度因子、沙盘推演与预警处置中心

## 阶段一：后端血缘模型、三 ETF 深度拆解、沙盘推演与预警诊断
- [x] `lib/factory-state.js`：为 8 大工位补齐结构化 `lineage`（输入 → 加工算子/公式 → 输出，含实时数值样本）
- [x] `lib/factory-state.js`：充实工位 4 纳指三 ETF 专线（读取完整 `kv('etf')`，补齐海外基准/161130/V1 vs V2 预判/因子逐项贡献/5 日杀溢价）
- [x] `lib/factory-state.js`：新增 `diagnoseAlert()` 预警归因与处置方案生成，随 `buildFactoryState()` 返回 `alerts` 清单
- [x] `lib/factory-state.js`：新增 `simulatePipeline({ startStage, overrides })` 真实 dry-run 逐步计算过程追踪器
- [x] `server/routes/ai-api.js`：新增 `POST /api/ai/factory/simulate` 与 `POST /api/ai/factory/heal`

## 阶段二：前端云脑视角升级（SVG 血缘图 + 沙盘推演台 + 预警处置中心）
- [x] `public/factory.html`、`public/factory.css`、`public/factory.js`：
  - 节点检查器新增原生 SVG 三列数据血缘链路图（输入 → 加工公式 → 输出）
  - 工位 4 专属渲染「纳指三 ETF 全因子拆解与 V1/V2 对照」视图
  - 新增「云脑沙盘推演台」（任选起点工位 + What-If 参数调参 + 逐步公式计算追踪瀑布 + 3D 联动动画）
  - 新增「预警归因与一键处置中心」（为何预警 + 影响模块 + 处置建议 + 一键自愈/追问 AI/忽略）

## 阶段三：测试、门禁、实拍验收与发布
- [x] 扩展 `scripts/test-ai-autopilot.js` 覆盖 8 工位 `lineage`、三 ETF 深度拆解、`simulatePipeline`、预警归因与 `/api/ai/factory/simulate` + `/api/ai/factory/heal`
- [x] 运行 `node scripts/lint-arch.js` 与全量 14 套单测全部通过
- [x] 双视口 Playwright 实测（1440×900 & 390×844）并截取真实页面图复核血缘图、沙盘推演与预警处置体验（0 error、0px 溢出）
- [x] 回填 REQ 验收数据、勾选 OpenSpec，语义化提交并推送 `origin/main`
