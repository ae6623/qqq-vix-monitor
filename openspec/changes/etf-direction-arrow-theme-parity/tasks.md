# Tasks: 预判方向箭头化 + 五主题页补齐共享模块

## 阶段 1：文档与规范

- [x] 编写 `docs/REQ-2026-12-22-预判方向箭头与主题模块补齐.md`
- [x] 编写 `openspec/changes/etf-direction-arrow-theme-parity/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/components/spec.md`（方向箭头规则、etf-review 共享组件、主题页加载清单）
- [x] 更新 `openspec/specs/etf-themed/spec.md` 与 `openspec/specs/ui-layout/spec.md`（主题页 ①-3 / ①-4 补齐与方向列箭头）

## 阶段 2：共享预判方向箭头

- [x] `public/site-forecast.js` 方向列改为红涨绿跌箭头派生与渲染，去除文字/中性胶囊
- [x] `public/site-forecast.css` 替换 `.sfc-tier` 为 `.sfc-dir-arrow` 样式并适配桌面/手机

## 阶段 3：复盘共享组件与主题页补齐

- [x] 新增 `public/etf-review.js` + `public/etf-review.css`（从 `modules/etf/etf-forecast.js` 与 `etf.css` 抽取，token 化）
- [x] `public/modules/etf/etf-forecast.js` 改为调用 `SiteForecast` / `EtfReview` / `EtfDiff`
- [x] `public/etf-diff.js` 支持 `opts.idx` 与主题页 `etf-api-data` 自动渲染
- [x] `public/etf-review.js` 支持主题页 `etf-api-data` 自动渲染
- [x] `public/site-forecast.js` 主题页创建差异/复盘宿主并导出前缀
- [x] 五主题页 HTML 与 `server/html-shell.js` 更新 CSS/JS 引用

## 阶段 4：验证与收尾

- [x] `node --check` 检查改动脚本
- [x] 重启服务，`/api/health` 200
- [x] 真实浏览器验证 `/etf`（default）与五个主题页桌面 1440×900 + 手机 390×844：方向列仅红/绿箭头无文字、差异/复盘存在且可展开、0 console error / pageerror / 失败请求、无横向溢出
- [x] 更新 REQ 验收结果、proposal 状态、`docs/README.md`、`README.md` 与 `AGENTS.md` 当日摘要
- [x] 提交并推送
