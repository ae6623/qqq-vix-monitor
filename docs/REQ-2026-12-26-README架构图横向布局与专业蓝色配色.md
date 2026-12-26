# 需求记录：README 架构图改为横向布局与专业蓝色配色

- 日期：2026-12-26
- 状态：已实现

## 一、用户原始诉求

换成横向的，颜色不要是黄色，换成专业的蓝色

## 二、问题根因

1. `README.md` 系统架构图顶层仍为 `flowchart TB`，四个分层自上而下纵向堆叠，整体偏高、偏窄，不够符合横向阅读习惯。
2. 配色中 `amber` 为橙黄色系，且混用青、绿等多色，视觉不够统一专业。

## 三、解决方案

1. 顶层布局改为 `flowchart LR`，四个分层 `subgraph` 内部改为 `direction TB`，形成横向四列、层内纵向堆叠的架构图；层间使用子图级连线，避免内部节点外链导致子图方向失效；孤立节点用不可见连线固定纵向顺序。
2. 精简子图标题与节点文案，缩短列宽；删除 `amber`、`green` 等黄绿配色，改为 `blue / sky / steel / deep` 四档蓝色系 `classDef`，并同步主题变量为蓝色系边框与连线；同时为四个子图补充显式浅蓝 `style`、连线补充蓝色 `linkStyle`，确保不同渲染器下子图底色均不会回退为黄色。
3. 更新 `README.md` 架构图并新增本 REQ 与 openspec 变更归档。

## 四、验收结果

- `README.md` Mermaid 代码块顶层为 `flowchart LR`，四个子图均为 `direction TB`，静态校验 13 个节点、4 个子图、4 档蓝色系 `classDef` 全部引用有效。
- 图内不再包含黄色/橙色/绿色 `classDef`，子图与连线均显式锁定蓝色系；文字对比度保持清晰。
- 本机 Chrome Headless + Mermaid v11 实际渲染成功：SVG viewBox `1801.22 × 949`（横向约 1.9:1），子图实际样式 `fill:#f8fbff; stroke:#bfdbfe`，无黄色可见、无渲染错误。
- 变更仅涉及 `README.md` 与文档归档，无运行时代码改动；`git diff --check` 通过。
