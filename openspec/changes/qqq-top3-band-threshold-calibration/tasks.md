# Tasks：QQQ 波段阈值校准后的全链路一致性与门控修复

## 核心与适配

- [x] `lib/strategies/qqq-top3-core.js` 补齐 `MA20 ≥ MA50` 门控文案、常量派生 reason、低吸区成本回撤兜底分支
- [x] `lib/qqq-top3-strategy.js` `sharedFormula` 成本回撤百分比由 `COVER_MUL` 派生，确认 `KV_KEY=qqq-top3-strategy-v7`
- [x] `lib/strategies/qqq-top3.js` 4 个 QQQ 定义由核心常量生成并全量替换旧阈值；`qqq_position_overlay` 透传 `ma50`

## 前端与文案

- [x] `public/qqq-top3-strategy.js` `DISCIPLINE_NOTE` 改为服务端参数派生 `disciplineNote(data)`
- [x] 仓位计划门控检查/说明/左侧卡片/状态定调兜底加入 `MA20 ≥ MA50` 多头排列口径，移除硬编码 `成本×0.95`

## 测试

- [x] 更新 `scripts/test-strategies.js` 共用门控用例并新增 QQQ 契约阈值/旧文案断言
- [x] 扩展 `scripts/test-qqq-top3-strategy.js` 覆盖多头排列阻断、成本回撤兜底与状态定调文案
- [x] `node scripts/test-qqq-top3-strategy.js` 全通过
- [x] `node scripts/test-strategies.js` 全通过
- [x] `node scripts/test-cache-init.js` 全通过

## 规范与文档

- [x] 更新 `openspec/specs/data-and-cache/spec.md`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/ui-layout/spec.md` 至校准阈值、多头排列门控与 v7
- [x] 补齐 `docs/REQ-2026-12-26-QQQ三大稳健策略波段阈值校准与全链路一致性.md` 验收数据
- [x] 更新 `docs/CHANGELOG.md` 与 README/AGENTS 2026-12-26 唯一摘要行

## 运行验收

- [x] 重启服务验证 `/api/health` 200、`/api/qqq-top3-strategy?refresh=1` 200、`errors=[]`、新 `params`/`rules`/触发价
- [x] SQLite `kv('qqq-top3-strategy-v7')` 写入且重启预热 `QQQ 三策略 SQLite 预热=yes`
- [x] `/api/strategies` 13 策略且 QQQ 4 个定义均为校准后口径、无旧阈值
- [x] Playwright 浏览器实测 6 路由 × 桌面/手机 12/12 通过（0 error、0 溢出、新口径命中、旧文案无命中、交互正常；默认不跑全量 `scripts/verify-ui.js`）
