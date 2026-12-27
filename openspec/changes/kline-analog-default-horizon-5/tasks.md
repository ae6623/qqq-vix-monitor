# tasks：所有相似 K 线模块默认选中未来 5 日

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-相似K线默认未来5日.md`
- [x] 编写 `openspec/changes/kline-analog-default-horizon-5/{proposal,tasks}.md`
- [x] 查共享组件与规范，确认仅需修改 `public/kline-analog.js` 与长东挂载调用

## 实现
- [x] `public/kline-analog.js` 统一 `DEFAULT_HORIZON = 5` 并用于 `mount`（覆盖 M5、ETF、双栏、五主题页）
- [x] `public/chandong-signal.js` 移除 `prev.horizon || 15` 回退，未持久化时走共享默认 5
- [x] 后端同类默认对齐 5 日：策略配置 `defaultHorizon`、服务层默认参数、接口参数回退、策略适配器默认、Walk-Forward 校准与定时调度
- [x] 补充静态/运行时回归断言

## 测试与验收
- [x] `node --check` 全部改动文件、`node scripts/lint-arch.js`、相关离线单测通过（`test-component-library` 11/11、`test-kline-analog` 15/15）
- [x] 本地 Playwright 验证 `/m5`、`/etf` 与五主题页相似 K 线默认 `data-horizon="5"` 选中且状态卡显示“未来5日”（9 组 16 个 `.ka-root`，0 报错/无溢出）
- [x] 接口省略 `horizon` 返回 5 日，本地校准生成 `QQQ:30:5`
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新组件规范中的相似 K 线默认周期契约
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main
