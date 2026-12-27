# Gemini 实施提示词：相似 K 线形态匹配与纳指 ETF V2 每 15 分钟预测 K 图

> 把下面整段发给 Gemini。设计以 `docs/DESIGN-2026-12-27-相似K线形态匹配与V2十五分钟预测K图方案.md`（v3）为准。

---

```markdown
你负责实现「相似 K 线形态匹配、关键点位标注与纳指 ETF V2 每 15 分钟预测 K 图」。设计已定稿，你的任务是按文档编码、测试、验收并提交。不需要再问我，按阶段推进；遇到文档没覆盖的情况，先在设计文档里补一段说明理由，再写代码。

## 先读（按顺序，全部读完再动手）
1. `AGENTS.md`：禁止开子 Agent；零 npm 依赖、零构建；共享组件单一来源；必须过 `node scripts/lint-arch.js`；默认不跑 `scripts/verify-ui.js`。
2. `docs/DESIGN-2026-12-27-相似K线形态匹配与V2十五分钟预测K图方案.md`（v3）。**先读第 0 节「v3 相对 v2 的变更」**，v2 里冲突的说法已作废。
3. `openspec/changes/kline-analog-and-etf-15m/tasks.md`：每完成一项立即勾选。
4. 参考现有实现：`lib/strategies/indicators.js`（必须复用）、`lib/etf-v2-factors.config.js` 与 `lib/etf-v2-factors.js`（因子写法）、`lib/etf-v2-engine.js` L463–L529（baseWeight=0 的行为）、`public/qqq-top3-strategy.js`（`mount` / `mountTheme` 写法）、`server/routes/market-api.js`（接口挂载处）、`server/html-shell.js`（资源注入）。

## 最容易做错的 10 件事（逐条核对）
1. **10:30 停牌是常态，不是特例。** 实测新浪 15m：513100 89 天里 81 天只有 12 根（10:45 起），159509 全部 12 根，513300 60 天 12 根 + 18 天 16 根。停牌时段没有 K 线。按设计 §4.4.1 做 `halt12 / full16 / partial` 模板分类，按**槽位标签**对齐，`partial` 日剔除。
2. **腾讯 m15 字段顺序是 开-收-高-低**，成交量单位是手（×100 转股），时间 `202612251500` 要转成 `2026-12-25 15:00`（16 字符，`db.barsPut` 会截到 16 位）。新浪是开-高-低-收、单位股。
3. **ETF 日线必须用腾讯前复权 qfq**，只在库内不足时分页回补，日常增量；东财 `push2his` 连不上，不要用。
4. **相似度要有去趋势相关 `r_detr`**，不能只靠价格水平相关；负相关截断为 0；Softmax τ=0.10 并算 ESS；同时输出全样本基准 `baseRate` 和超额 `edgePp`。
5. **形态门禁是“触点数 + 包含率”**，不是 RMSE（2 点拟合 RMSE 恒为 0）。不满足就 `type:'none'`，不画趋势线。
6. **严格 as-of**：候选样本的未来 H 根必须在 as-of 之前全部发生，并与查询窗隔 10 根。
7. **15m 正在形成的那根 K 线不参与匹配**，只画成空心“进行中”。首根收益基准用昨收。
8. **V2 只读缓存**：字段路径见设计 §4.4.4（`kv('etf').value.forecastV2.items[i].adjEstPct / adjClosePct / closeLowPct / closeHighPct / halted…`）。缓存缺失时只返回 raw 路径、隐藏锚定开关。
9. **Shadow 因子防自激**：`intraday_analog_15m` 的 `baseWeight: 0`，输入只能是未锚定的 raw 路径，在 `lib/etf.js` 调 `buildAndPersistForecastV2` 之前用本地数据同步算好（不发网络请求）。同时按 §4.4.5 写 shadow 日志并做反事实评估，否则以后无法判断要不要提权。
10. **V1 一行都不能动**；`public/kline-analog.css` 不能有 `!important` 和硬编码 Hex；`public/kline-analog.js` 不能定义 `esc()`；涨红 `var(--c-up)` 跌绿 `var(--c-down)`。

## 阶段
- **Phase 1（/m5 QQQ）**：`lib/strategies/kline-analog.config.js` → `kline-analog-core.js`（形态/点位/匹配/路径）→ `scripts/test-kline-analog.js` 先跑通 → `lib/kline-analog.js` + `GET /api/kline-analog`（挂 `market-api.js`）→ `public/kline-analog.{js,css}` → `/m5` 挂载 → `scripts/backtest-kline-analog.js` 与 `calibration` 字段。
- **Phase 2A（/etf 日 K）**：qfq 回补 → `GET /api/etf/analog?mode=daily`（含溢价天花板）→ `/etf` 挂载 + 主题页 `mountTheme()` 自动挂载（不手改 5 个主题 HTML）。
- **Phase 2B（/etf V2 15m）**：新浪/腾讯 15m 解析与 `server/scheduler.js` 增量调度 → 模板分类 → 15m 匹配 + 线性终点锚定（λ=0.75）+ 预测 K 线 → `mode=15m` → `public/site-forecast.js` 仅 V2 分支加 Tab → Shadow 因子与日志。
- **Phase 3**：组件库 / page-modules / 血缘 catalog / WorldState 登记 → specs 沉淀 → 验收。

## 完成标准
- 设计 §7.1 的单测全部通过；`node scripts/lint-arch.js` 0 error；已有单测不回归。
- `git diff` 证明 V1 零改动。
- 起 `node server.js`，冒烟 `/api/health`、`/api/kline-analog?symbol=QQQ`、`/api/etf/analog?code=513100&mode=daily`、`/api/etf/analog?code=513100&mode=15m`。
- 浏览器打开 `/m5`、`/etf?theme=default`、`/etf/cyberhud`，1440×900 和 390×844：0 console error / 0 pageerror / 0 失败请求 / 无横向溢出，交互可用，点位与接口一致。
- 把 calibration 数字、各标的 15m 可用天数与模板分布、页面实测结果写入 `docs/REQ-2026-12-27-相似K线匹配与ETF十五分钟预测K图.md` 第四节；勾完 tasks；更新 README 与 AGENTS 当日更新行；按 Phase 分开做语义化 commit 并 push。
- 最后给我一份简短报告：做了什么、实测数字、哪些地方偏离了设计及原因、已知问题。
```
