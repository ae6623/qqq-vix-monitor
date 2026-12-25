# 任务清单：ETF 模块统一编号与父子折叠层级

## 一、文档与规范

- [x] 编写 `docs/REQ-2026-12-25-模块编号与父子折叠.md`
- [x] 编写 `openspec/changes/etf-module-fold-hierarchy/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/etf-themed/spec.md`、`openspec/specs/components/spec.md`、`openspec/specs/ui-layout/spec.md` 沉淀统一编号/折叠/父子规则

## 二、共享折叠与编号基础设施

- [x] `public/etf-node.js` 增加 `parentPrefix` / `deriveIdx` 并导出
- [x] `public/site-module-fold.js` 重写为动态同步器（已有 details 识别、统一重排、动态插入 MutationObserver、peers 前缀同步、暴露 sync）
- [x] `server/html-shell.js` 旧页移除 `site-module-fold.js` 的 omitJs

## 三、ETF 模块改造

- [x] `public/etf.html` 拆分 ① 预判 / ② QQQ / ③ 中期选举顶层 section，删除 `#etfWeekCard`，清理静态 details 固定编号，`#etfAlgoDoc` 标 `data-no-fold`
- [x] `public/qqq-top3-strategy.js` + `.css` 统一内部渲染，去 ⑥ 硬编码与非折叠 DIV，宿主 section 自动折叠编号
- [x] `public/etf-midterm.js` + `.css` 统一内部渲染，去 ⑦ 硬编码与非折叠 DIV，宿主 section 自动折叠编号
- [x] `public/etf-peers.js` 删除外部周预测特例，修复周节点父前缀与表节点编号
- [x] `public/site-forecast.js`、`public/etf-diff.js`、`public/etf-review.js`、`public/modules/etf/etf-forecast.js` 统一从父模块派生 `①-1…①-4`
- [x] `public/etf.js` 清理 QQQ/中期选举已不存在 details 的 toggle 分支

## 四、测试与收尾

- [x] 浏览器实测旧 `/etf?theme=default` 与 v1–v5 主题页：编号顺序、全部可折叠、父子联动、图表重绘、0 console error、无横向溢出（桌面 1440×900 + 手机 390×844）
- [x] 浏览器审计其余非 iframe Tab（`/m5`、`/vol`、`/leading`、`/flows`、`/liquidity`、`/commodities`、`/lihuo`）与 `/ashare` 排除
- [x] 补齐 REQ 验收数据、proposal 状态、README/AGENTS/CHANGELOG
- [x] 语义化 commit 并 push 到 main
