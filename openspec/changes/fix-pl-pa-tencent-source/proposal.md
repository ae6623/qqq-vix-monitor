# proposal：PL/PA 期货改用腾讯数据源消除 Yahoo 连续失败

- 日期：2026-12-27
- 状态：已实现
- 关联 REQ：`docs/REQ-2026-12-27-PL-PA腾讯数据源.md`

## 为什么做

AI 哨兵反复告警 `上游数据源连续失败 6 次：yahoo:PL=F（Yahoo PL=F 返回 HTML（疑似被网络拦截））`。原因是 `PL=F`/`PA=F` 的新浪合约已停更（仅剩 2019 年一笔），多源计划继续落到被拦截的 Yahoo；同时旧 `ops:source:*` 告警不会随数据源恢复自动归档。

## 设计决策

1. **腾讯实时行情 + 新浪仍在更新历史合并**：腾讯 `qt.gtimg.cn/q=hf_XPT|hf_XPD` 提供最新交易日 OHLC，腾讯外盘期货无可用历史 K 线接口（返回 `param error`），历史段复用新浪 `XPT`/`XPD` 序列；合并时腾讯行按日期覆盖历史行，`refRows` 在历史接口失败时兜底。
2. **跨时区交易日换算**：腾讯行情日期为北京时间，用 `Intl.DateTimeFormat('en-CA', { timeZone:'America/New_York' })` 换算美盘交易日，避免最新交易日写成次日。
3. **多源顺序前置**：`TENCENT_FUTURES_MAP` 存在时 `providerPlan` 首选 `tencent_futures`，其后才是新浪全球期货与 Yahoo；`SINA_FUTURES_MAP` 中 PL/PA 也改映射到仍更新的 `XPT`/`XPD`，避免回退时再取到 2019 年停更数据。
4. **旧告警自动归档**：`reconcileRecoveredOpsEvents` 仅归档已不在 `degradedSources` 中的 `ops:source:*`，仍降级源保持 open，不改变告警生成与推送逻辑。
5. **零依赖与单点实现**：全部数据源解析、合并、健康度记录留在 `lib/data/market-hub.js`，不新增 npm 依赖、不在业务模块重复抓取。

## 放弃的方案

- **方案 A：继续仅用新浪 `PL`/`PA` 合约并等待上游更新**
  - 放弃理由：新浪 PL/PA 仅剩 2019 年一笔，持续无法满足日线行数，必然继续失败。
- **方案 B：仅调大 Yahoo 重试/更换 UA 或代理**
  - 放弃理由：Yahoo 返回 HTML 拦截页，非瞬时 429；用户明确要求换成腾讯数据源，继续依赖 Yahoo 仍会反复告警。
- **方案 C：腾讯外盘期货 K 线接口拉取历史**
  - 放弃理由：实测 `kline/kline`、`fqkline`、`mkline` 对 `hf_XPT`/`hf_XPD` 均返回 `param error`，没有可用历史数据；因此只能用腾讯实时行情提供最新交易日、历史序列复用新浪 XPT/XPD。
- **方案 D：直接把腾讯北京时间日期当交易日**
  - 放弃理由：北京时间凌晨对应美盘前一日，会把最新交易日 bar 错记为未来日期，导致重复/缺失与涨跌幅错误。
- **方案 E：手动删除数据库旧告警事件**
  - 放弃理由：治标不治本且会影响线上持久状态；改为检测源恢复后自动 `self_healed` 归档，保留审计记录。
- **方案 F：对 `ops:source:*` 直接全部关闭**
  - 放弃理由：会掩盖仍在降级的数据源；必须仅在源不在 `degradedSources` 时归档，仍降级源保持 open。

## 风险与回滚

- 风险：腾讯实时行情字段位置或历史合并日期漂移；已用北京时间→美盘日期单测、重叠日口径校验（>20% 拒绝）、实时接口与本地接口冒烟验证。
- 风险：腾讯实时报价盘后可能停在最新交易日；由新浪 XPT/XPD 历史与本地缓存兜底，不推进错误日期。
- 回滚：仅涉及 `lib/data/market-hub.js`、`lib/ai/autopilot.js`、两份离线单测与文档/规范，可整体 revert。

## 验收要点

- `PL=F`/`PA=F` 经 `tencent_futures` 返回最新交易日 `2026-12-24` OHLC，`/api/commodities?refresh=1` 数值正常且 `errors` 无 PL/PA。
- AI 概览/工厂中不再有 `yahoo:PL=F`/`yahoo:PA=F` 降级源与活动告警，旧事件 `self_healed`，仍降级源事件保持 open。
- `test-market-data-fallback.js` 9/9、`test-ai-autopilot.js` 10/10、`lint-arch.js` 通过。
