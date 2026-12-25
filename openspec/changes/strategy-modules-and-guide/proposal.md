# Proposal：策略核心算法统一模块化与底部策略说明弹层

- 日期：2026-12-25
- 状态：已实现

## 为什么做

各模块策略核心散落、入出参不统一，难以统一维护和让 Gemini 审阅；站点缺少统一策略说明入口，策略定义/标准/公式/示例只能翻页面或源码。需要抽出统一契约的策略层，并在底部提供可动画弹出的策略说明模块，逐项列出定义、标准、公式、示例与所在 Tab 锚点。

## 设计决策

1. **统一契约优先于重写算法**：新建 `lib/strategies/`，`defineStrategy` 校验元数据并统一输出信封；只把强耦合业务模块里的纯算法物理拆出（`qqq-top3-core.js`、`strategy-lab.js`、`m5-tier.js`），其余已独立的纯引擎通过适配模块进入注册表，保持既有行为、接口字段与测试 100% 不变。
2. **复杂模块用 `context` 透传入参**：如 ETF V2、量化三周期共振、CTA 判定本身入参是完整业务上下文，统一契约保留 `bars/series/points/rows/state/market/params` 等常用字段，同时用 `context` 承载复杂入参，避免为了统一而破坏现有数据结构。
3. **目录与执行分离**：`GET /api/strategies` 只返回可序列化说明（已剥离 `evaluate` 函数），`POST /api/strategies/evaluate` 才执行；方便页面展示与后续工具/审阅调用。
4. **底部入口挂共享页脚**：`SiteFooter` 是全站（旧页 + 五主题页）唯一页脚实现，把“策略说明”按钮放进共享页脚即可全站一致，无需逐页插入 HTML。
5. **弹层走独立共享组件**：新增 `strategy-guide.{js,css}`，不把大段弹层逻辑塞进 `nav.js`/`site-footer.js`；支持桌面宽单列卡片（弹层 `min(1080px,100%)`）与移动端单列（分组胶囊横向滚动、头部摘要两行截断）、动效与 reduced-motion、ESC/遮罩关闭、焦点管理、加载/错误态。
6. **锚点兼容主题页与 sharecode**：策略元数据分别声明 `anchor` 与 `themeAnchor`，跳转走 `SiteQuery.append`；目标页依赖既有 `site-module-fold.js` 的 hashchange 自动展开折叠模块。

## 放弃的方案

- **放弃一次性把全部引擎（含 `chandong-engine.js`、`etf-v2-engine.js`、`cta.js`）搬进 `lib/strategies/`**：这些文件已相对独立且测试/调用直接依赖原路径，大规模搬迁收益低、回归风险高；本次先通过适配模块纳入统一契约，后续可按需搬迁。
- **放弃在前端硬编码策略说明文案**：会与后端算法二次分叉；定义/公式/示例/锚点全部由策略注册表单一来源下发，页面只做渲染。
- **放弃把说明书做成独立页面**：用户要求入口在底部并动画弹出，独立页面会打断当前监控上下文；弹层复用现有模态交互习惯且不新增路由。
- **放弃给每个策略说明卡片加单独的“测试运行”按钮**：本次先提供统一 `POST /api/strategies/evaluate` 与离线单测；前端复杂输入构造会引入大量页面特判，超出本次范围。
- **放弃接入 Markdown 渲染库/弹窗框架**：违反零依赖与无构建约定；说明数据结构化后用原生 DOM 渲染即可。

## 风险与回滚

- 风险：拆分 `qqq-top3-strategy.js`、`strategy-lab.js`、`m5-state.js` 可能改变导出/执行顺序；通过原文件 re-export 全部旧导出并运行既有单测（qqq-top3、strategy-lab、chandong、rally-driver、etf-v2）验证。
- 风险：`/api/strategies` 被限流或失败时弹层无内容；弹层提供错误与重试按钮，目录本身为静态内存生成、毫秒返回。
- 风险：主题页未加载新样式/脚本；由 `scripts/test-strategies.js` 或浏览器冒烟检查全部 5 个主题页引用与弹层。
- 回滚：回退本次 commit 即可；无数据库 schema 变更、无外部依赖、无路由删除；旧策略接口保持不变。

## 影响文件

- 新增：`lib/strategies/*`（`contract.js`、`qqq-top3-core.js`、`strategy-lab.js`、`m5-tier.js`、`qqq-top3.js`、`quant-buysell.js`、`rally-driver.js`、`etf-v2.js`、`cta-trend.js`、`index.js`）、`server/routes/strategy-api.js`、`public/strategy-guide.{js,css}`、`scripts/test-strategies.js`
- 修改：`lib/qqq-top3-strategy.js`、`lib/strategy-lab.js`、`lib/m5-state.js`、`server.js`、`public/site-footer.js`、`server/html-shell.js`、5 个主题页 HTML（`public/etf-themed/v{1..5}-*.html`）；按钮样式统一写在 `public/strategy-guide.css`，未改动 `public/site-footer.css`
- 文档/规范：`docs/REQ-2026-12-25-策略模块化与底部说明.md`、`docs/CHANGELOG.md`、`README.md`、`AGENTS.md`、`openspec/specs/components/spec.md`、`openspec/specs/development/spec.md`、`openspec/specs/testing/spec.md`
- 测试：`scripts/test-strategies.js` + 既有策略单测 + 浏览器双视口与主题页冒烟
