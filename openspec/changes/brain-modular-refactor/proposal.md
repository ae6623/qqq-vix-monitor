# Proposal: AI 大脑与华尔街 CIO 引擎模块化重构

- **Change ID**: `brain-modular-refactor`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

AI 大脑（服务端 `lib/ai/{indicator-brain,cio-desk,quant-radar,autopilot}.js` + 前端 `public/indicator-brain.js`）经多轮功能增强后单文件达到 528–782 行，且存在 3 处重复数学/格式化 helper。本次执行纯结构性模块化重构：
1. 服务端拆分至 `lib/ai/brain/*`（9 个单一职责子模块）与 `lib/ai/autopilot-rules.js`，保留原有 4 个入口为薄门面/编排器，100% 保持外部 `require()` 与路由响应契约不变；
2. 前端拆分至 `public/modules/brain/*`（5 个单一职责视图子模块），经 `server/html-shell.js` 统一声明注入，保留 `public/indicator-brain.js` 薄门面（`window.SiteIndicatorBrain`），零行为回退；
3. 严格通过 `node scripts/lint-arch.js`、全部 AI/大脑离线单测与 Playwright 多视口实测。

## 二、核心设计决策

1. **零破坏薄门面模式（Facade Pattern）**：所有既有路由、单测与页面调用方无需修改调用路径；新增功能只需在对应单一职责子模块内迭代，彻底消除 700+ 行巨型文件。
2. **数学与格式化工具单一来源（`lib/ai/brain/shared.js` & `public/modules/brain/brain-shared.js`）**：抽离重复的 `num/clamp/r1/r2/fmtPct/pearson/stdev/realizedVolPct/zScore252` 与 `escHtml/withShare/statusLabel/jumpToLineageAsset`。
3. **前端模块复用既有 `public/modules/<domain>/` 目录规范**：与 `public/modules/etf/*` 保持完全一致的风格和壳层注入机制，不引入构建器或 ESM。

## 三、放弃的方案与理由

1. **方案 B：引入 ES Modules / TypeScript / Vite 打包器来拆分前端**
   - **放弃理由**：直接违反 `AGENTS.md`「零第三方依赖、零构建步骤、clone 下来就能跑」核心约定。
2. **方案 C：把 `public/factory-3d.js`（WebGL 渲染引擎）也一并大拆**
   - **放弃理由**：本次聚焦「AI 大脑（指标大脑、CIO 决策台、量化补盲、预警/报表与哨兵规则）」核心业务域的高内聚拆分，避免单次重构波及 3D 场景渲染状态机导致不必要回归风险；3D 引擎已稳定且独立。
3. **方案 D：更改 `/api/ai/brain/*` JSON 结构或前端全局名**
   - **放弃理由**：重构不应改变对外行为和契约，保持 100% 向后兼容最安全。

## 四、风险与回滚

- **风险**：前端子模块脚本加载顺序若错误会导致 `window.BrainShared` 未定义。已在 `server/html-shell.js` 严格保证 `brain-shared.js` 首位加载，随后 4 个视图模块，最后加载门面 `indicator-brain.js`，并通过 Playwright 实测验证 0 console error。
- **回滚**：单 commit 原子回滚即可还原，无任何数据库表结构或接口契约变动。
