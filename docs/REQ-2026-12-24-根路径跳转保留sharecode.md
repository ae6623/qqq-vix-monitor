# 需求记录：根路径与旧路由跳转保留 sharecode 查询参数

- 日期：2026-12-24
- 项目：美股波动率与 M5+ 策略监控看板
- 状态：已实现

## 一、用户原始诉求

> https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC 直接跳转到了etf 但是sharecode还是丢了，你试试

## 二、问题根因

线上入口 `https://luoyu-qqq.app.workbuddy.host/?sharecode=...` 由服务端 `server/routes/pages.js` 返回 `302 Location: /etf?sharecode=...`；本地实测该响应正确，但线上 WorkBuddy/openresty 网关会从下游 `Location` 响应头中剥离 `sharecode` 参数（保留 `token` 等其他参数），导致浏览器最终落到裸 `/etf` 并被网关 403 拦截。

实测（2026-12-24，`curl -I`）：

- 本地 `http://127.0.0.1:8787/?sharecode=Z53PBXNMAC` → `302 Location: /etf?sharecode=Z53PBXNMAC`
- 线上 `https://luoyu-qqq.app.workbuddy.host/?sharecode=Z53PBXNMAC` → `302 Location: /etf`（`Server: openresty`、`X-Cube-Retcode: 330302`）
- 线上 `/?sharecode=Z53PBXNMAC&token=abc` → `302 Location: /etf?token=abc`，仅 `sharecode` 被剥离
- 同类旧路由兼容跳转同样中招：
  - `/cta?sharecode=Z53PBXNMAC&token=abc` → `302 Location: /flows?token=abc`
  - `/fed?sharecode=Z53PBXNMAC&token=abc` → `302 Location: /liquidity#fed?token=abc`（此外旧实现把 query 拼在 hash 之后，`token` 也未生效）
- 线上 `GET /etf` 无参返回 403，说明网关确实会拦截丢失 sharecode 的页面；`/etf?sharecode=...` 返回 200 且已加载最新 `site-query.js`。

## 三、解决方案

服务端不再用 `302 Location` 做站内路由跳转（网关会清洗 `Location` 中的 `sharecode`），改为返回 `200 text/html` 客户端跳转壳页，由浏览器携带当前 `location.search` 与 `location.hash` 执行 `location.replace`，新请求由客户端完整发出，网关不会剥离。

- `server/routes/pages.js` 新增 `sendClientRedirect(res, targetPath, targetHash)`：返回 `Cache-Control: no-store` 的极简 HTML，内联脚本执行 `location.replace(target + location.search + (targetHash || location.hash))`，附 `<noscript>` 兜底链接。
- 根路径 `/` 改为 `sendClientRedirect(res, '/etf', '')`，保留 `?sharecode=`、`token` 与 hash。
- `LEGACY_TAB_REDIRECTS` 的 `/cta`、`/institutional`、`/fed`、`/buybacks` 全部改为同一壳页跳转；目标 hash 独立传递，输出顺序固定为 `路径 + 查询串 + hash`，修复原 `/liquidity#fed?token=abc` 的错误拼接。
- 前端 `public/site-query.js` 仍负责落地后的参数持久化与后续站内链接透传，无需改动。

## 四、验收结果

本地 8787 实测（`node --check server/routes/pages.js` 通过；`/api/health` 200；Playwright 本机 Chrome）：

1. `curl -i 'http://127.0.0.1:8787/?sharecode=Z53PBXNMAC'` → `200 OK`、`Content-Type: text/html; charset=utf-8`、`Cache-Control: no-store`，响应体包含 `location.replace("/etf" + location.search + "" + location.hash)`；`/fed?sharecode=Z53PBXNMAC&token=abc` → 200，脚本为 `location.replace("/liquidity" + location.search + "#fed")`，不再返回 302。
2. Playwright 6 条路由 × 1440×900 / 390×844 双视口 = 12/12 通过：
   - `/?sharecode=Z53PBXNMAC` → `/etf/cyberhud?sharecode=Z53PBXNMAC`
   - `/?sharecode=Z53PBXNMAC&token=abc#sec` → `/etf/cyberhud?sharecode=Z53PBXNMAC&token=abc#sec`
   - `/cta?sharecode=Z53PBXNMAC&token=abc` → `/flows?sharecode=Z53PBXNMAC&token=abc`
   - `/fed?sharecode=Z53PBXNMAC&token=abc` → `/liquidity?sharecode=Z53PBXNMAC&token=abc#fed`
   - `/institutional?sharecode=Z53PBXNMAC` → `/flows?sharecode=Z53PBXNMAC#cftc`
   - `/buybacks?sharecode=Z53PBXNMAC` → `/liquidity?sharecode=Z53PBXNMAC#buybacks`
   全部 `console.error = 0`、`pageerror = 0`、横向溢出 `0`；仅既有外链 `cdn.jsdelivr.net/.../workbuddy-analytics` 在连续跳转中被中止（非站内请求，此前验收同样存在）。
3. 落地后 `sessionStorage['__dashboard_share_qs'] = '?sharecode=Z53PBXNMAC&token=abc'`，顶栏前 3 个链接为 `/etf/cyberhud?...`、`/m5?...`、`/ashare?...` 均携带 sharecode 与 token。
