# tasks：主题页 UX 修复与切换缓存预取

## 阶段一：文档与拆解

- [x] 写 `docs/REQ-2026-12-17-主题页问题修复.md`（原始诉求/根因/方案/验收）
- [x] 写 `openspec/changes/theme-ux-fixes/proposal.md` 与 `tasks.md`

## 阶段二：头部轮播与标题布局

- [x] `theme-chrome.js` 顶栏拆 `tc-pagebar`：标题独立一行、右侧 `#tcTicker` 跑马灯（纳指期货 + 3 只 ETF 价格/涨跌/溢价，与默认主题同口径）
- [x] `theme-chrome.css` 新增 pagebar/ticker 样式、无缝滚动动画、hover 暂停、reduced-motion、各主题 `--tc-up/--tc-down` 配色、移动端规则
- [x] ticker 数据接入共享缓存/`/api/etf`，刷新按钮与 60s 轮询联动

## 阶段三：折线图标签

- [x] 主题页 `etf-forecast.js`：点位/收盘标签新增涨跌百分比 `<tspan>`（全角括号），右侧留白加宽，收盘标签间距调整
- [x] 主题页 `etf-forecast.css`：SVG 文字显式 sans 字体栈、标签字号/字重、`.efc-chart-pct` 红涨绿跌配色
- [x] 旧页 `etf.js`/`etf.css`：同口径新增百分比标签与显式字体、留白加宽

## 阶段四：V1/V3/V4 配色与字体

- [x] `themes.css` 浅色主题 `.error-banner/.err-banner/#etfQualityBanner` 可读警告配色；`etf.html` 移除内联黄字
- [x] `v1-editorial.html` hero 改透明/浅色表面与深色文字
- [x] `v3-briefing.html` 字体栈改清晰 sans、关闭 antialiased；`etf-forecast.css` V3 `.efc-title` 去衬线
- [x] `v4-tqqq.html` `.execution-strip`/`.broker-panel` 改浅色半透明表面与配套文字/边框/涨跌色（含 JS 内联色）

## 阶段五：缓存与预取提速

- [x] `server.js` 静态文件 `serveFile` ETag + `Cache-Control: no-cache` + 304；`/data/public_*.json` ETag + 304；API 保持 no-store
- [x] 服务启动/刷新后预热 `getPackFeedsJson()`
- [x] 新增 `public/etf-pack-cache.js`（sessionStorage 5 分钟缓存 feeds 与 `/api/etf`、in-flight 去重、`warmAll`）
- [x] `nav.js` 旧页/首页 load 后空闲预取 `warmAll()`
- [x] 5 个主题页引入 `/etf-pack-cache.js`；`live-adapter.js` 缓存即时 hydrate 与首次跳过重复网络、成功写缓存
- [x] `etf-forecast.js`/`etf-peers.js` 初始化非强制、共享缓存与写缓存；`theme-chrome.js` ticker 复用缓存

## 阶段六：验收、文档与提交

- [x] 重启服务并冒烟接口
- [x] Playwright + 本机 Chrome 验收：默认页 + 5 主题页 × 桌面/手机，零 console error/pageerror/failed request、无页面横向溢出、对比度 ≥4.5、交互与数据一致
- [x] 验收 7 项修复：ticker 存在且无缝滚动、标题独立行、折线图 pct 标签/字体、V1 警告色与 hero、V3 字体、V4 深色块、切换缓存与 304 行为
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`data-and-cache/spec.md`、`README.md`/`AGENTS.md` 更新说明
- [x] 更新 REQ/proposal/tasks 状态与验收数据，分主题语义 commit 并 push
