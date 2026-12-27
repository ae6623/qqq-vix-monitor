# OpenSpec Proposal: `m5-module-order`

- 状态：已实现
- 日期：2026-12-27
- 关联需求：`docs/REQ-2026-12-27-M5模块3挪到模块2.md`

## 背景与问题

`/m5` 模块编号按 DOM 顺序自动生成，当前 ② 是撤退雷达、③ 是量化买卖点。用户要求将模块 3 挪到模块 2。

## 方案

1. `public/index.html` 把 `#m5ChandongSignal` 整段移到 `#m5RetreatRadar` 之前；其余模块相对顺序不变。
2. `public/site-config.js` `RAILS['/m5']` 同步顺序。
3. 同步 `openspec/specs/ui-layout/spec.md` `/m5` 顺序表（并补齐此前遗漏的撤退雷达行）与 `components/spec.md` 编号、`scripts/test-retreat-radar.js` 断言、模块注释。
4. 不改任何 JS 数据逻辑（全部按 id 挂载）。

## 放弃的方案

1. **只用 CSS `order` 调整视觉顺序**：折叠编号由 `site-module-fold.js` 按 DOM 顺序生成，CSS 重排会导致编号/锚点/导航与视觉错位，且折叠包装顺序仍错。
2. **通过 JS 在运行时移动 DOM**：增加时序与重绘副作用，不如静态 HTML 直接调整可靠。

## 风险与回滚

- 风险：`scripts/test-retreat-radar.js` 原断言雷达必须在量化买卖点之前，需同步更新为新顺序；其余测试按 id 查找不受影响。
- 回滚：单 commit revert 即可恢复原顺序。
