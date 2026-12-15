# 任务清单：release-1.2.0

- [x] 确认仓库公开性、密钥位置与脱敏方案（用户选择脱敏公开 + 本地完整包）
- [x] 版本号同步：`package.json` 1.2.0、`nav.js` APP_VERSION v1.2.0、README 徽标、RELEASE-1.2.0 文档
- [x] 写需求文档 `docs/REQ-2026-12-15-Release1.2.0.md` 与 openspec change
- [x] WAL checkpoint + `PRAGMA integrity_check`，确认主库完整
- [x] 从 tag `v1.2.0` 打包源码 tar.gz / zip
- [x] 打包脱敏完整包 tar.gz / zip（DB + 运行数据 + 脱敏配置 + `.env.example`），扫描真实密钥零命中
- [x] 打包本机完整包（含真实 `.env`/配置历史/DB）到仓库外目录
- [x] 解压冒烟：脱敏完整包 `node server.js` + `/api/health`
- [ ] git tag `v1.2.0`、push main + tag，创建 GitHub Release 并上传资产与 `SHASUMS256.txt`
- [ ] 验证 Release 资产列表并更新文档索引
