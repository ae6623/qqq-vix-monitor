# 任务：纳指 ETF 预判 V1 折叠 → V2 展开引导动效

- [x] `etf.js` 旧页预判节点改为 `{ v1: { idx: '①' }, v2: { idx: '②' } }` 双可折叠节点
- [x] `site-forecast.js` 新增 `animateNodeFold` / `playNodeIntro`：V1 缓慢折叠 900ms → 间隔 180ms → V2 缓慢展开 1000ms，动画高度/内边距/透明度
- [x] 引导仅播放一次、动画期间防重入、`prefers-reduced-motion` 直接落终态、终态写回 `_sfcOpen`
- [x] `etf-peers.css` 为 `.sfc-node-fold` 边框/背景/阴影与 summary/编号/提示/箭头增加 0.45s 过渡
- [x] 最小浏览器验证（1440×900 / 390×844）：时序高度变化、终态 V1 收起 V2 展开、手动切换、0 console error/失败请求/横向溢出
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
