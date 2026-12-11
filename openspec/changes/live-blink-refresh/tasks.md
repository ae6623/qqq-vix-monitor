# tasks：Live 监控灯闪烁 + M5 页 30 分钟刷新

## 阶段一：定位与确认

- [x] 确认原 `pulse` 动画只改 box-shadow，本体不变，肉眼不可见
- [x] 确认 `styles.css` 为两页共用，一处改动即可复用
- [x] 确认 M5 原为 60s 刷新，就节奏向用户确认 → 用户选择整体改成 30 分钟
- [x] 确认 `?refresh=1` 使服务端 `buildState(true,true)`，raw `maxAgeMs=0` 直连上游

## 阶段二：改动

- [x] `styles.css`：新增 `live-blink` 动画（opacity + 本体色 + 光晕 + 外发光同步），替换 `pulse`
- [x] `styles.css`：stale 状态停动画、琥珀常亮；加 `prefers-reduced-motion` 兜底
- [x] `app.js`：`setLive()` 文案改 `LIVE · 30 分钟更新`
- [x] `app.js`：定时器 60s → 30min，刷新调用改 `load(true)`
- [x] `vol.js`：定时器刷新调用 `loadVol(false)` → `loadVol(true)`

## 阶段三：验收

- [x] 两页绿点动画名 `live-blink`、周期 1.6s
- [x] 8 次采样 opacity 8 个不同值，确认在闪
- [x] 两页文案均为 `LIVE · 30 分钟更新`（M5 稳定态）
- [x] `/api/state?refresh=1` 返回 `cached:false`，拿到 QQQ 最新价
- [x] 控制台零 error、布局无重叠溢出
- [x] 补齐 `docs/REQ-2026-12-11-Live监控灯与M5定时刷新.md`
