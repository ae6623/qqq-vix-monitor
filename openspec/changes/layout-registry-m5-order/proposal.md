# Proposal: 同步布局注册表 M5 默认模块顺序（`layout-registry-m5-order`）

- 状态：已实现
- 关联需求：`docs/REQ-2026-12-27-布局注册表M5顺序回归修复.md`

## 背景与目标
`ea672bd` 已将 `/m5` 量化买卖点模块从 ③ 挪到 ②，但后续 `aec6279` 新增的 `lib/layout-registry.js` 默认 `m5` 模块仍按旧顺序排列，`site-module-fold.js` 依注册表重排 DOM，导致线上 M5 顺序回退。目标是把注册表默认值恢复为规范顺序并加回归断言。

## 设计决策
1. 仅调整 `lib/layout-registry.js` 中 `m5` 默认 `modules` 的第 2、3 项顺序，其余字段/数据源/名称不变。
2. 在现有 `scripts/test-retreat-radar.js` 架构红线测试中读取注册表源码断言顺序，不新增测试依赖、不引入 DB 副作用。
3. 规范 `openspec/specs/ui-layout/spec.md` 明确 `public/index.html`、`SITE_CONFIG.RAILS['/m5']` 与 `lib/layout-registry.js` 三处顺序必须一致。

## 放弃的方案及理由
- **放弃仅在部署后通过 `/api/layout` 保存自定义顺序**：会把用户环境变成 `customized:true`，且新环境/重置默认仍回退，治标不治本。
- **放弃在 `site-module-fold.js` 中对 `m5` 写特判忽略注册表**：破坏动态排序单一来源，且会让设置面板排序失效。

## 风险与回滚
- 风险：无（默认值顺序与既有页面 DOM/规范一致）。
- 回滚：单提交 `git revert` 即可恢复原注册表顺序。
