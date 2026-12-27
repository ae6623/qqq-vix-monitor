# OpenSpec Tasks: `analog-zoom-and-time-axis`

- [x] 新增 `docs/REQ-2026-12-27-相似K线缩放与时间轴.md` 与 proposal/tasks
- [x] 日 K / 15m 图表结构改造（`.ka-stage` / `.ka-tooltip` / `.ka-timeline` / 缩放工具条）
- [x] 接入共享 `ChartZoom` 横纵缩放与 `ChartTimeBrush` 时间轴滑块
- [x] 日 K 与 15m 动态时间刻度、裁切与悬停坐标适配缩放
- [x] 补充 `kline-analog.css` 工具条/时间轴布局样式（语义 token）
- [x] 重做组件上方信息区样式（标题/副行/结论卡/指标网格/图例/警告）并收敛手势提示
- [x] 移动端加宽相似 K 线画布（`--ka-bleed-x`）并保持五主题页窄屏工具栏单行
- [x] 修复主题页外层 `ChartZoom` 抢占内层相似 K 线缩放按钮点击（嵌套控件归属隔离）
- [x] 规范沉淀与 README/AGENTS/CHANGELOG 更新
- [x] 离线单测、架构门禁与桌面/手机/主题页浏览器实测
- [x] 语义化 commit、push 与线上热更新部署验证
