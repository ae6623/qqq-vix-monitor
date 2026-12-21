# 任务清单：V2 早盘临停预判修复与全页预测模块实盘对比校准（fix-etf-v2-morning-halt-forecast）

- [x] 盘点 `2026-12-21` 全页 7 大预测模块（① V1、② V2、③ 未来一周、④ V1/V2 差异对照、⑤-2 多标的追赶、5 日杀溢价评估、每日复盘）与 10:30 开盘 / 13:35 盘中实盘对比数据
- [x] 编写 `docs/REQ-2026-12-21-纳指ETF预判V2早盘临停误锁零值修复.md` 与 `openspec/changes/fix-etf-v2-morning-halt-forecast/proposal.md`，并向用户输出文档地址
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 沉淀 `09:30–10:34` 早盘临停待复牌、双擎真实 UTC 对齐与周预测存档保护规则
- [x] 修改 `lib/etf.js`、`public/site-forecast.js`、`public/site-forecast.css`、`public/etf.js`：实现 `pendingResume` 早盘临停正常预判、隔离未开盘 `0%` 伪现价、有效交易时长波动锥、双擎 UTC 时间戳修正、白天 CME 切日保护、依据栏算术闭合与当日 `10:00/11:00` 小时快照无前视自愈
- [x] 修改 `lib/etf-projection.js` 与 `lib/etf-peers.js`：补齐早盘临停期 `weekForecast` 外生引导并防止盘中无引导重算覆盖历史 `baseDate` 周预测存档
- [x] 执行离线单测（8 组套件全过）+ 重启服务 + Playwright 6 路由双视口及 09:57 临停态共 14 项实测全绿
- [x] 回填验收实测数据、同步 `README.md` 与 `AGENTS.md` 顶部单行更新说明、提交并推送到 `main`
