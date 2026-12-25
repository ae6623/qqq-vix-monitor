# Tasks：量化买卖点首屏缓存与秒开

## 一、文档与方案
- [x] 编写 `docs/REQ-2026-12-25-量化买卖点首屏缓存.md`
- [x] 编写 `openspec/changes/chandong-instant-cache/{proposal,tasks}.md`
- [x] 阅读相关 specs 并确认共享组件/规范改动点

## 二、后端缓存返回策略
- [x] `lib/chandong-breadth.js` 支持 `allowStale`：有旧缓存立即返回并后台刷新
- [x] `server/routes/vol-m5-api.js` 普通 `/api/chandong` 传 `allowStale`，强制刷新仍等待
- [x] `lib/chandong.js` 非强制请求在 `inflight` 刷新期间先返回已有快照

## 三、前端本地快照
- [x] `public/app.js` 新增 localStorage 快照读写与失败回退
- [x] `loadChandong` 先渲染本地同标的快照再拉网络

## 四、验证与收尾
- [x] `node --check` 相关 JS
- [x] 重启服务，`curl` 验证 `/api/health`、普通/强制 `/api/chandong` 耗时与字段
- [x] 浏览器验证：首次加载、刷新、延迟接口模拟下秒开且 0 error / 无溢出
- [x] 勾选 tasks、proposal 状态改已实现、REQ 补验收数字
- [x] 沉淀 specs、更新 CHANGELOG/README/AGENTS
- [x] 语义化 commit + push main
