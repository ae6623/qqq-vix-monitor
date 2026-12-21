# 任务：纳指 ETF 每日复盘下方新增中期选举走势对比图

## 文档

- [x] 编写 `docs/REQ-2026-12-21-中期选举走势对比图.md`
- [x] 编写 `openspec/changes/etf-midterm-election-chart/{proposal,tasks}.md`

## 数据层

- [x] 新增 `lib/etf-midterm.js`：新浪美股日 K（`QQQ` / `.INX`）主源 + 东财 `push2his` 兜底、选举日窗口、归一化、回撤/修复计算、12h 缓存 + kv、失败 stale
- [x] `server.js` 新增 `GET /api/etf-midterm`（支持 `?refresh=1`），注册启动预热与 12h 定时刷新
- [x] `openspec/specs/data-and-cache/spec.md` 登记 TTL

## 前端

- [x] 新增 `public/etf-midterm.js` + `.css`：多选、完整/同期切换、SVG 折线、标注、悬停、响应式、主题 token
- [x] 旧页 `etf.html` 插入 `#etfMidtermBox`、引入样式/脚本、下游节点编号顺延 ⑥→⑦ … ⑮→⑯
- [x] `etf.js` 刷新按钮同步刷新中期选举数据；节点展开重绘
- [x] 五主题页引入共享组件并在 `#etfForecastModule` 外层节点之后挂载（`.etp-chart-scope` 复用主题 token）

## 规范与文档

- [x] 更新 `openspec/specs/components/spec.md`、`ui-layout/spec.md`、`etf-themed/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-21 同一行

## 验收

- [x] `node --check` 新增/修改脚本
- [x] `/api/health`、`/api/etf-midterm` 冒烟，数值与截图一致
- [x] 旧页桌面 1440×900 + 手机 390×844：默认 QQQ、多选、完整/同期、悬停、折叠、0 error/溢出
- [x] 五主题页抽查 + reduced-motion
- [x] 补全 REQ 验收数据、勾选 tasks、提交并 push
