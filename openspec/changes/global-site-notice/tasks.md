# Tasks：global-site-notice

## 阶段 0：文档与设计

- [x] 编写 `docs/REQ-2026-12-26-全局信息提示弹框与设置配置.md`
- [x] 建立 `openspec/changes/global-site-notice/{proposal,tasks}.md`
- [x] 确认配置读写、设置面板、共享壳层与组件库接入点

## 阶段 1：配置与接口

- [x] `lib/config.js` 新增 `全局信息提示` 分组配置项、多行 `.env` 转义、网址校验与 `getSiteNotice()`
- [x] `server/routes/ops-api.js` 新增 `GET /api/site-notice` 只读接口
- [x] `.env.example` 补充信息提示配置示例

## 阶段 2：共享组件与设置面板

- [x] 新增 `public/site-notice.{js,css}` 全屏提示弹框共享组件
- [x] `public/site-settings.js` + `site-settings.css` 支持多行配置项
- [x] `server/html-shell.js` 将新组件样式/脚本加入旧页与主题页清单
- [x] `lib/component-library.js`、组件规范与相关文档登记 `SiteNotice` 并更新组件计数

## 阶段 3：测试与验收

- [x] 新增 `scripts/test-site-notice.js` 离线单测并更新 `scripts/test-component-library.js`
- [x] 运行 `node scripts/lint-arch.js` 与相关离线单测
- [x] 起服务接口冒烟：配置保存、`/api/site-notice`、清空后关闭提示
- [x] 本机 Chrome 实测旧页/主题页/`/api` 桌面 1440×900 与手机 390×844：弹出、关闭、网址当前页跳转、0 error、无横向溢出
- [x] 补全 REQ 验收结果、勾选 tasks、更新 proposal 状态与 specs
- [x] 更新 README/AGENTS 更新说明并语义化 commit + push
