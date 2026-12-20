# 任务清单：未来一周预测总结表与折线图涨跌展示（etf-week-outlook）

每完成一项立即勾选。

## 阶段一：需求与规范
- [x] 执行 `git pull --rebase`，编写 `docs/REQ-2026-12-20-未来一周预测总结表与折线图涨跌展示.md`
- [x] 编写 `openspec/changes/etf-week-outlook/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/etf-themed/spec.md` 中未来一周预测契约（概率文案、逐日涨跌、方向结论表）

## 阶段二：服务端与前端同源数据
- [x] 在 `lib/etf-projection.js` 的 `weekForecast` 每个点新增 `chgPct` / `cumChgPct`，`weekEnd` 新增 `cumChgPct`，并覆盖 `insufficient` 与停牌锁定分支
- [x] 在 `public/etf-peers.js` 的 `clientFallbackSeries` 同步输出相同字段；新增 `pointChgPct` / `pointCumChgPct` / 方向判定公共 helper

## 阶段三：前端展示
- [x] 统一概率文案为“上涨概率 XX%”/扇形图“涨概率XX%”，补充“概率非涨跌幅”与红涨绿跌说明
- [x] 折线图 Tooltip 输出逐日价格、预测涨跌/累计涨跌（红绿着色）、区间与上涨概率；图例展示周五涨跌与概率；支持点击/触摸固定 Tooltip
- [x] `#etpWeekTable` 逐日格与汇总行补充同源预测涨跌
- [x] 新增 `#etpWeekOutlook` 预测结论文案 + 今日/明日/未来一周方向表（含核心 3 只方向、上涨概率、中位价、预测涨跌）
- [x] `public/etf-peers.css` 新增方向表/结论/tooltip 涨跌样式与移动端布局，复用主题 token 且满足对比度与零横向溢出

## 阶段四：验证与收尾
- [x] 重启本地服务，校验 `/api/etf` 的 `weekForecast` 包含 `chgPct/cumChgPct/weekEnd.cumChgPct` 且无数值异常
- [x] 更新并运行 Playwright 验收（6 路由 × 桌面/手机 + 单标的降级 + projection 缺失兜底），校验方向表、概率文案、Tooltip 涨跌、触摸固定、0 console error、0 横向溢出
- [x] 对比度审计（11+ 新增选择器，6 路由 ≥ 4.5）
- [x] 回填 REQ 验收数据、勾选全部任务、更新 README/AGENTS 同日单行摘要，语义化 commit 并 push
