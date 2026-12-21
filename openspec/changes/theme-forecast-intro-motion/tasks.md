# 任务：五主题页同步预判 V1 折叠 → V2 展开引导动效

- [x] `site-forecast.js` 新增 `themeNodeConfig()` 并按外层 ① 前缀生成 `①-1` / `①-2`，`renderTheme` 传入 `nodes`
- [x] `renderTheme` 在顶层折叠节点未就绪且处于 `loading` 时延迟至 `DOMContentLoaded` 重绘；无 V2 时 V1 默认展开兜底
- [x] `etf-peers.css` 将节点面板去分隔/去外边距规则扩展到 `.sfc-module`
- [x] 最小浏览器验证：五主题页桌面 1440×900 + 手机 390×844 引导时序/终态 V1 收起 V2 展开、滚动定位、手动切换、reduced-motion、0 console error/pageerror/失败请求/横向溢出；旧页 `/etf?theme=default` 回归通过
- [x] 更新 REQ / openspec / specs / README / AGENTS，提交并 push
