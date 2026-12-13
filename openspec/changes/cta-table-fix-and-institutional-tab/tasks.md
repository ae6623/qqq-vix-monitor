# Tasks: CTA 列表重构 + 机构持仓与金融/AI 动态 Tab（`cta-table-fix-and-institutional-tab`）

## 阶段一：CTA Tab 公共组件重构
- [x] 清理 `public/cta.css` 中的重复判定卡样式与手机端网格卡片覆盖，统一为 `.liq-table` 标准列表
- [x] 重构 `public/cta.js` 行展开图表复用 `UIKit.renderDetailChart()`

## 阶段二：「机构」Tab 服务端与前端
- [x] 新建 `lib/institutional.js`：采集 CFTC 官方 TFF 4 合约持仓、7 个机构风格因子、四维机构判定与 20 条金融/AI RSS 动态，接入 SQLite/内存缓存
- [x] 在 `server.js` 注册 `/api/institutional`、`/institutional` 与启动 10 秒预热 / 30 分钟刷新
- [x] 新建 `public/institutional.html`、`public/institutional.js`、`public/institutional.css`
- [x] 将全部 8 个 HTML 页面导航更新为把「机构」放在第二位

## 阶段三：测试、规范沉淀与提交
- [x] 更新 `openspec/specs/data-and-cache/spec.md` 与 `openspec/specs/ui-layout/spec.md`
- [x] 启动 `node server.js` 冒烟验证 `/api/institutional`
- [x] 真实浏览器双端验收 `/cta` 与 `/institutional`（1440×900 & 390×844），确认 CTA 移动端为标准列表、机构页 20 条动态与 CFTC 持仓正常、零 console error、零横向溢出
- [x] 更新 REQ 与 openspec 状态，语义化提交并 push
