# Tasks：纳指 ETF 纵轴缩放画布自适应（折线不裁切）

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/ui-kit.js` `renderCompareChart` 纵轴缩放改为全量 y 范围 + 画布高度按倍率自适应（`H = T + B + (baseH - T - B) × yZoom`），归一化刻度改固定 `max/0/min`，返回 `height`
- [x] `scripts/verify-ui.js` 实际点击缩放并断言语义（倍率 `×1.5`、viewBox 增高、绘图区比例 1.5、折线路径 y 全在绘图区内、重置恢复）
- [x] 更新 `components` / `etf-themed` / `testing` 规范与 README / AGENTS 顶部更新说明
- [x] `node --check` 语法检查 + Playwright 桌面/手机实测（主走势图与预测图缩放、1Y/3 只/×1.5、重置、悬停、无溢出、console error 0）
- [x] `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 回填 REQ 验收数字，proposal 状态改「已实现」，tasks 全勾
- [x] 语义化 commit 并 push
