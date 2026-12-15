# 配置分块整体保存 + 自动备份与重启回滚 tasks

- [x] `lib/config.js`：快照/历史目录、`saveConfigBatch` 整组校验与变更检测、`pending/prev/current` 轮换、`applySnapshot` 回滚、`configStatus`
- [x] `.gitignore` 忽略 `data/config-history/`
- [x] `server.js`：`/api/config` 整组保存 + 自动重启、`/api/restart/status`、父子 IPC 握手监督重启、失败回滚与兜底监听
- [x] `public/nav.js`：按组编辑/保存/取消，整组提交，重启轮询含回滚结果提示，历史状态展示
- [x] `public/components.css`：分组块操作按钮、历史状态、回滚提示样式
- [x] 本地验收：分组批量保存只重启一次、非法值 400、正常重启保留 2 份成功快照、占用端口回滚成功、桌面/移动无溢出与零 console error
- [x] 文档与版本：REQ 验收结果、openspec 状态、specs 更新、APP_VERSION 更新
