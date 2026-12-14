# 变更提案：ETF 数据源在 Yahoo 不可达时的兜底

- change-id：`etf-source-fallback`
- 日期：2026-12-14
- 状态：已实现

## 为什么做

服务端按要求不再走本机代理后，Yahoo 在部分网络直连返回 HTML 拦截页，ETF 页 QQQ 日线缺失，异常横幅还把 HTML 片段带进页面。东财 K 线集群（push2his）自身也有特性：Node/OpenSSL 握手被断连、本机 IPv6 出口不可用、并发突发触发 WAF。需要在无代理前提下让 ETF 页自我消化这些必然失败。

## 设计决策

1. **QQQ 日线兜底**：Yahoo → 东财 `105.QQQ` 日 K（`fetchQqqDaily`）；都失败时沿用上次 `qqqHist`，errors 标注「沿用上次缓存」，不清空 20 日偏离/预判基准。
2. **纳指期货兜底**：Yahoo `NQ=F` → 东财 `103.NQ00Y`（小型纳指当月连续）。
3. **东财请求走 curl**：`lib/etf.js` 的 `fetchJson` 改走 `liquidity.curlGet`（Windows 为 schannel）；3 次退避重试。`curlGet`/`curlPostJson` 在 Linux 也优先 curl，容器无 curl（`ENOENT`）才回退 Node fetch。
4. **push2his 串行**：K 线请求全局排队（`push2hisSerial`），并发即断连。
5. **curl 基座 `-4`**：IPv6 出口坏的网络直接走 IPv4。
6. **报错清洗**：非 JSON 且以 `<` 开头时报「返回 HTML（疑似被网络拦截）」，不透传 HTML。
7. **腾讯兜底（线上 502 暴露）**：ETF 实时行情 东财 ulist 502 时回退腾讯 `qt.gtimg.cn`（现价/涨跌幅/成交额/换手/量比，无 IOPV → 溢价回退官方净值）；ETF 日 K 回退腾讯 `fqkline`（无成交额/换手率字段，相关派生置 null）。东财失败但腾讯成功不记 errors；两源都失败才报错。

## 放弃的方案

- **换第三方美股历史源做 QQQ**：腾讯美股日 K 只返回 2 根，新浪美股日线服务已下线，同花顺需要签名 cookie，雪球需要先取 cookie 且多一次状态维护；东财与现有境内 ETF 同源、字段结构已知，性价比最高。
- **继续用 Node fetch 访问东财**：实测 push2his 对 undici/OpenSSL 100% 断连，curl 才稳定；线上 Linux 的 undici 也被回 502，故全平台 curl 优先。
- **只依赖东财 + 重试**：线上把东财 502 当常态，重试救不了整域名不可用，必须有第二源。
- **失败时清空 QQQ 派生区**：瞬时抖动会让整页「相对 QQQ 偏离」「实时预判」变 `—`，用户视角是页面坏了；沿用上次缓存 + errors 说明更诚实也更可用。
- **只调大重试次数**：退避能救偶发，但解决不了并发 WAF 与 IPv6 路由问题，必须配合串行与 `-4`。

## 风险

- 兜底数据与 Yahoo 收盘可能有个别日差异（东财为国内口径），页面已有「较收盘/较隔夜预期」字段，影响可接受。
- 「沿用上次缓存」期间 QQQ 数据为旧值，errors 会明示，属既有 stale 策略的延伸。

## 回滚

删除 `fetchQqqDaily`/`fetchNqDaily` 兜底，恢复直接 `fetchYahooOhlc`；`fetchJson` 可回退 Node fetch；`-4` 与串行为独立小改，可单独回退。
