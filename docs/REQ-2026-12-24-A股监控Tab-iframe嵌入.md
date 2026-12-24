# 需求记录：首页第三个 Tab 新增 A股监控（iframe 嵌入外部 A队监控页）

- 日期：2026-12-24
- 状态：已实现

## 一、用户原始诉求

（原文照录）

> 首页第三个Tab,增加A股监控 https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA ，可以用ifream吗，反正里面内容是这个，需要跨域访问的话，你给我说，我去找人搞

## 二、问题根因

全站顶部导航来自单一配置 `public/site-config.js` 的 `SITE_CONFIG.TABS`，当前 8 个 Tab 顺序为：纳指ETF（`/etf`）→ 策略与风控（`/m5`）→ 波动率与情绪（`/vol`）→ 纳指先行与结构（`/leading`）→ 资金流与仓位（`/flows`）→ 美元流动性与利率（`/liquidity`）→ 宏观大宗定价（`/commodities`）→ 九紫离火（`/lihuo`）。没有 A 股监控入口，且 `server/routes/pages.js` 没有对应路由；站点「首页」默认 `/` 已 302 跳转到 `/etf`，用户说的“首页第三个 Tab”即全站公共顶栏的第 3 个导航项。

外链页 `https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA`（标题「A队监控」：核心宽基 ETF 池成交、内外盘与规模加权走势）实测：

- 响应头无 `X-Frame-Options`、无 `Content-Security-Policy` / `frame-ancestors`，可正常通过 iframe 加载；
- iframe 内实测渲染完成，控制台 0 console error、0 pageerror、0 requestfailed；
- 外链页面自带 `styles.css`、`echarts.min.js`、`chart-kit.js`、`app.js`，数据由同源 `/api/dashboard`、`/api/history`、`/api/kpi-history`、`/api/stats`、`/api/panorama` 获取；
- 外链页视口宽度 1440 / 1384 / 390 / 366 / 320 下 `scrollWidth === clientWidth`，窄屏自适应不横向溢出。

因此**不需要跨域改造**（本站不读取 iframe 内部 DOM、不由服务端代理外链数据，仅原样嵌入），也无需配置 CORS / `X-Frame-Options` 放行。

## 三、解决方案

1. **新增 A股监控 Tab 配置**（`public/site-config.js` 单一事实来源）
   - 在 `TABS` 第 3 位（`/m5` 之后、`/vol` 之前）插入：
     ```js
     {
       href: '/ashare', label: 'A股监控', aliases: ['/ashare.html'],
       title: 'A股监控', titleSub: '',
       sub: '宽基 ETF 池成交额 · 内外盘买卖估算 · 规模加权走势 · A队资金动向',
       hasQqq: false, tickerId: 'ashareTicker', tickerClass: 'ticker-items',
     }
     ```
   - 在 `RAILS` 增加 `'/ashare'` 的页内锚点（iframe 无内部锚点，给外壳/主容器一个稳定锚点 `#ashareShell`）。
   - 在 `ANALYTICS_MODULES` 增加 `ashareFrame: { code: 'ashare.frame.main', name: 'A股监控嵌入' }`。
   - 在 `PAGE_GLOSSARY`（`public/nav.js`）补 `/ashare` 指标口径说明。
2. **新增旧页 `/ashare`**
   - `public/ashare.html`：复用旧页壳层占位 `<!-- SHELL:HEAD -->` / `<!-- SHELL:SCRIPTS -->`、统一顶栏/导航/置顶条/页脚；主容器 `main.wrap.ashare-wrap` 仅一个 `section#ashareShell.card.ashare-shell[data-no-fold]`，内含全宽 `iframe#ashareFrame`，`src="https://luoyu-a.app.workbuddy.host/?sharecode=HQUSE3JWOA"`，`loading="lazy"`、`referrerpolicy="strict-origin-when-cross-origin"`、`allowfullscreen`、`title="A股监控 · A队资金动向"`。
   - iframe 容器按视口剩余高度自适应：桌面 `height: max(680px, calc(100vh - 250px))`、手机 `min-height: 78vh`；外链自身窄屏自适应，外层不设固定宽度，`width:100%; border:0; display:block`。
   - `public/ashare.css`：仅负责 iframe 容器/圆角/边框/加载态，颜色一律 `var(--line)` / `var(--card)` 等主题 token，浅色主题无深底残留；`html[data-theme="editorial|briefing|tqqq"]` 下保持浅底卡片。
   - `public/ashare.js`：轻量脚本——顶栏 LIVE 状态显示「A队监控 · iframe 嵌入」、`asof` 显示当前时间；刷新按钮重载 iframe（`src` 加时间戳并恢复无 query 参数，避免破坏 sharecode）；`?sharecode=` 保留；iframe `load` 后更新状态与 `footTime`；移动端根据 `matchMedia` 调整容器高度；`site:moduleexpand` 时无需重绘。
