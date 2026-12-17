# Spec：纳指 ETF 五风格主题页（etf-themed）

本规范记录「直接复用交付包 V1–V5 HTML + 服务端数据桥」的长期约束，后续改主题页或数据桥前先读。

## 路由与页面

| 路径 | 页面文件 | 风格 |
|---|---|---|
| `/etf` | `public/etf.html` | 默认暗色旧页（`themes.css` 主题层） |
| `/etf/editorial` | `public/etf-themed/v1-editorial.html` | V1 研究年鉴 |
| `/etf/terminal` | `public/etf-themed/v2-terminal.html` | V2 精密终端 |
| `/etf/briefing` | `public/etf-themed/v3-briefing.html` | V3 财富简报 |
| `/etf/tqqq` | `public/etf-themed/v4-tqqq.html` | V4 TQQQ 十年 |
| `/etf/cyberhud` | `public/etf-themed/v5-cyberhud.html` | V5 赛博视觉 |

- 5 个主题页的脚本/样式一律走 `/etf-themed/*` 绝对路径；共享脚本（`live-adapter.js` / `charts.js` / `common-modules.js` / `bundled-live-data.js` / `data.js`）保持交付包原样，不修改其渲染逻辑。
- 宽度拉满规则集中在 `public/etf-themed/pack-overrides.css`，只写在 `@media screen` 内，打印样式保持交付包原限宽。
- 每个主题页必须带 `<link rel="icon" href="/logo.png" />`，避免 `/favicon.ico` 404 控制台报错。

## 数据桥（`lib/etf-pack-feed.js`）

交付包 `live-adapter.js` 的 `loadLiveEtfData()` 只请求三个接口，服务端由数据桥提供：

| 接口 | 内容 | 来源 |
|---|---|---|
| `/data/public_etf.json` | `generated_at / fx / verdict / switch_calc / etfs[]` | SQLite kv `etf` |
| `/data/public_vol.json` | `fear_greed / vol_metrics.vix_live / left_side_reference` | kv `vol-snapshot` + `fear-greed` + `state-cache.json` |
| `/data/public_m5.json` | `current.latest_completed_us_trading_day / target / target_label` | `data/state-cache.json` + ETF 最新美股交易日 |

约束：

- **只读缓存**：不得在数据桥里调用任何上游采集函数；缓存未就绪时返回 404。
- **M5 日期口径**：`latest_completed_us_trading_day` 取 `etf.forecast.qqqDate`，缺失时取 `qqqHist` 最后一条日期；不要用 `state.asOf.qqq`（该字段可能停留在更早的交易周）。
- **QQQ 隔夜映射**：A 股交易日（如 2026-12-17）在 `qqqHist` 中没有当日美股收盘时，`history[].qqq` 沿用最近一个已知收盘价。
- **溢价口径**：`live_premium` 优先实时 IOPV 溢价（`premiumPct`），无则动态公允价值模型溢价（`dynamicPremiumPct`），再则官方事后溢价；`expost_premium` 恒为官方净值溢价；`premium_source` 标注来源。
- **缓存**：`getPackFeedsJson()` 按 `etf` / `vol-snapshot` / `fear-greed` / `state` 的时间戳指纹缓存三个已序列化 JSON 字符串，指纹不变直接复用。
- **归因**：`attribution_5d/20d` 用 `nav = close / (1 + premium)`，`premium_contrib = (1 + price_ret) / (1 + nav_ret) - 1`，`vs_qqq = price_ret - qqq_ret`。

## 主题状态同步

- 唯一存储键：`localStorage['__dashboard_theme']`。
- 优先级：URL `?theme=` > localStorage > `default`；读到 `?theme=` 时写回 localStorage。
- 主题页：`theme-sync.js` 按 pathname 写入当前主题；底部 `#styleDock` 链接改为：全站 `/`、默认 `/etf?theme=default`、V1–V5 各自 `/etf/<theme>`，点击时同步 localStorage。
- 旧页面（`nav.js`）：在 `/etf` 上若当前主题属于 V1–V5，立即 `location.replace('/etf/<theme>')`；右上角主题下拉选中 V1–V5 时直接跳转对应主题页；选「默认」留在/回到旧页。

## 验收要点

- 5 个主题页 × 桌面 1440×900 + 手机 390×844：console error 0、失败请求 0、`documentElement.scrollWidth === clientWidth`。
- 页面展示的核心数值（现价、涨跌幅、实时溢价、官方溢价、VIX、QQQ、M5 档位）与 `/api/etf` / `state-cache.json` 一致。
- `/etf?theme=editorial` → `/etf/editorial`；切换条与右上角下拉互相同步；`/etf?theme=default` 回到旧页默认主题。
