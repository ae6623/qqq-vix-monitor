# 需求记录：全站 P0 真 Bug 修复与五大 Tab 数据源去 Yahoo 单点拦截升级

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

> 再看下各个Tab，有没有可以优化的改进的，比如各个算法模块等
> 一起干，不需要问

## 二、问题根因（全站实盘巡检证据）

1. **P0-1：大脑与 `WorldState` 漏读 `rally-driver-v1` 和 `chandong-sym-QQQ`（导致漏报 84% 伪反弹 P1 预警）**：
   - `rally-driver-v1` 实际结构为 `{ snapshot: { windows: { '5', '10' } }, series }`（其中 `windows['10'].shortCoverPct = 84%`，远超 65% 警戒线），而 `fact-snapshot.js`、`brain/chains.js`、`brain/alerts.js` 直接读顶层 `rally.windows`，导致大脑显示「数据欠缺」并漏报预警；
   - `chandong-sym-QQQ` 实际 KV 键名为 `chandong-sym-QQQ` 且数据结构为 `{ payload: { score, verdict, signalsRecent } }`，而 `fact-snapshot.js` 查的是不存在的 `chandong-QQQ` 并读 `summary.score`。
2. **P0-2：`QQQ 三大稳健策略(v8)` 政体计算用对象 `last` 索引数组（`longCount` 恒为 0 且 `MA20（—）`）**：
   - `lib/qqq-top3-strategy.js` 第 270–277 行写成了 `sims[k].signalArr[last]`、`ind.ma.ma20[last]`（`last` 是 K 线对象而非下标 `n - 1`），导致 `longCount` 恒为 0、`regime.{ma20, ma50, supertrend}` 恒为 `null`，页面横幅显示 `关注 MA20（—）企稳`。
3. **P1：5 个核心 Tab（`/flows`、`/liquidity`、`/commodities` 等）裸调 Yahoo 被返回 HTML 拦截，累计 30+ 报错**：
   - `institutional` 12 条报错（QQQ/SPY/XLK 等绕开 `market-hub` 裸调 Yahoo）；
   - `liquidity` 8 条报错（`USD/JPY` 变 `❓`、`DXY` 变 `--`）；
   - `fed` 2 条报错（`QQQ`/`ZQ=F`）、`buybacks` 1 条报错（`QQQ`）；
   - `cta` 2 条报错（`ZB=F`/`DX-Y.NYB`）、`commodities` 6 条报错（`DX-Y.NYB` 导致大宗第 4 维长期显示 `DXY --`）。

## 三、解决方案

1. **修复 P0-1**：统一在 `lib/data/fact-snapshot.js`、`lib/ai/brain/chains.js`、`lib/ai/brain/alerts.js`、`lib/ai/indicator-brain.js` 中兼容解包 `rally.snapshot || rally` 与 `chandong-sym-QQQ` 的 `payload || raw`（兼容 `score`/`verdict`/`signalsRecent`）。
2. **修复 P0-2**：修正 `lib/qqq-top3-strategy.js` 数组下标 `[last]` → `[n - 1]`，并同步刷新缓存校验。
3. **修复 P1（单一来源多源降级，消除重复补丁）**：
   - `lib/data/market-hub.js`：在 `getDailyBars` 中为 `DX-Y.NYB` 增加 FRED 官方 `DTWEXBGS`（广义贸易加权美元指数）自动降级，为 `ZB=F` 增加 `TLT` 代理降级（Yahoo 被拦截时无缝切换）；
   - `lib/institutional.js`、`lib/fed.js`、`lib/buybacks.js`：美股日线统一改走 `marketHub.getDailyBars()`（新浪/腾讯优先 + 本地 SQLite 底仓），彻底告别 Yahoo HTML 拦截；`fed.js` 中 `ZQ=F` 失败时以 FRED `DGS3MO` 隐含利率平稳降级；
   - `lib/liquidity.js`：`fetchDxy()` 失败回退 FRED `DTWEXBGS`；`JPY=X` / `QQQ` / `NVDA` / `GOOGL` / `ORCL` 优先复用 `marketHub.getDailyBars()`（含腾讯外汇 `whUSDJPY` 与新浪/腾讯美股），彻底消灭 `USD/JPY ❓` 与 `DXY --`。

## 四、验收结果

### 1. 静态门禁与单测
- `node scripts/lint-arch.js`：`OK (pages=11 themed=5 js=75 css=50, escDefs=1/1, important=487/487, hardcodedHex=2073/2073)`
- `node scripts/test-qqq-top3-strategy.js`：**17/17 PASS**
- `node scripts/test-indicator-brain.js`：**5/5 PASS** · `test-cio-desk.js`：**4/4 PASS** · `test-quant-radar.js`：**4/4 PASS** · `test-ai-autopilot.js`：**9/9 PASS**

### 2. 实盘修复验证数据
- **P0-1 大脑与 `WorldState` 漏读修复**：
  - `WorldState.coreSignals.rally_driver`：`存量切仓与回补拉锯（5日回补 58.1%）`；大脑 QQQ 地图「上涨驱动力拆解」由 `数据欠缺` 恢复为 **`回补 84% / 买盘 16% (hit)`**，并自动触发 **`P1 上涨驱动力预警：近 10 日空头回补占比 84.0%（谨防伪反弹）`**；
  - `WorldState.coreSignals.chandong_qqq` & 大脑「量化买卖点(三周期)」由 `数据欠缺` 恢复为 **`55分 · 震荡分歧 · 控制仓位 (warn)`**（最近信号 `B2 · 2026-12-23`）。
- **P0-2 QQQ 三策略 `regime` 下标 Bug 修复**：
  - `getQqqTop3Strategy({ force: true })` 实测：`longCount` 由恒定 `0` 恢复为 **`3`**，`regime.ma20` 由 `null` 恢复为 **`657.03`**，政体由误判「弱势防守区」修正为 **`MA200 下方 · 右侧反弹修复`**，横幅完整展示 `MA20（$657.03）`。
- **P1 去 Yahoo 单点拦截实盘冒烟**：
  - `getFed({ force: true })`：**`errors: 0`**（原 2 条 Yahoo HTML 报错清零）；
  - `getBuybacks({ force: true })`：**`errors: 0`**（原 1 条 Yahoo HTML 报错清零）；
  - `marketHub.getDailyBars('DX-Y.NYB', { force: true })`：Yahoo 被拦截时自动无缝切至 **`fred_dtwexbgs`**（517 日完整美元指数序列，最新 `2026-12-18: 125.88`）。
