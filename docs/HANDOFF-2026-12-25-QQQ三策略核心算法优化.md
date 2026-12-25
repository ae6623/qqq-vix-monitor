# QQQ 三策略核心算法优化交接（给 Gemini）

- 日期：2026-12-25
- 范围：只优化 `超级趋势 / 50-20 均线 / 海龟突破` 三个策略的核心信号算法，不需要读其他文档、不需要跑测试、不改前端
- 目标文件：`lib/qqq-top3-strategy.js`（单文件即可完成；前端 `public/qqq-top3-strategy.js` 保持现有字段契约不用改）

## 零、当前问题（截图红圈信号）

| 截图信号 | 日期 | 接口 `reason` | 触发代码 |
|---|---|---|---|
| 绿▼ `$695.77`（上涨途中卖出） | 2026-05-06 | 成本止盈：收盘较持仓成本 ≥ +20%，减至半仓 50% | `decidePosition` `profitHit`（L427、L441-445） |
| 红▲ `$723.28`（阶段顶部买入） | 2026-07-09 | 新看多信号，补至满仓 100% | `runMa5020` 状态翻转（L375-390）+ `newBullish`（L447-451） |
| 绿▼ `$647.05`（急跌后低位卖出） | 2026-11-05 | 看空且收盘跌破 MA200，减至半仓 50% | `riskBear`（L426、L429-435），三策略同日触发 |

核心问题：
1. `runMa5020` 用「收盘 > MA50 转多、收盘 < MA20 转空」的滞回状态机，跌破 MA20 杀跌、重新站上 MA50 追高，天然买在高位、卖在低位。
2. `decidePosition` 把成本止盈 +20%、-5% 补仓、MA200 滤网放在趋势信号之上优先执行，导致上涨中途止盈卖出、跌破 MA200 后低位减半。
3. 超级趋势 3 日确认、海龟周频检查进一步让卖点滞后。
4. 图表上的加/减仓标记来自 `simulateStrategy` 的 `actions`（仓位变化），不是原始信号翻转；只改信号函数不一定会改变图上标记。

## 一、三个算法入口

| 策略 | 入口 | 位置 | 返回值 / 消费位置 |
|---|---|---|---|
| 超级趋势 | `runSupertrend(bars, opts)` + `confirmSupertrend(rawDir, confirmDays)` | L315-373、L283-313 | 返回 `{ atr, finalUpper, finalLower, line, rawDir, dir, streak }`（数组长度 = `bars.length`，`rawDir/dir` 为 ±1，`line` 为翻转线）；信号在 `simulateStrategy` L540-545 消费 |
| 50-20 均线 | `runMa5020(bars)` | L375-390 | 返回 `{ ma20, ma50, ma200, sig }`（`sig` 为 ±1）；信号在 `simulateStrategy` L546-551 消费 |
| 海龟突破 | 目前无独立函数，入口为 `simulateStrategy` 的 `kind === 'turtle'` 分支，配套 `weekCheckFlags(bars)` | L552-571、L399-417 | 依赖 `ind.atr`、`weekFlags`、局部状态 `turtleSignal/turtleEntry/turtleStop`；可抽成 `runTurtle(bars, ind)`，保持返回信号语义 |

### 共用输入 `bars`

`[{ date: 'YYYY-MM-DD', open, high, low, close }]`，来自 `loadQqqBars()` L205（腾讯主源，缺字段回退新浪 / Yahoo / 东财 / SQLite），清洗逻辑 `sanitizeRows` L78-97。

### 共用中间结构 `ind = calcIndicators(bars)`（L392-395）

```text
{ closes: number[], st, ma, atr }
```

### 三策略共同的关键下游（不改这里，图上顶底信号仍会怪）

- `decidePosition(kind, st, m)` L425-486
  - 输入：`st = { exposure, cost, profitTaken }`，`m = { signal, newBullish, close, ma200 }`
  - 输出：`{ target, action: 'reduce' | 'add' | 'hold', profitTaken, reason }`
  - `profitHit` L427 / L441-445 → 截图 `$695.77` 上涨途中卖出
  - `riskBear` L426 / L429-435 → 截图 `$647.05` 跌破 MA200 后低位减半
  - `newBullish` L447-451 → 截图 `$723.28` 顶部追买
- `simulateStrategy(kind, bars, ind, opts)` L496-648
  - 只有 `target !== exposure` 才写入 `actions`（L576-609）
  - `opts = { feeRate, startDate }`，默认 `feeRate = 0.0005`、`startDate = '2006-01-03'`
- `computeNextTriggers(kind, bars, ind, sim)` L652-716 / `checkNextTrigger` L718-736
  - 三个分支分别在 L658（超级趋势）、L668（50-20 均线）、L691（海龟突破）

## 二、接口出入参字段

### 路由

