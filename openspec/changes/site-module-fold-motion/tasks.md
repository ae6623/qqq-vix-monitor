# 任务：全站其他页面 Tab 模块编号折叠与统一默认动效

- [x] `public/etf-node.js` 新增共享 `animateFold` 与 `.etp-fold` summary 点击委托，`site-forecast.js` 删除重复动画实现并复用
- [x] 新建 `public/site-module-fold.js`：顶层 section 包装为编号折叠节点、默认收起、重复标题收起、hash 自动展开、`site:foldopen` → `site:moduleexpand`
- [x] `public/etf-peers.css`：扩展 `.site-fold-node` token / cyberhud 主题、`.site-fold-body` 与重置样式、过渡泛化到所有 `.etp-node-fold`
- [x] 10 个旧页 HTML 引入 `etf-peers.css` / `etf-node.js` / `site-module-fold.js`，并为无标题聚合 section 补 `data-fold-title`
- [x] 各页补最小 `site:moduleexpand` 同步重绘钩子（index / vol / fed / commodities / leading / buybacks / lihuo）
- [x] 最小浏览器验证：改动页 1440×900 / 390×844 模块编号与默认收起、点击动效、展开后图表/内容、hash 锚点、0 console error / pageerror / 失败请求 / 横向溢出
- [x] 更新 REQ 验收结果 / tasks 全勾 / specs / README + AGENTS 同日行，提交并 push
