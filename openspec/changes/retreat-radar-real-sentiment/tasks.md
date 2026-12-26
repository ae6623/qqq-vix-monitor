# Tasks: 撤退雷达第 5 维接入中国境内直连真实情绪源与全维度诚实缺数标注

## 阶段一：真实情绪数据源采集与缓存
- [x] 扩展 `lib/fear-greed.js`，顺手保存同份 CNN JSON 内的 `putCall`（`put_call_options`）与 `safeHaven`（`safe_haven_demand`）子项，零新增网络请求
- [x] 新增 `lib/retail-sentiment.js`：主源中国境内直连东方财富股吧 `usQQQ` / `usTQQQ` 实盘发帖流，计算近 14 日活跃度与狂热/恐慌词频比，可选降级 ApeWisdom，30 分钟 SQLite KV 缓存（`retail-sentiment-v1`）
- [x] 在 `openspec/specs/data-and-cache/spec.md` 登记 `retail-sentiment-v1` 的 TTL 与失败降级口径

## 阶段二：撤退雷达引擎与前端诚实缺数/未配置改造
- [x] 更新 `lib/strategies/retreat-radar.js`：第 5 维替换为「东财股吧纳指散户狂热反指」「CBOE 期权 Put/Call 极端贪婪」「CNN 恐慌贪婪总指数」；全 16 项统一缺数标 `missing`；两融维保默认 `unconfigured`
- [x] 更新 `server/routes/vol-m5-api.js`：`GET /api/retreat-radar` 按需预热/刷新 `retailSentiment` 与带 `putCall` 的 `fear-greed`
- [x] 更新 `public/retreat-radar.js` 与 `public/retreat-radar.css`：新增 `◌ 数据欠缺` / `◌ 未配置` 灰色徽章、顶部图例更新、参数面板精简为「⚙ 个人账户参数」（维保比例 + 当前杠杆 + 清除配置），保持零硬编码 Hex、零 `!important`、零重复 `esc()`

## 阶段三：测试、门禁、实拍复核与发布
- [x] 更新 `scripts/test-retreat-radar.js` 覆盖东财股吧解析、缺数 `missing` 口径、未配置 `unconfigured` 口径与 CNN `putCall` 计分
- [x] 运行 `node scripts/lint-arch.js` 与全量离线单测通过
- [x] 实测 `/api/retreat-radar` 与 Playwright 浏览器 `/m5` 双视口（1440×900 & 390×844）并实拍截图复核
- [x] 更新 REQ、OpenSpec、specs、README/AGENTS，语义化提交并推送 `origin/main`
