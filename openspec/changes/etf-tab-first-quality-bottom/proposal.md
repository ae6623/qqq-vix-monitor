# ETF Tab 置首与数据质量提示移至页底

- 状态：已实现
- change-id：`etf-tab-first-quality-bottom`
- 需求文档：`docs/REQ-2026-12-16-ETF-Tab置首与数据质量提示移底.md`
- 涉及文件：`public/nav.js`、`public/etf.html`、`public/etf.js`、`openspec/specs/ui-layout/spec.md`

## 为什么做

用户希望顶部导航的 ETF Tab 放在首位，并把 ETF 页内的数据质量提示从顶部挪到页面最下方，避免长质量提示占据首屏、遮挡置顶的预判与每日复盘模块。

## 设计决策

- 直接在 `public/nav.js` 的 `TABS` 配置源调整顺序，把 `/etf` 项移到 `/leading` 之前；全站 11 页导航共用该配置，改一处全站生效。
- `public/etf.html` 把 `#etfQualityBanner` 移到 `<main>` 末尾（最后一个内容 section 之后），并在 `public/etf.js` 初始化时将其追加到 `main` 末端，确保位于 `nav.js` 注入的 `#globalGlossary` 之下，成为页面最后一块；保持 `#errBanner` 在顶部用于请求级错误提示，JS 仍按 id 控制显示/隐藏，不改渲染逻辑。
- 在 `openspec/specs/ui-layout/spec.md` 更新导航顺序与 ETF 页面质量提示位置约定。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 只在 `etf.html` 单独重排导航 | 导航由 `nav.js` 统一渲染，各页写法不同会造成页面间顺序不一致 |
| 用 CSS `order` 隐藏/搬移 Tab | 会保留错误 DOM 与键盘/读屏顺序，且移动端自动居中逻辑依赖 DOM 顺序 |
| 直接删除质量提示 | 提示包含 IOPV 缺失等关键口径说明，不能删除，只能移到页底 |
| 把质量提示也移出 `<main>` 放到页脚下方 | 页脚由 `nav.js` 统一注入，业务提示不应侵入公共页脚区域 |

## 风险

- 导航首个 Tab 变更后，`nav.js` 中 `TABS.find(isActiveTab) || TABS[0]` 的未知路由兜底会落到 ETF 标题；所有已注册页面均能命中自身 Tab，无实际影响。
- 质量提示移到页底后，首屏不再直接看到数据质量警示；卡片内质量小字与页底警示仍保留，信息未丢失。

## 回滚

在 `public/nav.js` 把 ETF 项移回 `leading` 之后；在 `public/etf.html` 把 `#etfQualityBanner` 移回 `<main>` 顶部；还原 `openspec/specs/ui-layout/spec.md` 两处约定即可。
