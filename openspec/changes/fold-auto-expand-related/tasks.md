# 任务：模块展开后自动展开下个兄弟与父模块首个子模块

- [x] `public/etf-node.js` 增加 `foldLane / nextSiblingFold / firstChildFold / autoOpenFold / autoExpandRelated`，在用户点击展开动画结束后自动展开下个兄弟与父模块首个子模块
- [x] 自动展开调用 `animateFold(..., userInitiated=false)` 防止级联，复用 `notifyFoldOpen` 触发 `toggle` / `site:foldopen`（页面重绘与状态回写）
- [x] 支持 `prefers-reduced-motion` / 无 WAAPI 直接落终态并同步自动展开，复用 `_foldAnimRunning` 防重入
- [x] 最小浏览器验证（桌面 1440×900 / 手机 390×844）：`/m5` 兄弟顺序与不级联、reduced-motion、ETF 父模块首个子节点 + 下个兄弟、嵌套子模块兄弟、收起不回弹、0 console error / pageerror / 失败请求 / 横向溢出
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
