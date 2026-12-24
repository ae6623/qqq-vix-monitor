# 提案：服务端路由跳转改为客户端跳转壳页以保留 sharecode

- 状态：已实现
- 日期：2026-12-24
- 关联需求：[REQ-2026-12-24-根路径跳转保留sharecode](../../../docs/REQ-2026-12-24-根路径跳转保留sharecode.md)

## 为什么做

线上网关会从服务端 `302` 响应的 `Location` 中剥离 `sharecode`（保留 `token`），根路径 `/` 与旧路由兼容跳转（`/cta`、`/institutional`、`/fed`、`/buybacks`）落到无 `sharecode` 的页面后被网关 403 拦截。本地服务端 302 携带 query 正常，问题只出现在线上网关链路。

## 设计决策

1. **服务端 `302 Location` 统一替换为 `200` 客户端跳转壳页**
   `server/routes/pages.js` 新增单一 helper `sendClientRedirect(res, targetPath, targetHash)`，根路径与全部旧路由兼容项共用。返回极简 HTML，内联脚本执行 `location.replace(target + location.search + (targetHash || location.hash))`，浏览器发起目标请求时完整携带原始查询串与 hash，网关无 `Location` 可清洗。
2. **目标 hash 与查询串按合法顺序拼接**
   地址固定为 `路径 + ?查询串 + #hash`，同时修复旧实现 `/liquidity#fed?token=abc` 把 query 放到 hash 后的缺陷；目标路由自带 hash 时优先目标 hash，否则继承当前 `location.hash`。
3. **响应禁用缓存**
   壳页返回 `Cache-Control: no-store` 与 `text/html; charset=utf-8`，避免网关/浏览器缓存跳转结果。
4. **不依赖服务端读取 sharecode**
   即使网关在转发上游请求时清洗查询参数，壳页只读浏览器侧 `location.search`，仍能原样保留地址栏参数。

## 放弃的方案

- **继续使用 302 并把 query 放进 `Location`**：线上网关实测会剥离 `Location` 中的 `sharecode`，本地正常但线上必现，不能解决。
- **修改 WorkBuddy 网关配置**：网关由平台托管，本仓库无法配置或部署网关规则。
- **根路径直接返回 `/etf` 页面（200 不改地址）**：地址栏停留在 `/`，页面主题/导航激活态与主题路径判定依赖 `/etf` 及 `/etf/<theme>`，改动面大且偏离既有路由语义。
- **把 sharecode 放进 `Location` 的 hash**：非标准，需要额外解析 hash 还原查询串，且仍可能被网关/浏览器规范化处理。
- **仅修根路径**：旧路由 `/cta`、`/institutional`、`/fed`、`/buybacks` 使用同一 302 机制，会留下同类缺陷，违反「同类全量修」。

## 风险与回滚

- 风险：极少数禁用 JavaScript 的客户端无法自动跳转，壳页提供 `<noscript>` 链接兜底；搜索引擎会看到跳转壳页（非目标场景）。
- 回滚：将 `server/routes/pages.js` 中 `sendClientRedirect` 调用恢复为原 `302 Location` 响应即可，不涉及数据与缓存。