- 本地完整接口地址：`http://127.0.0.1:8787/api/qqq-top3-strategy`
- 强制刷新（绕过 60 分钟缓存）：`http://127.0.0.1:8787/api/qqq-top3-strategy?refresh=1`
- 健康检查：`http://127.0.0.1:8787/api/health`
- 页面地址：`http://127.0.0.1:8787/etf?theme=default`（模块「② QQQ 三大稳健策略」）
- 路由实现：`server/routes/market-api.js:169-179`；无请求体，query 仅 `refresh=1` 强制回源
- 算法输入全部来自内部 QQQ 日线，无用户参数
- 缓存：`KV_KEY = 'qqq-top3-strategy-v2'`、TTL 60 分钟（L16-17）；**改完算法必须把 `KV_KEY` 升到 `v3` 或请求带 `refresh=1`，否则一直返回旧缓存信号**

### 顶层输出（`buildSnapshot` L1093-1204）

```text
ok, updatedAt, asOf, startDate, firstBarDate, barsCount, source, errors,
params, latest, chart, regime, backtest, positionPlan,
cached?, stale?
```

### `params`（L1162-1172）

```text
feeRate, maFilter,
supertrend: { atrPeriod: 7, multiplier: 2, confirmDays: 3 },
ma: { long: 50, short: 20 },
turtle: { entryHigh: 10, exitLow: 5, atrStopMult: 2, weekly: true },
takeProfitMul, coverMul, reduceExposure, fullExposure
```

### `latest`（L1173-1183）

```text
date, close, prevClose, chgPct, ma20, ma50, ma200, ma200DistancePct,
strategies: {
  supertrend | ma50_20 | turtle: {
    key, name,
    signal: 'long' | 'short',
    exposure: number,            // 0~1
    positionPct: number,         // 0~100
    cost: number,
    badge: string,
    reason: string,
    nextTrigger: {...},          // 见下
    rules: { formula: string, checks: [{ label, pass }] },
    // supertrend 额外：streakDays, rawSignal ('long' | 'short')
    // turtle 额外：turtle: { entryPrice, stopPrice }, entryPrice, stopPrice
  }
}
```

### `nextTrigger`（`computeNextTriggers` L652-716）

```text
supertrend:  { flipPrice, flipDistancePct, rawDir: 'long'|'short', confirmedDir: 'long'|'short', streakDays }
ma50_20:     { longPrice, longDistancePct, shortPrice, shortDistancePct, ma50, ma20 }
turtle:      { breakoutPrice, breakoutDistancePct, exitPrice, exitDistancePct, stopPrice, stopDistancePct, nextCheckDate }
```

### `chart.window2y`（`buildChartData` L832-892）

```text
dates[], close[], ma20[], ma50[], ma200[], supertrend[],
donchian10H[], donchian5L[],
states: {
  supertrend | ma50_20 | turtle: { signal: ['long'|'short'], exposure: [0..100] }
},
signals: {
  supertrend | ma50_20 | turtle: [{
    i, date, action: 'buy' | 'sell', price, reason,
    exposureAfter, positionPct, costAfter,
    strategyKey, strategyShort ('超趋'|'均线'|'海龟'),
    targetPos, belowMa200: boolean
  }]
},
levels: { supertrendFlip, ma50, ma20, turtle10H, turtle5L, turtleStop, ma200 }
```

### `backtest`（`buildBacktestOutput` L999-1033）

```text
sample: 'weekly', dates[],
buyHold: { name, nav[], drawdown[], stats },
strategies: { supertrend | ma50_20 | turtle: { name, nav[], drawdown[], stats } }
// stats = { annualized, maxDrawdown, calmar, beatYears }
```

### `regime`（`buildRegime` L894-946）

```text
key: 'bull'|'rebound'|'defense', tone: 'up'|'warn'|'down', label, summary,
close, ma200, ma50, ma20, supertrend, ma200DistancePct,
longCount, aboveMa200, confirmLevel, defenseLevel
```

### `positionPlan`（L1190-1201）

```text
defaultCost, costByStrategy: { supertrend, ma50_20, turtle },
feeRate, takeProfitMul, coverMul, sharedFormula
```

## 三、修改边界（给 Gemini）

1. 只改 L283-390（三个信号生成）与 L425-610（仓位动作 / 成交）中的算法；如把海龟抽成独立函数，仍留在同文件并保持被 `simulateStrategy` 调用。
2. 保持以下字段契约不变，前端无需改动：
   - `actions[]`：`{ i, date, action, price, reason, exposureAfter, positionPct, costAfter }`
   - `simulateStrategy` 返回：`{ kind, feeRate, startIndex, dates, nav, buyHoldNav, actions, signalArr, exposureArr, costArr, latest }`
   - `latest`：`{ signal, exposure, positionPct, cost, badge, reason, nextTrigger, rules, ... }`
   - `chart.window2y.signals`：经 `buildChartData` 映射后保留 `action: 'buy'|'sell'`、`strategyKey`、`strategyShort`、`targetPos`、`belowMa200`
3. 改完把 L16 `KV_KEY` 从 `qqq-top3-strategy-v2` 升到 `qqq-top3-strategy-v3`，重启服务或直接请求 `http://127.0.0.1:8787/api/qqq-top3-strategy?refresh=1` 验证。
4. 不需要读其他文档、不需要跑测试；若需要查看页面，只打开 `/etf?theme=default` 的「② QQQ 三大稳健策略」模块即可。
