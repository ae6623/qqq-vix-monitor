# Proposal: 美联储降息/加息监控 Tab（`fed-rate-monitor`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

补齐看板对美联储利率决议预期（降息/加息次数定价、2Y−EFFR 利差、短端预期曲线）与双重使命（核心 PCE/通胀预期 + 失业率/初请失业金）的专业监控。

## 设计决策

1. **数据源零付费依赖**：使用 FRED 公开序列（`DFF`/`DFEDTARU`/`DFEDTARL`/`SOFR`/`DGS*`/`T5YIE`/`T10YIE`/`T5YIFR`/`PCEPILFE`/`ICSA`/`UNRATE`）与 Yahoo `ZQ=F`（联邦基金期货）及 `QQQ`。
2. **复用 `lib/liquidity.js` 的 FRED 3 路并发闸门**，防止同时请求 13 条 FRED 序列触发超时。
3. **图表全交互**：短端曲线、历史对比图及表格展开图全部支持鼠标悬停 + 手机触摸滑动十字准星。

## 放弃的方案

- **放弃爬取 CME FedWatch 网页**：CME 页面有强 Cloudflare/反爬防护，改用 Yahoo `ZQ=F` 联邦基金期货 + FRED `DGS2 − EFFR` 利差可稳定免费算出等价的市场降/加息定价。

## 风险与回滚

- **风险**：`PCEPILFE` 与 `UNRATE` 为月度滞后数据。
  - 缓解：同时展示日度高频 `T5YIE`、`T5YIFR` 与周度 `ICSA` 保持高灵敏度，并在界面标明数据周期。
- **回滚**：移除 `lib/fed.js`、`public/fed.*`、`server.js` `/fed` 路由及导航第 7 项即可。
