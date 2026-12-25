# Tasks：禅动系统大盘买卖力道 2.0 / 1.0 定锚与聚警 B / 预 S 补齐

## 阶段 1：建档与规范核对

- [x] 拉取最新 main（`git pull --rebase`，无冲突）
- [x] 阅读 `AGENTS.md`、方案文档与 `openspec/specs/{components,data-and-cache,ui-layout,testing}/spec.md`
- [x] 创建 REQ 与 `openspec/changes/chandong-breadth-and-pre-signals/{proposal,tasks}.md`
- [x] 实现后同步 `openspec/specs/{components,data-and-cache,ui-layout,testing}/spec.md`

## 阶段 2：大盘买卖力道模块与缓存

- [x] 新增 `lib/chandong-breadth.js`：Force 2.0 公式/分档/`delta1d`/`turningDown`
- [x] 实现 McClellan 1.0：`netAdvPct`、EMA19/EMA39、`k=1.51` 可配置递推
- [x] TradingView 主源尝试 + 代表篮子 / 行业 ETF 代理兜底，显式 `sourceMode: 'proxy'`
- [x] `kv('chandong-breadth-v1')` + 内存缓存 30 分钟、失败 stale 回退不抛 500
- [x] `lib/chandong.js` 暴露广度加载 wrapper 并升级 `ENGINE_VERSION=3`
- [x] `server/routes/vol-m5-api.js` 并行加载并写入 `/api/chandong.marketBreadth`

## 阶段 3：风控联动与预警契约

- [x] `lib/chandong-engine.js`：`warn_buy/warn_sell`、`tier:'warn'`、`label: 预警B/预警S`、`reasons[]`
- [x] 同根互斥、4 根冷却、因果触发条件、截断历史不变
- [x] 广度锚定标的匹配、风控排雷提示与建议仓位上限 ×0.70 幂等联动、多头共振正向确认
- [x] 回测 `byType`、评分微调 `scoreAdjust.warn`、风控/计划文案、共振卡、信号流水全链路更新
- [x] 扫描行 flags 提供 `buy_zone/sell_zone`（兼容 `buy/sell`）与最新信号类型透传

## 阶段 4：前端共享组件与图表缩放 / 时间轴

- [x] 适配 `public/chart-zoom.js` 支持 canvas 表面，保持既有 SVG 调用不变
- [x] `public/chandong-signal.js`：顶部大盘买卖力道定锚条（含日变动、状态、口径/stale）
- [x] 主副图接入共享 `ChartZoom` 工具栏/滚轮/双指/拖拽 + `UIKit.mountTimeBrush` 时间轴；移除固定窗口按钮
- [x] 主图、读数、共振卡、回测表、信号流水、扫描雷达更新为 `warn_buy/warn_sell` 与 `预警B / 预警S`
- [x] `public/chandong-signal.css` 新增定锚条/缩放/时间轴样式，语义 token，对比度 ≥4.5，桌面/手机无溢出

## 阶段 5：测试与验收

- [x] 扩展 `scripts/test-chandong-engine.js`：Force 2.0（`P50=55,P200=60 => +13`）、McClellan 递推、仓位 0.70、预警因果/互斥/冷却/回测/扫描
- [x] 离线单测全部通过
- [x] 重启 `node server.js`，`/api/health` 与 `/api/chandong?symbol=QQQ` 冒烟校验 `marketBreadth` 与 `warn_buy/warn_sell`
- [x] Playwright 桌面 `1440×900` + 手机 `390×844` 实测：0 console error / 0 pageerror / 0 失败请求 / 0px 横向溢出，缩放/时间轴/悬停/筛选交互与六主题对比度
- [x] 回填 REQ 验收数据、勾选全部 tasks、proposal 状态改「已实现」
- [x] 更新 `docs/README.md`、`docs/CHANGELOG.md`、`README.md` 与 `AGENTS.md` 2026-12-25 单行摘要
- [x] 清理临时产物，语义化 commit 并 push `main`
