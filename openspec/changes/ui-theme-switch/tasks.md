# 任务清单：ui-theme-switch

- [x] 写需求文档与 openspec change（proposal 含放弃方案）
- [x] 新增 `public/themes.css`：映射交付包 V1–V5 token 到站点变量，覆盖公共表面色，默认主题不改动
- [x] 11 个 `public/*.html` 追加 `/themes.css` 链接（仅一行，不动其他结构）
- [x] `public/nav.js` 顶栏右上角注入主题切换按钮，循环切换 + localStorage 持久化 + `?theme=` 支持
- [x] 验收：11 页默认主题外观不变、切换各主题后计算样式生效、刷新持久化、桌面 1440×900 + 手机 390×844 无溢出、console 零 error、业务接口不中断
- [x] 更新 `openspec/specs/ui-layout/spec.md`、`README.md`、`AGENTS.md`、`docs/README.md`
- [x] 提交并 push main
