# 任务清单：引导动效结束后平滑滚动定位到模块 ②

## 文档

- [x] 编写 `docs/REQ-2026-12-21-开盘动效后定位模块2.md`
- [x] 编写 `openspec/changes/etf-intro-scroll-to-v2/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/components/spec.md`、`openspec/specs/ui-layout/spec.md`
- [x] 更新 `README.md` 与 `AGENTS.md` 2026-12-21 行

## 实现

- [x] `public/site-forecast.js` 新增 `scrollToPanel(el, behavior)`（sticky 顶栏偏移 + `window.scrollTo` 回退）
- [x] `playNodeIntro()` ② 展开完成回调中平滑滚动定位到 ②
- [x] `prefers-reduced-motion` 与回退分支瞬时定位到 ②

## 验收

- [x] `node --check public/site-forecast.js`
- [x] 桌面 1440×900 实测：动效结束后 `scrollY` 平滑变化并定位 ② 顶部
- [x] 手机 390×844 实测：同上且无横向溢出、0 console error / 0 pageerror / 0 失败请求
- [x] 补全 REQ 验收数据、勾选 tasks

## 提交

- [x] 语义化 commit 并 push 到 main
