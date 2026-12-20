# 任务：Tab 切换抖动修复

- [x] `public/site-header.css` 增加 `site-ready` 就绪门与 3 秒 failsafe
- [x] `public/etf-node.js` 在 `DOMContentLoaded` 统一标记 `html.site-ready`
- [x] 最小浏览器验证：旧页 Tab 切换与主题页切换无未样式化首帧、0 console error / pageerror / 失败请求、桌面 1440×900 + 手机 390×844 无横向溢出
- [x] 更新 REQ / specs / README / AGENTS，提交并 push
