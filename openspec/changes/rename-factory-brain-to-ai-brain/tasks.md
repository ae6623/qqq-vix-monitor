# Tasks: rename-factory-brain-to-ai-brain

## 1. 需求记录与 OpenSpec 拆解
- [x] `docs/REQ-2026-12-26-工厂大脑更名AI大脑.md`：记录原始诉求、影响面、替换映射与验收标准
- [x] `openspec/changes/rename-factory-brain-to-ai-brain/proposal.md`：明确单一权威配置、双 AI 前缀规避与功能性措辞保留原则

## 2. 全站品牌名替换
- [x] `public/site-config.js`：尾 Tab `label` 改为 `AI大脑`，`title` / `titleSub` 改为 `AI大脑` / `全链路决策中枢`
- [x] `public/factory.html`、`<title>` 与品牌 `<h1>` 改为 `AI大脑`
- [x] `server/routes/ai-api.js`、`lib/ai/brain/report.js`：投研总报标题改为 `AI大脑`
- [x] `lib/data/catalog.js`、`lib/component-library.js`：目录与组件库登记同步更名
- [x] `scripts/test-indicator-brain.js`、`scripts/test-ai-autopilot.js`：同步更新文案断言；相关源码注释同步

## 3. 验证、提交与部署
- [x] 运行时代码与单测零「工厂大脑」残留；两项单测通过
- [x] 语义化提交并 push `origin/main`
- [x] 原地部署到固定链接，五页 HTTP 200
