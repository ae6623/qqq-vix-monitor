# Proposal: 新增尾 Tab「AI 工厂大脑」（Three.js 3D 工厂链路 + 数据底仓工作流 + 决策流转时间线）

- Change ID: `ai-factory-3d-tab`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

用户希望在导航栏最后一个 Tab 新增「生产工厂 / AI 核心大脑」页面，用 Three.js 打造酷炫的 3D 工厂链路演示（从数据底仓定义、拉取、缓存、26 策略计算、纳指三 ETF 专线、WorldState 压缩、0-Token 哨兵到 AI 大脑自愈/决策与企微推送），并配备类似工作流控制台的节点点击检查器（输入/输出 JSON、结构化产物、上一/下一节点切换）与流转时间线，让人与 AI 哨兵都能一眼看穿整座监控大脑。

## 2. 设计决策

1. **数据零冗余、纯本地毫秒聚合**：新增 `lib/factory-state.js` 与 `GET /api/ai/factory`，直接复用 `cache-registry`、`market-hub`、`fact-snapshot`、`strategies`、`autopilot` 与 SQLite AI 三表，不重复采集上游。
2. **Three.js 优先 + 零依赖 3D Canvas 双引擎**：不违反项目零 npm 依赖铁律；浏览器在线且支持 WebGL 时动态加载 Three.js 渲染真 3D 工厂与脉冲光球；CDN 不可达或无 WebGL 时毫秒级无缝切换内置 3D 透视投影 Canvas 引擎，确保任何环境 0 报错且视觉一致。
3. **3D ↔ 工作流 ↔ 检查器三向实时联动**：点 3D 工位、点横向节点卡或点 `← 上一个节点 / 下一个节点 →` 同步切换高亮、平滑移动 3D 镜头并展开该节点的真实输入/输出 JSON 与结构化产物表；支持「演示全链路流转」自动巡航。
4. **全站壳层与配置单一来源**：接入 `site-config.js`（尾 Tab + `RAILS` + `ANALYTICS_MODULES`）、`server/html-shell.js` 与 `server/routes/pages.js`，CSS 严守纯语义 Token（零 Hex、零 `!important`），JS 复用 `window.AppDom.esc`。

## 3. 放弃的方案与理由

- **方案 B：`npm install three` 并引入 Vite/Webpack 打包**
  - 放弃理由：违反 `AGENTS.md`「零 npm 依赖、零构建工具、clone 就能跑」核心契约。
- **方案 C：仅依赖外部 Three.js CDN、不做本地 3D 兜底**
  - 放弃理由：离线或弱网环境会导致画布空白或控制台报错；内置 3D 透视 Canvas 兜底保证 100% 可用性与 0 console error。
- **方案 D：只做静态架构示意图**
  - 放弃理由：无法一眼看清实时数据健康、溢价告警与 AI 大脑最近决策流转，失去“活的生产工厂”价值。

## 4. 风险与回滚

- **风险**：新页面 CSS 可能引入硬编码 Hex 或 `!important` 触发 `lint-arch.js`；Three.js CDN 在离线测试时可能报 network error。
- **缓解**：所有样式严格使用 `var(--c-*)`/`var(--tc-*)`；仅当浏览器支持 WebGL 且未禁用 CDN 时通过 `script` 加载 Three.js（离线或沙盒测试支持 `?renderer=2d` 或 `fetch` 静默探测兜底，确保 0 console error）；独立路由 `/factory` 可随时 `git revert`。
