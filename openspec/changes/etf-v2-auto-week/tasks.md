# 任务：纳指 ETF 模块 2 展开后自动激活模块 3

- [x] `public/etf-node.js` 调整 `foldLane`：顶层节点统一在 `main` 内按文档顺序找同层兄弟，嵌套子节点保持原容器范围
- [x] `public/site-forecast.js` 的 `playNodeIntro` 展开 V2 时传 `userInitiated=true`，并在 reduced-motion 分支调用 `EtfNode.expandRelated(d2)` 自动展开 ③
- [x] 最小浏览器验证（桌面 1440×900 / 手机 390×844 / reduced-motion）：ETF 引导终态 ②+③ 展开、③-1 收起，关闭 ② 不回弹，④→⑤、⑤→⑥ 跨容器衔接，主题页冒烟，0 console error / pageerror / 失败请求 / 横向溢出
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
