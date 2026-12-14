# 任务拆解：header-mobile-single-row

## 阶段 1：实现

- [x] 1.1 `public/styles.css`：`≤720px` `.top-actions` 改 `flex-wrap: nowrap`
- [x] 1.2 `public/styles.css`：新增 `≤600px` `.topbar .ver-pill { display: none }`
- [x] 1.3 `public/styles.css`：新增 `.err-banner`（`pre-wrap` + `overflow-wrap: anywhere` + `max-height: 120px` 滚动）

## 阶段 2：验收

- [x] 2.1 10 页 × 360/390/600/601/720/1440：`scrollWidth === clientWidth`，0 console error
- [x] 2.2 操作区单项中心 Y 坐标差 ≤20px（全部单行）
- [x] 2.3 390px：顶栏 125px → 88px，状态 + QQQ + 刷新单行，刷新靠右
- [x] 2.4 buybacks 异常条显示状态下溢出 308px → 0
- [x] 2.5 回填 `docs/REQ-2026-12-14-移动端顶栏单行与异常条换行.md`
