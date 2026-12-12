# CDS 公开抓源接入

- 状态：已实现
- 日期：2026-12-12

## 背景

流动性页的两张 CDS 子表此前全部是 `❓`。用户提供候选网页后，实测可自动获取美国主权 5Y 与 Oracle 5Y 的日度收盘，CDX IG / Apollo 仍无免费日度源。

## 设计决策

1. **WGB 走页面 + REST 两步**：解析页面内嵌 `jsGlobalVars`，POST 回其官方前端使用的 `wp-json/common/v1/historical`，拿到全量日度序列。数值来自 JSON，不做 HTML 文本正则。
2. **Investing 走公开历史接口**：`instrumentId=1253236`，带 `domain-id: www`，取日度收盘，避免解析 675KB 页面。
3. **统一成 `rateRow()` 数值行**：单位 bp，`rawChange: true`，历史内嵌进快照供展开图，状态列「已接入」。
4. **失败回退 `❓`**：任何一步失败都只影响对应行，并明确写「本次抓取失败」，不保留旧值伪装实时。
5. **零依赖**：新增 `curlPostJson()`（curl `--data-binary` / Node fetch POST），不引入 axios / cheerio / Playwright。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| `axios + cheerio` 按附件示例抓页面 | 违反项目零第三方依赖约定；且 WGB 页面数值是异步占位符，cheerio 只能抓到 `----` |
| 正则解析 WGB 页面正文 | 真实值在 POST 返回的 JSON 里，HTML 文本永远只有占位符 |
| 上 Playwright / Puppeteer 渲染 Investing 图表 | 为了两个数值引入浏览器运行时，违背「clone 下来就能跑」 |
| Cbonds 免费层取 CDX IG | 免费计划数值显示 `***`，无法自动化 |
| 用 HY/IG OAS 合成 CDX IG | 口径不同，属于伪造指数，禁止 |
| 手工每周录入 CDS | 用户已明确「不要人工介入」，且无审计来源 |
| 继续把 Oracle 标 `❓` | 源已可自动获取，保留占位没有理由 |

## 风险与回滚

- WGB / Investing 均为公开网页抓源，改版或风控会导致 403/结构变化：对应行自动回退 `❓`，其余指标不受影响；回滚只需删除两个 fetch 与行映射。
- 抓取频率由快照 TTL（30 分钟）控制，不单独轮询。
- WGB 周末重复值已剔除，最新值取最近工作日；Investing 历史为日度收盘，可能滞后 1 个交易日，页面保留观测日期。
- 数据仅供观察，不构成投资建议。

## 验证

见 `docs/REQ-2026-12-12-CDS公开源接入.md` 第四节：errors 0、两行数值与历史点数、展开图/区间切换/QQQ 叠加、零溢出与零控制台报错。
