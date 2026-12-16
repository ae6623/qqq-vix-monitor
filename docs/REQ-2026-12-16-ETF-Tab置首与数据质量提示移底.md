# 需求记录：ETF Tab 置首与数据质量提示移至页底

- 日期：2026-12-16
- 状态：已实现

## 一、用户原始诉求

> 调整etf tab放在首位，etf内的数据质量提示，挪到最下面

## 二、问题根因

- `public/nav.js` 的 `TABS` 顺序以「纳指监控（`/leading`）」为首，「纳指ETF（`/etf`）」排第二，顶部导航首个 Tab 不是 ETF。
- `public/etf.html` 的 `#etfQualityBanner` 位于 `<main>` 最上方（`errBanner` 之后），IOPV 缺失等质量提示展开时占据移动端首屏大量空间，把刚置顶的预判模块往下推。

## 三、解决方案

- `public/nav.js`：将 `TABS` 中的 ETF 项移到数组首位，顶部导航所有页面统一变为「纳指ETF（`/etf`）→ 纳指监控（`/leading`）→ 机构 → 波动率 → M5+ 策略 → 全球流动性 → CTA 动量 → 大宗 → 美联储 → 美债回购 → 九紫离火」。
- `public/etf.html`：将 `#etfQualityBanner` 从 `<main>` 顶部移到 `</main>` 之前（最后一个内容 section 下方），错误横幅 `#errBanner` 仍保留在顶部。
- `public/etf.js`：初始化时把 `#etfQualityBanner` 追加到 `main` 末尾，确保它位于 `nav.js` 注入的页面口径说明（`#globalGlossary`）之下，真正处于页面最底部。
- 同步 `openspec/specs/ui-layout/spec.md` 的导航顺序与 ETF 页质量提示位置约定。

## 四、验收结果

- 语法检查：`node --check public/nav.js`、`node --check public/etf.js` 均通过。
- Playwright（Chrome headless）实测，桌面 1440×900 与手机 390×844 均验证：

| 检查项 | 桌面 /etf | 手机 /etf | /leading（桌面/手机） |
|---|---|---|---|
| 导航前 3 项 | 纳指ETF（active）、纳指监控、机构 | 同左 | 纳指ETF、纳指监控（active）、机构 |
| `main` 最后一个子元素 | `etfQualityBanner` | `etfQualityBanner` | — |
| 质量提示在预判模块之前 | 否 | 否 | — |
| 质量提示在 `#globalGlossary` 之后 | 是 | 是 | — |
| 预判模块顶部（首屏可见） | 215px | 292px | — |
| `scrollWidth === clientWidth` | 1440 === 1440 | 390 === 390 | 无溢出 |
| console error | 0 | 0 | 0 |

- 说明：最后一次验收时当前数据无 IOPV 缺失告警，`#etfQualityBanner` 处于 `hidden`；DOM 位置确认其为 `<main>` 最后一个子元素且位于 `nav.js` 注入的 `#globalGlossary` 之后。此前一次告警可见的验收中测得提示 top 9142px 位于 glossary top 9233px 之前，已通过在 `public/etf.js` 初始化时追加到 `main` 末尾修正。
