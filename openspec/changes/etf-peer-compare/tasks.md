# 任务清单：etf-peer-compare

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 新增 `lib/etf-peers.js`：名单发现（东财 suggest + 12h 缓存 + 种子兜底）、东财 ulist 主源 + 腾讯 qt.gtimg.cn 兜底、指标口径、汇总、stale 降级
- [x] `lib/etf.js` 在 `collect()` 中并行采集 `nasdaqEtfs` 并随快照返回；`server.js` 响应缓存键纳入 `nasdaqEtfs.stale`
- [x] 登记 `openspec/specs/data-and-cache/spec.md` 新增数据源 TTL（名单 12h、行情随 ETF 15m）
- [x] 新增 `public/etf-peers.css` + `public/etf-peers.js`：汇总卡 + 全市场对比表 + 排序 + 五风格/旧页浅色主题适配 + 60s 轮询/刷新
- [x] 旧页 `public/etf.html` 插入 `#etfPeersModule` 并接入共享 CSS/JS，`public/etf.js` 复用 `/api/etf` 响应刷新
- [x] 5 个主题页接入 `etf-peers.css/js`（自动挂载到预判模块下方），`theme-chrome.js` 增加「全市场对比」锚点与公共刷新联动
- [x] 重启服务并冒烟 `/api/etf`（含 `nasdaqEtfs` 14 只与东财/腾讯双源字段核对）
- [x] 验收：旧页 + V1–V5 × 桌面 1440×900 / 手机 390×844，console error 0、失败请求 0、无横向溢出、数值与 API 一致、排序交互可用、浅色主题对比度通过
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`README.md`、`AGENTS.md` 更新说明与 REQ 验收结果
- [x] 提交并 push main
