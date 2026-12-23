# 变更提案：纳指 ETF 预判 V2 因子化引擎与 161130 场内均价因子接入

- change-id：`etf-v2-factor-engine-161130`
- 日期：2026-12-23
- 状态：已实现
- 关联需求：`docs/REQ-2026-12-23-纳指ETF预判V2因子化引擎与161130因子接入.md`
- 上游方案：`docs/PLAN-2026-12-23-纳指ETF预判V2因子化架构与161130均价因子接入方案.md`

## 一、为什么做

1. 用户怀疑 V2 预判与 V1 过于相似、可能照搬 V1；经逐行审计（见 REQ 第二节），V2 虽然引入了 QQQ 夜盘/NQ00Y 三层锚点、动态 Beta、汇率、溢价 Z/OU、pendingResume 等独立模块，但**主骨架仍是 V1 的三段阈值分支**，区间宽度与多项经验常数也沿用 V1，且完全没有因子级贡献拆解，属于「部分同质化」。
2. 161130（纳斯达克100LOF）已作为全市场 LOF 行采集，但从未进入预判模型；其场内均价可反映 A 股投资者对纳指的实时定价，对 15 分钟级预判有独立信息增益。
3. 现有 V2 计算把全部因子写死在 `lib/etf.js` 的分支里，后续新增因子必须改主干与前端，不满足可扩展与透明可解释要求。

## 二、设计决策

### 2.1 三层解耦（配置 / 纯函数 / 通用引擎）

- `lib/etf-v2-factors.config.js`：唯一配置源。`engineVersion: 'v2-factor-engine-1.0'`、全局边界 `bounds`、`factors[]`（`id/name/group/enabled/scenes/mode/baseWeight/regimeWeights/betaByCode/clip/minTurnoverYi/momentumWeight15m/params`）。新增因子仅追加配置 + 注册纯函数，不改引擎与前端。
- `lib/etf-v2-factors.js`：纯函数注册表 `registerFactor/getFactor/listFactors/unregisterFactor`，内置因子返回统一 `{ available, rawValue, signalPct, confidence, reason, meta }`；另提供纯函数 `resolveLof161130Context` / `appendLof161130Sample` 处理 161130 可用性、15 分钟采样与短期动量。
- `lib/etf-v2-engine.js`：通用合成引擎。输入上下文（V1 无关），按配置执行：剪裁 `clip` → `regimeWeights` 状态权重（覆盖语义：命中第一个真值状态键即取该绝对权重，否则 `baseWeight`）→ 乘置信度得 `weightEff` → 加权求和 → 连续性溢价/OU 因子（无分段阈值跳变）→ 动态区间半宽 `f(sigma20, 因子分歧度, sqrt(剩余交易时间))` → 输出 `factorBreakdown`。完整保留 `pendingResume` / `halted` / NQ00Y 跨 CME 交易日三层锚点 / 盘前锁定 / 91 分钟临停有效进度逻辑。

### 2.2 因子清单（内置）

| id | 分组 | 场景 | 模式 | 权重（默认/状态） | 说明 |
|---|---|---|---|---|---|
| `qqq_regular_base` | overseas | open/close | base | 1.0 | QQQ 常规收盘 `rReg × β` |
| `overseas_dual_ext` | overseas | open/close | additive | 强趋势逆势微扰 0.55 / 正常 1.0 | QQQ 夜盘 + NQ00Y 融合增量（含新鲜度/流动性/尖刺裁剪/逆势阻尼） |
| `fx_usdcny` | macro | open/close | additive | 0.85 | USD/CNY 单日变动 |
| `premium_structure_ou` | valuation | open/close | additive | 1.0 | 绝对溢价弹性 + Z60 调节 + 状态溢价 + 连续 OU 回归/支撑 + 连续趋势回吐 |
| `oversold_rebound` | onshore_micro | open/close | additive | 1.0 | 昨日超跌修复（连续驱动门控） |
| `lof_161130_anchor` | onshore_anchor | open/live | additive | 常规 0.22 / 核心临停 0.35 / 非交易 0 | 场内超额偏离 + 0.20 × 15 分钟动量，clip ±2.5%，跨标的 β（513100/513300=1.0，159509=1.15），流动性置信度 `clamp(sqrt(turnoverYi/ref),0.25,1)` |
| `intraday_overseas_drift` | overseas | live | additive | 1.0 | 盘中 NQ00Y/QQQ 夜盘增量 `intradayDelta × β` |
| `intraday_micro_tilt` | onshore_micro | live | additive | 1.0 | 量比/溢价微观修正 `base × (phiVol × etaPrem − 1)` |
| `spot_price_anchor` | market_anchor | live | blend_anchor | 1.0 | 本标的现价锚，锚权重 `progress^0.85`（盘后 1） |

