# Proposal：页脚底部增加风险观察与九紫离火娱乐声明

- change-id：`footer-disclaimer-notice`
- 日期：2026-12-18
- 状态：已实现

## 背景

共享页脚 `SiteFooter` 全站统一四行（版本号、访问统计、最受欢迎模块、最受欢迎主题）。用户要求在页脚最下方追加一句完整声明：

「⚠️本站仅作为个人风险观察专用，所有指标与信号仅供参考与记录，不构成任何投资建议。九紫离火模块为命理研究与娱乐模块，同样不构成投资建议」

## 设计决策

1. 文案走单一来源 `SITE_CONFIG.FOOTER_NOTICE`，不写死在 HTML/JS 多处。
2. 由共享 `SiteFooter.mount()` 在 `.site-foot-inner` 末尾渲染 `<span class="foot-notice" id="footerNotice" role="note">`，全站 16 页自动生效，无需改页面。
3. 样式沿用页脚灰色纯文本体系（无背景/边框、自动换行），字号 10.5px、`max-width: 960px`，旧页 `var(--muted)`、主题页 `var(--tc-muted)`。
4. `verify-ui.js` 增加文案完整性断言与「位于最下方」断言；同步 components / testing 规范。

## 放弃的方案

| 方案 | 放弃理由 |
|---|---|
| 加到 `FOOTER_DISCLAIMER` 括号里 | 原文已有「不构成任何投资建议，投资要谨慎再谨慎！」，拼接后页面顶部版本号一行过长且在括号内嵌套句号，层级不清；用户明确要求「写到最下方」。 |
| 在每个 HTML 里硬编码一段 `<footer>` 文案 | 违反共享页脚单一来源约定，16 页重复且后续改文案要改 16 处。 |

## 风险与回滚

- 仅新增一行共享页脚文本与配置，不影响埋点/接口；移动端 `overflow-wrap:anywhere` 自动换行，需回归无横向溢出。
- 回滚：删除 `FOOTER_NOTICE`、`#footerNotice` 节点与样式及相关断言。

## 验收

见 `docs/REQ-2026-12-18-页脚底部风险声明.md`。
