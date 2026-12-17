# Tasks：页脚底部增加风险观察与九紫离火娱乐声明

- [x] 写 REQ 与 openspec proposal/tasks
- [x] `public/site-config.js` 新增 `FOOTER_NOTICE` 并导出
- [x] `public/site-footer.js` 在 `.site-foot-inner` 末尾渲染 `#footerNotice`（`role="note"`）
- [x] `public/site-footer.css` 纳入灰色纯文本规则，10.5px / max-width 960px
- [x] `scripts/verify-ui.js` 增加文案完整性与最下方位置断言
- [x] 更新 `openspec/specs/components/spec.md` 与 `testing/spec.md`（页脚五行 + `#footerNotice`）
- [x] 更新 README / AGENTS 顶部更新说明行
- [x] `node scripts/verify-ui.js` 32/32 通过
- [x] 语义化 commit 并 push
