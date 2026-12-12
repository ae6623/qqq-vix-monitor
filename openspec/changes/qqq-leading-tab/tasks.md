# Tasks: QQQ 先行与半导体趋势预判 Tab（`qqq-leading-tab`）

## 阶段一：服务端数据与预判引擎
- [x] 新建 `lib/leading.js`：实现 4 路并发日线采集、`SOXX`/`SOXL` 专项分析（含 3x 波动损耗）、比值序列（`QQQE/QQQ`、`XLY/XLP`、`HYG/LQD`、`HG/GC`）、Mag7 矩阵、四维 `buildLeadingVerdict()` 及 SQLite/内存缓存
- [x] 在 `server.js` 注册 `/api/leading`、`/leading` 路由与启动预热 / 30 分钟定时刷新

## 阶段二：前端页面与五页导航
- [x] 新建 `public/leading.html`、`public/leading.js`、`public/leading.css`，实现顶部预判卡、SOXX/SOXL 专项卡与归一化对比图、广度/跨市场/估值表（支持展开 K 线 + QQQ 叠加）、Mag7 矩阵
- [x] 在 `public/vol.html`、`public/index.html`、`public/liquidity.html`、`public/cta.html` 顶部导航尾部追加 `<a href="/leading">QQQ 先行</a>`

## 阶段三：测试、规范沉淀与提交
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 启动 `node server.js` 冒烟验证 `/api/leading` 与 `/leading`
- [x] 真实浏览器双端验收（1440×900 & 390×844），确认零 console error、无横向溢出、交互正常
- [x] 完成 openspec 与 REQ 文档，语义化提交并 push