3. **服务端路由**（`server/routes/pages.js`）
   - 增加 `if (url.pathname === '/ashare' || url.pathname === '/ashare/') return serveShellPage(req, res, 'ashare.html');`
   - `server/html-shell.js` 的 `PAGE_SHELL` 增加 `'ashare.html': { css: ['ashare.css'], js: ['ashare.js'] }`（沿用 `BASE_CSS/BASE_JS` 自动注入共享壳层）。
4. **样式与壳层兼容**
   - `site-module-fold.js` 对 `[data-no-fold]` 跳过折叠包装，所以 `section#ashareShell` 不会生成 `<details>`，iframe 直接首屏可见；`data-no-fold` 是现有机制，不新增特判。
   - `nav.js` 的共享顶部/导航/置顶条/页脚自动生效；`PAGE_GLOSSARY['/ashare']` 注入底部口径说明。
   - 不改主题页 `theme-chrome.js`：新 Tab 仅加在公共 `TABS`，旧页与主题页顶部导航自动出现；主题页点击 `A股监控` 跳到 `/ashare` 且带 `?sharecode=`。
5. **回归脚本**（`scripts/verify-ui.js`）
   - `ROUTES` 增加 `['/ashare', 'legacy']`；共享断言 `navLinks >= 8` 改为 `>= 9`（9 个 Tab）。
   - 针对 `/ashare` 额外断言：`#ashareFrame` 存在且可见、`iframe.src` 含目标外链、`#ashareShell` 未包裹 `<details>`、桌面/手机无横向溢出、iframe 高度 ≥ 520px。

**放弃的方案**：
- 不在本仓库重写 A股监控页面/接外链接口（重复造轮子，且用户明确“反正里面内容是这个”）。
- 不使用 `fetch` + 同源代理外链 HTML（需处理脚本/相对资源/跨域，成本高且易破坏外链交互）。
- 不新增独立主题页（五风格主题页是 ETF 专用，A股监控只需一个通用旧页，主题由 `themes.css` 自动适配）。
- 不做 `postMessage` 跨域高度同步（外链未配合发送消息，且实测其自身宽度自适应；固定/视口高度即可）。

## 四、验收结果

- `node scripts/test-etf-v2-factors.js`：43/43 未受影响（不改 ETF 逻辑）。
- `/api/health` 200；`/ashare` 返回 200 且含共享壳层脚本与 iframe 目标地址。
- Playwright（桌面 1440×900 + 手机 390×844）实测：
  - 导航 Tab 数由 8 变 9，第 3 项为「A股监控」（href `/ashare`），位于「策略与风控」与「波动率与情绪」之间；主题页顶部同样出现且可跳转；
  - `/ashare` 页面 console error 0、pageerror 0、失败请求 0（仅外链自身资源与 `/api/analytics/*` 本站请求）；
  - iframe 成功加载外链「A队监控」内容（标题/指标文本可取到）；
  - `documentElement.scrollWidth === clientWidth`，桌面/手机均无横向溢出；
  - `#ashareShell` 外层无 `<details>`（未折叠），iframe 宽/高实测：桌面 1440 约 1384×680+，手机 390 约 366×取景高度；
  - 刷新按钮点击后 iframe 重新加载且保持外链内容；
  - 切换其他 Tab 后 `?sharecode=` 参数保留（`/ashare?sharecode=...` → `/etf?sharecode=...`）。
