# Tasks: 美债回购长端监控 Tab（`treasury-buybacks-tab`）

- [x] 新建 `lib/buybacks.js`：采集近 2 年美国财政部 Buybacks 全量记录 + FRED DGS10/DGS30 + Yahoo QQQ，派生四维判定、KPI、累计序列、期限桶分布与近期明细
- [x] 在 `server.js` 注册 `/api/buybacks`、`/buybacks` 与启动 11 秒预热 / 30 分钟刷新
- [x] 新建 `public/buybacks.html`、`public/buybacks.js`、`public/buybacks.css`，并在全部 9 个 HTML 页面导航尾部追加「美债回购」
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 启动 `node server.js` 冒烟验证 `/api/buybacks` 并双端浏览器验收 `/buybacks`（1440×900 & 390×844）
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
