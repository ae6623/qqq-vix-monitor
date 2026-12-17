# 任务清单：etf-peer-sort

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 改造 `public/etf-peers.js`：`sortKey/sortDir` 状态、9 列表头排序、快捷按钮与表头同步、升降序切换、空值置底、`aria-sort` 与方向指示、签名纳入方向
- [x] 更新 `public/etf-peers.css`：可点击表头按钮、悬停/聚焦/激活样式、排序箭头、暗色/浅色主题对比度
- [x] 更新 `openspec/specs/etf-themed/spec.md` 全市场对比模块排序约束
- [x] 重启服务并用 Playwright 验收：旧页 + V1–V5 × 桌面/手机，表头与快捷按钮升降序、首行代码与 API 排序一致、console error 0、无横向溢出、对比度 ≥ 4.5
- [x] 补 REQ 验收结果、勾选 tasks、proposal 状态改已实现、更新 README/AGENTS 更新说明
- [x] 提交并 push main
