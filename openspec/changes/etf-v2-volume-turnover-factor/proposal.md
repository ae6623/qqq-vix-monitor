# Change: etf-v2-volume-turnover-factor（V2 成交额区间与盘中实时量价拟合因子）

- 状态：已实现
- 日期：2026-12-23

## 为什么做

321 个交易日实证（`513100/513300/159509`，`2025-08-27 → 2026-12-23`）显示昨日量价四象限与盘中 U 型成交进度对次日/尾盘相对 QQQ 超额有稳定方向性；现有 V2 因子层完全没有成交量/成交额输入。将量价成交额做成独立配置化因子 `volume_turnover_regime`（Layer A 昨日量价 + Layer B 盘中实时拟合），零新增上游请求，不改 V1 公式。

## 设计决策

1. 单一来源配置：`lib/etf-v2-factors.config.js` 新增 `GROUP_CAPS.volume_flow` 与 `volume_turnover_regime`；阈值、场景权重、裁剪、最小历史日数全部配置化。
2. 纯函数因子：`lib/etf-v2-factors.js` 注册 `volume_turnover_regime`，导出 `paceCurve` 供单测；严格 `d < bjtDate` 防前视。
3. 引擎上下文：`computeForecastV2Model` 构建 `volumeByCode`（T-1 日线 + 实时 `turnoverYi` + 上一 15m 采样），通过 sceneCtx 注入；不改因子注册流程与 V1。
4. 采集复用：`lib/etf.js` 复用 `etf-intraday-ticks-v2` 缓冲与 `etf.hist/turnoverYi`，不新增网络请求。
5. 前端复用：`public/site-forecast.js` 通用 `factorBreakdown` 渲染自动展示新因子，不改旧页/主题页私有实现；与既有 `--sfc-*` token 保持对比度 ≥ 4.5。

## 放弃的方案

- 直接塞进 `intraday_micro_tilt` 或 `oversold_rebound`：会把量价逻辑与现有因子耦合，无法独立开关/调参/拆解展示 → 放弃，改为独立因子与独立组 `volume_flow`。
- 盘中按线性时间折算全天成交额：早盘高估、午后低估，且早盘临停日偏差更大 → 放弃，改用两套分段 U 型 `paceCurve`。
- 采集阶段新增成交额接口：已有 `turnoverYi` 与 15 分钟 tick 缓冲足够 → 放弃，零上游请求。
- 把历史均额预算写入 DB：`etf.hist` 已有 `amtYi` 可纯函数计算 → 放弃，保持无状态纯函数。
- 改 V1 经典公式接入量价：用户要求"老规矩，不动 V1" → 放弃，只进 V2 因子引擎。

## 风险与回滚

- 风险：历史不足 21 日时因子返回不可用；停牌/临停/零成交已强制 `available:false,signal=0`；组上限 `volume_flow` 防止与 microstructure 同向叠罗汉。
- 回滚：将 `volume_turnover_regime` 配置 `enabled:false` 即可完全关闭；引擎/采集无状态变更，无需数据迁移。
