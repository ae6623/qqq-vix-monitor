# 任务清单：预测区折叠与两两组合归并（etf-forecast-fold）

每完成一项立即勾选。

## 阶段一：需求与规范
- [x] 执行 `git pull --rebase`，编写 `docs/REQ-2026-12-20-未来一周预测折叠与两两组合归并.md`
- [x] 编写 `openspec/changes/etf-forecast-fold/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/etf-themed/spec.md`（折叠契约、顺序：追赶预测 + 两两组合同折叠、未来一周列表/区间图折叠、默认收起 + 重绘保持状态）

## 阶段二：共享折叠组件与样式
- [x] `etf-peers.css` 新增 `.etp-fold` 共享折叠样式（summary/hint/caret/open 文案切换/body），`#etpWeekMore` 改用同一基类并删除 `.etp-week-more > summary` 重复规则
- [x] 删除废弃的 `.etp-project-head` / `.etp-project-title` 样式（含移动端规则），补充 `.etp-project-fold` / `.etp-week-table-card` 折叠适配

## 阶段三：DOM 结构调整
- [x] `render()` 中 `#etpProject` 改为 `#etpProjectFold` 折叠：head → summary，controls/forecast/trends/chart/两两组合 note+pairs/foot 进入折叠体；`#etpWeekForecast` 移到折叠区之后
- [x] `paintWeekForecast()` 中 `#etpWeekTableCard` 改为 `<details class="etp-fold">`，内部嵌套 `#etpWeekChartFold`（summary id=`etpWeekChartToggle`）+ `#etpWeekChartPanel`，按钮/提示/箭头统一；图表内部 `headHtml` 去重标题
- [x] `#etpWeekMore` 改用 `.etp-fold` + `.etp-fold-body` 结构

## 阶段四：交互与状态保持
- [x] 状态变量 `projectFoldOpen / weekTableOpen / weekChartOpen` + root capture `toggle` 监听同步；模板回写 `open`
- [x] `updateWeekChartDom` 同步 `#etpWeekChartFold.open`、`aria-expanded`、panel hidden；移除旧 `#etpWeekChartToggle` click 分支；表格行列点击自动展开区间图折叠并联动聚焦/固定/滚动
- [x] `node --check public/etf-peers.js`

## 阶段五：验证与收尾
- [x] Playwright 6 路由 × 桌面/手机：默认三处折叠均收起、逐一点开/收起正常、点击行/格自动展开区间图、刷新重绘保持展开状态、原图标签/交互断言全通过、0 console error/pageerror/失败请求、无横向溢出
- [x] 回填 REQ 验收数据、勾选 tasks、更新 README/AGENTS 同日单行摘要，语义化 commit 并 push
