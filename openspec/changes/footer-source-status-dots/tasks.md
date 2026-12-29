# OpenSpec Tasks: `footer-source-status-dots`

- [x] 新增 `lib/source-probe.js` 实现 5 路核心数据源并发探活与 5 分钟缓存
- [x] 在 `server/routes/ops-api.js` 暴露 `GET /api/sources/status`
- [x] 在共享页脚 `public/site-footer.js` + `public/site-footer.css` 渲染红绿点状态条与重测按钮（仅使用语义 Token，保持 `#footerNotice` 居末）
- [x] 运行 `node scripts/lint-arch.js`、接口与浏览器验收，补齐 REQ 并同步 `README.md`/`AGENTS.md`
- [x] 提交推送并执行 `node scripts/deploy-live.js` 热更新，实测线上 `/api/sources/status` 输出
