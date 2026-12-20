# 任务：父节点展开时首个子节点默认展开

- [x] `public/etf-node.js` 的 `autoOpenFold` 动画结束后调用 `autoOpenFirstChild(target)` 沿首子链自动展开首个子节点
- [x] `autoOpenFirstChild` 对动态渲染稍后出现的子节点使用 `MutationObserver` 接力展开，目标收起时在 `animateFold` 入口断开观察器
- [x] 最小浏览器验证（桌面 1440×900 / 手机 390×844 / reduced-motion / 旧 Tab `/m5`）：ETF 引导终态 ②+③+③-1 展开且 ③-2/③-3 收起、打开 ④ 自动顺延 ⑤+⑤-1、打开 ⑤ 联动 ⑤-1+⑥、0 console error / pageerror / 失败请求 / 横向溢出
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
