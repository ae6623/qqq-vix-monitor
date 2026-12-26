# 需求记录：工厂大脑 AI 指标活地图、大盘可回溯预警中心与报表大脑（Phase C）

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

> 停止一切任务，1.刚才我们已经搞完了数据层链路，现在需要在ai-大脑，增加ai-native闭环，也就是在数据底仓、数据可视化基础上，开搞指标的可视化，你看所有tab都是一堆杂乱无章的各种监控项，并没有形成一个大脑的整体，你根据我们已有的数据和各种监控，再做一个全链路的预警大脑、链路大脑、报表大脑，qqq指标的预警链路，etf的预警链路（就像ai哨兵一样，看到完整链路，同时ai哨兵也可以利用这一些改动做改进），这样我们的大脑就不再是单点，而是活的地图导航；2.预警归因与一键处置中心里面不应该只是技术链路的问题，应该是增加对大盘监测的预警，比如我们的这些指标，已经是一盘整体了，那它哪里出问题，怎么得出的这些预警，出一个可回溯的链路才是；3.有一些小bug改进，比如如果检测出有问题，比如一键自愈刷新，应该去自动执行；老规矩
> ok开干，不要询问我，推进
> Three.js已经很好用了，允许引用这个依赖，不要自己造轮子

## 二、问题根因

在 Phase A（修复 `m5-state` 休市误报、自动退避自愈、3D 离屏降帧、血缘 89 条边默认静态）与 Phase B（本地化 Three.js `public/vendor/three.min.js`、`lib/ai/indicator-brain.js` 后端统一图谱引擎、`GET /api/ai/brain/overview|report` & `POST /api/ai/brain/report/push`、AI 哨兵问答接入真实证据链）落地后，前端 `/factory` 页面尚未将这套指标大脑和可回溯大盘预警渲染出来：
1. `/factory` 上方仅有 3D 生产工厂与 L0–L4 数据血缘 DAG，缺少能把全站 10 个 Tab 指标统一串联的**活体导航地图（QQQ 5 层链路 + 纳指三 ETF 4 层链路 + 今日投研总报）**；
2. 底部 `#facAlertsSection` 仍只展示技术侧缓存/哨兵事件，缺乏**大盘监测预警主视图（P0/P1 大盘异动 + 逐步可回溯证据链 + 反向对冲/分歧提示 + 纪律建议 + 一键跳转原 Tab / 定位血缘 / 追问 AI 大脑）**；
3. 需遵守「架构铁律」，抽成独立共享组件 `SiteIndicatorBrain` 并接入统一壳层 `server/html-shell.js` 与组件注册表 `lib/component-library.js`，严禁页面硬编码。

## 三、解决方案

1. **新增第 37 个共享组件 `SiteIndicatorBrain`**（`public/indicator-brain.js` + `public/indicator-brain.css`）：
   - 对外暴露 `window.SiteIndicatorBrain = { mount, refresh }`，消费 `/api/ai/brain/overview`；
   - **活体地图 Tab 1（QQQ 大盘 5 层预警地图）**：渲染 5 列纵向链路（`1. 宏观与利率气候` → `2. 波动率与情绪反指` → `3. 微观结构与资金流` → `4. 核心量化策略引擎` → `5. QQQ 最终大脑裁决`），22 张实时指标卡附带风险状态徽章（警戒/触发、临界观察、正常安全、数据欠缺）、阈值说明、一键「导航原 Tab →」与「血缘溯源」按钮；
   - **活体地图 Tab 2（纳指三 ETF 4 层预警地图）**：渲染 4 列纵向链路（`1. 隔夜美股与期货锚` → `2. 场内实时溢价走廊` → `3. V1(只读)/V2 与 5 日杀溢价模型` → `4. 分标的实盘纪律裁决`），覆盖 513100/513300/159509；
   - **活体地图 Tab 3（报表大脑 · 今日投研总报）**：5 维风险雷达评分表、按优先级排序的行动清单、一键「复制 Markdown 简报」与「推送至企业微信」；
   - **大盘预警大脑（Market Alerts FIRST）**：挂载在 `#facAlertsSection` 顶部（技术自愈 `OPS AUTO-HEAL` 下移为次区），展示每条大盘预警的逐步可回溯证据链 `①→②→③→…`、反向对冲/分歧提示、纪律动作以及「导航原模块 → / 定位数据血缘 / 追问 AI 大脑」按钮；
   - 全量复用 `window.App.dom.esc`、`window.App.api.getJson` 与 `tokens.css` 语义变量（0 新增 `!important`、0 硬编码 Hex、0 重复 `esc()`）。
2. **接入统一壳层、配置与组件库**：
   - `public/factory.html`：新增 `#facBrainMapSection` 并上移升级 `#facAlertsSection`（`#facMarketAlertsBody` 在 `#facAlertsList` 之上）；
   - `public/factory.js`：初始化并随 `#refreshBtn` 同步刷新 `SiteIndicatorBrain`；
   - `server/html-shell.js`：`PAGE_SHELL['factory.html']` 注册 `indicator-brain.css` 与 `indicator-brain.js`；
   - `public/site-config.js`：`RAILS['/factory']` 增加「指标活地图」与前置「预警大脑」，`ANALYTICS_MODULES` 登记 `facBrainMapSection`；
   - `lib/component-library.js`、`openspec/specs/components/spec.md`、`scripts/test-component-library.js`：登记第 37 个共享组件 `indicator-brain`。

## 四、验收结果

### 1. 静态门禁与离线单测
- `node scripts/lint-arch.js`：`OK (pages=11 themed=5 js=70 css=50, escDefs=1/1, important=487/487, hardcodedHex=2073/2073)`（零增量债务）
- `node scripts/test-indicator-brain.js`：`5/5 PASS`
- `node scripts/test-component-library.js`：`10/10 PASS`（37 个共享组件校验通过）
- `node scripts/test-data-lineage.js`：`5/5 PASS`
- `node scripts/test-ai-autopilot.js`：`9/9 PASS`

### 2. 接口与真实浏览器多视口实测（隔离端口 `18797`，Playwright + Chrome）
- `GET /api/ai/brain/overview`：`HTTP 200`，`qqqStatus: hit`、`etfStatus: hit`、`retreatScore: 61`（红灯 · 清零融资）、`p0Alerts: 2`、`p1Alerts: 2`、`totalMarketAlerts: 4`
- 3D 渲染引擎：`渲染引擎：Three.js WebGL 3D`（本地 `/vendor/three.min.js` 正常加载，三维星云工厂、AI 核心球、三 ETF 柱体与金色光束流完整呈现）
- 活体导航地图：`qqqLanes: 5`、`qqqNodes: 22`、`etfLanes: 4`、`reportRows: 5`
- 大盘可回溯预警中心：`marketAlerts: 4`、`evidenceSteps: 14`（主区优先展示大盘预警与证据链，次区展示已自动自愈的 OPS 记录）
- 视口横向溢出：`1440×900` = `0px`、`2560×1440` = `0px`、`390×844` = `0px`
- 控制台与网络错误：`console errors: 0`、`pageerror: 0`、`failed local requests: 0`
