# 任务清单：CTA 页移动端卡片布局

- [x] `rowHtml()` 为 6 个数据单元格加 `data-label`
- [x] `cta.css` 新增 ≤640px 卡片布局：隐藏表头、`.cta-table` block、`min-width: 0`
- [x] 行改两列 grid（name / price+chg / trend+vol / pos / bo）
- [x] 单元格去 padding/边框，行级分隔线；`td::before` 渲染标签，品种格隐藏标签
- [x] 选中态提升到行背景；详情行与 td 改 `display: block`，详情内边距 12px
- [x] 390 宽实测 `scrollWidth = clientWidth = 371`，无横向滚动
- [x] 390 宽展开详情：图表 293px、统计两列、触发位与联动文案正常
- [x] 700 宽维持表格布局且无溢出（681 = 681）
- [x] 桌面 1113 宽表头 7 列、`table-row`、console error = 0
- [x] `docs/REQ-2026-12-12-CTA移动端卡片布局.md` 与索引
- [x] `openspec/specs/ui-layout/spec.md` 补移动端卡片规则
