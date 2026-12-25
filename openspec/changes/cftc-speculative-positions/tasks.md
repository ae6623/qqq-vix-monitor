# Tasks：CFTC 全球资产投机资金持仓监控（模块 5）

## 阶段 1：文档与规范

- [x] `docs/REQ-2026-12-25-资金流与仓位CFTC投机持仓监控.md` 建档并回填验收
- [x] `openspec/changes/cftc-speculative-positions/{proposal,tasks}.md` 建档
- [x] `openspec/specs/data-and-cache/spec.md` 登记 `cftc-speculative-v1` 与年度缓存 TTL
- [x] `openspec/specs/components/spec.md` 登记 `public/cftc-speculative.{js,css}` 与 `/flows` 加载顺序

## 阶段 2：服务端数据层

- [x] `lib/cftc.js` 扩展严格年度 ZIP 读取/兜底导出，保持现有接口兼容
- [x] 新增 `lib/cftc-speculative.js`：5 年年度 ZIP + Socrata 兜底 + 按年/快照 SQLite + 内存缓存 + 计算纯函数 + warmup/stale 降级
- [x] `server/routes/market-api.js` 新增 `GET /api/cftc-speculative`（`?refresh=1`）
- [x] `server/scheduler.js` 启动预热与 6 小时刷新调度

## 阶段 3：前端共享组件与页面接入

- [x] 新增 `public/cftc-speculative.js`（render、四卡、01/02/03、手写 SVG、rAF hover 浮层、esc）
- [x] 新增 `public/cftc-speculative.css`（`--cs-*` 默认暗色 + 五套主题 token、桌面 4/中屏 2/手机 1 列、对比度 ≥4.5）
- [x] `public/flows.html` 新增第 5 个顶层 section（自动编号 ⑤）
- [x] `public/flows.js` 接入加载、刷新按钮与定时刷新
- [x] `public/site-config.js` 更新 RAILS、ANALYTICS_MODULES、sub 文案
- [x] `public/nav.js` 补充 `/flows` 页底口径说明
- [x] `server/html-shell.js` flows 加载 `cftc-speculative.{css,js}` 且顺序正确

## 阶段 4：测试与验收

- [x] 新增 `scripts/test-cftc-speculative.js` 离线单测：恒等式、分位/极值排名、股指屏蔽、失败 stale 降级
- [x] 启动 `node server.js`：`/api/health`、`/api/cache/stats`、`/api/cftc-speculative` 冒烟且数值闭合
- [x] Playwright 桌面 1440×900 + 手机 390×844：0 console error / 0 pageerror / 0 失败请求 / 0px 横向溢出
- [x] Playwright 交互：折叠展开、52 周 hover 十字准线与浮层、刷新按钮正常、数值与接口一致
- [x] 五套主题与默认暗色 token/对比度抽查

## 阶段 5：收尾与提交

- [x] 更新 `docs/CHANGELOG.md`、`docs/README.md`、`README.md`、`AGENTS.md` 当日单行
- [x] tasks 全勾、proposal/REQ 状态改「已实现」
- [x] `git status` 无运行时产物/临时文件；语义化 commit 并 push `main`
