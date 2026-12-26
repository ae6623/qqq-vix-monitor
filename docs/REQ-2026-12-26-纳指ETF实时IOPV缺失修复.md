# 需求记录：修复纳指 ETF 实时 IOPV 缺失导致溢价判定失效

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

附截图（「场内纳指 ETF 溢价与配置综合判定」模块显示：场内溢价风险 `—`、结论「实时溢价不可用」、说明「IOPV 缺失，仅展示官方净值溢价（事后口径），不用于溢价风险判定」、底部「三只核心纳指 ETF 实时 IOPV 溢价不可用（0/3 只有效），1 只暂停申购、2 只仅场内交易，合计成交 16.08 亿元」）：

> 纳指etf这个模块数据崩了

## 二、问题根因

1. 本机东方财富 `push2.eastmoney.com/api/qt/ulist.np/get` 实时行情接口失败（curl schannel `curl: (56) server closed abruptly`、Node fetch `UND_ERR_SOCKET`），`collect()` 按既有降级链切到腾讯实时行情 `fetchTencentSpot()`，缓存中三只 ETF 的 `quality.quoteSource` 为 `tencent`。
2. `lib/etf.js#fetchTencentSpot()` 把 `iopv` 与 `quoteAt` 固定写成 `null`，但腾讯 `qt.gtimg.cn` 实际返回 `f[78]` IOPV（实测 513100=`1.8691`、513300=`2.3267`、159509=`2.0439`）与 `f[30]` 行情时间（如 `20261225161500`）；同仓库 `lib/etf-peers.js#fetchTencentQuotes()` 早已正确解析相同字段。
3. `collect()` 构造 ETF 时 `rawIopv` 恒为 null，`premiumPct` 恒为 null；同时 `iopvSource` / 下游 V2 引擎与因子把「实时 IOPV」硬编码为仅 `eastmoney`，导致即使解析出腾讯 IOPV 也会被当作静态净值回退。最终 `buildEtfVerdict()` 的 `premEntries` 为空，输出「实时溢价不可用」与 `0/3 只有效`。

## 三、解决方案

1. **腾讯实时行情解析单一来源**：新增 `lib/tencent-quote.js`，统一解析 `qt.gtimg.cn` 文本为规范行情对象（`price/chgPct/volLots/turnoverYi/turnoverRate/volRatio/high/low/open/prevClose/iopv/premiumPct/quoteAtMs/sharesRaw`）并导出 `parseTencentTime`；`lib/etf.js#fetchTencentSpot()` 与 `lib/etf-peers.js#fetchTencentQuotes()` 均复用它，删除重复字段解析。
   - `f[78]` IOPV：仅当数值 `> 0` 时有效，空串/`-`/0 置 `null`；
   - `f[30]` 行情时间：`Date.UTC(YYYY,MM-1,DD,HH-8,MM,SS)` 转为 UTC 毫秒；
   - 成交额 `f[57] || f[37]`（万元）/ 1e4 换算亿元。
2. **实时 IOPV 来源口径单一来源**：新增 `lib/etf-iopv.js#isLiveIopvSource()`，允许 `eastmoney` 与 `tencent` 两种真实实时 IOPV 来源；`lib/etf.js`、`lib/etf-v2-engine.js`、`lib/etf-v2-factors.js` 统一复用。
3. **`lib/etf.js#collect()`**：
   - `iopvSource = rawIopv != null && isLiveIopvSource(spotSource) ? spotSource : (lastNav ? 'nav_fallback' : 'none')`；
   - 仅当腾讯兜底且无 IOPV 时才告警「腾讯兜底（无 IOPV），不计算实时溢价」；腾讯携带 IOPV 时正常计算 `premiumPct = (price / rawIopv - 1) × 100`、`usableForForecast` 为真、15:00 后收盘 IOPV 快照正常累积；
   - `quality.quoteSource` / `quality.iopvSource` 如实标 `tencent`。
4. **V2 引擎与因子**：`resolvePremiumInfo()` 的 `iopvAvailable` 接受 `eastmoney|tencent`，`premiumSource` 写真实来源；盘中超调因子 `sourceOk` 接受两种实时来源。
5. **前端旧页**：`public/modules/etf/etf-render.js` 卡片与表格按实时来源展示 IOPV（「东财 IOPV」/「腾讯 IOPV」），不再只识别 `eastmoney`。
6. **文档/规范同步**：更新 `docs/腾讯API使用方法.md`、`openspec/specs/data-and-cache/spec.md` 的双源 IOPV 口径；补离线单测覆盖解析与判定恢复。

## 四、验收结果

### 1. 静态门禁与离线单测