### 2.3 161130 数据与可用性

- 复用现有全市场行情采集（`lib/etf-peers.js` 东财 ulist / 腾讯兜底，随 15 分钟快照缓存，无新增未缓存上游请求），从 `nasdaqEtfs.items` 取 `161130`。
- 新增 `etf-v2-lof161130-samples-v1`（kv，保留 3 天）保存 15 分钟采样点以计算 `delta15mPct`；TTL/存储登记到 `data-and-cache/spec.md`。
- 停牌/零成交（`volLots===0` 或无有效成交额）/成交额低于 `minTurnoverYi=0.05亿`/行情日期非交易日/行情陈旧 → `available:false, weightEff:0`，绝不注入 0% 伪信号；非交易时段（盘前/午休/盘后/非交易日）权重严格为 0。

### 2.4 接口与前端

- `forecastV2` 保持全部既有字段与存储 key（`etf-forecast-snapshots-v2`、`etf-live-hourly-v2`、`etf-intraday-ticks-v2`、`etf-nq00y-usclose-anchor-v1`），`schemaVersion` 升级为 4（`getEtf` 同步判定），新增 `engineVersion`、`activeFactors`、`sources.lof161130`、`items[].factorBreakdown = { open, close }`、`live.items[].factorBreakdown = [...]`；快照落库时剔除 `factorBreakdown` 控制体积。
- 前端只改共享 `public/site-forecast.js` + `public/site-forecast.css`：V2 顶部新增 161130 实时因子芯片（停牌/非交易灰显）；V2 面板内新增可折叠「因子贡献拆解」，按开盘/收盘/实时与三只标的分栏展示每个因子的状态、信号、权重、贡献与原因；配色只用 `--sfc-*` token，窄屏不横向溢出。旧页与五主题页同源生效，禁止逐页复制。
- V1 算法与输出完全不动。

## 三、放弃的方案

1. **只把 161130 作为额外加数塞进 V2 三分支**：放弃。仍保留 V1 同构骨架与硬编码常数，无法满足因子可解释/可扩展，且 161130 停牌/非交易时段容易注入污染。
2. **保留三段阈值分支、仅外包函数名**：放弃。形式拆分不解决同质化，且新增因子仍需改分支。
3. **全量替换 V2 并删除 V1 或修改 V1 参数**：放弃。需求明确不得改 V1 算法与既有输出，且 V1/V2 需继续同屏对照复盘。
4. **161130 直接使用东财现价但无置信度/流动性过滤**：放弃。LOF 盘中常见缩量/停牌/午休，等权注入会放大噪声甚至把停牌 0% 或陈旧价当信号。
5. **新增独立前端文件或逐主题页适配**：放弃。违反组件单一来源铁律；共享 `SiteForecast` 已覆盖旧页与五主题页，仅扩展共享组件即可。
6. **为新增因子引入第三方库/测试框架**：放弃。项目零依赖约束；单测采用原生 `assert` 脚本。

## 四、风险与回滚

- 风险 1：新引擎改变 V2 数值分布，影响每日复盘/差异对照的既有快照对比。缓解：保留全部历史快照字段、schema 与复盘口径；`review` 只读取既有字段；旧快照缺 `factorBreakdown` 不影响复盘。
- 风险 2：`schemaVersion` 升级触发一次缓存刷新。缓解：`getEtf` 判定改为 `< 4`，磁盘旧缓存自动重算；快照落库不新增 `factorBreakdown` 控制 DB 体积。
- 风险 3：161130 行情日期/陈旧误判。缓解：非当日/陈旧/零成交统一 `available:false`；采样缺失时动量项按 0 处理并注明原因。
- 风险 4：动态区间半宽变宽/变窄影响命中率。缓解：`bounds` 设最小/最大钳制；单测覆盖波动率、分歧度、剩余时间单调性；后续可通过配置调参不改代码。
- 回滚：删除三个新模块与 `lib/etf.js` 中调用（`computeForecastV2Model` 包装可回退到旧实现），前端还原 `site-forecast.{js,css}`；V1 与存储 key 未变，旧快照可继续读取。回滚需保留 REQ/变更文档记录。

## 五、验收

- 零依赖单测脚本覆盖计划 6 类场景 + 配置/注册/引擎/动态区间/161130 边界（含跨标的 Beta、clip、停牌/零成交/非交易权重 0、核心临停 0.35、动量与流动性置信度、动态注册 mock 因子）。
- 独立端口启动本地服务，Playwright + 本机 Chrome 实测旧页 + 五主题页桌面 1440×900 / 手机 390×844：0 console error / 0 pageerror / 无横向溢出 / V1/V2 与因子拆解正常显示；默认不跑 `scripts/verify-ui.js`。
- 实测数据写入 REQ 第四节并同步 specs、README、AGENTS。
