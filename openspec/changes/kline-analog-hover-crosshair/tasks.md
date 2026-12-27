# OpenSpec Tasks: `kline-analog-hover-crosshair`

## 阶段一：文档与规范

- [x] 新增 `docs/REQ-2026-12-27-相似K线鼠标悬停增强.md`
- [x] 新增 `openspec/changes/kline-analog-hover-crosshair/{proposal,tasks}.md`
- [x] 更新 `openspec/specs/visual-design/spec.md` 与 `openspec/specs/components/spec.md` 悬停约束

## 阶段二：实现

- [x] 抽取共享 `bindAnalogHover` / 悬停图层（竖向+横向准星、高亮点、rAF、浮层四边翻转、Pointer/触摸）
- [x] 日 K 历史区与未来推演区接入共享悬停，未来区补 P25–P75 读数
- [x] 15m 预测 K 图接入共享悬停，保留实盘/进行中/预测/停牌读数
- [x] `.ka-hit` 触摸手势与提示框样式适配语义 token
- [x] 修复 390px 下 V2 相似 K 线折叠摘要长标题 `nowrap` 导致的横向溢出与触摸坐标偏移
- [x] 更新 `lib/component-library.js` 组件说明

## 阶段三：验证与收尾

- [x] `node scripts/lint-arch.js` 零增量；相关离线单测通过
- [x] 本地接口冒烟 + 桌面 1440×900 / 手机 390×844 浏览器实测（日 K、未来区、15m、主题页；0 console error/pageerror/失败请求，无横向溢出）
- [x] 实测数值与 DOM 尺寸写入 REQ；勾选 tasks、proposal 状态改「已实现」
- [x] 更新 README/AGENTS 当日行与 `docs/CHANGELOG.md`
- [x] 语义化 commit、push，并使用本机部署 Skill 发布线上
