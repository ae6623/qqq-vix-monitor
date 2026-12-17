# tasks：etf-peers-chart-metrics

- [x] 服务端剔除 513290（种子 / 发现 / 缓存读取 / 最终列表 / 回退）
- [x] 服务端 `histWindow` 扩展 9 条 60 日序列（c/chg/wk/mo/ytd/vol/amt/tr/sh）并对齐输出
- [x] 前端 `METRICS` 扩为全部 11 个数值表头，IOPV/实时溢价走实时快照说明态
- [x] 图例芯片直出最新值并按最新值降序，保留显隐/高亮
- [x] 折线末端直标 `名称 (数值)`（自适应右边距 + 防重叠），图例与悬停 tooltip 同步小括号写法
- [x] CSS 补齐图例数值/静态芯片/移动端 Tab 网格
- [x] 重启服务 + 刷新缓存，实测 `/api/etf` 标数量、序列字段与体积
- [x] 桌面 1440×900 与手机 390×844 多主题验收：11 个 Tab、图例数值、无溢出、无 console error
- [x] 补需求文档验收数据、proposal / tasks 改已实现、更新 specs 与更新说明
