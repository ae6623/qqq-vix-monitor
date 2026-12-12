# Proposal: QQQ 先行与半导体趋势预判 Tab（`qqq-leading-tab`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

补齐看板对 QQQ 趋势预判的最后一块拼图：半导体先行指标（特别是 `SOXX` 与 `SOXL` 单独监控）、纳指内部等权广度（`QQQE/QQQ`、`XLY/XLP`、`IWM`）、跨市场先行指标（`HYG/LQD`、铜金比、`BTC-USD`）及科技七巨头动量 + 实际利率估值压制（`DFII10` / `TLT`）。

## 设计决策

1. **新增 `/leading` 路由与 `/api/leading` 接口**：完全复用现有的三层缓存模式（内存 + SQLite `kv('leading')` + 30 分钟后台刷新 + 旧缓存降级），并在 `server.js` 缓存序列化结果（`leadingJson`）。
2. **Yahoo 4 路并发闸门 + `Promise.allSettled`**：单次采集约 18 只标的日线，使用 4 路并发控制防止触发 Yahoo 429；只要核心标的（`QQQ`、`SOXX`、`SOXL`）就绪即可输出页面。
3. **SOXX & SOXL 独立专题模块**：不仅展示 1x/3x 价格与均线趋势，还专门计算 `SOXL` 的 20 日波动损耗（`SOXL 20D − 3 × SOXX 20D`）与 `SOXX` 对 `QQQ` 的相对强弱/领先度，帮助识别科技股主升浪还是杠杆见顶损耗。
4. **导航合规**：按 `openspec/specs/ui-layout/spec.md` 要求，新 Tab「QQQ 先行」插在所有页面顶部导航最右侧。

## 放弃的方案

- **放弃方案 A：把半导体和 Mag7 塞进现有 CTA 页**
  - 理由：CTA 页聚焦期货跨资产趋势跟踪与波动目标仓位，塞入个股、比值与 3x 杠杆 ETF 监控会破坏语义边界且使页面过长。
- **放弃方案 B：前端直接请求 Yahoo Finance**
  - 理由：违反 `AGENTS.md` 与 `data-and-cache` 规范，前端无代理且易触发跨域/429。

## 风险与回滚

- **风险**：部分 Yahoo 标的偶发超时。
  - 缓解：4 路并发闸门 + 3 次重试 + `Promise.allSettled` 局部降级 + 旧缓存兜底。
- **回滚**：移除 `lib/leading.js`、`public/leading.*`、5 个 HTML 中的导航尾部链接及 `server.js` 路由即可完全回退。
