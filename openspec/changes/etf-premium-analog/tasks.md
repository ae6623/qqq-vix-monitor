# Tasks: `etf-premium-analog`

## Phase 1：纯算法与离线单测
- [x] 新建 `lib/strategies/premium-analog-core.js`：3日 EMA 平滑、滚动 OU 基准、四维水位-形态-区间-量能相似度 + 申赎体制乘子 + NMS 独立波段去重、半参数自适应融合、溢价 0.618 与走廊点位、方案 α 正交联合推演与双 0.618 共振判定
- [x] 新建 `scripts/test-premium-analog.js`：验证平滑降噪、OU 新高退化、NMS 独立波段、正交联合零双重计数、严格 as-of 防泄漏与实盘三标的回归

## Phase 2：数据服务与双模式接口
- [x] 新建 `lib/premium-analog.js`：复用 `kv('etf')` 的 `dynPremHist`/`navHist`/`kill5d`/`corridor` 与 `market_bars` 成交额，落盘 `kv('etf-prem-hist:' + code)` 并提供内存缓存与 `getPremiumAnalog`
- [x] 扩展 `lib/kline-analog.js` `getEtfAnalog` 支持 `withPremium=1` 联合正交输出
- [x] `server/routes/market-api.js` 挂载 `GET /api/etf/premium-analog` 并在 `/api/etf/analog` 透传 `withPremium`

## Phase 3：共享前端一核双视图
- [x] 扩展 `public/kline-analog.{js,css}`：视图 A（`[✓ 叠加溢价]` 开关 + 桌面 26% 同步溢价副图带 + 共享十字准星联合浮层 + 双 0.618 共振胶囊 + 移动端紧凑胶囊）与视图 B（`renderPremium` 独立溢价走势详图 + 点位卡 + `kill5d` 交叉验证 + Top-K 独立波段表）
- [x] `public/site-forecast.js` 在左右双栏相似 K 线正下方挂载默认收起的 `<details class="ka-prem-fold">` 按需渲染视图 B（经由共享 `renderDualEtf` 统一挂载，零侵入 `site-forecast.js`）

## Phase 4：验证与归档
- [x] 运行 `node scripts/test-premium-analog.js`、`node scripts/test-kline-analog.js`、`node scripts/lint-arch.js` 全通过
- [x] 接口冒烟 + Chrome 浏览器实测（`/etf` 1440×900 与 390×844，验证开关切换、悬停联合浮层、折叠展开视图 B、0 error / 0px 溢出）
- [x] 补齐 REQ 验收、勾选 tasks、同步 `README.md` / `AGENTS.md` 并 commit & push
