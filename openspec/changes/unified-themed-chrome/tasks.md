# 任务清单：unified-themed-chrome

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 新增 `public/etf-themed/theme-chrome.css`：五风格 `--tc-*` 变量、公共顶栏/子导航/页脚样式、隐藏交付包重复头部与 `.style-dock`
- [x] 新增 `public/etf-themed/theme-chrome.js`：注入公共顶部栏（全站 11 Tab + 刷新 + 右上角主题下拉 + 页内锚点）、公共页脚、主题切换与 60s 刷新联动
- [x] 5 个主题页接入 `theme-chrome.css/js`
- [x] 修复 `public/etf-themed/common-modules.js` 失效链接（`/etf/<theme>`、`/m5`、`/`、`/leading`、`/etf?theme=default`）
- [x] 新增 `public/etf-themed/etf-forecast.css` + `etf-forecast.js`：实时预判矩阵 + 09:00–15:00 折线图（含悬停/误差/虚线收盘）+ 每日复盘条，按五风格配色
- [x] 5 个主题页接入 `etf-forecast.css/js`，隐藏交付包不完整 `#sec-forecast` 并挂载到各页顶部显眼位置
- [x] 修复 `public/themes.css` 浅色主题（editorial/briefing/tqqq）对比度与深底残留
- [x] 验收：5 个主题页 + 旧站 10 页 × 桌面 1440×900 / 手机 390×844，console error 0、无横向溢出、无 404 链接、主题切换互通、预判模块数值与 `/api/etf` 一致
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`README.md`、`AGENTS.md` 更新说明
- [x] 提交并 push main
