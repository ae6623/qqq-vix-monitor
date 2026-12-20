# 任务清单：未来一周预测图重做与结论点位对照（etf-forecast-compare）

每完成一项立即勾选。

## 阶段一：需求与规范
- [x] 执行 `git pull --rebase`，编写 `docs/REQ-2026-12-20-未来一周预测图重做与结论点位对照.md`
- [x] 编写 `openspec/changes/etf-forecast-compare/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/etf-themed/spec.md` 与 `openspec/specs/data-and-cache/spec.md`（分标的面板图契约、结论点位对照图、预测存档键与保留策略）

## 阶段二：服务端预测存档
- [x] `lib/etf-peers.js` 新增 `etf-week-forecast-archive-v1` 读写、按 `baseDate` 合并核心 3 只预测、用 640 日周期缓存回填已到期 `actual`、裁剪保留规则
- [x] `collectNasdaqEtfs` / `attachPeersProjection` 接入并输出 `projection.weekForecast.history`
- [x] 重启本地服务，接口冒烟确认 `history.entries` 含当前锚点预测且结构正确

## 阶段三：分标的预测区间图（#etpWeekChartPanel）
- [x] 抽取共享分标的面板几何/刻度 helper 与 `etp-wk-stack-*` 样式
- [x] 重写 `buildWeekLineChartHtml`：3 个独立价格轴面板、共享日期横轴、区间带 + q50 虚线、每点直标价格 + 预测涨跌、无末端标签
- [x] 重写折线图 Tooltip：删除区间/区间涨跌，保留价格、预测涨跌、较锚点、上涨概率
- [x] 保留图例聚焦、日期列悬停/固定、表格行列点击联动与高亮

## 阶段四：预测结论点位对照图（#etpWeekOutlookPoint）
- [x] `resolveWeekForecast` 透传 `history` 与 `hist`
- [x] 实现 `buildOutlookPointModel` / `renderOutlookPointHtml` / `bindOutlookPointHover`：过去 5 日实际 + 本周 5 日预测 + 历史周预测淡虚线 + 到期实际逐日追加，分标的面板、点击固定 Tooltip 显示实际较预测偏差
- [x] 接入 `renderWeekOutlookHtml` 与 `paintWeekForecast`，`refreshEtfPeers` 数据签名包含存档变化

## 阶段五：验证与收尾
- [x] Playwright 实测 6 路由 × 桌面/手机：0 console error / 0 pageerror / 0 失败请求 / 零横向溢出；新图结构、标签、Tooltip 无区间涨跌、存档历史与实际对照断言通过
- [x] 回归对比度审计 ≥ 4.5；服务端存档回填逻辑离线实测（模拟旧锚点 + 实际回填）并恢复测试备份
- [x] 回填 REQ 验收数据、勾选全部任务、更新 README/AGENTS 同日单行摘要，语义化 commit 并 push

## 阶段六：补充迭代——点位图逐点直标价格与涨跌
- [x] `buildOutlookPointModel` 计算实际点 `actualChgByDate`（相对前一交易日实际收盘）
- [x] `renderOutlookPointSvg` 每个实际点与本周预测点均输出「价格 + 涨跌」两行标签（红涨绿跌，窄屏奇偶交错），Tooltip 实际行补当日涨跌
- [x] `buildWeekLineChartHtml` 锚点横轴补价格标签；CSS 合并两图标签共享样式
- [x] Playwright 6 路由 × 桌面/手机 23 项断言全通过（30+30 结论图标签、18+15 区间图标签），回填 REQ 并更新 spec / README / AGENTS
