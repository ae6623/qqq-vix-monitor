# Tasks：纳指 ETF 预测图横轴缩放与单对聚焦收敛

- [x] 去掉最新点位标记 text/tip 与配对卡事件行的「最近信号」文案
- [x] 删除 `#etpProjFocus` 模板与动态渲染中的「全部配对」选项，默认聚焦首个配对
- [x] 简化 `buildProjectionMarkers` 为单对模式（触底/触顶 ≤12、相遇 ≤4、最新点位 1）
- [x] 新增 `projXZoom`/`projXCenter`/`projViewRange`/`projApplyXZoom`/`redrawProjectionChart`
- [x] `renderProjectionChart` 接通 `opts.view`：值域、X 映射、折线、预测区、x 刻度、标记、tooltip、末端标签
- [x] 交互：滚轮/ctrl+wheel 缩放、鼠标拖动平移、双指捏合、单指横向平移、双击重置、工具栏横轴 −/+/重置/×N
- [x] CSS：工具栏换行、提示文案、抓取光标、手机隐藏提示
- [x] `AbortController` 清理旧图表监听，避免缩放重绘监听累积
- [x] 更新 `scripts/verify-ui.js`：聚焦默认/无全部配对/无最近信号/横轴缩放按钮与滚轮断言
- [x] 运行 `node --check` 与 `node scripts/verify-ui.js` 全矩阵 32/32 通过
- [x] 桌面/手机 Playwright 实测并写入 REQ
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`README.md`、`AGENTS.md` 更新说明
