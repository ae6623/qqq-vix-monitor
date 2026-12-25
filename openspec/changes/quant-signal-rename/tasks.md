# Tasks：量化买卖点文案更名

## 阶段一：文档与规范
- [x] 编写 `docs/REQ-2026-12-25-量化买卖点文案更名.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`

## 阶段二：实现
- [x] 替换 `public/` 下用户可见与脚本中的「禅动」为「量化」（`index.html`、`chandong-signal.js`、`app.js`、`site-config.js`、`nav.js` 及样式注释）
- [x] 替换 `lib/` 与 `scripts/` 中的「禅动」为「量化」（含对外错误信息与注释），内部标识保持不变

## 阶段三：规范与验收
- [x] 更新 `openspec/specs/{components,data-and-cache,ui-layout,testing}/spec.md` 中「禅动」为「量化」
- [x] 离线单测 `node scripts/test-chandong-engine.js` 保持通过
- [x] 浏览器实测 1440×900 / 390×844：页面可见文本不含「禅动」、包含「量化」，0 console error / 0 pageerror / 0 失败请求 / 无横向溢出
- [x] 回填 REQ 第四节实测数据

## 阶段四：收尾与提交
- [x] 更新 `docs/CHANGELOG.md`、`README.md`、`AGENTS.md` 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 到 main
