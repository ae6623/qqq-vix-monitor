# Tasks：etf-tencent-iopv-fallback

## 阶段 0：文档与设计

- [x] 编写 `docs/REQ-2026-12-26-纳指ETF实时IOPV缺失修复.md`
- [x] 建立 `openspec/changes/etf-tencent-iopv-fallback/{proposal,tasks}.md`
- [x] 确认腾讯 `qt.gtimg.cn` 字段 `f[78]` IOPV、`f[30]` 时间与现有 `etf-peers.js` 口径

## 阶段 1：共享解析与来源口径

- [x] 新增 `lib/tencent-quote.js` 统一解析腾讯实时行情字段与时间
- [x] 新增 `lib/etf-iopv.js` 统一实时 IOPV 来源判断（`eastmoney` / `tencent`）
- [x] `lib/etf.js#fetchTencentSpot` 复用共享解析并输出 `iopv` / `quoteAt`
- [x] `lib/etf-peers.js#fetchTencentQuotes` 复用共享解析，删除重复字段解析
- [x] `lib/etf.js#collect` 按真实来源写 `iopvSource`、仅无 IOPV 时告警、恢复 `usableForForecast` 与收盘 IOPV 快照条件

## 阶段 2：下游与前端适配

- [x] `lib/etf-v2-engine.js` 接受腾讯实时 IOPV 并将 `premiumSource` 记为真实来源
- [x] `lib/etf-v2-factors.js` 盘中超调/置信度来源判断改用共享判定
- [x] `public/modules/etf/etf-render.js` 卡片/表格支持腾讯 IOPV 来源展示

## 阶段 3：测试、规范与验收

- [x] 新增/补充离线单测（腾讯字段解析、空值过滤、时间解析、tencent 来源 V2 与判定恢复）
- [x] 更新 `docs/腾讯API使用方法.md` 与 `openspec/specs/data-and-cache/spec.md`
- [x] 运行 `node scripts/lint-arch.js` 与相关离线单测
- [x] 起服务接口冒烟：`/api/health`、`/api/etf` 三只 ETF IOPV/溢价/四维判定恢复
- [x] 本机 Chrome 桌面 1440×900 与手机 390×844 验收 `/etf` 与主题页：数值一致、0 error、无横向溢出
- [x] 补全 REQ 验收结果、勾选 tasks、更新 proposal 状态与 README/AGENTS/CHANGELOG
- [x] 语义化 commit + push main
