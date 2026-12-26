# Proposal: 工厂大脑 AI 指标活地图、大盘可回溯预警中心与报表大脑（Phase C）

- **Change ID**: `factory-indicator-brain-ui`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

Phase A（自动自愈退避、休市误报修复、3D 离屏降帧、血缘边默认静态）与 Phase B（Three.js 本地化、`lib/ai/indicator-brain.js` 与 `/api/ai/brain/*` 接口、AI 哨兵问答接入真实证据链）已完成。本变更落地 Phase C 前端可视化与交互闭环：
1. 在 `/factory` 上线「指标大脑与报表大脑（全站活体导航地图）」，提供 QQQ 5 层链路、纳指三 ETF 4 层链路与今日投研总报三个切换视图；
2. 升级 `#facAlertsSection` 为「大盘监测预警（可回溯证据链 + 反向对冲提示 + 纪律建议）优先 + 技术自动自愈次之」的双层处置中心；
3. 抽象为可复用共享组件 `SiteIndicatorBrain` 登记到组件库（第 37 个组件），严格遵守零 `!important`、零硬编码 Hex、零重复 `esc()` 的架构门禁。

## 二、核心设计决策

1. **独立共享组件 `SiteIndicatorBrain`**（`public/indicator-brain.{js,css}`）：
   - 单次请求 `/api/ai/brain/overview`，同时驱动 `#facBrainMapBody`（活体地图 + 报表大脑）与 `#facMarketAlertsBody`（大盘预警中心），避免重复请求与数据口径不一致；
   - 每个指标卡和每条证据步均绑定 `navHref`（跳转原 Tab 精确 `#anchor`）与 `lineageAssetId`（页面内平滑滚动至数据血缘图并触发节点追溯）；
   - 「追问 AI 大脑」按钮复用共享顶栏 `[data-ai-drawer-open]` 唤起 `SiteAiDrawer` 并自动预填该告警主题，不重复造对话弹窗。
2. **语义样式与多端响应式**：
   - 全部颜色走 `public/styles/tokens.css` 语义变量（`--c-up`、`--c-down`、`--c-warn`、`--c-surface`、`--c-border` 等），大屏 5 列 / 4 列横排，小屏 `390px` 自动退化为单列纵向卡片且 `0px` 横向溢出。

## 三、放弃的方案与理由

1. **方案 B：把指标地图硬编码写进 `public/factory.js` 和 `public/factory.css`**
   - **放弃理由**：违反 `AGENTS.md` 架构铁律，导致 `factory.js` 膨胀且无法被组件库 `/api` 登记与复用到其他视图（如未来的简报弹窗或主题页）。
2. **方案 C：用 Canvas/SVG 手动画指标流程图**
   - **放弃理由**：22 张实时指标卡每张需承载多行动态指标值、阈值说明、状态徽章与两个独立交互按钮（导航原 Tab + 血缘溯源），纯 SVG 文本换行与手机端自适应极差；采用语义化 CSS Grid 泳道列 + 箭头连接语义更清晰，桌面/超宽/手机三端可读性更高且零性能开销。
3. **方案 D：删除原有技术运维告警，只保留大盘监测预警**
   - **放弃理由**：底层采集器降级或缓存失新鲜仍需对运维可见，因此保留为次区 `OPS AUTO-HEAL` 并紧贴大盘预警下方，兼顾交易决策与系统可观测性。

## 四、风险与回滚

- **风险**：当部分次要模块尚未预热（如 `chandong`/`drivers` 数据欠缺）时，节点需诚实展示「数据欠缺」而非渲染 `undefined`/`NaN`。已在 `indicator-brain.js` 中对所有空值做兜底并在卡片徽章诚实标注 `数据欠缺`。
- **回滚**：移除 `server/html-shell.js` 中 `PAGE_SHELL['factory.html']` 的 `indicator-brain.{css,js}` 引用与 `factory.html` 新增容器即可无损回滚，后端 `/api/ai/brain/*` 接口保持向后兼容。
