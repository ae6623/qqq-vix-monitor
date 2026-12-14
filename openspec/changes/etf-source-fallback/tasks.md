# 任务清单：ETF 数据源在 Yahoo 不可达时的兜底

- [x] `lib/etf.js`：`fetchQqqDaily`（Yahoo → 东财 105.QQQ）、`fetchNqDaily`（Yahoo → 东财 103.NQ00Y）
- [x] `lib/etf.js`：QQQ 双失败时沿用上次 `qqqHist`，errors 标注「沿用上次缓存」
- [x] `lib/etf.js`：`fetchJson` 走 `curlGet`（全平台 curl 优先）+ 3 次退避重试；`push2his` K 线串行
- [x] `lib/etf.js`：Spot 回退腾讯 `qt.gtimg.cn`、日 K 回退腾讯 `fqkline`（线上东财 502 时静默接管）
- [x] `lib/liquidity.js`：`curlGet`/`curlPostJson` Linux 也 curl 优先，`ENOENT` 回退 fetch
- [x] `lib/liquidity.js` / `lib/vol-data.js` / `server.js`：curl 基座加 `-4`
- [x] `lib/cta.js`：HTML 载荷报「返回 HTML（疑似被网络拦截）」，不再透传 HTML 片段
- [x] `openspec/specs/data-and-cache/spec.md`：登记兜底序列、全平台 curl、`-4`、串行与短错误规则
- [x] 实测 `/api/etf?refresh=1`：errors 空，QQQ 740 点（末两根 632.6 / 640.57），NQ 26,458.03（2026-12-14）
- [x] 实测东财限流时：K 线静默切腾讯 320 根、QQQ 沿用缓存 740 点
- [x] 浏览器 1440×900 / 390×844：无异常横幅、无横向溢出、0 console error
- [x] commit + push main（线上需重新部署后生效）
- [x] 线上部署后复核：`Spot`/`513300 K线` 恢复；`513100 K线` 因腾讯并发返回 HTML 拦截页失败
- [x] 腾讯 K 线串行（`tencentSerial`，300ms 间隔）+ 单只退避重试一次
- [x] 腾讯 K 线两源都失败时静默沿用上次快照 `hist`（`console.warn` 记账，不进 errors）；无历史才报错
- [x] 报错清洗：腾讯 HTML →「返回 HTML 拦截页」；东财空体/非 JSON →「东财返回空响应或非 JSON」
- [x] 本地回归：三只 ETF `hist` 均 320 根，errors 无 HTML/命令行文本
