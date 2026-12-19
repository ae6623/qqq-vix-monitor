# 任务清单

- [x] `public/etf.html` 移除预判大模块内静态分标的区间预判块（`#etfFcGrid` 占位），更新注释
- [x] `public/etf.js` `renderForecast` 将分标的子卡注入每日复盘 `<details>` 展开区 `.etf-rv-body`（含无复盘数据兜底分支）
- [x] `public/etf.css` 新增 `.etf-rv-subcards` 展开区内分隔样式
- [x] 浏览器实测 `/etf?theme=default` 桌面 1440×900 与手机 390×844：折叠态子卡不可见、展开后 3+3 卡片正常、0 error、无横向溢出
- [x] 更新 `openspec/specs/ui-layout/spec.md` 预判大模块分区顺序与每日复盘折叠内容描述
- [x] 更新 `README.md` 与 `AGENTS.md` 更新说明 2026-12-19 行（同日一行）
