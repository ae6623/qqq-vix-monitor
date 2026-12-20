# 任务清单：研究区图表可读性与未来一周预测区精简（etf-chart-clarity）

每完成一项立即勾选。

## 阶段一：需求与规范
- [x] 执行 `git pull --rebase`，编写 `docs/REQ-2026-12-20-研究图表可读性与未来一周预测精简.md`
- [x] 编写 `openspec/changes/etf-chart-clarity/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/etf-themed/spec.md` 研究图表与未来一周预测契约（布局顺序、术语白话、点击联动）

## 阶段二：研究区横向条形图（旧页）
- [x] `public/etf.js` 以 `buildHBarChartSvg` 替换 `buildBarChartSvg` 并替换全部 12 个调用
- [x] `public/etf.css` 增加横向条形图样式（主题变量文字色、零轴、条末数值、手机单列）

## 阶段三：未来一周预测区精简与交互
- [x] `public/etf-peers.js` 调整 DOM 顺序：结论卡 → 逐日列表卡 → `<details id="etpWeekMore">` 折叠统计
- [x] 全量替换可见「累 / 累计」文案：交叉图 `至当日/当日` + 白话图例、`较锚点`、`5 日内曾交叉`
- [x] 点击预测交易日行/格：展开折线图 + 聚焦 ETF + 固定该日 Tooltip + 高亮行格 + 滚动入视口
- [x] `public/etf-peers.css` 补充折叠统计、交叉图图例、行/格高亮样式与移动端适配

## 阶段四：验证与收尾
- [x] Playwright 实测 6 路由 × 桌面/手机：0 console error / 0 pageerror / 0 失败请求 / 零横向溢出；研究卡横向条形图与周预测区结构、术语、点击联动断言通过
- [x] 回填 REQ 验收数据、勾选全部任务、更新 README/AGENTS 同日单行摘要，语义化 commit 并 push
