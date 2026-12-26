# 变更提案：纳指 ETF 腾讯行情兜底解析实时 IOPV

- change-id：`etf-tencent-iopv-fallback`
- 日期：2026-12-26
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-26-纳指ETF实时IOPV缺失修复.md`

## 一、为什么做

东财实时行情接口失败时，`lib/etf.js#fetchTencentSpot()` 虽然成功切到腾讯行情，却把腾讯已返回的 IOPV（`f[78]`）与行情时间（`f[30]`）丢弃，导致三只核心纳指 ETF 的 `premiumPct` 全空，旧页「场内纳指 ETF 溢价与配置综合判定」显示「实时溢价不可用 / 0/3 只有效」，V2 预判也失去实时超调因子。需要让腾讯兜底与东财主源具有同等的实时 IOPV 口径，并把「实时 IOPV 来源」统一为单一事实来源。

## 二、设计决策

- **新增共享解析模块 `lib/tencent-quote.js`**：把腾讯实时行情字段（价格、涨跌、成交额、份额、`f[77]` 溢价、`f[78]` IOPV、`f[30]` 行情时间）解析集中到一处；`lib/etf.js` 与 `lib/etf-peers.js` 共用，避免字段索引在多个文件重复实现。空串/`-` 视为 `null`，IOPV 仅 `> 0` 有效。
- **新增共享来源判定 `lib/etf-iopv.js`**：`isLiveIopvSource(source)` 接受 `eastmoney` 与 `tencent`；`iopvSource` 如实记录实际来源，不再把所有 IOPV 都写成 `eastmoney`。`lib/etf.js`、`lib/etf-v2-engine.js`、`lib/etf-v2-factors.js` 复用同一判定。
- **保持降级层次不变**：东财主源 → 腾讯兜底（含 IOPV）→ 官方净值回退（`nav_fallback`，不参与实时溢价判定）。仅当腾讯也没有 IOPV 时才输出「无 IOPV」告警并令 `usableForForecast=false`。
- **V2 语义**：`premiumSource` 在实时 IOPV 可用时写真实来源（`eastmoney` 或 `tencent`），`nav_static/prev_close_iopv/missing` 等静态语义保持不变；盘中超调因子按 `isLiveIopvSource` 判断来源有效。
- **前端展示**：`etf-render.js` 复用单一实时来源判断，卡片/表格显示 IOPV 并在表格副标题标「东财 IOPV」或「腾讯 IOPV」。

## 三、放弃的方案

1. **只重试东财行情接口/增加东财备用域名**：放弃。本机对 `push2.eastmoney.com` 的 `ulist.np/get` 持续 schannel 断连，属于上游链路不可控故障；仅重试仍无法恢复数据，且腾讯 `qt.gtimg.cn` 已稳定提供 IOPV。
2. **把腾讯 `f[77]` 溢价率直接当 `premiumPct`、跳过 IOPV 解析**：放弃。`premiumPct` 必须按 `price/iopv - 1` 统一口径并输出 `iopv` 供页面/收盘快照使用；只取 f77 会丢失真实 IOPV 值，且与东财/全市场对比口径不一致。
3. **在 `lib/etf.js` 内复制一份腾讯字段解析、不改 `lib/etf-peers.js`**：放弃。违反「同类全量收敛到单一来源」架构铁律，后续字段口径容易再次分叉；抽取共享 `lib/tencent-quote.js` 并让既有 `fetchTencentQuotes` 一并复用。
4. **假装官方净值就是 IOPV 来恢复数值**：放弃。净值溢价是事后口径且与实时 IOPV 溢价差异巨大（当前约 20% vs 40% 级别），会误导杀溢价判断；必须把腾讯真实 IOPV 标为实时来源，官方净值回退保持独立口径。
5. **只改前端显示、不动 `iopvSource` 语义**：放弃。后端 V2 引擎、因子与收盘快照都以 `iopvSource` 为门槛，只改前端会导致判定恢复但预判仍降权、收盘历史不累积。

## 四、风险与回滚

- 风险：腾讯 `f[78]` 在非交易时段/特殊标的上可能为空或 0。缓解：解析严格过滤空串/`-`/`<=0` 置 `null`，仍回退官方净值口径，并在腾讯无 IOPV 时保留原告警。
- 风险：`premiumSource` 新增 `'tencent'` 值影响旧断言。缓解：检索全部消费方，统一通过 `isLiveIopvSource()` 判断；既有 `eastmoney` / `nav_static` / `prev_close_iopv` 断言保持通过，并新增 tencent 用例覆盖。
- 风险：`f[57] || f[37]` 成交额字段口径与旧实现不同（旧只用 f[37]）。缓解：与 `lib/etf-peers.js` 既有实现对齐，实测两者单位与数值一致（万元），且保留 f37 回退。
- 回滚：删除 `lib/tencent-quote.js`、`lib/etf-iopv.js`，还原 `fetchTencentSpot()` 字段映射与 `iopvSource` 判断即可；文档与测试同步回退。

## 五、验收

- `node scripts/lint-arch.js` 通过且零增量债务；新增/相关离线单测通过。
- `/api/etf` 在腾讯兜底下三只 ETF 的 `iopv`、`premiumPct` 非空、`quality.quoteSource='tencent'`、`quality.iopvSource='tencent'`、`usableForForecast=true`，四维判定维度 1 恢复为均值/最高溢价数值而非 `—`。
- 本机 Chrome 桌面 1440×900 / 手机 390×844 打开 `/etf?theme=default` 与主题页：模块显示实时溢价数值、0 console error / 0 pageerror / 0 失败请求、无横向溢出。
