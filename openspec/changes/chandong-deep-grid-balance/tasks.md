# Tasks：禅动双栏深度拆解均衡排布

## 阶段一：文档与规范
- [x] 编写 `docs/REQ-2026-12-25-禅动双栏布局均衡.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`
- [x] 更新 `openspec/specs/components/spec.md` 禅动深度拆解双栏均衡约束

## 阶段二：实现
- [x] `public/chandong-signal.js` 的 `.cd-deep-grid` 移除 `.cd-col-stack`，5 张卡片作为直接子级顺序输出
- [x] `public/chandong-signal.css` 改为 CSS multi-column 均衡（`columns: 2`、`break-inside: avoid`），`≤1080px` 单列，删除 `.cd-col-stack` 样式

## 阶段三：测试与验收
- [x] 离线单测 `node scripts/test-chandong-engine.js` 保持通过
- [x] 浏览器实测 1440×900 / 1920×1080 / 390×844：两列高度差明显收敛、无卡片被拆分、0 console error / 0 pageerror / 0 失败请求 / 无横向溢出
- [x] 检查 5 个主题下布局无回归（柱数、宽度、溢出）
- [x] 回填 REQ 第四节实测数据

## 阶段四：收尾与提交
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 到 main
