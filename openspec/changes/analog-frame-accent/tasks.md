# Tasks: `analog-frame-accent`

## Phase 1：样式与规范
- [x] `public/kline-analog.css` 将 `.ka-dual-grid` 外框描边改为 `box-shadow: 0 0 0 1px var(--c-accent)`，保持不占位与内部 pane 透明
- [x] 同步 `openspec/specs/visual-design/spec.md` 相似 K 线双栏整块外框条款

## Phase 2：验证与归档
- [x] 浏览器实测默认与五主题页外框描边颜色、画布宽度与移动端无溢出
- [x] 运行 `node scripts/lint-arch.js` 与相关离线测试
- [x] 回填 REQ 验收数据，更新 README / AGENTS / CHANGELOG，提交推送
