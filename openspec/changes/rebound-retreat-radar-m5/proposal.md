# Proposal: 策略与风控 Tab 模块 2 复刻「本次反弹撤退雷达（REBOUND RETREAT RADAR）」

- Change ID: `rebound-retreat-radar-m5`
- 日期: 2026-12-26
- 状态: 已实现

## 1. 为什么做

用户希望在策略与风控 Tab（`/m5`）模块 2 位置复刻「本次反弹撤退雷达」，把分散在全站各模块的宏观利率、技术趋势与波动、微观宽度、场内溢价/CFTC 持仓与情绪反指收口为一套直观的 5 维加权 100 分放射状雷达仪表盘，并附带四档行动阶梯、三条清融硬红线与历史反弹实测。

## 2. 设计决策

1. **后端纯计算 + 零新增上游请求**：`lib/strategies/retreat-radar.js` 直接读取本地 SQLite 已缓存的 `m5-state` / `liquidity` / `leading` / `etf` / `vol-snapshot` / `fear-greed` / `institutional` 与 `daily_closes`，毫秒级计算 5 维 16 项指标与真实本地日线回测统计。
2. **个人账户/半自动情绪项前端本地可调**：维保比例、杠杆倍数与 2 项社群情绪反指通过 `localStorage` 本地维护并在前端即时重算 100 分总分与档位，既保隐私不入库又让雷达完全可用。
3. **语义 Token 兼容 6 套主题**：严格使用 `public/styles/tokens.css` 语义变量，零硬编码 Hex、零 `!important`，确保默认暗色、V1 浅色年鉴、V2 终端、V3 暖纸、V4 黑白、V5 赛博 HUD 下对比度 ≥ 4.5 且视觉高级。
4. **自然排在模块 ②**：插入 `public/index.html` 中 `#pulse`（模块 ①）之后，由共享折叠器自动重排编号并默认展开，不硬编码编号。

## 3. 放弃的方案与理由

- **方案 B：纯静态写死截图上的数字**
  - 放弃理由：违背实时监控看板定位，所有宏观/技术/微观/溢价/CFTC/情绪数据均已存在于本地 SQLite，必须 100% 实时计算。
- **方案 C：引入 ECharts 渲染中央环形仪表盘**
  - 放弃理由：违反零第三方依赖与手写 SVG 规范；手写 SVG 多段环形仪表盘轻量、锐利且完全可控。

## 4. 风险与回滚

- **风险**：新组件 CSS 不能破坏 `lint-arch.js` 零增量基线；移动端 390px 下放射状布局必须自然切换单列 0px 横向溢出；更新组件库后需同步更新 `scripts/test-component-library.js` 计数。
- **缓解**：全部样式走 `var(--c-*)` / `var(--r-*)`；媒体查询 `<= 1024px` 切换响应式网格；同步单测与 Playwright 双视口验收；独立 commit 可随时回滚。
