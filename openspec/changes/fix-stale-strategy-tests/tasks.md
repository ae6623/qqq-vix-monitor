# Tasks: 修复策略陈旧单测断言并同步 QQQ 策略契约为 v8 口径

## 实现

- [x] 同步 `lib/strategies/qqq-top3.js` 4 个 QQQ 定义到 v8 四档阶梯波段口径（BOLL+RSI / KDJ / Pos20 / 40–100 阶梯）
- [x] 重写 QQQ 契约测试（v8 关键词命中、v7 旧阈值零残留）
- [x] 重写 QQQ 共用仓位门控测试（步减/步加/底仓/满仓/MA20 门控/冷却）
- [x] 修复策略说明挂载测试（默认资产包 + `NO_ASSET_BUNDLE=1` + 五主题页渲染输出）

## 验证

- [x] `node scripts/test-strategies.js` 14/14
- [x] `node scripts/test-qqq-top3-strategy.js` 17/17
- [x] `node scripts/test-strategy-lab.js` 13/13
- [x] `node scripts/test-component-library.js` 10/10
- [x] `node scripts/lint-arch.js` OK（基线零增量）
- [x] 接口冒烟 `/api/health` 200、`/api/strategies` QQQ 定义 v8 口径
- [x] 文档：REQ、proposal/tasks、README/AGENTS 当日摘要、CHANGELOG 归档
