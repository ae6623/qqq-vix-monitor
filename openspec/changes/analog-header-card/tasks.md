# OpenSpec Tasks: `analog-header-card`

- [x] 新增 `docs/REQ-2026-12-27-相似K线头部状态卡重做.md` 与 proposal/tasks
- [x] `kline-analog.js`：日 K 顶部改为 `.ka-hero` 状态卡（标题/方向胶囊/元信息/3 行键值/脚注）并移除旧 verdict/meta 结构
- [x] `kline-analog.js`：控件组移至独立 `.ka-controls` 行（状态卡/警告条之后），左右双栏不再因控件换行错位
- [x] `kline-analog.js`：15m 预测 K 图头部同步 `.ka-hero` 结构
- [x] `kline-analog.css`：新增 `.ka-hero*` / `.ka-kv*` 样式（图 1 风格：左色条、实心胶囊、标签-数值行），清理旧头部样式，全部语义 token
- [x] 规范沉淀（components / visual-design）与 README/AGENTS/CHANGELOG 更新
- [x] 离线单测 + lint-arch + 桌面/移动端/五主题页浏览器实测截图与数字回填 REQ
- [x] 语义化 commit、push 与线上热更新部署验证
