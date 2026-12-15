# 网页触发服务自重启 tasks

- [x] `server.js` 新增 `POST /api/restart`（冷却、spawn 子进程、关闭旧 server 退出）
- [x] `server.js` 监听 `EADDRINUSE` 重试，`/api/health` 返回 `pid`
- [x] `public/nav.js` 保存需重启配置自动重启 + 轮询 `pid` + 刷新页面；新增「重启服务」按钮
- [x] `public/components.css` 重启按钮样式
- [x] 本地验收：接口重启、面板保存触发重启、页面数据恢复、桌面/移动无溢出
