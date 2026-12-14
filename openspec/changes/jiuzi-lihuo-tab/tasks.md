# Tasks: 九紫离火监控 Tab（`jiuzi-lihuo-tab`）

- [x] 新建 `lib/lihuo.js`：原生农历/干支/黄道吉日/水命水火既济推演 + 6 大离火资产与 QQQ 采集及强弱打分
- [x] 在 `server.js` 注册 `/api/lihuo`、`/lihuo` 与启动 SQLite 预热 / 30 分钟刷新
- [x] 新建 `public/lihuo.html`、`public/lihuo.js`、`public/lihuo.css`，并在 `public/nav.js` 尾部追加「九紫离火」
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 启动 `node server.js` 冒烟验证 `/api/lihuo` 并双视口浏览器验收 `/lihuo`（1440×900 & 390×844）
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
