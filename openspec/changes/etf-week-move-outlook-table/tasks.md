# 任务：未来一周上移至每日复盘上方，方向数据改为真表格

- [x] `etf.html` 新增页面级 ③ 节点 `#etfWeekCard > #etpWeekForecast`（位于 ①/② 与每日复盘之间），④ 每日复盘、⑤ 全市场对比及 ⑥–⑭ 顺延编号
- [x] `etf.js` 每日复盘 summary 编号 ③ → ④
- [x] `etf-peers.js` 支持 `externalWeekHost`：不再在模块内输出第二个周宿主、外部模式不套 `#etpWeekModuleFold`、表节点编号按模式取 `5-3` / `4`、`weekSummaryHtml` 固定 ③-x 前缀
- [x] `etf-peers.js` `onPeersToggle` / `onPeersClick` 绑定外部卡片与宿主；`etfWeekCard` 展开时按真实宽度重绘并保留子节点展开态
- [x] `etf-peers.css` 手机端删除方向表卡片化/隐藏表头规则，改为紧凑四列真表格
- [x] 最小浏览器验证（1440×900 / 390×844）：节点顺序、方向表真表格、表格点击展开区间图与 resize 重绘、0 console error / 0 失败请求 / 无横向溢出；主题页抽查保持内部 ③
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
