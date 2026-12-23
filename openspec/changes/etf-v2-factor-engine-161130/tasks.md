# Tasks：etf-v2-factor-engine-161130

## 阶段 0：审计与文档

- [x] 完整阅读 AGENTS/相关 specs/PLAN 方案文档与 `lib/etf.js` V1/V2 实现
- [x] 完成 V2 vs V1 6 项防抄袭/同质化审计并写入 REQ/proposal
- [x] 编写 `docs/REQ-2026-12-23-纳指ETF预判V2因子化引擎与161130因子接入.md`
- [x] 编写 `openspec/changes/etf-v2-factor-engine-161130/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（161130 采样 KV/TTL、V2 因子引擎口径）
- [x] 更新 `openspec/specs/components/spec.md`（SiteForecast 161130 芯片与因子拆解共享契约）

## 阶段 1：后端因子化架构

- [x] 新增 `lib/etf-v2-factors.config.js`（engineVersion/bounds/因子配置）
- [x] 新增 `lib/etf-v2-factors.js`（纯函数注册表 + 9 个内置因子 + 161130 采样/可用性纯函数）
- [x] 新增 `lib/etf-v2-engine.js`（通用合成引擎 + 动态区间 + factorBreakdown + 保留 pendingResume/halted/NQ00Y 锚点）
- [x] `lib/etf.js` 接入引擎与 161130 采样持久化，删除内联 V2 分支/V2_CALIB，保留旧字段与 V1 不变，schemaVersion 升级为 4

## 阶段 2：共享前端因子拆解

- [x] `public/site-forecast.js`：V2 161130 芯片 + 可折叠因子贡献拆解
- [x] `public/site-forecast.css`：新组件样式仅用 `--sfc-*` token、响应式无横向溢出
- [x] V1 渲染路径与历史图表/引导动效无回归

## 阶段 3：测试与验收

- [x] 零依赖单测脚本覆盖配置/注册/引擎/161130 权重边界/动态因子注册/闭合与区间单调性
- [x] 独立 PORT 启动本地服务，`/api/health` 200 且 `/api/etf` 新字段与页面一致
- [x] Playwright 双视口（1440×900 / 390×844）实测旧页 + 五主题页：0 console error / 0 pageerror / 无横向溢出 / V1/V2 与因子拆解正常
- [x] 实测数字写入 REQ 并更新 proposal/REQ 状态为已实现

## 阶段 4：收尾

- [x] 同步 README.md、AGENTS.md 顶部 2026-12-23 更新说明与 docs/README.md 索引
- [x] 清理运行时产物，检查 `git status`
- [x] 语义化 commit（代码与文档分开；方案文档纳入 docs 提交）并 push origin main
