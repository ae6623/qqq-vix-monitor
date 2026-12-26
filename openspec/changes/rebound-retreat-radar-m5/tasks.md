# Tasks: 策略与风控 Tab 模块 2 复刻「本次反弹撤退雷达（REBOUND RETREAT RADAR）」

## 阶段一：后端 5 维加权撤退雷达引擎与 API
- [x] 新增 `lib/strategies/retreat-radar.js`：实时读取 SQLite 本地快照计算 5 维 16 项加权撤退风险分、四档行动阶梯、三条硬红线与基于本地日线的历史反弹实测回测
- [x] 在 `server/routes/vol-m5-api.js` 暴露 `GET /api/retreat-radar`

## 阶段二：共享前端组件与 /m5 模块 2 接入
- [x] 新增 `public/retreat-radar.js` 与 `public/retreat-radar.css`（`window.SiteRetreatRadar`，放射状 5 维布局 + 中央 SVG 多段环形仪表盘 + 底部三联卡 + 本地可调账户/社群参数面板，纯语义 Token，零硬编码 Hex、零 `!important`、零重复 `esc()`）
- [x] 更新 `public/index.html`（`#pulse` 后插入 `#m5RetreatRadar` 作为模块 ②）、`server/html-shell.js`、`public/app.js` 与 `public/site-config.js`（`RAILS['/m5']` + `ANALYTICS_MODULES`）
- [x] 同步登记 `lib/component-library.js`（第 35 组件）、`openspec/specs/components/spec.md` 与 `scripts/test-component-library.js`

## 阶段三：测试、门禁、实拍复核与发布
- [x] 新增离线单测 `scripts/test-retreat-radar.js` 覆盖 5 维加权打分、四档阶梯、三条硬红线、回测统计与零债务约束
- [x] 运行 `node scripts/lint-arch.js` 与全量离线单测 `scripts/test-*.js` 全部通过
- [x] 启动本地服务实测 `/api/retreat-radar` 与 `/m5` 双视口（1440×900 & 390×844）并实拍截图复核排版与视觉还原度（0 console error、0px 横向溢出）
- [x] 回填 REQ 验收数据、勾选 OpenSpec、同步 README/AGENTS，语义化提交并推送 `origin/main`
