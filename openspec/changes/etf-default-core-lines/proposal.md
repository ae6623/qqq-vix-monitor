# 默认仅展示核心标的折线（etf-default-core-lines）

- 状态：已实现

## 背景

纳指 ETF 全市场对比的主走势图与追赶预测图默认绘制全部 13 只非 LOF ETF，首屏折线过密；用户希望默认只展示核心跟踪标的（513100 / 513300 / 159509），仍可手动勾选其他标的。

## 改动

- `public/etf-peers.js`：新增 `applyDefaultCoreHidden(items)`，首次加载时将非 `core` 且非 `lof` 的代码写入 `chartHidden` 与 `projHidden`，`hiddenDefaultsApplied` 防止刷新覆盖用户选择；`render(data)` 调用；更新口径注释。
- `scripts/verify-ui.js`：默认筛选断言改为 checked=core 数、摘要与 checked/inputs 一致；主图折线数 = 已选核心数；预测趋势卡数 = 预测已选核心数；缩放/预测折线阈值适配默认核心。
- 规范同步：`openspec/specs/etf-themed/spec.md`、`testing/spec.md`、`components/spec.md`。

## 放弃的方案

1. **仅主图默认核心、预测图仍全部标的**：两图口径不一致，预测图仍拥挤且不符合“默认只展示核心”的诉求。
2. **每次刷新都重置为核心**：会覆盖用户手动勾选/全选的选择；改为仅首次数据加载初始化一次，之后保持用户选择。
3. **硬编码隐藏代码列表**：与 `items[].core` 单一来源冲突，新增/调整核心标的时还要改前端；改为读取接口 `core` 标记。
4. **永久隐藏非核心**：用户仍需要对比其他 ETF；保留筛选器复选/全选展开，不改变已有独立筛选契约。

## 风险与回滚

- 风险：若接口尚无 `core` 标记（理论上不会），`core` 集合为空时直接 return，保持旧的全选行为，不会误隐藏所有线。
- 回滚：删除 `applyDefaultCoreHidden` 调用及标记即可恢复默认全选；无数据/接口变更。

## 验收

见 `docs/REQ-2026-12-18-纳指ETF默认仅核心折线.md` 第四节；`node scripts/verify-ui.js` 32/32 通过。