- `node scripts/test-etf-tencent-iopv.js`：`5/5 passed`（`f[78]` IOPV、`f[30]` 时间、`f[57] || f[37]` 成交额、空串/`0`/`-` 过滤、`parseTencentQuoteText` Map、`isLiveIopvSource`、`buildEtfVerdict` 首维数值与 summary 恢复）。
- `node scripts/test-etf-v2-factors.js`：`52/52 passed, 0 failed`（新增「腾讯兜底实时 IOPV（tencent）等效东财盘中口径，不降级为静态溢价」回归，`iopvAvailable=true`、`premiumSource='tencent'`、盘中超调因子正常）。
- `node scripts/lint-arch.js`：`pages=11 themed=5 js=68 css=48`、`escDefs=1/1 important=487/487 hardcodedHex=2073/2073`、`OK`（零增量债务）。

### 2. 接口冒烟（本地 `node server.js`，`GET /api/etf` 与 `/api/etf?refresh=1`）

- `/api/health` 返回 `200`；`/api/etf` 返回 `200`、`errors: []`、`updatedAt: 2026-12-26T07:08:56.159Z`、`stale` 否。
- 三只核心 ETF 数值：
  - `513100`：`price=2.249`、`iopv=1.8691`、`iopvSource='tencent'`、`quoteSource='tencent'`、`premiumPct=20.33`、`quality.usableForForecast=true`、`quality.warnings=[]`、`quoteAt=2026-12-25T08:15:00.000Z`；
  - `513300`：`price=2.765`、`iopv=2.3267`、`iopvSource='tencent'`、`quoteSource='tencent'`、`premiumPct=18.84`、`quality.usableForForecast=true`、`quality.warnings=[]`、`quoteAt=2026-12-25T08:14:58.000Z`；
  - `159509`：`price=2.873`、`iopv=2.0439`、`iopvSource='tencent'`、`quoteSource='tencent'`、`premiumPct=40.56`、`quality.usableForForecast=true`、`quality.warnings=[]`、`quoteAt=2026-12-25T08:14:48.000Z`。
- 四维判定：`verdict.dims[0]` 为 `{ name:'场内溢价风险', value:'均值 26.58%', tone:'down', conclusion:'高溢价警戒 · 防杀溢价', detail:'最高溢价 40.56%（走廊警戒占比最高 118%）' }`；`verdict.summary` 为「三只核心纳指 ETF 场内平均溢价率 26.58%（最高 40.56%），1 只暂停申购、2 只仅场内交易，合计成交 16.08 亿元。」；不再出现「实时溢价不可用」「IOPV 缺失」「0/3 只有效」。
- V2 预判：`forecastV2.items` 三只均 `iopvAvailable=true`、`premiumSource='tencent'`，溢价率 `20.33 / 18.84 / 40.56`。

### 3. 浏览器双视口实测（本机 Chrome + Playwright，`reducedMotion='reduce'`）

- 旧页 `/etf?theme=default` 桌面 `1440×900` 与手机 `390×844`：
  - `documentElement.scrollWidth === clientWidth`（`1440/1440`、`390/390`，0px 横向溢出）；
  - 展开 `#etfVerdictCard` / `#etfCardsCard` / `#etfVolumeCard`（真实点击 summary）后：判定显示「高溢价警戒 · 防杀溢价」「均值 26.58%」，不含「实时溢价不可用」；
  - 卡片 IOPV 显示 `参考净值 IOPV ¥1.869 / ¥2.327 / ¥2.044`；表格副标题显示 `腾讯 IOPV · 净值 ...`，溢价列显示 `+20.33% / +18.84% / +40.56%`，无 `0/3 只有效`；
  - 0 console error / 0 pageerror / 0 失败请求 / 0 个 `>=400` 响应；表格首行悬停正常。
- 主题页 `/etf/cyberhud` 桌面 `1440×900` 与手机 `390×844`：
  - `scrollWidth === clientWidth`（`1440/1440`、`390/390`，0px 横向溢出）；
  - 展开折叠后页面含 IOPV 值 `1.869 / 2.327 / 2.044` 与溢价 `+20.33% / +18.84% / +40.56%`、均值 `26.58`、含「腾讯」，不含「实时溢价不可用 / 0/3 只有效 / 当前三只核心纳指 ETF 实时 IOPV 缺失」；
  - 0 console error / 0 pageerror / 0 失败请求 / 0 个 `>=400` 响应。
- 注：旧页「方法论说明」静态文案中仍含「IOPV 缺失时严格回退…」，属于口径说明，非当前数据状态；实际三只核心 ETF 卡片/表格/判定均已恢复数值。
