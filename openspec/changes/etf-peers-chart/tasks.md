# tasks：etf-peers-chart

## 阶段一：服务端历史序列

- [x] `lib/etf-peers.js` 周期缓存记录扩展为 `{week,month,year,histAt,d,c,amt,tr,sh}`
- [x] 历史序列 TTL 12h，旧格式缓存自动补拉
- [x] 输出 `nasdaqEtfs.hist`（并集日期 + 按代码对齐、缺失 null）
- [x] `openspec/specs/data-and-cache/spec.md` 登记 TTL 与口径

## 阶段二：前端折线图

- [x] `public/etf-peers.js` 顶部图表卡：指标 Tab（累计涨幅/成交额/换手率/份额）
- [x] 手写 SVG 多序列折线 + 图例显隐 + 悬停高亮 + 逐日 tooltip（rAF + rect 缓存）
- [x] `public/etf-peers.css` 图表样式，五套主题与旧页浅色适配、移动端适配
- [x] 无历史数据时优雅降级（提示语，不影响表格）

## 阶段三：验收与收尾

- [x] 本地重启服务，`/api/etf` 校验 `nasdaqEtfs.hist` 结构与非空
- [x] 桌面 1440×900 + 手机 390×844：五主题页与旧页图表渲染、切换指标、图例显隐、悬停 tooltip
- [x] 横向溢出 0、无 console error、无内部请求失败
- [x] 需求文档补验收数据、proposal 状态改「已实现」
- [x] README / AGENTS 更新说明补一行
