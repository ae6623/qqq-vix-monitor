# Tasks：纳指 ETF V2 实时预判历史补齐收盘尾段

## 阶段一：文档与规范
- [x] 编写 `docs/REQ-2026-12-25-纳指ETF-V2实时预判历史补齐收盘尾段.md`
- [x] 编写本 change 的 `proposal.md` 与 `tasks.md`
- [x] 阅读并更新相关规范（`components` / `data-and-cache` / `ui-layout` / `etf-themed`）

## 阶段二：实现
- [x] `lib/etf.js` 抽取 `pickPreCloseHistoryLive` 共享兜底 helper，V1/V2 15:00 分支统一调用
- [x] `lib/etf.js` 对齐 V2 采集顺序（直接采集 / 15:00 槽先写入，`legacy-slot` 补全后置）
- [x] `public/site-forecast.js` 抽取共享实际收盘价解析并在 `renderPanel` / `render` 传入 `peerFc`

## 阶段三：测试与验收
- [x] 离线单测保持通过（`node scripts/test-etf-v2-factors.js`）
- [x] 接口冒烟：`/api/health`、`/api/cache/stats`、`/api/etf`
- [x] 浏览器实测 1440×900 / 390×844：真实页面 + 全 11 槽夹具 + V2 无 close 锚点合成场景，验证 V2 15:00 与「收盘」尾段、0 console error / 0 pageerror / 0 失败请求 / 无横向溢出
- [x] 抽查旧页与五主题页 V2 历史均含「收盘」槽与共享组件无回归
- [x] 回填 REQ 第四节实测数据

## 阶段四：收尾与提交
- [x] 更新 specs 长期约束、`docs/CHANGELOG.md`、`docs/README.md`、README/AGENTS 更新说明行
- [x] proposal 状态改为「已实现」，tasks 全部勾选
- [x] 语义化 commit 并 push 到 main
