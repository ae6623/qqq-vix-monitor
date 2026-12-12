# CDS 单名 / 指数 / 篮子自动代理

- 状态：已实现
- 日期：2026-12-12

## 背景

用户要求把英伟达、谷歌 CDS 置顶，并明确英伟达、Alphabet、CDX IG、Apollo 篮子都没有免费公开的实时/日频 CDS 源。用户提供了确定性 AUTO_PROXY 公式，要求零人工填表、字段明示代理口径。

实测 Investing.com：英伟达没有 CDS 品种；Alphabet 5Y（instrumentId 1253238）历史序列停在 2026-03-06，不能当实时值。Investing 同批品种里只有 Oracle、SpaceX、Amazon、AMD 等仍在更新。

## 设计决策

1. **四行 AUTO_PROXY，英伟达/谷歌置顶**：顺序固定为英伟达 → 谷歌 → Oracle（实时）→ CDX IG → Apollo。
2. **单名代理**：`IG OAS(bp) + 基差 − 敏感度 × 个股 5 日涨跌(%)`。保留用户提供的 IG OAS + 股票动量结构，但把基差按 2026-11 公开 ICE 报价校准为 NVDA `+48bp`、Alphabet `−12bp`，避免原始 `0.45/0.35` 缩放把 147/85bp 压成约 30/25bp。
3. **CDX IG**：`IG OAS − 34bp`。IG OAS=97bp 时得到 63bp，与 2026-11 公开 CDX IG 约 62bp 对齐。
4. **Apollo**：`round(IG × 1.15 + (HY − IG) × 0.25)`，按用户给定公式。
5. **历史序列**：FRED IG/HY OAS 与 Yahoo NVDA/GOOGL 日线按日期对齐后逐日计算，展开图复用现有 `rateRow()` 的 `hist`。
6. **口径必须可见**：行名带「· 代理」，状态列写「代理」，`code` 写 `AUTO_PROXY · ...`，`formula` 写完整公式，风险提示注明「不是真实单名 CDS 成交价」。
7. **失败回退**：代理序列为空时返回 `❓` / 「待接入」，不保留旧值伪装实时。
8. **零依赖**：只复用现有 FRED / Yahoo 采集与 `rateRow()`，不新增 axios / cheerio / Playwright。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 继续用 `❓` 占位 | 用户已明确要求全自动填满，不接受人工介入 |
| 手工每周录入 CDS 报价 | 违反「不要人工介入」，且无审计来源 |
| 直接抓 Investing 英伟达 / Alphabet 页面 | 英伟达无品种；Alphabet 5Y 历史停在 2026-03-06，页面值不可用 |
| 抓 Barchart 英伟达 CDS 图 | Cloudflare 返回 202 挑战，无法稳定服务端抓取 |
| 采购 ICE / Markit / Cbonds 数据 | 无免费 API，超出零依赖与零预算约束 |
| 原样照搬用户 `0.45/0.35` 系数 | 实测只得到约 30/25bp，与公开 147/85bp 严重偏离，会误导读者 |
| 直接用 AMD / Amazon 的真实 CDS 代替英伟达 / 谷歌 | 虽是真实数据，但不是用户点名的标的；仅作为校准合理性参照，不作为行值 |
| 把代理值伪装成「已接入」真实 CDS | 违反数据诚实原则；必须显示「代理」与公式 |

## 风险与回滚

- 代理值不是真实成交价，只能观察方向与边际变化；IG OAS / 个股动量与单名 CDS 的敏感度会漂移，基差参数可能需要后续校准。
- Yahoo NVDA/GOOGL 新增两条日线请求，仍随 30 分钟流动性快照采集；若 Yahoo 429，对应行回退 `❓`，其余指标不受影响。
- 回滚只需删除 `proxyCdsSeries()` / `apolloProxySeries()` 与四行映射，前端恢复原占位；数据库 schema 无变化。

## 验证

见 `docs/REQ-2026-12-12-CDS自动代理.md` 第四节：errors 0、五行数值与历史点数、展开图/区间切换/QQQ 叠加、桌面与 390px 零溢出、console error 0。
