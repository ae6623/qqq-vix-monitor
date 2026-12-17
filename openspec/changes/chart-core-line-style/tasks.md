# tasks：chart-core-line-style

- [x] `paintChart` 按 `items[].core` 给折线加 `core` / `minor` 类与线宽/虚线属性
- [x] CSS `.etp-line.core` 加粗 3px、`.etp-line.minor` 虚线 `5 4`，悬停聚焦保留核心/非核心差异
- [x] 图区副标题与口径注释注明「核心 3 只加粗实线、其余虚线」
- [x] 旧页 + V5（桌面 1440 / 手机 390）实测：13 条线 = 3 核心加粗 + 10 非核心虚线，无溢出、无 console error
- [x] 补需求文档、proposal、specs 与更新说明

- [x] 追加：虚线互换（核心加粗虚线 / 非核心实线）、图表高度 440/330、标签间距 字号+8、文档与验收同步
