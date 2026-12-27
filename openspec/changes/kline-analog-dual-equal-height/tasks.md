# tasks：相似 K 线双栏模块高度自适应等高

## 文档与基线
- [x] `git pull --rebase` 同步基线，确认无冲突
- [x] 编写 `docs/REQ-2026-12-27-相似K线双栏等高.md`
- [x] 编写 `openspec/changes/kline-analog-dual-equal-height/{proposal,tasks}.md`

## 实现
- [x] 定位左右模块高度不一致根因
- [x] `public/kline-analog.js` / `.css` 实现双栏自适应等高

## 测试与验收
- [x] 桌面 1440×900 与手机 390×844 实测左右模块等高、无溢出、0 报错
- [x] 旧页与五主题页相关模块回归
- [x] `node scripts/lint-arch.js` 与相关离线测试通过
- [x] 将实测数据写入 REQ，勾选全部 tasks，proposal/REQ 状态改为已实现

## 文档与发布
- [x] 更新 `README.md` / `AGENTS.md` 2026-12-27 精简行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push main
