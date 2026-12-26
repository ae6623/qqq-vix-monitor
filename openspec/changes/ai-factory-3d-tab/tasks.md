# Tasks: 新增尾 Tab「AI 工厂大脑」（Three.js 3D 工厂链路 + 数据底仓工作流 + 决策流转时间线）

## 阶段一：工厂实时数据聚合层与接口
- [x] 新增 `lib/factory-state.js`：纯本地组装 8 大工位（上游源 / L1-L2 底仓 / 26 策略车间 / 纳指三 ETF 专线 / WorldState 压缩 / 0-Token 哨兵 / AI 大脑自愈决策 / 简报与企微触达）输入/输出 JSON、结构化产物与合并流转时间线
- [x] 在 `server/routes/ai-api.js` 暴露 `GET /api/ai/factory`

## 阶段二：Three.js 3D 工厂引擎 + 零依赖 3D 兜底与页面实现
- [x] 新增 `public/factory-3d.js`：Three.js WebGL 3D 工厂场景（8 座立体工位、发光管道、脉冲数据包、旋转 AI 大脑核心、拖动旋转/缩放/Raycasting 点击/相机聚焦/全链路自动演示）+ 零依赖 3D 透视 Canvas 无缝兜底
- [x] 新增 `public/factory.html`、`public/factory.css`、`public/factory.js`：3D 工厂画布、横向 8 节点工作流条（含上/下一节点与一键演示）、节点输入/输出 JSON 与结构化产物检查器、底部实时流转时间线（纯语义 Token，零硬编码 Hex、零 `!important`、零重复 `esc()`）

## 阶段三：全站导航尾 Tab、统一壳层与文档接入
- [x] `public/site-config.js`：`TABS` 末尾追加「工厂大脑」（`/factory`），同步登记 `RAILS['/factory']` 与 `ANALYTICS_MODULES`
- [x] `server/html-shell.js` 与 `server/routes/pages.js`：注册 `factory.html` 与 `/factory` 路由

## 阶段四：测试、门禁、浏览器实测与发布
- [x] 扩展 `scripts/test-ai-autopilot.js` 覆盖 `buildFactoryState()`、`GET /api/ai/factory`、`/factory` 壳层与尾 Tab 接入
- [x] 运行 `node scripts/lint-arch.js` 与全量 14 套离线单测 `scripts/test-*.js` 全部通过
- [x] 启动本地服务实测 `/api/ai/factory` 与 `/factory` 双视口（1440×900 & 390×844）交互（3D 渲染、点击节点、上下切换、演示动画、0 console error、0px 横向溢出）
- [x] 更新 `README.md`、`AGENTS.md`、REQ 验收数据与 OpenSpec 勾选，语义化提交并推送 `origin/main`
