# 组件规范（Component Spec）

> 原则：**一个组件只有一个事实来源**。新增/修改前先在本文件登记，禁止复制粘贴常量、渲染逻辑或样式到另一处。

## 1. 共享组件清单

| 组件 | 文件 | 作用域 | 关键契约 |
|---|---|---|---|
| 全站配置 | `public/site-config.js` | 全部页面 | `window.SITE_CONFIG`：`APP_VERSION`、`THEME_KEY`、`DEFAULT_THEME`、`THEMES`、`PACK_THEME_PATHS`、`TABS`、`PACKS`。版本号/Tab/主题只改这里。 |
| 策略置顶条 | `public/pin-banner.js` + `public/pin-banner.css` | 旧页（`nav.js`）与五风格主题页（`theme-chrome.js`） | `window.SitePinBanner.mount(el, { variant: 'legacy'\|'theme' })`；内部 DOM `.pin-tag` + `.pin-text`（含 `.pin-num`、`.pin-tier`）；数据固定 `/api/state`；跑马灯类 `.pin-marquee-host`/`.pin-track`/`.pin-copy`。 |
| 旧页公共壳层 | `public/nav.js` + `public/ui-kit.js` + `public/components.css` | 旧页 11 个 HTML | `header.topbar`、`nav.top-nav.ticker-nav`、`#globalPinBanner`、`footer.site-foot`；只负责容器与视觉，不重复置顶条/配置逻辑。 |
| 主题页公共壳层 | `public/etf-themed/theme-chrome.js` + `theme-chrome.css` | 5 个主题 HTML | `header#tcTopbar`（三行：导航 / 页面标题+ticker / 页内锚点）、`section#globalPinBanner.tc-pin`、`footer#tcFooter`；主题由 `html[data-pack]` 驱动。 |
| ETF 实时预判 | `public/etf-themed/etf-forecast.js` + `.css` | 旧页与 5 主题页 | 唯一 `#etfForecastModule`；数据 `/api/etf`；矩阵 + 10:00–15:00 历史折线 + 每日复盘。 |
| ETF 全市场对比 | `public/etf-peers.js` + `.css` | 旧页与 5 主题页 | 唯一 `#etfPeersModule`；数据 `/api/etf.nasdaqEtfs`；走势图 + 汇总 + 可排序对比表；LOF 置灰不进走势图。 |
| 主题页数据缓存 | `public/etf-pack-cache.js` | 5 主题页 + 旧页预热 | `window.EtfPackCache.fetchApi/peekApi/onApi/warmAll`；sessionStorage 5 分钟、in-flight 去重；强制刷新必须绕过缓存。 |
| 通用 UI 工具 | `public/ui-kit.js` | 旧页与主题页（可选） | `UIKit.$ / esc / fmtNum / pctStr / toneCls` 等；跑马灯实现已迁到 `SitePinBanner.mountMarquee`，`UIKit.mountPinMarquee` 仅保留兼容委托。 |

## 2. 加载顺序（强制）

旧页（`public/*.html`）：
```html
<link rel="stylesheet" href="/components.css">
<link rel="stylesheet" href="/pin-banner.css">
<link rel="stylesheet" href="/themes.css">
...
<script src="/ui-kit.js"></script>
<script src="/site-config.js"></script>
<script src="/pin-banner.js"></script>
<script src="/nav.js"></script>
```

五风格主题页（`public/etf-themed/*.html`）：
```html
<link rel="stylesheet" href="/etf-themed/pack-overrides.css">
<link rel="stylesheet" href="/etf-themed/theme-chrome.css">
<link rel="stylesheet" href="/pin-banner.css">
...
<script src="/etf-pack-cache.js"></script>
<script src="/site-config.js"></script>
<script src="/pin-banner.js"></script>
<script src="/etf-themed/theme-chrome.js"></script>
<script src="/etf-themed/etf-forecast.js"></script>
<script src="/etf-peers.js"></script>
```

- `site-config.js` 必须先于 `nav.js` / `theme-chrome.js` 加载；`pin-banner.js` 必须先于二者执行。
- 新增公共脚本/样式必须同步更新全部相关 HTML（11 旧页 + 5 主题页），不得只改单页。

## 3. 组件行为约定

### 置顶条 `SitePinBanner`
- `mount` 负责占位文案、请求 `/api/state`、失败降级「策略数据暂不可用」、渲染公式、挂载 `ResizeObserver` 跑马灯。
- `variant: 'legacy'` 时档位 chip 使用 `tier.color` 内联样式（旧页暗色）；`variant: 'theme'` 不加内联色，配色走 `--tc-*`。
- 容器由壳层创建：旧页 `section#globalPinBanner.card.global-pin-banner`（插在 `.ticker` 之后），主题页 `section#globalPinBanner.tc-pin`（插在 `#tcTopbar` 之后）。全站只能有一个 `#globalPinBanner`。
- 文案必须包含 `QQQ 现价 / 200日线（还差/高出 X / ±Y%） / 250日线（…）`；`/api/state.market.qqq` 缺字段显示 `--`。
- 视觉样式（容器/配色）分别在 `components.css` 与 `theme-chrome.css`；结构/跑马灯只在 `pin-banner.css`。

### 顶部导航 / 主题切换
- 全站 11 个 Tab 由 `SITE_CONFIG.TABS` 提供，顺序固定：纳指ETF / 纳指监控 / 机构 / 波动率 / M5+ 策略 / 全球流动性 / CTA 动量 / 大宗 / 美联储 / 美债回购 / 九紫离火。新 Tab 只加在配置里。
- 主题切换 6 项：默认暗色 + V1–V5；写 `localStorage['__dashboard_theme']`；旧页 `/etf` 选中主题时自动跳对应 `/etf/<theme>`；`?theme=` 直选优先。
- 导航/锚点必须可换行（`flex-wrap: wrap`），不得裁切。

### 页脚
- 全站版本号统一 `SITE_CONFIG.APP_VERSION`，旧页 `.site-foot` / 主题页 `#tcFooter` 都从配置渲染。

### 图表
- 手写 SVG，零图表库；`viewBox` 宽度跟随容器实际宽度；悬停 `requestAnimationFrame` 合并、缓存 `getBoundingClientRect`；折线末端/图例统一 `名称 (代码) 数值`。
- 涨跌标签/数值颜色按视觉规范；误差/警告用主题化语义色。

### 表格
- 表头排序用 `button` + `th[aria-sort]`，升降序切换，缺失值置底；排序纯前端，不加接口。
- 长表窄屏必须容器内滚动，不撑破页面。

## 4. 抽取与复用规则（强制）

1. 改公共行为前先 `grep` 是否已有实现/本文件登记；发现第二处复制实现，**先抽成共享文件并迁移调用方**，再改需求。
2. 禁止在页面 JS 中复制 `THEMES/TABS/APP_VERSION/PACKS/PACK_THEME_PATHS` 或置顶条渲染/跑马灯代码。
3. 共享脚本使用 IIFE + `window.*` 暴露，不引入 ESM/打包器；只读配置不修改全局业务状态。
4. 新共享样式放独立 `.css` 并登记到本文件与 HTML 加载清单；旧的选择器若被替换，必须同步更新规范文档（如 `etf-themed/spec.md`）。
5. 组件行为变更必须跑 `scripts/verify-ui.js` 全页面矩阵 + 受影响页面真实交互验证；只改调用方不验证视为未完成。
