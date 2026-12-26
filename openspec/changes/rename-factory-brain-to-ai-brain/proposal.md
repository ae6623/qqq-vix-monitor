# Proposal: 工厂大脑更名 AI大脑

- **Change ID**: `rename-factory-brain-to-ai-brain`
- **日期**: 2026-12-26
- **状态**: 已实现

## 一、背景与目标

用户要求把全站尾 Tab 的「工厂大脑」品牌名统一替换为「AI大脑」。只改名，不改路由、算法、页面结构与数据契约。

## 二、核心设计决策

1. **单一权威配置**：`public/site-config.js` 的 `TABS` 是顶部导航与顶栏标题的唯一真相源（`nav.js` 通过 `SiteHeader.topbarHtml` 覆盖 `header.topbar`），因此优先修改 `label` / `title` / `titleSub`，其余静态标题与服务端报表文案保持一致。
2. **避免双 AI 前缀**：先替换 `AI 工厂大脑` → `AI大脑`，再替换残余 `工厂大脑` → `AI大脑`，防止出现 `AI AI大脑`。
3. **保留功能性「工厂」措辞**：页面内「3D 生产工厂」「工位」「车间」等描述的是数字孪生视觉与数据血缘业务隐喻，不是品牌名，保持原样以免产生语义断裂。

## 三、放弃的方案与理由

- **放弃方案：仅改顶部导航 `label`，不动页面标题与报表标题**
  - **理由**：用户进入 `/factory` 后 `<title>`、`<h1>` 与导出的投研总报仍显示「工厂大脑」，改名不彻底。

## 四、风险与回滚

- **风险**：`scripts/test-ai-autopilot.js` 与 `scripts/test-indicator-brain.js` 断言了旧文案，需同步更新；历史 `docs/` 与 `openspec/changes/` 归档文件保留旧称作为时间线记录，不做追溯改写。
- **回滚**：单 commit 原子回滚。
