# Tasks：QQQ 三大稳健策略波段引擎一致性修复

## 核心与适配

- [x] `lib/strategies/qqq-top3-core.js` 统一左侧波段常量、通道/乖离/通道极值规则、共用门控、徽标与状态定调
- [x] `lib/strategies/qqq-top3-core.js` 重写 `buildRules` 与 `computeNextTriggers` / `checkNextTrigger` 并保证触发价闭合
- [x] `lib/qqq-top3-strategy.js` 升级 `KV_KEY=qqq-top3-strategy-v6`，同步 `params`、`positionPlan.profitGate/sharedFormula`、`chart.levels.ma20/ma50`
- [x] `lib/strategies/qqq-top3.js` 重写 4 个 QQQ 策略定义（摘要/标准/公式/示例/参数/代码入口）

## 前端与文案

- [x] `public/qqq-top3-strategy.js` 统一低吸区/过热区、MA200 门控线、触发价与仓位计划门控（全部读取服务端数据）
- [x] 左侧防洗盘对照卡改为波段纪律 + 左侧防误杀，保留只读本地快照零请求
- [x] tooltip 仅信号日附波段纪律提示，移除旧右侧纪律文案

## 测试

- [x] 重写 `scripts/test-qqq-top3-strategy.js` 覆盖新引擎、门控、触发价闭合、快照结构、状态定调、信号归属、旧缓存归一化与回归锁
- [x] 更新 `scripts/test-strategies.js` QQQ 共用门控用例
- [x] `node scripts/test-qqq-top3-strategy.js` 17/17 通过
- [x] `node scripts/test-strategies.js` 13/13 通过
- [x] `node scripts/test-cache-init.js` 14/14 通过

## 规范与文档

- [x] 更新 `openspec/specs/data-and-cache/spec.md`、`openspec/specs/etf-themed/spec.md`、`openspec/specs/ui-layout/spec.md` 至新引擎与 v6
- [x] 新增 `docs/REQ-2026-12-26-QQQ三大稳健策略波段引擎一致性修复.md`
- [x] 新增 `openspec/changes/qqq-top3-band-engine-consistency/{proposal,tasks}.md`
- [x] 更新 `docs/CHANGELOG.md` 与 README/AGENTS 精简摘要行

## 运行验收

- [x] 重启服务验证 `/api/health` 200、`/api/qqq-top3-strategy?refresh=1` 200、`errors=[]`、`params.profitGate` 与新触发价
- [x] SQLite `kv('qqq-top3-strategy-v6')` 写入且重启预热 `QQQ 三策略 SQLite 预热=yes`
- [x] `/api/strategies` 返回 13 策略且 QQQ 4 个定义均为新口径
- [x] Playwright 浏览器实测 6 路由 × 桌面/手机 12/12 通过（0 error、0 溢出、无旧文案、交互正常，默认不跑全量 verify-ui.js）
