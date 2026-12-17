# 提案：纳指 ETF 五风格主题页直嵌交付包 HTML + 本站实时数据桥

- 状态：已实现
- change-id：`etf-themed-pack`
- 需求文档：`docs/REQ-2026-12-17-ETF五风格主题页直嵌交付包.md`
- 涉及文件：`server.js`、`lib/etf-pack-feed.js`（新增）、`public/etf-themed/*`（新增）、`public/nav.js`、`public/themes.css`（其他 Tab 主题层沿用）、`.gitignore`、`openspec/specs/etf-themed/spec.md`、`README.md`、`AGENTS.md`

## 为什么做

用户反馈上一版用 `themes.css` 在旧 `etf.html` 上覆盖 CSS 变量得到的 V1–V5 与交付包参考截图完全不像（浅色主题暗/亮混搭、结构错位），明确要求：**不同主题直接用交付包自己的 HTML，插入本站的数据**；同时要求页面宽度拉满，减少两侧空白。

## 设计决策

- **整页复用交付包 HTML**：把交付包 5 个独立页复制到 `public/etf-themed/`，仅做最小改动：`/etf-themed/*` 绝对资源路径、`data-pack` 属性、宽度拉满样式、主题同步脚本、底部切换条改为全站入口、补 favicon。
- **不改交付包渲染逻辑**：交付包 `live-adapter.js` 本来就支持从 `/data/public_etf.json` 等接口加载实时数据并转换为内部 `window.ETF_DATA`，所以只在服务端补三个桥接接口，前端 `live-adapter.js` / `charts.js` / `common-modules.js` 原样使用。
- **只读缓存桥接**：新增 `lib/etf-pack-feed.js`，从 SQLite kv（`etf` / `vol-snapshot` / `fear-greed`）与 `data/state-cache.json` 转换数据，不触发上游采集，遵守「所有上游请求必须走缓存层」约定；按时间戳指纹缓存序列化字符串避免大对象重复 `JSON.stringify`。
- **数据真实性**：`live_premium` 优先实时 IOPV 溢价（`premiumPct`），无则回退动态公允价值模型溢价（`dynamicPremiumPct`），再回退官方事后溢价；`expost_premium` 恒为官方净值溢价；`official_nav` / `premium_source` 同步标注口径。
- **主题状态统一**：`localStorage['__dashboard_theme']` 为唯一主题状态；`?theme=` 优先并持久化；`/etf` 读到 V1–V5 自动跳到对应 `/etf/<theme>`；主题页底部切换条与旧页右上角下拉互通。
- **宽度拉满**：仅在 `@media screen` 下移除交付包限宽（保留打印版式与原设计的内边距/侧栏）。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 继续在旧 `etf.html` 上用 `themes.css` 做 CSS 变量覆盖 | 用户已明确否定：旧页 DOM 结构与交付包不同，无论怎么覆盖变量都做不出交付包的排版和视觉层级，实测截图差异很大 |
| 把交付包 5 套页面手动改写为本站组件/模板 | 5 套页面各 1,500+ 行内联 CSS/JS，手工重写成本极高且会丢失交付包的动效与交互，后续交付包更新也无法同步 |
| 复制交付包静态 `data.js` / `bundled-live-data.js` 当数据 | 会显示交付包采集时刻的静态快照，不能跟随本站实时缓存刷新，违背「插入我们的数据」 |
| 改 `live-adapter.js` 让它直接消费本站 `/api/etf` 结构 | 需要改交付包核心转换逻辑（几百行），且 5 个页面共享同一脚本；在服务端做格式转换风险更小、交付包脚本可保持原样 |
| 让主题页通过 iframe 嵌旧页面 | 无法获得交付包视觉，且高度/主题同步问题多 |
| 直接删掉 `public/themes.css` 与旧页主题层 | 其他 10 个非 ETF 页面仍在使用右上角主题切换，本次只替换 ETF 的五风格呈现，不动其他 Tab |

## 风险

- 桥接按最新缓存构建，`state-cache.json` 的 M5 日期可能陈旧：已改为使用 ETF 缓存的最新美股交易日（`forecast.qqqDate` / 末尾 `qqqHist`）。
- A 股交易日（如 2026-12-17）没有对应美股收盘：QQQ 序列采用沿用最近已知收盘价（隔夜映射），避免收益归因出现空值。
- 实时溢价口径：交付包文案写「实时 IOPV 溢价」，桥接在有 IOPV 时用真实 IOPV 溢价；无 IOPV 时回退动态公允价值模型溢价，可能与「官方净值溢价」并列展示时看起来不同，属于两种口径并存，页面 `premium_source` 会标注。
- 主题页底部切换条由交付包原有 `#styleDock` 改造，覆盖在页面底部，属交付包原设计交互。

## 回滚

删除 `public/etf-themed/` 与 `lib/etf-pack-feed.js`，移除 `server.js` 中 `ETF_THEME_PAGES`、三个 `/data/public_*.json` 路由及 `require('./lib/etf-pack-feed')`，回退 `public/nav.js` 的主题持久化/跳转改动；`/etf` 自动恢复为旧页 + `themes.css` 主题层。
