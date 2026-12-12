# 需求记录：QQQ 先行与半导体（SOXX/SOXL）趋势预判 Tab

- 日期：2026-12-13
- 项目：美股波动率与 M5+ 策略监控看板 / QQQ 先行页（`/leading`）
- 状态：已实现

## 一、用户原始诉求

> 做完这个模块调整，看看还能做哪一些监控，再增加一个Tab，核心还是对qqq的趋势有预判
> （补充确认：上面的都做，特别是半导体监控再加一个单独监控半导体soxx和soxl的）

## 二、问题根因

现有 4 个 Tab 已覆盖波动率（`/`）、M5+ 策略（`/m5`）、全球流动性（`/liquidity`）与 CTA 动量（`/cta`），但缺少专门针对 **QQQ 领先指标、内部市场广度、科技七巨头权重分化与估值压制** 的观测维度，尤其是作为纳指核心先行风向标的 **半导体板块（SOXX / SOXL）** 没有独立监控面板。

## 三、解决方案

### 1. 新增第 5 个 Tab：QQQ 先行（`/leading`）

严格遵循 `openspec/specs/ui-layout/spec.md` 导航规范，将新 Tab 插在 4 个已有 Tab 尾部：
`波动率（/） → M5+ 策略（/m5） → 全球流动性（/liquidity） → CTA 动量（/cta） → QQQ 先行（/leading）`

### 2. 服务端数据与预判引擎（`lib/leading.js`）

- 复用 Yahoo Finance 日线（`fetchYahooOhlc`，4 路并发闸门 + 3 次重试 + 本机代理）与 FRED `DFII10`（10Y 实际利率），30 分钟 TTL，存入 SQLite `kv('leading')` 与内存缓存，启动 7 秒预热 + 30 分钟后台刷新，失败降级返回旧快照。
- **四维 QQQ 趋势预判判定（`buildLeadingVerdict()`）**：
  1. **半导体先锋（SOXX / SOXL）**：`SOXX` 趋势分、`SOXX/QQQ` 20 日超额收益、`SOXL` 动量方向
  2. **内部广度与风险偏好**：`QQQE/QQQ` 等权背离、`XLY/XLP` 消费进攻/防御比、`IWM` 小盘股趋势
  3. **跨市场先行指标**：`HYG/LQD` 信用风险偏好、`HG=F/GC=F` 铜金比、`BTC-USD` 动量
  4. **科技权重与估值环境**：Mag7 站上 MA20/MA60 家数、`DFII10` 实际利率 20 日变化与 `TLT` 走势
- **半导体专项模块（SOXX & SOXL）**：
  - 独立计算 `SOXX`、`SOXL`、`SMH` 最新价、1D/5D/20D 涨跌、MA20/MA60/MA120 趋势站位
  - `SOXX/QQQ` 5日/20日相对强弱、同日 20 日相关性及 `SOXX` 领先 `QQQ` 5 日相关性
  - `SOXL` 3 倍杠杆损耗监控：对比 `SOXL 20D 实测涨跌` 与 `3 × SOXX 20D 涨跌`，计算 20 日波动损耗（Volatility Drag）与 20 日年化波动率
  - 内嵌 `SOXX` / `SOXL` / `QQQ` 归一化累计涨跌对比图数据

### 3. 前端页面（`public/leading.html`、`public/leading.js`、`public/leading.css`）

1. **顶部 QQQ 先行趋势预判卡**：综合结论徽章 + 4 维核心指标卡 + 一句话预判依据
2. **半导体先锋专项监控（SOXX & SOXL）**：SOXX / SOXL / SMH 核心卡片对比 + 杠杆损耗与领先信号条 + 交互式 `SOXX vs SOXL vs QQQ` 归一化走势对比图（支持 3M/6M/1Y/全部 切换与 hover 提示）
3. **广度、跨市场先行与估值压制表**：`QQQE/QQQ`、`XLY/XLP`、`IWM`、`HYG/LQD`、`HG/GC`、`BTC-USD`、`TLT`、`DFII10`，支持点击行展开历史曲线与 QQQ 累计涨跌叠加对比
4. **Mag7 科技七巨头动量矩阵**：展示 `NVDA` / `MSFT` / `AAPL` / `AMZN` / `META` / `GOOGL` / `TSLA` 站位与分化度，支持点击展开走势

## 四、验收结果

- 接口冒烟（`/api/leading`）：`errors: []`（22 个序列全量采集成功），`asOf: 2026-12-11`：
  - 综合预判：`全面预警 · 谨防深调`（先行得分 `-4 / 4`）
  - 半导体专项：`芯片走弱 · 预警回调`，`SOXX` 133.75（20日 -13.70%、跑输 QQQ -6.78%），`SOXL` 33.73（20日 -48.53%、3x 波动损耗 -7.43%），5日领先相关性 -0.18
  - 内部广度/跨市场先行/估值压制表：`8` 行正常输出
  - Mag7 矩阵：`7` 只股票完整输出（站上 MA20 `1/7`、站上 MA60 `1/7`）
- 浏览器双端验收（`http://127.0.0.1:8787/leading`，1440×900 桌面 & 390×844 手机）：
  - 5 个 Tab 导航末尾显示 `QQQ 先行`
  - 点击 `#semiRange` 的 `1Y` 正常切换对比图窗口；点击 `#leadIndTable` 首行正常展开历史走势与 QQQ 叠加图
  - 控制台 `0` error，双端无页面级横向溢出
