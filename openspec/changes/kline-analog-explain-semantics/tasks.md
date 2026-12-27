# tasks：相似 K 线解释语义着色、判定价格高亮与压力/支撑线改色

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-相似K线解释语义着色与点位线色.md`
- [x] 编写 `openspec/changes/kline-analog-explain-semantics/{proposal,tasks}.md`
- [x] 查共享组件与规范，确认修改收敛在 `public/kline-analog.js` + `public/kline-analog.css`

## 实现
- [x] 解释文案富媒体化 `explainTextHtml`：多红/空绿、向上红+`⬆️`、向下绿+`⬇️`、价格 `.ka-txt-price` 高亮
- [x] 候选形态芯片 / 顶部状态 / 形态标题按方向或 bias 着色并追加方向箭头
- [x] 日 K `styleOf()` 与 15m 关键水平线：压力 `--c-down` 绿线、支撑 `--c-up` 红线
- [x] 新增 CSS 语义类（只用现有 token，无硬编码 Hex / `!important`）
- [x] 补充静态回归断言与运行时断言

## 测试与验收
- [x] `node --check`、`node scripts/lint-arch.js`、`test-component-library`、`test-kline-analog` 全部通过
- [x] 本地 Playwright 验证桌面 1440×900 与手机 390×844（`/m5`、`/etf`、五主题页）颜色/箭头/价格高亮/线色，0 报错/无溢出
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `openspec/specs/components/spec.md` 第 38 号组件规范
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main
