# 任务清单：首页自动跳转纳指 ETF + 九紫离火新增谷歌与 Anthropic（ANT）

## 阶段一：首页跳转与波动率路由

- [x] `server.js` 根路径 `/` 302 跳转 `/etf`（保留 query），移除 `/` → `vol.html` 映射
- [x] `public/site-config.js` 波动率 Tab 与 `RAILS` 改为 `/vol`
- [x] `public/nav.js` 口径说明键改为 `/vol`
- [x] `public/index.html`、`public/etf-themed/common-modules.js` 波动率链接改为 `/vol`
- [x] `public/site-analytics.js` 移除 `/` 的 m5 归属
- [x] `scripts/verify-ui.js` 旧页矩阵 `/` 改为 `/vol`

## 阶段二：九紫离火新增 GOOGL / ANT

- [x] `lib/lihuo.js` 资产列表扩为 8 只（追加 GOOGL、ANT）
- [x] 日线采集补新浪美股日 K 与东财实时报价兜底，允许 ≥2 条记录
- [x] `calcAssetScore` 兼容不足 20 日新股，缺失指标返回 null
- [x] `public/lihuo.html` / `public/lihuo.js` / `public/site-config.js` 去除「六大」写死文案
- [x] `public/lihuo.css` 资产网格自适应列数

## 阶段三：文档与验收

- [x] 编写 `docs/REQ-2026-12-21-首页跳转ETF与九紫离火新增谷歌ANT.md`
- [x] 更新 `openspec/specs/`（ui-layout / components / testing / etf-themed / data-and-cache）
- [x] 更新 `README.md`、`AGENTS.md` 更新说明行
- [x] 接口冒烟 + 浏览器桌面/手机实测（见 REQ 第四节）
