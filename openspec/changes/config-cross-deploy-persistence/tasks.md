# 配置跨部署持久化 tasks

- [x] `lib/config.js`：`backupConfig()` 导出非空配置有效值
- [x] `server.js`：`GET /api/config/backup`（no-store）
- [x] `public/nav.js`：localStorage 自动备份、页面加载自动恢复缺失非重启项、导出/导入备份（导入需重启走重启刷新，合并/清空同步备份）
- [x] `public/components.css`：备份按钮、部署说明样式，移动端适配
- [x] 文档：面板说明、README 部署持久化说明
- [x] 本地验收：备份接口、模拟重新部署自动恢复、导出/导入、清空不被误恢复、分组保存/回滚回归、双视口零溢出零 console error
- [x] 文档与版本：REQ 验收结果、openspec 状态、specs 更新、APP_VERSION 更新
