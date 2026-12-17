# tasks：header-nav-wrap

- [x] 旧页 `.top-nav` / `.ticker-nav` 改为 `flex-wrap: wrap`，去掉单行横向裁切（styles.css / components.css）
- [x] 手机端 ≤640px `.ticker-nav` 整宽换行铺开、Tab 不拆字（vol.css / styles.css）
- [x] 主题页 `.tc-nav` / `.tc-subnav` 允许换行并移除 `overflow-x: auto` 裁切（theme-chrome.css）
- [x] 修复 v4 激活 Tab 边框/阴影导致的切换高度跳动
- [x] 锚点滚动留白 `--tc-h` 随壳层换行高度自适应（ResizeObserver 已生效，实测）
- [x] 6 页面 × 6 视口实测：11 Tab 全部可见、clipped 0、页面横向溢出 0、console error 0
- [x] 桌面 1440 与手机 390 截图目视确认；更新需求文档、proposal、specs 与更新说明
