# 任务清单：纳指 ETF 预判 V2 跨日基准错位修复与溢价弹性优化（fix-etf-forecast-v2-cme-rollover）

- [x] 取证线上 SQLite 缓存与东财/新浪实时报文，定位 V2 `-1.48%` 跨日重复扣减与溢价弹性退化根因
- [x] 编写需求与优化设计文档 `docs/REQ-2026-12-21-纳指ETF预判V2跨日基准错位修复与溢价弹性优化.md`
- [x] 编写 OpenSpec 提案 `openspec/changes/fix-etf-forecast-v2-cme-rollover/{proposal,tasks}.md`
- [x] 用户确认方案后，更新 `openspec/specs/data-and-cache/spec.md` 登记 `etf-nq00y-usclose-anchor-v1` 与 V2 CME 跨日锚点口径
- [x] 修改 `lib/etf.js`：实现 `NQ00Y` 三层跨日锚点状态机、双因子溢价弹性/OU 回吐公式、盘前 `pre` 快照刷新与 `anchorSchemaVersion: 2` 自愈
- [x] 修改 `public/site-forecast.js`：优化 V2 顶部胶囊与依据栏公式展示，标注休市接棒状态并确保算术闭合
- [x] 编写跨时段单测（覆盖美股盘中 / 05:30 切日前 / 08:30 CME 切日后 / 周一早盘 / 09:30 开盘锁定 / 停牌锁定 6 大场景）并重启服务做浏览器桌面+手机实测
- [x] 回填实测验收数据、同步 `README.md` 与 `AGENTS.md` 更新说明、提交并推送
