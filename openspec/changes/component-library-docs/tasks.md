# Tasks：共享组件库文档与 /api 组件库页

## 阶段一：文档与数据源
- [x] 编写 REQ 与 openspec change（proposal 含放弃方案）
- [x] 新增 `lib/component-library.js` 单一组件注册表（分类/组件/图片/规范/调用说明/示例/页面锚点）
- [x] 新增 `server/routes/component-api.js` 与 `GET /api/components`，接入 `server.js`

## 阶段二：/api 页面与底部入口
- [x] 新增 `public/api.html`、`public/component-library.{js,css}`
- [x] `server/routes/pages.js` 增加 `/api`、`/api/` 路由；`server/html-shell.js` 注册 `api.html`
- [x] `public/site-config.js` 增加 `AUX_PAGES['/api']`；`public/nav.js` 支持辅助页标题与控件配置
- [x] `public/site-footer.js` 增加“组件库”入口并调整 `.foot-guide-links` 样式
- [x] 截取真实组件区域图片到 `public/component-library/` 并登记到注册表

## 阶段三：测试与验收
- [x] 新增 `scripts/test-component-library.js` 并运行通过
- [x] 回归 `node scripts/test-strategies.js` 与 `node scripts/test-arch-layers.js`（若存在）
- [x] 重启服务，接口冒烟 `/api/health`、`/api/components`、`/api`
- [x] 浏览器实测 `/api` 桌面 1440×900 / 手机 390×844：0 console error / 0 pageerror / 0 失败请求、无横向溢出、搜索/分类筛选、图片加载、返回首页与 `sharecode` 透传
- [x] 浏览器实测旧页与五主题页页脚“组件库”入口、默认暗色与 V1 主题
- [x] 回填 REQ 验收数据

## 阶段四：规范与提交
- [x] 更新 `openspec/specs/{components,development,testing}/spec.md`
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 2026-12-25 说明行
- [x] proposal 状态改为「已实现」、tasks 全勾
- [x] 语义化 commit 并 push `main`
