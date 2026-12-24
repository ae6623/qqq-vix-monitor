# 需求记录：全站任意站内跳转保留 sharecode 查询参数

- 日期：2026-12-24
- 项目：美股波动率与 M5+ 策略监控看板
- 状态：已实现

## 一、用户原始诉求

> 有个bug要改，https://luoyu-qqq.app.workbuddy.host/etf/cyberhud?sharecode=OAILIT5XPP 这网站里面跳转到任意的网页都要携带sharecode，否则页面会被拦截，你之前改过了，现在又出问题了。

## 二、问题根因

线上网关要求所有页面访问都带 `?sharecode=`，缺失会被拦截。历史修复（2026-12-12 `nav-sharecode-preserve`）只落在旧页公共脚本 `public/nav.js`，覆盖范围仅限旧页 `.top-nav` 链接；当前页面体系已扩展为「旧页 + 5 个五风格主题页」，主题页不加载 `nav.js`，由 `public/etf-themed/theme-chrome.js` 独立渲染顶部导航与主题切换，因此出现回归：

1. `/etf/cyberhud?sharecode=OAILIT5XPP` 顶栏 9 个 Tab 的 href 全为裸路径：`/m5`、`/ashare`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo` 与 `/etf/cyberhud`，`theme-chrome.js` 仅有 `withToken` 无 sharecode 处理。
2. 主题页右上角主题下拉跳转 `location.href = withToken('/etf/' + val)` 同样丢 sharecode。
3. 主题页模块下拉（`common-modules.js` 的 `bindModuleDropdown`）生成的站内链接只拼 `token`，丢 sharecode；主题页 HTML 内 `#styleDock` 的站内链接也是裸路径。
4. 旧页内静态内容链接同样未被覆盖：`/m5?sharecode=OAILIT5XPP` 页面里的「波动率监控 →」`/vol` 与「查看全部告警 →」`/vol#volAlerts` 仍为裸路径（旧 `nav.js` 只改写 `.top-nav` 内链接）。
5. `sessionStorage` 持久化 `__dashboard_share_qs` 也只存在于旧页 `nav.js`，主题页没有兜底。

实测（本地 8787，Playwright 1440×900）：

- `/etf/cyberhud?sharecode=OAILIT5XPP`：顶部 9 个 Tab href 均不含 `sharecode`；模块下拉 `/m5`、`/vol`、`/leading`、`/etf?theme=default` 等均不含 `sharecode`。
- `/etf?theme=default&sharecode=OAILIT5XPP` 与 `/m5?sharecode=OAILIT5XPP`：顶栏 Tab 正常带 `?sharecode=OAILIT5XPP`，但 `/m5` 内容区 `/vol`、`/vol#volAlerts` 不带。

## 三、解决方案

新增全站单一来源共享脚本 `public/site-query.js`（`window.SiteQuery`），统一负责查询参数透传、持久化与链接改写；`nav.js`、`theme-chrome.js`、`common-modules.js` 全部改走该组件，删除各自重复实现。

- `SiteQuery.search()`：返回当前需要透传的查询串（以 `?` 开头或空串）。读取当前 `location.search`，剔除 `theme` 与 `cfg_*` 这类一次性参数；若当前 URL 无 `sharecode` 则从 `sessionStorage['__dashboard_share_qs']` 合并兜底（当前参数优先）。
- 初始化时：当前 URL 带 `sharecode` 则持久化到 `sessionStorage['__dashboard_share_qs']`；当前 URL 不带但会话已保存过 `sharecode` 则把 `sharecode` 补回当前 URL（`history.replaceState`，不破坏已有 `theme` 参数）。
- `SiteQuery.append(href)`：跳过 `#` 锚点、外链（协议/`//`）、非同源链接；其余站内链接保留自身 query 与 hash，并合入当前透传参数（确保 `sharecode`、`token` 在切换页面后不丢）。
- `SiteQuery.apply(root)`：批量改写 `root` 内所有站内 `a[href]`；脚本加载即对 `document` 执行一次，`load` 后再执行一次，覆盖静态内容链接与主题页 `#styleDock`。
- 全局文档捕获阶段点击监听：点击任意站内 `a[href]` 时兜底补全查询参数，覆盖运行时动态生成的链接。
- `nav.js`：删除私有 `SS_KEY`/`qs` 持久化与 `.top-nav` 局部点击兜底，导航链接与主题切换统一走 `SiteQuery.append`。
- `theme-chrome.js`：`withToken` 改为基于 `SiteQuery.append` 的 `withQuery`，顶部 Tab、主题切换均透传当前 query。
- `common-modules.js`：`withToken` 优先走 `SiteQuery.append`，并在生成模块下拉菜单后调用 `SiteQuery.apply(menu)`。
- 加载顺序：旧页由 `server/html-shell.js` 的 `BASE_JS` 在 `site-config.js` 之前引入 `/site-query.js`；5 个主题页在 `common-modules.js` 之前引入 `/site-query.js`（全部 14 个 HTML 页面同步）。

## 四、验收结果

本地 8787 实测（`node --check` 全部改动 JS 通过；`/api/health` 200，pid 42532；Playwright 本机 Chrome）：

1. **主题页链接覆盖**：`/etf/cyberhud?sharecode=OAILIT5XPP` 共 26 个站内链接（9 个顶栏 Tab + 7 个 `#styleDock` + 10 个模块下拉），缺失 sharecode 数 = 0；顶栏 href 全部为 `/m5?sharecode=OAILIT5XPP` 等带参路径，`sessionStorage['__dashboard_share_qs']='?sharecode=OAILIT5XPP'`，横向溢出 0。
2. **sharecode + token 共存**：`/etf/cyberhud?sharecode=OAILIT5XPP&token=abc` 26 个站内链接缺失 0，顶栏为 `?sharecode=OAILIT5XPP&token=abc`，持久化值一致。
3. **sessionStorage 兜底**：新会话访问 `/etf/cyberhud?sharecode=FRESH123` 后再访问无参数 `/etf/cyberhud`，地址栏自动补回 `?sharecode=FRESH123`；点击顶栏「策略与风控」→ `/m5?sharecode=FRESH123`，再点内容区「波动率监控 →」→ `/vol?sharecode=FRESH123`。
4. **关键点击与切换**：主题页点击顶栏「策略与风控」→ `/m5?sharecode=OAILIT5XPP`；点「波动率与情绪」→ `/vol?sharecode=OAILIT5XPP`；主题下拉选 V1 → `/etf/editorial?sharecode=OAILIT5XPP`；选默认 → `/etf?sharecode=OAILIT5XPP`（`theme` 一次性参数已剔除）；旧页 `/etf?theme=default&sharecode=OAILIT5XPP` 切 V1 → `/etf/editorial?sharecode=OAILIT5XPP`；旧页 `/m5` 内容区链接为 `/vol?sharecode=OAILIT5XPP` 与 `/vol?sharecode=OAILIT5XPP#volAlerts`。
5. **全量双视口扫描**：5 个主题页 × 1440×900 / 390×844、9 个旧页路由 × 双视口：站内链接缺失 sharecode 均为 0，`documentElement.scrollWidth - clientWidth = 0`，console error 0、pageerror 0。`networkidle` 冒烟（cyberhud 390×844、`/m5` 1440×900）：console error 0、pageerror 0、失败请求 0、溢出 0。

