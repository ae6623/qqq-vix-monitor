# 任务清单：CDS 自动代理

## 1. 数据源核实

- [x] 核实 Investing 英伟达 CDS 是否存在（无品种）
- [x] 核实 Alphabet 5Y 历史是否更新（停在 2026-03-06）
- [x] 核实 Investing 同批 CDS 品种的最新日期与数值
- [x] 确认 FRED `BAMLC0A0CM` / `BAMLH0A0HYM2` 与 Yahoo `NVDA` / `GOOGL` 可用

## 2. 后端

- [x] 新增 `proxyCdsSeries()`：IG OAS + 个股 5 日涨跌动量
- [x] 新增 `apolloProxySeries()`：IG/HY OAS 组合
- [x] 接入 `fetchYahooChart('NVDA')` / `fetchYahooChart('GOOGL')`
- [x] 生成英伟达 / 谷歌 / CDX IG / Apollo 四条代理行
- [x] 行序调整为英伟达 → 谷歌 → Oracle → CDX IG → Apollo
- [x] 状态列「代理」、`AUTO_PROXY` 代码与公式写入行
- [x] 失败回退 `❓` / 「待接入」

## 3. 前端

- [x] `LIQ_META` 增加 `cds_nvidia` / `cds_google`
- [x] `QQQ_IMPACT` 增加 `cds_nvidia` / `cds_google`
- [x] CDS 小标题、数据来源、风险提示改为代理口径
- [x] 保持 5 列结构与展开图逻辑不变

## 4. 验收

- [x] `/api/liquidity?refresh=1` errors=0
- [x] 五行数值 / 日期 / 上周 / 变化 / 历史点数核对
- [x] 桌面视口行序、展开、区间切换、QQQ 叠加开关
- [x] 390×844 iframe 无页面级横向溢出
- [x] console error=0

## 5. 文档与规范

- [x] `docs/REQ-2026-12-12-CDS自动代理.md`
- [x] `docs/README.md` 索引
- [x] `openspec/specs/ui-layout/spec.md` 行序与代理口径
- [x] `openspec/specs/data-and-cache/spec.md` TTL 与代理说明
- [x] 语义化 commit 并 push main
