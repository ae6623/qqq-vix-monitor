# 任务：Tab 首次打开首模块默认展开与收起后自动展开下个兄弟

- [x] `public/site-module-fold.js` 首个顶层节点默认 `open=true`，DOMContentLoaded 后延时调用 `EtfNode.expandRelated(first)` 衔接第二个模块
- [x] `public/etf-node.js` 增加 `autoExpandNext(det)` 并在用户收起动画结束后自动展开同层下个兄弟（不级联、展开子节点不参与），`prefers-reduced-motion` / 无 WAAPI 同步触发
- [x] `window.EtfNode` 导出 `expandRelated` 供共享增强脚本复用
- [x] 最小浏览器验证（桌面 1440×900 / 手机 390×844 / reduced-motion）：10 个非 ETF Tab 首屏前两个展开第三个收起、关闭第二个自动展开第三个、ETF 引导终态与嵌套联动正常、0 console error / pageerror / 失败请求 / 横向溢出
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
