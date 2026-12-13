# Proposal: 纳指 ETF 监控 Tab（`nasdaq-etf-tab`）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-14-纳指ETF监控Tab.md`

## 为什么做

国内投资者通过场内 QDII ETF（国泰 `513100`、华夏 `513300`、景顺纳指科技 `159509`）交易纳指时，高溢价率、暂停申购（套利通道关闭）与场内成交拥挤度往往比 QQQ 本身更决定短期盈亏。新增独立 Tab 置于导航第 2 位，提供专业分析师视角的一站式 QDII 纳指 ETF 监控。

## 设计决策

1. **数据源选型**：采用东方财富国内直连公开接口（`push2` 实时+IOPV、`push2his` 历史日线与成交量、`api.fund.eastmoney.com/f10/lsjz` 官方净值与申赎状态）+ 站内已有 Yahoo `QQQ` 日线。无需第三方 npm 依赖，国内线上环境可稳定直连。
2. **缓存策略**：`lib/etf.js` 采用 30 分钟 TTL + SQLite `kv('etf')` + 内存缓存 + 启动同步预热（stale-while-revalidate），确保首屏毫秒级响应。
3. **全站组件复用**：统一复用 `nav.js`（仅改 `TABS` 数组一处即全站 10 个 Tab 同步）、`UIKit.renderVerdictCard`、`UIKit.renderCompareChart`、`UIKit.renderDetailChart`（自带底部时间轴缩放带）。

## 放弃的方案

- **放弃新浪财经文本接口作为主源**：新浪行情接口缺少官方历史单位净值与基金申购/赎回状态（`SGZT`/`SHZT`），无法构建溢价率历史曲线和申赎追踪模块。
- **放弃追踪全市场所有纳指 ETF**：严格按用户需求聚焦最具代表性的 3 只核心标的（`513100`、`513300`、`159509`），保持信息密度高且接口请求轻量。

## 风险与回滚

- 风险：东财 `f10/lsjz` 接口需要带 `Referer: https://fundf10.eastmoney.com/`；若单只 ETF 净值接口偶发失败，降级使用实时 IOPV 与旧缓存并标记 `stale: true`，不抛 500。
- 回滚：移除 `nav.js` 中 `/etf` 项与 `server.js` 路由即可无损回滚。
