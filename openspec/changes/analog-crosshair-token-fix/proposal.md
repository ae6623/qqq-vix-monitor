# OpenSpec Proposal: `analog-crosshair-token-fix`

- **标题**：修复相似 K 线悬停准星与 SVG 读数不可见（未定义语义 token）
- **日期**：2026-12-27
- **状态**：已实现
- **需求**：`docs/REQ-2026-12-27-相似K线准星token修复.md`

## 为什么做

用户反馈相似 K 线悬停时竖向准星看不到。实测线上即最新 `main`（`452915d`），浏览器计算样式显示 `.ka-cross-x` / `.ka-cross-y` 已显示但 `stroke` 计算为 `none`，因为组件使用 `--c-text-muted` 未在 `tokens.css` 定义且 SVG 属性无回退。同时 `--c-surface-alt` 也未定义，且五主题页缺少 `--c-*` → `--tc-*` 桥接。

## 设计决策

1. 组件统一收敛到 `tokens.css` 既有 canonical token：`--c-text-muted → --c-muted`、`--c-surface-alt → --c-surface-2`，不新增别名、不复制颜色常量。
2. 在 `tokens.css` 新增 `html[data-pack]` 语义 token 映射块，只引用 `theme-chrome.css` 已定义的 `--tc-*` 变量，修复五主题页组件配色。
3. 不提交 `.env`：密钥与部署令牌继续仅存本机 `.env`/服务器环境变量。

## 放弃的方案

- **把 `.env` 提交进仓库再部署**：会泄漏 `DEPLOY_TOKEN`/AI Key/企微 Webhook 等明文密钥，且被发布打包白名单拒绝，无法生效。放弃。
- **只给 SVG 的 `stroke` 加回退 hex**：会在浅色主题上产生不可读颜色并穿过架构门禁（禁止组件硬编码颜色）。放弃。
- **新增 `--c-text-muted` 别名**：与既有 `--c-muted` 重复，违反单一来源；放弃，直接改用 canonical token。

## 风险与回滚

- 风险：主题页桥接改变部分既有降级颜色；通过 6 套主题浏览器实测确认对比度与正常显示。回滚：`git revert <commit>`。
