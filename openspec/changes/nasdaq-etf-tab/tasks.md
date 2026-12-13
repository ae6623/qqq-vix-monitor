# Tasks: 纳指 ETF 监控 Tab（`nasdaq-etf-tab`）

- [x] 新建 `lib/etf.js`：采集东财 `513100`/`513300`/`159509` 实时行情+IOPV、历史日线+成交量、官方净值+申赎状态 + Yahoo `QQQ`，派生溢价曲线、申赎统计、放量指标、00:00/09:00 隔夜 QQQ 传导预判与四维判定
- [x] 在 `server.js` 注册 `/api/etf`、`/etf` 路由与启动 SQLite 预热 / 30 分钟定时刷新
- [x] 新建 `public/etf.html`、`public/etf.js`、`public/etf.css`，并在 `public/nav.js` 的 `TABS` 第 2 位插入「纳指ETF」
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 启动 `node server.js` 冒烟验证 `/api/etf` 并双视口浏览器验收 `/etf`（1440×900 & 390×844）
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
