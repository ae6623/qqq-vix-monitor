# Tasks: 美联储降息/加息监控 Tab（`fed-rate-monitor`）

- [x] 新建 `lib/fed.js`：采集政策利率、ZQ=F 期货、短端曲线、通胀预期/CPI/核心CPI/核心PCE/PPI、非农/时薪/失业率/初请与 QQQ，输出四维判定与历史序列
- [x] 在 `server.js` 注册 `/api/fed`、`/fed` 与启动 9 秒预热 / 30 分钟刷新
- [x] 新建 `public/fed.html`、`public/fed.js`、`public/fed.css`
- [x] 更新全部 7 个 HTML 页面的顶部导航为 7-Tab 顺序
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 重启本地 `node server.js`，验证 `/commodities` 与 `/fed` 双端可用、零 console error、图表可滑动、无横向溢出
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
