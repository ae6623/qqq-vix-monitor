# 任务清单：纳指 ETF V1/V2 校准、复盘对照与差异双口径

## 阶段 0：文档与拆解

- [x] 读取分析文档与方案文档，确认 V1 仅允许 QQQ 日线新鲜度/补齐/stale 改动
- [x] 编写 `docs/REQ-2026-12-22-纳指ETF预判V1V2校准与复盘优化.md`
- [x] 编写 `openspec/changes/etf-v1v2-calibration-review/proposal.md`（含放弃方案）
- [x] 编写本 `tasks.md`

## 阶段 1：P0 数据源新鲜度与 V2 同口径复盘

- [x] `lib/etf.js`：`fetchQqqExtendedQuote` 回退链保留 `usTradeDate`
- [x] `lib/etf.js`：`collect()` 用 `emQqqMeta / qqqExtended.usTradeDate` 校验 `qqqHist` 末日，美股非交易时段补齐并合并写回 `daily_closes`
- [x] `lib/etf.js`：输出 `forecast.qqqDailyBackfilled / qqqStale / dataQuality`，新增 `weekdayGapCount` 与 `latestCompletedUsTradingDate`
- [x] `lib/etf.js`：修复 `emQqqMeta.tradeStatus` 门控，避免盘中未收盘价落库
- [x] `lib/etf.js`：新增 `review.items[].v2`、`review.v2`（开盘/收盘/实时 + win5 + 无快照标记）
- [x] `lib/etf.js`：新增 `review.compareHistory`（严格共同交易日交集、`sufficient >= 20`、`daily` 最近 15 日）
- [x] `lib/etf.js`：`research.backtest.v2Compare` 同步共同样本字段
- [x] `public/site-forecast.{js,css}`：V1 依据栏补齐/滞后提示 `.sfc-data-hint`

## 阶段 2：P1 差异双口径、V2 校准与复盘 UI

- [x] `lib/etf.js`：新增 `V2_CALIB` / `v2Sigma20`
- [x] `lib/etf.js`：逆势微扰阻尼（`|rReg|>=1.0`、`0.005<|delta|<=0.45`、反号、`wQqq=0` → ×0.55）
- [x] `lib/etf.js`：趋势回吐阻尼（`driverPrePct>=1.0 && zPrem<0.8` → paused/limited 0.55，正常 0.75）+ `ouFade` clamp `[0.12,1.25]`
- [x] `lib/etf.js`：开盘/收盘最小半宽下限（`0.26*sigma20` clamp [0.35,0.60]；`0.32*sigma20` clamp [0.42,0.72]）
- [x] `lib/etf.js`：V2 快照写有效驱动 + `counterNoiseDampApplied`，盘前锚点锁定不重复阻尼
- [x] `public/etf-diff.{js,css}`：拆分为「即时贴近度（盘中动态）」与「历史累计对照（共同样本）」两组
- [x] `public/etf-diff.{js,css}`：`daily.length >= 2` 时渲染可折叠逐日回溯表，窄屏容器内滚动
- [x] `public/etf.js` + `etf.css`：每日复盘 V2 KPI 摘要 + 每卡片 V2 行（误差/方向区间标签/胜出徽章/无快照灰显）
- [x] `public/etf-diff.js`：历史徽章 `<20` 正确转义（`&lt;20`），移除未使用的 V2 收盘误差变量与缺失的 V1 收盘胜者比较

## 阶段 3：P2 分行情桶与长期闭环

- [x] `lib/etf.js`：`compareHistory.buckets` 输出 `strong_up / strong_down / range / halt` 四桶 `{days, open, close, realtime}`
- [x] `lib/etf.js`：`research.backtest.v2Compare.buckets` 同步输出，`overlapDays < 20` 强制提示样本不足

## 阶段 4：验证与文档沉淀

- [x] `node --check` 检查 `lib/etf.js`、`public/etf-diff.js`、`public/etf.js`、`public/site-forecast.js`
- [x] 接口冒烟：`/api/health` 200；`/api/etf` 校验 QQQ 补齐标志、`review.v2`、`review.compareHistory`、`buckets`
- [x] 离线回放 12-21：开盘 MAE 0.35pp、区间 2/3、收盘误差收敛 0.33–0.40pp；12-22 门控不触发
- [x] Playwright 真实浏览器：`/etf` 桌面 1440×900 与手机 390×844 0 console/page error、无横向溢出、历史表容器内滚动
- [x] 五主题页桌面冒烟：0 error / 0 failed / 无横向溢出
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/components/spec.md`
- [x] 更新 `docs/README.md`、`README.md`、`AGENTS.md` 更新说明（同日单行）
- [x] 未运行 `scripts/verify-ui.js`（默认不跑，用户未要求全量回归）
