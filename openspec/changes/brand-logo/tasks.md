# tasks：左上角落雨 Logo 标识

## 阶段一：资产

- [x] 探测 `reader.js-dev.cn` 图标路径，`/favicon.ico` 返回 200
- [x] 解析 ICO 目录，提取 256×256 帧为 `public/logo.png`
- [x] 校验 `/logo.png` 返回 200、`naturalWidth=256`

## 阶段二：两页顶栏

- [x] `public/index.html`：SVG 方块 → `<img class="brand-mark brand-logo">`
- [x] `public/vol.html`：同上，移除 `.vol-mark` 配色
- [x] 标题前加「落雨」前缀，保留原产品标题
- [x] 落雨后加金色圆点 `.brand-dot`（CSS 5px 圆，`vertical-align: middle`）

## 阶段三：验收

- [x] 桌面 1440×900 两页：无横向溢出，logo 46px，标题「落雨 • …」
- [x] 手机 390×844 两页：无横向溢出，logo 32px，金点居中
- [x] 控制台零 error
- [x] 补齐 `docs/REQ-2026-12-11-站点Logo落雨.md`
