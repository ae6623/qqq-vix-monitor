# tasks：Release 1.3.0

## 版本与文档
- [x] `package.json`、`public/site-config.js` 版本更新为 `1.3.0` / `v1.3.0`
- [x] README Release 徽标与 `docs/README.md` 发布记录更新
- [x] 新增 `docs/RELEASE-1.3.0.md`、`docs/REQ-2026-12-29-Release1.3.0.md`
- [x] 新增 `openspec/changes/release-1.3.0/{proposal,tasks}.md`
- [x] 更新 README / AGENTS 2026-12-29 行与 `docs/CHANGELOG.md`

## 打包与发布
- [x] 验证版本字符串与架构门禁
- [x] 提交并 push `main`
- [x] 创建并推送 `v1.3.0` 附注 tag
- [x] `git archive` 生成 tar.gz / zip 与 `SHASUMS256.txt`
- [x] 解压冒烟 `/api/health` 200
- [x] `gh release create v1.3.0` 并上传资产
- [x] 回填 REQ 验收数据（资产大小、SHA-256、Release 链接）并再次 push
