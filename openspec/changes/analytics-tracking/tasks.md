# Tasks：全站埋点（PV / UV / 点击 / 曝光 / 复制 / 页面流转 / 主题与模块排行）与共享页脚统计

## 文档与规范
- [x] 写 REQ 与 openspec proposal/tasks
- [x] 更新 `openspec/specs/components/spec.md`（SiteAnalytics / SiteFooter 四行、高亮、主题排行、模块 CTR、点分命名与 16 页加载清单）
- [x] 更新 `openspec/specs/data-and-cache/spec.md`（埋点 TTL/缓存/7 张表结构/主题与模块维度/保留期/页脚接口）
- [x] 更新 `openspec/specs/testing/spec.md`（埋点断言、页脚高亮/模块/主题/对齐全量与接口验收）
- [x] 更新 `README.md` 与 `AGENTS.md` 顶部更新说明

## 实现
- [x] `lib/db.js` 新增埋点 7 张表（含 `analytics_module_clicks` 与 `theme` 列迁移及旧数据 CASE 回退）与 `analyticsFlush / analyticsQuery / analyticsPrune`（含 JSON 降级）
- [x] 新增 `lib/analytics.js`：内存聚合缓存、IP/UA/访客标识、PV/点击/曝光/复制校验、主题排行（排除 `default`）、模块 CTR 排行（`rankModules` 输出 `modules/topModule`）、30s 定时异步落库、退出兜底、summary/overview 叠加未落库缓存
- [x] `server.js` 接入 `analytics.start()`、`POST /api/analytics/collect`、`GET /api/analytics/summary|count` 与 `/api/cache/stats` 统计
- [x] 新增共享 `public/site-analytics.js`（visitorId 持久化、PV + theme、点击含模块归属、点分模块曝光、复制含内容、批量 sendBeacon/fetch）
- [x] `public/site-config.js` 新增 `SITE_CONFIG.ANALYTICS_MODULES` 点分模块映射（`主题.一级.二级.三级…` 无限层级，大模块跨主题统一）
- [x] 全部 16 个 HTML 引入 `/site-analytics.js`
- [x] 共享 `site-footer.{js,css}` 四行：版本号、访问次数/访问人数/当前在线（高亮）、最受欢迎的模块（点击率最高）、最下方最受欢迎的主题（排除默认、不显示数字）；紧凑靠上对齐
- [x] 收敛 `.wrap` 与主题页主容器底部 padding 至 12px，消除页脚上方大段留白
- [x] `scripts/verify-ui.js` 增加 `analyticsReady`、`#visitCount`、`.visit-online` 高亮、`#topModule`、`#topTheme` 断言

## 验收
- [x] `curl` 实测 collect / summary / count / cache stats，确认 IP 落库、主题排行排除 `default`、模块 CTR 排行与 30s 异步刷库
- [x] Playwright 实测页面 PV/点击/曝光/复制上报、模块点击归属与 A.B.C 点分命名、页脚四行渲染/高亮/对比度/无溢出
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 将实测数字写入 REQ 与 proposal，状态改「已实现」
- [x] 语义化 commit 并 push
