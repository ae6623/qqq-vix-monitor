# tasks：修复线上版本自愈巡检脚本 legacy 误判

## 实现
- [x] `scripts/watch-live-deploy.js`：legacy 默认跳过，新增 `--heal-legacy`
- [x] `scripts/watch-live-deploy.js`：无 commit 的 `skip_unknown` 分支、成功冷却 10 分钟、探测异常不补推
- [x] 停止本机残留的常驻守护进程

## 文档同步
- [x] 编写 `docs/REQ-2026-12-29-修复线上版本自愈巡检脚本.md`
- [x] 编写 `openspec/changes/fix-watch-live-deploy-legacy/{proposal,tasks}.md`
- [x] 更新 `docs/CHANGELOG.md`

## 验证
- [x] `node --check scripts/watch-live-deploy.js`
- [x] `node scripts/watch-live-deploy.js --dry-run --once` 对 legacy 站点输出跳过
- [x] 线上站点重新部署后五页 200、`ALL_OK=1`
