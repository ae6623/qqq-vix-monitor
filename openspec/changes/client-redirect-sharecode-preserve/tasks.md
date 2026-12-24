# Tasks: client-redirect-sharecode-preserve

## 1. 文档
- [x] 创建 `docs/REQ-2026-12-24-根路径跳转保留sharecode.md`
- [x] 创建 `openspec/changes/client-redirect-sharecode-preserve/{proposal,tasks}.md`

## 2. 实现
- [x] `server/routes/pages.js` 新增 `sendClientRedirect` 跳转壳页 helper
- [x] 根路径 `/` 改为客户端跳转 `/etf` 并保留 query/hash
- [x] 旧路由 `/cta`、`/institutional`、`/fed`、`/buybacks` 全部改为同一客户端跳转，修复 query/hash 顺序

## 3. 测试与验收
- [x] 本地 `curl` 与 Playwright 验证 `/`、4 个旧路由的跳转目标与 `sharecode`/`token`/hash 保留
- [x] 桌面 1440×900 / 手机 390×844 冒烟：0 console error / pageerror / 站内失败请求，无横向溢出
- [x] 实测数字回填 REQ
- [x] 本地验证所有路由不再返回 302，统一返回 200 客户端跳转壳页

## 4. 规范与收尾
- [x] 更新 `openspec/specs/ui-layout/spec.md`、`components/spec.md`、`testing/spec.md`
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-24 单行、`docs/CHANGELOG.md`、`docs/README.md` 索引
- [x] 勾选本 tasks，proposal 状态改「已实现」
- [x] `git status` 无运行时产物；语义化 commit 并 push
