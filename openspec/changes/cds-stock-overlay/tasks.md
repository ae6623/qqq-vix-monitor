# 任务清单：CDS 展开图叠加个股股价

## 1. 后端

- [x] 新增 `fetchYahooChart('ORCL')` 并进入 `Promise.allSettled`
- [x] 快照新增 `stocks: { nvda, googl, orcl }`（`label + hist`）
- [x] 英伟达 / 谷歌 / Oracle 三行增加 `stockKey`
- [x] CDX IG / Apollo 不设 `stockKey`
- [x] 个股日线缺失时不报错，`hist` 为空数组

## 2. 前端

- [x] `chartGeom()` 取 `snapshot.stocks[row.stockKey]`，按可视窗口归一化累计涨跌
- [x] 个股与 QQQ 共享右轴，域取两者并集
- [x] 个股线样式：白色 `#ffffff` 实线、`stroke-width 1.5`
- [x] 右轴刻度在有个股线时改为中性灰 `#94a3b8`
- [x] 图例增加「NVDA / GOOGL / ORCL 股价累计涨跌（右轴）」
- [x] 十字线浮层增加个股收盘价、当日涨跌、累计涨跌
- [x] 个股线独立于 QQQ 开关：关闭 QQQ 后白线与右轴保留

## 3. 文案

- [x] 行名删除「· 代理」后缀（英伟达 / 谷歌 / CDX IG / Apollo）
- [x] 估算行状态列写「估算 · 口径」，`AUTO_PROXY` 与公式保留
- [x] 小标题「AUTO_PROXY 代理」改为「AUTO_PROXY 估算」
- [x] 指标含义、CDX 注释与失败提示去掉「代理」
- [x] 美元便利收益「SOFR − EFFR 代理观察」改为「观察」

## 4. 文档与规范

- [x] `docs/REQ-2026-12-12-CDS展开图个股叠加.md`
- [x] `docs/README.md` 索引
- [x] `openspec/specs/ui-layout/spec.md` 个股叠加与右轴规则
- [x] `openspec/specs/data-and-cache/spec.md` TTL 与口径

## 5. 验收

- [x] `/api/liquidity?refresh=1` errors=0，`stocks` 三只各 251 点
- [x] 三行 `stockKey`、CDS 历史点数核对
- [x] 桌面：白线样式、图例、右轴、浮层读数
- [x] 关闭 QQQ：白线保留、QQQ 红线移除
- [x] 390×844 iframe 无页面级横向溢出
- [x] console error=0
- [x] 语义化 commit 并 push main
