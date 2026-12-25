# Proposal：禅动日线接入腾讯主源与全池扫描自动加载

- change-id：`chandong-tencent-daily-auto-scan`
- 日期：2026-12-25
- 状态：已实现

## 为什么做

1. 用户反馈 `/m5` 全池扫描雷达区域显示「尚未扫描」，疑似模块丢失。实际是首屏 `scan: null` 且只支持手动点击扫描；应改为首屏自动加载，同时保留手动刷新。
2. 用户反馈「日线走腾讯不行吗?腾讯接口畅通无阻啊」。当前 `lib/chandong.js` 日线优先 Yahoo，但当前网络 Yahoo 返回 HTML 拦截，东财/新浪也不稳定；腾讯 `newfqkline/get` 在带上美股交易所后缀（`QQQ.OQ` / `SPY.AM` / `SOXL.AM` 等）后可稳定返回 640 根完整日 K。接入腾讯为主源可让全池扫描恢复可用。

## 设计决策

1. **扩展共享 `lib/tencent-kline.js` 而非在 `lib/chandong.js` 另写请求**：A 股 ETF 与禅动美股共用同一个 `tencentSerial` 串行队列（300ms 间隔 + HTML 拦截检查 + 单次退避重试），满足项目「共享腾讯日 K 单一来源」约束，避免并发触发腾讯拦截页。
2. **美股代码通过 smartbox 解析交易所后缀**：腾讯 `newfqkline/get` 对无后缀 `usQQQ` 只返回 2 条稀疏记录，带 `.OQ`（纳指）/`.AM`（NYSE Arca）后返回 640 条。用 `smartbox.gtimg.cn/s3/?q=<symbol>&t=us` 精确匹配 ticker 解析后缀并进程内缓存，避免硬编码各标的交易所映射；解析失败则不猜后缀。
3. **腾讯放在日线链最前、其余源继续兜底**：腾讯优先（`source:'tencent'`），失败再走 Yahoo → 东财 → 新浪 → 本地；失败沿用既有 stale/错误聚合口径，不改路由状态码，不破坏已有缓存与 30F/周线逻辑。
4. **不伪造 BTC-USD 数据**：腾讯没有 `BTC-USD` 现货日线（`usBTC` 是 Grayscale Bitcoin Mini Trust ETF，价格与 BTC-USD 完全不同），不能拿它冒充比特币现货；`BTC-USD` 继续走旧链并诚实显示降级错误，观察池保留 `IBIT`（腾讯可采）作为比特币 ETF 标的。
5. **全池扫描自动加载放在共享禅动组件**：在 `renderAll` 首次渲染出有效数据后触发一次 `runScan`，用 `scanAutoTried` 防重入；`app.js` 与所有引用该组件的页面无需修改，按钮仍可手动刷新。

## 放弃的方案

- **放弃直接用 `usQQQ` 等无后缀代码请求腾讯**：实测只返回 2 条（最早 2011-06-02 与最新一日），不足以计算 EMA200/红线/回测，会在 `minBars` 校验处失败。
- **放弃在 `lib/chandong.js` 复制一套腾讯请求/配对/重试代码**：与 A 股 ETF 的 `lib/tencent-kline.js` 重复实现且并发不受共享串行队列保护，违反单一来源与架构铁律。
- **放弃把 `BTC-USD` 映射到 `usBTC`（Grayscale 迷你 ETF）或 `IBIT`**：价格量级完全不同，页面会展示错误现价与错误技术位，属于伪造数据；宁可诚实降级。
- **放弃改成整页自动定时强制扫描**：首屏自动加载一次即可满足「打开就有」，手动按钮与 15 分钟缓存继续工作，避免后台高频回源腾讯。

## 风险与回滚

- 风险：smartbox 查询增加一次短请求。结果按进程缓存并在首次每个新标的时查询，后续命中；请求带浏览器 UA 与 Referer，失败则走旧链。
- 风险：腾讯返回 HTML 拦截或限流。统一走共享 `tencentSerial`（300ms 间隔）+ 单次退避重试，失败回退 Yahoo/东财/新浪/本地并沿用旧缓存 stale。
- 风险：自动扫描增加首屏接口负载。扫描服务端仍有 15 分钟 KV 缓存与 3 路并发闸门，且腾讯链路串行；`runScan` 已有 loading 守卫。
- 回滚：回退 `lib/tencent-kline.js`、`lib/chandong.js`、`public/chandong-signal.js`、测试与文档/规范；已写入磁盘的快照会在 15 分钟 TTL 后自然刷新，无需清库。
