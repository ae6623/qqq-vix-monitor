# Proposal: 情绪指数后台刷新变量修复（`fng-refreshing-fix`）

- 状态：已实现
- 日期：2026-12-13

## 为什么做

`lib/fear-greed.js` 在 `'use strict'` 模式下引用未声明的 `refreshing`，导致缓存过期后走 stale-while-revalidate 路径时抛 `ReferenceError`。

## 设计决策

补齐模块级 `let refreshing = null;`，保持原有并发合并语义。

## 放弃的方案

- 放弃移除 `refreshInBackground()` 改为同步阻塞拉取：会拖慢首屏响应时间，违背三层缓存设计。

## 风险与回滚

单行变量声明，无副作用；直接回退 commit 即可。
