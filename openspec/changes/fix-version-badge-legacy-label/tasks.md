# tasks：修复右上角版本徽标把平台部署误标为“旧版”

## 实现
- [x] `lib/deploy/runtime-info.js`：无 `RELEASE.json` 时读取 `BUILD_INFO.json` 的 commit/builtAt
- [x] `public/site-header.js`：按 commit 显示短提交，移除“旧版”文案与琥珀警示
- [x] 本机部署 Skill `deploy.sh`：prepare 写入 `BUILD_INFO.json`，verify 校验线上 commit

## 文档同步
- [x] `docs/REQ-2026-12-29-右上角版本徽标误报旧版修复.md`
- [x] `openspec/changes/fix-version-badge-legacy-label/{proposal,tasks}.md`
- [x] `docs/CHANGELOG.md`

## 验证
- [x] `node --check public/site-header.js` / `node --check lib/deploy/runtime-info.js`
- [x] 临时 `BUILD_INFO.json` 下 `/api/version` 返回 commit，移除后降级 `null`
- [x] 重新部署后线上 `/api/version` commit 等于 HEAD，徽标显示新提交
