# 主题页 UX 修复与切换缓存预取

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-17-主题页问题修复.md`
- 关联 change-id：`theme-ux-fixes`

## 一、为什么做

用户一次性反馈 7 个主题页体验问题：缺失右上角 ETF 轮播、页面标题与 logo 挤在一行、折线图字体不统一且价格缺涨跌百分比、V1 浅色主题下黄色警告文字不可见且 hero 黑底突兀、V3 字体发虚、V4 黑色块突兀、主题切换数据加载慢（缺少前端缓存预取，静态与数据接口全部 `no-store`）。全部属于展示层与缓存层修正，不影响零依赖架构与数据口径。

## 二、设计决策

1. **顶栏三行结构**：`tc-inner`（品牌/导航/操作）+ `tc-pagebar`（标题 + ticker）+ `tc-subnav`。标题脱离 logo 行，ticker 与默认主题同口径，复制两份内容 CSS 平移实现无缝滚动，`--tc-h` 由 ResizeObserver 自动回写。
2. **图表标签内联涨跌幅**：沿用现有 SVG，不新增图例/表格；用 `<tspan>` 上色，主题页走 `--efc-up/--efc-down`，旧页走 `#f87171/#34d399`（A 股涨红跌绿）；`mR` 加宽避免截断。
3. **浅色主题覆盖集中在 `themes.css`**：只在 editorial/briefing/tqqq 下覆盖警告 banner 与 V1 hero，不改默认暗色与 V2/V5 深色主题行为；hero 改透明背景与浅色 pill。
4. **V3 去衬线化**：`--font-serif` 指向本机清晰的 `Microsoft YaHei` 优先 sans 栈并关闭 `antialiased`，保留配色与版式，V3 `.efc-title` 同步。
5. **V4 深色块改浅色半透明表面**：`.execution-strip/.broker-panel` 改 `rgba(17,21,16,0.05)` + 现有 line/ink/muted 变量，保留数值语义色（红涨绿跌）但换为深色可读色值。
6. **前端会话缓存 + 服务端条件请求**：
   - 静态资源与 `/data/public_*.json` 用 ETag + `Cache-Control: no-cache`，命中 `If-None-Match` 回 304，既利用浏览器缓存又不怕内容变更；`/api/etf` 保持 `no-store` 保实时。
   - 新增 `EtfPackCache`（sessionStorage，TTL 5 分钟）缓存 feeds 原文与 `/api/etf` 响应；旧页/首页空闲时 `warmAll()` 预取；主题页启动同步 hydrate feeds 与缓存渲染，首次自动加载跳过重复网络，刷新按钮强制回源；in-flight 去重避免 forecast/peers/ticker 并发拉同一接口。
   - 服务启动预热 `getPackFeedsJson()`。
7. **数据口径不变**：不改任何采集源、TTL 表、预测/溢价算法；ticker 数值与 `/api/etf` 一致。

## 三、放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 用全局 CSS 覆盖层统一改造五套主题 | 交付包五风格 HTML 各自独立，用户此前明确要求保留完整交付包模板；本次仅做局部修正（hero/色块/字体），不引入覆盖层重做 |
| 把 ticker 做成独立轮询组件反复请求 `/api/etf` | 每 60s 重复下载 200KB，浪费带宽；改为复用 `EtfPackCache` 与 forecast/peers 共享同一份数据 |
| 图表价格旁新增独立文本列/图例展示涨跌幅 | 用户要求「价格旁边」，内联 `<tspan>` 最直观且改动最小；独立列会拉宽标签、增加信息密度 |
| 静态资源改 `Cache-Control: max-age=31536000, immutable` | 主题 HTML/JS 频繁迭代，长缓存会导致用户看到旧页面；ETag + `no-cache` 仍可 304 且保证更新生效 |
| 把 `/api/etf` 也改成可缓存/304 | 行情快照需实时（15 分钟缓存 + 强刷），浏览器缓存会造成刷新不生效；改由 sessionStorage 短 TTL 预取解决切换等待，强刷始终回源 |
| 把 V1–V5 全部改成 sans 或全部去掉深色块 | 会破坏各风格定位（V2/V5 深色、V3 暖纸、V4 黑白对比）；仅针对用户指出的 V1/V3/V4 具体元素修正 |
| 在页面 `localStorage` 永久缓存 feeds | 跨会话数据过期风险高；sessionStorage 随标签页生命周期，TTL 5 分钟后回源，兼顾速度与新鲜度 |

## 四、风险与回滚

- **风险 1**：ticker 动画在移动端/低性能设备占用布局；已限制单行 overflow hidden、`prefers-reduced-motion` 停动画，并在手机视口验收无横向溢出。
- **风险 2**：sessionStorage 缓存导致首次自动加载显示旧数据（最长 5 分钟）；60s 轮询/刷新按钮强制回源，meta 带缓存标记且验收确认刷新后更新。
- **风险 3**：ETag 304 若实现错误可能返回空 body 或缓存错内容；统一在 `serveFile` 与 feeds 路由处理并实测 200/304。
- **风险 4**：V1/V4 改动文字对比度不足；验收跑对比度审计（≥4.5）。
- **回滚**：单 commit 拆分（头部/图表/配色字体/缓存），任一项可独立 `git revert`；缓存脚本加载失败时主题页回退原有 fetch 逻辑（`EtfPackCache` 不存在则直接回源）。

## 五、范围（改动文件）

- `public/etf-themed/theme-chrome.js`、`theme-chrome.css`
- `public/etf-themed/etf-forecast.js`、`etf-forecast.css`
- `public/etf.js`、`public/etf.css`
- `public/etf-themed/v1-editorial.html`、`v3-briefing.html`、`v4-tqqq.html`
- `public/etf-themed/v1..v5-*.html`（引入缓存脚本）
- `public/themes.css`、`public/etf.html`
- `public/etf-pack-cache.js`（新增）、`public/nav.js`、`public/etf-themed/live-adapter.js`、`public/etf-peers.js`
- `server.js`
- 文档/spec：`docs/REQ-2026-12-17-主题页问题修复.md`、`openspec/changes/theme-ux-fixes/*`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/data-and-cache/spec.md`、`README.md`、`AGENTS.md`
