# 任务清单：流动性页 QQQ 叠加开关

- [x] 采集 QQQ 1 年日线并写入快照 `qqq`
- [x] 顶栏新增 `#qqqToggle` 开关（aria-pressed + localStorage）
- [x] `chartGeom` 归一化 QQQ 区间涨跌并生成右轴映射
- [x] 图表绘制金色 QQQ 折线、右侧 `%` 刻度与图例
- [x] 悬浮浮层追加 QQQ 收盘价与区间涨跌
- [x] 关闭开关恢复原图；刷新后保持开关与展开状态
- [x] 接口冒烟：errors 0、qqq 251 根、响应 226,758 B
- [x] 浏览器验收：叠加/关闭/持久化/浮层/零溢出/零控制台报错
- [x] 更新 `openspec/specs/ui-layout/spec.md` 与 `data-and-cache/spec.md`
- [x] 写需求记录并登记文档索引
